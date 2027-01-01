const { hashPassword, verifyPassword, needsPasswordRehash } = require('../../utils/passwordHash')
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
const { recordLoginAttemptSafely } = require('../../services/security/loginAnomaly.service')
const {
  deletePushSubscription,
  deletePushSubscriptionsByUser,
} = require('../../services/push.service')
const {
  invalidateSessionCacheById,
  invalidateTokenCache,
  invalidateUserSessionCache,
} = require('../../middleware/auth.middleware')
const {
  clearRefreshTokenCookie,
  getRefreshTokenFromCookie,
} = require('../../services/auth/refreshCookie.service')
const { disconnectUserSessions } = require('../../realtime/socket')
const { getSystemSettings } = require('../../services/platformSettings.service')
const {
  cancelAccountRecoveryChallenge,
  guardAccountLifecycleOnLogin,
  recoverAccountWithToken,
} = require('../../services/user/accountLifecycle.service')
const {
  emitPresenceChanged,
  updateUserPresenceFromSessions,
} = require('../../services/presence.service')
const { toPublicUser } = require('../../utils/userDto')
const logger = require('../../utils/logger')
const {
  MAX_OTP_ATTEMPTS,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_MS,
  completeAuthenticatedLogin,
  createPasswordResetCode,
  createVerificationCode,
  createVerificationToken,
  deliverEmailVerificationCode,
  deliverPasswordResetCode,
  ensureOtpAttemptColumnsOnce,
  findExistingUser,
  getPasswordResetCooldownSeconds,
  getTokenFromRequest,
  getUnverifiedChannels,
  getUserByEmail,
  getUserById,
  getUserByPhone,
  getVerificationCooldownSeconds,
  hashPasswordResetCode,
  hashToken,
  hashVerificationCode,
  hashesEqual,
  isVerificationRequired,
  issueTwoFactorLoginChallenge,
  rotateRefreshSession,
} = require('../../services/auth/authSession.service')

const MAX_FORGOT_COOLDOWN_ENTRIES = 5_000
const forgotPasswordCooldownUntil = new Map()

function pruneForgotCooldownMap(now = Date.now()) {
  if (forgotPasswordCooldownUntil.size < MAX_FORGOT_COOLDOWN_ENTRIES) return
  for (const [key, until] of forgotPasswordCooldownUntil.entries()) {
    if (until <= now) forgotPasswordCooldownUntil.delete(key)
  }
  while (forgotPasswordCooldownUntil.size >= MAX_FORGOT_COOLDOWN_ENTRIES) {
    const oldestKey = forgotPasswordCooldownUntil.keys().next().value
    if (oldestKey === undefined) break
    forgotPasswordCooldownUntil.delete(oldestKey)
  }
}

function getTrackedForgotCooldownSeconds(email) {
  const now = Date.now()
  pruneForgotCooldownMap(now)
  const until = forgotPasswordCooldownUntil.get(email) || 0
  if (until <= now) {
    forgotPasswordCooldownUntil.delete(email)
    return 0
  }
  return Math.max(1, Math.ceil((until - now) / 1000))
}

function recordForgotCooldown(email) {
  const now = Date.now()
  pruneForgotCooldownMap(now)
  forgotPasswordCooldownUntil.delete(email)
  forgotPasswordCooldownUntil.set(email, now + OTP_RESEND_COOLDOWN_SECONDS * 1000)
}

function isDevMailFallbackExposed(mailResult) {
  return Boolean(mailResult?.skipped && process.env.NODE_ENV !== 'production')
}

function isRecaptchaEnabled(env = process.env) {
  return String(env.RECAPTCHA_ENABLED || '').trim().toLowerCase() === 'true'
}

function getRecaptchaSecret(env = process.env) {
  return String(env.RECAPTCHA_SECRET_KEY || '').trim()
}

function getRecaptchaAllowedHostnames(env = process.env) {
  return String(env.RECAPTCHA_ALLOWED_HOSTNAMES || '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean)
}

async function verifyRecaptchaToken(recaptchaToken, remoteIp, options = {}) {
  const env = options.env || process.env
  if (!isRecaptchaEnabled(env)) {
    return { ok: true, skipped: true }
  }

  const secret = getRecaptchaSecret(env)
  if (!secret) {
    logger.error('reCAPTCHA misconfigured: RECAPTCHA_ENABLED=true but RECAPTCHA_SECRET_KEY is missing')
    return {
      ok: false,
      statusCode: 503,
      code: 'RECAPTCHA_MISCONFIGURED',
      message: 'Hệ thống xác minh reCAPTCHA chưa được cấu hình đầy đủ. Vui lòng thử lại sau.',
    }
  }

  const normalizedToken = typeof recaptchaToken === 'string' ? recaptchaToken.trim() : ''
  if (!normalizedToken) {
    return {
      ok: false,
      statusCode: 400,
      code: 'RECAPTCHA_REQUIRED',
      message: 'Vui lòng hoàn tất xác minh reCAPTCHA trước khi tiếp tục.',
    }
  }

  const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch : null)
  if (!fetchImpl) {
    logger.error('reCAPTCHA unavailable: global fetch is not available in this runtime')
    return {
      ok: false,
      statusCode: 503,
      code: 'RECAPTCHA_UNAVAILABLE',
      message: 'Không thể kết nối dịch vụ xác minh reCAPTCHA. Vui lòng thử lại sau.',
    }
  }

  try {
    const body = new URLSearchParams({ secret, response: normalizedToken })
    if (remoteIp) body.set('remoteip', remoteIp)
    const response = await fetchImpl('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(8000),
    })

    if (!response.ok) {
      logger.warn('reCAPTCHA siteverify returned non-OK status:', response.status)
      return {
        ok: false,
        statusCode: 503,
        code: 'RECAPTCHA_UNAVAILABLE',
        message: 'Không thể kết nối dịch vụ xác minh reCAPTCHA. Vui lòng thử lại sau.',
      }
    }

    const result = await response.json()
    if (!result?.success) {
      const errorCodes = Array.isArray(result?.['error-codes']) ? result['error-codes'] : []
      logger.warn('reCAPTCHA verification rejected:', errorCodes)
      return {
        ok: false,
        statusCode: 400,
        code: 'RECAPTCHA_INVALID',
        message: 'Xác minh reCAPTCHA không hợp lệ. Vui lòng thử lại.',
        errorCodes,
      }
    }

    const allowedHostnames = getRecaptchaAllowedHostnames(env)
    if (allowedHostnames.length > 0) {
      const verifiedHostname = String(result?.hostname || '').trim().toLowerCase()
      if (!verifiedHostname || !allowedHostnames.includes(verifiedHostname)) {
        logger.warn('reCAPTCHA hostname mismatch:', verifiedHostname)
        return {
          ok: false,
          statusCode: 400,
          code: 'RECAPTCHA_INVALID',
          message: 'Xác minh reCAPTCHA không hợp lệ. Vui lòng thử lại.',
        }
      }
    }

    return { ok: true, hostname: result?.hostname || null }
  } catch (error) {
    logger.warn('reCAPTCHA verification failed:', error?.message || error)
    return {
      ok: false,
      statusCode: 503,
      code: 'RECAPTCHA_UNAVAILABLE',
      message: 'Không thể kết nối dịch vụ xác minh reCAPTCHA. Vui lòng thử lại sau.',
    }
  }
}

function sendRecaptchaFailure(response, result) {
  return response.status(result.statusCode || 400).json({
    code: result.code || 'RECAPTCHA_INVALID',
    message: result.message || 'Xác minh reCAPTCHA không hợp lệ. Vui lòng thử lại.',
  })
}

async function register(request, response, next) {
  let connection

  try {
    const sysSettings = await getSystemSettings()
    if (!sysSettings.allowRegistration) {
      return response.status(403).json({
        code: 'REGISTRATION_DISABLED',
        message: 'Hệ thống hiện đang tạm đóng đăng ký tài khoản mới',
      })
    }

    const validation = validateRegisterPayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu đăng ký không hợp lệ',
        errors: validation.errors,
      })
    }

    const recaptchaResult = await verifyRecaptchaToken(request.body?.recaptchaToken, request.ip)
    if (!recaptchaResult.ok) {
      return sendRecaptchaFailure(response, recaptchaResult)
    }

    const { fullName, email, phone, gender, password } = validation.data
    const existingUser = await findExistingUser(email, phone)

    if (existingUser) {
      const errors = {}

      if (existingUser.emailExists || existingUser.email === email) {
        errors.email = 'Email này đã được sử dụng'
      }

      if (phone && (existingUser.phoneExists || existingUser.phone === phone)) {
        errors.phone = 'Số điện thoại này đã được sử dụng'
      }

      return response.status(409).json({
        message: 'Tài khoản đã tồn tại',
        errors,
      })
    }

    const passwordHash = await hashPassword(password)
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
    const devEmailCode = isDevMailFallbackExposed(mailResult) ? verificationCode : null

    return response.status(201).json({
      message: mailResult.failed
        ? 'Đăng ký tài khoản thành công, nhưng chưa gửi được Email xác thực. Vui lòng thử gửi lại mã OTP.'
        : devEmailCode
          ? 'Đăng ký thành công. Vui lòng nhập mã xác thực Email (đang hiển thị ở môi trường phát triển).'
          : 'Đăng ký thành công. Vui lòng kiểm tra Email để nhập mã OTP kích hoạt tài khoản.',
      requiresVerification: true,
      user: toPublicUser(createdUser),
      verification: {
        requiredChannels: ['email'],
        emailCode: devEmailCode,
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
        resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        emailDeliveryFailed: Boolean(mailResult.failed),
      },
    })
  } catch (error) {
    if (connection) {
      await connection.rollback().catch(() => undefined)
      connection.release()
    }

    if (error.code === 'ER_DUP_ENTRY') {
      error.statusCode = 409
      error.message = 'Email hoặc số điện thoại này đã được sử dụng'
    }

    next(error)
  }
}

async function login(request, response, next) {
  try {
    const validation = validateLoginPayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu đăng nhập không hợp lệ',
        errors: validation.errors,
      })
    }

    const recaptchaResult = await verifyRecaptchaToken(request.body?.recaptchaToken, request.ip)
    if (!recaptchaResult.ok) {
      return sendRecaptchaFailure(response, recaptchaResult)
    }

    const { email, phone, type, password } = validation.data
    const user =
      type === 'phone' && phone
        ? await getUserByPhone(phone)
        : await getUserByEmail(email)

    if (!user) {
      return response.status(401).json({
        message: 'Email, số điện thoại hoặc mật khẩu không đúng',
      })
    }

    const isPasswordValid = user.password_hash
      ? await verifyPassword(password, user.password_hash)
      : false

    if (isPasswordValid && needsPasswordRehash(user.password_hash)) {
      // Transparently upgrade legacy bcrypt hashes to non-blocking scrypt after successful password verification.
      hashPassword(password)
        .then((upgradedHash) =>
          pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [upgradedHash, user.id]),
        )
        .catch(() => undefined)
    }

    if (!isPasswordValid) {
      recordLoginAttemptSafely({
        userId: user.id,
        authMethod: 'password',
        outcome: 'failed_password',
        request,
      })
      return response.status(401).json({
        message: 'Email, số điện thoại hoặc mật khẩu không đúng',
      })
    }

    if (!user.is_active) {
      return response.status(403).json({
        code: 'ACCOUNT_DISABLED',
        message: 'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết.',
      })
    }

    const sysSettings = await getSystemSettings()
    if (sysSettings.maintenanceMode && user.role !== 'admin' && user.role !== 'owner') {
      return response.status(503).json({
        code: 'MAINTENANCE_MODE',
        message: sysSettings.maintenanceMessage || 'Hệ thống đang bảo trì. Vui lòng quay lại sau.',
      })
    }

    if (isVerificationRequired(user)) {
      await ensureOtpAttemptColumnsOnce()
      const cooldownSecondsRemaining = await getVerificationCooldownSeconds(user.id, 'email')
      return response.status(403).json({
        code: 'EMAIL_VERIFICATION_REQUIRED',
        email: user.email,
        message: 'Tài khoản chưa xác thực Email. Vui lòng nhập mã OTP để kích hoạt tài khoản.',
        verification: {
          requiredChannels: getUnverifiedChannels(user),
          cooldownSecondsRemaining,
        },
      })
    }

    if (user.two_factor_enabled) {
      return issueTwoFactorLoginChallenge(user, response)
    }

    const lifecycleResponse = await guardAccountLifecycleOnLogin(user, response)
    if (lifecycleResponse) {
      return lifecycleResponse
    }

    return completeAuthenticatedLogin(user, request, response, {
      loginMessage: 'Đăng nhập thành công',
      authMethod: 'password',
    })
  } catch (error) {
    next(error)
  }
}

async function verifyAccount(request, response, next) {
  let connection = null
  let transactionOpen = false

  try {
    const validation = validateVerificationPayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu xác thực không hợp lệ',
        errors: validation.errors,
      })
    }

    const { channel, code, email } = validation.data
    const user = await getUserByEmail(email)

    if (!user || !user.is_active) {
      return response.status(404).json({
        message: 'Không tìm thấy tài khoản cần xác thực',
      })
    }

    if (user.is_email_verified) {
      return response.json({
        message: 'Email này đã được xác thực trước đó',
        user: toPublicUser(user),
        verification: { requiredChannels: getUnverifiedChannels(user) },
      })
    }

    await ensureOtpAttemptColumnsOnce()
    const normalizedEmail = String(user.email || email).trim().toLowerCase()
    const tokenHash = hashVerificationCode(normalizedEmail, channel, code)

    connection = await pool.getConnection()
    await connection.beginTransaction()
    transactionOpen = true

    const [rows] = await connection.execute(
      `SELECT id, token_hash, failed_attempts, expires_at, used_at
      FROM user_verification_tokens
      WHERE user_id = ? AND channel = ? AND used_at IS NULL
      ORDER BY id DESC
      LIMIT 1 FOR UPDATE`,
      [user.id, channel],
    )
    const latestToken = rows[0] || null

    if (!latestToken || latestToken.used_at || new Date(latestToken.expires_at).getTime() <= Date.now()) {
      await connection.rollback()
      transactionOpen = false
      return response.status(400).json({
        message: 'Mã xác thực không hợp lệ hoặc đã hết hạn',
      })
    }

    if (Number(latestToken.failed_attempts || 0) >= MAX_OTP_ATTEMPTS) {
      await connection.execute('UPDATE user_verification_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?', [latestToken.id])
      await connection.commit()
      transactionOpen = false
      return response.status(429).json({
        code: 'OTP_ATTEMPTS_EXHAUSTED',
        remainingAttempts: 0,
        message: 'Bạn đã nhập sai mã xác thực quá nhiều lần. Vui lòng yêu cầu gửi lại mã mới.',
      })
    }

    if (!hashesEqual(latestToken.token_hash, tokenHash)) {
      const nextAttempts = Number(latestToken.failed_attempts || 0) + 1
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        await connection.execute(
          'UPDATE user_verification_tokens SET failed_attempts = ?, used_at = CURRENT_TIMESTAMP WHERE id = ?',
          [nextAttempts, latestToken.id],
        )
        await connection.commit()
        transactionOpen = false
        return response.status(429).json({
          code: 'OTP_ATTEMPTS_EXHAUSTED',
          remainingAttempts: 0,
          message: 'Bạn đã nhập sai mã xác thực quá 5 lần. Vui lòng yêu cầu gửi lại mã mới.',
        })
      }
      await connection.execute(
        'UPDATE user_verification_tokens SET failed_attempts = ? WHERE id = ?',
        [nextAttempts, latestToken.id],
      )
      await connection.commit()
      transactionOpen = false
      const remainingAttempts = MAX_OTP_ATTEMPTS - nextAttempts
      return response.status(400).json({
        remainingAttempts,
        message: `Mã xác thực không đúng. Bạn còn ${remainingAttempts} lần thử.`,
      })
    }

    await connection.execute(
      `UPDATE users
      SET is_email_verified = 1,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [user.id],
    )

    await connection.execute(
      `UPDATE user_verification_tokens
      SET used_at = CURRENT_TIMESTAMP
      WHERE user_id = ? AND channel = ? AND used_at IS NULL`,
      [user.id, channel],
    )

    await connection.commit()
    transactionOpen = false
    connection.release()
    connection = null

    const updatedUser = await getUserByEmail(normalizedEmail)

    return response.json({
      message: 'Xác thực Email thành công. Bạn có thể đăng nhập ngay.',
      user: toPublicUser(updatedUser),
      verification: {
        requiredChannels: getUnverifiedChannels(updatedUser),
      },
    })
  } catch (error) {
    if (connection && transactionOpen) {
      try {
        await connection.rollback()
      } catch {
        connection.destroy()
        connection = null
      }
    }
    next(error)
  } finally {
    if (connection) connection.release()
  }
}

async function resendVerification(request, response, next) {
  try {
    const validation = validateResendVerificationPayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu gửi lại mã không hợp lệ',
        errors: validation.errors,
      })
    }

    const { channel, email } = validation.data
    const user = await getUserByEmail(email)

    if (!user || !user.is_active) {
      return response.status(404).json({
        message: 'Không tìm thấy tài khoản cần xác thực',
      })
    }

    if (user.is_email_verified) {
      return response.json({
        message: 'Email này đã được xác thực trước đó',
      })
    }

    await ensureOtpAttemptColumnsOnce()
    const cooldownSeconds = await getVerificationCooldownSeconds(user.id, channel)
    if (cooldownSeconds > 0) {
      response.setHeader('Retry-After', String(cooldownSeconds))
      return response.status(429).json({
        code: 'OTP_RESEND_COOLDOWN',
        retryAfterSeconds: cooldownSeconds,
        message: `Vui lòng đợi ${cooldownSeconds} giây trước khi yêu cầu gửi lại mã mới`,
      })
    }

    const normalizedEmail = String(user.email || email).trim().toLowerCase()
    const code = createVerificationCode()
    const mailResult = await deliverEmailVerificationCode({
      code,
      email: user.email,
      fullName: user.full_name,
    })

    if (mailResult.failed) {
      return response.status(503).json({
        code: 'EMAIL_DELIVERY_FAILED',
        message: 'Chưa gửi được Email chứa mã xác thực. Vui lòng thử lại sau ít phút.',
      })
    }

    await createVerificationToken({
      channel,
      code,
      email: normalizedEmail,
      userId: user.id,
    })

    const devCode = isDevMailFallbackExposed(mailResult) ? code : null
    return response.json({
      message: devCode
        ? 'Đã tạo lại mã xác thực Email. Mã đang hiển thị ở môi trường phát triển.'
        : 'Đã gửi lại mã xác thực Email. Vui lòng kiểm tra Email của bạn.',
      verificationCode: devCode,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    })
  } catch (error) {
    next(error)
  }
}

async function forgotPassword(request, response, next) {
  let connection = null
  let transactionOpen = false

  try {
    const validation = validateForgotPasswordPayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu quên mật khẩu không hợp lệ',
        errors: validation.errors,
      })
    }

    const { email } = validation.data
    const trackedCooldown = getTrackedForgotCooldownSeconds(email)
    if (trackedCooldown > 0) {
      response.setHeader('Retry-After', String(trackedCooldown))
      return response.status(429).json({
        code: 'OTP_RESEND_COOLDOWN',
        retryAfterSeconds: trackedCooldown,
        message: `Vui lòng đợi ${trackedCooldown} giây trước khi yêu cầu mã mới`,
      })
    }

    const recaptchaResult = await verifyRecaptchaToken(request.body?.recaptchaToken, request.ip)
    if (!recaptchaResult.ok) {
      return sendRecaptchaFailure(response, recaptchaResult)
    }

    await ensureOtpAttemptColumnsOnce()
    const user = await getUserByEmail(email)
    const dbCooldown = user && user.is_active ? await getPasswordResetCooldownSeconds(user.id) : 0
    const cooldownSeconds = dbCooldown
    if (cooldownSeconds > 0) {
      response.setHeader('Retry-After', String(cooldownSeconds))
      return response.status(429).json({
        code: 'OTP_RESEND_COOLDOWN',
        retryAfterSeconds: cooldownSeconds,
        message: `Vui lòng đợi ${cooldownSeconds} giây trước khi yêu cầu mã mới`,
      })
    }

    let devResetCode = null
    let mailResult = { skipped: true, failed: false }

    if (user && user.is_active) {
      const normalizedUserEmail = String(user.email || email).trim().toLowerCase()
      const code = createPasswordResetCode()
      const tokenHash = hashPasswordResetCode(normalizedUserEmail, code)
      const expiresAt = new Date(Date.now() + OTP_TTL_MS)

      mailResult = await deliverPasswordResetCode({
        email: user.email,
        fullName: user.full_name,
        code,
      })

      if (mailResult.failed) {
        return response.status(503).json({
          code: 'EMAIL_DELIVERY_FAILED',
          message: 'Chưa gửi được email đặt lại mật khẩu. Vui lòng thử lại sau ít phút.',
        })
      }

      connection = await pool.getConnection()
      await connection.beginTransaction()
      transactionOpen = true

      await connection.execute(
        `UPDATE password_reset_tokens
        SET used_at = CURRENT_TIMESTAMP
        WHERE user_id = ? AND used_at IS NULL`,
        [user.id],
      )

      await connection.execute(
        `INSERT INTO password_reset_tokens (
          user_id,
          token_hash,
          expires_at
        ) VALUES (?, ?, ?)`,
        [user.id, tokenHash, expiresAt],
      )

      await connection.commit()
      transactionOpen = false
      connection.release()
      connection = null

      if (isDevMailFallbackExposed(mailResult)) {
        devResetCode = code
      }
    }

    recordForgotCooldown(email)

    return response.json({
      message: devResetCode
        ? 'Đã tạo mã đặt lại mật khẩu. Mã đang hiển thị ở môi trường phát triển.'
        : 'Nếu Email tồn tại, hệ thống đã gửi mã đặt lại mật khẩu',
      resetCode: devResetCode,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    })
  } catch (error) {
    if (connection && transactionOpen) {
      try {
        await connection.rollback()
      } catch {
        connection.destroy()
        connection = null
      }
    }
    next(error)
  } finally {
    if (connection) connection.release()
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
        message: 'Dữ liệu đặt lại mật khẩu không hợp lệ',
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
        message: 'Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn',
      })
    }

    if (Number(resetToken.failed_attempts || 0) >= MAX_OTP_ATTEMPTS) {
      await connection.execute('UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?', [resetToken.id])
      await connection.commit()
      transactionOpen = false
      return response.status(429).json({
        message: 'Bạn đã nhập sai mã đặt lại mật khẩu quá nhiều lần. Vui lòng yêu cầu gửi lại mã mới.',
      })
    }

    if (!hashesEqual(resetToken.token_hash, tokenHash)) {
      const nextAttempts = Number(resetToken.failed_attempts || 0) + 1
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        await connection.execute(
          'UPDATE password_reset_tokens SET failed_attempts = ?, used_at = CURRENT_TIMESTAMP WHERE id = ?',
          [nextAttempts, resetToken.id],
        )
        await connection.commit()
        transactionOpen = false
        return response.status(429).json({
          message: 'Bạn đã nhập sai mã đặt lại mật khẩu quá 5 lần. Vui lòng yêu cầu mã mới.',
        })
      }
      await connection.execute(
        'UPDATE password_reset_tokens SET failed_attempts = ? WHERE id = ?',
        [nextAttempts, resetToken.id],
      )
      await connection.commit()
      transactionOpen = false
      return response.status(400).json({
        message: 'Mã đặt lại mật khẩu không đúng',
      })
    }

    const passwordHash = await hashPassword(validation.data.password)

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
    await Promise.allSettled([
      pool.execute('DELETE FROM two_factor_challenges WHERE user_id = ?', [resetToken.user_id]),
      pool.execute('DELETE FROM account_recovery_challenges WHERE user_id = ?', [resetToken.user_id]),
    ])
    await deletePushSubscriptionsByUser(resetToken.user_id).catch(() => undefined)
    await Promise.resolve(
      disconnectUserSessions(resetToken.user_id, {
        reason: 'password_reset',
        message: 'Mật khẩu tài khoản đã được đặt lại.',
      }),
    ).catch(() => undefined)
    await updateUserPresenceFromSessions(resetToken.user_id)

    sendSecurityAlertEmail({
      email: resetToken.email,
      fullName: resetToken.full_name,
      subject: 'Cảnh báo bảo mật: Mật khẩu vừa được đặt lại',
      title: 'Mật khẩu tài khoản đã được đặt lại',
      description: 'Mật khẩu tài khoản Inbox System của bạn vừa được đặt lại và tất cả các phiên đăng nhập khác đã được đăng xuất.',
    }).catch(() => undefined)

    return response.json({
      message: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.',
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

async function refreshSession(request, response, next) {
  try {
    return await rotateRefreshSession(request, response)
  } catch (error) {
    next(error)
  }
}

async function logout(request, response, next) {
  try {
    const bearerToken = getTokenFromRequest(request)
    const cookieRefreshToken = getRefreshTokenFromCookie(request)
    let targetUserId = request.user?.id || null
    let targetSessionId = request.user?.session_id || null

    if (targetSessionId && targetUserId) {
      await pool.execute(
        `UPDATE user_sessions
        SET revoked_at = CURRENT_TIMESTAMP
        WHERE id = ? AND user_id = ?`,
        [targetSessionId, targetUserId],
      )
      invalidateSessionCacheById(targetSessionId)
    } else if (cookieRefreshToken) {
      const cookieHash = hashToken(cookieRefreshToken)
      const [sessionRows] = await pool.execute(
        `SELECT id, user_id
         FROM user_sessions
         WHERE refresh_token_hash = ? OR previous_refresh_token_hash = ?
         LIMIT 1`,
        [cookieHash, cookieHash],
      )
      if (sessionRows[0]) {
        targetSessionId = sessionRows[0].id
        targetUserId = sessionRows[0].user_id
        await pool.execute(
          `UPDATE user_sessions
           SET revoked_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [targetSessionId],
        )
        invalidateSessionCacheById(targetSessionId)
      }
    }

    if (bearerToken) {
      invalidateTokenCache(bearerToken)
    }

    if (targetUserId && targetSessionId) {
      disconnectUserSessions(targetUserId, {
        targetSessionIds: [targetSessionId],
        reason: 'session_logged_out',
        message: 'Phiên đăng nhập này đã được đăng xuất.',
      })
      await deletePushSubscriptionsByUser(targetUserId, targetSessionId).catch(() => undefined)
    }
    const endpoint = typeof request.body?.endpoint === 'string' ? request.body.endpoint.trim() : ''
    if (targetUserId && endpoint && endpoint.length <= 1024) {
      await deletePushSubscription(targetUserId, endpoint).catch(() => undefined)
    }

    if (targetUserId) {
      await updateUserPresenceFromSessions(targetUserId)
    }

    clearRefreshTokenCookie(response, request)

    response.json({
      message: 'Đăng xuất thành công',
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
  const enabled = isRecaptchaEnabled()
  const hasSecret = Boolean(getRecaptchaSecret())
  response.json({
    googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID),
    facebookEnabled: Boolean(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET),
    recaptchaEnabled: enabled && hasSecret,
    recaptchaMisconfigured: enabled && !hasSecret,
  })
}

async function recoverAccount(request, response, next) {
  try {
    const recoveryToken = request.body?.recoveryToken
    return await recoverAccountWithToken(recoveryToken, request, response)
  } catch (error) {
    next(error)
  }
}

async function cancelAccountRecovery(request, response, next) {
  try {
    const recoveryToken = request.body?.recoveryToken
    await cancelAccountRecoveryChallenge(recoveryToken)
    return response.json({
      message: 'Đã giữ nguyên trạng thái tài khoản và đăng xuất phiên khôi phục.',
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  cancelAccountRecovery,
  forgotPassword,
  getAuthConfig,
  login,
  logout,
  recoverAccount,
  refreshSession,
  register,
  resendVerification,
  resetPassword,
  touchPresence,
  verifyAccount,
  isRecaptchaEnabled,
  verifyRecaptchaToken,
}
