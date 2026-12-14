const bcrypt = require('bcryptjs')
const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const {
  validateForgotPasswordPayload,
  validateLoginPayload,
  validateRegisterPayload,
  validateResendVerificationPayload,
  validateResetPasswordPayload,
  validateVerificationPayload,
} = require('../../utils/validation')
const { sendSecurityAlertEmail } = require('../../services/mail.service')
const {
  deletePushSubscription,
  deletePushSubscriptionsByUser,
} = require('../../services/push.service')
const {
  invalidateTokenCache,
  invalidateUserSessionCache,
} = require('../../middleware/auth.middleware')
const { getSystemSettings } = require('../../services/platformSettings.service')
const {
  emitPresenceChanged,
  updateUserPresenceFromSessions,
} = require('../../services/presence.service')
const { toPublicUser } = require('../../utils/userDto')
const logger = require('../../utils/logger')
const {
  MAX_OTP_ATTEMPTS,
  completeAuthenticatedLogin,
  createPasswordResetCode,
  createVerificationCode,
  createVerificationToken,
  deliverEmailVerificationCode,
  deliverPasswordResetCode,
  ensureOtpAttemptColumnsOnce,
  findExistingUser,
  getTokenFromRequest,
  getUnverifiedChannels,
  getUserByEmail,
  getUserById,
  hashPasswordResetCode,
  hashToken,
  hashVerificationCode,
  isVerificationRequired,
  issueTwoFactorLoginChallenge,
} = require('../../services/auth/authSession.service')

async function verifyRecaptchaToken(recaptchaToken, remoteIp) {
  // Tạm thời vô hiệu hóa reCAPTCHA mặc định; bật lại bằng RECAPTCHA_ENABLED=true + RECAPTCHA_SECRET_KEY
  if (process.env.RECAPTCHA_ENABLED !== 'true') return true
  const secret = process.env.RECAPTCHA_SECRET_KEY
  if (!secret) return true
  if (!recaptchaToken || typeof recaptchaToken !== 'string') return false

  try {
    const body = new URLSearchParams({ secret, response: recaptchaToken })
    if (remoteIp) body.set('remoteip', remoteIp)
    const response = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(8000),
    })
    const result = await response.json()
    return Boolean(result?.success)
  } catch (error) {
    logger.warn('reCAPTCHA verification failed:', error?.message || error)
    return false
  }
}

async function register(request, response, next) {
  let connection

  try {
    const sysSettings = await getSystemSettings()
    if (!sysSettings.allowRegistration) {
      return response.status(403).json({
        code: 'REGISTRATION_DISABLED',
        message: 'Hệ thống hiện đang tạm đóng đăng ký tài khoản mới!',
      })
    }

    const recaptchaOk = await verifyRecaptchaToken(request.body?.recaptchaToken, request.ip)
    if (!recaptchaOk) {
      return response.status(400).json({
        message: 'Xác minh reCAPTCHA không hợp lệ. Vui lòng thử lại!',
      })
    }

    const validation = validateRegisterPayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu đăng ký không hợp lệ!',
        errors: validation.errors,
      })
    }

    const { fullName, email, phone, gender, password } = validation.data
    const existingUser = await findExistingUser(email, phone)

    if (existingUser) {
      const errors = {}

      if (existingUser.email === email) {
        errors.email = 'Email này đã được sử dụng!'
      }

      if (phone && existingUser.phone === phone) {
        errors.phone = 'Số điện thoại này đã được sử dụng!'
      }

      return response.status(409).json({
        message: 'Tài khoản đã tồn tại!',
        errors,
      })
    }

    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS || 10)
    const passwordHash = await bcrypt.hash(password, saltRounds)
    const publicId = randomUUID()
    const verificationCode = createVerificationCode()

    await ensureOtpAttemptColumnsOnce()
    connection = await pool.getConnection()
    await connection.beginTransaction()

    const [result] = await connection.execute(
      `INSERT INTO users (
        public_id,
        full_name,
        display_name,
        email,
        phone,
        gender,
        password_hash,
        presence,
        role,
        is_email_verified,
        is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'offline', 'user', 0, 1)`,
      [publicId, fullName, fullName, email, phone, gender, passwordHash],
    )

    await createVerificationToken({
      userId: result.insertId,
      email,
      channel: 'email',
      code: verificationCode,
      connection,
    })

    await connection.commit()
    connection.release()
    connection = null

    const createdUser = await getUserById(result.insertId)
    const mailResult = await deliverEmailVerificationCode({
      code: verificationCode,
      email,
      fullName,
    })

    return response.status(201).json({
      message: mailResult.failed
        ? 'Đăng ký tài khoản thành công, nhưng chưa gửi được Email xác thực. Vui lòng thử gửi lại mã OTP!'
        : mailResult.skipped
          ? 'Đăng ký thành công! Vui lòng nhập mã xác thực Email (đang hiển thị ở môi trường phát triển).'
          : 'Đăng ký thành công! Vui lòng kiểm tra Email để nhập mã OTP kích hoạt tài khoản.',
      requiresVerification: true,
      user: toPublicUser(createdUser),
      verification: {
        requiredChannels: ['email'],
        emailCode: mailResult.skipped ? verificationCode : null,
      },
    })
  } catch (error) {
    if (connection) {
      await connection.rollback().catch(() => undefined)
      connection.release()
    }

    if (error.code === 'ER_DUP_ENTRY') {
      error.statusCode = 409
      error.message = 'Email hoặc số điện thoại này đã được sử dụng!'
    }

    next(error)
  }
}

async function login(request, response, next) {
  try {
    const validation = validateLoginPayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu đăng nhập không hợp lệ!',
        errors: validation.errors,
      })
    }

    const recaptchaOk = await verifyRecaptchaToken(request.body?.recaptchaToken, request.ip)
    if (!recaptchaOk) {
      return response.status(400).json({
        message: 'Xác minh reCAPTCHA không hợp lệ. Vui lòng thử lại!',
      })
    }

    const { email, password } = validation.data
    const user = await getUserByEmail(email)

    if (!user) {
      return response.status(401).json({
        message: 'Email hoặc mật khẩu không đúng!',
      })
    }

    const isPasswordValid = user.password_hash
      ? await bcrypt.compare(password, user.password_hash)
      : false

    if (!isPasswordValid) {
      return response.status(401).json({
        message: 'Email hoặc mật khẩu không đúng!',
      })
    }

    if (!user.is_active) {
      return response.status(403).json({
        message: 'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết!',
      })
    }

    const sysSettings = await getSystemSettings()
    if (sysSettings.maintenanceMode && user.role !== 'admin' && user.role !== 'owner') {
      return response.status(503).json({
        code: 'MAINTENANCE_MODE',
        message: 'Hệ thống đang bảo trì. Vui lòng quay lại sau!',
      })
    }

    if (isVerificationRequired(user)) {
      return response.status(403).json({
        code: 'EMAIL_VERIFICATION_REQUIRED',
        email: user.email,
        message: 'Tài khoản chưa xác thực Email. Vui lòng nhập mã OTP để kích hoạt tài khoản!',
        verification: {
          requiredChannels: getUnverifiedChannels(user),
        },
      })
    }

    if (user.two_factor_enabled) {
      return issueTwoFactorLoginChallenge(user, response)
    }

    return completeAuthenticatedLogin(user, request, response, {
      loginMessage: 'Đăng nhập thành công!',
    })
  } catch (error) {
    next(error)
  }
}

async function verifyAccount(request, response, next) {
  try {
    const validation = validateVerificationPayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu xác thực không hợp lệ!',
        errors: validation.errors,
      })
    }

    const { channel, code, email } = validation.data
    const user = await getUserByEmail(email)

    if (!user || !user.is_active) {
      return response.status(404).json({
        message: 'Không tìm thấy tài khoản cần xác thực!',
      })
    }

    if (user.is_email_verified) {
      return response.json({
        message: 'Email này đã được xác thực trước đó!',
        user: toPublicUser(user),
        verification: { requiredChannels: getUnverifiedChannels(user) },
      })
    }

    await ensureOtpAttemptColumnsOnce()
    const tokenHash = hashVerificationCode(email, channel, code)
    const [rows] = await pool.execute(
      `SELECT id, token_hash, failed_attempts, expires_at, used_at
      FROM user_verification_tokens
      WHERE user_id = ? AND channel = ? AND used_at IS NULL
      ORDER BY id DESC
      LIMIT 1`,
      [user.id, channel],
    )
    const latestToken = rows[0] || null

    if (!latestToken || latestToken.used_at || new Date(latestToken.expires_at).getTime() <= Date.now()) {
      return response.status(400).json({
        message: 'Mã xác thực không hợp lệ hoặc đã hết hạn!',
      })
    }

    if (Number(latestToken.failed_attempts || 0) >= MAX_OTP_ATTEMPTS) {
      await pool.execute('UPDATE user_verification_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?', [latestToken.id])
      return response.status(429).json({
        message: 'Bạn đã nhập sai mã xác thực quá nhiều lần. Vui lòng yêu cầu gửi lại mã mới!',
      })
    }

    if (latestToken.token_hash !== tokenHash) {
      const nextAttempts = Number(latestToken.failed_attempts || 0) + 1
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        await pool.execute(
          'UPDATE user_verification_tokens SET failed_attempts = ?, used_at = CURRENT_TIMESTAMP WHERE id = ?',
          [nextAttempts, latestToken.id],
        )
        return response.status(429).json({
          message: 'Bạn đã nhập sai mã xác thực quá 5 lần. Vui lòng yêu cầu gửi lại mã mới!',
        })
      }
      await pool.execute(
        'UPDATE user_verification_tokens SET failed_attempts = ? WHERE id = ?',
        [nextAttempts, latestToken.id],
      )
      return response.status(400).json({
        message: 'Mã xác thực không đúng!',
      })
    }

    await pool.execute(
      `UPDATE users
      SET is_email_verified = 1,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [user.id],
    )

    await pool.execute(
      `UPDATE user_verification_tokens
      SET used_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [latestToken.id],
    )

    const updatedUser = await getUserByEmail(email)

    return response.json({
      message: 'Xác thực Email thành công! Bạn có thể đăng nhập ngay.',
      user: toPublicUser(updatedUser),
      verification: {
        requiredChannels: getUnverifiedChannels(updatedUser),
      },
    })
  } catch (error) {
    next(error)
  }
}

async function resendVerification(request, response, next) {
  try {
    const validation = validateResendVerificationPayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu gửi lại mã không hợp lệ!',
        errors: validation.errors,
      })
    }

    const { channel, email } = validation.data
    const user = await getUserByEmail(email)

    if (!user || !user.is_active) {
      return response.status(404).json({
        message: 'Không tìm thấy tài khoản cần xác thực!',
      })
    }

    if (user.is_email_verified) {
      return response.json({
        message: 'Email này đã được xác thực trước đó!',
      })
    }

    await ensureOtpAttemptColumnsOnce()
    const code = createVerificationCode()
    await createVerificationToken({
      channel,
      code,
      email,
      userId: user.id,
    })

    const mailResult = await deliverEmailVerificationCode({
      code,
      email,
      fullName: user.full_name,
    })

    return response.json({
      message: mailResult.failed
        ? 'Chưa gửi được mã xác thực Email. Vui lòng thử lại sau ít phút!'
        : mailResult.skipped
          ? 'Đã tạo lại mã xác thực Email! Mã đang hiển thị ở môi trường phát triển!'
          : 'Đã gửi lại mã xác thực Email! Vui lòng kiểm tra Email của bạn!',
      verificationCode: mailResult.skipped ? code : null,
    })
  } catch (error) {
    next(error)
  }
}

async function forgotPassword(request, response, next) {
  try {
    const recaptchaOk = await verifyRecaptchaToken(request.body?.recaptchaToken, request.ip)
    if (!recaptchaOk) {
      return response.status(400).json({
        message: 'Xác minh reCAPTCHA không hợp lệ. Vui lòng thử lại!',
      })
    }

    const validation = validateForgotPasswordPayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu quên mật khẩu không hợp lệ!',
        errors: validation.errors,
      })
    }

    await ensureOtpAttemptColumnsOnce()
    const { email } = validation.data
    const user = await getUserByEmail(email)
    let devResetCode = null
    let mailResult = { skipped: true, failed: false }

    if (user && user.is_active) {
      const code = createPasswordResetCode()
      const tokenHash = hashPasswordResetCode(email, code)
      const expiresAt = new Date(Date.now() + 1000 * 60 * 30)

      await pool.execute(
        `UPDATE password_reset_tokens
        SET used_at = CURRENT_TIMESTAMP
        WHERE user_id = ? AND used_at IS NULL`,
        [user.id],
      )

      await pool.execute(
        `INSERT INTO password_reset_tokens (
          user_id,
          token_hash,
          expires_at
        ) VALUES (?, ?, ?)`,
        [user.id, tokenHash, expiresAt],
      )

      mailResult = await deliverPasswordResetCode({
        email: user.email,
        fullName: user.full_name,
        code,
      })

      if (mailResult.skipped) {
        devResetCode = code
      }
    }

    return response.json({
      message: mailResult.failed
        ? 'Chưa gửi được mã đặt lại mật khẩu. Vui lòng thử lại sau ít phút!'
        : mailResult.skipped && devResetCode
          ? 'Đã tạo mã đặt lại mật khẩu! Mã đang hiển thị ở môi trường phát triển!'
          : 'Nếu Email tồn tại, hệ thống đã gửi mã đặt lại mật khẩu!',
      resetCode: devResetCode,
    })
  } catch (error) {
    next(error)
  }
}

async function resetPassword(request, response, next) {
  let connection = null
  let transactionOpen = false
  try {
    await ensureOtpAttemptColumnsOnce()
    const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : ''
    const token = typeof request.body?.token === 'string' ? request.body.token.trim() : ''
    const tokenHash = email && token ? hashPasswordResetCode(email, token) : ''

    connection = await pool.getConnection()
    await connection.beginTransaction()
    transactionOpen = true

    // Lock the OTP and joined user until consumption or the failed count commits.
    const [rows] = email
      ? await connection.execute(
        `SELECT
            password_reset_tokens.id,
            password_reset_tokens.user_id,
            password_reset_tokens.token_hash,
            password_reset_tokens.failed_attempts,
            password_reset_tokens.expires_at,
            password_reset_tokens.used_at,
            users.full_name,
            users.email,
            users.is_active
          FROM password_reset_tokens
          INNER JOIN users ON users.id = password_reset_tokens.user_id
          WHERE users.email = ?
            AND users.deleted_at IS NULL
            AND password_reset_tokens.used_at IS NULL
          ORDER BY password_reset_tokens.id DESC
          LIMIT 1 FOR UPDATE`,
        [email],
      )
      : [[]]
    const resetToken = rows[0] || null
    const validation = validateResetPasswordPayload(request.body, {
      fullName: resetToken?.full_name || '',
      email: resetToken?.email || email,
    })

    if (!validation.isValid) {
      await connection.rollback()
      transactionOpen = false
      return response.status(422).json({
        message: 'Dữ liệu đặt lại mật khẩu không hợp lệ!',
        errors: validation.errors,
      })
    }

    if (
      !resetToken ||
      !resetToken.is_active ||
      resetToken.used_at ||
      new Date(resetToken.expires_at).getTime() <= Date.now()
    ) {
      await connection.rollback()
      transactionOpen = false
      return response.status(400).json({
        message: 'Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn!',
      })
    }

    if (Number(resetToken.failed_attempts || 0) >= MAX_OTP_ATTEMPTS) {
      await connection.execute('UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?', [resetToken.id])
      await connection.commit()
      transactionOpen = false
      return response.status(429).json({
        message: 'Bạn đã nhập sai mã đặt lại mật khẩu quá nhiều lần. Vui lòng yêu cầu gửi lại mã mới!',
      })
    }

    if (resetToken.token_hash !== tokenHash) {
      const nextAttempts = Number(resetToken.failed_attempts || 0) + 1
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        await connection.execute(
          'UPDATE password_reset_tokens SET failed_attempts = ?, used_at = CURRENT_TIMESTAMP WHERE id = ?',
          [nextAttempts, resetToken.id],
        )
        await connection.commit()
        transactionOpen = false
        return response.status(429).json({
          message: 'Bạn đã nhập sai mã đặt lại mật khẩu quá 5 lần. Vui lòng yêu cầu mã mới!',
        })
      }
      await connection.execute(
        'UPDATE password_reset_tokens SET failed_attempts = ? WHERE id = ?',
        [nextAttempts, resetToken.id],
      )
      await connection.commit()
      transactionOpen = false
      return response.status(400).json({
        message: 'Mã đặt lại mật khẩu không đúng!',
      })
    }

    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS || 10)
    const passwordHash = await bcrypt.hash(validation.data.password, saltRounds)

    await connection.execute(
      `UPDATE users
      SET password_hash = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [passwordHash, resetToken.user_id],
    )

    // Older outstanding codes must not become usable after the newest is consumed.
    await connection.execute(
      `UPDATE password_reset_tokens
      SET used_at = CURRENT_TIMESTAMP
      WHERE user_id = ? AND used_at IS NULL`,
      [resetToken.user_id],
    )

    await connection.execute(
      `UPDATE user_sessions
      SET revoked_at = CURRENT_TIMESTAMP
      WHERE user_id = ? AND revoked_at IS NULL`,
      [resetToken.user_id],
    )

    await connection.commit()
    transactionOpen = false
    connection.release()
    connection = null

    invalidateUserSessionCache(resetToken.user_id)
    await deletePushSubscriptionsByUser(resetToken.user_id).catch(() => undefined)
    await updateUserPresenceFromSessions(resetToken.user_id)

    sendSecurityAlertEmail({
      email: resetToken.email,
      fullName: resetToken.full_name,
      subject: 'Cảnh báo bảo mật: Mật khẩu vừa được đặt lại',
      title: 'Mật khẩu tài khoản đã được đặt lại',
      description: 'Mật khẩu tài khoản Inbox System của bạn vừa được đặt lại và tất cả các phiên đăng nhập khác đã được đăng xuất.',
    }).catch(() => undefined)

    return response.json({
      message: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới!',
    })
  } catch (error) {
    if (connection && transactionOpen) {
      try {
        await connection.rollback()
      } catch {
        // A failed rollback must not return an open transaction to the pool.
        connection.destroy()
        connection = null
      }
    }
    next(error)
  } finally {
    if (connection) connection.release()
  }
}

async function logout(request, response, next) {
  try {
    const token = getTokenFromRequest(request)

    if (token) {
      await pool.execute(
        `UPDATE user_sessions
        SET revoked_at = CURRENT_TIMESTAMP
        WHERE refresh_token_hash = ? AND user_id = ?`,
        [hashToken(token), request.user.id],
      )
      invalidateTokenCache(token)
    }

    if (request.user?.session_id) {
      await deletePushSubscriptionsByUser(request.user.id, request.user.session_id).catch(() => undefined)
    }
    const endpoint = typeof request.body?.endpoint === 'string' ? request.body.endpoint.trim() : ''
    if (endpoint && endpoint.length <= 1024) {
      await deletePushSubscription(request.user.id, endpoint).catch(() => undefined)
    }

    await updateUserPresenceFromSessions(request.user.id)

    response.json({
      message: 'Đăng xuất thành công!',
    })
  } catch (error) {
    next(error)
  }
}

async function touchPresence(request, response, next) {
  try {
    await pool.execute(
      `UPDATE users
      SET presence = 'online',
        last_seen_at = CURRENT_TIMESTAMP,
        online_since = COALESCE(online_since, CURRENT_TIMESTAMP),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [request.user.id],
    )
    await emitPresenceChanged(request.user.id, 'online')

    response.json({
      presence: 'online',
    })
  } catch (error) {
    next(error)
  }
}

function getAuthConfig(_request, response) {
  response.json({
    googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID),
    facebookEnabled: Boolean(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET),
    recaptchaEnabled: process.env.RECAPTCHA_ENABLED === 'true' && Boolean(process.env.RECAPTCHA_SECRET_KEY),
  })
}

module.exports = {
  forgotPassword,
  getAuthConfig,
  login,
  logout,
  register,
  resendVerification,
  resetPassword,
  touchPresence,
  verifyAccount,
}
