const { pool } = require('../config/db')
const { ensureUserProfileColumns } = require('../utils/userProfileColumns')
const logger = require('../utils/logger')

const effectivePresenceSql = `CASE
  WHEN m.presence = 'online'
    AND m.last_seen_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 MINUTE)
    THEN 'online'
  WHEN m.presence IN ('away', 'busy') THEN m.presence
  ELSE 'offline'
END`

/**
 * Enriches an array of user objects with mutual friends metrics in a single indexed query.
 * @param {number} currentUserId - The ID of the authenticated user
 * @param {Array<object>} userRows - Array of user objects (each containing `id`, `userId`, or `user_id`)
 * @returns {Promise<Array<object>>} The enriched user array with `mutualCount` and `mutualPreviews`
 */
async function attachMutualFriendsSummary(currentUserId, userRows) {
  if (!Array.isArray(userRows) || userRows.length === 0 || !currentUserId) {
    return userRows || []
  }

  const targetIdSet = new Set()
  for (const user of userRows) {
    const rawId = user.userId || user.user_id || (typeof user.id === 'number' ? user.id : null)
    if (rawId && Number(rawId) !== Number(currentUserId)) {
      targetIdSet.add(Number(rawId))
    }
  }

  const targetIds = Array.from(targetIdSet)
  if (targetIds.length === 0) {
    return userRows.map((u) => ({
      ...u,
      mutualCount: 0,
      mutualPreviews: [],
    }))
  }

  try {
    const [rows] = await pool.query(
      `WITH ranked AS (
        SELECT
          c_target.owner_user_id AS target_user_id,
          m.id AS mutual_user_id,
          m.public_id,
          m.full_name,
          m.display_name,
          m.avatar_url,
          m.handle,
          COUNT(*) OVER (PARTITION BY c_target.owner_user_id) AS mutual_count,
          ROW_NUMBER() OVER (PARTITION BY c_target.owner_user_id ORDER BY m.full_name ASC) AS rn
        FROM contacts c_target
        INNER JOIN contacts c_me
          ON c_me.owner_user_id = ?
          AND c_me.contact_user_id = c_target.contact_user_id
          AND c_me.status = 'accepted'
        INNER JOIN users m
          ON m.id = c_target.contact_user_id
          AND m.deleted_at IS NULL
          AND m.deactivated_at IS NULL
          AND m.is_active = 1
        WHERE c_target.owner_user_id IN (?)
          AND c_target.status = 'accepted'
          AND c_target.contact_user_id != ?
          AND NOT EXISTS (
            SELECT 1 FROM contacts blk
            WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = m.id)
                OR (blk.owner_user_id = m.id AND blk.contact_user_id = ?))
              AND blk.status = 'blocked'
          )
      )
      SELECT target_user_id, mutual_user_id, public_id, full_name, display_name, avatar_url, handle, mutual_count
      FROM ranked
      WHERE rn <= 3
      ORDER BY target_user_id, rn ASC`,
      [currentUserId, targetIds, currentUserId, currentUserId, currentUserId],
    )

    const mutualMap = new Map()
    for (const row of rows) {
      const targetId = Number(row.target_user_id)
      const hasWindowCount = row.mutual_count !== undefined && row.mutual_count !== null
      const entry = mutualMap.get(targetId) || {
        count: hasWindowCount ? Number(row.mutual_count) : 0,
        previews: [],
      }
      if (!hasWindowCount) {
        entry.count += 1
      }
      if (entry.previews.length < 3) {
        entry.previews.push({
          id: row.public_id,
          userId: row.mutual_user_id,
          fullName: row.display_name || row.full_name,
          avatarUrl: row.avatar_url,
          handle: row.handle,
        })
      }
      mutualMap.set(targetId, entry)
    }

    return userRows.map((user) => {
      const rawId = Number(user.userId || user.user_id || (typeof user.id === 'number' ? user.id : 0))
      const summary = mutualMap.get(rawId)
      return {
        ...user,
        mutualCount: summary ? summary.count : 0,
        mutualPreviews: summary ? summary.previews : [],
      }
    })
  } catch (error) {
    logger.error('Lỗi khi tính toán bạn chung (attachMutualFriendsSummary):', error)

    return userRows.map((user) => ({
      ...user,
      mutualCount: user.mutualCount || 0,
      mutualPreviews: user.mutualPreviews || [],
    }))
  }
}

/**
 * Retrieves the mutual friends between current user and target user, respecting privacy & blocks.
 * @param {number} currentUserId
 * @param {number} targetUserId
 * @param {{ limit?: number, offset?: number }} [pagination]
 * @returns {Promise<{ totalCount: number, mutualFriends: Array<object> }>}
 */
async function getMutualFriendsList(currentUserId, targetUserId, pagination = {}) {
  if (!currentUserId || !targetUserId || Number(currentUserId) === Number(targetUserId)) {
    return { totalCount: 0, mutualFriends: [] }
  }

  await ensureUserProfileColumns()
  const rawLimit = Number(pagination.limit)
  const rawOffset = Number(pagination.offset)
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 100
  const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0

  const [[[countRow]], [rows]] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) AS total_count
      FROM contacts c_target
      INNER JOIN contacts c_me
        ON c_me.owner_user_id = ?
        AND c_me.contact_user_id = c_target.contact_user_id
        AND c_me.status = 'accepted'
      INNER JOIN users m
        ON m.id = c_target.contact_user_id
        AND m.deleted_at IS NULL
        AND m.deactivated_at IS NULL
        AND m.is_active = 1
      WHERE c_target.owner_user_id = ?
        AND c_target.status = 'accepted'
        AND c_target.contact_user_id NOT IN (?, ?)
        AND NOT EXISTS (
          SELECT 1 FROM contacts blk
          WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = m.id)
              OR (blk.owner_user_id = m.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )`,
      [currentUserId, targetUserId, currentUserId, targetUserId, currentUserId, currentUserId],
    ),
    pool.query(
      `SELECT
        m.id AS user_id,
        m.public_id AS id,
        m.full_name,
        m.display_name,
        m.avatar_url,
        m.handle,
        m.status_message,
        m.status_emoji,
        m.status_expires_at,
        m.bio,
        m.show_activity_status,
        m.show_bio,
        m.show_status_message,
        ${effectivePresenceSql} AS presence,
        m.created_at,
        c_me.created_at AS friend_since
      FROM contacts c_target
      INNER JOIN contacts c_me
        ON c_me.owner_user_id = ?
        AND c_me.contact_user_id = c_target.contact_user_id
        AND c_me.status = 'accepted'
      INNER JOIN users m
        ON m.id = c_target.contact_user_id
        AND m.deleted_at IS NULL
        AND m.deactivated_at IS NULL
        AND m.is_active = 1
      WHERE c_target.owner_user_id = ?
        AND c_target.status = 'accepted'
        AND c_target.contact_user_id NOT IN (?, ?)
        AND NOT EXISTS (
          SELECT 1 FROM contacts blk
          WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = m.id)
              OR (blk.owner_user_id = m.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )
      ORDER BY m.full_name ASC
      LIMIT ? OFFSET ?`,
      [
        currentUserId,
        targetUserId,
        currentUserId,
        targetUserId,
        currentUserId,
        currentUserId,
        limit,
        offset,
      ],
    ),
  ])
  const totalCount = Number(countRow?.total_count || 0)
  if (totalCount === 0) {
    return { totalCount: 0, mutualFriends: [] }
  }

  const mutualFriends = rows.map((row) => {
    const canShowActivity = row.show_activity_status === undefined || Boolean(row.show_activity_status)
    const showBio = row.show_bio === undefined ? true : Boolean(row.show_bio)
    const showStatus = row.show_status_message === undefined ? true : Boolean(row.show_status_message)
    const statusExpired =
      row.status_expires_at && new Date(row.status_expires_at).getTime() <= Date.now()

    return {
      id: row.id,
      userId: row.user_id,
      fullName: row.display_name || row.full_name,
      avatarUrl: row.avatar_url,
      handle: row.handle,
      statusMessage: showStatus && !statusExpired ? row.status_message : null,
      statusEmoji: showStatus && !statusExpired ? row.status_emoji || null : null,
      bio: showBio ? row.bio : null,
      presence: canShowActivity ? row.presence || 'offline' : 'offline',
      createdAt: row.created_at,
      friendSince: row.friend_since,
    }
  })

  return { totalCount, mutualFriends }
}

module.exports = {
  attachMutualFriendsSummary,
  getMutualFriendsList,
}
