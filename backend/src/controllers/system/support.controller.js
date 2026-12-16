const { randomBytes } = require('crypto')
const { pool } = require('../../config/db')
const { emitToAdmins } = require('../../realtime/socket')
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

module.exports = {
  createSupportTicket,
}
