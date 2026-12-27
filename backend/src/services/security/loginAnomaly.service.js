const { randomUUID, createHash } = require('crypto')
const { pool: defaultPool } = require('../../config/db')
const { emitToUsers: defaultEmitToUsers } = require('../../realtime/socket')
const { extractDeviceInfo } = require('./deviceFingerprint')
const { resolveTrustedGeo, buildLocationKey, getComparableIpVariants } = require('./geoIp.service')
const { getLoginAnomalyConfig } = require('./loginAnomalyConfig')
const {
  enqueueAlertDeliveries,
  parseReasons,
  scheduleEventDeliveryAsync,
} = require('./loginAlertDelivery.service')
const logger = require('../../utils/logger')

const SEVERITY_RANK = {
  info: 0,
  warning: 1,
  high: 2,
  critical: 3,
}

function pickHighestSeverity(reasons) {
  let max = 'info'
  for (const reason of reasons) {
    let level = 'warning'
    if (reason === 'success_after_failures') level = 'critical'
    else if (reason === 'two_factor_failed') level = 'high'
    if (SEVERITY_RANK[level] > SEVERITY_RANK[max]) max = level
  }
  return max
}

async function resolveSessionContext(userId, request, options = {}) {
  const device = extractDeviceInfo(userId, request)
  const geo = await resolveTrustedGeo(request, options)
  return { device, geo }
}

async function getDeviceTrustStatus(userId, deviceKeyHash, dbPool = defaultPool) {
  if (!userId || !deviceKeyHash) return 'none'
  const [rows] = await dbPool.execute(
    `SELECT id, revoked_at FROM trusted_devices
     WHERE user_id = ? AND device_key_hash = ?
     LIMIT 1`,
    [userId, deviceKeyHash],
  )
  if (!rows[0]) return 'none'
  return rows[0].revoked_at ? 'revoked' : 'trusted'
}

async function isDeviceExplicitlyRejected(userId, deviceKeyHash, dbPool = defaultPool) {
  if (!userId || !deviceKeyHash) return false
  const [rows] = await dbPool.execute(
    `SELECT resolution_status FROM login_activity_events
     WHERE user_id = ?
       AND device_key_hash = ?
       AND resolution_status IN ('confirmed', 'rejected')
     ORDER BY id DESC
     LIMIT 1`,
    [userId, deviceKeyHash],
  )
  return rows[0]?.resolution_status === 'rejected'
}

async function hasAnyPriorLoginHistory(userId, sessionId, dbPool = defaultPool) {
  if (!userId) return false
  const [trustedRows, eventRows, sessionRows] = await Promise.all([
    dbPool.execute(
      `SELECT id FROM trusted_devices WHERE user_id = ? LIMIT 1`,
      [userId],
    ),
    dbPool.execute(
      `SELECT id FROM login_activity_events
       WHERE user_id = ? AND outcome = 'success'
       LIMIT 1`,
      [userId],
    ),
    dbPool.execute(
      `SELECT id FROM user_sessions
       WHERE user_id = ? AND id <> ?
       LIMIT 1`,
      [userId, sessionId || 0],
    ),
  ])
  return Boolean(trustedRows[0]?.[0] || eventRows[0]?.[0] || sessionRows[0]?.[0])
}

async function hasPriorKnownDeviceLogin({ userId, sessionId, device, geo, dbPool = defaultPool }) {
  if (!userId || !device) return false

  // 1. Same user + exact device_key_hash already succeeded before (and was not rejected/revoked).
  if (device.deviceKeyHash) {
    const [priorEventByHash, priorSessionByHash] = await Promise.all([
      dbPool.execute(
        `SELECT id FROM login_activity_events
         WHERE user_id = ?
           AND outcome = 'success'
           AND device_key_hash = ?
           AND resolution_status <> 'rejected'
         LIMIT 1`,
        [userId, device.deviceKeyHash],
      ),
      dbPool.execute(
        `SELECT id FROM user_sessions
         WHERE user_id = ?
           AND id <> ?
           AND device_key_hash = ?
           AND revoked_at IS NULL
         LIMIT 1`,
        [userId, sessionId || 0, device.deviceKeyHash],
      ),
    ])
    if (priorEventByHash[0]?.[0] || priorSessionByHash[0]?.[0]) {
      return true
    }
  }

  // 2. Same user + same browser + same OS + same normalized IP (covers cleared localStorage,
  // secondary browser profiles, or IPv4/IPv6 loopback on the exact same machine & network).
  const hasKnownBrowser = Boolean(device.browserName && device.browserName !== 'Unknown browser')
  const hasKnownOs = Boolean(device.osName && device.osName !== 'Unknown OS')
  const ipVariants = getComparableIpVariants(geo?.ipAddress)

  if (hasKnownBrowser && hasKnownOs && ipVariants.length > 0) {
    const placeholders = ipVariants.map(() => '?').join(', ')
    const [priorEventByMachine, priorSessionByMachine] = await Promise.all([
      dbPool.execute(
        `SELECT id FROM login_activity_events
         WHERE user_id = ?
           AND outcome = 'success'
           AND browser_name = ?
           AND os_name = ?
           AND ip_address IN (${placeholders})
           AND resolution_status <> 'rejected'
         LIMIT 1`,
        [userId, device.browserName, device.osName, ...ipVariants],
      ),
      dbPool.execute(
        `SELECT id FROM user_sessions
         WHERE user_id = ?
           AND id <> ?
           AND browser_name = ?
           AND os_name = ?
           AND ip_address IN (${placeholders})
           AND revoked_at IS NULL
         LIMIT 1`,
        [userId, sessionId || 0, device.browserName, device.osName, ...ipVariants],
      ),
    ])
    if (priorEventByMachine[0]?.[0] || priorSessionByMachine[0]?.[0]) {
      return true
    }
  }

  return false
}

async function seedBaselineDeviceAndLocation(userId, device, geo, dbPool = defaultPool) {
  if (device?.deviceKeyHash) {
    await dbPool
      .execute(
        `INSERT INTO trusted_devices (
           user_id, device_key_hash, device_label, browser_name, os_name,
           last_ip_address, last_geo_country, last_geo_region, last_geo_city,
           last_seen_at, confirmed_at, revoked_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
         ON DUPLICATE KEY UPDATE
           last_seen_at = CURRENT_TIMESTAMP`,
        [
          userId,
          device.deviceKeyHash,
          device.deviceName || null,
          device.browserName || null,
          device.osName || null,
          geo?.ipAddress || null,
          geo?.country || null,
          geo?.region || null,
          geo?.city || null,
        ],
      )
      .catch(() => undefined)
  }

  if (geo?.country) {
    const locKey = geo.locationKey || buildLocationKey(geo.country, geo.region)
    if (locKey) {
      await dbPool
        .execute(
          `INSERT INTO user_known_locations (
             user_id, location_key, geo_country, geo_region, geo_city,
             first_confirmed_at, last_seen_at
           ) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
           ON DUPLICATE KEY UPDATE
             last_seen_at = CURRENT_TIMESTAMP`,
          [userId, locKey, geo.country, geo.region || '', geo.city || ''],
        )
        .catch(() => undefined)
    }
  }
}

async function isLocationKnown(userId, locationKey, dbPool = defaultPool) {
  if (!userId || !locationKey) return true // Missing location never triggers a new-location alert
  const [rows] = await dbPool.execute(
    `SELECT id FROM user_known_locations
     WHERE user_id = ? AND location_key = ?
     LIMIT 1`,
    [userId, locationKey],
  )
  return Boolean(rows[0])
}

async function countRecentOutcome(userId, outcome, windowMinutes, dbPool = defaultPool) {
  const [rows] = await dbPool.execute(
    `SELECT COUNT(*) AS cnt, MIN(created_at) AS first_at
     FROM login_activity_events
     WHERE user_id = ?
       AND outcome = ?
       AND created_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)`,
    [userId, outcome, windowMinutes],
  )
  return {
    count: Number(rows[0]?.cnt || 0),
    firstAt: rows[0]?.first_at || null,
  }
}

async function findRecentAnomalyByReason(userId, outcome, reasonCode, windowMinutes, dbPool = defaultPool) {
  const [rows] = await dbPool.execute(
    `SELECT id, public_id, attempt_count, reasons_json, severity, window_started_at, created_at
     FROM login_activity_events
     WHERE user_id = ?
       AND outcome = ?
       AND is_anomaly = 1
       AND JSON_CONTAINS(reasons_json, JSON_QUOTE(?))
       AND created_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)
     ORDER BY id DESC
     LIMIT 1`,
    [userId, outcome, reasonCode, windowMinutes],
  )
  return rows[0] || null
}

async function hasRecentFailedThreshold(userId, windowMinutes, threshold, dbPool = defaultPool) {
  const [anomalyRows] = await dbPool.execute(
    `SELECT id FROM login_activity_events
     WHERE user_id = ?
       AND outcome = 'failed_password'
       AND is_anomaly = 1
       AND JSON_CONTAINS(reasons_json, JSON_QUOTE('failed_threshold'))
       AND created_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)
     LIMIT 1`,
    [userId, windowMinutes],
  )
  if (anomalyRows[0]) return true

  const recent = await countRecentOutcome(userId, 'failed_password', windowMinutes, dbPool)
  return recent.count >= threshold
}

async function insertLoginEvent(dbPool, payload) {
  const publicId = payload.publicId || randomUUID()
  const reasonsJson = payload.reasons?.length ? JSON.stringify([...new Set(payload.reasons)]) : null
  try {
    const [result] = await dbPool.execute(
      `INSERT INTO login_activity_events (
        public_id,
        user_id,
        session_id,
        auth_method,
        outcome,
        is_anomaly,
        severity,
        reasons_json,
        attempt_count,
        window_started_at,
        window_ended_at,
        dedup_key,
        device_key_hash,
        device_name,
        browser_name,
        os_name,
        user_agent,
        ip_address,
        geo_country,
        geo_region,
        geo_city,
        geo_source,
        resolution_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        publicId,
        payload.userId,
        payload.sessionId || null,
        payload.authMethod || 'password',
        payload.outcome,
        payload.isAnomaly ? 1 : 0,
        payload.severity || 'info',
        reasonsJson,
        Number(payload.attemptCount || 1),
        payload.windowStartedAt || null,
        payload.windowEndedAt || null,
        payload.dedupKey || null,
        payload.device?.deviceKeyHash || null,
        payload.device?.deviceName || null,
        payload.device?.browserName || null,
        payload.device?.osName || null,
        payload.device?.userAgent || null,
        payload.geo?.ipAddress || null,
        payload.geo?.country || null,
        payload.geo?.region || null,
        payload.geo?.city || null,
        payload.geo?.source || null,
        payload.resolutionStatus || 'none',
      ],
    )
    return { id: result.insertId, publicId, duplicate: false }
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY' && payload.dedupKey) {
      const [existingRows] = await dbPool.execute(
        `SELECT id, public_id FROM login_activity_events WHERE user_id = ? AND dedup_key = ? LIMIT 1`,
        [payload.userId, payload.dedupKey],
      )
      const existing = existingRows[0]
      if (existing) {
        await dbPool.execute(
          `UPDATE login_activity_events
           SET attempt_count = attempt_count + 1, window_ended_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [existing.id],
        )
        return { id: existing.id, publicId: existing.public_id, duplicate: true }
      }
    }
    throw err
  }
}

async function recordLoginAttempt({
  userId,
  sessionId = null,
  authMethod = 'password',
  outcome,
  request = null,
  context = null,
  challengeKey = null,
}, deps = {}) {
  if (!userId || !outcome) return null
  const dbPool = deps.pool || defaultPool
  const env = deps.env || process.env
  const emitToUsers = deps.emitToUsers || defaultEmitToUsers
  const cfg = getLoginAnomalyConfig(env)
  const resolvedContext = context || (await resolveSessionContext(userId, request, { env, fetchImpl: deps.fetchImpl }))
  const { device, geo } = resolvedContext
  const nowDate = new Date()

  if (outcome === 'failed_password') {
    const existingCoalesced = await findRecentAnomalyByReason(
      userId,
      'failed_password',
      'failed_threshold',
      cfg.failedCoalesceMinutes,
      dbPool,
    )

    if (existingCoalesced) {
      await dbPool.execute(
        `UPDATE login_activity_events
         SET attempt_count = attempt_count + 1,
           window_ended_at = CURRENT_TIMESTAMP,
           ip_address = COALESCE(?, ip_address),
           device_name = COALESCE(?, device_name),
           browser_name = COALESCE(?, browser_name),
           os_name = COALESCE(?, os_name),
           geo_country = COALESCE(?, geo_country),
           geo_region = COALESCE(?, geo_region),
           geo_city = COALESCE(?, geo_city)
         WHERE id = ?`,
        [
          geo.ipAddress,
          device.deviceName,
          device.browserName,
          device.osName,
          geo.country,
          geo.region,
          geo.city,
          existingCoalesced.id,
        ],
      )
      // Also record the raw attempt row as non-anomaly so sliding-window math stays accurate.
      await insertLoginEvent(dbPool, {
        userId,
        authMethod,
        outcome: 'failed_password',
        isAnomaly: false,
        severity: 'info',
        reasons: [],
        attemptCount: 1,
        device,
        geo,
        resolutionStatus: 'none',
      })
      try {
        emitToUsers([userId], 'security:login-activity-changed', { eventId: existingCoalesced.public_id })
      } catch {
        // non-fatal
      }
      return { id: existingCoalesced.id, publicId: existingCoalesced.public_id, coalesced: true, isAnomaly: true, reasons: ['failed_threshold'] }
    }

    const recentFailures = await countRecentOutcome(userId, 'failed_password', cfg.failedWindowMinutes, dbPool)
    const totalAttempts = recentFailures.count + 1
    const crossedThreshold = totalAttempts >= cfg.failedThreshold

    const inserted = await insertLoginEvent(dbPool, {
      userId,
      authMethod,
      outcome: 'failed_password',
      isAnomaly: crossedThreshold,
      severity: crossedThreshold ? 'warning' : 'info',
      reasons: crossedThreshold ? ['failed_threshold'] : [],
      attemptCount: crossedThreshold ? totalAttempts : 1,
      windowStartedAt: crossedThreshold ? (recentFailures.firstAt || nowDate) : null,
      windowEndedAt: crossedThreshold ? nowDate : null,
      dedupKey: crossedThreshold ? `failed_threshold:${userId}:${Math.floor(Date.now() / (cfg.failedCoalesceMinutes * 60000))}` : null,
      device,
      geo,
      resolutionStatus: crossedThreshold ? 'pending' : 'none',
    })

    if (crossedThreshold && !inserted.duplicate) {
      await enqueueAlertDeliveries(inserted.id, userId, { pool: dbPool, env })
      if (deps.deliverImmediately) {
        await deps.deliverImmediately(inserted.id)
      } else {
        scheduleEventDeliveryAsync(inserted.id, deps)
      }
    }
    return { ...inserted, coalesced: Boolean(inserted.duplicate), isAnomaly: crossedThreshold, reasons: crossedThreshold ? ['failed_threshold'] : [] }
  }

  if (outcome === 'failed_2fa') {
    const burstKey = challengeKey
      ? `2fa:${createHash('sha256').update(String(challengeKey)).digest('hex').slice(0, 24)}`
      : null
    const existing2FA = burstKey
      ? (await dbPool.execute(
          `SELECT id, public_id FROM login_activity_events
           WHERE user_id = ? AND outcome = 'failed_2fa' AND is_anomaly = 1 AND dedup_key = ?
           ORDER BY id DESC LIMIT 1`,
          [userId, burstKey],
        ))[0][0]
      : await findRecentAnomalyByReason(userId, 'failed_2fa', 'two_factor_failed', cfg.twoFactorCoalesceMinutes, dbPool)

    if (existing2FA) {
      await dbPool.execute(
        `UPDATE login_activity_events
         SET attempt_count = attempt_count + 1,
           window_ended_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [existing2FA.id],
      )
      try {
        emitToUsers([userId], 'security:login-activity-changed', { eventId: existing2FA.public_id })
      } catch {
        // non-fatal
      }
      return { id: existing2FA.id, publicId: existing2FA.public_id, coalesced: true, isAnomaly: true, reasons: ['two_factor_failed'] }
    }

    const inserted = await insertLoginEvent(dbPool, {
      userId,
      authMethod: '2fa',
      outcome: 'failed_2fa',
      isAnomaly: true,
      severity: 'high',
      reasons: ['two_factor_failed'],
      attemptCount: 1,
      windowStartedAt: nowDate,
      windowEndedAt: nowDate,
      dedupKey: burstKey || `2fa_window:${userId}:${Math.floor(Date.now() / (cfg.twoFactorCoalesceMinutes * 60000))}`,
      device,
      geo,
      resolutionStatus: 'pending',
    })

    if (!inserted.duplicate) {
      await enqueueAlertDeliveries(inserted.id, userId, { pool: dbPool, env })
      if (deps.deliverImmediately) {
        await deps.deliverImmediately(inserted.id)
      } else {
        scheduleEventDeliveryAsync(inserted.id, deps)
      }
    }
    return { ...inserted, coalesced: Boolean(inserted.duplicate), isAnomaly: true, reasons: ['two_factor_failed'] }
  }

  if (outcome === 'success') {
    const reasons = []
    const [trustStatus, explicitlyRejected, locationKnown, hadRecentFailedBurst, recentSuccesses] = await Promise.all([
      getDeviceTrustStatus(userId, device.deviceKeyHash, dbPool),
      isDeviceExplicitlyRejected(userId, device.deviceKeyHash, dbPool),
      geo.country ? isLocationKnown(userId, geo.locationKey || buildLocationKey(geo.country, geo.region), dbPool) : Promise.resolve(true),
      hasRecentFailedThreshold(userId, cfg.successAfterFailureWindowMinutes, cfg.failedThreshold, dbPool),
      countRecentOutcome(userId, 'success', cfg.successWindowMinutes, dbPool),
    ])

    let deviceTrusted = trustStatus === 'trusted'
    let deviceRecognized = deviceTrusted
    let effectiveLocationKnown = locationKnown

    if (!deviceRecognized && trustStatus !== 'revoked' && !explicitlyRejected) {
      const priorKnown = await hasPriorKnownDeviceLogin({ userId, sessionId, device, geo, dbPool })
      if (priorKnown) {
        deviceRecognized = true
      } else if (!hadRecentFailedBurst) {
        const hadAnyHistory = await hasAnyPriorLoginHistory(userId, sessionId, dbPool)
        if (!hadAnyHistory) {
          // Very first login on an account establishes the baseline device & region
          // instead of firing a false-positive "new device" alarm on initial sign-in.
          await seedBaselineDeviceAndLocation(userId, device, geo, dbPool)
          deviceRecognized = true
          deviceTrusted = true
          effectiveLocationKnown = true
        }
      }
    }

    if (!deviceRecognized) {
      reasons.push('new_device')
    }
    if (geo.country && !effectiveLocationKnown) {
      reasons.push('new_location')
    }
    if (hadRecentFailedBurst) {
      reasons.push('success_after_failures')
    }

    const totalSuccesses = recentSuccesses.count + 1
    let alreadyAlertedHighFreq = false
    if (totalSuccesses >= cfg.successThreshold) {
      alreadyAlertedHighFreq = Boolean(
        await findRecentAnomalyByReason(userId, 'success', 'high_success_frequency', cfg.successWindowMinutes, dbPool),
      )
      if (!alreadyAlertedHighFreq) {
        reasons.push('high_success_frequency')
      }
    }

    const isAnomaly = reasons.length > 0
    const severity = isAnomaly ? pickHighestSeverity(reasons) : 'info'

    // Touch last_seen_at for known trusted device / known location without creating false confirmations.
    if (deviceTrusted && device.deviceKeyHash) {
      dbPool.execute(
        `UPDATE trusted_devices
         SET last_seen_at = CURRENT_TIMESTAMP,
           last_ip_address = COALESCE(?, last_ip_address),
           last_geo_country = COALESCE(?, last_geo_country),
           last_geo_region = COALESCE(?, last_geo_region),
           last_geo_city = COALESCE(?, last_geo_city)
         WHERE user_id = ? AND device_key_hash = ? AND revoked_at IS NULL`,
        [geo.ipAddress, geo.country, geo.region, geo.city, userId, device.deviceKeyHash],
      ).catch(() => undefined)
    }
    if (geo.country && effectiveLocationKnown) {
      const locKey = geo.locationKey || buildLocationKey(geo.country, geo.region)
      if (locKey) {
        dbPool.execute(
          `UPDATE user_known_locations SET last_seen_at = CURRENT_TIMESTAMP WHERE user_id = ? AND location_key = ?`,
          [userId, locKey],
        ).catch(() => undefined)
      }
    }

    const inserted = await insertLoginEvent(dbPool, {
      userId,
      sessionId,
      authMethod,
      outcome: 'success',
      isAnomaly,
      severity,
      reasons,
      attemptCount: reasons.includes('high_success_frequency') ? totalSuccesses : 1,
      windowStartedAt: reasons.includes('high_success_frequency') ? (recentSuccesses.firstAt || nowDate) : null,
      windowEndedAt: reasons.includes('high_success_frequency') ? nowDate : null,
      dedupKey: reasons.includes('high_success_frequency') && reasons.length === 1
        ? `high_freq:${userId}:${Math.floor(Date.now() / (cfg.successWindowMinutes * 60000))}`
        : null,
      device,
      geo,
      resolutionStatus: isAnomaly ? 'pending' : 'none',
    })

    if (isAnomaly && !inserted.duplicate) {
      await enqueueAlertDeliveries(inserted.id, userId, { pool: dbPool, env })
      if (deps.deliverImmediately) {
        await deps.deliverImmediately(inserted.id)
      } else {
        scheduleEventDeliveryAsync(inserted.id, deps)
      }
    }

    return { ...inserted, coalesced: Boolean(inserted.duplicate), isAnomaly, severity, reasons }
  }

  return null
}

function recordLoginAttemptSafely(params, deps = {}) {
  Promise.resolve()
    .then(() => recordLoginAttempt(params, deps))
    .catch((err) => {
      logger.warn('[LOGIN_ANOMALY] Không thể ghi nhận sự kiện đăng nhập (không ảnh hưởng đăng nhập):', err?.message || err)
    })
}

module.exports = {
  parseReasons,
  pickHighestSeverity,
  recordLoginAttempt,
  recordLoginAttemptSafely,
  resolveSessionContext,
}
