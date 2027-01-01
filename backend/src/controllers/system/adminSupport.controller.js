const { pool } = require('../../config/db')
const logger = require('../../utils/logger')
const { emitToAdmins, emitToUsers } = require('../../realtime/socket')
const { invalidateAdminStatsCache } = require('./admin.controller')
const { sendSupportTicketStatusEmail } = require('../../services/mail.service')
const { assertSchemaReady } = require('../../services/schemaReadiness.service')
const {
  MAX_PAGE_SIZE,
  escapeLike,
  toPositiveInteger,
} = require('../../services/admin/adminFormatters.service')
const { normalizeSearchQuery } = require('../../utils/searchNormalization')
const {
  logAdminAction,
  runAdminTransaction,
} = require('../../services/admin/adminAudit.service')

async function loadTicketMessagesByIds(ticketIds) {
  const map = new Map()
  if (!ticketIds || ticketIds.length === 0) return map
  try {
    const placeholders = ticketIds.map(() => '?').join(', ')
    const [rows] = await pool.execute(
      `SELECT id, ticket_id, sender_role, sender_user_id, body, created_at
       FROM support_ticket_messages
       WHERE ticket_id IN (${placeholders})
       ORDER BY created_at ASC, id ASC`,
      ticketIds,
    )
    for (const row of rows || []) {
      const key = Number(row.ticket_id)
      const list = map.get(key) || []
      list.push({
        id: Number(row.id),
        senderRole: row.sender_role,
        body: row.body,
        createdAt: row.created_at,
      })
      map.set(key, list)
    }
  } catch {
    // Table optional in isolated unit tests or older snapshots
  }
  return map
}

const ALLOWED_TICKET_STATUSES = new Set(['open', 'in_progress', 'resolved', 'closed'])
const ALLOWED_TICKET_CATEGORIES = new Set([
  '2fa_recovery',
  'e2ee_verify',
  'account_appeal',
  'bug_report',
  'billing',
  'other',
])

function formatSupportTicketRow(row, emailMatchMap, threadMap = null) {
  const normalizedEmail = String(row.email || '').trim().toLowerCase()
  const matched = row.joined_user_public_id
    ? {
        publicId: row.joined_user_public_id,
        role: row.joined_user_role,
        isActive: Boolean(row.joined_user_is_active),
        twoFactorEnabled: Boolean(row.joined_user_two_factor_enabled),
        isEmailVerified: Boolean(row.joined_user_is_email_verified),
      }
    : emailMatchMap.get(normalizedEmail) || null

  return {
    id: Number(row.id),
    ticketCode: row.ticket_code,
    userId: row.user_id ? Number(row.user_id) : null,
    name: row.name,
    email: row.email,
    category: row.category,
    subject: row.subject,
    message: row.message,
    status: row.status,
    priority: row.priority || 'normal',
    adminReply: row.admin_reply || null,
    repliedAt: row.replied_at || null,
    closedAt: row.closed_at || null,
    createdAt: row.created_at,
    messages: threadMap ? threadMap.get(Number(row.id)) || [] : [],
    matchedUser: matched,
  }
}

async function resolveEmailMatchMap(rows) {
  const emailMatchMap = new Map()
  const lookupEmails = Array.from(
    new Set(
      rows
        .filter((row) => !row.joined_user_public_id && row.email)
        .map((row) => String(row.email).trim().toLowerCase())
        .filter(Boolean),
    ),
  )

  if (!lookupEmails.length) {
    return emailMatchMap
  }

  const placeholders = lookupEmails.map(() => '?').join(', ')
  const [matchedUsers] = await pool.execute(
    `SELECT public_id, email, role, is_active, two_factor_enabled, is_email_verified
     FROM users
     WHERE deleted_at IS NULL
       AND email IN (${placeholders})`,
    lookupEmails,
  )

  for (const userRow of matchedUsers || []) {
    const emailKey = String(userRow.email || '').trim().toLowerCase()
    if (!emailKey || emailMatchMap.has(emailKey)) continue
    emailMatchMap.set(emailKey, {
      publicId: userRow.public_id,
      role: userRow.role,
      isActive: Boolean(userRow.is_active),
      twoFactorEnabled: Boolean(userRow.two_factor_enabled),
      isEmailVerified: Boolean(userRow.is_email_verified),
    })
  }

  return emailMatchMap
}

async function getAdminSupportTickets(request, response, next) {
  try {
    await assertSchemaReady()

    const page = toPositiveInteger(request.query.page, 1)
    const limit = Math.min(toPositiveInteger(request.query.limit, 20), MAX_PAGE_SIZE)
    const offset = (page - 1) * limit
    const status = typeof request.query.status === 'string' ? request.query.status.trim() : ''
    const category = typeof request.query.category === 'string' ? request.query.category.trim() : ''
    const search = normalizeSearchQuery(request.query.search, 100)

    const filters = []
    const params = []

    if (status && ALLOWED_TICKET_STATUSES.has(status)) {
      filters.push('st.status = ?')
      params.push(status)
    }

    if (category && ALLOWED_TICKET_CATEGORIES.has(category)) {
      filters.push('st.category = ?')
      params.push(category)
    }

    if (search) {
      const pattern = `%${escapeLike(search)}%`
      filters.push(
        "(st.ticket_code LIKE ? ESCAPE '\\\\' OR st.name LIKE ? ESCAPE '\\\\' OR st.email LIKE ? ESCAPE '\\\\' OR st.subject LIKE ? ESCAPE '\\\\' OR st.message LIKE ? ESCAPE '\\\\')",
      )
      params.push(pattern, pattern, pattern, pattern, pattern)
    }

    const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : ''

    const [[countRows], [ticketRows], [statusBreakdownRows]] = await Promise.all([
      pool.execute(
        `SELECT COUNT(*) AS total
         FROM support_tickets AS st
         ${whereClause}`,
        params,
      ),
      pool.execute(
        `SELECT
          st.id,
          st.ticket_code,
          st.user_id,
          st.name,
          st.email,
          st.category,
          st.subject,
          st.message,
          st.status,
          st.priority,
          st.admin_reply,
          st.replied_at,
          st.closed_at,
          st.created_at,
          u.public_id AS joined_user_public_id,
          u.role AS joined_user_role,
          u.is_active AS joined_user_is_active,
          u.two_factor_enabled AS joined_user_two_factor_enabled,
          u.is_email_verified AS joined_user_is_email_verified
         FROM support_tickets AS st
         LEFT JOIN users AS u ON u.id = st.user_id AND u.deleted_at IS NULL
         ${whereClause}
         ORDER BY FIELD(st.status, 'open', 'in_progress', 'resolved', 'closed'), FIELD(st.priority, 'high', 'normal'), st.created_at DESC, st.id DESC
         LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
      pool.execute(
        `SELECT status, COUNT(*) AS total
         FROM support_tickets
         GROUP BY status`,
      ),
    ])

    const ticketIds = (ticketRows || []).map((r) => Number(r.id)).filter((id) => Number.isSafeInteger(id) && id > 0)
    const [emailMatchMap, threadMap] = await Promise.all([
      resolveEmailMatchMap(ticketRows || []),
      loadTicketMessagesByIds(ticketIds),
    ])
    const total = Number(countRows[0]?.total || 0)
    const statusCounts = { open: 0, in_progress: 0, resolved: 0, closed: 0 }
    for (const row of statusBreakdownRows || []) {
      if (row.status in statusCounts) {
        statusCounts[row.status] = Number(row.total || 0)
      }
    }

    response.json({
      tickets: (ticketRows || []).map((row) => formatSupportTicketRow(row, emailMatchMap, threadMap)),
      statusCounts,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    })
  } catch (error) {
    next(error)
  }
}

async function updateAdminSupportTicket(request, response, next) {
  try {
    await assertSchemaReady()

    const ticketCode = String(request.params.ticketCode || '').trim().toUpperCase()
    const status = String(request.body?.status || '').trim()
    const hasAdminReplyField = typeof request.body?.adminReply === 'string'
    const adminReplyText = hasAdminReplyField ? request.body.adminReply.trim() : null

    if (!ticketCode) {
      return response.status(400).json({ message: 'Mã phiếu hỗ trợ không hợp lệ' })
    }

    if (!ALLOWED_TICKET_STATUSES.has(status)) {
      return response.status(422).json({
        message: 'Trạng thái phiếu hỗ trợ không hợp lệ. Chỉ chấp nhận open, in_progress hoặc resolved.',
      })
    }

    if (adminReplyText !== null && adminReplyText.length > 2000) {
      return response.status(422).json({
        message: 'Nội dung phản hồi quản trị tối đa 2000 ký tự',
      })
    }

    const txResult = await runAdminTransaction(async (connection) => {
      const [existingRows] = await connection.execute(
        `SELECT id, ticket_code, status, admin_reply
         FROM support_tickets
         WHERE ticket_code = ?
         LIMIT 1
         FOR UPDATE`,
        [ticketCode],
      )
      const existing = existingRows[0]
      if (!existing) {
        return { notFound: true }
      }

      const previousStatus = existing.status
      const statusChanged = previousStatus !== status
      const nextReplyValue = hasAdminReplyField ? (adminReplyText || null) : existing.admin_reply || null
      const replyChanged = hasAdminReplyField && nextReplyValue !== (existing.admin_reply || null)

      if (statusChanged || replyChanged) {
        if (replyChanged) {
          await connection.execute(
            `UPDATE support_tickets
             SET status = ?,
                 admin_reply = ?,
                 replied_by = ?,
                 replied_at = CURRENT_TIMESTAMP,
                 closed_at = CASE WHEN ? = 'closed' THEN COALESCE(closed_at, CURRENT_TIMESTAMP) ELSE NULL END
             WHERE id = ?`,
            [status, nextReplyValue, nextReplyValue ? request.user.id : null, status, existing.id],
          )
          if (nextReplyValue) {
            try {
              await connection.execute(
                `INSERT INTO support_ticket_messages (ticket_id, sender_role, sender_user_id, body)
                 VALUES (?, 'admin', ?, ?)`,
                [existing.id, request.user.id, nextReplyValue],
              )
            } catch {
              // Optional thread table
            }
          }
        } else {
          await connection.execute(
            `UPDATE support_tickets
             SET status = ?,
                 closed_at = CASE WHEN ? = 'closed' THEN COALESCE(closed_at, CURRENT_TIMESTAMP) ELSE NULL END
             WHERE id = ?`,
            [status, status, existing.id],
          )
        }
        await logAdminAction(connection, request.user, 'resolve_support_ticket', 'support_ticket', existing.ticket_code, {
          ticketCode: existing.ticket_code,
          ticketStatus: status,
          hasAdminReply: Boolean(nextReplyValue),
        })
      }

      return {
        notFound: false,
        ticketId: existing.id,
        statusChanged,
        replyChanged,
      }
    })

    if (txResult.notFound) {
      return response.status(404).json({ message: 'Không tìm thấy phiếu hỗ trợ' })
    }

    const [updatedRows] = await pool.execute(
      `SELECT
        st.id,
        st.ticket_code,
        st.user_id,
        st.name,
        st.email,
        st.category,
        st.subject,
        st.message,
        st.status,
        st.priority,
        st.admin_reply,
        st.replied_at,
        st.closed_at,
        st.created_at,
        u.public_id AS joined_user_public_id,
        u.role AS joined_user_role,
        u.is_active AS joined_user_is_active,
        u.two_factor_enabled AS joined_user_two_factor_enabled,
        u.is_email_verified AS joined_user_is_email_verified
       FROM support_tickets AS st
       LEFT JOIN users AS u ON u.id = st.user_id AND u.deleted_at IS NULL
       WHERE st.id = ?
       LIMIT 1`,
      [txResult.ticketId],
    )

    const updatedRow = updatedRows[0]
    const [emailMatchMap, threadMap] = await Promise.all([
      resolveEmailMatchMap(updatedRows || []),
      updatedRow ? loadTicketMessagesByIds([Number(updatedRow.id)]) : Promise.resolve(new Map()),
    ])
    if (typeof invalidateAdminStatsCache === 'function') {
      invalidateAdminStatsCache()
    }
    if (typeof emitToAdmins === 'function') {
      emitToAdmins('admin:alerts-changed', { source: 'support_ticket', ticketCode })
    }

    if ((txResult.statusChanged || txResult.replyChanged) && updatedRow) {
      const statusLabelMap = {
        open: 'Mới tiếp nhận',
        in_progress: 'Đang xử lý',
        resolved: 'Đã giải quyết',
        closed: 'Đã đóng',
      }
      const statusLabel = statusLabelMap[status] || status
      const replyPreview = updatedRow.admin_reply
        ? ` Phản hồi từ hỗ trợ: ${String(updatedRow.admin_reply).slice(0, 180)}`
        : ''

      if (updatedRow.user_id) {
        const notifTitle = `Cập nhật phiếu hỗ trợ ${updatedRow.ticket_code}`
        const notifBody = `Trạng thái yêu cầu "${updatedRow.subject || updatedRow.ticket_code}" đã chuyển sang: ${statusLabel}.${replyPreview}`
        try {
          const [notifRes] = await pool.execute(
            `INSERT INTO notifications (user_id, type, title, body)
             VALUES (?, 'system', ?, ?)`,
            [updatedRow.user_id, notifTitle, notifBody],
          )
          if (typeof emitToUsers === 'function') {
            emitToUsers([Number(updatedRow.user_id)], 'notifications:changed', {
              eventType: 'support_ticket',
              ticketCode: updatedRow.ticket_code,
              notificationId: notifRes?.insertId ? String(notifRes.insertId) : undefined,
            })
          }
        } catch (notifErr) {
          logger.warn('[SUPPORT_TICKET] Không thể tạo thông báo in-app:', notifErr?.message || notifErr)
        }
      }

      if (updatedRow.email) {
        const clientBase = String(process.env.CLIENT_ORIGIN || '').split(',')[0].trim().replace(/\/+$/, '')
        const supportUrl = clientBase ? `${clientBase}/support/tickets` : undefined
        void sendSupportTicketStatusEmail({
          email: updatedRow.email,
          fullName: updatedRow.name,
          ticketCode: updatedRow.ticket_code,
          subject: updatedRow.subject,
          status,
          adminReply: updatedRow.admin_reply || undefined,
          supportUrl,
        })
          .then((mailResult) => {
            if (mailResult?.failed) {
              logger.warn('[SUPPORT_TICKET] Gửi email cập nhật phiếu hỗ trợ thất bại:', mailResult.error || 'unknown')
            }
          })
          .catch((mailErr) => {
            logger.warn('[SUPPORT_TICKET] Không thể gửi email cập nhật phiếu hỗ trợ:', mailErr?.message || mailErr)
          })
      }
    }

    response.json({
      message: 'Đã cập nhật trạng thái phiếu hỗ trợ',
      ticket: formatSupportTicketRow(updatedRow, emailMatchMap, threadMap),
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  getAdminSupportTickets,
  updateAdminSupportTicket,
}
