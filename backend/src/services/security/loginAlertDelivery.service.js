const { pool: defaultPool } = require('../../config/db')
const { sendSecurityAlertEmail: defaultSendSecurityAlertEmail } = require('../mail.service')
const { sendWebPushToSessions: defaultSendWebPushToSessions } = require('../push.service')
const { emitToUsers: defaultEmitToUsers } = require('../../realtime/socket')
const { formatLocationLabel } = require('./geoIp.service')
const { getLoginAnomalyConfig } = require('./loginAnomalyConfig')
const logger = require('../../utils/logger')

const REASON_LABELS_VI = {
  new_device: 'thiết bị hoặc trình duyệt mới',
  new_location: 'vị trí mới',
  failed_threshold: 'nhiều lần đăng nhập sai liên tiếp',
  two_factor_failed: 'đúng mật khẩu nhưng xác thực 2FA thất bại',
  success_after_failures: 'đăng nhập thành công ngay sau nhiều lần thử sai',
  high_success_frequency: 'nhiều lần đăng nhập thành công trong thời gian ngắn',
}

const AUTH_METHOD_LABELS_VI = {
  password: 'Mật khẩu',
  google: 'Google',
  facebook: 'Facebook',
  '2fa': 'Xác thực 2 bước (2FA)',
  recovery: 'Khôi phục tài khoản',
}

const RETRY_BACKOFF_SECONDS = [30, 120, 600]

function getAppClientOrigin(env = process.env) {
  const raw = String(env.CLIENT_ORIGIN || env.CLIENT_ORIGINS || '').split(',')[0].trim()
  if (raw) {
    try {
      const parsed = new URL(raw)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin
      }
    } catch {
      // fall through to local default
    }
  }
  return 'http://localhost:5173'
}

function formatDeviceSummary(event) {
  const primary = String(event.device_name || event.browser_name || 'Thiết bị không xác định').trim()
  const os = String(event.os_name || '').trim()
  if (!os) return primary
  if (primary.toLowerCase().includes(os.toLowerCase())) return primary
  return `${primary} · ${os}`
}

function formatAlertTimestampVi(value) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'Asia/Ho_Chi_Minh',
    }).format(date)
  } catch {
    return date.toISOString()
  }
}

function parseReasons(raw) {
  if (Array.isArray(raw)) return raw
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

function buildLoginAlertCopy(event, options = {}) {
  const reasons = parseReasons(event.reasons_json || event.reasons)
  const isCritical = event.severity === 'critical' || reasons.includes('success_after_failures')
  const reasonLabels = reasons.map((r) => REASON_LABELS_VI[r] || r)
  const reasonText = reasonLabels.join(', ') || 'hoạt động đăng nhập bất thường'

  const locationText = formatLocationLabel({
    country: event.geo_country,
    region: event.geo_region,
    city: event.geo_city,
  })
  const deviceText = formatDeviceSummary(event)
  const timeText = formatAlertTimestampVi(event.created_at || new Date())
  const appOrigin = getAppClientOrigin(options.env || process.env)

  let title = 'Cảnh báo đăng nhập bất thường'
  if (isCritical) {
    title = 'Cảnh báo khẩn: Đăng nhập sau nhiều lần thử sai'
  } else if (reasons.includes('two_factor_failed')) {
    title = 'Cảnh báo bảo mật: Xác thực 2FA thất bại'
  } else if (reasons.includes('failed_threshold')) {
    title = 'Phát hiện nhiều lần đăng nhập sai'
  } else if (reasons.includes('high_success_frequency')) {
    title = 'Hoạt động đăng nhập dày đặc'
  } else if (reasons.includes('new_device') && reasons.includes('new_location')) {
    title = 'Đăng nhập từ thiết bị và vị trí mới'
  } else if (reasons.includes('new_location')) {
    title = 'Đăng nhập từ vị trí mới'
  } else if (reasons.includes('new_device')) {
    title = 'Đăng nhập từ thiết bị mới'
  }

  const parts = [`Phát hiện ${reasonText}.`]
  if (deviceText) parts.push(`Thiết bị: ${deviceText}.`)
  if (locationText) parts.push(`Vị trí ước tính: ${locationText}.`)
  if (Number(event.attempt_count || 1) > 1) {
    parts.push(`Số lần thử: ${Number(event.attempt_count)}.`)
  }
  parts.push('Mở Cài đặt → Bảo mật → Hoạt động đăng nhập để kiểm tra và xử lý.')

  const details = [
    { label: 'Thời gian', value: timeText },
    { label: 'Thiết bị', value: deviceText },
    { label: 'Vị trí ước tính', value: locationText || 'Chưa xác định' },
    event.ip_address ? { label: 'Địa chỉ IP', value: event.ip_address } : null,
    event.auth_method ? { label: 'Phương thức', value: AUTH_METHOD_LABELS_VI[event.auth_method] || event.auth_method } : null,
    Number(event.attempt_count || 1) > 1 ? { label: 'Số lần thử', value: `${Number(event.attempt_count)} lần` } : null,
  ].filter(Boolean)

  return {
    title: title.slice(0, 160),
    body: parts.join(' ').slice(0, 500),
    description: `Hệ thống phát hiện ${reasonText} trên tài khoản của bạn. Vui lòng kiểm tra thông tin chi tiết bên dưới để đảm bảo đây là thao tác của chính bạn.`,
    severity: isCritical ? 'critical' : event.severity || 'warning',
    reasons: reasonLabels.map((label) => label.charAt(0).toUpperCase() + label.slice(1)),
    details,
    primaryAction: {
      label: 'Kiểm tra hoạt động đăng nhập',
      url: `${appOrigin}/settings?section=login-activity`,
    },
    secondaryActions: [
      { label: 'Đổi mật khẩu', url: `${appOrigin}/settings?section=password` },
      { label: 'Khôi phục tài khoản', url: `${appOrigin}/forgot-password` },
    ],
  }
}

async function enqueueAlertDeliveries(eventId, userId, options = {}) {
  const dbPool = options.pool || defaultPool
  const cfg = getLoginAnomalyConfig(options.env || process.env)
  const channels = ['in_app', 'trusted_push', 'email']
  const maxAttempts = cfg.deliveryMaxAttempts

  for (const channel of channels) {
    const dedupKey = `login_alert:${eventId}:${channel}`
    await dbPool.execute(
      `INSERT IGNORE INTO security_alert_deliveries (
        event_id,
        user_id,
        channel,
        dedup_key,
        status,
        attempts,
        max_attempts,
        next_retry_at
      ) VALUES (?, ?, ?, ?, 'pending', 0, ?, CURRENT_TIMESTAMP)`,
      [eventId, userId, channel, dedupKey, maxAttempts],
    )
  }
}

async function getTrustedSessionIdsForUser(userId, excludeSessionId = null, dbPool = defaultPool) {
  const [rows] = await dbPool.execute(
    `SELECT DISTINCT s.id
     FROM user_sessions s
     INNER JOIN trusted_devices td
       ON td.user_id = s.user_id
       AND td.device_key_hash = s.device_key_hash
       AND td.revoked_at IS NULL
     WHERE s.user_id = ?
       AND s.revoked_at IS NULL
       AND s.expires_at > CURRENT_TIMESTAMP
       ${excludeSessionId ? 'AND s.id <> ?' : ''}`,
    excludeSessionId ? [userId, excludeSessionId] : [userId],
  )
  return rows.map((r) => Number(r.id)).filter((id) => Number.isSafeInteger(id) && id > 0)
}

async function markDeliveryResult(deliveryId, outcome, { error = null, maxAttempts = 3, attempts = 1 } = {}, dbPool = defaultPool) {
  if (outcome === 'sent') {
    await dbPool.execute(
      `UPDATE security_alert_deliveries
       SET status = 'sent', attempts = ?, sent_at = CURRENT_TIMESTAMP, last_error = NULL, next_retry_at = NULL, locked_at = NULL
       WHERE id = ?`,
      [attempts, deliveryId],
    )
    return
  }

  if (outcome === 'skipped') {
    await dbPool.execute(
      `UPDATE security_alert_deliveries
       SET status = 'skipped', attempts = ?, last_error = ?, next_retry_at = NULL, locked_at = NULL
       WHERE id = ?`,
      [attempts, error ? String(error).slice(0, 255) : null, deliveryId],
    )
    return
  }

  const exhausted = attempts >= maxAttempts
  const backoffSec = RETRY_BACKOFF_SECONDS[Math.min(attempts - 1, RETRY_BACKOFF_SECONDS.length - 1)] || 600
  await dbPool.execute(
    `UPDATE security_alert_deliveries
     SET status = ?,
       attempts = ?,
       last_error = ?,
       locked_at = NULL,
       next_retry_at = ${exhausted ? 'NULL' : 'DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? SECOND)'}
     WHERE id = ?`,
    exhausted
      ? ['failed', attempts, error ? String(error).slice(0, 255) : 'delivery_failed', deliveryId]
      : ['pending', attempts, error ? String(error).slice(0, 255) : 'delivery_failed', backoffSec, deliveryId],
  )
}

async function claimDeliveryRow(delivery, dbPool = defaultPool) {
  const [res] = await dbPool.execute(
    `UPDATE security_alert_deliveries
     SET locked_at = CURRENT_TIMESTAMP, attempts = attempts + 1
     WHERE id = ?
       AND status = 'pending'
       AND attempts < max_attempts
       AND (locked_at IS NULL OR locked_at <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 5 MINUTE))
       AND (next_retry_at IS NULL OR next_retry_at <= CURRENT_TIMESTAMP)`,
    [delivery.id],
  )
  return Boolean(res?.affectedRows > 0)
}

async function processSingleDelivery(delivery, deps = {}) {
  const dbPool = deps.pool || defaultPool
  const emitToUsers = deps.emitToUsers || defaultEmitToUsers
  const sendSecurityAlertEmail = deps.sendSecurityAlertEmail || defaultSendSecurityAlertEmail
  const sendWebPushToSessions = deps.sendWebPushToSessions || defaultSendWebPushToSessions

  if (deps.claim !== false) {
    const claimed = await claimDeliveryRow(delivery, dbPool)
    if (!claimed) {
      return { status: 'skipped', reason: 'already_claimed' }
    }
  }

  const nextAttempts = Number(delivery.attempts || 0) + 1
  const maxAttempts = Number(delivery.max_attempts || 3)

  const [eventRows] = await dbPool.execute(
    `SELECT e.*, u.email, u.full_name, u.display_name, u.is_email_verified, u.is_active, u.deleted_at
     FROM login_activity_events e
     INNER JOIN users u ON u.id = e.user_id
     WHERE e.id = ? AND e.user_id = ?
     LIMIT 1`,
    [delivery.event_id, delivery.user_id],
  )
  const event = eventRows[0]
  if (!event || !event.is_active || event.deleted_at) {
    await markDeliveryResult(delivery.id, 'skipped', { error: 'user_inactive_or_missing', maxAttempts, attempts: nextAttempts }, dbPool)
    return { status: 'skipped' }
  }

  const copy = buildLoginAlertCopy(event)

  try {
    if (delivery.channel === 'in_app') {
      let notifInsertId = null
      try {
        const [notifRes] = await dbPool.execute(
          `INSERT INTO notifications (
            user_id,
            type,
            security_event_id,
            title,
            body
          ) VALUES (?, 'system', ?, ?, ?)`,
          [event.user_id, event.public_id, copy.title, copy.body],
        )
        notifInsertId = notifRes.insertId
      } catch (err) {
        if (err?.code !== 'ER_DUP_ENTRY') throw err
        // Duplicate notification already inserted by a prior concurrent attempt.
        await markDeliveryResult(delivery.id, 'sent', { maxAttempts, attempts: nextAttempts }, dbPool)
        return { status: 'sent', duplicate: true }
      }
      await markDeliveryResult(delivery.id, 'sent', { maxAttempts, attempts: nextAttempts }, dbPool)
      try {
        emitToUsers([event.user_id], 'notifications:changed', {
          eventType: 'login_alert',
          notificationId: String(notifInsertId),
        })
        emitToUsers([event.user_id], 'security:login-activity-changed', {
          eventId: event.public_id,
          severity: event.severity,
        })
      } catch {
        // Non-fatal socket emit error
      }
      return { status: 'sent' }
    }

    if (delivery.channel === 'trusted_push') {
      const trustedSessionIds = await getTrustedSessionIdsForUser(event.user_id, event.session_id || null, dbPool)
      if (!trustedSessionIds.length) {
        await markDeliveryResult(delivery.id, 'skipped', { error: 'no_trusted_sessions', maxAttempts, attempts: nextAttempts }, dbPool)
        return { status: 'skipped' }
      }
      const pushRes = await sendWebPushToSessions(
        event.user_id,
        trustedSessionIds,
        {
          type: 'notification',
          title: copy.title,
          body: copy.body,
          url: '/settings?section=login-activity',
          tag: `login-alert:${event.public_id}`,
          requireInteraction: event.severity === 'critical' || event.severity === 'high',
        },
        { urgency: 'high', TTL: 86400 },
      )
      if (pushRes?.skipped) {
        await markDeliveryResult(delivery.id, 'skipped', { error: 'push_unavailable', maxAttempts, attempts: nextAttempts }, dbPool)
        return { status: 'skipped' }
      }
      if (Number(pushRes?.failedCount || 0) > 0 && Number(pushRes?.sentCount || 0) === 0) {
        await markDeliveryResult(delivery.id, 'failed', { error: 'push_delivery_failed', maxAttempts, attempts: nextAttempts }, dbPool)
        return { status: 'failed' }
      }
      if (Number(pushRes?.sentCount || 0) === 0 && Number(pushRes?.suppressedCount || 0) > 0) {
        await markDeliveryResult(delivery.id, 'skipped', { error: 'push_suppressed_by_prefs', maxAttempts, attempts: nextAttempts }, dbPool)
        return { status: 'skipped' }
      }
      await markDeliveryResult(delivery.id, 'sent', { maxAttempts, attempts: nextAttempts }, dbPool)
      return { status: 'sent' }
    }

    if (delivery.channel === 'email') {
      if (!event.email || !event.is_email_verified) {
        await markDeliveryResult(delivery.id, 'skipped', { error: 'email_not_verified', maxAttempts, attempts: nextAttempts }, dbPool)
        return { status: 'skipped' }
      }
      const mailRes = await sendSecurityAlertEmail({
        email: event.email,
        fullName: event.display_name || event.full_name,
        subject: copy.title,
        title: copy.title,
        description: copy.description,
        severity: copy.severity,
        details: copy.details,
        reasons: copy.reasons,
        primaryAction: copy.primaryAction,
        secondaryActions: copy.secondaryActions,
      })
      if (mailRes?.failed) {
        await markDeliveryResult(delivery.id, 'failed', { error: mailRes.error?.message || 'email_send_failed', maxAttempts, attempts: nextAttempts }, dbPool)
        return { status: 'failed' }
      }
      await markDeliveryResult(delivery.id, mailRes?.skipped ? 'skipped' : 'sent', {
        error: mailRes?.skipped ? 'mail_not_configured' : null,
        maxAttempts,
        attempts: nextAttempts,
      }, dbPool)
      return { status: mailRes?.skipped ? 'skipped' : 'sent' }
    }

    await markDeliveryResult(delivery.id, 'skipped', { error: 'unknown_channel', maxAttempts, attempts: nextAttempts }, dbPool)
    return { status: 'skipped' }
  } catch (error) {
    logger.warn('[LOGIN_ALERT_DELIVERY] Lỗi gửi cảnh báo:', {
      deliveryId: delivery.id,
      channel: delivery.channel,
      error: error?.message || String(error),
    })
    await markDeliveryResult(delivery.id, 'failed', { error: error?.message || 'delivery_error', maxAttempts, attempts: nextAttempts }, dbPool)
    return { status: 'failed' }
  }
}

async function processPendingAlertDeliveries(options = {}) {
  const dbPool = options.pool || defaultPool
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? Math.min(options.limit, 100) : 25
  const eventIdFilter = options.eventId ? Number(options.eventId) : null

  const [rows] = await dbPool.execute(
    `SELECT *
     FROM security_alert_deliveries
     WHERE status = 'pending'
       AND attempts < max_attempts
       AND (locked_at IS NULL OR locked_at <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 5 MINUTE))
       AND (next_retry_at IS NULL OR next_retry_at <= CURRENT_TIMESTAMP)
       ${eventIdFilter ? 'AND event_id = ?' : ''}
     ORDER BY id ASC
     LIMIT ${limit}`,
    eventIdFilter ? [eventIdFilter] : [],
  )

  const summary = { processed: 0, sent: 0, skipped: 0, failed: 0 }
  for (const row of rows) {
    const res = await processSingleDelivery(row, options)
    summary.processed += 1
    if (res.status === 'sent') summary.sent += 1
    else if (res.status === 'skipped') summary.skipped += 1
    else summary.failed += 1
  }
  return summary
}

function scheduleEventDeliveryAsync(eventId, deps = {}) {
  if (!eventId) return
  setImmediate(() => {
    processPendingAlertDeliveries({ ...deps, eventId }).catch((err) => {
      logger.warn('[LOGIN_ALERT_DELIVERY] Xử lý bất đồng bộ thất bại:', err?.message || err)
    })
  })
}

module.exports = {
  REASON_LABELS_VI,
  buildLoginAlertCopy,
  enqueueAlertDeliveries,
  getTrustedSessionIdsForUser,
  parseReasons,
  processPendingAlertDeliveries,
  processSingleDelivery,
  scheduleEventDeliveryAsync,
}
