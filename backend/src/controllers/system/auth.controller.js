const bcrypt = require('bcryptjs')
const { createHash, randomBytes, randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const { emitToUsers } = require('../../realtime/socket')
const {
  validateForgotPasswordPayload,
  validateLoginPayload,
  validateRegisterPayload,
  validateResendVerificationPayload,
  validateResetPasswordPayload,
  validateVerificationPayload,
} = require('../../utils/validation')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const { sendEmailVerificationCode, sendPasswordResetCode, sendSecurityAlertEmail } = require('../../services/mail.service')
const { deletePushSubscription, deletePushSubscriptionsByUser } = require('../../services/push.service')
const { invalidateTokenCache, invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const { getSystemSettings } = require('../../services/platformSettings.service')
const logger = require('../../utils/logger')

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
    })
    const result = await response.json()
    return Boolean(result?.success)
  } catch (error) {
    logger.warn('reCAPTCHA verification failed:', error?.message || error)
    return false
  }
}

function countRemainingBackupCodes(rawValue) {
  if (!rawValue) return 0
  try {
    const parsed = typeof rawValue === 'string' ? JSON.parse(rawValue) : rawValue
    return Array.isArray(parsed) ? parsed.length : 0
  } catch {
    return 0
  }
}

function toPublicUser(row) {
  const twoFactorEnabled = Boolean(row.two_factor_enabled)
  return {
    id: row.public_id,
    fullName: row.full_name,
    displayName: row.display_name,
    handle: row.handle,
    email: row.email,
    phone: row.phone,
    gender: row.gender,
    address: row.address,
    birthDate: row.birth_date,
    avatarUrl: row.avatar_url,
    role: row.role,
    presence: row.presence,
    isEmailVerified: Boolean(row.is_email_verified),
    twoFactorEnabled,
    hasPassword: row.password_hash === undefined ? true : Boolean(row.password_hash),
    backupCodesRemaining: twoFactorEnabled ? countRemainingBackupCodes(row.two_factor_backup_codes) : 0,
    lastSeenAt: row.last_seen_at,
    onlineSince: row.online_since,
    showActivityStatus: row.show_activity_status === undefined ? true : Boolean(row.show_activity_status),
    showPhone: row.show_phone === undefined ? false : Boolean(row.show_phone),
    showAddress: row.show_address === undefined ? false : Boolean(row.show_address),
    showGender: row.show_gender === undefined ? true : Boolean(row.show_gender),
    showBirthDate: row.show_birth_date === undefined ? false : Boolean(row.show_birth_date),
    showBio: row.show_bio === undefined ? true : Boolean(row.show_bio),
    showStatusMessage: row.show_status_message === undefined ? true : Boolean(row.show_status_message),
    showTypingIndicator: row.show_typing_indicator === undefined ? true : Boolean(row.show_typing_indicator),
    showReadReceipts: row.show_read_receipts === undefined ? true : Boolean(row.show_read_receipts),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

let otpAttemptColumnsReadyPromise = null
const MAX_OTP_ATTEMPTS = 5

async function ensureOtpAttemptColumnsOnce() {
  if (!otpAttemptColumnsReadyPromise) {
    otpAttemptColumnsReadyPromise = (async () => {
      const migrations = [
        'ALTER TABLE user_verification_tokens ADD COLUMN failed_attempts INT UNSIGNED NOT NULL DEFAULT 0 AFTER token_hash',
        'ALTER TABLE password_reset_tokens ADD COLUMN failed_attempts INT UNSIGNED NOT NULL DEFAULT 0 AFTER token_hash',
      ]
      for (const sql of migrations) {
        try {
          await pool.execute(sql)
        } catch (err) {
          if (err?.code !== 'ER_DUP_FIELDNAME') {
            throw err
          }
        }
      }
    })().catch((err) => {
      otpAttemptColumnsReadyPromise = null
      logger.warn('Không thể bổ sung cột failed_attempts cho bảng OTP:', err?.message || err)
      throw err
    })
  }
  await otpAttemptColumnsReadyPromise
}

async function findExistingUser(email, phone) {
  const params = [email]
  let query = 'SELECT id, email, phone FROM users WHERE deleted_at IS NULL AND (email = ?'

  if (phone) {
    query += ' OR phone = ?'
    params.push(phone)
  }

  query += ') LIMIT 1'

  const [rows] = await pool.execute(query, params)

  return rows[0] || null
}

async function getUserById(userId) {
  await ensureUserProfileColumns()

  const [rows] = await pool.execute(
    `SELECT
      public_id,
      full_name,
      display_name,
      handle,
      email,
      phone,
      gender,
      address,
      birth_date,
      avatar_url,
      role,
      presence,
      is_email_verified,
      two_factor_enabled,
      two_factor_backup_codes,
      password_hash,
      last_seen_at,
      online_since,
      show_activity_status,
      show_phone,
      show_address,
      show_gender,
      show_birth_date,
      show_bio,
      show_status_message,
      show_typing_indicator,
      show_read_receipts,
      created_at,
      updated_at
    FROM users
    WHERE id = ?`,
    [userId],
  )

  return rows[0] || null
}

async function getUserByEmail(email) {
  await ensureUserProfileColumns()

  const [rows] = await pool.execute(
    `SELECT
      id,
      public_id,
      full_name,
      display_name,
      handle,
      email,
      phone,
      gender,
      address,
      birth_date,
      password_hash,
      avatar_url,
      role,
      presence,
      is_email_verified,
      is_active,
      two_factor_secret,
      two_factor_enabled,
      two_factor_backup_codes,
      last_seen_at,
      online_since,
      show_activity_status,
      show_phone,
      show_address,
      show_gender,
      show_birth_date,
      show_bio,
      show_status_message,
      show_typing_indicator,
      show_read_receipts,
      deactivated_at,
      created_at,
      updated_at
    FROM users
    WHERE email = ? AND deleted_at IS NULL
    LIMIT 1`,
    [email],
  )

  return rows[0] || null
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function createRefreshToken() {
  return randomBytes(48).toString('hex')
}

function createPasswordResetCode() {
  return String(randomBytes(4).readUInt32BE(0) % 1000000).padStart(6, '0')
}

function createVerificationCode() {
  return String(randomBytes(4).readUInt32BE(0) % 1000000).padStart(6, '0')
}

function hashPasswordResetCode(email, code) {
  return hashToken(`${email}:${code}`)
}

function hashVerificationCode(email, channel, code) {
  return hashToken(`${email}:${channel}:${code}`)
}

function getUnverifiedChannels(user) {
  return [
    !user.is_email_verified ? 'email' : null,
  ].filter(Boolean)
}

function isVerificationRequired(user) {
  return getUnverifiedChannels(user).length > 0
}

async function deliverEmailVerificationCode(payload) {
  try {
    return await sendEmailVerificationCode(payload)
  } catch (error) {
    logger.error('Không thể gửi mã xác thực Email:', error)

    return {
      failed: true,
      skipped: false,
    }
  }
}

async function deliverPasswordResetCode(payload) {
  try {
    return await sendPasswordResetCode(payload)
  } catch (error) {
    logger.error('Không thể gửi mã đặt lại mật khẩu:', error)

    return {
      failed: true,
      skipped: false,
    }
  }
}

async function createVerificationToken({ userId, email, channel, code, connection = pool }) {
  const tokenHash = hashVerificationCode(email, channel, code)
  const expiresAt = new Date(Date.now() + 1000 * 60 * 30)

  await connection.execute(
    `UPDATE user_verification_tokens
    SET used_at = CURRENT_TIMESTAMP
    WHERE user_id = ? AND channel = ? AND used_at IS NULL`,
    [userId, channel],
  )

  await connection.execute(
    `INSERT INTO user_verification_tokens (
      user_id,
      channel,
      token_hash,
      expires_at
    ) VALUES (?, ?, ?, ?)`,
    [userId, channel, tokenHash, expiresAt],
  )

  return expiresAt
}

function getTokenFromRequest(request) {
  const authorization = request.get('authorization') || ''
  const [scheme, token] = authorization.split(' ')

  return scheme === 'Bearer' ? token : null
}

async function updateUserPresenceFromSessions(userId) {
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS active_session_count
    FROM user_sessions
    WHERE user_id = ?
      AND revoked_at IS NULL
      AND expires_at > CURRENT_TIMESTAMP`,
    [userId],
  )

  const hasActiveSession = Number(rows[0]?.active_session_count || 0) > 0

  await pool.execute(
    `UPDATE users
    SET presence = ?,
      last_seen_at = CURRENT_TIMESTAMP,
      online_since = IF(? = 'online', COALESCE(online_since, CURRENT_TIMESTAMP), NULL),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?`,
    [hasActiveSession ? 'online' : 'offline', hasActiveSession ? 'online' : 'offline', userId],
  )

  await emitPresenceChanged(userId, hasActiveSession ? 'online' : 'offline')
}

async function emitPresenceChanged(userId, presence) {
  try {
    const [userRows] = await pool.execute(
      `SELECT show_activity_status FROM users WHERE id = ?`,
      [userId],
    )
    const visiblePresence = userRows[0]?.show_activity_status === 0 ? 'offline' : presence

    const [rows] = await pool.execute(
      `SELECT DISTINCT participant.user_id
      FROM (
        SELECT contact_user_id AS user_id
        FROM contacts
        WHERE owner_user_id = ? AND status = 'accepted'
        UNION
        SELECT user_id
        FROM conversation_participants
        WHERE conversation_id IN (
          SELECT conversation_id
          FROM conversation_participants
          WHERE user_id = ? AND left_at IS NULL
        ) AND user_id != ? AND left_at IS NULL
      ) AS participant`,
      [userId, userId, userId],
    )

    emitToUsers(
      rows.map((row) => Number(row.user_id)),
      'presence:changed',
      {
        userId: String(userId),
        presence: visiblePresence,
      },
    )
  } catch (error) {
    logger.error('Không thể phát ra sự kiện hiện diện thời gian thực:', error)
  }
}

async function createUserSession(userId, request) {
  const refreshToken = createRefreshToken()
  const refreshTokenHash = hashToken(refreshToken)
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30)
  const deviceName = request.get('x-device-name') || null
  const userAgent = request.get('user-agent') || null
  const ipAddress = request.ip || null

  await pool.execute(
    `INSERT INTO user_sessions (
      user_id,
      refresh_token_hash,
      device_name,
      ip_address,
      user_agent,
      expires_at
    ) VALUES (?, ?, ?, ?, ?, ?)`,
    [userId, refreshTokenHash, deviceName, ipAddress, userAgent, expiresAt],
  )

  return {
    refreshToken,
    expiresAt,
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
  try {
    await ensureOtpAttemptColumnsOnce()
    const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : ''
    const token = typeof request.body?.token === 'string' ? request.body.token.trim() : ''
    const tokenHash = email && token ? hashPasswordResetCode(email, token) : ''

    const [rows] = email
      ? await pool.execute(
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
          LIMIT 1`,
        [email],
      )
      : [[]]
    const resetToken = rows[0] || null
    const validation = validateResetPasswordPayload(request.body, {
      fullName: resetToken?.full_name || '',
      email: resetToken?.email || email,
    })

    if (!validation.isValid) {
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
      return response.status(400).json({
        message: 'Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn!',
      })
    }

    if (Number(resetToken.failed_attempts || 0) >= MAX_OTP_ATTEMPTS) {
      await pool.execute('UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?', [resetToken.id])
      return response.status(429).json({
        message: 'Bạn đã nhập sai mã đặt lại mật khẩu quá nhiều lần. Vui lòng yêu cầu gửi lại mã mới!',
      })
    }

    if (resetToken.token_hash !== tokenHash) {
      const nextAttempts = Number(resetToken.failed_attempts || 0) + 1
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        await pool.execute(
          'UPDATE password_reset_tokens SET failed_attempts = ?, used_at = CURRENT_TIMESTAMP WHERE id = ?',
          [nextAttempts, resetToken.id],
        )
        return response.status(429).json({
          message: 'Bạn đã nhập sai mã đặt lại mật khẩu quá 5 lần. Vui lòng yêu cầu mã mới!',
        })
      }
      await pool.execute(
        'UPDATE password_reset_tokens SET failed_attempts = ? WHERE id = ?',
        [nextAttempts, resetToken.id],
      )
      return response.status(400).json({
        message: 'Mã đặt lại mật khẩu không đúng!',
      })
    }

    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS || 10)
    const passwordHash = await bcrypt.hash(validation.data.password, saltRounds)

    await pool.execute(
      `UPDATE users
      SET password_hash = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [passwordHash, resetToken.user_id],
    )

    await pool.execute(
      `UPDATE password_reset_tokens
      SET used_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [resetToken.id],
    )

    await pool.execute(
      `UPDATE user_sessions
      SET revoked_at = CURRENT_TIMESTAMP
      WHERE user_id = ? AND revoked_at IS NULL`,
      [resetToken.user_id],
    )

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
    next(error)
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

async function buildUniqueOAuthHandle(email) {
  const sanitizedBase =
    String(email || '')
      .split('@')[0]
      .toLowerCase()
      .replace(/[^a-z0-9._]/g, '')
      .replace(/^[._]+|[._]+$/g, '')
      .slice(0, 22) || 'user'
  const base = /^[a-z0-9]/.test(sanitizedBase) ? sanitizedBase : `u${sanitizedBase}`.slice(0, 22)

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const suffix = randomBytes(2).readUInt16BE(0) % 10000
    const candidate = `${base}${String(suffix).padStart(4, '0')}`.slice(0, 32)
    const [existing] = await pool.execute(
      'SELECT 1 FROM users WHERE handle = ? LIMIT 1',
      [candidate],
    )
    if (!existing[0]) {
      return candidate
    }
  }

  return `u${Date.now().toString(36)}`.slice(0, 32)
}

async function issueTwoFactorLoginChallenge(user, response) {
  await ensureTwoFactorChallengesTable()
  await cleanupExpiredTwoFactorChallenges()
  const tempToken = randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + TWO_FACTOR_LOGIN_TTL_MS)
  await pool.execute(
    `INSERT INTO two_factor_challenges (challenge_key, kind, user_id, secret, attempts, expires_at)
     VALUES (?, 'login', ?, NULL, 0, ?)`,
    [tempToken, user.id, expiresAt],
  )
  return response.json({
    success: true,
    requires2FA: true,
    tempToken,
    message: 'Yêu cầu xác thực 2 bước.',
  })
}

async function completeAuthenticatedLogin(user, request, response, { loginMessage = 'Đăng nhập thành công!' } = {}) {
  let wasReactivated = false
  if (user.deactivated_at) {
    await pool.execute(
      `UPDATE users
      SET deactivated_at = NULL,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [user.id],
    )
    user.deactivated_at = null
    wasReactivated = true
  }

  const session = await createUserSession(user.id, request)

  await pool.execute(
    `UPDATE users
    SET presence = 'online',
      last_seen_at = CURRENT_TIMESTAMP,
      online_since = COALESCE(online_since, CURRENT_TIMESTAMP),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?`,
    [user.id],
  )
  await emitPresenceChanged(user.id, 'online')

  return response.json({
    message: wasReactivated
      ? 'Chào mừng trở lại! Tài khoản của bạn đã được kích hoạt lại thành công.'
      : loginMessage,
    wasReactivated,
    user: toPublicUser({
      ...user,
      presence: 'online',
      online_since: user.online_since || new Date(),
    }),
    session: {
      refreshToken: session.refreshToken,
      expiresAt: session.expiresAt,
    },
  })
}

async function googleLogin(req, res, next) {
  try {
    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(503).json({
        code: 'OAUTH_NOT_CONFIGURED',
        message: 'Đăng nhập bằng Google chưa được cấu hình trên máy chủ!',
      })
    }

    const { token } = req.body || {}
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ message: 'Thiếu mã xác thực Google!' })
    }

    const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!response.ok) {
      return res.status(401).json({ message: 'Token Google không hợp lệ!' })
    }
    const payload = await response.json()

    if (!payload.email || payload.email_verified === false) {
      return res.status(400).json({ message: 'Tài khoản Google chưa có Email hoặc chưa được xác thực!' })
    }

    const tokenInfoRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`)
    const tokenInfo = tokenInfoRes.ok ? await tokenInfoRes.json() : null
    const aud = tokenInfo?.aud || tokenInfo?.azp
    if (!aud || aud !== process.env.GOOGLE_CLIENT_ID) {
      return res.status(401).json({ message: 'Google token không khớp ứng dụng đã cấu hình!' })
    }

    const normalizedEmail = String(payload.email).trim().toLowerCase()
    await ensureUserProfileColumns()
    const [users] = await pool.execute('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL LIMIT 1', [normalizedEmail])
    let user = users[0]

    if (!user) {
      const sysSettings = await getSystemSettings()
      if (!sysSettings.allowRegistration) {
        return res.status(403).json({
          code: 'REGISTRATION_DISABLED',
          message: 'Hệ thống hiện đang tạm đóng đăng ký tài khoản mới!',
        })
      }

      const handle = await buildUniqueOAuthHandle(normalizedEmail)
      const publicId = randomUUID()
      const displayName = String(payload.name || normalizedEmail.split('@')[0] || 'Người dùng mới').trim().slice(0, 80)
      const [result] = await pool.execute(
        `INSERT INTO users (
          public_id, email, full_name, display_name, handle, avatar_url, is_email_verified,
          password_hash, presence, role, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'offline', 'user', 1)`,
        [publicId, normalizedEmail, displayName, displayName, handle, payload.picture || null, ''],
      )
      const [newUsers] = await pool.execute('SELECT * FROM users WHERE id = ?', [result.insertId])
      user = newUsers[0]
    }

    if (!user.is_active) {
      return res.status(403).json({
        message: 'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết!',
      })
    }

    const oauthSysSettings = await getSystemSettings()
    if (oauthSysSettings.maintenanceMode && user.role !== 'admin' && user.role !== 'owner') {
      return res.status(503).json({
        code: 'MAINTENANCE_MODE',
        message: 'Hệ thống đang bảo trì. Vui lòng quay lại sau!',
      })
    }

    if (user.two_factor_enabled) {
      return issueTwoFactorLoginChallenge(user, res)
    }

    return completeAuthenticatedLogin(user, req, res, { loginMessage: 'Đăng nhập thành công!' })
  } catch (error) {
    next(error)
  }
}

async function facebookLogin(req, res, next) {
  try {
    if (!process.env.FACEBOOK_APP_ID || !process.env.FACEBOOK_APP_SECRET) {
      return res.status(503).json({
        code: 'OAUTH_NOT_CONFIGURED',
        message: 'Đăng nhập bằng Facebook chưa được cấu hình trên máy chủ!',
      })
    }

    const { token } = req.body || {}
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ message: 'Thiếu mã xác thực Facebook!' })
    }

    const response = await fetch(
      `https://graph.facebook.com/me?fields=id,name,email,picture.type(large)&access_token=${encodeURIComponent(token)}`,
    )
    const payload = await response.json()

    if (!response.ok || payload.error || !payload.id) {
      return res.status(400).json({ message: 'Token Facebook không hợp lệ!' })
    }

    const appAccessToken = `${process.env.FACEBOOK_APP_ID}|${process.env.FACEBOOK_APP_SECRET}`
    const debugRes = await fetch(
      `https://graph.facebook.com/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(appAccessToken)}`,
    )
    const debugData = debugRes.ok ? await debugRes.json() : null
    if (!debugData?.data?.is_valid || String(debugData?.data?.app_id) !== String(process.env.FACEBOOK_APP_ID)) {
      return res.status(401).json({ message: 'Facebook token không khớp ứng dụng đã cấu hình!' })
    }

    const hasRealEmail = Boolean(payload.email && typeof payload.email === 'string')
    const email = hasRealEmail
      ? String(payload.email).trim().toLowerCase()
      : `${payload.id}@facebook.local`

    await ensureUserProfileColumns()
    const [users] = await pool.execute('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL LIMIT 1', [email])
    let user = users[0]

    if (!user) {
      const sysSettings = await getSystemSettings()
      if (!sysSettings.allowRegistration) {
        return res.status(403).json({
          code: 'REGISTRATION_DISABLED',
          message: 'Hệ thống hiện đang tạm đóng đăng ký tài khoản mới!',
        })
      }

      const handle = await buildUniqueOAuthHandle(hasRealEmail ? email : `fb${payload.id}`)
      const picture = payload.picture?.data?.url || null
      const publicId = randomUUID()
      const displayName = String(payload.name || 'Người dùng mới').trim().slice(0, 80)

      const [result] = await pool.execute(
        `INSERT INTO users (
          public_id, email, full_name, display_name, handle, avatar_url, is_email_verified,
          password_hash, presence, role, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'offline', 'user', 1)`,
        [publicId, email, displayName, displayName, handle, picture, 1, ''],
      )
      const [newUsers] = await pool.execute('SELECT * FROM users WHERE id = ?', [result.insertId])
      user = newUsers[0]
    }

    if (!user.is_active) {
      return res.status(403).json({
        message: 'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết!',
      })
    }

    const fbSysSettings = await getSystemSettings()
    if (fbSysSettings.maintenanceMode && user.role !== 'admin' && user.role !== 'owner') {
      return res.status(503).json({
        code: 'MAINTENANCE_MODE',
        message: 'Hệ thống đang bảo trì. Vui lòng quay lại sau!',
      })
    }

    if (user.two_factor_enabled) {
      return issueTwoFactorLoginChallenge(user, res)
    }

    return completeAuthenticatedLogin(user, req, res, { loginMessage: 'Đăng nhập thành công!' })
  } catch (error) {
    next(error)
  }
}

const { authenticator } = require('otplib')
authenticator.options = { window: 1 }
const qrcode = require('qrcode')
const TWO_FACTOR_LOGIN_TTL_MS = 5 * 60 * 1000
const TWO_FACTOR_SETUP_TTL_MS = 10 * 60 * 1000
const MAX_TWO_FACTOR_ATTEMPTS = 5
let twoFactorChallengesReadyPromise = null

async function ensureTwoFactorChallengesTable() {
  if (!twoFactorChallengesReadyPromise) {
    twoFactorChallengesReadyPromise = pool
      .execute(
        `CREATE TABLE IF NOT EXISTS two_factor_challenges (
          challenge_key VARCHAR(128) NOT NULL,
          kind ENUM('login', 'setup') NOT NULL,
          user_id BIGINT UNSIGNED NOT NULL,
          secret VARCHAR(255) NULL,
          attempts INT UNSIGNED NOT NULL DEFAULT 0,
          expires_at DATETIME NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (challenge_key),
          KEY idx_two_factor_challenges_user_kind (user_id, kind),
          KEY idx_two_factor_challenges_expires_at (expires_at),
          CONSTRAINT fk_two_factor_challenges_user
            FOREIGN KEY (user_id) REFERENCES users (id)
            ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      )
      .catch((error) => {
        twoFactorChallengesReadyPromise = null
        throw error
      })
  }
  await twoFactorChallengesReadyPromise
}

async function cleanupExpiredTwoFactorChallenges() {
  await pool.execute('DELETE FROM two_factor_challenges WHERE expires_at <= CURRENT_TIMESTAMP')
}

function generateBackupCodePairs() {
  const plainCodes = Array.from({ length: 8 }, () => randomBytes(4).toString('hex'))
  const hashedCodes = plainCodes.map((code) => hashToken(code))
  return { plainCodes, hashedCodes }
}

function verifyBackupCodeAgainstList(rawListJson, inputCode) {
  let backupCodes = []
  try {
    backupCodes = JSON.parse(rawListJson || '[]')
    if (!Array.isArray(backupCodes)) backupCodes = []
  } catch {
    backupCodes = []
  }

  const normalized = String(inputCode || '').trim().toLowerCase()
  const hashedNormalized = hashToken(normalized)
  const matchedIndex = backupCodes.findIndex(
    (entry) => entry === hashedNormalized || entry === normalized,
  )

  if (matchedIndex === -1) {
    return { matched: false, remainingCodes: backupCodes }
  }

  return {
    matched: true,
    remainingCodes: backupCodes.filter((_, idx) => idx !== matchedIndex),
  }
}

async function setup2FA(req, res, next) {
  try {
    await ensureTwoFactorChallengesTable()
    await cleanupExpiredTwoFactorChallenges()
    const user = req.user
    const secret = authenticator.generateSecret()
    const challengeKey = `setup:${user.id}`
    const expiresAt = new Date(Date.now() + TWO_FACTOR_SETUP_TTL_MS)

    await pool.execute(
      `INSERT INTO two_factor_challenges (challenge_key, kind, user_id, secret, attempts, expires_at)
       VALUES (?, 'setup', ?, ?, 0, ?)
       ON DUPLICATE KEY UPDATE secret = VALUES(secret), attempts = 0, expires_at = VALUES(expires_at)`,
      [challengeKey, user.id, secret, expiresAt],
    )

    const otpauth = authenticator.keyuri(user.email, 'InboxSystem', secret)
    const qrCodeUrl = await qrcode.toDataURL(otpauth)
    res.json({ success: true, secret, qrCodeUrl })
  } catch (e) {
    next(e)
  }
}

async function verifySetup2FA(req, res, next) {
  try {
    const { token } = req.body || {}
    if (typeof token !== 'string' || !token.trim()) {
      return res.status(400).json({ success: false, message: 'Mã xác thực không hợp lệ!' })
    }

    await ensureTwoFactorChallengesTable()
    const challengeKey = `setup:${req.user.id}`
    const [challengeRows] = await pool.execute(
      `SELECT challenge_key, secret, expires_at
       FROM two_factor_challenges
       WHERE challenge_key = ? AND kind = 'setup' AND user_id = ?
       LIMIT 1`,
      [challengeKey, req.user.id],
    )
    const pending = challengeRows[0]
    if (!pending || !pending.secret || new Date(pending.expires_at).getTime() <= Date.now()) {
      await pool.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [challengeKey])
      return res.status(400).json({
        success: false,
        message: 'Phiên thiết lập 2FA đã hết hạn. Vui lòng tạo lại mã QR!',
      })
    }

    const isValid = authenticator.verify({ token: token.trim(), secret: pending.secret })
    if (!isValid) {
      return res.status(400).json({ success: false, message: 'Mã xác thực không đúng!' })
    }

    await pool.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [challengeKey])
    const { plainCodes, hashedCodes } = generateBackupCodePairs()
    await ensureUserProfileColumns()
    await pool.execute(
      'UPDATE users SET two_factor_secret = ?, two_factor_enabled = 1, two_factor_backup_codes = ? WHERE id = ?',
      [pending.secret, JSON.stringify(hashedCodes), req.user.id],
    )
    invalidateUserSessionCache(req.user.id)
    if (req.user?.email) {
      sendSecurityAlertEmail({
        email: req.user.email,
        fullName: req.user.full_name,
        subject: 'Xác thực 2 bước (2FA) đã được bật',
        title: 'Đã kích hoạt Xác thực 2 bước (2FA)',
        description: 'Tài khoản Inbox System của bạn vừa bật bảo mật xác thực 2 bước (TOTP). Hãy lưu giữ bộ mã dự phòng ở nơi an toàn.',
      }).catch(() => undefined)
    }
    res.json({
      success: true,
      message: 'Đã bật 2FA thành công!',
      backupCodes: plainCodes,
      backupCodesRemaining: plainCodes.length,
    })
  } catch (e) {
    next(e)
  }
}

async function regenerateBackupCodes(req, res, next) {
  try {
    const { token, password } = req.body || {}
    if (typeof token !== 'string' || !token.trim()) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mã xác thực 6 số!' })
    }

    await ensureUserProfileColumns()
    const [rows] = await pool.execute(
      'SELECT id, password_hash, two_factor_secret, two_factor_enabled FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [req.user.id],
    )
    const user = rows[0]
    if (!user || !user.two_factor_enabled || !user.two_factor_secret) {
      return res.status(400).json({ success: false, message: 'Tài khoản chưa kích hoạt xác thực 2 bước!' })
    }

    if (user.password_hash) {
      if (typeof password !== 'string' || !password) {
        return res.status(400).json({ success: false, message: 'Vui lòng nhập mật khẩu hiện tại!' })
      }
      const isPasswordValid = await bcrypt.compare(password, user.password_hash)
      if (!isPasswordValid) {
        return res.status(422).json({ success: false, code: 'INVALID_CURRENT_PASSWORD', message: 'Mật khẩu không đúng!' })
      }
    }

    if (!authenticator.verify({ token: token.trim(), secret: user.two_factor_secret })) {
      return res.status(400).json({ success: false, message: 'Mã xác thực 6 số không đúng!' })
    }

    const { plainCodes, hashedCodes } = generateBackupCodePairs()
    await pool.execute(
      'UPDATE users SET two_factor_backup_codes = ? WHERE id = ?',
      [JSON.stringify(hashedCodes), user.id],
    )
    invalidateUserSessionCache(user.id)
    res.json({
      success: true,
      message: 'Đã tạo lại bộ mã dự phòng mới!',
      backupCodes: plainCodes,
      backupCodesRemaining: plainCodes.length,
    })
  } catch (e) {
    next(e)
  }
}

async function disable2FA(req, res, next) {
  try {
    const { token, password } = req.body || {}
    await ensureUserProfileColumns()
    const [rows] = await pool.execute(
      'SELECT id, password_hash, two_factor_secret, two_factor_backup_codes FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [req.user.id],
    )
    const user = rows[0]
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản!' })

    if (user.password_hash) {
      if (typeof password !== 'string' || !password) {
        return res.status(400).json({ success: false, message: 'Vui lòng nhập mật khẩu hiện tại!' })
      }
      const isPasswordValid = await bcrypt.compare(password, user.password_hash)
      if (!isPasswordValid) return res.status(422).json({ success: false, code: 'INVALID_CURRENT_PASSWORD', message: 'Mật khẩu không đúng!' })
    }

    const trimmedToken = typeof token === 'string' ? token.trim() : ''
    if (!trimmedToken) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mã xác thực 2FA hoặc mã dự phòng!' })
    }

    const secret = user.two_factor_secret
    let verified = false
    if (secret && /^\d{6}$/.test(trimmedToken)) {
      verified = authenticator.verify({ token: trimmedToken, secret })
    }
    if (!verified) {
      const backupMatch = verifyBackupCodeAgainstList(user.two_factor_backup_codes, trimmedToken)
      verified = backupMatch.matched
    }

    if (!verified) {
      return res.status(400).json({ success: false, message: 'Mã xác thực không đúng!' })
    }

    await pool.execute(
      'UPDATE users SET two_factor_secret = NULL, two_factor_enabled = 0, two_factor_backup_codes = NULL WHERE id = ?',
      [user.id],
    )
    invalidateUserSessionCache(user.id)
    if (req.user?.email) {
      sendSecurityAlertEmail({
        email: req.user.email,
        fullName: req.user.full_name,
        subject: 'Cảnh báo bảo mật: Xác thực 2 bước (2FA) đã tắt',
        title: 'Đã tắt Xác thực 2 bước (2FA)',
        description: 'Tính năng xác thực 2 bước (2FA) trên tài khoản Inbox System của bạn vừa bị tắt.',
      }).catch(() => undefined)
    }
    res.json({ success: true, message: 'Đã tắt 2FA thành công!' })
  } catch (e) {
    next(e)
  }
}

async function login2FA(req, res, next) {
  try {
    const { tempToken, token } = req.body || {}
    if (typeof tempToken !== 'string' || typeof token !== 'string' || !tempToken.trim() || !token.trim()) {
      return res.status(400).json({ message: 'Mã xác thực không hợp lệ!' })
    }
    const trimmedTempToken = tempToken.trim()
    const trimmedToken = token.trim()

    await ensureTwoFactorChallengesTable()
    const [challengeRows] = await pool.execute(
      `SELECT challenge_key, user_id, attempts, expires_at
       FROM two_factor_challenges
       WHERE challenge_key = ? AND kind = 'login'
       LIMIT 1`,
      [trimmedTempToken],
    )
    const cached = challengeRows[0]
    if (!cached || new Date(cached.expires_at).getTime() <= Date.now()) {
      await pool.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [trimmedTempToken])
      return res.status(401).json({ message: 'Phiên đăng nhập đã hết hạn!' })
    }
    if (Number(cached.attempts || 0) >= MAX_TWO_FACTOR_ATTEMPTS) {
      await pool.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [trimmedTempToken])
      return res.status(429).json({ message: 'Nhập sai mã 2FA quá nhiều lần. Vui lòng đăng nhập lại!' })
    }

    await ensureUserProfileColumns()
    const [userRow] = await pool.execute(
      'SELECT * FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1',
      [cached.user_id],
    )
    const user = userRow[0]
    if (!user || !user.two_factor_enabled) {
      await pool.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [trimmedTempToken])
      return res.status(400).json({ message: 'Lỗi xác thực!' })
    }

    const twoFaSysSettings = await getSystemSettings()
    if (twoFaSysSettings.maintenanceMode && user.role !== 'admin' && user.role !== 'owner') {
      await pool.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [trimmedTempToken])
      return res.status(503).json({
        code: 'MAINTENANCE_MODE',
        message: 'Hệ thống đang bảo trì. Vui lòng quay lại sau!',
      })
    }

    let isValid = false
    if (/^\d{6}$/.test(trimmedToken) && user.two_factor_secret) {
      isValid = authenticator.verify({ token: trimmedToken, secret: user.two_factor_secret })
    } else {
      const backupMatch = verifyBackupCodeAgainstList(user.two_factor_backup_codes, trimmedToken)
      if (backupMatch.matched) {
        isValid = true
        await pool.execute('UPDATE users SET two_factor_backup_codes = ? WHERE id = ?', [
          JSON.stringify(backupMatch.remainingCodes),
          user.id,
        ])
        user.two_factor_backup_codes = JSON.stringify(backupMatch.remainingCodes)
      }
    }

    if (!isValid) {
      const nextAttempts = Number(cached.attempts || 0) + 1
      if (nextAttempts >= MAX_TWO_FACTOR_ATTEMPTS) {
        await pool.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [trimmedTempToken])
      } else {
        await pool.execute('UPDATE two_factor_challenges SET attempts = ? WHERE challenge_key = ?', [
          nextAttempts,
          trimmedTempToken,
        ])
      }
      return res.status(400).json({ message: 'Mã xác thực không đúng!' })
    }

    await pool.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [trimmedTempToken])
    return completeAuthenticatedLogin(user, req, res, { loginMessage: 'Đăng nhập thành công!' })
  } catch (e) {
    next(e)
  }
}

module.exports = {
  getAuthConfig,
  register,
  login,
  googleLogin,
  facebookLogin,
  verifyAccount,
  resendVerification,
  forgotPassword,
  resetPassword,
  touchPresence,
  logout,
  setup2FA,
  verifySetup2FA,
  disable2FA,
  regenerateBackupCodes,
  login2FA,
}
