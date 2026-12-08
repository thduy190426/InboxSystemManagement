const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const { emitToUsers } = require('../../realtime/socket')
const { sendWebPushToUsers } = require('../../services/push.service')
const { attachMutualFriendsSummary, getMutualFriendsList } = require('../../utils/mutualFriends.util')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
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

function pushWebNotificationToUsers(userIds, payload) {
  sendWebPushToUsers(userIds, payload).catch((error) => {
    logger.error('Không thể gửi thông báo đẩy trên Web:', error)
  })
}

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

const effectivePresenceSql = `CASE
  WHEN users.presence = 'online'
    AND users.last_seen_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 MINUTE)
    THEN 'online'
  WHEN users.presence IN ('away', 'busy') THEN users.presence
  ELSE 'offline'
END`

async function searchUsers(request, response, next) {
  try {
    const currentUserId = request.user.id
    const keyword = typeof request.query.q === 'string' ? request.query.q.trim() : ''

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
        ${effectivePresenceSql} AS presence,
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
        AND users.is_active = 1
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
    const currentUserId = request.user.id
    const [rows] = await pool.execute(
      `SELECT
        contacts.id AS contact_id,
        users.id,
        users.public_id,
        users.full_name,
        users.handle,
        users.email,
        users.phone,
        users.gender,
        users.address,
        users.birth_date,
        users.avatar_url,
        users.bio,
        users.status_message,
        users.show_activity_status,
        users.last_seen_at,
        users.online_since,
        users.created_at,
        users.updated_at,
        ${effectivePresenceSql} AS presence,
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
      ORDER BY contacts.created_at DESC`,
      [currentUserId, currentUserId],
    )

    const enrichedRows = await attachMutualFriendsSummary(currentUserId, rows)

    response.json({
      requests: enrichedRows.map(toContactUser),
    })
  } catch (error) {
    next(error)
  }
}

async function listFriends(request, response, next) {
  try {
    const currentUserId = request.user.id
    const [rows] = await pool.execute(
      `SELECT
        contacts.id AS contact_id,
        users.id,
        users.public_id,
        users.full_name,
        users.handle,
        users.email,
        users.phone,
        users.gender,
        users.address,
        users.birth_date,
        users.avatar_url,
        users.bio,
        users.status_message,
        users.show_activity_status,
        users.last_seen_at,
        users.online_since,
        users.created_at,
        users.updated_at,
        ${effectivePresenceSql} AS presence,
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
        AND users.is_active = 1
      ORDER BY users.full_name ASC`,
      [currentUserId],
    )

    response.json({
      friends: rows.map(toContactUser),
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
        ${effectivePresenceSql} AS presence,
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
        AND users.is_active = 1
        AND users.is_email_verified = 1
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
    const targetPublicId = typeof request.body.userId === 'string' ? request.body.userId : ''

    const [targetRows] = await pool.execute(
      `SELECT id, public_id, full_name FROM users
      WHERE public_id = ? AND deleted_at IS NULL AND is_active = 1
      LIMIT 1`,
      [targetPublicId],
    )
    const targetUser = targetRows[0]

    if (!targetUser || targetUser.id === currentUserId) {
      return response.status(404).json({
        message: 'Không tìm thấy người dùng phù hợp!',
      })
    }

    const [existingRows] = await pool.execute(
      `SELECT id, status, requested_by
      FROM contacts
      WHERE owner_user_id = ? AND contact_user_id = ?
      LIMIT 1`,
      [currentUserId, targetUser.id],
    )

    if (existingRows[0]) {
      return response.status(409).json({
        message:
          existingRows[0].status === 'accepted'
            ? 'Hai người đã là bạn bè!'
            : 'Lời mời kết bạn đã tồn tại!',
      })
    }

    const connection = await pool.getConnection()

    try {
      await connection.beginTransaction()

      await connection.execute(
        `INSERT INTO contacts (
          owner_user_id,
          contact_user_id,
          status,
          requested_by
        ) VALUES (?, ?, 'pending', ?)`,
        [currentUserId, targetUser.id, currentUserId],
      )

      await connection.execute(
        `INSERT INTO contacts (
          owner_user_id,
          contact_user_id,
          status,
          requested_by
        ) VALUES (?, ?, 'pending', ?)`,
        [targetUser.id, currentUserId, currentUserId],
      )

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
          `${request.user.full_name} đã gửi lời mời kết bạn!`,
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
        title: `${request.user.full_name} đã gửi lời mời kết bạn!`,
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

async function findDirectConversation(connection, userAId, userBId) {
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

async function acceptFriendRequest(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = Number(request.params.contactId)

    const [requestRows] = await pool.execute(
      `SELECT id, owner_user_id, contact_user_id, requested_by, status
      FROM contacts
      WHERE id = ?
        AND contact_user_id = ?
        AND status = 'pending'
      LIMIT 1`,
      [contactId, currentUserId],
    )
    const friendRequest = requestRows[0]

    if (!friendRequest) {
      return response.status(404).json({
        message: 'Không tìm thấy lời mời kết bạn!',
      })
    }

    await ensureMessageRequestStatusColumn()
    const requesterId = friendRequest.owner_user_id
    const connection = await pool.getConnection()

    try {
      await connection.beginTransaction()

      await connection.execute(
        `UPDATE contacts
        SET status = 'accepted', accepted_at = CURRENT_TIMESTAMP
        WHERE owner_user_id IN (?, ?)
          AND contact_user_id IN (?, ?)
          AND requested_by = ?`,
        [currentUserId, requesterId, currentUserId, requesterId, friendRequest.requested_by],
      )

      const conversationId = await ensureDirectConversation(
        connection,
        currentUserId,
        requesterId,
      )

      await connection.commit()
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
    const contactId = Number(request.params.contactId)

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
      WHERE (owner_user_id = ? AND contact_user_id = ?)
        OR (owner_user_id = ? AND contact_user_id = ?)`,
      [
        currentUserId,
        friendRequest.contact_user_id,
        friendRequest.contact_user_id,
        currentUserId,
      ],
    )
    emitToUsers([currentUserId, friendRequest.contact_user_id], 'contacts:changed', {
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
    const contactId = Number(request.params.contactId)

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
      WHERE (owner_user_id = ? AND contact_user_id = ?)
        OR (owner_user_id = ? AND contact_user_id = ?)`,
      [
        currentUserId,
        friendRequest.owner_user_id,
        friendRequest.owner_user_id,
        currentUserId,
      ],
    )

    emitToUsers([currentUserId, friendRequest.owner_user_id], 'contacts:changed', {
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
    const contactId = Number(request.params.contactId)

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
    const { evictUsersFromConversation } = require('../../realtime/socket')
    const [directRows] = await pool.execute(
      `SELECT c.id
      FROM conversations c
      INNER JOIN conversation_participants p1 ON p1.conversation_id = c.id AND p1.user_id = ? AND p1.left_at IS NULL
      INNER JOIN conversation_participants p2 ON p2.conversation_id = c.id AND p2.user_id = ? AND p2.left_at IS NULL
      WHERE c.type = 'direct' AND c.deleted_at IS NULL
      LIMIT 1`,
      [currentUserId, contact.contact_user_id],
    )
    if (directRows[0]) {
      evictUsersFromConversation(directRows[0].id, [contact.contact_user_id])
      emitToUsers([currentUserId, contact.contact_user_id], 'conversation:changed', {
        conversationId: String(directRows[0].id),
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
    const contactId = Number(request.params.contactId)

    const [contactRows] = await pool.execute(
      `SELECT owner_user_id, contact_user_id, status
      FROM contacts
      WHERE id = ?
        AND owner_user_id = ?
        AND status = 'blocked'
      LIMIT 1`,
      [contactId, currentUserId],
    )
    const contact = contactRows[0]

    if (!contact) {
      return response.status(404).json({
        message: 'Không tìm thấy liên hệ phù hợp để bỏ chặn!',
      })
    }

    const [reciprocalRows] = await pool.execute(
      `SELECT id FROM contacts
       WHERE owner_user_id = ? AND contact_user_id = ? AND status = 'accepted'
       LIMIT 1`,
      [contact.contact_user_id, currentUserId],
    )
    let nextStatus = 'none'
    if (reciprocalRows.length > 0) {
      await pool.execute(
        `UPDATE contacts
        SET status = 'accepted',
          accepted_at = COALESCE(accepted_at, CURRENT_TIMESTAMP),
          updated_at = CURRENT_TIMESTAMP
        WHERE owner_user_id = ? AND contact_user_id = ?`,
        [currentUserId, contact.contact_user_id],
      )
      nextStatus = 'accepted'
    } else {
      await pool.execute(
        `DELETE FROM contacts WHERE owner_user_id = ? AND contact_user_id = ?`,
        [currentUserId, contact.contact_user_id],
      )
    }
    emitToUsers([currentUserId, contact.contact_user_id], 'contacts:changed', {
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
    const contactId = Number(request.params.contactId)
    const nickname = normalizeNickname(request.body.nickname)

    if (!Number.isInteger(contactId)) {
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
    const contactId = Number(request.params.contactId)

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
      WHERE (owner_user_id = ? AND contact_user_id = ? AND status <> 'blocked')
         OR (owner_user_id = ? AND contact_user_id = ? AND status <> 'blocked')`,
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
    const targetIdParam = request.params.userId

    let targetUserId = Number(targetIdParam)
    if (Number.isNaN(targetUserId)) {
      const [uRows] = await pool.execute(
        'SELECT id FROM users WHERE public_id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1',
        [targetIdParam],
      )
      if (!uRows[0]) {
        return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
      }
      targetUserId = uRows[0].id
    } else {
      const [uRows] = await pool.execute(
        'SELECT id FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1',
        [targetUserId],
      )
      if (!uRows[0]) {
        return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
      }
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

    const mutualFriends = await getMutualFriendsList(currentUserId, targetUserId)
    response.json({
      totalCount: mutualFriends.length,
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
  listFriends,
  listIncomingRequests,
  listMutualFriends,
  listSuggestions,
  searchUsers,
  sendFriendRequest,
  unblockContact,
  updateContactNickname,
  unfriend,
}
