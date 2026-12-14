const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const {
  emitToUsers,
  joinUsersToConversation,
} = require('../../realtime/socket')
const { canManageGroup } = require('../../utils/groupRoles')
const { assertSchemaReady } = require('../../services/schemaReadiness.service')
const {
  createSystemMessage,
  emitConversationChanged,
  findActiveGroupParticipant,
  loadConversationMembers,
  pushWebNotificationToUsers,
} = require('../../services/conversations/conversationMembership.service')
const { loadConversationSummary } = require('../../services/conversations/messageHydration.service')

async function getGroupInvite(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (!canManageGroup(participant.role)) {
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể tạo liên kết mời!',
      })
    }

    const [existingRows] = await connection.execute(
      `SELECT token
      FROM group_invite_tokens
      WHERE conversation_id = ? AND revoked_at IS NULL
      ORDER BY created_at DESC
      LIMIT 1`,
      [conversationId],
    )
    const existingToken = existingRows[0]?.token

    if (existingToken) {
      return response.json({
        token: existingToken,
      })
    }

    const token = randomUUID()

    await connection.execute(
      `INSERT INTO group_invite_tokens (
        conversation_id,
        token,
        created_by
      ) VALUES (?, ?, ?)`,
      [conversationId, token, currentUserId],
    )

    response.status(201).json({
      token,
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function resetGroupInvite(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (!canManageGroup(participant.role)) {
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể đổi liên kết mời!',
      })
    }

    await connection.beginTransaction()
    await connection.execute(
      `UPDATE group_invite_tokens
      SET revoked_at = CURRENT_TIMESTAMP
      WHERE conversation_id = ? AND revoked_at IS NULL`,
      [conversationId],
    )

    const token = randomUUID()

    await connection.execute(
      `INSERT INTO group_invite_tokens (
        conversation_id,
        token,
        created_by
      ) VALUES (?, ?, ?)`,
      [conversationId, token, currentUserId],
    )

    await connection.commit()

    response.status(201).json({
      token,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function previewGroupInvite(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await assertSchemaReady()
    const currentUserId = request.user?.id ? Number(request.user.id) : null
    const token = typeof request.params.token === 'string' ? request.params.token.trim() : ''

    if (!token) {
      return response.status(400).json({
        status: 'invalid',
        message: 'Link mời không hợp lệ!',
      })
    }

    const [inviteRows] = await connection.execute(
      `SELECT
        group_invite_tokens.id,
        group_invite_tokens.conversation_id,
        conversations.public_id,
        conversations.title,
        conversations.avatar_url,
        conversations.require_join_approval
      FROM group_invite_tokens
      INNER JOIN conversations ON conversations.id = group_invite_tokens.conversation_id
      WHERE group_invite_tokens.token = ?
        AND group_invite_tokens.revoked_at IS NULL
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [token],
    )
    const invite = inviteRows[0]

    if (!invite) {
      return response.status(404).json({
        status: 'invalid',
        message: 'Link mời đã hết hạn hoặc không tồn tại!',
      })
    }

    const [countRows] = await connection.execute(
      `SELECT COUNT(*) AS member_count
      FROM conversation_participants
      WHERE conversation_id = ? AND left_at IS NULL`,
      [invite.conversation_id],
    )
    const memberCount = Number(countRows[0]?.member_count ?? 0)
    const requireJoinApproval =
      invite.require_join_approval === undefined || invite.require_join_approval === null
        ? true
        : Boolean(invite.require_join_approval)

    let status = 'unauthenticated'
    if (currentUserId) {
      const [memberRows] = await connection.execute(
        `SELECT role
        FROM conversation_participants
        WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL
        LIMIT 1`,
        [invite.conversation_id, currentUserId],
      )
      if (memberRows[0]) {
        status = 'joined'
      } else {
        const [pendingRows] = await connection.execute(
          `SELECT id
          FROM group_join_requests
          WHERE conversation_id = ? AND user_id = ? AND status = 'pending'
          LIMIT 1`,
          [invite.conversation_id, currentUserId],
        )
        status = pendingRows[0] ? 'pending' : 'eligible'
      }
    }

    return response.json({
      status,
      invite: {
        title: invite.title || 'Nhóm trò chuyện',
        avatarUrl: invite.avatar_url || null,
        memberCount,
        requireJoinApproval,
        conversationId: status === 'joined' ? String(invite.conversation_id) : null,
      },
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function requestGroupJoin(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const token = typeof request.params.token === 'string' ? request.params.token.trim() : ''

    if (!token) {
      return response.status(400).json({
        message: 'Link mời không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const [inviteRows] = await connection.execute(
      `SELECT
        group_invite_tokens.id,
        group_invite_tokens.conversation_id,
        conversations.title,
        conversations.require_join_approval,
        conversations.last_message_id
      FROM group_invite_tokens
      INNER JOIN conversations ON conversations.id = group_invite_tokens.conversation_id
      WHERE group_invite_tokens.token = ?
        AND group_invite_tokens.revoked_at IS NULL
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [token],
    )
    const invite = inviteRows[0]

    if (!invite) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Link mời đã hết hạn hoặc không tồn tại!',
      })
    }

    const [memberRows] = await connection.execute(
      `SELECT role
      FROM conversation_participants
      WHERE conversation_id = ?
        AND user_id = ?
        AND left_at IS NULL
      LIMIT 1`,
      [invite.conversation_id, currentUserId],
    )

    if (memberRows[0]) {
      const conversation = await loadConversationSummary(connection, invite.conversation_id, currentUserId)
      await connection.commit()
      return response.json({
        status: 'joined',
        conversation,
      })
    }

    const requireApproval =
      invite.require_join_approval === undefined || invite.require_join_approval === null
        ? true
        : Boolean(invite.require_join_approval)

    if (!requireApproval) {
      await connection.execute(
        `INSERT INTO conversation_participants (
          conversation_id,
          user_id,
          role,
          joined_at,
          left_at,
          hidden_at,
          archived_at,
          is_muted,
          muted_until,
          is_pinned,
          is_marked_unread,
          last_read_message_id,
          last_read_at
        ) VALUES (?, ?, 'member', CURRENT_TIMESTAMP, NULL, NULL, NULL, 0, NULL, 0, 0, ?, CURRENT_TIMESTAMP)
        ON DUPLICATE KEY UPDATE
          role = 'member',
          left_at = NULL,
          hidden_at = NULL,
          archived_at = NULL,
          is_muted = 0,
          muted_until = NULL,
          is_pinned = 0,
          is_marked_unread = 0,
          last_read_message_id = VALUES(last_read_message_id),
          joined_at = CURRENT_TIMESTAMP`,
        [invite.conversation_id, currentUserId, invite.last_message_id || null],
      )

      await createSystemMessage(
        connection,
        invite.conversation_id,
        currentUserId,
        `${request.user.full_name} đã tham gia nhóm qua link mời!`,
      )
      const conversation = await loadConversationSummary(connection, invite.conversation_id, currentUserId)
      await connection.commit()
      await joinUsersToConversation(invite.conversation_id, [currentUserId])
      await emitConversationChanged(connection, invite.conversation_id, currentUserId, 'group:members')
      return response.json({
        status: 'joined',
        conversation,
      })
    }

    const [existingPendingRows] = await connection.execute(
      `SELECT id
      FROM group_join_requests
      WHERE conversation_id = ? AND user_id = ? AND status = 'pending'
      LIMIT 1`,
      [invite.conversation_id, currentUserId],
    )

    if (existingPendingRows[0]) {
      await connection.execute(
        `UPDATE group_join_requests
        SET invite_token_id = ?,
          reviewed_by = NULL,
          reviewed_at = NULL,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
        [invite.id, existingPendingRows[0].id],
      )
    } else {
      await connection.execute(
        `INSERT INTO group_join_requests (
          public_id,
          conversation_id,
          user_id,
          invite_token_id,
          status
        ) VALUES (?, ?, ?, ?, 'pending')`,
        [randomUUID(), invite.conversation_id, currentUserId, invite.id],
      )
    }

    await connection.commit()
    await emitConversationChanged(connection, invite.conversation_id, currentUserId, 'group:join:requested')
    try {
      const [adminRows] = await pool.execute(
        `SELECT cp.user_id FROM conversation_participants cp
         WHERE cp.conversation_id = ?
           AND cp.role IN ('owner', 'admin', 'moderator')
           AND cp.left_at IS NULL
           AND cp.user_id <> ?
           AND COALESCE(cp.is_restricted, 0) = 0
           AND (cp.is_muted = 0 OR (cp.muted_until IS NOT NULL AND cp.muted_until <= CURRENT_TIMESTAMP))`,
        [invite.conversation_id, currentUserId],
      )
      const adminIds = adminRows.map((r) => Number(r.user_id))
      if (adminIds.length > 0) {
        const reqName = request.user.display_name || request.user.full_name
        const notifTitle = `${reqName} yêu cầu tham gia nhóm ${invite.title || ''}`.trim().slice(0, 160)
        const notifValues = adminIds.map((aid) => [
          aid,
          currentUserId,
          invite.conversation_id,
          'system',
          notifTitle,
          invite.title || 'Nhóm chat',
        ])
        await pool.query(
          `INSERT INTO notifications (user_id, actor_id, conversation_id, type, title, body) VALUES ?`,
          [notifValues],
        )
        emitToUsers(adminIds, 'notifications:changed', {
          eventType: 'group:join:requested',
          conversationId: String(invite.conversation_id),
        })
        pushWebNotificationToUsers(adminIds, {
          type: 'system',
          title: notifTitle,
          body: 'Nhấn để xem xét yêu cầu tham gia nhóm.',
          tag: `group-join:${invite.conversation_id}`,
          conversationId: String(invite.conversation_id),
          url: `/chat/${invite.conversation_id}`,
        })
      }
    } catch {
      // Non-fatal
    }

    response.status(202).json({
      status: 'pending',
      message: `Đã gửi yêu cầu tham gia ${invite.title || 'nhóm'}!`,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function listGroupJoinRequests(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (!canManageGroup(participant.role)) {
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể xem yêu cầu tham gia!',
      })
    }

    const [rows] = await connection.execute(
      `SELECT
        group_join_requests.public_id,
        group_join_requests.created_at,
        users.public_id AS user_public_id,
        users.id AS user_id,
        users.full_name,
        users.email,
        users.avatar_url
      FROM group_join_requests
      INNER JOIN users ON users.id = group_join_requests.user_id
      WHERE group_join_requests.conversation_id = ?
        AND group_join_requests.status = 'pending'
        AND users.deleted_at IS NULL
      ORDER BY group_join_requests.created_at ASC`,
      [conversationId],
    )

    response.json({
      requests: rows.map((row) => ({
        id: row.public_id,
        user: {
          id: row.user_public_id,
          userId: Number(row.user_id),
          fullName: row.full_name,
          email: row.email,
          avatarUrl: row.avatar_url,
        },
        createdAt: row.created_at,
      })),
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function reviewGroupJoinRequest(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const requestPublicId = request.params.requestId
    const action = request.body.action === 'approve' ? 'approve' : 'decline'

    if (!Number.isInteger(conversationId) || !requestPublicId) {
      return response.status(400).json({
        message: 'Yêu cầu duyệt thành viên không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (!canManageGroup(participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ owner hoặc admin mới có thể duyệt thành viên!',
      })
    }

    const [joinRequestRows] = await connection.execute(
      `SELECT
        group_join_requests.id,
        group_join_requests.user_id,
        users.full_name
      FROM group_join_requests
      INNER JOIN users ON users.id = group_join_requests.user_id
      WHERE group_join_requests.public_id = ?
        AND group_join_requests.conversation_id = ?
        AND group_join_requests.status = 'pending'
      LIMIT 1`,
      [requestPublicId, conversationId],
    )
    const joinRequest = joinRequestRows[0]

    if (!joinRequest) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy yêu cầu đang chờ!',
      })
    }

    const nextStatus = action === 'approve' ? 'approved' : 'declined'

    // Prevent unique key collision if this user had a prior approved/declined request row
    await connection.execute(
      `DELETE FROM group_join_requests
      WHERE conversation_id = ?
        AND user_id = ?
        AND status = ?
        AND id <> ?`,
      [conversationId, joinRequest.user_id, nextStatus, joinRequest.id],
    )

    await connection.execute(
      `UPDATE group_join_requests
      SET status = ?,
        reviewed_by = ?,
        reviewed_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [nextStatus, currentUserId, joinRequest.id],
    )

    if (action === 'approve') {
      const [convRows] = await connection.execute(
        `SELECT last_message_id FROM conversations WHERE id = ? LIMIT 1`,
        [conversationId],
      )
      const currentLastMessageId = convRows[0]?.last_message_id ?? null

      await connection.execute(
        `INSERT INTO conversation_participants (
          conversation_id,
          user_id,
          role,
          joined_at,
          left_at,
          hidden_at,
          archived_at,
          is_muted,
          muted_until,
          is_pinned,
          is_marked_unread,
          last_read_message_id,
          last_read_at
        ) VALUES (?, ?, 'member', CURRENT_TIMESTAMP, NULL, NULL, NULL, 0, NULL, 0, 0, ?, CURRENT_TIMESTAMP)
        ON DUPLICATE KEY UPDATE
          role = 'member',
          left_at = NULL,
          hidden_at = NULL,
          archived_at = NULL,
          is_muted = 0,
          muted_until = NULL,
          is_pinned = 0,
          is_marked_unread = 0,
          last_read_message_id = VALUES(last_read_message_id),
          joined_at = CURRENT_TIMESTAMP`,
        [conversationId, joinRequest.user_id, currentLastMessageId],
      )

      await createSystemMessage(connection, conversationId, currentUserId, `${joinRequest.full_name} đã tham gia nhóm chat!`)
    }

    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    await connection.commit()
    if (action === 'approve') {
      await joinUsersToConversation(conversationId, [joinRequest.user_id])
      try {
        const [convTitleRows] = await pool.execute('SELECT title FROM conversations WHERE id = ? LIMIT 1', [conversationId])
        const convTitle = convTitleRows[0]?.title || 'Nhóm chat'
        const notifTitle = `Bạn đã được duyệt tham gia ${convTitle}`.slice(0, 160)
        await pool.execute(
          `INSERT INTO notifications (user_id, actor_id, conversation_id, type, title, body)
           VALUES (?, ?, ?, 'system', ?, ?)`,
          [joinRequest.user_id, currentUserId, conversationId, notifTitle, 'Nhấn để mở cuộc trò chuyện.'],
        )
        emitToUsers([joinRequest.user_id], 'notifications:changed', {
          eventType: 'group:join:approved',
          conversationId: String(conversationId),
        })
        pushWebNotificationToUsers([joinRequest.user_id], {
          type: 'system',
          title: notifTitle,
          body: 'Nhấn để mở cuộc trò chuyện.',
          tag: `group-approved:${conversationId}`,
          conversationId: String(conversationId),
          url: `/chat/${conversationId}`,
        })
      } catch {
        // Non-fatal
      }
    }
    await emitConversationChanged(
      connection,
      conversationId,
      currentUserId,
      'group:join:reviewed',
      [joinRequest.user_id],
    )

    response.json({
      members,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

module.exports = {
  getGroupInvite,
  listGroupJoinRequests,
  previewGroupInvite,
  requestGroupJoin,
  resetGroupInvite,
  reviewGroupJoinRequest,
}
