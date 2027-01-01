const { createHash } = require('crypto')
const webPush = require('web-push')
const { pool } = require('../config/db')
const logger = require('../utils/logger')
const { isSafePushEndpoint } = require('../utils/networkSafety')

let tableReadyPromise = null
let vapidConfiguredKey = null

const MAX_PUSH_PAYLOAD_BYTES = 3600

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
          notification_preferences JSON NULL,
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

      // Additive device policy; legacy NULL values keep previews hidden.
      const migrations = [
        'ALTER TABLE push_subscriptions ADD COLUMN notification_preferences JSON NULL AFTER user_agent',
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

// Missing/malformed policy never grants permission to transmit previews or play sound.
function normalizePushPreferences(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    const prefs = parsed && !Array.isArray(parsed) &&
      ['webPushEnabled', 'soundEnabled', 'hidePreviewOnLockScreen', 'doNotDisturb']
        .every((key) => typeof parsed[key] === 'boolean') ? parsed : null
    return {
      webPushEnabled: prefs?.webPushEnabled !== false,
      hidePreviewOnLockScreen: prefs?.hidePreviewOnLockScreen !== false,
      doNotDisturb: prefs?.doNotDisturb === true,
      soundEnabled: prefs?.soundEnabled === true,
    }
  } catch {
    return normalizePushPreferences(null)
  }
}

async function savePushSubscription(userId, subscription, userAgent = '', sessionId = null, preferences = null) {
  if (!sessionId) return false
  await ensurePushSubscriptionsTable()

  const [result] = await pool.execute(
    `INSERT INTO push_subscriptions (
      user_id,
      session_id,
      endpoint,
      endpoint_hash,
      p256dh_key,
      auth_key,
      user_agent,
      notification_preferences,
      last_used_at,
      failure_count
    ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, 0
      FROM user_sessions s INNER JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.user_id = ? AND s.revoked_at IS NULL
        AND s.expires_at > CURRENT_TIMESTAMP
        AND u.is_active = 1 AND u.deleted_at IS NULL AND u.deactivated_at IS NULL
    ON DUPLICATE KEY UPDATE
      user_id = VALUES(user_id),
      session_id = VALUES(session_id),
      p256dh_key = VALUES(p256dh_key),
      auth_key = VALUES(auth_key),
      user_agent = VALUES(user_agent),
      notification_preferences = VALUES(notification_preferences),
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
      JSON.stringify(normalizePushPreferences(preferences)),
      sessionId,
      userId,
    ],
  )
  return result.affectedRows > 0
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

async function deleteInactivePushSubscriptionsByUser(userId) {
  await ensurePushSubscriptionsTable()
  await pool.execute(
    `DELETE p FROM push_subscriptions p
     LEFT JOIN user_sessions s ON s.id = p.session_id AND s.user_id = p.user_id
     WHERE p.user_id = ?
       AND (s.id IS NULL OR s.revoked_at IS NOT NULL OR s.expires_at <= CURRENT_TIMESTAMP)`,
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
    silent: Boolean(rawPayload.silent),
    previewHidden: Boolean(rawPayload.previewHidden),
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
    silent: candidate.silent,
    previewHidden: candidate.previewHidden,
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
    `SELECT p.endpoint, p.endpoint_hash, p.p256dh_key, p.auth_key, p.user_id, p.session_id
     FROM push_subscriptions p
     INNER JOIN user_sessions s ON s.id = p.session_id AND s.user_id = p.user_id
     INNER JOIN users u ON u.id = p.user_id
     WHERE p.user_id IN (${placeholders}) AND s.revoked_at IS NULL
       AND s.expires_at > CURRENT_TIMESTAMP
       AND u.is_active = 1 AND u.deleted_at IS NULL AND u.deactivated_at IS NULL`,
    uniqueUserIds,
  )

  if (!subscriptions.length) {
    return
  }

  // Resolve secret policy server-side; callers need not send a new security flag.
  const conversationId = payload?.conversationId || /^\/chat\/([^/?#]+)/.exec(payload?.url || '')?.[1]
  let secretOrUnknownConversation = Boolean(payload?.isE2ee || payload?.conversationType === 'secret')
  if (conversationId) {
    const [conversations] = await pool.execute(
      'SELECT type FROM conversations WHERE id = ? LIMIT 1', [conversationId],
    )
    secretOrUnknownConversation ||= !conversations[0] || conversations[0].type === 'secret'
  }
  const pushOptions = {
    timeout: 10000,
    TTL: Number.isFinite(Number(options.TTL)) ? Number(options.TTL) : 86400,
    urgency: options.urgency || 'normal',
    ...(options.topic ? { topic: String(options.topic).slice(0, 32) } : {}),
  }

  const BATCH_SIZE = 20
  for (let i = 0; i < subscriptions.length; i += BATCH_SIZE) {
    const batch = subscriptions.slice(i, i + BATCH_SIZE)
    const safeBatch = []
    for (const subscription of batch) {
      if (!isSafePushEndpoint(subscription.endpoint)) {
        await removeFailedSubscription(subscription.endpoint_hash)
      } else {
        safeBatch.push(subscription)
      }
    }
    if (!safeBatch.length) continue

    // Recheck the entire batch in one query: a cached authenticated user is not authority to push.
    const batchHashes = [...new Set(safeBatch.map((s) => s.endpoint_hash))]
    const hashPlaceholders = batchHashes.map(() => '?').join(', ')
    const [activeRows] = await pool.execute(
      `SELECT p.endpoint_hash, p.user_id, p.session_id, p.notification_preferences
       FROM push_subscriptions p
       INNER JOIN user_sessions s ON s.id = p.session_id AND s.user_id = p.user_id
       INNER JOIN users u ON u.id = p.user_id
       WHERE p.endpoint_hash IN (${hashPlaceholders})
         AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP
         AND u.is_active = 1 AND u.deleted_at IS NULL AND u.deactivated_at IS NULL`,
      batchHashes,
    )
    const activeByKey = new Map()
    for (const row of activeRows || []) {
      activeByKey.set(`${row.endpoint_hash}:${row.user_id}:${row.session_id}`, row)
    }

    const succeededHashes = []
    await Promise.allSettled(
      safeBatch.map(async (subscription) => {
        try {
          const activeRow = activeByKey.get(`${subscription.endpoint_hash}:${subscription.user_id}:${subscription.session_id}`)
          if (!activeRow) return
          const prefs = normalizePushPreferences(activeRow.notification_preferences)
          const isDismiss = payload?.type === 'dismiss'
          if (!isDismiss && (!prefs.webPushEnabled || prefs.doNotDisturb)) return
          const hidePreview = prefs.hidePreviewOnLockScreen || secretOrUnknownConversation
          // Replace, rather than overlay, to keep names/content/URLs out of hidden payloads.
          const devicePayload = isDismiss
            ? { type: 'dismiss', tag: payload.tag }
            : hidePreview
              ? { title: 'Inbox', body: 'Bạn có thông báo mới', url: '/', tag: 'inbox-notification', previewHidden: true }
              : payload
          const serializedPayload = buildCappedPushPayload({
            ...devicePayload,
            silent: !prefs.soundEnabled || Boolean(payload?.silent),
          })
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
          succeededHashes.push(subscription.endpoint_hash)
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

    if (succeededHashes.length > 0) {
      const uniqueSucceeded = [...new Set(succeededHashes)]
      const updatePlaceholders = uniqueSucceeded.map(() => '?').join(', ')
      pool
        .execute(
          `UPDATE push_subscriptions
           SET last_used_at = CURRENT_TIMESTAMP, failure_count = 0
           WHERE endpoint_hash IN (${updatePlaceholders})`,
          uniqueSucceeded,
        )
        .catch(() => undefined)
    }
  }
}

async function sendWebPushToSessions(userId, sessionIds, payload, options = {}) {
  const config = configureWebPush()
  const uniqueSessionIds = [...new Set((Array.isArray(sessionIds) ? sessionIds : []).map((id) => Number(id)).filter((id) => Number.isSafeInteger(id) && id > 0))]
  if (!config || !userId || !uniqueSessionIds.length) {
    return { sentCount: 0, skipped: !config || !uniqueSessionIds.length }
  }

  await ensurePushSubscriptionsTable()
  const placeholders = uniqueSessionIds.map(() => '?').join(', ')
  const [subscriptions] = await pool.execute(
    `SELECT p.endpoint, p.endpoint_hash, p.p256dh_key, p.auth_key, p.user_id, p.session_id
     FROM push_subscriptions p
     INNER JOIN user_sessions s ON s.id = p.session_id AND s.user_id = p.user_id
     INNER JOIN users u ON u.id = p.user_id
     WHERE p.user_id = ? AND p.session_id IN (${placeholders})
       AND s.revoked_at IS NULL
       AND s.expires_at > CURRENT_TIMESTAMP
       AND u.is_active = 1 AND u.deleted_at IS NULL AND u.deactivated_at IS NULL`,
    [userId, ...uniqueSessionIds],
  )

  if (!subscriptions.length) {
    return { sentCount: 0, skipped: true }
  }

  const pushOptions = {
    timeout: 10000,
    TTL: Number.isFinite(Number(options.TTL)) ? Number(options.TTL) : 86400,
    urgency: options.urgency || 'high',
    ...(options.topic ? { topic: String(options.topic).slice(0, 32) } : {}),
  }

  let sentCount = 0
  let failedCount = 0
  let suppressedCount = 0
  const BATCH_SIZE = 20
  for (let i = 0; i < subscriptions.length; i += BATCH_SIZE) {
    const batch = subscriptions.slice(i, i + BATCH_SIZE)
    const safeBatch = []
    for (const subscription of batch) {
      if (!isSafePushEndpoint(subscription.endpoint)) {
        await removeFailedSubscription(subscription.endpoint_hash)
        failedCount += 1
      } else {
        safeBatch.push(subscription)
      }
    }
    if (!safeBatch.length) continue

    const batchHashes = [...new Set(safeBatch.map((s) => s.endpoint_hash))]
    const hashPlaceholders = batchHashes.map(() => '?').join(', ')
    const [activeRows] = await pool.execute(
      `SELECT p.endpoint_hash, p.user_id, p.session_id, p.notification_preferences
       FROM push_subscriptions p
       INNER JOIN user_sessions s ON s.id = p.session_id AND s.user_id = p.user_id
       INNER JOIN users u ON u.id = p.user_id
       WHERE p.endpoint_hash IN (${hashPlaceholders})
         AND p.user_id = ?
         AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP
         AND u.is_active = 1 AND u.deleted_at IS NULL AND u.deactivated_at IS NULL`,
      [...batchHashes, userId],
    )
    const activeByKey = new Map()
    for (const row of activeRows || []) {
      activeByKey.set(`${row.endpoint_hash}:${row.user_id}:${row.session_id}`, row)
    }

    const succeededHashes = []
    await Promise.allSettled(
      safeBatch.map(async (subscription) => {
        try {
          const activeRow = activeByKey.get(`${subscription.endpoint_hash}:${subscription.user_id}:${subscription.session_id}`)
          if (!activeRow) {
            suppressedCount += 1
            return
          }
          const prefs = normalizePushPreferences(activeRow.notification_preferences)
          if (!prefs.webPushEnabled || prefs.doNotDisturb) {
            suppressedCount += 1
            return
          }
          const devicePayload = prefs.hidePreviewOnLockScreen
            ? { title: 'Inbox', body: 'Cảnh báo bảo mật tài khoản', url: '/settings?section=login-activity', tag: payload?.tag || 'security-login-alert', previewHidden: true }
            : payload
          const serializedPayload = buildCappedPushPayload({
            ...devicePayload,
            silent: !prefs.soundEnabled || Boolean(payload?.silent),
          })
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
          sentCount += 1
          succeededHashes.push(subscription.endpoint_hash)
        } catch (error) {
          if (error.statusCode === 404 || error.statusCode === 410) {
            await removeFailedSubscription(subscription.endpoint_hash)
            suppressedCount += 1
          } else {
            failedCount += 1
            await recordSubscriptionFailure(subscription.endpoint_hash).catch(() => undefined)
            logger.warn('[WEB_PUSH] Gửi cảnh báo bảo mật thất bại:', {
              statusCode: error?.statusCode,
              message: error?.message,
            })
          }
        }
      }),
    )

    if (succeededHashes.length > 0) {
      const uniqueSucceeded = [...new Set(succeededHashes)]
      const updatePlaceholders = uniqueSucceeded.map(() => '?').join(', ')
      pool
        .execute(
          `UPDATE push_subscriptions SET last_used_at = CURRENT_TIMESTAMP, failure_count = 0 WHERE endpoint_hash IN (${updatePlaceholders})`,
          uniqueSucceeded,
        )
        .catch(() => undefined)
    }
  }

  return { sentCount, failedCount, suppressedCount, skipped: false }
}

module.exports = {
  configureWebPush,
  deletePushSubscription,
  deletePushSubscriptionsByUser,
  deleteInactivePushSubscriptionsByUser,
  getVapidConfig,
  isSafePushEndpoint,
  savePushSubscription,
  sendWebPushToSessions,
  sendWebPushToUsers,
}
