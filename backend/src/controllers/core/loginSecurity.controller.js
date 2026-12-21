const bcrypt = require('bcryptjs')
const { authenticator } = require('otplib')
const { pool: defaultPool } = require('../../config/db')
const { disconnectUserSessions: defaultDisconnectUserSessions } = require('../../realtime/socket')
const { invalidateUserSessionCache: defaultInvalidateUserSessionCache } = require('../../middleware/auth.middleware')
const { deletePushSubscriptionsByUser: defaultDeletePushSubscriptionsByUser } = require('../../services/push.service')
const { updateUserPresenceFromSessions: defaultUpdateUserPresenceFromSessions } = require('../../services/presence.service')
const { sendSecurityAlertEmail: defaultSendSecurityAlertEmail } = require('../../services/mail.service')
const {
  createVerificationCode,
  hashToken,
  hashesEqual,
  verifyBackupCodeAgainstList,
} = require('../../services/auth/authSession.service')
const { parseReasons } = require('../../services/security/loginAnomaly.service')
const { buildLocationKey, formatLocationLabel } = require('../../services/security/geoIp.service')
const { emitToUsers: defaultEmitToUsers } = require('../../realtime/socket')

authenticator.options = { window: 1 }

const REAUTH_OTP_TTL_MS = 10 * 60 * 1000
const REAUTH_OTP_COOLDOWN_MS = 60 * 1000
const REAUTH_OTP_MAX_ATTEMPTS = 5

function toPublicEvent(row, currentSessionId) {
  const reasons = parseReasons(row.reasons_json)
  const locationLabel = formatLocationLabel({
    country: row.geo_country,
    region: row.geo_region,
    city: row.geo_city,
  })
  const sessionId = row.session_id ? String(row.session_id) : null
  const isCurrentSession = Boolean(sessionId && currentSessionId && Number(row.session_id) === Number(currentSessionId))

  return {
    id: row.public_id,
    sessionId,
    sessionRevoked: Boolean(row.session_revoked_at),
    isCurrentSession,
    authMethod: row.auth_method,
    outcome: row.outcome,
    isAnomaly: Boolean(row.is_anomaly),
    severity: row.severity,
    reasons,
    attemptCount: Number(row.attempt_count || 1),
    windowStartedAt: row.window_started_at || null,
    windowEndedAt: row.window_ended_at || null,
    deviceName: row.device_name || null,
    browserName: row.browser_name || null,
    osName: row.os_name || null,
    ipAddress: row.ip_address || null,
    geoCountry: row.geo_country || null,
    geoRegion: row.geo_region || null,
    geoCity: row.geo_city || null,
    geoSource: row.geo_source || null,
    locationLabel,
    resolutionStatus: row.resolution_status || 'none',
    resolvedAt: row.resolved_at || null,
    rememberDevice: Boolean(row.remember_device),
    createdAt: row.created_at,
  }
}

function toPublicTrustedDevice(row) {
  return {
    id: String(row.id),
    deviceLabel: row.device_label || [row.browser_name, row.os_name].filter(Boolean).join(' · ') || 'Unknown device',
    browserName: row.browser_name || null,
    osName: row.os_name || null,
    lastIpAddress: row.last_ip_address || null,
    locationLabel: formatLocationLabel({
      country: row.last_geo_country,
      region: row.last_geo_region,
      city: row.last_geo_city,
    }),
    lastSeenAt: row.last_seen_at,
    confirmedAt: row.confirmed_at,
  }
}

async function getUserSecurityRecord(userId, dbPool = defaultPool) {
  const [rows] = await dbPool.execute(
    `SELECT
      id,
      email,
      full_name,
      display_name,
      password_hash,
      is_email_verified,
      two_factor_enabled,
      two_factor_secret,
      two_factor_backup_codes
     FROM users
     WHERE id = ? AND deleted_at IS NULL
     LIMIT 1`,
    [userId],
  )
  return rows[0] || null
}

function getAvailableVerificationMethods(user) {
  const methods = []
  if (user?.password_hash) methods.push('password')
  if (user?.two_factor_enabled && user?.two_factor_secret) methods.push('totp')
  if (user?.email && user?.is_email_verified) methods.push('email_otp')
  return methods
}

async function verifyStepUpProof(user, verification, dbPool = defaultPool) {
  const method = String(verification?.method || '').trim().toLowerCase()
  const value = typeof verification?.value === 'string' ? verification.value.trim() : ''

  if (!method || !value) {
    return {
      ok: false,
      status: 422,
      code: 'REAUTH_REQUIRED',
      message: 'Vui lòng xác minh lại danh tính qua kênh tin cậy trước khi xử lý!',
    }
  }

  if (method === 'password') {
    if (!user.password_hash) {
      return { ok: false, status: 400, code: 'REAUTH_METHOD_UNAVAILABLE', message: 'Tài khoản này chưa thiết lập mật khẩu.' }
    }
    const valid = await bcrypt.compare(value, user.password_hash)
    if (!valid) {
      return { ok: false, status: 403, code: 'REAUTH_INVALID', message: 'Mật khẩu hiện tại không đúng!' }
    }
    return { ok: true, method: 'password' }
  }

  if (method === 'totp') {
    if (!user.two_factor_enabled || !user.two_factor_secret) {
      return { ok: false, status: 400, code: 'REAUTH_METHOD_UNAVAILABLE', message: 'Tài khoản chưa bật xác thực 2 bước (2FA).' }
    }
    let valid = false
    if (/^\d{6}$/.test(value)) {
      valid = authenticator.verify({ token: value, secret: user.two_factor_secret })
    }
    if (!valid) {
      const backupMatch = verifyBackupCodeAgainstList(user.two_factor_backup_codes, value)
      if (backupMatch.matched) {
        valid = true
        await dbPool.execute('UPDATE users SET two_factor_backup_codes = ? WHERE id = ?', [
          JSON.stringify(backupMatch.remainingCodes),
          user.id,
        ])
      }
    }
    if (!valid) {
      return { ok: false, status: 403, code: 'REAUTH_INVALID', message: 'Mã xác thực 2FA không đúng!' }
    }
    return { ok: true, method: 'totp' }
  }

  if (method === 'email_otp') {
    const [rows] = await dbPool.execute(
      `SELECT token_hash, attempts, expires_at
       FROM security_reauth_challenges
       WHERE user_id = ?
       LIMIT 1`,
      [user.id],
    )
    const entry = rows[0]
    if (!entry || new Date(entry.expires_at).getTime() <= Date.now()) {
      await dbPool.execute('DELETE FROM security_reauth_challenges WHERE user_id = ?', [user.id]).catch(() => undefined)
      return { ok: false, status: 400, code: 'REAUTH_OTP_EXPIRED', message: 'Mã xác minh Email đã hết hạn. Vui lòng gửi mã mới!' }
    }
    if (Number(entry.attempts || 0) >= REAUTH_OTP_MAX_ATTEMPTS) {
      await dbPool.execute('DELETE FROM security_reauth_challenges WHERE user_id = ?', [user.id]).catch(() => undefined)
      return { ok: false, status: 429, code: 'OTP_ATTEMPTS_EXHAUSTED', message: 'Bạn đã nhập sai mã xác minh quá nhiều lần. Vui lòng gửi mã mới!' }
    }
    const candidateHash = hashToken(`${user.id}:reauth:${value}`)
    if (!hashesEqual(entry.token_hash, candidateHash)) {
      const nextAttempts = Number(entry.attempts || 0) + 1
      if (nextAttempts >= REAUTH_OTP_MAX_ATTEMPTS) {
        await dbPool.execute('DELETE FROM security_reauth_challenges WHERE user_id = ?', [user.id]).catch(() => undefined)
        return {
          ok: false,
          status: 429,
          code: 'OTP_ATTEMPTS_EXHAUSTED',
          remainingAttempts: 0,
          message: 'Bạn đã nhập sai mã xác minh quá nhiều lần. Vui lòng gửi mã mới!',
        }
      }
      await dbPool.execute('UPDATE security_reauth_challenges SET attempts = ? WHERE user_id = ?', [nextAttempts, user.id])
      return {
        ok: false,
        status: 403,
        code: 'REAUTH_INVALID',
        remainingAttempts: Math.max(0, REAUTH_OTP_MAX_ATTEMPTS - nextAttempts),
        message: 'Mã xác minh Email không đúng!',
      }
    }
    await dbPool.execute('DELETE FROM security_reauth_challenges WHERE user_id = ?', [user.id])
    return { ok: true, method: 'email_otp' }
  }

  return { ok: false, status: 400, code: 'REAUTH_METHOD_INVALID', message: 'Phương thức xác minh lại không hợp lệ!' }
}

async function listLoginActivity(request, response, next) {
  try {
    const userId = request.user.id
    const rawLimit = Number(request.query.limit)
    const rawOffset = Number(request.query.offset)
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 50) : 20
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0
    const filter = String(request.query.filter || 'all').trim().toLowerCase()

    let whereClause = 'e.user_id = ?'
    const params = [userId]
    if (filter === 'anomalies') {
      whereClause += ' AND e.is_anomaly = 1'
    } else if (filter === 'pending') {
      whereClause += " AND e.is_anomaly = 1 AND e.resolution_status = 'pending'"
    }

    const [rows] = await defaultPool.execute(
      `SELECT
        e.*,
        s.revoked_at AS session_revoked_at
       FROM login_activity_events e
       LEFT JOIN user_sessions s ON s.id = e.session_id AND s.user_id = e.user_id
       WHERE ${whereClause}
       ORDER BY e.created_at DESC, e.id DESC
       LIMIT ${limit + 1} OFFSET ${offset}`,
      params,
    )

    const hasMore = rows.length > limit
    const pageRows = hasMore ? rows.slice(0, limit) : rows

    const [[[countRow]], [[trustedRow]], user] = await Promise.all([
      defaultPool.execute(
        `SELECT COUNT(*) AS pending_count
         FROM login_activity_events
         WHERE user_id = ? AND is_anomaly = 1 AND resolution_status = 'pending'`,
        [userId],
      ),
      defaultPool.execute(
        `SELECT COUNT(*) AS trusted_count
         FROM trusted_devices
         WHERE user_id = ? AND revoked_at IS NULL`,
        [userId],
      ),
      getUserSecurityRecord(userId),
    ])

    response.json({
      events: pageRows.map((row) => toPublicEvent(row, request.user.session_id)),
      hasMore,
      summary: {
        pendingCount: Number(countRow?.pending_count || 0),
        trustedDevicesCount: Number(trustedRow?.trusted_count || 0),
        twoFactorEnabled: Boolean(user?.two_factor_enabled),
        hasPassword: Boolean(user?.password_hash),
        emailVerified: Boolean(user?.is_email_verified),
        verificationMethods: getAvailableVerificationMethods(user),
      },
    })
  } catch (error) {
    next(error)
  }
}

async function listTrustedDevices(request, response, next) {
  try {
    const [rows] = await defaultPool.execute(
      `SELECT id, device_label, browser_name, os_name, last_ip_address, last_geo_country, last_geo_region, last_geo_city, last_seen_at, confirmed_at
       FROM trusted_devices
       WHERE user_id = ? AND revoked_at IS NULL
       ORDER BY last_seen_at DESC, id DESC`,
      [request.user.id],
    )
    response.json({
      devices: rows.map(toPublicTrustedDevice),
    })
  } catch (error) {
    next(error)
  }
}

async function revokeTrustedDevice(request, response, next) {
  try {
    const deviceId = Number(request.params.deviceId)
    if (!Number.isSafeInteger(deviceId) || deviceId <= 0) {
      return response.status(400).json({ message: 'Thiết bị không hợp lệ!' })
    }

    const [result] = await defaultPool.execute(
      `UPDATE trusted_devices
       SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
      [deviceId, request.user.id],
    )
    if (!result.affectedRows) {
      return response.status(404).json({ message: 'Không tìm thấy thiết bị tin cậy!' })
    }
    response.json({ message: 'Đã bỏ ghi nhớ thiết bị tin cậy!' })
  } catch (error) {
    next(error)
  }
}

async function requestSecurityReauthOtp(request, response, next, deps = {}) {
  const dbPool = deps.pool || defaultPool
  const sendSecurityAlertEmail = deps.sendSecurityAlertEmail || defaultSendSecurityAlertEmail
  try {
    await dbPool.execute('DELETE FROM security_reauth_challenges WHERE expires_at <= CURRENT_TIMESTAMP').catch(() => undefined)
    const user = await getUserSecurityRecord(request.user.id, dbPool)
    if (!user || !user.email || !user.is_email_verified) {
      return response.status(400).json({
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Tài khoản chưa có Email đã xác minh để nhận mã xác nhận!',
      })
    }

    const [existingRows] = await dbPool.execute(
      'SELECT sent_at FROM security_reauth_challenges WHERE user_id = ? LIMIT 1',
      [user.id],
    )
    const existing = existingRows[0]
    const now = Date.now()
    if (existing?.sent_at && now - new Date(existing.sent_at).getTime() < REAUTH_OTP_COOLDOWN_MS) {
      const retryAfterSeconds = Math.max(1, Math.ceil((REAUTH_OTP_COOLDOWN_MS - (now - new Date(existing.sent_at).getTime())) / 1000))
      response.setHeader('Retry-After', String(retryAfterSeconds))
      return response.status(429).json({
        code: 'OTP_RESEND_COOLDOWN',
        retryAfterSeconds,
        message: `Vui lòng đợi ${retryAfterSeconds} giây trước khi gửi lại mã xác minh!`,
      })
    }

    const code = createVerificationCode()
    const tokenHash = hashToken(`${user.id}:reauth:${code}`)
    const mailRes = await sendSecurityAlertEmail({
      email: user.email,
      fullName: user.display_name || user.full_name,
      subject: 'Mã xác minh thao tác bảo mật đăng nhập',
      title: 'Xác minh danh tính bảo mật',
      description: `Mã xác minh của bạn là: ${code}. Mã có hiệu lực trong 10 phút để xác nhận hoặc thu hồi hoạt động đăng nhập bất thường.`,
    })
    if (mailRes?.failed) {
      return response.status(503).json({
        code: 'EMAIL_DELIVERY_FAILED',
        message: 'Chưa gửi được Email xác minh. Vui lòng thử lại sau ít phút!',
      })
    }

    const expiresAt = new Date(now + REAUTH_OTP_TTL_MS)
    await dbPool.execute(
      `INSERT INTO security_reauth_challenges (user_id, token_hash, attempts, sent_at, expires_at)
       VALUES (?, ?, 0, CURRENT_TIMESTAMP, ?)
       ON DUPLICATE KEY UPDATE
         token_hash = VALUES(token_hash),
         attempts = 0,
         sent_at = CURRENT_TIMESTAMP,
         expires_at = VALUES(expires_at)`,
      [user.id, tokenHash, expiresAt],
    )

    const devCode = mailRes?.skipped && process.env.NODE_ENV !== 'production' ? code : null
    response.json({
      message: devCode
        ? 'Đã tạo mã xác minh bảo mật (môi trường phát triển)!'
        : 'Đã gửi mã xác minh tới Email đã xác minh của bạn!',
      devCode,
      expiresInSeconds: Math.floor(REAUTH_OTP_TTL_MS / 1000),
      resendCooldownSeconds: Math.floor(REAUTH_OTP_COOLDOWN_MS / 1000),
    })
  } catch (error) {
    next(error)
  }
}

async function confirmLoginActivity(request, response, next, deps = {}) {
  const dbPool = deps.pool || defaultPool
  const emitToUsers = deps.emitToUsers || defaultEmitToUsers
  try {
    const eventPublicId = String(request.params.eventId || '').trim()
    if (!eventPublicId) {
      return response.status(400).json({ message: 'Sự kiện đăng nhập không hợp lệ!' })
    }

    const [eventRows] = await dbPool.execute(
      `SELECT e.*, s.revoked_at AS session_revoked_at
       FROM login_activity_events e
       LEFT JOIN user_sessions s ON s.id = e.session_id AND s.user_id = e.user_id
       WHERE e.public_id = ? AND e.user_id = ?
       LIMIT 1`,
      [eventPublicId, request.user.id],
    )
    const event = eventRows[0]
    if (!event) {
      return response.status(404).json({ message: 'Không tìm thấy sự kiện đăng nhập!' })
    }
    if (event.outcome !== 'success') {
      return response.status(400).json({ message: 'Chỉ có thể xác nhận "Đây là tôi" cho lần đăng nhập thành công!' })
    }
    if (!event.is_anomaly || event.resolution_status !== 'pending') {
      return response.status(409).json({
        code: 'EVENT_ALREADY_RESOLVED',
        message: 'Sự kiện đăng nhập này đã được xử lý trước đó!',
      })
    }

    const user = await getUserSecurityRecord(request.user.id, dbPool)
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy tài khoản!' })
    }

    const check = await verifyStepUpProof(user, request.body?.verification, dbPool)
    if (!check.ok) {
      return response.status(check.status).json({
        code: check.code,
        message: check.message,
        ...(check.remainingAttempts !== undefined ? { remainingAttempts: check.remainingAttempts } : {}),
      })
    }

    const rememberDevice = Boolean(request.body?.rememberDevice)
    const [updateRes] = await dbPool.execute(
      `UPDATE login_activity_events
       SET resolution_status = 'confirmed',
         resolved_at = CURRENT_TIMESTAMP,
         resolved_by_session_id = ?,
         remember_device = ?
       WHERE id = ? AND user_id = ? AND resolution_status = 'pending'`,
      [request.user.session_id || null, rememberDevice ? 1 : 0, event.id, request.user.id],
    )
    if (!updateRes?.affectedRows) {
      return response.status(409).json({
        code: 'EVENT_ALREADY_RESOLVED',
        message: 'Sự kiện đăng nhập này đã được xử lý trước đó!',
      })
    }

    // Always record confirmed region so future logins from the same confirmed region don't alert.
    if (event.geo_country) {
      const locationKey = buildLocationKey(event.geo_country, event.geo_region || '')
      if (locationKey) {
        await dbPool.execute(
          `INSERT INTO user_known_locations (user_id, location_key, geo_country, geo_region, geo_city, first_confirmed_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
           ON DUPLICATE KEY UPDATE
             geo_city = COALESCE(NULLIF(VALUES(geo_city), ''), geo_city),
             last_seen_at = CURRENT_TIMESTAMP`,
          [request.user.id, locationKey, event.geo_country, event.geo_region || '', event.geo_city || ''],
        )
      }
    }

    // Only remember device when user explicitly opts in; 2FA setting remains unchanged.
    if (rememberDevice && event.device_key_hash) {
      await dbPool.execute(
        `INSERT INTO trusted_devices (
           user_id, device_key_hash, device_label, browser_name, os_name,
           last_ip_address, last_geo_country, last_geo_region, last_geo_city,
           last_seen_at, confirmed_at, revoked_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
         ON DUPLICATE KEY UPDATE
           device_label = COALESCE(VALUES(device_label), device_label),
           browser_name = COALESCE(VALUES(browser_name), browser_name),
           os_name = COALESCE(VALUES(os_name), os_name),
           last_ip_address = COALESCE(VALUES(last_ip_address), last_ip_address),
           last_geo_country = COALESCE(VALUES(last_geo_country), last_geo_country),
           last_geo_region = COALESCE(VALUES(last_geo_region), last_geo_region),
           last_geo_city = COALESCE(VALUES(last_geo_city), last_geo_city),
           last_seen_at = CURRENT_TIMESTAMP,
           confirmed_at = CURRENT_TIMESTAMP,
           revoked_at = NULL`,
        [
          request.user.id,
          event.device_key_hash,
          event.device_name || null,
          event.browser_name || null,
          event.os_name || null,
          event.ip_address || null,
          event.geo_country || null,
          event.geo_region || null,
          event.geo_city || null,
        ],
      )
    }

    const [[updatedRow]] = await dbPool.execute(
      `SELECT e.*, s.revoked_at AS session_revoked_at
       FROM login_activity_events e
       LEFT JOIN user_sessions s ON s.id = e.session_id AND s.user_id = e.user_id
       WHERE e.id = ? LIMIT 1`,
      [event.id],
    )
    try {
      emitToUsers([request.user.id], 'security:login-activity-changed', { eventId: event.public_id })
    } catch {
      // non-fatal
    }

    response.json({
      message: rememberDevice
        ? 'Đã xác nhận hoạt động, ghi nhận vùng và lưu thiết bị tin cậy. Cài đặt 2FA vẫn được giữ nguyên.'
        : 'Đã xác nhận hoạt động và ghi nhận vùng đăng nhập. Cài đặt 2FA vẫn được giữ nguyên.',
      event: toPublicEvent(updatedRow, request.user.session_id),
      twoFactorPreserved: true,
    })
  } catch (error) {
    next(error)
  }
}

async function rejectLoginActivity(request, response, next, deps = {}) {
  const dbPool = deps.pool || defaultPool
  const disconnectUserSessions = deps.disconnectUserSessions || defaultDisconnectUserSessions
  const invalidateUserSessionCache = deps.invalidateUserSessionCache || defaultInvalidateUserSessionCache
  const deletePushSubscriptionsByUser = deps.deletePushSubscriptionsByUser || defaultDeletePushSubscriptionsByUser
  const updateUserPresenceFromSessions = deps.updateUserPresenceFromSessions || defaultUpdateUserPresenceFromSessions
  const emitToUsers = deps.emitToUsers || defaultEmitToUsers

  try {
    const eventPublicId = String(request.params.eventId || '').trim()
    if (!eventPublicId) {
      return response.status(400).json({ message: 'Sự kiện đăng nhập không hợp lệ!' })
    }

    const [eventRows] = await dbPool.execute(
      `SELECT e.*, s.revoked_at AS session_revoked_at
       FROM login_activity_events e
       LEFT JOIN user_sessions s ON s.id = e.session_id AND s.user_id = e.user_id
       WHERE e.public_id = ? AND e.user_id = ?
       LIMIT 1`,
      [eventPublicId, request.user.id],
    )
    const event = eventRows[0]
    if (!event) {
      return response.status(404).json({ message: 'Không tìm thấy sự kiện đăng nhập!' })
    }

    if (event.outcome !== 'success') {
      return response.status(400).json({ message: 'Chỉ có thể thu hồi phiên cho sự kiện đăng nhập thành công!' })
    }
    if (!event.is_anomaly || event.resolution_status !== 'pending') {
      return response.status(409).json({
        code: 'EVENT_ALREADY_RESOLVED',
        message: 'Sự kiện đăng nhập này đã được xử lý trước đó!',
      })
    }

    const user = await getUserSecurityRecord(request.user.id, dbPool)
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy tài khoản!' })
    }

    const check = await verifyStepUpProof(user, request.body?.verification, dbPool)
    if (!check.ok) {
      return response.status(check.status).json({
        code: check.code,
        message: check.message,
        ...(check.remainingAttempts !== undefined ? { remainingAttempts: check.remainingAttempts } : {}),
      })
    }

    const [updateRes] = await dbPool.execute(
      `UPDATE login_activity_events
       SET resolution_status = 'rejected',
         resolved_at = CURRENT_TIMESTAMP,
         resolved_by_session_id = ?,
         remember_device = 0
       WHERE id = ? AND user_id = ? AND resolution_status = 'pending'`,
      [request.user.session_id || null, event.id, request.user.id],
    )
    if (!updateRes?.affectedRows) {
      return response.status(409).json({
        code: 'EVENT_ALREADY_RESOLVED',
        message: 'Sự kiện đăng nhập này đã được xử lý trước đó!',
      })
    }

    // Remove trust for this device if previously trusted.
    if (event.device_key_hash) {
      await dbPool.execute(
        `UPDATE trusted_devices
         SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ? AND device_key_hash = ? AND revoked_at IS NULL`,
        [request.user.id, event.device_key_hash],
      )
    }

    // Revoke ONLY the suspicious session (refresh token, push, active socket).
    let revokedSessionId = null
    let revokedCurrentSession = false
    if (event.session_id) {
      revokedSessionId = String(event.session_id)
      revokedCurrentSession = Boolean(request.user.session_id && Number(event.session_id) === Number(request.user.session_id))
      await dbPool.execute(
        `UPDATE user_sessions
         SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ?`,
        [event.session_id, request.user.id],
      )
      invalidateUserSessionCache(request.user.id)
      await deletePushSubscriptionsByUser(request.user.id, Number(event.session_id)).catch(() => undefined)
      await disconnectUserSessions(request.user.id, {
        targetSessionIds: [Number(event.session_id)],
        reason: 'suspicious_login_rejected',
        message: 'Phiên đăng nhập lạ đã bị thu hồi theo yêu cầu bảo mật của bạn.',
      })
      await updateUserPresenceFromSessions(request.user.id, { mode: 'offline-only' }).catch(() => undefined)
    }

    const [[updatedRow]] = await dbPool.execute(
      `SELECT e.*, s.revoked_at AS session_revoked_at
       FROM login_activity_events e
       LEFT JOIN user_sessions s ON s.id = e.session_id AND s.user_id = e.user_id
       WHERE e.id = ? LIMIT 1`,
      [event.id],
    )
    try {
      emitToUsers([request.user.id], 'security:login-activity-changed', { eventId: event.public_id })
    } catch {
      // non-fatal
    }

    response.json({
      message: 'Đã thu hồi phiên đăng nhập lạ và bỏ ghi nhớ thiết bị. Hãy đổi mật khẩu và kiểm tra các phiên còn lại.',
      event: toPublicEvent(updatedRow, request.user.session_id),
      revokedSessionId,
      revokedCurrentSession,
      guidance: {
        shouldChangePassword: true,
        shouldReviewSessions: true,
        shouldEnable2FA: !user.two_factor_enabled,
      },
    })
  } catch (error) {
    next(error)
  }
}

async function acknowledgeLoginActivity(request, response, next, deps = {}) {
  const dbPool = deps.pool || defaultPool
  const emitToUsers = deps.emitToUsers || defaultEmitToUsers
  try {
    const eventPublicId = String(request.params.eventId || '').trim()
    if (!eventPublicId) {
      return response.status(400).json({ message: 'Sự kiện đăng nhập không hợp lệ!' })
    }

    const [eventRows] = await dbPool.execute(
      `SELECT e.*, s.revoked_at AS session_revoked_at
       FROM login_activity_events e
       LEFT JOIN user_sessions s ON s.id = e.session_id AND s.user_id = e.user_id
       WHERE e.public_id = ? AND e.user_id = ?
       LIMIT 1`,
      [eventPublicId, request.user.id],
    )
    const event = eventRows[0]
    if (!event) {
      return response.status(404).json({ message: 'Không tìm thấy sự kiện đăng nhập!' })
    }

    if (!event.is_anomaly || !['failed_password', 'failed_2fa'].includes(event.outcome)) {
      return response.status(400).json({
        code: 'INVALID_EVENT_FOR_ACKNOWLEDGE',
        message: 'Chỉ áp dụng thao tác này cho cảnh báo đăng nhập hoặc xác thực 2FA thất bại!',
      })
    }
    if (event.resolution_status !== 'pending') {
      return response.status(409).json({
        code: 'EVENT_ALREADY_RESOLVED',
        message: 'Sự kiện đăng nhập này đã được xử lý trước đó!',
      })
    }

    const user = await getUserSecurityRecord(request.user.id, dbPool)
    const [updateRes] = await dbPool.execute(
      `UPDATE login_activity_events
       SET resolution_status = 'acknowledged',
         resolved_at = CURRENT_TIMESTAMP,
         resolved_by_session_id = ?
       WHERE id = ? AND user_id = ? AND resolution_status = 'pending'`,
      [request.user.session_id || null, event.id, request.user.id],
    )
    if (!updateRes?.affectedRows) {
      return response.status(409).json({
        code: 'EVENT_ALREADY_RESOLVED',
        message: 'Sự kiện đăng nhập này đã được xử lý trước đó!',
      })
    }

    const [[updatedRow]] = await dbPool.execute(
      `SELECT e.*, s.revoked_at AS session_revoked_at
       FROM login_activity_events e
       LEFT JOIN user_sessions s ON s.id = e.session_id AND s.user_id = e.user_id
       WHERE e.id = ? LIMIT 1`,
      [event.id],
    )
    try {
      emitToUsers([request.user.id], 'security:login-activity-changed', { eventId: event.public_id })
    } catch {
      // non-fatal
    }

    response.json({
      message: 'Đã ghi nhận hoạt động thử sai. Các phiên hợp lệ hiện tại vẫn được giữ nguyên.',
      event: toPublicEvent(updatedRow, request.user.session_id),
      guidance: {
        keepValidSessions: true,
        shouldChangePassword: true,
        shouldEnable2FA: !user?.two_factor_enabled,
        recoveryPath: '/forgot-password',
      },
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  acknowledgeLoginActivity,
  confirmLoginActivity,
  listLoginActivity,
  listTrustedDevices,
  rejectLoginActivity,
  requestSecurityReauthOtp,
  revokeTrustedDevice,
}
