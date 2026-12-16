const { pool } = require('../../config/db')
const { emitToAdmins } = require('../../realtime/socket')
const { assertSchemaReady } = require('../../services/schemaReadiness.service')
const {
  MAX_PAGE_SIZE,
  escapeLike,
  toPositiveInteger,
} = require('../../services/admin/adminFormatters.service')
const {
  logAdminAction,
  runAdminTransaction,
} = require('../../services/admin/adminAudit.service')

const ALLOWED_TICKET_STATUSES = new Set(['open', 'in_progress', 'resolved'])
const ALLOWED_TICKET_CATEGORIES = new Set([
  '2fa_recovery',
  'e2ee_verify',
  'account_appeal',
  'bug_report',
  'other',
])

function formatSupportTicketRow(row, emailMatchMap) {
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
    createdAt: row.created_at,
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
       AND LOWER(email) IN (${placeholders})`,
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
    const search = typeof request.query.search === 'string' ? request.query.search.trim() : ''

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
          st.created_at,
          u.public_id AS joined_user_public_id,
          u.role AS joined_user_role,
          u.is_active AS joined_user_is_active,
          u.two_factor_enabled AS joined_user_two_factor_enabled,
          u.is_email_verified AS joined_user_is_email_verified
         FROM support_tickets AS st
         LEFT JOIN users AS u ON u.id = st.user_id AND u.deleted_at IS NULL
         ${whereClause}
         ORDER BY FIELD(st.status, 'open', 'in_progress', 'resolved'), st.created_at DESC, st.id DESC
         LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
      pool.execute(
        `SELECT status, COUNT(*) AS total
         FROM support_tickets
         GROUP BY status`,
      ),
    ])

    const emailMatchMap = await resolveEmailMatchMap(ticketRows || [])
    const total = Number(countRows[0]?.total || 0)
    const statusCounts = { open: 0, in_progress: 0, resolved: 0 }
    for (const row of statusBreakdownRows || []) {
      if (row.status in statusCounts) {
        statusCounts[row.status] = Number(row.total || 0)
      }
    }

    response.json({
      tickets: (ticketRows || []).map((row) => formatSupportTicketRow(row, emailMatchMap)),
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

    if (!ticketCode) {
      return response.status(400).json({ message: 'Mã phiếu hỗ trợ không hợp lệ!' })
    }

    if (!ALLOWED_TICKET_STATUSES.has(status)) {
      return response.status(422).json({
        message: 'Trạng thái phiếu hỗ trợ không hợp lệ! Chỉ chấp nhận open, in_progress hoặc resolved.',
      })
    }

    const txResult = await runAdminTransaction(async (connection) => {
      const [existingRows] = await connection.execute(
        `SELECT id, ticket_code, status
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

      if (existing.status !== status) {
        await connection.execute(
          `UPDATE support_tickets
           SET status = ?
           WHERE id = ?`,
          [status, existing.id],
        )
        await logAdminAction(connection, request.user, 'resolve_support_ticket', 'support_ticket', existing.ticket_code, {
          ticketCode: existing.ticket_code,
          ticketStatus: status,
        })
      }

      return { notFound: false, ticketId: existing.id }
    })

    if (txResult.notFound) {
      return response.status(404).json({ message: 'Không tìm thấy phiếu hỗ trợ!' })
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

    const emailMatchMap = await resolveEmailMatchMap(updatedRows || [])
    if (typeof emitToAdmins === 'function') {
      emitToAdmins('admin:alerts-changed', { source: 'support_ticket', ticketCode })
    }
    response.json({
      message: 'Đã cập nhật trạng thái phiếu hỗ trợ!',
      ticket: formatSupportTicketRow(updatedRows[0], emailMatchMap),
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  getAdminSupportTickets,
  updateAdminSupportTicket,
}
