const { randomBytes } = require('crypto')
const { pool } = require('../../config/db')
const { emitToAdmins } = require('../../realtime/socket')
const { invalidateAdminStatsCache } = require('./admin.controller')
const { assertSchemaReady } = require('../../services/schemaReadiness.service')
const { resolveEffectiveTier } = require('../../services/subscriptions/subscriptionPlans')

const ALLOWED_CATEGORIES = new Set([
  '2fa_recovery',
  'e2ee_verify',
  'account_appeal',
  'bug_report',
  'billing',
  'other',
])

async function ensureSupportTicketsTable() {
  await assertSchemaReady()
}

function generateTicketCode() {
  return `SUP-${randomBytes(3).toString('hex').toUpperCase()}`
}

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
    // Table optional in older isolated snapshots
  }
  return map
}

async function createSupportTicket(request, response, next) {
  try {
    await ensureSupportTicketsTable()

    const name = String(request.body?.name ?? '').trim()
    const email = String(request.body?.email ?? '').trim().toLowerCase()
    const rawCategory = String(request.body?.category ?? 'other').trim()
    const category = ALLOWED_CATEGORIES.has(rawCategory) ? rawCategory : 'other'
    const subject = String(request.body?.subject ?? '').trim()
    const message = String(request.body?.message ?? '').trim()

    if (name.length < 2 || name.length > 120) {
      return response.status(400).json({
        message: 'Vui lòng nhập họ tên hợp lệ (2 - 120 ký tự)!',
      })
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 190) {
      return response.status(400).json({
        message: 'Vui lòng nhập địa chỉ email hợp lệ!',
      })
    }

    if (subject.length < 4 || subject.length > 180) {
      return response.status(400).json({
        message: 'Tiêu đề cần có từ 4 đến 180 ký tự!',
      })
    }

    if (message.length < 10 || message.length > 4000) {
      return response.status(400).json({
        message: 'Nội dung chi tiết cần có từ 10 đến 4000 ký tự!',
      })
    }

    const userId = request.user?.id ? Number(request.user.id) : null
    const effectiveTier = request.user
      ? resolveEffectiveTier(request.user.plan_tier, request.user.role)
      : 'free'
    const priority = effectiveTier === 'pro' ? 'high' : 'normal'
    const ticketCode = generateTicketCode()

    const [insertRes] = await pool.execute(
      `INSERT INTO support_tickets (
        ticket_code,
        user_id,
        name,
        email,
        category,
        subject,
        message,
        priority
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [ticketCode, userId, name, email, category, subject, message, priority],
    )

    if (insertRes?.insertId) {
      try {
        await pool.execute(
          `INSERT INTO support_ticket_messages (ticket_id, sender_role, sender_user_id, body)
           VALUES (?, 'user', ?, ?)`,
          [insertRes.insertId, userId, message],
        )
      } catch {
        // Optional thread table
      }
    }

    if (typeof invalidateAdminStatsCache === 'function') {
      invalidateAdminStatsCache()
    }
    if (typeof emitToAdmins === 'function') {
      emitToAdmins('admin:alerts-changed', { source: 'support_ticket', ticketCode })
    }

    return response.status(201).json({
      ticketCode,
      priority,
      message: 'Đã tiếp nhận yêu cầu hỗ trợ của bạn!',
    })
  } catch (error) {
    next(error)
  }
}

async function lookupSupportTicket(request, response, next) {
  try {
    await ensureSupportTicketsTable()

    const code = String(request.query?.code ?? '').trim().toUpperCase()
    const email = String(request.query?.email ?? '').trim().toLowerCase()

    if (!/^SUP-[A-Z0-9]{4,12}$/.test(code)) {
      return response.status(400).json({
        message: 'Mã phiếu hỗ trợ không hợp lệ! (VD: SUP-A1B2C3)',
      })
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 190) {
      return response.status(400).json({
        message: 'Vui lòng nhập email đã dùng khi gửi phiếu hỗ trợ!',
      })
    }

    const [rows] = await pool.execute(
      `SELECT id, ticket_code, category, subject, status, priority, admin_reply, replied_at, closed_at, created_at
       FROM support_tickets
       WHERE ticket_code = ? AND email = ?
       LIMIT 1`,
      [code, email],
    )
    const row = rows[0]
    if (!row) {
      return response.status(404).json({
        message: 'Không tìm thấy phiếu hỗ trợ khớp với mã và email đã nhập!',
      })
    }

    const threadMap = await loadTicketMessagesByIds([Number(row.id)])

    return response.json({
      ticket: {
        ticketCode: row.ticket_code,
        category: row.category,
        subject: row.subject,
        status: row.status,
        priority: row.priority || 'normal',
        adminReply: row.admin_reply || null,
        repliedAt: row.replied_at || null,
        closedAt: row.closed_at || null,
        createdAt: row.created_at,
        messages: threadMap.get(Number(row.id)) || [],
      },
    })
  } catch (error) {
    next(error)
  }
}

async function listMySupportTickets(request, response, next) {
  try {
    await ensureSupportTicketsTable()
    const userId = Number(request.user.id)
    const page = Math.max(1, Number.parseInt(String(request.query?.page || '1'), 10) || 1)
    const limit = Math.min(50, Math.max(1, Number.parseInt(String(request.query?.limit || '20'), 10) || 20))
    const offset = (page - 1) * limit

    const [[countRows], [rows]] = await Promise.all([
      pool.execute(
        `SELECT COUNT(*) AS total FROM support_tickets WHERE user_id = ?`,
        [userId],
      ),
      pool.execute(
        `SELECT id, ticket_code, category, subject, message, status, priority, admin_reply, replied_at, closed_at, created_at
         FROM support_tickets
         WHERE user_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT ${limit} OFFSET ${offset}`,
        [userId],
      ),
    ])

    const ticketIds = (rows || []).map((r) => Number(r.id)).filter((id) => Number.isSafeInteger(id) && id > 0)
    const threadMap = await loadTicketMessagesByIds(ticketIds)
    const total = Number(countRows?.[0]?.total || 0)

    return response.json({
      tickets: (rows || []).map((row) => ({
        ticketCode: row.ticket_code,
        category: row.category,
        subject: row.subject,
        message: row.message,
        status: row.status,
        priority: row.priority || 'normal',
        adminReply: row.admin_reply || null,
        repliedAt: row.replied_at || null,
        closedAt: row.closed_at || null,
        createdAt: row.created_at,
        messages: threadMap.get(Number(row.id)) || [],
      })),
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

async function replyToMySupportTicket(request, response, next) {
  try {
    await ensureSupportTicketsTable()
    const userId = Number(request.user.id)
    const ticketCode = String(request.params.ticketCode || '').trim().toUpperCase()
    const body = String(request.body?.body ?? request.body?.message ?? '').trim()

    if (!ticketCode) {
      return response.status(400).json({ message: 'Mã phiếu hỗ trợ không hợp lệ!' })
    }
    if (body.length < 2 || body.length > 2000) {
      return response.status(422).json({ message: 'Nội dung phản hồi cần từ 2 đến 2000 ký tự!' })
    }

    const [rows] = await pool.execute(
      `SELECT id, ticket_code, status, user_id
       FROM support_tickets
       WHERE ticket_code = ? AND user_id = ?
       LIMIT 1`,
      [ticketCode, userId],
    )
    const ticket = rows[0]
    if (!ticket) {
      return response.status(404).json({ message: 'Không tìm thấy phiếu hỗ trợ!' })
    }
    if (ticket.status === 'closed') {
      return response.status(409).json({
        code: 'TICKET_CLOSED',
        message: 'Phiếu hỗ trợ này đã đóng, không thể gửi thêm phản hồi!',
      })
    }

    const [msgRes] = await pool.execute(
      `INSERT INTO support_ticket_messages (ticket_id, sender_role, sender_user_id, body)
       VALUES (?, 'user', ?, ?)`,
      [ticket.id, userId, body],
    )

    if (ticket.status === 'resolved') {
      await pool.execute(
        `UPDATE support_tickets SET status = 'open' WHERE id = ?`,
        [ticket.id],
      )
    }

    invalidateAdminStatsCache?.()
    emitToAdmins?.('admin:alerts-changed', { source: 'support_ticket_reply', ticketCode })

    return response.status(201).json({
      message: 'Đã gửi phản hồi!',
      reply: {
        id: Number(msgRes?.insertId || 0),
        senderRole: 'user',
        body,
        createdAt: new Date().toISOString(),
      },
      status: ticket.status === 'resolved' ? 'open' : ticket.status,
    })
  } catch (error) {
    next(error)
  }
}

async function closeMySupportTicket(request, response, next) {
  try {
    await ensureSupportTicketsTable()
    const userId = Number(request.user.id)
    const ticketCode = String(request.params.ticketCode || '').trim().toUpperCase()
    const [rows] = await pool.execute(
      `SELECT id, status FROM support_tickets WHERE ticket_code = ? AND user_id = ? LIMIT 1`,
      [ticketCode, userId],
    )
    const ticket = rows[0]
    if (!ticket) {
      return response.status(404).json({ message: 'Không tìm thấy phiếu hỗ trợ!' })
    }
    if (ticket.status === 'closed') {
      return response.json({ message: 'Phiếu hỗ trợ đã đóng.', status: 'closed' })
    }
    await pool.execute(
      `UPDATE support_tickets SET status = 'closed', closed_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [ticket.id],
    )
    invalidateAdminStatsCache?.()
    emitToAdmins?.('admin:alerts-changed', { source: 'support_ticket_closed', ticketCode })
    return response.json({ message: 'Đã đóng phiếu hỗ trợ!', status: 'closed' })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  closeMySupportTicket,
  createSupportTicket,
  listMySupportTickets,
  loadTicketMessagesByIds,
  lookupSupportTicket,
  replyToMySupportTicket,
}
