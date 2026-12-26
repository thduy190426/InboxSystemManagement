const { randomBytes } = require('crypto')
const { pool } = require('../../config/db')
const { emitToAdmins } = require('../../realtime/socket')
const { invalidateAdminStatsCache } = require('./admin.controller')
const { assertSchemaReady } = require('../../services/schemaReadiness.service')

const ALLOWED_CATEGORIES = new Set([
  '2fa_recovery',
  'e2ee_verify',
  'account_appeal',
  'bug_report',
  'other',
])

async function ensureSupportTicketsTable() {
  await assertSchemaReady()
}

function generateTicketCode() {
  return `SUP-${randomBytes(3).toString('hex').toUpperCase()}`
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
    const ticketCode = generateTicketCode()

    await pool.execute(
      `INSERT INTO support_tickets (
        ticket_code,
        user_id,
        name,
        email,
        category,
        subject,
        message
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [ticketCode, userId, name, email, category, subject, message],
    )

    if (typeof invalidateAdminStatsCache === 'function') {
      invalidateAdminStatsCache()
    }
    if (typeof emitToAdmins === 'function') {
      emitToAdmins('admin:alerts-changed', { source: 'support_ticket', ticketCode })
    }

    return response.status(201).json({
      ticketCode,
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
      `SELECT ticket_code, category, subject, status, admin_reply, replied_at, created_at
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

    return response.json({
      ticket: {
        ticketCode: row.ticket_code,
        category: row.category,
        subject: row.subject,
        status: row.status,
        adminReply: row.admin_reply || null,
        repliedAt: row.replied_at || null,
        createdAt: row.created_at,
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
    const [rows] = await pool.execute(
      `SELECT ticket_code, category, subject, message, status, admin_reply, replied_at, created_at
       FROM support_tickets
       WHERE user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
      [userId],
    )
    return response.json({
      tickets: (rows || []).map((row) => ({
        ticketCode: row.ticket_code,
        category: row.category,
        subject: row.subject,
        message: row.message,
        status: row.status,
        adminReply: row.admin_reply || null,
        repliedAt: row.replied_at || null,
        createdAt: row.created_at,
      })),
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  createSupportTicket,
  listMySupportTickets,
  lookupSupportTicket,
}
