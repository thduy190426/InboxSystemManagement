const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const {
  emitToUsers,
  evictUsersFromConversation,
  joinUsersToConversation,
} = require('../../realtime/socket')
const { sendWebPushToUsers } = require('../../services/push.service')
const { attachMutualFriendsSummary, getMutualFriendsList } = require('../../utils/mutualFriends.util')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const {
  PRIVILEGED_ACCOUNT_ROLES_SQL,
  assertTargetUserAccess,
  isPrivilegedAccountRole,
} = require('../../utils/adminAccessPolicy')
const logger = require('../../utils/logger')

let messageRequestColReady = null
async function ensureMessageRequestStatusColumn() {
  if (!messageRequestColReady) {
    messageRequestColReady = pool
      .execute(
        `ALTER TABLE conversation_participants
         ADD COLUMN message_request_status ENUM('none', 'pending') NOT NULL DEFAULT 'none'`,
      )
      .catch((error) => {
        if (error && error.code === 'ER_DUP_FIELDNAME') return
        messageRequestColReady = null
        throw error
      })
  }
  await messageRequestColReady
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

async function searchUsers(request, response, next) {
  try {
    const currentUserId = request.user.id
    const keyword =
      typeof request.query.q === 'string' ? request.query.q.trim().slice(0, 100) : ''

    if (keyword.length < 2) {
      return response.json({
        users: [],
      })
    }

    await ensureUserProfileColumns()
    const escaped = escapeLikePattern(keyword)
    const likeKeyword = `%${escaped}%`
    const [rows] = await pool.execute(
      `SELECT
        ${USER_CONTACT_COLUMNS},
        contacts.id AS contact_id,
        contacts.nickname,
        contacts.status AS friendship_status,
        contacts.created_at AS contact_created_at,
        contacts.updated_at AS contact_updated_at,
        CASE
          WHEN contacts.requested_by = ? THEN 'outgoing'
          WHEN contacts.requested_by IS NOT NULL THEN 'incoming'
          ELSE NULL
        END AS request_direction
      FROM users
      LEFT JOIN contacts
        ON contacts.owner_user_id = ?
        AND contacts.contact_user_id = users.id
      WHERE users.id <> ?
        AND users.deleted_at IS NULL
        AND users.deactivated_at IS NULL
        AND users.is_active = 1
        AND (users.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL}) OR contacts.status = 'accepted')
        AND NOT EXISTS (
          SELECT 1 FROM contacts blk
          WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = users.id)
              OR (blk.owner_user_id = users.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )
        AND (
          users.full_name LIKE ? ESCAPE '\\\\'
          OR users.display_name LIKE ? ESCAPE '\\\\'
          OR users.handle LIKE ? ESCAPE '\\\\'
        )
      ORDER BY users.full_name ASC
      LIMIT 20`,
      [currentUserId, currentUserId, currentUserId, currentUserId, currentUserId, likeKeyword, likeKeyword, likeKeyword],
    )

    const enrichedRows = await attachMutualFriendsSummary(currentUserId, rows)

    response.json({
      users: enrichedRows.map(toContactUser),
    })
  } catch (error) {
    next(error)
  }
}

async function listIncomingRequests(request, response, next) {
  try {
    await ensureUserProfileColumns()
    const currentUserId = request.user.id
    const { limit, offset } = parsePagination(request.query, 100, 200)
    const [rows] = await pool.execute(
      `SELECT
        contacts.id AS contact_id,
        ${USER_CONTACT_COLUMNS},
        contacts.status AS friendship_status,
        contacts.nickname,
        contacts.created_at AS contact_created_at,
        contacts.updated_at AS contact_updated_at,
        'incoming' AS request_direction
      FROM contacts
      INNER JOIN users ON users.id = contacts.owner_user_id
      WHERE contacts.contact_user_id = ?
        AND contacts.status = 'pending'
        AND contacts.requested_by <> ?
        AND users.deleted_at IS NULL
        AND users.deactivated_at IS NULL
        AND users.is_active = 1
        AND users.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL})
        AND NOT EXISTS (
          SELECT 1 FROM contacts blk
          WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = users.id)
              OR (blk.owner_user_id = users.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )
      ORDER BY contacts.created_at DESC
      LIMIT ${limit} OFFSET ${offset}`,
      [currentUserId, currentUserId, currentUserId, currentUserId],
    )

    const enrichedRows = await attachMutualFriendsSummary(currentUserId, rows)

    response.json({
      requests: enrichedRows.map(toContactUser),
    })
  } catch (error) {
    next(error)
  }
}

async function listOutgoingRequests(request, response, next) {
  try {
    await ensureUserProfileColumns()
    const currentUserId = request.user.id
    const { limit, offset } = parsePagination(request.query, 100, 200)
    const [rows] = await pool.execute(
      `SELECT
        contacts.id AS contact_id,
        ${USER_CONTACT_COLUMNS},
        contacts.status AS friendship_status,
        contacts.nickname,
        contacts.created_at AS contact_created_at,
        contacts.updated_at AS contact_updated_at,
        'outgoing' AS request_direction
      FROM contacts
      INNER JOIN users ON users.id = contacts.contact_user_id
      WHERE contacts.owner_user_id = ?
        AND contacts.status = 'pending'
        AND contacts.requested_by = ?
        AND users.deleted_at IS NULL
        AND users.deactivated_at IS NULL
        AND users.is_active = 1
        AND users.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL})
        AND NOT EXISTS (
          SELECT 1 FROM contacts blk
          WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = users.id)
              OR (blk.owner_user_id = users.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )
      ORDER BY contacts.created_at DESC
      LIMIT ${limit} OFFSET ${offset}`,
      [currentUserId, currentUserId, currentUserId, currentUserId],
    )

    const enrichedRows = await attachMutualFriendsSummary(currentUserId, rows)

    response.json({
      requests: enrichedRows.map(toContactUser),
    })
  } catch (error) {
    next(error)
  }
}

async function listBlockedUsers(request, response, next) {
  try {
    await ensureUserProfileColumns()
    const currentUserId = request.user.id
    const { limit, offset } = parsePagination(request.query, 100, 200)
    const [rows] = await pool.execute(
      `SELECT
        contacts.id AS contact_id,
        users.id,
        users.public_id,
        users.full_name,
        users.display_name,
        users.handle,
        users.avatar_url,
        users.created_at,
        users.updated_at,
        contacts.created_at AS contact_created_at,
        contacts.updated_at AS contact_updated_at
      FROM contacts
      INNER JOIN users ON users.id = contacts.contact_user_id
      WHERE contacts.owner_user_id = ?
        AND contacts.status = 'blocked'
        AND users.deleted_at IS NULL
        AND users.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL})
      ORDER BY contacts.updated_at DESC
      LIMIT ${limit} OFFSET ${offset}`,
      [currentUserId],
    )

    response.json({
      blocked: rows.map(toBlockedContactUser),
    })
  } catch (error) {
    next(error)
  }
}

async function listFriends(request, response, next) {
  try {
    await ensureUserProfileColumns()
    const currentUserId = request.user.id
    const { limit, offset } = parsePagination(request.query, 200, 500)
    const [rows] = await pool.execute(
      `SELECT
        contacts.id AS contact_id,
        ${USER_CONTACT_COLUMNS},
        contacts.status AS friendship_status,
        contacts.nickname,
        contacts.created_at AS contact_created_at,
        contacts.updated_at AS contact_updated_at,
        NULL AS request_direction
      FROM contacts
      INNER JOIN users ON users.id = contacts.contact_user_id
      WHERE contacts.owner_user_id = ?
        AND contacts.status = 'accepted'
        AND users.deleted_at IS NULL
        AND users.deactivated_at IS NULL
        AND users.is_active = 1
        AND NOT EXISTS (
          SELECT 1 FROM contacts blk
          WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = users.id)
              OR (blk.owner_user_id = users.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )
      ORDER BY users.full_name ASC
      LIMIT ${limit} OFFSET ${offset}`,
      [currentUserId, currentUserId, currentUserId],
    )

    const enrichedRows = await attachMutualFriendsSummary(currentUserId, rows)

    response.json({
      friends: enrichedRows.map(toContactUser),
    })
  } catch (error) {
    next(error)
  }
}

async function listSuggestions(request, response, next) {
  try {
    const currentUserId = request.user.id
    await ensureUserProfileColumns()
    const [rows] = await pool.execute(
      `SELECT
        ${USER_CONTACT_COLUMNS},
        contacts.id AS contact_id,
        contacts.nickname,
        contacts.status AS friendship_status,
        contacts.created_at AS contact_created_at,
        contacts.updated_at AS contact_updated_at,
        CASE
          WHEN contacts.requested_by = ? THEN 'outgoing'
          WHEN contacts.requested_by IS NOT NULL THEN 'incoming'
          ELSE NULL
        END AS request_direction
      FROM users
      LEFT JOIN contacts
        ON contacts.owner_user_id = ?
        AND contacts.contact_user_id = users.id
      WHERE users.id <> ?
        AND users.deleted_at IS NULL
        AND users.deactivated_at IS NULL
        AND users.is_active = 1
        AND users.is_email_verified = 1
        AND users.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL})
        AND NOT EXISTS (
          SELECT 1 FROM contacts blk
          WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = users.id)
              OR (blk.owner_user_id = users.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )
        AND (
          contacts.id IS NULL
          OR (
            contacts.status = 'pending'
            AND contacts.requested_by = ?
          )
        )
      ORDER BY users.created_at DESC
      LIMIT 20`,
      [currentUserId, currentUserId, currentUserId, currentUserId, currentUserId, currentUserId],
    )

    const enrichedRows = await attachMutualFriendsSummary(currentUserId, rows)

    response.json({
      suggestions: enrichedRows.map(toContactUser),
    })
  } catch (error) {
    next(error)
  }
}

async function sendFriendRequest(request, response, next) {
  try {
    const currentUserId = request.user.id
    const targetPublicId = typeof request.body.userId === 'string' ? request.body.userId.trim() : ''

    if (!targetPublicId) {
      return response.status(400).json({ message: 'Thiếu mã người dùng!' })
    }

    const [targetRows] = await pool.execute(
      `SELECT id, public_id, full_name, role FROM users
      WHERE public_id = ? AND deleted_at IS NULL AND deactivated_at IS NULL AND is_active = 1
      LIMIT 1`,
      [targetPublicId],
    )
    const targetUser = targetRows[0]

    if (!targetUser || targetUser.id === currentUserId) {
      return response.status(404).json({
        message: 'Không tìm thấy người dùng phù hợp!',
      })
    }

    if (isPrivilegedAccountRole(targetUser.role) && !isPrivilegedAccountRole(request.user.role)) {
      return response.status(403).json({
        message: 'Bạn không có quyền gửi lời mời kết bạn tới tài khoản quản trị viên!',
      })
    }

    const [blockRows] = await pool.execute(
      `SELECT owner_user_id FROM contacts
       WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
         AND status = 'blocked'
       LIMIT 1`,
      [currentUserId, targetUser.id, targetUser.id, currentUserId],
    )
    if (blockRows[0]) {
      return response.status(403).json({
        message: 'Không thể gửi lời mời kết bạn cho người dùng này!',
      })
    }

    const connection = await pool.getConnection()

    try {
      await connection.beginTransaction()

      const minId = Math.min(currentUserId, targetUser.id)
      const maxId = Math.max(currentUserId, targetUser.id)
      await connection.execute(
        'SELECT id FROM users WHERE id IN (?, ?) ORDER BY id ASC FOR UPDATE',
        [minId, maxId],
      )

      const [existingRows] = await connection.execute(
        `SELECT id, owner_user_id, status, requested_by
         FROM contacts
         WHERE (owner_user_id = ? AND contact_user_id = ?)
            OR (owner_user_id = ? AND contact_user_id = ?)
         FOR UPDATE`,
        [currentUserId, targetUser.id, targetUser.id, currentUserId],
      )

      if (existingRows.length > 0) {
        await connection.rollback()
        if (existingRows.some((r) => r.status === 'blocked')) {
          return response.status(403).json({
            message: 'Không thể gửi lời mời kết bạn cho người dùng này!',
          })
        }
        if (existingRows.some((r) => r.status === 'accepted')) {
          return response.status(409).json({ message: 'Hai người đã là bạn bè!' })
        }
        const incoming = existingRows.find((r) => Number(r.requested_by) === Number(targetUser.id))
        if (incoming) {
          return response.status(409).json({
            message: 'Người này đã gửi lời mời kết bạn cho bạn. Hãy kiểm tra mục Lời mời kết bạn!',
          })
        }
        return response.status(409).json({ message: 'Lời mời kết bạn đã tồn tại!' })
      }

      const pairRows =
        minId === currentUserId
          ? [
              [currentUserId, targetUser.id, currentUserId],
              [targetUser.id, currentUserId, currentUserId],
            ]
          : [
              [targetUser.id, currentUserId, currentUserId],
              [currentUserId, targetUser.id, currentUserId],
            ]

      for (const params of pairRows) {
        await connection.execute(
          `INSERT INTO contacts (
            owner_user_id,
            contact_user_id,
            status,
            requested_by
          ) VALUES (?, ?, 'pending', ?)`,
          params,
        )
      }

      const senderName = request.user.display_name || request.user.full_name
      await connection.execute(
        `INSERT INTO notifications (
          user_id,
          actor_id,
          type,
          title,
          body
        ) VALUES (?, ?, 'contact_request', ?, ?)`,
        [
          targetUser.id,
          currentUserId,
          `${senderName} đã gửi lời mời kết bạn!`,
          'Muốn kết bạn với bạn!',
        ],
      )

      await connection.commit()
      emitToUsers([currentUserId, targetUser.id], 'contacts:changed', {
        eventType: 'contact:request',
        actorUserId: String(currentUserId),
      })
      emitToUsers([targetUser.id], 'notifications:changed', {
        eventType: 'contact_request',
        actorUserId: String(currentUserId),
      })
      pushWebNotificationToUsers([targetUser.id], {
        title: `${senderName} đã gửi lời mời kết bạn!`,
        body: 'Muốn kết bạn với bạn!',
        tag: `contact-request:${currentUserId}`,
        url: '/notifications',
      })

      response.status(201).json({
        message: 'Đã gửi lời mời kết bạn!',
      })
    } catch (error) {
      await connection.rollback()

      if (error.code === 'ER_DUP_ENTRY') {
        return response.status(409).json({
          message: 'Lời mời kết bạn đã tồn tại!',
        })
      }

      throw error
    } finally {
      connection.release()
    }
  } catch (error) {
    next(error)
  }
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

async function acceptFriendRequest(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    if (!contactId) {
      return response.status(400).json({ message: 'Liên hệ không hợp lệ!' })
    }

    await ensureMessageRequestStatusColumn()
    const connection = await pool.getConnection()

    try {
      await connection.beginTransaction()

      const [requestRows] = await connection.execute(
        `SELECT contacts.id, contacts.owner_user_id, contacts.contact_user_id, contacts.requested_by, contacts.status,
                requester.role AS requester_role
        FROM contacts
        INNER JOIN users AS requester ON requester.id = contacts.owner_user_id
        WHERE contacts.id = ?
          AND contacts.contact_user_id = ?
          AND contacts.requested_by <> ?
          AND contacts.status = 'pending'
        LIMIT 1
        FOR UPDATE`,
        [contactId, currentUserId, currentUserId],
      )
      const friendRequest = requestRows[0]

      if (!friendRequest) {
        await connection.rollback()
        return response.status(404).json({
          message: 'Không tìm thấy lời mời kết bạn!',
        })
      }

      if (isPrivilegedAccountRole(friendRequest.requester_role) && !isPrivilegedAccountRole(request.user.role)) {
        await connection.rollback()
        return response.status(403).json({
          message: 'Bạn không có quyền kết bạn với tài khoản quản trị viên này!',
        })
      }

      const requesterId = friendRequest.owner_user_id
      const [blockRows] = await connection.execute(
        `SELECT 1 FROM contacts
         WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
           AND status = 'blocked'
         LIMIT 1
         FOR UPDATE`,
        [currentUserId, requesterId, requesterId, currentUserId],
      )
      if (blockRows[0]) {
        await connection.rollback()
        return response.status(403).json({
          message: 'Không thể chấp nhận lời mời kết bạn khi đang có trạng thái chặn!',
        })
      }

      const [updateResult] = await connection.execute(
        `UPDATE contacts
        SET status = 'accepted', accepted_at = CURRENT_TIMESTAMP
        WHERE ((owner_user_id = ? AND contact_user_id = ?)
            OR (owner_user_id = ? AND contact_user_id = ?))
          AND status = 'pending'
          AND requested_by = ?`,
        [currentUserId, requesterId, requesterId, currentUserId, friendRequest.requested_by],
      )
      if (!updateResult.affectedRows) {
        await connection.rollback()
        return response.status(409).json({
          message: 'Lời mời kết bạn không còn hiệu lực!',
        })
      }

      const conversationId = await ensureDirectConversation(
        connection,
        currentUserId,
        requesterId,
      )

      await connection.execute(
        `DELETE FROM notifications
         WHERE user_id = ? AND actor_id = ? AND type = 'contact_request'`,
        [currentUserId, requesterId],
      )

      const accepterName = request.user.display_name || request.user.full_name
      await connection.execute(
        `INSERT INTO notifications (
          user_id,
          actor_id,
          conversation_id,
          type,
          title,
          body
        ) VALUES (?, ?, ?, 'contact_accepted', ?, ?)`,
        [
          requesterId,
          currentUserId,
          conversationId,
          `${accepterName} đã chấp nhận lời mời kết bạn!`,
          'Hai bạn đã trở thành bạn bè.',
        ],
      )

      await connection.commit()

      joinUsersToConversation(conversationId, [currentUserId, requesterId])
      emitToUsers([currentUserId, requesterId], 'contacts:changed', {
        conversationId: String(conversationId),
        eventType: 'contact:accepted',
        actorUserId: String(currentUserId),
      })
      emitToUsers([currentUserId, requesterId], 'conversation:changed', {
        conversationId: String(conversationId),
        eventType: 'contact:accepted',
        actorUserId: String(currentUserId),
      })
      emitToUsers([currentUserId, requesterId], 'notifications:changed', {
        eventType: 'contact_accepted',
        actorUserId: String(currentUserId),
      })
      pushWebNotificationToUsers([requesterId], {
        title: `${accepterName} đã chấp nhận lời mời kết bạn!`,
        body: 'Hai bạn đã trở thành bạn bè.',
        tag: `contact-accepted:${currentUserId}`,
        url: '/contacts',
      })

      response.json({
        message: 'Đã chấp nhận lời mời kết bạn!',
        conversationId: String(conversationId),
      })
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
  } catch (error) {
    next(error)
  }
}

async function cancelFriendRequest(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    if (!contactId) {
      return response.status(400).json({ message: 'Liên hệ không hợp lệ!' })
    }

    const [requestRows] = await pool.execute(
      `SELECT owner_user_id, contact_user_id, requested_by, status
      FROM contacts
      WHERE id = ?
        AND owner_user_id = ?
        AND requested_by = ?
        AND status = 'pending'
      LIMIT 1`,
      [contactId, currentUserId, currentUserId],
    )
    const friendRequest = requestRows[0]

    if (!friendRequest) {
      return response.status(404).json({
        message: 'Không tìm thấy lời mời kết bạn phù hợp để hủy!',
      })
    }

    await pool.execute(
      `DELETE FROM contacts
      WHERE ((owner_user_id = ? AND contact_user_id = ?)
         OR (owner_user_id = ? AND contact_user_id = ?))
        AND status = 'pending'`,
      [
        currentUserId,
        friendRequest.contact_user_id,
        friendRequest.contact_user_id,
        currentUserId,
      ],
    )
    await pool.execute(
      `DELETE FROM notifications
       WHERE user_id = ? AND actor_id = ? AND type = 'contact_request'`,
      [friendRequest.contact_user_id, currentUserId],
    )

    emitToUsers([currentUserId, friendRequest.contact_user_id], 'contacts:changed', {
      eventType: 'contact:cancelled',
      actorUserId: String(currentUserId),
    })
    emitToUsers([friendRequest.contact_user_id], 'notifications:changed', {
      eventType: 'contact:cancelled',
      actorUserId: String(currentUserId),
    })

    response.json({
      message: 'Đã hủy lời mời kết bạn!',
    })
  } catch (error) {
    next(error)
  }
}

async function declineFriendRequest(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    if (!contactId) {
      return response.status(400).json({ message: 'Liên hệ không hợp lệ!' })
    }

    const [requestRows] = await pool.execute(
      `SELECT owner_user_id, contact_user_id, requested_by, status
      FROM contacts
      WHERE id = ?
        AND contact_user_id = ?
        AND requested_by <> ?
        AND status = 'pending'
      LIMIT 1`,
      [contactId, currentUserId, currentUserId],
    )
    const friendRequest = requestRows[0]

    if (!friendRequest) {
      return response.status(404).json({
        message: 'Không tìm thấy lời mời kết bạn phù hợp để từ chối!',
      })
    }

    await pool.execute(
      `DELETE FROM contacts
      WHERE ((owner_user_id = ? AND contact_user_id = ?)
         OR (owner_user_id = ? AND contact_user_id = ?))
        AND status = 'pending'`,
      [
        currentUserId,
        friendRequest.owner_user_id,
        friendRequest.owner_user_id,
        currentUserId,
      ],
    )
    await pool.execute(
      `DELETE FROM notifications
       WHERE user_id = ? AND actor_id = ? AND type = 'contact_request'`,
      [currentUserId, friendRequest.owner_user_id],
    )

    emitToUsers([currentUserId, friendRequest.owner_user_id], 'contacts:changed', {
      eventType: 'contact:declined',
      actorUserId: String(currentUserId),
    })
    emitToUsers([currentUserId], 'notifications:changed', {
      eventType: 'contact:declined',
      actorUserId: String(currentUserId),
    })

    response.json({
      message: 'Đã từ chối lời mời kết bạn!',
    })
  } catch (error) {
    next(error)
  }
}

async function blockContact(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    if (!contactId) {
      return response.status(400).json({ message: 'Liên hệ không hợp lệ!' })
    }

    const [contactRows] = await pool.execute(
      `SELECT owner_user_id, contact_user_id, status
      FROM contacts
      WHERE id = ?
        AND owner_user_id = ?
        AND status IN ('accepted', 'blocked')
      LIMIT 1`,
      [contactId, currentUserId],
    )
    const contact = contactRows[0]

    if (!contact) {
      return response.status(404).json({
        message: 'Không tìm thấy liên hệ phù hợp để chặn!',
      })
    }

    await pool.execute(
      `UPDATE contacts
      SET status = 'blocked', updated_at = CURRENT_TIMESTAMP
      WHERE owner_user_id = ? AND contact_user_id = ?`,
      [currentUserId, contact.contact_user_id],
    )
    await cleanupSocialLinksOnBlock(currentUserId, contact.contact_user_id)
    await pool.execute(
      `DELETE FROM notifications
       WHERE (user_id = ? AND actor_id = ?)
          OR (user_id = ? AND actor_id = ?)`,
      [currentUserId, contact.contact_user_id, contact.contact_user_id, currentUserId],
    )
    emitToUsers([currentUserId, contact.contact_user_id], 'notifications:changed', {
      eventType: 'contact:blocked',
      actorUserId: String(currentUserId),
    })

    const directId = await findDirectConversation(pool, currentUserId, contact.contact_user_id)
    if (directId) {
      evictUsersFromConversation(directId, [contact.contact_user_id])
      emitToUsers([currentUserId, contact.contact_user_id], 'conversation:changed', {
        conversationId: String(directId),
        actorUserId: String(currentUserId),
        eventType: 'contact:blocked',
      })
    }
    emitToUsers([currentUserId, contact.contact_user_id], 'contacts:changed', {
      eventType: 'contact:blocked',
      actorUserId: String(currentUserId),
    })

    response.json({
      message: 'Đã chặn người dùng!',
      contactId: String(contactId),
      friendshipStatus: 'blocked',
    })
  } catch (error) {
    next(error)
  }
}

async function unblockContact(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    if (!contactId) {
      return response.status(400).json({ message: 'Liên hệ không hợp lệ!' })
    }

    const connection = await pool.getConnection()
    let targetUserId = null
    let nextStatus = 'none'
    let hasReverseBlock = false

    try {
      await connection.beginTransaction()

      const [contactRows] = await connection.execute(
        `SELECT owner_user_id, contact_user_id, status
        FROM contacts
        WHERE id = ?
          AND owner_user_id = ?
          AND status = 'blocked'
        LIMIT 1
        FOR UPDATE`,
        [contactId, currentUserId],
      )
      const contact = contactRows[0]

      if (!contact) {
        await connection.rollback()
        return response.status(404).json({
          message: 'Không tìm thấy liên hệ phù hợp để bỏ chặn!',
        })
      }

      targetUserId = contact.contact_user_id
      const [reciprocalRows] = await connection.execute(
        `SELECT status FROM contacts
         WHERE owner_user_id = ? AND contact_user_id = ?
         LIMIT 1
         FOR UPDATE`,
        [targetUserId, currentUserId],
      )

      const reciprocalStatus = reciprocalRows[0]?.status || null
      hasReverseBlock = reciprocalStatus === 'blocked'

      if (reciprocalStatus === 'accepted') {
        await connection.execute(
          `UPDATE contacts
          SET status = 'accepted',
            accepted_at = COALESCE(accepted_at, CURRENT_TIMESTAMP),
            updated_at = CURRENT_TIMESTAMP
          WHERE owner_user_id = ? AND contact_user_id = ?`,
          [currentUserId, targetUserId],
        )
        nextStatus = 'accepted'
      } else {
        await connection.execute(
          `DELETE FROM contacts WHERE owner_user_id = ? AND contact_user_id = ?`,
          [currentUserId, targetUserId],
        )
      }

      await connection.commit()
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }

    if (!hasReverseBlock && targetUserId) {
      const directId = await findDirectConversation(pool, currentUserId, targetUserId)
      if (directId) {
        joinUsersToConversation(directId, [currentUserId, targetUserId])
        emitToUsers([currentUserId, targetUserId], 'conversation:changed', {
          conversationId: String(directId),
          actorUserId: String(currentUserId),
          eventType: 'contact:unblocked',
        })
      }
    }

    emitToUsers([currentUserId, targetUserId], 'contacts:changed', {
      eventType: 'contact:unblocked',
      actorUserId: String(currentUserId),
    })

    response.json({
      message: 'Đã bỏ chặn người dùng!',
      contactId: String(contactId),
      friendshipStatus: nextStatus,
    })
  } catch (error) {
    next(error)
  }
}

async function updateContactNickname(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    const nickname = normalizeNickname(request.body.nickname)

    if (!contactId) {
      return response.status(400).json({
        message: 'Liên hệ không hợp lệ!',
      })
    }

    if (nickname === false) {
      return response.status(400).json({
        message: 'Biệt danh không được vượt quá 80 ký tự!',
      })
    }

    const [contactRows] = await pool.execute(
      `SELECT id, contact_user_id, status
      FROM contacts
      WHERE id = ?
        AND owner_user_id = ?
        AND status = 'accepted'
      LIMIT 1`,
      [contactId, currentUserId],
    )
    const contact = contactRows[0]

    if (!contact) {
      return response.status(404).json({
        message: 'Không tìm thấy liên hệ phù hợp!',
      })
    }

    await pool.execute(
      `UPDATE contacts
      SET nickname = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND owner_user_id = ?`,
      [nickname, contactId, currentUserId],
    )

    emitToUsers([currentUserId], 'contacts:changed', {
      eventType: nickname ? 'contact:nickname' : 'contact:nickname:removed',
      actorUserId: String(currentUserId),
      contactId: String(contactId),
      nickname,
    })

    response.json({
      message: nickname ? 'Đã cập nhật biệt danh!' : 'Đã xóa biệt danh!',
      contactId: String(contactId),
      nickname,
    })
  } catch (error) {
    next(error)
  }
}

async function unfriend(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    if (!contactId) {
      return response.status(400).json({ message: 'Liên hệ không hợp lệ!' })
    }

    const [contactRows] = await pool.execute(
      `SELECT owner_user_id, contact_user_id, status
      FROM contacts
      WHERE id = ?
        AND owner_user_id = ?
        AND status = 'accepted'
      LIMIT 1`,
      [contactId, currentUserId],
    )
    const contact = contactRows[0]

    if (!contact) {
      return response.status(404).json({
        message: 'Không tìm thấy bạn bè phù hợp để hủy kết bạn!',
      })
    }

    await pool.execute(
      `DELETE FROM contacts
      WHERE ((owner_user_id = ? AND contact_user_id = ?)
         OR (owner_user_id = ? AND contact_user_id = ?))
        AND status <> 'blocked'`,
      [currentUserId, contact.contact_user_id, contact.contact_user_id, currentUserId],
    )
    emitToUsers([currentUserId, contact.contact_user_id], 'contacts:changed', {
      eventType: 'contact:unfriend',
      actorUserId: String(currentUserId),
    })

    response.json({
      message: 'Đã hủy kết bạn!',
    })
  } catch (error) {
    next(error)
  }
}

async function listMutualFriends(request, response, next) {
  try {
    const currentUserId = request.user.id
    const targetIdParam = String(request.params.userId || '').trim()
    const isNumeric = /^\d+$/.test(targetIdParam)

    const [uRows] = await pool.execute(
      `SELECT id, role FROM users
       WHERE ${isNumeric ? 'id = ?' : 'public_id = ?'}
         AND is_active = 1
         AND deleted_at IS NULL
         AND deactivated_at IS NULL
       LIMIT 1`,
      [isNumeric ? Number(targetIdParam) : targetIdParam],
    )
    if (!uRows[0]) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }
    const targetUserId = uRows[0].id
    const access = await assertTargetUserAccess(pool, request.user, uRows[0])
    if (!access.allowed) {
      return response.status(access.statusCode).json({ message: access.message })
    }

    const [blockRows] = await pool.execute(
      `SELECT 1 FROM contacts
       WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
         AND status = 'blocked'
       LIMIT 1`,
      [currentUserId, targetUserId, targetUserId, currentUserId],
    )
    if (blockRows[0]) {
      return response.json({ totalCount: 0, mutualFriends: [] })
    }

    const pagination = parsePagination(request.query, 100, 200)
    const { totalCount, mutualFriends } = await getMutualFriendsList(
      currentUserId,
      targetUserId,
      pagination,
    )
    response.json({
      totalCount,
      mutualFriends,
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  acceptFriendRequest,
  blockContact,
  cancelFriendRequest,
  declineFriendRequest,
  listBlockedUsers,
  listFriends,
  listIncomingRequests,
  listMutualFriends,
  listOutgoingRequests,
  listSuggestions,
  searchUsers,
  sendFriendRequest,
  unblockContact,
  updateContactNickname,
  unfriend,
}
