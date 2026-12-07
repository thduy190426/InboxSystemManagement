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
const { sendEmailVerificationCode, sendPasswordResetCode } = require('../../services/mail.service')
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

function toPublicUser(row) {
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
    lastSeenAt: row.last_seen_at,
    onlineSince: row.online_since,
    showActivityStatus: row.show_activity_status === undefined ? true : Boolean(row.show_activity_status),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function findExistingUser(email, phone) {
  const params = [email]
  let query = 'SELECT id, email, phone FROM users WHERE email = ?'

  if (phone) {
    query += ' OR phone = ?'
    params.push(phone)
  }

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
      last_seen_at,
      online_since,
      show_activity_status,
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

    const validation = validateRegisterPayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu đăng ký không hợp lệ!',
        errors: validation.errors,
      })
    }

    const { fullName, email, phone, password } = validation.data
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

    connection = await pool.getConnection()
    await connection.beginTransaction()

    const [result] = await connection.execute(
      `INSERT INTO users (
        public_id,
        full_name,
        display_name,
        email,
        phone,
        password_hash,
        presence,
        role,
        is_email_verified,
        is_active
      ) VALUES (?, ?, ?, ?, ?, ?, 'offline', 'user', 1, 1)`,
      [publicId, fullName, fullName, email, phone, passwordHash],
    )

    await connection.commit()
    connection.release()
    connection = null

    const createdUser = await getUserById(result.insertId)

    return response.status(201).json({
      message: 'Đăng ký tài khoản thành công! Bạn có thể đăng nhập ngay.',
      user: toPublicUser(createdUser),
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

    const isPasswordValid = await bcrypt.compare(password, user.password_hash)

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


    if (user.two_factor_enabled) {
      cleanupTwoFactorCaches()
      const tempToken = randomBytes(32).toString('hex')
      twoFactorLoginCache.set(tempToken, { userId: user.id, timestamp: Date.now(), attempts: 0 })
      return response.json({
        success: true,
        requires2FA: true,
        tempToken,
        message: 'Yêu cầu xác thực 2 bước.'
      })
    }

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
        : 'Đăng nhập thành công!',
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

    const tokenHash = hashVerificationCode(email, channel, code)
    const [rows] = await pool.execute(
      `SELECT id, expires_at, used_at
      FROM user_verification_tokens
      WHERE user_id = ? AND channel = ? AND token_hash = ?
      LIMIT 1`,
      [user.id, channel, tokenHash],
    )
    const token = rows[0] || null

    if (!token || token.used_at || new Date(token.expires_at).getTime() <= Date.now()) {
      return response.status(400).json({
        message: 'Mã xác thực không hợp lệ hoặc đã hết hạn!',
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
      [token.id],
    )

    const updatedUser = await getUserByEmail(email)

    return response.json({
      message: 'Xác thực Email thành công!',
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
          : 'Đã gửi lại mã xác thực Email! Vui lòng kiểm tra Gmail!',
      verificationCode: mailResult.skipped ? code : null,
    })
  } catch (error) {
    next(error)
  }
}

async function forgotPassword(request, response, next) {
  try {
    const validation = validateForgotPasswordPayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu quên mật khẩu không hợp lệ!',
        errors: validation.errors,
      })
    }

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
    const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : ''
    const token = typeof request.body?.token === 'string' ? request.body.token.trim() : ''
    const tokenHash = email && token ? hashPasswordResetCode(email, token) : ''

    const [rows] = tokenHash
      ? await pool.execute(
        `SELECT
            password_reset_tokens.id,
            password_reset_tokens.user_id,
            password_reset_tokens.expires_at,
            password_reset_tokens.used_at,
            users.full_name,
            users.email,
            users.is_active
          FROM password_reset_tokens
          INNER JOIN users ON users.id = password_reset_tokens.user_id
          WHERE password_reset_tokens.token_hash = ?
            AND users.email = ?
            AND users.deleted_at IS NULL
          LIMIT 1`,
        [tokenHash, email],
      )
      : [[]]
    const resetToken = rows[0] || null
    const validation = validateResetPasswordPayload(request.body, {
      fullName: resetToken?.full_name || '',
      email: resetToken?.email || '',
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
        message: 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn!',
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
    await updateUserPresenceFromSessions(resetToken.user_id)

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

module.exports = {
  forgotPassword,
  login,
  logout,
  register,
  resendVerification,
  resetPassword,
  touchPresence,
  verifyAccount,
  googleLogin,
  facebookLogin,
}

async function googleLogin(req, res, next) {
  try {
    const { token } = req.body;
    if (!token) return res.status(400).json({ error: 'Missing token' });

    const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) return res.status(401).json({ error: 'Invalid Google token' });
    const payload = await response.json();

    if (!payload.email || payload.email_verified === false) {
      return res.status(400).json({ error: 'Invalid or unverified Google account email' });
    }

    if (process.env.GOOGLE_CLIENT_ID) {
      const tokenInfoRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
      const tokenInfo = tokenInfoRes.ok ? await tokenInfoRes.json() : null;
      const aud = tokenInfo?.aud || tokenInfo?.azp;
      if (!aud || aud !== process.env.GOOGLE_CLIENT_ID) {
        return res.status(401).json({ error: 'Google token audience mismatch' });
      }
    }

    await ensureUserProfileColumns();
    let [users] = await pool.execute('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL LIMIT 1', [payload.email]);
    let user = users[0];

    if (!user) {
      const sysSettings = await getSystemSettings()
      if (!sysSettings.allowRegistration) {
        return res.status(403).json({
          code: 'REGISTRATION_DISABLED',
          message: 'Hệ thống hiện đang tạm đóng đăng ký tài khoản mới!',
        })
      }

      const handle = payload.email.split('@')[0] + Math.floor(Math.random() * 1000);
      const publicId = randomUUID();
      const [result] = await pool.execute(
        `INSERT INTO users (
          public_id, email, full_name, display_name, handle, avatar_url, is_email_verified,
          password_hash, presence, role, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'offline', 'user', 1)`,
        [publicId, payload.email, payload.name || 'Người dùng mới', payload.name || 'Người dùng mới', handle, payload.picture || null, '']
      );
      const [newUsers] = await pool.execute('SELECT * FROM users WHERE id = ?', [result.insertId]);
      user = newUsers[0];
    }

    if (!user.is_active) {
      return res.status(403).json({
        message: 'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết!',
      });
    }

    const oauthSysSettings = await getSystemSettings();
    if (oauthSysSettings.maintenanceMode && user.role !== 'admin' && user.role !== 'owner') {
      return res.status(503).json({
        code: 'MAINTENANCE_MODE',
        message: 'Hệ thống đang bảo trì. Vui lòng quay lại sau!',
      });
    }

    if (user.two_factor_enabled) {
      cleanupTwoFactorCaches();
      const tempToken = randomBytes(32).toString('hex');
      twoFactorLoginCache.set(tempToken, { userId: user.id, timestamp: Date.now(), attempts: 0 });
      return res.json({
        success: true,
        requires2FA: true,
        tempToken,
        message: 'Yêu cầu xác thực 2 bước.',
      });
    }

    let wasReactivated = false;
    if (user.deactivated_at) {
      await pool.execute(
        'UPDATE users SET deactivated_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [user.id],
      );
      user.deactivated_at = null;
      wasReactivated = true;
    }

    const session = await createUserSession(user.id, req);

    await pool.execute(
      `UPDATE users
      SET presence = 'online',
        last_seen_at = CURRENT_TIMESTAMP,
        online_since = COALESCE(online_since, CURRENT_TIMESTAMP),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [user.id],
    );
    await emitPresenceChanged(user.id, 'online');

    res.status(200).json({
      message: wasReactivated
        ? 'Chào mừng trở lại! Tài khoản của bạn đã được kích hoạt lại thành công.'
        : 'Đăng nhập thành công',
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
    });
  } catch (error) {
    next(error);
  }
}

async function facebookLogin(req, res, next) {
  try {
    const { token } = req.body;
    if (!token) return res.status(400).json({ error: 'Missing token' });

    const response = await fetch(`https://graph.facebook.com/me?fields=id,name,email,picture.type(large)&access_token=${encodeURIComponent(token)}`);
    const payload = await response.json();

    if (!response.ok || payload.error || !payload.id) return res.status(400).json({ error: 'Invalid Facebook token' });

    if (process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET) {
      const appAccessToken = `${process.env.FACEBOOK_APP_ID}|${process.env.FACEBOOK_APP_SECRET}`;
      const debugRes = await fetch(
        `https://graph.facebook.com/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(appAccessToken)}`,
      );
      const debugData = debugRes.ok ? await debugRes.json() : null;
      if (!debugData?.data?.is_valid || String(debugData?.data?.app_id) !== String(process.env.FACEBOOK_APP_ID)) {
        return res.status(401).json({ error: 'Facebook token app mismatch' });
      }
    }

    const email = payload.email || `${payload.id}@facebook.com`;

    await ensureUserProfileColumns();
    let [users] = await pool.execute('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL LIMIT 1', [email]);
    let user = users[0];

    if (!user) {
      const sysSettings = await getSystemSettings();
      if (!sysSettings.allowRegistration) {
        return res.status(403).json({
          code: 'REGISTRATION_DISABLED',
          message: 'Hệ thống hiện đang tạm đóng đăng ký tài khoản mới!',
        });
      }

      const handle = email.split('@')[0] + Math.floor(Math.random() * 1000);
      const picture = payload.picture?.data?.url || null;
      const publicId = randomUUID();
      
      const [result] = await pool.execute(
        `INSERT INTO users (
          public_id, email, full_name, display_name, handle, avatar_url, is_email_verified,
          password_hash, presence, role, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'offline', 'user', 1)`,
        [publicId, email, payload.name || 'Người dùng mới', payload.name || 'Người dùng mới', handle, picture, '']
      );
      const [newUsers] = await pool.execute('SELECT * FROM users WHERE id = ?', [result.insertId]);
      user = newUsers[0];
    }

    if (!user.is_active) {
      return res.status(403).json({
        message: 'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết!',
      });
    }

    const fbSysSettings = await getSystemSettings();
    if (fbSysSettings.maintenanceMode && user.role !== 'admin' && user.role !== 'owner') {
      return res.status(503).json({
        code: 'MAINTENANCE_MODE',
        message: 'Hệ thống đang bảo trì. Vui lòng quay lại sau!',
      });
    }

    if (user.two_factor_enabled) {
      cleanupTwoFactorCaches();
      const tempToken = randomBytes(32).toString('hex');
      twoFactorLoginCache.set(tempToken, { userId: user.id, timestamp: Date.now(), attempts: 0 });
      return res.json({
        success: true,
        requires2FA: true,
        tempToken,
        message: 'Yêu cầu xác thực 2 bước.',
      });
    }

    let wasReactivated = false;
    if (user.deactivated_at) {
      await pool.execute(
        'UPDATE users SET deactivated_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [user.id],
      );
      user.deactivated_at = null;
      wasReactivated = true;
    }

    const session = await createUserSession(user.id, req);

    await pool.execute(
      `UPDATE users
      SET presence = 'online',
        last_seen_at = CURRENT_TIMESTAMP,
        online_since = COALESCE(online_since, CURRENT_TIMESTAMP),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [user.id],
    );
    await emitPresenceChanged(user.id, 'online');

    res.status(200).json({
      message: wasReactivated
        ? 'Chào mừng trở lại! Tài khoản của bạn đã được kích hoạt lại thành công.'
        : 'Đăng nhập thành công',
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
    });
  } catch (error) {
    next(error);
  }
}

const { authenticator } = require('otplib');
authenticator.options = { window: 1 };
const qrcode = require('qrcode');
const twoFactorLoginCache = new Map();
const pendingTwoFactorSetupCache = new Map();
const TWO_FACTOR_LOGIN_TTL_MS = 5 * 60 * 1000;
const TWO_FACTOR_SETUP_TTL_MS = 10 * 60 * 1000;
const MAX_TWO_FACTOR_ATTEMPTS = 5;

function cleanupTwoFactorCaches() {
  const now = Date.now();
  for (const [key, entry] of twoFactorLoginCache.entries()) {
    if (now - entry.timestamp > TWO_FACTOR_LOGIN_TTL_MS) {
      twoFactorLoginCache.delete(key);
    }
  }
  for (const [key, entry] of pendingTwoFactorSetupCache.entries()) {
    if (now - entry.timestamp > TWO_FACTOR_SETUP_TTL_MS) {
      pendingTwoFactorSetupCache.delete(key);
    }
  }
  while (twoFactorLoginCache.size > 5000) {
    const oldest = twoFactorLoginCache.keys().next().value;
    if (oldest === undefined) break;
    twoFactorLoginCache.delete(oldest);
  }
  while (pendingTwoFactorSetupCache.size > 5000) {
    const oldest = pendingTwoFactorSetupCache.keys().next().value;
    if (oldest === undefined) break;
    pendingTwoFactorSetupCache.delete(oldest);
  }
}

async function setup2FA(req, res, next) {
  try {
    cleanupTwoFactorCaches();
    const user = req.user;
    const secret = authenticator.generateSecret();
    pendingTwoFactorSetupCache.set(String(user.id), { secret, timestamp: Date.now() });
    const otpauth = authenticator.keyuri(user.email, 'InboxSystem', secret);
    const qrCodeUrl = await qrcode.toDataURL(otpauth);
    res.json({ success: true, secret, qrCodeUrl });
  } catch(e) { next(e); }
}

async function verifySetup2FA(req, res, next) {
  try {
    const { token } = req.body || {};
    if (typeof token !== 'string' || !token.trim()) {
      return res.status(400).json({ success: false, message: 'Mã xác thực không hợp lệ!' });
    }
    const pending = pendingTwoFactorSetupCache.get(String(req.user.id));
    if (!pending || Date.now() - pending.timestamp > TWO_FACTOR_SETUP_TTL_MS) {
      pendingTwoFactorSetupCache.delete(String(req.user.id));
      return res.status(400).json({ success: false, message: 'Phiên thiết lập 2FA đã hết hạn. Vui lòng tạo lại mã QR!' });
    }
    const secret = pending.secret;
    const isValid = authenticator.verify({ token: token.trim(), secret });
    if (!isValid) return res.status(400).json({ success: false, message: 'Mã xác thực không đúng!' });

    pendingTwoFactorSetupCache.delete(String(req.user.id));
    const backupCodes = Array.from({ length: 8 }, () => randomBytes(4).toString('hex'));
    const hashedBackupCodes = backupCodes.map((code) => hashToken(code));
    await ensureUserProfileColumns();
    await pool.execute(
      'UPDATE users SET two_factor_secret = ?, two_factor_enabled = 1, two_factor_backup_codes = ? WHERE id = ?',
      [secret, JSON.stringify(hashedBackupCodes), req.user.id],
    );
    res.json({ success: true, message: 'Đã bật 2FA thành công!', backupCodes });
  } catch(e) { next(e); }
}

async function disable2FA(req, res, next) {
  try {
    const { token, password } = req.body || {};
    if (typeof password !== 'string' || !password) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mật khẩu hiện tại!' });
    }
    await ensureUserProfileColumns();
    const [rows] = await pool.execute(
      'SELECT id, password_hash, two_factor_secret FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [req.user.id],
    );
    const user = rows[0];
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản!' });

    const isPasswordValid = user.password_hash
      ? await bcrypt.compare(password, user.password_hash)
      : false;
    if (!isPasswordValid) return res.status(401).json({ success: false, message: 'Mật khẩu không đúng!' });

    const secret = user.two_factor_secret;
    if (secret) {
      if (typeof token !== 'string' || !authenticator.verify({ token: token.trim(), secret })) {
        return res.status(400).json({ success: false, message: 'Mã xác thực không đúng!' });
      }
    }
    await pool.execute(
      'UPDATE users SET two_factor_secret = NULL, two_factor_enabled = 0, two_factor_backup_codes = NULL WHERE id = ?',
      [user.id],
    );
    invalidateUserSessionCache(user.id);
    res.json({ success: true, message: 'Đã tắt 2FA thành công!' });
  } catch(e) { next(e); }
}

async function login2FA(req, res, next) {
  try {
    const { tempToken, token } = req.body || {};
    if (typeof tempToken !== 'string' || typeof token !== 'string' || !tempToken.trim() || !token.trim()) {
      return res.status(400).json({ message: 'Mã xác thực không hợp lệ!' });
    }
    const trimmedToken = token.trim();
    const cached = twoFactorLoginCache.get(tempToken);
    if (!cached || Date.now() - cached.timestamp > TWO_FACTOR_LOGIN_TTL_MS) {
      twoFactorLoginCache.delete(tempToken);
      return res.status(401).json({ message: 'Phiên đăng nhập đã hết hạn!' });
    }
    if ((cached.attempts || 0) >= MAX_TWO_FACTOR_ATTEMPTS) {
      twoFactorLoginCache.delete(tempToken);
      return res.status(429).json({ message: 'Nhập sai mã 2FA quá nhiều lần. Vui lòng đăng nhập lại!' });
    }
    await ensureUserProfileColumns();
    const [userRow] = await pool.execute('SELECT * FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL', [cached.userId]);
    const user = userRow[0];
    if (!user || !user.two_factor_enabled) {
      twoFactorLoginCache.delete(tempToken);
      return res.status(400).json({ message: 'Lỗi xác thực!' });
    }

    const twoFaSysSettings = await getSystemSettings();
    if (twoFaSysSettings.maintenanceMode && user.role !== 'admin' && user.role !== 'owner') {
      twoFactorLoginCache.delete(tempToken);
      return res.status(503).json({
        code: 'MAINTENANCE_MODE',
        message: 'Hệ thống đang bảo trì. Vui lòng quay lại sau!',
      });
    }
    
    let isValid = false;
    if (trimmedToken.length === 6) {
      isValid = authenticator.verify({ token: trimmedToken, secret: user.two_factor_secret });
    } else {
      const backupCodes = JSON.parse(user.two_factor_backup_codes || '[]');
      const hashedInput = hashToken(trimmedToken);
      const matchedIndex = backupCodes.findIndex((c) => c === hashedInput || c === trimmedToken);
      if (matchedIndex !== -1) {
        isValid = true;
        const newBackup = backupCodes.filter((_, idx) => idx !== matchedIndex);
        await pool.execute('UPDATE users SET two_factor_backup_codes = ? WHERE id = ?', [JSON.stringify(newBackup), user.id]);
      }
    }
    if (!isValid) {
      cached.attempts = (cached.attempts || 0) + 1;
      if (cached.attempts >= MAX_TWO_FACTOR_ATTEMPTS) {
        twoFactorLoginCache.delete(tempToken);
      }
      return res.status(400).json({ message: 'Mã xác thực không đúng!' });
    }
    
    twoFactorLoginCache.delete(tempToken);

    let wasReactivated = false;
    if (user.deactivated_at) {
      await pool.execute(
        'UPDATE users SET deactivated_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [user.id],
      );
      user.deactivated_at = null;
      wasReactivated = true;
    }

    const session = await createUserSession(user.id, req);
    await pool.execute("UPDATE users SET presence = 'online', last_seen_at = CURRENT_TIMESTAMP, online_since = COALESCE(online_since, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE id = ?", [user.id]);
    await emitPresenceChanged(user.id, 'online');
    res.json({
      message: wasReactivated
        ? 'Chào mừng trở lại! Tài khoản của bạn đã được kích hoạt lại thành công.'
        : 'Đăng nhập thành công!',
      wasReactivated,
      user: toPublicUser({ ...user, presence: 'online', online_since: user.online_since || new Date() }),
      session: { refreshToken: session.refreshToken, expiresAt: session.expiresAt }
    });
  } catch(e) { next(e); }
}

module.exports = { register, login, googleLogin, facebookLogin, verifyAccount, resendVerification, forgotPassword, resetPassword, touchPresence, logout, setup2FA, verifySetup2FA, disable2FA, login2FA };
