const { pool } = require('../config/db')
const { emitToUsers } = require('../realtime/socket')
const logger = require('../utils/logger')

async function listPresencePeerUserIds(userId) {
  const [rows] = await pool.execute(
    `SELECT DISTINCT peer.user_id
    FROM (
      SELECT contact_user_id AS user_id
      FROM contacts
      WHERE owner_user_id = ? AND status = 'accepted'
      UNION
      SELECT cp2.user_id
      FROM conversation_participants AS cp1
      INNER JOIN conversation_participants AS cp2
        ON cp2.conversation_id = cp1.conversation_id
        AND cp2.user_id <> ?
        AND cp2.left_at IS NULL
      WHERE cp1.user_id = ? AND cp1.left_at IS NULL
    ) AS peer`,
    [userId, userId, userId],
  )
  return rows.map((row) => Number(row.user_id))
}

async function emitPresenceChanged(userId, presence) {
  try {
    const [userRows] = await pool.execute(
      `SELECT public_id, show_activity_status FROM users WHERE id = ?`,
      [userId],
    )
    const userPublicId = userRows[0]?.public_id ? String(userRows[0].public_id) : undefined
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
        ...(userPublicId ? { userPublicId } : {}),
        presence: visiblePresence,
      },
    )
  } catch (error) {
    logger.error('Không thể phát ra sự kiện hiện diện thời gian thực:', error)
  }
}

async function markUserOnlineFromSocket(userId, options = {}) {
  if (!userId) return
  try {
    await pool.execute(
      `UPDATE users
      SET presence = 'online',
        last_seen_at = CURRENT_TIMESTAMP,
        online_since = COALESCE(online_since, CURRENT_TIMESTAMP),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [userId],
    )
    if (options.emit !== false) {
      await emitPresenceChanged(userId, 'online')
    }
  } catch (error) {
    logger.debug('markUserOnlineFromSocket note:', error?.message || error)
  }
}

async function markUserOfflineFromSocket(userId) {
  if (!userId) return
  try {
    await pool.execute(
      `UPDATE users
      SET presence = 'offline',
        last_seen_at = CURRENT_TIMESTAMP,
        online_since = NULL,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [userId],
    )
    await emitPresenceChanged(userId, 'offline')
  } catch (error) {
    logger.debug('markUserOfflineFromSocket note:', error?.message || error)
  }
}

async function touchOnlineUsersLastSeen(userIds = []) {
  const uniqueIds = [...new Set(userIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))]
  if (uniqueIds.length === 0) return
  try {
    const placeholders = uniqueIds.map(() => '?').join(', ')
    await pool.execute(
      `UPDATE users
      SET last_seen_at = CURRENT_TIMESTAMP
      WHERE id IN (${placeholders})
        AND presence = 'online'`,
      uniqueIds,
    )
  } catch (error) {
    logger.debug('touchOnlineUsersLastSeen note:', error?.message || error)
  }
}

async function updateUserPresenceFromSessions(userId, options = {}) {
  const mode = options.mode === 'offline-only' ? 'offline-only' : 'sync'

  if (mode === 'offline-only') {
    const [rows] = await pool.execute(
      `SELECT COUNT(*) AS active_count
       FROM user_sessions
       WHERE user_id = ?
         AND revoked_at IS NULL
         AND expires_at > CURRENT_TIMESTAMP`,
      [userId],
    )
    const hasActive = Number(rows[0]?.active_count || 0) > 0
    if (!hasActive) {
      await pool.execute(
        `UPDATE users
         SET presence = 'offline',
           last_seen_at = CURRENT_TIMESTAMP,
           online_since = NULL,
           updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [userId],
      )
      const peerIds = await listPresencePeerUserIds(userId)
      emitToUsers(peerIds, 'presence:changed', {
        userId: String(userId),
        presence: 'offline',
      })
    }
    return
  }

  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS active_session_count
    FROM user_sessions
    WHERE user_id = ?
      AND revoked_at IS NULL
      AND expires_at > CURRENT_TIMESTAMP`,
    [userId],
  )

  const hasActiveSession = Number(rows[0]?.active_session_count || 0) > 0
  const nextPresence = hasActiveSession ? 'online' : 'offline'

  await pool.execute(
    `UPDATE users
    SET presence = ?,
      last_seen_at = CURRENT_TIMESTAMP,
      online_since = IF(? = 'online', COALESCE(online_since, CURRENT_TIMESTAMP), NULL),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?`,
    [nextPresence, nextPresence, userId],
  )

  await emitPresenceChanged(userId, nextPresence)
}

module.exports = {
  emitPresenceChanged,
  listPresencePeerUserIds,
  markUserOfflineFromSocket,
  markUserOnlineFromSocket,
  touchOnlineUsersLastSeen,
  updateUserPresenceFromSessions,
}
