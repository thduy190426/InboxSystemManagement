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
const {
  buildUpgradeRequiredPayload,
  getEntitlements,
  getPlanDefinition,
  resolveEffectiveTier,
} = require('../../services/subscriptions/subscriptionPlans')

const HARD_MAX_GROUP_MEMBERS = 200

async function assertGroupMemberCapacity(connection, conversationId, actorUser = null) {
  const [[countRow]] = await connection.execute(
    `SELECT COUNT(*) AS cnt
     FROM conversation_participants
     WHERE conversation_id = ? AND left_at IS NULL`,
    [conversationId],
  )
  const currentCount = Number(countRow?.cnt || 0)
  if (currentCount + 1 > HARD_MAX_GROUP_MEMBERS) {
    return {
      ok: false,
      status: 422,
      body: {
        code: 'GROUP_MEMBER_LIMIT_REACHED',
        message: `Nhóm đã đạt giới hạn tối đa ${HARD_MAX_GROUP_MEMBERS} thành viên!`,
      },
    }
  }

  const [ownerRows] = await connection.execute(
    `SELECT u.plan_tier, u.role
     FROM conversation_participants cp
     INNER JOIN users u ON u.id = cp.user_id
     WHERE cp.conversation_id = ?
       AND cp.role = 'owner'
       AND cp.left_at IS NULL
     LIMIT 1`,
    [conversationId],
  )
  const owner = ownerRows[0] || null
  const ownerLimit = owner ? getEntitlements(owner.plan_tier, owner.role).maxGroupMembers : getEntitlements('free', 'user').maxGroupMembers
  const actorLimit = actorUser ? getEntitlements(actorUser.plan_tier, actorUser.role).maxGroupMembers : 0
  const maxGroupMembers = Math.min(HARD_MAX_GROUP_MEMBERS, Math.max(ownerLimit, actorLimit))

  if (currentCount >= maxGroupMembers) {
    const plusMaxMembers = getPlanDefinition('plus').entitlements.maxGroupMembers
    const requiredTier = currentCount + 1 > plusMaxMembers ? 'pro' : 'plus'
    const currentTier = owner
      ? resolveEffectiveTier(owner.plan_tier, owner.role)
      : actorUser
        ? resolveEffectiveTier(actorUser.plan_tier, actorUser.role)
        : 'free'
    return {
      ok: false,
      status: 403,
      body: buildUpgradeRequiredPayload({
        feature: 'group_members',
        requiredTier,
        currentTier,
        limit: maxGroupMembers,
        message: `Nhóm đã đạt giới hạn ${maxGroupMembers} thành viên của gói hiện tại. Nâng cấp lên gói ${requiredTier === 'pro' ? 'Pro' : 'Plus'} để mở rộng nhóm!`,
      }),
    }
  }

  return { ok: true, currentCount, maxGroupMembers }
}

function parseInviteOptions(body = {}) {
  let expiresAt = null
  if (body.expiresAt) {
    const parsed = new Date(body.expiresAt)
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
      return { error: 'Thời hạn link mời phải ở tương lai!' }
    }
    expiresAt = parsed
  } else if (body.expiresInHours !== undefined && body.expiresInHours !== null && body.expiresInHours !== '') {
    const hours = Number(body.expiresInHours)
    if (!Number.isFinite(hours) || hours < 1 || hours > 24 * 365) {
      return { error: 'Thời hạn link mời phải từ 1 giờ đến 365 ngày!' }
    }
    expiresAt = new Date(Date.now() + Math.round(hours * 3600 * 1000))
  }
  let maxUses = null
  if (body.maxUses !== undefined && body.maxUses !== null && body.maxUses !== '') {
    const parsedUses = Number(body.maxUses)
    if (!Number.isInteger(parsedUses) || parsedUses < 1 || parsedUses > 10000) {
      return { error: 'Số lượt tham gia tối đa phải là số nguyên từ 1 đến 10000!' }
    }
    maxUses = parsedUses
  }
  return { expiresAt, maxUses }
}

async function isInviteUsable(invite) {
  if (!invite) return false
  if (invite.expires_at && new Date(invite.expires_at).getTime() <= Date.now()) return false
  if (invite.max_uses !== null && invite.max_uses !== undefined && Number(invite.uses_count || 0) >= Number(invite.max_uses)) {
    return false
  }
  return true
}

async function isUserBannedFromGroup(connection, conversationId, userId) {
  const [rows] = await connection.execute(
    `SELECT id FROM group_banned_users WHERE conversation_id = ? AND user_id = ? LIMIT 1`,
    [conversationId, userId],
  )
  return Boolean(rows[0])
}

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
      `SELECT token, expires_at, max_uses, uses_count
      FROM group_invite_tokens
      WHERE conversation_id = ? AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
        AND (max_uses IS NULL OR uses_count < max_uses)
      ORDER BY created_at DESC
      LIMIT 1`,
      [conversationId],
    )
    const existingInvite = existingRows[0]

    if (existingInvite?.token) {
      return response.json({
        token: existingInvite.token,
        expiresAt: existingInvite.expires_at || null,
        maxUses: existingInvite.max_uses ?? null,
        usesCount: Number(existingInvite.uses_count || 0),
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
      expiresAt: null,
      maxUses: null,
      usesCount: 0,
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

    const parsedOpts = parseInviteOptions(request.body || {})
    if (parsedOpts.error) {
      return response.status(422).json({ message: parsedOpts.error })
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
        created_by,
        expires_at,
        max_uses,
        uses_count
      ) VALUES (?, ?, ?, ?, ?, 0)`,
      [conversationId, token, currentUserId, parsedOpts.expiresAt, parsedOpts.maxUses],
    )

    await connection.commit()

    response.status(201).json({
      token,
      expiresAt: parsedOpts.expiresAt,
      maxUses: parsedOpts.maxUses,
      usesCount: 0,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function revokeGroupInvite(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({ message: 'Đường dẫn hội thoại không hợp lệ!' })
    }
    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      return response.status(404).json({ message: 'Không tìm thấy nhóm!' })
    }
    if (!canManageGroup(participant.role)) {
      return response.status(403).json({ message: 'Chỉ Owner hoặc Admin mới có thể thu hồi liên kết mời!' })
    }
    await connection.execute(
      `UPDATE group_invite_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE conversation_id = ? AND revoked_at IS NULL`,
      [conversationId],
    )
    response.json({ revoked: true, message: 'Đã thu hồi liên kết mời nhóm!' })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function listGroupBannedUsers(request, response, next) {
  try {
    await assertSchemaReady()
    const conversationId = Number(request.params.conversationId)
    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({ message: 'Đường dẫn hội thoại không hợp lệ!' })
    }
    const participant = await findActiveGroupParticipant(pool, conversationId, request.user.id)
    if (!participant) return response.status(404).json({ message: 'Không tìm thấy nhóm!' })
    if (!canManageGroup(participant.role)) {
      return response.status(403).json({ message: 'Bạn không có quyền xem danh sách cấm của nhóm!' })
    }
    const [rows] = await pool.execute(
      `SELECT u.public_id AS id, u.full_name AS fullName, u.avatar_url AS avatarUrl,
              b.reason, b.created_at AS bannedAt
       FROM group_banned_users b
       INNER JOIN users u ON u.id = b.user_id
       WHERE b.conversation_id = ?
       ORDER BY b.created_at DESC`,
      [conversationId],
    )
    response.json({ bannedUsers: rows || [] })
  } catch (error) {
    next(error)
  }
}

async function unbanGroupUser(request, response, next) {
  try {
    await assertSchemaReady()
    const conversationId = Number(request.params.conversationId)
    const targetPublicId = String(request.params.userId || '').trim()
    if (!Number.isInteger(conversationId) || !targetPublicId) {
      return response.status(400).json({ message: 'Yêu cầu gỡ cấm không hợp lệ!' })
    }
    const participant = await findActiveGroupParticipant(pool, conversationId, request.user.id)
    if (!participant) return response.status(404).json({ message: 'Không tìm thấy nhóm!' })
    if (!canManageGroup(participant.role)) {
      return response.status(403).json({ message: 'Bạn không có quyền gỡ cấm thành viên!' })
    }
    const [uRows] = await pool.execute('SELECT id FROM users WHERE public_id = ? LIMIT 1', [targetPublicId])
    if (!uRows[0]) return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    await pool.execute(
      'DELETE FROM group_banned_users WHERE conversation_id = ? AND user_id = ?',
      [conversationId, uRows[0].id],
    )
    response.json({ unbanned: true, userId: targetPublicId })
  } catch (error) {
    next(error)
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
        group_invite_tokens.expires_at,
        group_invite_tokens.max_uses,
        group_invite_tokens.uses_count,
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

    if (!invite || !(await isInviteUsable(invite))) {
      return response.status(404).json({
        status: 'invalid',
        message: 'Link mời đã hết hạn, đạt giới hạn lượt dùng hoặc không tồn tại!',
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
        group_invite_tokens.expires_at,
        group_invite_tokens.max_uses,
        group_invite_tokens.uses_count,
        conversations.title,
        conversations.require_join_approval,
        conversations.last_message_id
      FROM group_invite_tokens
      INNER JOIN conversations ON conversations.id = group_invite_tokens.conversation_id
      WHERE group_invite_tokens.token = ?
        AND group_invite_tokens.revoked_at IS NULL
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1 FOR UPDATE`,
      [token],
    )
    const invite = inviteRows[0]

    if (!invite || !(await isInviteUsable(invite))) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Link mời đã hết hạn, đạt giới hạn lượt dùng hoặc không tồn tại!',
      })
    }

    if (await isUserBannedFromGroup(connection, invite.conversation_id, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        code: 'GROUP_USER_BANNED',
        message: 'Bạn đã bị chặn tham gia lại nhóm này!',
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
      const capacity = await assertGroupMemberCapacity(connection, invite.conversation_id)
      if (!capacity.ok) {
        await connection.rollback()
        return response.status(capacity.status).json(capacity.body)
      }
      await connection.execute(
        `UPDATE group_invite_tokens SET uses_count = uses_count + 1 WHERE id = ?`,
        [invite.id],
      )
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
      if (await isUserBannedFromGroup(connection, conversationId, joinRequest.user_id)) {
        await connection.rollback()
        return response.status(403).json({
          code: 'GROUP_USER_BANNED',
          message: 'Người dùng này đang nằm trong danh sách cấm của nhóm!',
        })
      }
      const capacity = await assertGroupMemberCapacity(connection, conversationId, request.user)
      if (!capacity.ok) {
        await connection.rollback()
        return response.status(capacity.status).json(capacity.body)
      }
      if (joinRequest.invite_token_id) {
        await connection.execute(
          `UPDATE group_invite_tokens SET uses_count = uses_count + 1 WHERE id = ?`,
          [joinRequest.invite_token_id],
        )
      }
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
  listGroupBannedUsers,
  listGroupJoinRequests,
  previewGroupInvite,
  requestGroupJoin,
  resetGroupInvite,
  reviewGroupJoinRequest,
  revokeGroupInvite,
  unbanGroupUser,
}
