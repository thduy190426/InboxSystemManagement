const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const { sendWebPushToUsers } = require('../push.service')
const logger = require('../../utils/logger')
const { assertSchemaReady } = require('../schemaReadiness.service')

async function ensureMessageRequestStatusColumn() {
  await assertSchemaReady()
}

function escapeLikePattern(value) {
  return String(value || '').replace(/[\\%_]/g, '\\$&')
}

function parsePositiveId(value) {
  const numeric = Number(value)
  return Number.isInteger(numeric) && numeric > 0 ? numeric : null
}

function parsePagination(query = {}, defaultLimit = 100, maxLimit = 200) {
  const rawLimit = Number(query.limit)
  const rawOffset = Number(query.offset)
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit
  const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0
  return { limit, offset }
}

function pushWebNotificationToUsers(userIds, payload) {
  sendWebPushToUsers(userIds, payload).catch((error) => {
    logger.error('Không thể gửi thông báo đẩy trên Web:', error)
  })
}

const effectivePresenceSql = `CASE
  WHEN users.presence = 'online'
    AND users.last_seen_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 MINUTE)
    THEN 'online'
  WHEN users.presence IN ('away', 'busy') THEN users.presence
  ELSE 'offline'
END`

const USER_CONTACT_COLUMNS = `
  users.id,
  users.public_id,
  users.full_name,
  users.display_name,
  users.handle,
  users.email,
  users.phone,
  users.gender,
  users.address,
  users.birth_date,
  users.avatar_url,
  users.cover_url,
  users.bio,
  users.status_message,
  users.status_emoji,
  users.status_expires_at,
  users.show_activity_status,
  users.show_phone,
  users.show_address,
  users.show_gender,
  users.show_birth_date,
  users.show_bio,
  users.show_status_message,
  users.last_seen_at,
  users.online_since,
  users.created_at,
  users.updated_at,
  ${effectivePresenceSql} AS presence
`

function toContactUser(row) {
  const canShowActivity = row.show_activity_status === undefined || Boolean(row.show_activity_status)
  const isFriend = row.friendship_status === 'accepted'
  const showPhone = row.show_phone !== undefined ? Boolean(row.show_phone) : false
  const showAddress = row.show_address !== undefined ? Boolean(row.show_address) : false
  const showGender = row.show_gender === undefined ? true : Boolean(row.show_gender)
  const showBirthDate = row.show_birth_date !== undefined ? Boolean(row.show_birth_date) : false
  const showBio = row.show_bio === undefined ? true : Boolean(row.show_bio)
  const showStatus = row.show_status_message === undefined ? true : Boolean(row.show_status_message)
  const statusExpired =
    row.status_expires_at && new Date(row.status_expires_at).getTime() <= Date.now()

  return {
    id: row.public_id,
    userId: row.id,
    fullName: row.full_name,
    displayName: row.display_name || row.full_name,
    handle: row.handle,
    email: isFriend ? row.email : null,
    phone: isFriend && showPhone ? row.phone : null,
    gender: showGender ? row.gender || null : null,
    address: isFriend && showAddress ? row.address || null : null,
    birthDate: showBirthDate ? row.birth_date || null : null,
    avatarUrl: row.avatar_url,
    coverUrl: row.cover_url || null,
    bio: showBio ? row.bio : null,
    statusMessage: showStatus && !statusExpired ? row.status_message : null,
    statusEmoji: showStatus && !statusExpired ? row.status_emoji || null : null,
    presence: canShowActivity ? row.presence : 'offline',
    friendshipStatus: row.friendship_status || 'none',
    requestDirection: row.request_direction || null,
    nickname: row.nickname || null,
    contactId: row.contact_id ? String(row.contact_id) : null,
    lastSeenAt: canShowActivity ? row.last_seen_at || null : null,
    onlineSince: canShowActivity ? row.online_since || null : null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
    contactCreatedAt: row.contact_created_at || null,
    contactUpdatedAt: row.contact_updated_at || null,
    mutualCount: typeof row.mutualCount === 'number' ? row.mutualCount : (row.mutual_count || 0),
    mutualPreviews: Array.isArray(row.mutualPreviews) ? row.mutualPreviews : [],
  }
}

function toBlockedContactUser(row) {
  return {
    id: row.public_id,
    userId: row.id,
    fullName: row.full_name,
    displayName: row.display_name || row.full_name,
    handle: row.handle,
    email: null,
    phone: null,
    gender: null,
    address: null,
    birthDate: null,
    avatarUrl: row.avatar_url,
    coverUrl: null,
    bio: null,
    statusMessage: null,
    statusEmoji: null,
    presence: 'offline',
    friendshipStatus: 'blocked',
    requestDirection: null,
    nickname: null,
    contactId: row.contact_id ? String(row.contact_id) : null,
    lastSeenAt: null,
    onlineSince: null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
    contactCreatedAt: row.contact_created_at || null,
    contactUpdatedAt: row.contact_updated_at || null,
    mutualCount: 0,
    mutualPreviews: [],
  }
}

function normalizeNickname(value) {
  if (value === null || value === undefined) {
    return null
  }

  const nickname = String(value).trim()

  if (!nickname) {
    return null
  }

  if (nickname.length > 80) {
    return false
  }

  return nickname
}

async function cleanupSocialLinksOnBlock(userId, targetUserId) {
  try {
    await pool.execute(
      'DELETE FROM user_follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)',
      [userId, targetUserId, targetUserId, userId],
    )
  } catch {
    // Table may not exist yet in fresh environments
  }

  try {
    await pool.execute(
      'DELETE FROM story_close_friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)',
      [userId, targetUserId, targetUserId, userId],
    )
  } catch {
    // Table may not exist yet
  }
}

async function findDirectConversation(connectionOrPool, userAId, userBId) {
  const [rows] = await connectionOrPool.execute(
    `SELECT conversations.id
    FROM conversations
    INNER JOIN conversation_participants AS participant_a
      ON participant_a.conversation_id = conversations.id
      AND participant_a.user_id = ?
      AND participant_a.left_at IS NULL
    INNER JOIN conversation_participants AS participant_b
      ON participant_b.conversation_id = conversations.id
      AND participant_b.user_id = ?
      AND participant_b.left_at IS NULL
    WHERE conversations.type = 'direct'
      AND conversations.deleted_at IS NULL
    LIMIT 1`,
    [userAId, userBId],
  )

  return rows[0]?.id || null
}

async function ensureDirectConversation(connection, userAId, userBId) {
  const existingConversationId = await findDirectConversation(connection, userAId, userBId)

  if (existingConversationId) {
    await connection.execute(
      `UPDATE conversation_participants
      SET message_request_status = 'none'
      WHERE conversation_id = ?`,
      [existingConversationId],
    )

    return existingConversationId
  }

  const [conversationResult] = await connection.execute(
    `INSERT INTO conversations (
      public_id,
      type,
      created_by
    ) VALUES (?, 'direct', ?)`,
    [randomUUID(), userAId],
  )
  const conversationId = conversationResult.insertId

  await connection.execute(
    `INSERT INTO conversation_participants (
      conversation_id,
      user_id,
      role,
      last_read_at
    ) VALUES (?, ?, 'owner', CURRENT_TIMESTAMP), (?, ?, 'member', CURRENT_TIMESTAMP)`,
    [conversationId, userAId, conversationId, userBId],
  )

  return conversationId
}

module.exports = {
  USER_CONTACT_COLUMNS,
  cleanupSocialLinksOnBlock,
  effectivePresenceSql,
  ensureDirectConversation,
  ensureMessageRequestStatusColumn,
  escapeLikePattern,
  findDirectConversation,
  normalizeNickname,
  parsePagination,
  parsePositiveId,
  pushWebNotificationToUsers,
  toBlockedContactUser,
  toContactUser,
}
