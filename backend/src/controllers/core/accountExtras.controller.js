const crypto = require('node:crypto')
const { verifyPassword } = require('../../utils/passwordHash')
const { authenticator } = require('otplib')
const { pool } = require('../../config/db')
const logger = require('../../utils/logger')
const { sendEmailVerificationCode, sendSecurityAlertEmail } = require('../../services/mail.service')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const { disconnectUserSessions } = require('../../realtime/socket')

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_RE = /^\+?[0-9]{8,15}$/
const OTP_TTL_MS = 10 * 60 * 1000
const MAX_OTP_ATTEMPTS = 5
const ALLOWED_OAUTH_PROVIDERS = new Set(['google', 'facebook'])
let fallbackOtpSecret = null

function getOtpHmacSecret() {
  const configured = String(
    process.env.OTP_HMAC_SECRET ||
      process.env.ACCESS_TOKEN_SECRET ||
      process.env.JWT_SECRET ||
      process.env.SESSION_SECRET ||
      '',
  ).trim()
  if (configured.length >= 16) return configured
  if (process.env.NODE_ENV === 'production') {
    throw new Error('OTP_HMAC_SECRET or ACCESS_TOKEN_SECRET is required in production')
  }
  if (!fallbackOtpSecret) fallbackOtpSecret = crypto.randomBytes(32).toString('hex')
  return fallbackOtpSecret
}

function hashOtp(code, { userId, channel, newValue }) {
  return crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(`${userId}:${channel}:${String(newValue || '').trim().toLowerCase()}:${String(code || '')}`)
    .digest('hex')
}

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000))
}

function timingSafeHexEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8')
  const bufB = Buffer.from(String(b || ''), 'utf8')
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

async function requestContactChange(request, response, next, channel) {
  try {
    const userId = Number(request.user.id)
    const rawValue = String(
      channel === 'email' ? request.body?.email || '' : request.body?.phone || '',
    ).trim()
    const normalized = channel === 'email' ? rawValue.toLowerCase() : rawValue.replace(/\s+/g, '')

    if (channel === 'email') {
      if (!EMAIL_RE.test(normalized) || normalized.length > 190) {
        return response.status(422).json({ message: 'Địa chỉ email mới không hợp lệ' })
      }
      const [actorRows] = await pool.execute(
        `SELECT email, full_name, password_hash, two_factor_enabled, two_factor_secret
         FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
        [userId],
      )
      const actor = actorRows[0]
      if (!actor) {
        return response.status(404).json({ message: 'Không tìm thấy tài khoản' })
      }
      if (actor.password_hash) {
        const currentPassword = typeof request.body?.currentPassword === 'string' ? request.body.currentPassword : ''
        if (!currentPassword || !(await verifyPassword(currentPassword, actor.password_hash))) {
          return response.status(422).json({
            code: 'STEP_UP_PASSWORD_REQUIRED',
            message: 'Vui lòng xác nhận mật khẩu hiện tại trước khi đổi email',
          })
        }
      }
      if (Number(actor.two_factor_enabled) === 1 && actor.two_factor_secret) {
        const totpToken = typeof request.body?.totpToken === 'string' ? request.body.totpToken.trim() : ''
        if (!totpToken || !authenticator.verify({ token: totpToken, secret: actor.two_factor_secret })) {
          return response.status(422).json({
            code: 'STEP_UP_2FA_REQUIRED',
            message: 'Vui lòng nhập mã xác thực 2 bước (2FA) hợp lệ trước khi đổi email',
          })
        }
      }
      const [dupRows] = await pool.execute(
        `SELECT id FROM users WHERE LOWER(email) = ? AND id <> ? AND deleted_at IS NULL LIMIT 1`,
        [normalized, userId],
      )
      if (dupRows[0]) {
        return response.status(409).json({ message: 'Email này đã được sử dụng bởi tài khoản khác' })
      }
      request._previousEmail = actor.email
      request._actorFullName = actor.full_name
    } else {
      const smsEnabled = String(process.env.SMS_PROVIDER_ENABLED || '').trim().toLowerCase() === 'true'
      if (process.env.NODE_ENV === 'production' && !smsEnabled) {
        return response.status(501).json({
          code: 'SMS_PROVIDER_NOT_CONFIGURED',
          message: 'Tính năng xác minh đổi số điện thoại qua SMS chưa được kích hoạt trên môi trường Production',
        })
      }
      if (!PHONE_RE.test(normalized)) {
        return response.status(422).json({ message: 'Số điện thoại mới không hợp lệ' })
      }
      const [dupRows] = await pool.execute(
        `SELECT id FROM users WHERE phone = ? AND id <> ? AND deleted_at IS NULL LIMIT 1`,
        [normalized, userId],
      )
      if (dupRows[0]) {
        return response.status(409).json({ message: 'Số điện thoại này đã được sử dụng bởi tài khoản khác' })
      }
    }

    const code = generateSixDigitOtp()
    const otpHash = hashOtp(code, { userId, channel, newValue: normalized })
    const expiresAt = new Date(Date.now() + OTP_TTL_MS)

    await pool.execute(
      `UPDATE contact_verification_requests
       SET consumed_at = CURRENT_TIMESTAMP
       WHERE user_id = ? AND channel = ? AND consumed_at IS NULL`,
      [userId, channel],
    )

    await pool.execute(
      `INSERT INTO contact_verification_requests (user_id, channel, new_value, otp_hash, attempts, expires_at)
       VALUES (?, ?, ?, ?, 0, ?)`,
      [userId, channel, normalized, otpHash, expiresAt],
    )

    if (channel === 'email') {
      void sendEmailVerificationCode({
        email: normalized,
        fullName: request._actorFullName || request.user.full_name || 'Bạn',
        code,
      }).catch((err) => {
        logger.warn('[CONTACT_VERIFY] Failed to send email OTP:', err?.message || err)
      })
      if (request._previousEmail && request._previousEmail.toLowerCase() !== normalized) {
        void sendSecurityAlertEmail({
          email: request._previousEmail,
          fullName: request._actorFullName || request.user.full_name || 'Bạn',
          subject: 'Cảnh báo bảo mật: Có yêu cầu đổi email tài khoản',
          title: 'Yêu cầu thay đổi địa chỉ email',
          description: 'Hệ thống vừa nhận được yêu cầu thay đổi email đăng nhập của tài khoản bạn. Nếu không phải bạn thực hiện, hãy đổi mật khẩu và kiểm tra phiên đăng nhập ngay.',
        }).catch(() => undefined)
      }
    } else if (process.env.NODE_ENV !== 'production') {
      logger.info(`[CONTACT_VERIFY] Dev phone OTP requested for user ${userId} (redacted)`)
    }

    return response.json({
      message:
        channel === 'email'
          ? 'Đã gửi mã xác minh 6 chữ số tới địa chỉ email mới'
          : 'Đã tạo mã xác minh số điện thoại mới',
      channel,
      expiresAt: expiresAt.toISOString(),
    })
  } catch (error) {
    next(error)
  }
}

async function confirmContactChange(request, response, next, channel) {
  const connection = await pool.getConnection()
  try {
    const userId = Number(request.user.id)
    const code = String(request.body?.code || '').trim()

    if (!/^\d{6}$/.test(code)) {
      return response.status(422).json({ message: 'Mã xác minh phải gồm đúng 6 chữ số' })
    }

    await connection.beginTransaction()
    const [rows] = await connection.execute(
      `SELECT id, new_value, otp_hash, attempts, expires_at
       FROM contact_verification_requests
       WHERE user_id = ? AND channel = ? AND consumed_at IS NULL
       ORDER BY id DESC
       LIMIT 1
       FOR UPDATE`,
      [userId, channel],
    )
    const reqRow = rows[0]
    if (!reqRow) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy yêu cầu xác minh đang chờ' })
    }
    if (new Date(reqRow.expires_at).getTime() <= Date.now()) {
      await connection.execute(
        `UPDATE contact_verification_requests SET consumed_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [reqRow.id],
      )
      await connection.commit()
      return response.status(410).json({ message: 'Mã xác minh đã hết hạn. Vui lòng gửi lại.' })
    }
    if (Number(reqRow.attempts) >= MAX_OTP_ATTEMPTS) {
      await connection.execute(
        `UPDATE contact_verification_requests SET consumed_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [reqRow.id],
      )
      await connection.commit()
      return response.status(429).json({ message: 'Bạn đã nhập sai quá số lần cho phép. Vui lòng yêu cầu mã mới.' })
    }

    const expectedHash = reqRow.otp_hash
    if (!timingSafeHexEqual(hashOtp(code, { userId, channel, newValue: reqRow.new_value }), expectedHash)) {
      await connection.execute(
        `UPDATE contact_verification_requests SET attempts = attempts + 1 WHERE id = ?`,
        [reqRow.id],
      )
      await connection.commit()
      return response.status(422).json({
        code: 'INVALID_OTP',
        message: 'Mã xác minh không chính xác',
      })
    }

    let previousEmail = null
    let actorFullName = null
    if (channel === 'email') {
      const [actorRows] = await connection.execute(
        `SELECT email, full_name FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE`,
        [userId],
      )
      previousEmail = actorRows[0]?.email || null
      actorFullName = actorRows[0]?.full_name || null
      const [dupRows] = await connection.execute(
        `SELECT id FROM users WHERE LOWER(email) = ? AND id <> ? AND deleted_at IS NULL LIMIT 1`,
        [reqRow.new_value, userId],
      )
      if (dupRows[0]) {
        await connection.rollback()
        return response.status(409).json({ message: 'Email này đã được sử dụng' })
      }
      await connection.execute(
        `UPDATE users SET email = ?, is_email_verified = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [reqRow.new_value, userId],
      )
      const currentSessionId = Number(request.user?.session_id)
      if (Number.isSafeInteger(currentSessionId) && currentSessionId > 0) {
        await connection.execute(
          `UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ? AND id <> ? AND revoked_at IS NULL`,
          [userId, currentSessionId],
        )
      } else {
        await connection.execute(
          `UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ? AND revoked_at IS NULL`,
          [userId],
        )
      }
    } else {
      const [dupRows] = await connection.execute(
        `SELECT id FROM users WHERE phone = ? AND id <> ? AND deleted_at IS NULL LIMIT 1`,
        [reqRow.new_value, userId],
      )
      if (dupRows[0]) {
        await connection.rollback()
        return response.status(409).json({ message: 'Số điện thoại này đã được sử dụng' })
      }
      await connection.execute(
        `UPDATE users SET phone = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [reqRow.new_value, userId],
      )
    }

    await connection.execute(
      `UPDATE contact_verification_requests SET consumed_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [reqRow.id],
    )
    await connection.commit()
    invalidateUserSessionCache(userId)

    if (channel === 'email') {
      const currentSessionId = Number(request.user?.session_id)
      await Promise.resolve(
        disconnectUserSessions(userId, {
          ...(Number.isSafeInteger(currentSessionId) && currentSessionId > 0
            ? { excludeSessionId: currentSessionId }
            : {}),
          reason: 'email_changed',
          message: 'Email tài khoản đã được thay đổi trên thiết bị khác.',
        }),
      ).catch(() => undefined)
      if (previousEmail && previousEmail.toLowerCase() !== String(reqRow.new_value).toLowerCase()) {
        void sendSecurityAlertEmail({
          email: previousEmail,
          fullName: actorFullName || 'Bạn',
          subject: 'Cảnh báo bảo mật: Email tài khoản đã được thay đổi',
          title: 'Email đăng nhập đã được cập nhật',
          description: 'Địa chỉ email đăng nhập của tài khoản bạn vừa được thay đổi và các phiên khác đã bị đăng xuất.',
        }).catch(() => undefined)
      }
    }

    return response.json({
      message: channel === 'email' ? 'Đã cập nhật và xác minh email mới' : 'Đã cập nhật số điện thoại mới',
      channel,
      value: reqRow.new_value,
    })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    next(error)
  } finally {
    connection.release()
  }
}

async function requestEmailChange(request, response, next) {
  return requestContactChange(request, response, next, 'email')
}

async function confirmEmailChange(request, response, next) {
  return confirmContactChange(request, response, next, 'email')
}

async function requestPhoneChange(request, response, next) {
  return requestContactChange(request, response, next, 'phone')
}

async function confirmPhoneChange(request, response, next) {
  return confirmContactChange(request, response, next, 'phone')
}

async function exportMyData(request, response, next) {
  try {
    const userId = Number(request.user.id)

    const [[profileRows], [contactRows], [postRows], [ticketRows], [sessionRows]] = await Promise.all([
      pool.execute(
        `SELECT public_id, full_name, display_name, handle, email, phone, bio, gender,
                role, plan_tier, is_email_verified, two_factor_enabled,
                show_activity_status, show_bio, show_phone, show_address,
                show_gender, show_birth_date, show_status_message,
                show_typing_indicator, show_read_receipts, created_at, updated_at
         FROM users
         WHERE id = ? AND deleted_at IS NULL
         LIMIT 1`,
        [userId],
      ),
      pool.execute(
        `SELECT u.public_id, u.full_name, u.handle, c.status, c.nickname, c.created_at
         FROM contacts c
         INNER JOIN users u ON u.id = c.contact_user_id
         WHERE c.owner_user_id = ?
         ORDER BY c.created_at DESC
         LIMIT 500`,
        [userId],
      ),
      pool.execute(
        `SELECT id, content, privacy, likes_count, comments_count, created_at, updated_at
         FROM profile_posts
         WHERE user_id = ? AND deleted_at IS NULL
         ORDER BY created_at DESC
         LIMIT 500`,
        [userId],
      ).catch(() => [[]]),
      pool.execute(
        `SELECT ticket_code, category, subject, message, status, priority, admin_reply, created_at
         FROM support_tickets
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 200`,
        [userId],
      ).catch(() => [[]]),
      pool.execute(
        `SELECT id, device_name, user_agent, created_at, updated_at, revoked_at
         FROM user_sessions
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 50`,
        [userId],
      ).catch(() => [[]]),
    ])

    const payload = {
      exportedAt: new Date().toISOString(),
      account: profileRows[0] || null,
      contacts: contactRows || [],
      posts: postRows || [],
      supportTickets: ticketRows || [],
      sessions: sessionRows || [],
    }

    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.setHeader('Content-Disposition', 'attachment; filename="tduyymessage-data-export.json"')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    return response.send(JSON.stringify(payload, null, 2))
  } catch (error) {
    next(error)
  }
}

async function listMyOauthAccounts(request, response, next) {
  try {
    const userId = Number(request.user.id)
    const [[userRows], [oauthRows]] = await Promise.all([
      pool.execute(`SELECT (password_hash IS NOT NULL AND password_hash <> '') AS has_password FROM users WHERE id = ? LIMIT 1`, [userId]),
      pool.execute(
        `SELECT provider, email, created_at, updated_at
         FROM user_oauth_accounts
         WHERE user_id = ?
         ORDER BY provider ASC`,
        [userId],
      ),
    ])
    return response.json({
      hasPassword: Boolean(userRows[0]?.has_password),
      accounts: (oauthRows || []).map((row) => ({
        provider: row.provider,
        email: row.email || null,
        linkedAt: row.created_at,
      })),
    })
  } catch (error) {
    next(error)
  }
}

async function unlinkMyOauthAccount(request, response, next) {
  const connection = await pool.getConnection()
  try {
    const userId = Number(request.user.id)
    const provider = String(request.params.provider || '').trim().toLowerCase()
    if (!ALLOWED_OAUTH_PROVIDERS.has(provider)) {
      return response.status(400).json({ message: 'Nhà cung cấp OAuth không hợp lệ' })
    }

    await connection.beginTransaction()
    const [userRows] = await connection.execute(
      `SELECT (password_hash IS NOT NULL AND password_hash <> '') AS has_password
       FROM users WHERE id = ? LIMIT 1 FOR UPDATE`,
      [userId],
    )
    const [oauthRows] = await connection.execute(
      `SELECT id, provider FROM user_oauth_accounts WHERE user_id = ? FOR UPDATE`,
      [userId],
    )

    const target = (oauthRows || []).find((r) => r.provider === provider)
    if (!target) {
      await connection.rollback()
      return response.status(404).json({ message: 'Tài khoản chưa liên kết nhà cung cấp này' })
    }

    const hasPassword = Boolean(userRows[0]?.has_password)
    if (!hasPassword && (oauthRows || []).length <= 1) {
      await connection.rollback()
      return response.status(409).json({
        code: 'LAST_AUTH_METHOD',
        message: 'Bạn cần đặt mật khẩu trước khi hủy liên kết phương thức đăng nhập cuối cùng',
      })
    }

    await connection.execute(
      `DELETE FROM user_oauth_accounts WHERE id = ? AND user_id = ?`,
      [target.id, userId],
    )
    await connection.commit()
    return response.json({ message: `Đã hủy liên kết ${provider}`, provider })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    next(error)
  } finally {
    connection.release()
  }
}

module.exports = {
  confirmEmailChange,
  confirmPhoneChange,
  exportMyData,
  listMyOauthAccounts,
  requestEmailChange,
  requestPhoneChange,
  unlinkMyOauthAccount,
}
