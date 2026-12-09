const { randomBytes } = require('crypto')
const { pool } = require('../../config/db')

const ALLOWED_CATEGORIES = new Set([
  '2fa_recovery',
  'e2ee_verify',
  'account_appeal',
  'bug_report',
  'other',
])

let ensureSupportTablePromise = null

async function ensureSupportTicketsTable() {
  if (!ensureSupportTablePromise) {
    ensureSupportTablePromise = pool
      .execute(
        `CREATE TABLE IF NOT EXISTS support_tickets (
          id INT AUTO_INCREMENT PRIMARY KEY,
          ticket_code VARCHAR(24) NOT NULL UNIQUE,
          user_id INT NULL,
          name VARCHAR(120) NOT NULL,
          email VARCHAR(190) NOT NULL,
          category VARCHAR(40) NOT NULL DEFAULT 'other',
          subject VARCHAR(180) NOT NULL,
          message TEXT NOT NULL,
          status ENUM('open', 'in_progress', 'resolved') NOT NULL DEFAULT 'open',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_support_tickets_email (email),
          INDEX idx_support_tickets_user (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      )
      .catch((error) => {
        ensureSupportTablePromise = null
        throw error
      })
  }
  return ensureSupportTablePromise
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
