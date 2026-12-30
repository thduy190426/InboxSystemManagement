const {
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} = require('crypto')
const { pool } = require('../../config/db')
const {
  sendEmailVerificationCode,
  sendPasswordResetCode,
} = require('../mail.service')
const { toPublicUser } = require('../../utils/userDto')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const { getPhoneLookupCandidates } = require('../../utils/validation')
const { emitPresenceChanged } = require('../presence.service')
const {
  recordLoginAttemptSafely,
  resolveSessionContext,
} = require('../security/loginAnomaly.service')
const { issueAccessToken } = require('./accessToken.service')
const {
  assertRefreshCsrfOrigin,
  clearRefreshTokenCookie,
  getRefreshTokenFromCookie,
  setRefreshTokenCookie,
} = require('./refreshCookie.service')
const { invalidateSessionCacheById } = require('../../middleware/auth.middleware')
const logger = require('../../utils/logger')

let otpAttemptColumnsReadyPromise = null
const MAX_OTP_ATTEMPTS = 5
const OTP_TTL_MS = 15 * 60 * 1000
const OTP_RESEND_COOLDOWN_SECONDS = 60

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
  const phoneCandidates = phone ? getPhoneLookupCandidates(phone) : []
  let query = 'SELECT id, email, phone FROM users WHERE deleted_at IS NULL AND (email = ?'

  if (phoneCandidates.length > 0) {
    const placeholders = phoneCandidates.map(() => '?').join(', ')
    query += ` OR phone IN (${placeholders})`
    params.push(...phoneCandidates)
  }

  query += ')'

  const [rows] = await pool.execute(query, params)
  if (!rows.length) return null

  const emailExists = rows.some((row) => String(row.email || '').toLowerCase() === String(email || '').toLowerCase())
  const phoneCandidateSet = new Set(phoneCandidates)
  const phoneExists =
    phoneCandidates.length > 0 &&
    rows.some((row) => row.phone && phoneCandidateSet.has(String(row.phone).replace(/[()\s.-]/g, '')))

  return {
    id: rows[0].id,
    email: emailExists ? email : rows[0].email,
    phone: phoneExists ? phone : rows[0].phone,
    emailExists,
    phoneExists,
  }
}

async function getUserById(userId) {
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
      avatar_url,
      cover_url,
      bio,
      status_message,
      status_emoji,
      status_expires_at,
      role,
      plan_tier,
      is_verified_badge,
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
      allow_post_tagging,
      review_tagged_posts,
      deactivated_at,
      deactivation_reason,
      deletion_scheduled_at,
      deletion_requested_at,
      deletion_reason,
      deleted_at,
      (deletion_scheduled_at IS NOT NULL AND deletion_scheduled_at <= CURRENT_TIMESTAMP) AS is_deletion_expired,
      created_at,
      updated_at
    FROM users
    WHERE id = ?`,
    [userId],
  )

  return rows[0] || null
}

const AUTH_USER_SELECT_COLUMNS = `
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
      cover_url,
      bio,
      status_message,
      status_emoji,
      status_expires_at,
      role,
      plan_tier,
      is_verified_badge,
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
      allow_post_tagging,
      review_tagged_posts,
      deactivated_at,
      deactivation_reason,
      deletion_scheduled_at,
      deletion_requested_at,
      deletion_reason,
      deleted_at,
      (deletion_scheduled_at IS NOT NULL AND deletion_scheduled_at <= CURRENT_TIMESTAMP) AS is_deletion_expired,
      created_at,
      updated_at`

async function getUserByEmail(email) {
  await ensureUserProfileColumns()

  const [rows] = await pool.execute(
    `SELECT ${AUTH_USER_SELECT_COLUMNS}
    FROM users
    WHERE email = ? AND deleted_at IS NULL
    LIMIT 1`,
    [email],
  )

  return rows[0] || null
}

async function getUserByPhone(phone) {
  await ensureUserProfileColumns()
  const candidates = getPhoneLookupCandidates(phone)
  if (!candidates.length) return null

  const placeholders = candidates.map(() => '?').join(', ')
  const [rows] = await pool.execute(
    `SELECT ${AUTH_USER_SELECT_COLUMNS}
    FROM users
    WHERE phone IN (${placeholders}) AND deleted_at IS NULL
    LIMIT 1`,
    candidates,
  )

  return rows[0] || null
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function hashesEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) {
    return false
  }
  if (a.length !== b.length) {
    return false
  }
  const bytesA = new Uint8Array(a.length * 2)
  const bytesB = new Uint8Array(b.length * 2)
  for (let i = 0; i < a.length; i += 1) {
    const ca = a.charCodeAt(i)
    const cb = b.charCodeAt(i)
    bytesA[i * 2] = ca >> 8
    bytesA[i * 2 + 1] = ca & 0xff
    bytesB[i * 2] = cb >> 8
    bytesB[i * 2 + 1] = cb & 0xff
  }
  return timingSafeEqual(bytesA, bytesB)
}

function createRefreshToken() {
  return randomBytes(48).toString('hex')
}

function createPasswordResetCode() {
  return String(randomInt(0, 1000000)).padStart(6, '0')
}

function createVerificationCode() {
  return String(randomInt(0, 1000000)).padStart(6, '0')
}

function hashPasswordResetCode(email, code) {
  return hashToken(`${String(email || '').trim().toLowerCase()}:${String(code || '').trim()}`)
}

function hashVerificationCode(email, channel, code) {
  return hashToken(`${String(email || '').trim().toLowerCase()}:${channel}:${String(code || '').trim()}`)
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
  const expiresAt = new Date(Date.now() + OTP_TTL_MS)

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

async function getLatestTokenCooldownSeconds(executor, query, params, cooldownSeconds = OTP_RESEND_COOLDOWN_SECONDS) {
  const [rows] = await executor.execute(query, params)
  const latest = rows?.[0]
  if (!latest?.created_at) return 0
  const createdMs = new Date(latest.created_at).getTime()
  if (Number.isNaN(createdMs)) return 0
  const elapsedMs = Date.now() - createdMs
  const cooldownMs = cooldownSeconds * 1000
  if (elapsedMs >= cooldownMs) return 0
  return Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000))
}

function getVerificationCooldownSeconds(userId, channel = 'email', executor = pool) {
  return getLatestTokenCooldownSeconds(
    executor,
    `SELECT created_at
    FROM user_verification_tokens
    WHERE user_id = ? AND channel = ? AND used_at IS NULL
    ORDER BY id DESC
    LIMIT 1`,
    [userId, channel],
  )
}

function getPasswordResetCooldownSeconds(userId, executor = pool) {
  return getLatestTokenCooldownSeconds(
    executor,
    `SELECT created_at
    FROM password_reset_tokens
    WHERE user_id = ? AND used_at IS NULL
    ORDER BY id DESC
    LIMIT 1`,
    [userId],
  )
}

function getTokenFromRequest(request) {
  const authorization = request.get('authorization') || ''
  const [scheme, token] = authorization.split(' ')

  return scheme === 'Bearer' ? token : null
}

async function createUserSession(userId, request, preResolvedContext = null) {
  const refreshToken = createRefreshToken()
  const refreshTokenHash = hashToken(refreshToken)
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30)
  const userAgent = request.get('user-agent') || null
  const ipAddress = request.ip || null
  let securityContext = preResolvedContext
  if (!securityContext) {
    try {
      securityContext = await resolveSessionContext(userId, request)
    } catch {
      securityContext = {
        device: { deviceKeyHash: null, deviceName: request.get('x-device-name') || null, browserName: null, osName: null, userAgent },
        geo: { ipAddress, country: null, region: null, city: null, source: 'unavailable' },
      }
    }
  }
  const deviceName = request.get('x-device-name') || securityContext?.device?.deviceName || null
  const resolvedIp = securityContext?.geo?.ipAddress || ipAddress

  const [result] = await pool.execute(
    `INSERT INTO user_sessions (
      user_id,
      refresh_token_hash,
      device_name,
      device_key_hash,
      browser_name,
      os_name,
      ip_address,
      geo_country,
      geo_region,
      geo_city,
      geo_source,
      user_agent,
      expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      refreshTokenHash,
      deviceName,
      securityContext?.device?.deviceKeyHash || null,
      securityContext?.device?.browserName || null,
      securityContext?.device?.osName || null,
      resolvedIp,
      securityContext?.geo?.country || null,
      securityContext?.geo?.region || null,
      securityContext?.geo?.city || null,
      securityContext?.geo?.source || null,
      userAgent,
      expiresAt,
    ],
  )

  return {
    sessionId: result.insertId,
    refreshToken,
    expiresAt,
    securityContext,
  }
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
    expiresInSeconds: Math.floor(TWO_FACTOR_LOGIN_TTL_MS / 1000),
    message: 'Yêu cầu xác thực 2 bước.',
  })
}

async function completeAuthenticatedLogin(
  user,
  request,
  response,
  { loginMessage = 'Đăng nhập thành công', wasReactivated = false, recoveryMode = null, authMethod = 'password' } = {},
) {
  if (user.deleted_at || user.deactivated_at || user.deletion_scheduled_at) {
    return response.status(403).json({
      code: user.deletion_scheduled_at ? 'ACCOUNT_PENDING_DELETION' : 'ACCOUNT_DEACTIVATED',
      message: 'Tài khoản cần được người dùng chủ động khôi phục trước khi đăng nhập.',
    })
  }

  const session = await createUserSession(user.id, request)

  recordLoginAttemptSafely({
    userId: user.id,
    sessionId: session.sessionId,
    authMethod,
    outcome: 'success',
    request,
    context: session.securityContext,
  })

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

  const rememberLogin = request?.body?.rememberLogin !== false
  setRefreshTokenCookie(response, request, session.refreshToken, {
    expiresAt: session.expiresAt,
    remember: rememberLogin,
  })
  const issuedAccess = issueAccessToken({
    sessionId: session.sessionId,
    userId: user.id,
  })

  return response.json({
    message: loginMessage,
    wasReactivated: Boolean(wasReactivated),
    ...(recoveryMode ? { recoveryMode } : {}),
    user: toPublicUser({
      ...user,
      presence: 'online',
      online_since: user.online_since || new Date(),
    }),
    session: {
      accessToken: issuedAccess.accessToken,
      accessTokenExpiresAt: issuedAccess.accessTokenExpiresAt,
      expiresAt: session.expiresAt,
    },
  })
}

async function rotateRefreshSession(request, response) {
  if (!assertRefreshCsrfOrigin(request)) {
    return response.status(403).json({
      code: 'CSRF_ORIGIN_MISMATCH',
      message: 'Yêu cầu làm mới phiên không hợp lệ',
    })
  }

  const rawRefreshToken = getRefreshTokenFromCookie(request)
  if (!rawRefreshToken) {
    clearRefreshTokenCookie(response, request)
    return response.status(401).json({
      code: 'REFRESH_TOKEN_MISSING',
      message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn',
    })
  }

  const presentedHash = hashToken(rawRefreshToken)
  await ensureUserProfileColumns()

  const [rows] = await pool.execute(
    `SELECT
      s.id AS session_id,
      s.user_id,
      s.refresh_token_hash,
      s.previous_refresh_token_hash,
      s.rotated_at,
      s.expires_at,
      s.revoked_at
    FROM user_sessions s
    WHERE s.refresh_token_hash = ? OR s.previous_refresh_token_hash = ?
    LIMIT 1`,
    [presentedHash, presentedHash],
  )

  const sessionRow = rows[0]
  if (!sessionRow) {
    clearRefreshTokenCookie(response, request)
    return response.status(401).json({
      code: 'REFRESH_TOKEN_INVALID',
      message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn',
    })
  }

  // Reuse detection: presenting a previously rotated token revokes the entire session.
  const isReusedPreviousToken =
    sessionRow.previous_refresh_token_hash &&
    hashesEqual(sessionRow.previous_refresh_token_hash, presentedHash) &&
    !hashesEqual(sessionRow.refresh_token_hash, presentedHash)

  if (isReusedPreviousToken) {
    await pool.execute(
      `UPDATE user_sessions
       SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [sessionRow.session_id],
    )
    invalidateSessionCacheById(sessionRow.session_id)
    try {
      const { disconnectUserSessions } = require('../../realtime/socket')
      disconnectUserSessions(sessionRow.user_id, {
        targetSessionIds: [sessionRow.session_id],
        reason: 'refresh_token_reused',
        message: 'Phát hiện sử dụng lại mã làm mới phiên. Phiên đã bị thu hồi.',
      })
    } catch {}
    clearRefreshTokenCookie(response, request)
    logger.warn('[AUTH][REFRESH_TOKEN_REUSE_DETECTED]', {
      userId: sessionRow.user_id,
      sessionId: sessionRow.session_id,
    })
    return response.status(401).json({
      code: 'REFRESH_TOKEN_REUSED',
      message: 'Phát hiện sử dụng lại mã làm mới phiên. Phiên đã bị thu hồi để bảo vệ tài khoản.',
    })
  }

  if (sessionRow.revoked_at || new Date(sessionRow.expires_at).getTime() <= Date.now()) {
    clearRefreshTokenCookie(response, request)
    return response.status(401).json({
      code: 'SESSION_EXPIRED',
      message: 'Phiên đăng nhập đã hết hạn hoặc bị thu hồi',
    })
  }

  const user = await getUserById(sessionRow.user_id)
  if (
    !user ||
    user.deleted_at ||
    user.deactivated_at ||
    user.deletion_scheduled_at
  ) {
    clearRefreshTokenCookie(response, request)
    return response.status(401).json({
      code: 'ACCOUNT_UNAVAILABLE',
      message: 'Tài khoản hiện không khả dụng',
    })
  }

  const nextRefreshToken = createRefreshToken()
  const nextRefreshHash = hashToken(nextRefreshToken)
  const [updateResult] = await pool.execute(
    `UPDATE user_sessions
     SET previous_refresh_token_hash = refresh_token_hash,
         refresh_token_hash = ?,
         rotated_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?
       AND refresh_token_hash = ?
       AND revoked_at IS NULL
       AND expires_at > CURRENT_TIMESTAMP`,
    [nextRefreshHash, sessionRow.session_id, presentedHash],
  )

  if (!updateResult || Number(updateResult.affectedRows || 0) === 0) {
    clearRefreshTokenCookie(response, request)
    return response.status(401).json({
      code: 'REFRESH_ROTATION_CONFLICT',
      message: 'Phiên đăng nhập đã thay đổi. Vui lòng đăng nhập lại.',
    })
  }

  invalidateSessionCacheById(sessionRow.session_id)
  setRefreshTokenCookie(response, request, nextRefreshToken, {
    expiresAt: sessionRow.expires_at,
    remember: true,
  })
  const issuedAccess = issueAccessToken({
    sessionId: sessionRow.session_id,
    userId: user.id,
  })

  return response.json({
    user: toPublicUser(user),
    session: {
      accessToken: issuedAccess.accessToken,
      accessTokenExpiresAt: issuedAccess.accessTokenExpiresAt,
      expiresAt: sessionRow.expires_at,
    },
  })
}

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
    (entry) => hashesEqual(entry, hashedNormalized) || hashesEqual(entry, normalized),
  )

  if (matchedIndex === -1) {
    return { matched: false, remainingCodes: backupCodes }
  }

  return {
    matched: true,
    remainingCodes: backupCodes.filter((_, idx) => idx !== matchedIndex),
  }
}

module.exports = {
  AUTH_USER_SELECT_COLUMNS,
  MAX_OTP_ATTEMPTS,
  MAX_TWO_FACTOR_ATTEMPTS,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_MS,
  TWO_FACTOR_LOGIN_TTL_MS,
  TWO_FACTOR_SETUP_TTL_MS,
  buildUniqueOAuthHandle,
  cleanupExpiredTwoFactorChallenges,
  completeAuthenticatedLogin,
  createPasswordResetCode,
  createRefreshToken,
  createUserSession,
  createVerificationCode,
  createVerificationToken,
  deliverEmailVerificationCode,
  deliverPasswordResetCode,
  ensureOtpAttemptColumnsOnce,
  ensureTwoFactorChallengesTable,
  findExistingUser,
  generateBackupCodePairs,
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
  verifyBackupCodeAgainstList,
}
