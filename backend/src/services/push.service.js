const { createHash } = require('crypto')
const net = require('net')
const webPush = require('web-push')
const { pool } = require('../config/db')
const logger = require('../utils/logger')

let tableReadyPromise = null
let vapidConfiguredKey = null

const MAX_PUSH_ENDPOINT_LENGTH = 1024
const MAX_PUSH_PAYLOAD_BYTES = 3600

function isPrivateOrReservedIpv4(ip) {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true
  }
  const [a, b] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a >= 224) return true
  return false
}

function isPrivateOrReservedIp(rawHost) {
  const host = String(rawHost || '').toLowerCase().replace(/^\[|\]$/g, '')
  const ipVersion = net.isIP(host)
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(host)
  }
  if (ipVersion === 6) {
    if (host === '::' || host === '::1') return true
    if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return true
    if (host.startsWith('::ffff:')) {
      const mapped = host.slice(7)
      if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped)
      return true
    }
    return false
  }
  return false
}

function isSafePushEndpoint(endpoint) {
  if (typeof endpoint !== 'string') return false
  const trimmed = endpoint.trim()
  if (!trimmed || trimmed.length > MAX_PUSH_ENDPOINT_LENGTH) {
    return false
  }

  let parsed
  try {
    parsed = new URL(trimmed)
  } catch {
    return false
  }

  if (parsed.protocol !== 'https:') return false
  if (parsed.username || parsed.password) return false

  const hostname = (parsed.hostname || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (!hostname) return false
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === '0.0.0.0'
  ) {
    return false
  }

  if (isPrivateOrReservedIp(hostname)) {
    return false
  }

  return true
}

function getVapidConfig() {
  const publicKey = process.env.VAPID_PUBLIC_KEY || ''
  const privateKey = process.env.VAPID_PRIVATE_KEY || ''

  if (!publicKey || !privateKey) {
    return null
  }

  return {
    publicKey,
    privateKey,
    subject: process.env.VAPID_SUBJECT || 'mailto:noreply@inboxsystem.local',
  }
}

function configureWebPush() {
  const config = getVapidConfig()

  if (!config) {
    return null
  }

  const cacheKey = `${config.subject}:${config.publicKey}`
  if (vapidConfiguredKey !== cacheKey) {
    webPush.setVapidDetails(config.subject, config.publicKey, config.privateKey)
    vapidConfiguredKey = cacheKey
  }

  return config
}

async function ensurePushSubscriptionsTable() {
  if (!tableReadyPromise) {
    tableReadyPromise = (async () => {
      await pool.execute(
        `CREATE TABLE IF NOT EXISTS push_subscriptions (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          user_id BIGINT UNSIGNED NOT NULL,
          session_id BIGINT UNSIGNED NULL,
          endpoint TEXT NOT NULL,
          endpoint_hash CHAR(64) NOT NULL,
          p256dh_key TEXT NOT NULL,
          auth_key TEXT NOT NULL,
          user_agent VARCHAR(255) NULL,
          last_used_at DATETIME NULL,
          failure_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uq_push_subscriptions_endpoint (endpoint_hash),
          INDEX idx_push_subscriptions_user (user_id),
          INDEX idx_push_subscriptions_session (session_id),
          CONSTRAINT fk_push_subscriptions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
          CONSTRAINT fk_push_subscriptions_session FOREIGN KEY (session_id) REFERENCES user_sessions (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      )

      const migrations = [
        'ALTER TABLE push_subscriptions ADD COLUMN session_id BIGINT UNSIGNED NULL AFTER user_id',
        'ALTER TABLE push_subscriptions ADD COLUMN last_used_at DATETIME NULL AFTER user_agent',
        'ALTER TABLE push_subscriptions ADD COLUMN failure_count SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER last_used_at',
        'ALTER TABLE push_subscriptions ADD INDEX idx_push_subscriptions_session (session_id)',
        'ALTER TABLE push_subscriptions ADD CONSTRAINT fk_push_subscriptions_session FOREIGN KEY (session_id) REFERENCES user_sessions (id) ON DELETE CASCADE',
      ]
      for (const sql of migrations) {
        try {
          await pool.query(sql)
        } catch (err) {
          if (
            err.code !== 'ER_DUP_FIELDNAME' &&
            err.code !== 'ER_DUP_KEYNAME' &&
            err.code !== 'ER_FK_DUP_NAME' &&
            err.code !== 'ER_CANT_CREATE_TABLE'
          ) {
            logger.debug('Push subscription column migration note:', err.message)
          }
        }
      }
    })().catch((error) => {
      tableReadyPromise = null
      throw error
    })
  }

  await tableReadyPromise
}

function hashEndpoint(endpoint) {
  return createHash('sha256').update(endpoint).digest('hex')
}

async function savePushSubscription(userId, subscription, userAgent = '', sessionId = null) {
  await ensurePushSubscriptionsTable()

  await pool.execute(
    `INSERT INTO push_subscriptions (
      user_id,
      session_id,
      endpoint,
      endpoint_hash,
      p256dh_key,
      auth_key,
      user_agent,
      last_used_at,
      failure_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, 0)
    ON DUPLICATE KEY UPDATE
      user_id = VALUES(user_id),
      session_id = VALUES(session_id),
      p256dh_key = VALUES(p256dh_key),
      auth_key = VALUES(auth_key),
      user_agent = VALUES(user_agent),
      last_used_at = CURRENT_TIMESTAMP,
      failure_count = 0,
      updated_at = CURRENT_TIMESTAMP`,
    [
      userId,
      sessionId || null,
      subscription.endpoint.trim(),
      hashEndpoint(subscription.endpoint.trim()),
      subscription.keys.p256dh,
      subscription.keys.auth,
      userAgent.slice(0, 255),
    ],
  )
}

async function deletePushSubscription(userId, endpoint) {
  await ensurePushSubscriptionsTable()

  await pool.execute(
    `DELETE FROM push_subscriptions
    WHERE user_id = ? AND endpoint_hash = ?`,
    [userId, hashEndpoint(String(endpoint || '').trim())],
  )
}

async function deletePushSubscriptionsByUser(userId, sessionId = null) {
  await ensurePushSubscriptionsTable()
  if (!userId) return

  if (sessionId) {
    await pool.execute(
      `DELETE FROM push_subscriptions
       WHERE user_id = ? AND session_id = ?`,
      [userId, sessionId],
    )
    return
  }

  await pool.execute(
    `DELETE FROM push_subscriptions
     WHERE user_id = ?`,
    [userId],
  )
}

async function removeFailedSubscription(endpointHash) {
  await ensurePushSubscriptionsTable()

  await pool.execute(
    `DELETE FROM push_subscriptions
    WHERE endpoint_hash = ?`,
    [endpointHash],
  )
}

async function recordSubscriptionFailure(endpointHash) {
  await ensurePushSubscriptionsTable()
  await pool.execute(
    `UPDATE push_subscriptions
     SET failure_count = failure_count + 1
     WHERE endpoint_hash = ?`,
    [endpointHash],
  )
  await pool.execute(
    `DELETE FROM push_subscriptions
     WHERE endpoint_hash = ? AND failure_count >= 3`,
    [endpointHash],
  )
}

function buildCappedPushPayload(rawPayload = {}) {
  const candidate = {
    type: rawPayload.type || 'notification',
    title: String(rawPayload.title || 'Inbox').slice(0, 120),
    body: String(rawPayload.body || ''),
    icon: rawPayload.icon || '/Favicon.png',
    badge: rawPayload.badge || '/Favicon.png',
    tag: rawPayload.tag ? String(rawPayload.tag).slice(0, 80) : 'inbox-notification',
    url: rawPayload.url ? String(rawPayload.url).slice(0, 300) : '/',
    renotify: rawPayload.renotify !== undefined ? Boolean(rawPayload.renotify) : true,
    requireInteraction: Boolean(rawPayload.requireInteraction),
    conversationId: rawPayload.conversationId ? String(rawPayload.conversationId) : undefined,
    messageId: rawPayload.messageId ? String(rawPayload.messageId) : undefined,
  }

  let encoded = JSON.stringify(candidate)
  if (Buffer.byteLength(encoded, 'utf8') <= MAX_PUSH_PAYLOAD_BYTES) {
    return encoded
  }

  let bodyLimit = 500
  while (bodyLimit >= 40) {
    candidate.body =
      candidate.body.length > bodyLimit ? `${candidate.body.slice(0, bodyLimit)}...` : candidate.body
    encoded = JSON.stringify(candidate)
    if (Buffer.byteLength(encoded, 'utf8') <= MAX_PUSH_PAYLOAD_BYTES) {
      return encoded
    }
    bodyLimit = Math.floor(bodyLimit / 2)
  }

  return JSON.stringify({
    type: candidate.type,
    title: candidate.title.slice(0, 80),
    body: candidate.body.slice(0, 120),
    tag: candidate.tag,
    url: candidate.url,
  })
}

async function sendWebPushToUsers(userIds, payload, options = {}) {
  const config = configureWebPush()

  if (!config || !Array.isArray(userIds) || !userIds.length) {
    return
  }

  await ensurePushSubscriptionsTable()

  const uniqueUserIds = [...new Set(userIds.filter(Boolean))]

  if (!uniqueUserIds.length) {
    return
  }

  const placeholders = uniqueUserIds.map(() => '?').join(', ')
  const [subscriptions] = await pool.execute(
    `SELECT endpoint, endpoint_hash, p256dh_key, auth_key
    FROM push_subscriptions
    WHERE user_id IN (${placeholders})`,
    uniqueUserIds,
  )

  if (!subscriptions.length) {
    return
  }

  const serializedPayload = buildCappedPushPayload(payload)
  const pushOptions = {
    TTL: Number.isFinite(Number(options.TTL)) ? Number(options.TTL) : 86400,
    urgency: options.urgency || 'normal',
    ...(options.topic ? { topic: String(options.topic).slice(0, 32) } : {}),
  }

  const BATCH_SIZE = 20
  for (let i = 0; i < subscriptions.length; i += BATCH_SIZE) {
    const batch = subscriptions.slice(i, i + BATCH_SIZE)
    await Promise.allSettled(
      batch.map(async (subscription) => {
        if (!isSafePushEndpoint(subscription.endpoint)) {
          await removeFailedSubscription(subscription.endpoint_hash)
          return
        }

        try {
          await webPush.sendNotification(
            {
              endpoint: subscription.endpoint,
              keys: {
                p256dh: subscription.p256dh_key,
                auth: subscription.auth_key,
              },
            },
            serializedPayload,
            pushOptions,
          )
          pool
            .execute(
              `UPDATE push_subscriptions
               SET last_used_at = CURRENT_TIMESTAMP, failure_count = 0
               WHERE endpoint_hash = ?`,
              [subscription.endpoint_hash],
            )
            .catch(() => undefined)
        } catch (error) {
          if (error.statusCode === 404 || error.statusCode === 410) {
            await removeFailedSubscription(subscription.endpoint_hash)
          } else {
            await recordSubscriptionFailure(subscription.endpoint_hash).catch(() => undefined)
            logger.warn('[WEB_PUSH] Gửi thông báo thất bại:', {
              statusCode: error?.statusCode,
              message: error?.message,
            })
          }
        }
      }),
    )
  }
}

module.exports = {
  configureWebPush,
  deletePushSubscription,
  deletePushSubscriptionsByUser,
  getVapidConfig,
  isSafePushEndpoint,
  savePushSubscription,
  sendWebPushToUsers,
}
