const { randomUUID } = require('crypto')
const { emitToUsers } = require('../../realtime/socketEmitters')
const { sendWebPushToUsers } = require('../push.service')
const { canManageGroup } = require('../../utils/groupRoles')
const logger = require('../../utils/logger')
const { assertSchemaReady } = require('../schemaReadiness.service')
const { formatRelativeTime } = require('./conversationFormatters.service')
const { resolveVerifiedBadge } = require('../../utils/userDto')

async function findActiveParticipant(connection, conversationId, userId) {
  const [participantRows] = await connection.execute(
    `SELECT id, role FROM conversation_participants
    WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL
    LIMIT 1`,
    [conversationId, userId],
  )

  return participantRows[0]
}

async function findActiveGroupParticipant(connection, conversationId, userId) {
  const [participantRows] = await connection.execute(
    `SELECT conversation_participants.id, conversation_participants.role, conversations.title
    FROM conversations
    INNER JOIN conversation_participants
      ON conversation_participants.conversation_id = conversations.id
      AND conversation_participants.user_id = ?
      AND conversation_participants.left_at IS NULL
    WHERE conversations.id = ?
      AND conversations.type = 'group'
      AND conversations.deleted_at IS NULL
    LIMIT 1`,
    [userId, conversationId],
  )

  return participantRows[0]
}

function isCurrentlyMuted(isMuted, mutedUntil) {
  if (!isMuted) {
    return false
  }
  if (mutedUntil) {
    const untilTs = new Date(mutedUntil).getTime()
    if (Number.isFinite(untilTs) && untilTs <= Date.now()) {
      return false
    }
  }
  return true
}

function isAllowedGifOrStickerUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return false
  }
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return false
  }
  if (trimmed.startsWith('/uploads/') && !trimmed.includes('..')) {
    return true
  }
  try {
    const parsedUrl = new URL(trimmed)
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      return false
    }
    const hostname = parsedUrl.hostname.toLowerCase()
    const allowedDomains = [
      'giphy.com',
      'tenor.com',
      'i.pinimg.com',
      'upload.wikimedia.org',
      'e7.pngegg.com',
      'res.cloudinary.com',
    ]
    return allowedDomains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))
  } catch {
    return false
  }
}

async function isGroupSendRestricted(connection, conversationId, participantRole) {
  const [rows] = await connection.execute(
    `SELECT type, only_admins_can_send
    FROM conversations
    WHERE id = ?
    LIMIT 1`,
    [conversationId],
  )
  const conv = rows[0]
  if (!conv) {
    return false
  }
  return conv.type === 'group' && Boolean(conv.only_admins_can_send) && !canManageGroup(participantRole)
}

async function unhideAndUnarchiveParticipantsOnNewMessage(connection, conversationId) {
  await connection.execute(
    `UPDATE conversation_participants
    SET archived_at = NULL,
      hidden_at = IF(COALESCE(message_request_status, 'none') = 'pending', hidden_at, NULL)
    WHERE conversation_id = ?
      AND left_at IS NULL
      AND (hidden_at IS NOT NULL OR archived_at IS NOT NULL)`,
    [conversationId],
  )
}

async function emitConversationChanged(connection, conversationId, actorUserId, eventType, extraUserIds = []) {
  try {
    await assertSchemaReady()
    const [rows] = await connection.execute(
      `SELECT cp.user_id, users.public_id
      FROM conversation_participants AS cp
      INNER JOIN users ON users.id = cp.user_id
      WHERE cp.conversation_id = ?
        AND cp.left_at IS NULL
        AND users.deleted_at IS NULL`,
      [conversationId],
    )

    let actorPublicId = rows.find((row) => Number(row.user_id) === Number(actorUserId))?.public_id || null
    if (!actorPublicId && actorUserId) {
      const [actorRows] = await connection.execute(
        `SELECT public_id FROM users WHERE id = ? LIMIT 1`,
        [actorUserId],
      )
      actorPublicId = actorRows[0]?.public_id || null
    }

    const userIds = [...new Set([...rows.map((row) => Number(row.user_id)), ...extraUserIds.map(Number).filter(Boolean)])]
    const payload = {
      conversationId: String(conversationId),
      actorUserId: String(actorUserId),
      ...(actorPublicId ? { actorPublicId: String(actorPublicId) } : {}),
      eventType,
      userIds,
      ...(eventType === 'group:members' || eventType === 'group:join:reviewed' || eventType === 'group:created'
        ? { memberCount: rows.length }
        : {}),
    }

    emitToUsers(userIds, 'conversation:changed', payload)
  } catch (error) {
    logger.error('Không thể phát ra sự kiện thời gian thực của cuộc trò chuyện:', error)
  }
}

async function loadConversationPushRecipientIds(connection, conversationId, actorUserId) {
  const [rows] = await connection.execute(
    `SELECT cp.user_id
    FROM conversation_participants AS cp
    WHERE cp.conversation_id = ?
      AND cp.user_id <> ?
      AND cp.left_at IS NULL
      AND COALESCE(cp.is_restricted, 0) = 0
      AND COALESCE(cp.message_request_status, 'none') <> 'pending'
      AND (
        cp.is_muted = 0
        OR (cp.muted_until IS NOT NULL AND cp.muted_until <= CURRENT_TIMESTAMP)
      )
      AND NOT EXISTS (
        SELECT 1 FROM contacts blk
        WHERE ((blk.owner_user_id = cp.user_id AND blk.contact_user_id = ?)
            OR (blk.owner_user_id = ? AND blk.contact_user_id = cp.user_id))
          AND blk.status = 'blocked'
      )`,
    [conversationId, actorUserId, actorUserId, actorUserId],
  )

  return rows.map((row) => row.user_id)
}

function pushWebNotificationToUsers(userIds, payload, options = {}) {
  sendWebPushToUsers(userIds, payload, options).catch((error) => {
    logger.error('Không thể gửi thông báo đẩy trên Web:', error)
  })
}

async function hasBlockedDirectContact(connection, conversationId, currentUserId) {
  const [rows] = await connection.execute(
    `SELECT contacts.id
    FROM conversations
    INNER JOIN conversation_participants AS other_participants
      ON other_participants.conversation_id = conversations.id
      AND other_participants.user_id <> ?
      AND other_participants.left_at IS NULL
    INNER JOIN contacts
      ON (
        contacts.owner_user_id = ?
        AND contacts.contact_user_id = other_participants.user_id
      )
      OR (
        contacts.owner_user_id = other_participants.user_id
        AND contacts.contact_user_id = ?
      )
    WHERE conversations.id = ?
      AND conversations.type IN ('direct', 'secret')
      AND conversations.deleted_at IS NULL
      AND contacts.status = 'blocked'
    LIMIT 1`,
    [currentUserId, currentUserId, currentUserId, conversationId],
  )

  return Boolean(rows[0])
}

async function hasUnavailableDirectPeer(connection, conversationId, currentUserId) {
  const [rows] = await connection.execute(
    `SELECT users.id
    FROM conversations
    INNER JOIN conversation_participants AS other_participants
      ON other_participants.conversation_id = conversations.id
      AND other_participants.user_id <> ?
      AND other_participants.left_at IS NULL
    INNER JOIN users
      ON users.id = other_participants.user_id
    WHERE conversations.id = ?
      AND conversations.type IN ('direct', 'secret')
      AND conversations.deleted_at IS NULL
      AND (
        users.is_active = 0
        OR users.deleted_at IS NOT NULL
        OR users.deactivated_at IS NOT NULL
        OR users.deletion_scheduled_at IS NOT NULL
      )
    LIMIT 1`,
    [currentUserId, conversationId],
  )

  return Boolean(rows[0])
}

async function findDirectConversation(connection, userAId, userBId, conversationType = 'direct') {
  const safeType = conversationType === 'secret' ? 'secret' : 'direct'
  const [rows] = await connection.execute(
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
    WHERE conversations.type = ?
      AND conversations.deleted_at IS NULL
    LIMIT 1`,
    [userAId, userBId, safeType],
  )

  return rows[0]?.id || null
}

async function getDirectContactStatus(connection, userAId, userBId) {
  const [rows] = await connection.execute(
    `SELECT status
    FROM contacts
    WHERE (
        owner_user_id = ?
        AND contact_user_id = ?
      )
      OR (
        owner_user_id = ?
        AND contact_user_id = ?
      )
    ORDER BY FIELD(status, 'blocked', 'accepted', 'pending') ASC
    LIMIT 1`,
    [userAId, userBId, userBId, userAId],
  )

  return rows[0]?.status || 'none'
}

async function ensureDirectConversationForMessageRequest(
  connection,
  senderId,
  recipientId,
  conversationType = 'direct',
) {
  await assertSchemaReady()

  const safeType = conversationType === 'secret' ? 'secret' : 'direct'
  const contactStatus = await getDirectContactStatus(connection, senderId, recipientId)

  if (contactStatus === 'blocked') {
    const error = new Error('Không thể nhắn tin vì một trong hai bên đã chặn liên hệ này')
    error.statusCode = 403
    throw error
  }

  const existingConversationId = await findDirectConversation(
    connection,
    senderId,
    recipientId,
    safeType,
  )

  if (existingConversationId) {
    await connection.execute(
      `UPDATE conversation_participants
      SET hidden_at = NULL,
        message_request_status = CASE
          WHEN user_id = ? OR ? = 'accepted' THEN 'none'
          ELSE message_request_status
        END
      WHERE conversation_id = ?
        AND user_id IN (?, ?)`,
      [senderId, contactStatus, existingConversationId, senderId, recipientId],
    )

    return existingConversationId
  }

  const recipientRequestStatus = contactStatus === 'accepted' ? 'none' : 'pending'
  const [conversationResult] = await connection.execute(
    `INSERT INTO conversations (
      public_id,
      type,
      created_by
    ) VALUES (?, ?, ?)`,
    [randomUUID(), safeType, senderId],
  )
  const conversationId = conversationResult.insertId

  await connection.execute(
    `INSERT INTO conversation_participants (
      conversation_id,
      user_id,
      role,
      last_read_at,
      message_request_status
    ) VALUES (?, ?, 'owner', CURRENT_TIMESTAMP, 'none'), (?, ?, 'member', CURRENT_TIMESTAMP, ?)`,
    [conversationId, senderId, conversationId, recipientId, recipientRequestStatus],
  )

  return conversationId
}

async function createSystemMessage(connection, conversationId, actorUserId, text) {
  const [result] = await connection.execute(
    `INSERT INTO messages (
      public_id,
      conversation_id,
      sender_id,
      type,
      body,
      status
    ) VALUES (?, ?, ?, 'system', ?, 'sent')`,
    [randomUUID(), conversationId, actorUserId, text],
  )

  await connection.execute(
    `UPDATE conversations
    SET last_message_id = ?, last_message_at = CURRENT_TIMESTAMP
    WHERE id = ?`,
    [result.insertId, conversationId],
  )

  return result.insertId
}

async function loadConversationMembers(connection, conversationId, currentUserId) {
  const participant = await findActiveParticipant(connection, conversationId, currentUserId)

  if (!participant) {
    return null
  }

  const [rows] = await connection.execute(
    `SELECT
      users.id,
      users.public_id,
      users.full_name,
      users.handle,
      users.email,
      users.avatar_url,
      users.role AS user_role,
      users.is_verified_badge,
      users.show_activity_status,
      users.show_read_receipts,
      users.online_since,
      conversation_participants.role,
      conversation_participants.custom_title,
      conversation_participants.is_muted,
      conversation_participants.muted_until,
      conversation_participants.is_restricted,
      conversation_participants.message_request_status,
      conversation_participants.joined_at,
      conversation_participants.created_at,
      conversation_participants.updated_at,
      conversation_participants.last_read_message_id,
      conversation_participants.last_read_at,
      EXISTS (
        SELECT 1 FROM contacts blk
        WHERE ((blk.owner_user_id = users.id AND blk.contact_user_id = ?)
            OR (blk.owner_user_id = ? AND blk.contact_user_id = users.id))
          AND blk.status = 'blocked'
      ) AS is_blocked_with_actor,
      CASE
        WHEN users.show_activity_status = 1
          AND users.presence = 'online'
          AND users.last_seen_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 MINUTE)
          THEN 'online'
        WHEN users.show_activity_status = 1
          AND users.presence IN ('away', 'busy') THEN users.presence
        ELSE 'offline'
      END AS presence
    FROM conversation_participants
    INNER JOIN users ON users.id = conversation_participants.user_id
    WHERE conversation_participants.conversation_id = ?
      AND conversation_participants.left_at IS NULL
      AND users.deleted_at IS NULL
    ORDER BY
      FIELD(conversation_participants.role, 'owner', 'admin', 'moderator', 'member'),
      users.full_name ASC`,
    [currentUserId, currentUserId, conversationId],
  )

  const nowMs = Date.now()
  return rows.map((row) => {
    const muteActive =
      Boolean(row.is_muted) &&
      (!row.muted_until || new Date(row.muted_until).getTime() > nowMs)
    const canNotifyMention =
      !muteActive &&
      !row.is_restricted &&
      row.message_request_status !== 'pending' &&
      !row.is_blocked_with_actor

    const memberCanShowRead = row.id === currentUserId || Boolean(row.show_read_receipts)
    return {
      id: row.public_id,
      userId: Number(row.id),
      fullName: row.full_name,
      handle: row.handle,
      nickname: row.custom_title || null,
      email: row.email,
      avatarUrl: row.avatar_url,
      isVerifiedBadge: resolveVerifiedBadge(row.is_verified_badge, row.user_role),
      role: row.role,
      canNotifyMention,
      presence: row.presence,
      onlineSince: row.show_activity_status ? row.online_since || null : null,
      joinedAt: formatRelativeTime(row.joined_at),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastReadMessageId: memberCanShowRead && row.last_read_message_id ? String(row.last_read_message_id) : null,
      lastReadAt: memberCanShowRead ? row.last_read_at || null : null,
    }
  })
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

async function updateConversationLastMessage(connection, conversationId) {
  const [lastMessageRows] = await connection.execute(
    `SELECT id, created_at FROM messages
    WHERE conversation_id = ?
      AND deleted_at IS NULL
    ORDER BY created_at DESC, id DESC
    LIMIT 1`,
    [conversationId],
  )

  const lastMessage = lastMessageRows[0]

  await connection.execute(
    `UPDATE conversations
    SET last_message_id = ?, last_message_at = ?
    WHERE id = ?`,
    [lastMessage?.id ?? null, lastMessage?.created_at ?? null, conversationId],
  )
}

module.exports = {
  createSystemMessage,
  emitConversationChanged,
  ensureDirectConversationForMessageRequest,
  findActiveGroupParticipant,
  findActiveParticipant,
  findDirectConversation,
  getDirectContactStatus,
  hasBlockedDirectContact,
  hasUnavailableDirectPeer,
  isAllowedGifOrStickerUrl,
  isCurrentlyMuted,
  isGroupSendRestricted,
  loadConversationMembers,
  loadConversationPushRecipientIds,
  normalizeNickname,
  pushWebNotificationToUsers,
  unhideAndUnarchiveParticipantsOnNewMessage,
  updateConversationLastMessage,
}
