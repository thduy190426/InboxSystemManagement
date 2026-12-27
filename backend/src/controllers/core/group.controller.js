const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const {
  emitToUsers,
  evictUsersFromConversation,
  joinUsersToConversation,
} = require('../../realtime/socket')
const {
  ASSIGNABLE_GROUP_ROLES,
  buildRoleChangeSystemMessage,
  canManageGroup,
  canManageMemberRole,
  canRemoveGroupMember,
} = require('../../utils/groupRoles')
const {
  areUsersAcceptedFriends,
  assertTargetUserAccess,
  isPrivilegedAccountRole,
} = require('../../utils/adminAccessPolicy')
const {
  createSystemMessage,
  emitConversationChanged,
  findActiveGroupParticipant,
  loadConversationMembers,
  normalizeNickname,
} = require('../../services/conversations/conversationMembership.service')
const { loadConversationSummary } = require('../../services/conversations/messageHydration.service')
const {
  buildUpgradeRequiredPayload,
  getEntitlements,
  getPlanDefinition,
  resolveEffectiveTier,
} = require('../../services/subscriptions/subscriptionPlans')

async function createGroupConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const title = typeof request.body.title === 'string' ? request.body.title.trim() : ''
    const description = typeof request.body.description === 'string' ? request.body.description.trim() : null
    let memberIds = []

    try {
      memberIds = JSON.parse(request.body.memberIds || '[]')
    } catch {
      memberIds = []
    }

    if (!title) {
      return response.status(422).json({
        message: 'Tên nhóm là bắt buộc!',
      })
    }

    if (!Array.isArray(memberIds) || memberIds.length === 0) {
      return response.status(422).json({
        message: 'Cần chọn ít nhất một thành viên!',
      })
    }

    const uniquePublicIds = [...new Set(memberIds.filter((id) => typeof id === 'string'))]

    if (uniquePublicIds.length === 0) {
      return response.status(422).json({
        message: 'Danh sách thành viên không hợp lệ!',
      })
    }

    const placeholders = uniquePublicIds.map(() => '?').join(',')
    const [memberRows] = await connection.execute(
      `SELECT id, full_name, role
      FROM users
      WHERE public_id IN (${placeholders})
        AND id <> ?
        AND deleted_at IS NULL
        AND is_active = 1`,
      [...uniquePublicIds, currentUserId],
    )

    if (memberRows.length === 0) {
      return response.status(422).json({
        message: 'Không tìm thấy thành viên phù hợp!',
      })
    }

    const requestedMemberCount = memberRows.length + 1
    if (requestedMemberCount > 200) {
      return response.status(422).json({
        message: 'Nhóm chỉ được tối đa 200 thành viên!',
      })
    }
    const currentTier = resolveEffectiveTier(request.user.plan_tier, request.user.role)
    const maxGroupMembers = getEntitlements(request.user.plan_tier, request.user.role).maxGroupMembers
    if (requestedMemberCount > maxGroupMembers) {
      const plusMaxMembers = getPlanDefinition('plus').entitlements.maxGroupMembers
      const requiredTier = requestedMemberCount > plusMaxMembers ? 'pro' : 'plus'
      return response.status(403).json(
        buildUpgradeRequiredPayload({
          feature: 'group_members',
          requiredTier,
          currentTier,
          limit: maxGroupMembers,
          message: `Gói hiện tại cho phép tạo nhóm tối đa ${maxGroupMembers} thành viên. Nâng cấp lên gói ${requiredTier === 'pro' ? 'Pro' : 'Plus'} để mở rộng nhóm!`,
        }),
      )
    }

    if (!isPrivilegedAccountRole(request.user.role)) {
      for (const candidate of memberRows) {
        if (isPrivilegedAccountRole(candidate.role)) {
          const isFriend = await areUsersAcceptedFriends(connection, currentUserId, candidate.id)
          if (!isFriend) {
            return response.status(403).json({
              message: 'Bạn không có quyền thêm tài khoản quản trị viên này vào nhóm!',
            })
          }
        }
      }
    }

    const avatarUrl = request.file
      ? request.file.cloudinary?.secureUrl || request.file.cloudinary?.url
      : null

    await connection.beginTransaction()

    const [conversationResult] = await connection.execute(
      `INSERT INTO conversations (
        public_id,
        type,
        title,
        description,
        avatar_url,
        created_by,
        last_message_at
      ) VALUES (?, 'group', ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [randomUUID(), title, description || null, avatarUrl, currentUserId],
    )
    const conversationId = conversationResult.insertId

    await connection.execute(
      `INSERT INTO conversation_participants (
        conversation_id,
        user_id,
        role,
        last_read_at
      ) VALUES (?, ?, 'owner', CURRENT_TIMESTAMP)`,
      [conversationId, currentUserId],
    )

    if (memberRows.length > 0) {
      const participantPlaceholders = memberRows
        .map(() => '(?, ?, \'member\', CURRENT_TIMESTAMP)')
        .join(', ')
      const participantValues = memberRows.flatMap((member) => [conversationId, member.id])
      await connection.execute(
        `INSERT INTO conversation_participants (
          conversation_id,
          user_id,
          role,
          last_read_at
        ) VALUES ${participantPlaceholders}`,
        participantValues,
      )
    }

    await createSystemMessage(connection, conversationId, currentUserId, `Đã tạo nhóm ${title}!`)

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:created')

    response.status(201).json({
      conversation,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function getConversationMembers(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    if (!members) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    response.json({
      members,
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function updateGroupMemberRole(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const targetPublicId = request.params.userId
    const nextRole = typeof request.body?.role === 'string' ? request.body.role.trim() : ''

    if (!Number.isInteger(conversationId) || !targetPublicId || !ASSIGNABLE_GROUP_ROLES.has(nextRole)) {
      return response.status(400).json({
        message: 'Yêu cầu cập nhật quyền không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const actor = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!actor) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (actor.role !== 'owner' && actor.role !== 'admin') {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể cập nhật quyền thành viên!',
      })
    }

    const [targetRows] = await connection.execute(
      `SELECT users.id, users.full_name, conversation_participants.role
      FROM users
      INNER JOIN conversation_participants
        ON conversation_participants.user_id = users.id
        AND conversation_participants.conversation_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE users.public_id = ?
      LIMIT 1`,
      [conversationId, targetPublicId],
    )
    const target = targetRows[0]

    if (!target) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy thành viên trong nhóm!',
      })
    }

    if (target.id === currentUserId) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Không thể tự thay đổi quyền của chính bạn!',
      })
    }

    if (!canManageMemberRole(actor.role, target.role, nextRole)) {
      await connection.rollback()
      return response.status(403).json({
        message: actor.role === 'admin'
          ? 'Admin chỉ có thể bổ nhiệm hoặc thu hồi quyền Phó nhóm!'
          : 'Không thể thay đổi quyền của Owner!',
      })
    }

    if (target.role !== nextRole) {
      await connection.execute(
        `UPDATE conversation_participants
        SET role = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL`,
        [nextRole, conversationId, target.id],
      )

      await createSystemMessage(
        connection,
        conversationId,
        currentUserId,
        buildRoleChangeSystemMessage(target.full_name, target.role, nextRole),
      )
    }

    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    await connection.commit()
    if (target.role !== nextRole) {
      await emitConversationChanged(connection, conversationId, currentUserId, 'group:member:role')
    }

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

async function transferGroupOwner(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const targetPublicId = request.params.userId

    if (!Number.isInteger(conversationId) || !targetPublicId) {
      return response.status(400).json({
        message: 'Yêu cầu chuyển quyền Owner không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const actor = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!actor) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (actor.role !== 'owner') {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hiện tại mới có thể chuyển Owner!',
      })
    }

    const [targetRows] = await connection.execute(
      `SELECT users.id, users.full_name
      FROM users
      INNER JOIN conversation_participants
        ON conversation_participants.user_id = users.id
        AND conversation_participants.conversation_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE users.public_id = ?
        AND users.id <> ?
      LIMIT 1`,
      [conversationId, targetPublicId, currentUserId],
    )
    const target = targetRows[0]

    if (!target) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy thành viên nhận Owner!',
      })
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET role = CASE
          WHEN user_id = ? THEN 'owner'
          WHEN user_id = ? THEN 'admin'
          ELSE role
        END,
        updated_at = CURRENT_TIMESTAMP
      WHERE conversation_id = ?
        AND user_id IN (?, ?)
        AND left_at IS NULL`,
      [target.id, currentUserId, conversationId, target.id, currentUserId],
    )

    await createSystemMessage(connection, conversationId, currentUserId, `${target.full_name} đã trở thành owner nhóm`)
    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:owner:transferred')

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

async function updateGroupConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const title = typeof request.body.title === 'string' ? request.body.title.trim() : ''

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    if (!title && !request.file) {
      return response.status(422).json({
        message: 'Cần tên nhóm hoặc avatar mới!',
      })
    }

    await connection.beginTransaction()

    const [conversationRows] = await connection.execute(
      `SELECT conversations.id
      FROM conversations
      INNER JOIN conversation_participants
        ON conversation_participants.conversation_id = conversations.id
        AND conversation_participants.user_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE conversations.id = ?
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [currentUserId, conversationId],
    )

    if (!conversationRows[0]) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!canManageGroup(participant?.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể cập nhật nhóm!',
      })
    }

    const updates = []
    const params = []

    if (title) {
      updates.push('title = ?')
      params.push(title)
    }

    if (request.file) {
      updates.push('avatar_url = ?')
      params.push(request.file.cloudinary?.secureUrl || request.file.cloudinary?.url)
    }

    await connection.execute(
      `UPDATE conversations
      SET ${updates.join(', ')}
      WHERE id = ?`,
      [...params, conversationId],
    )

    if (title) {
      await createSystemMessage(connection, conversationId, currentUserId, `Đã đổi tên nhóm thành ${title}`)
    }

    if (request.file) {
      await createSystemMessage(connection, conversationId, currentUserId, 'Đã cập nhật avatar nhóm')
    }

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:updated')

    response.json({
      conversation,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function addGroupMember(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const targetPublicId = typeof request.body.userId === 'string' ? request.body.userId : ''

    if (!Number.isInteger(conversationId) || !targetPublicId) {
      return response.status(400).json({
        message: 'Yêu cầu thêm thành viên không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const [groupRows] = await connection.execute(
      `SELECT conversations.id
      FROM conversations
      INNER JOIN conversation_participants
        ON conversation_participants.conversation_id = conversations.id
        AND conversation_participants.user_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE conversations.id = ?
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [currentUserId, conversationId],
    )

    if (!groupRows[0]) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!canManageGroup(participant?.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể thêm thành viên!',
      })
    }

    const [targetRows] = await connection.execute(
      `SELECT id, full_name, role
      FROM users
      WHERE public_id = ?
        AND id <> ?
        AND deleted_at IS NULL
        AND is_active = 1
      LIMIT 1`,
      [targetPublicId, currentUserId],
    )
    const targetUser = targetRows[0]

    if (!targetUser) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy thành viên!',
      })
    }

    const access = await assertTargetUserAccess(
      connection,
      request.user,
      targetUser,
      'Bạn không có quyền thêm tài khoản quản trị viên này vào nhóm!',
    )
    if (!access.allowed) {
      await connection.rollback()
      return response.status(access.statusCode).json({
        message: access.message,
      })
    }

    const currentTier = resolveEffectiveTier(request.user.plan_tier, request.user.role)
    const maxGroupMembers = getEntitlements(request.user.plan_tier, request.user.role).maxGroupMembers
    const [[memberCountRow]] = await connection.execute(
      `SELECT COUNT(*) AS cnt
       FROM conversation_participants
       WHERE conversation_id = ? AND left_at IS NULL`,
      [conversationId],
    )
    const nextMemberCount = Number(memberCountRow?.cnt || 0) + 1
    if (nextMemberCount > 200) {
      await connection.rollback()
      return response.status(422).json({
        message: 'Nhóm đã đạt giới hạn tối đa 200 thành viên!',
      })
    }
    if (Number(memberCountRow?.cnt || 0) >= maxGroupMembers) {
      await connection.rollback()
      const plusMaxMembers = getPlanDefinition('plus').entitlements.maxGroupMembers
      const requiredTier = nextMemberCount > plusMaxMembers ? 'pro' : 'plus'
      return response.status(403).json(
        buildUpgradeRequiredPayload({
          feature: 'group_members',
          requiredTier,
          currentTier,
          limit: maxGroupMembers,
          message: `Nhóm đã đạt giới hạn ${maxGroupMembers} thành viên của gói hiện tại. Nâng cấp lên gói ${requiredTier === 'pro' ? 'Pro' : 'Plus'} để thêm thành viên!`,
        }),
      )
    }

    const [convLastRows] = await connection.execute(
      `SELECT last_message_id FROM conversations WHERE id = ? LIMIT 1`,
      [conversationId],
    )
    const currentLastMessageId = convLastRows[0]?.last_message_id ?? null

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
      [conversationId, targetUser.id, currentLastMessageId],
    )

    await createSystemMessage(connection, conversationId, currentUserId, `${targetUser.full_name} đã tham gia nhóm`)
    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    await connection.commit()
    await joinUsersToConversation(conversationId, [targetUser.id])
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:members')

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

async function removeGroupMember(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const targetPublicId = request.params.userId

    if (!Number.isInteger(conversationId) || !targetPublicId) {
      return response.status(400).json({
        message: 'Yêu cầu xóa thành viên không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const [groupRows] = await connection.execute(
      `SELECT conversations.id
      FROM conversations
      INNER JOIN conversation_participants
        ON conversation_participants.conversation_id = conversations.id
        AND conversation_participants.user_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE conversations.id = ?
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [currentUserId, conversationId],
    )

    if (!groupRows[0]) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!canManageGroup(participant?.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể xoá thành viên!',
      })
    }

    const [targetRows] = await connection.execute(
      `SELECT users.id, users.full_name, conversation_participants.role
      FROM users
      INNER JOIN conversation_participants
        ON conversation_participants.user_id = users.id
        AND conversation_participants.conversation_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE users.public_id = ?
      LIMIT 1`,
      [conversationId, targetPublicId],
    )
    const targetUser = targetRows[0]

    if (!targetUser) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy thành viên trong nhóm!',
      })
    }

    if (targetUser.id === currentUserId || targetUser.role === 'owner') {
      await connection.rollback()
      return response.status(403).json({
        message: 'Không thể xóa Owner hoặc chính bạn khỏi nhóm!',
      })
    }

    if (!canRemoveGroupMember(participant.role, targetUser.role, currentUserId, targetUser.id)) {
      await connection.rollback()
      return response.status(403).json({
        message: participant.role === 'admin'
          ? 'Admin chỉ có thể xóa Phó nhóm hoặc thành viên thường!'
          : 'Phó nhóm chỉ có thể xóa thành viên thường!',
      })
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET left_at = CURRENT_TIMESTAMP,
        role = 'member'
      WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, targetUser.id],
    )

    const shouldBan = Boolean(request.body?.ban || request.query?.ban === 'true')
    if (shouldBan) {
      const banReason = typeof request.body?.reason === 'string' ? request.body.reason.trim().slice(0, 300) || null : null
      await connection.execute(
        `INSERT INTO group_banned_users (conversation_id, user_id, banned_by, reason)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE banned_by = VALUES(banned_by), reason = VALUES(reason)`,
        [conversationId, targetUser.id, currentUserId, banReason],
      )
    }

    await createSystemMessage(connection, conversationId, currentUserId, `${targetUser.full_name} đã bị xóa khỏi nhóm!`)
    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    await connection.commit()
    await evictUsersFromConversation(conversationId, [targetUser.id])
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:members', [targetUser.id])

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

async function updateGroupMemberNickname(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const targetPublicId = request.params.userId
    const nickname = normalizeNickname(request.body.nickname)

    if (!Number.isInteger(conversationId) || !targetPublicId) {
      return response.status(400).json({
        message: 'Yêu cầu cập nhật biệt danh không hợp lệ!',
      })
    }

    if (nickname === false) {
      return response.status(400).json({
        message: 'Biệt danh không được vượt quá 80 ký tự!',
      })
    }

    await connection.beginTransaction()

    const [groupRows] = await connection.execute(
      `SELECT conversations.id, conversation_participants.role AS caller_role
      FROM conversations
      INNER JOIN conversation_participants
        ON conversation_participants.conversation_id = conversations.id
        AND conversation_participants.user_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE conversations.id = ?
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [currentUserId, conversationId],
    )

    if (!groupRows[0]) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    const [targetRows] = await connection.execute(
      `SELECT users.id, users.full_name, conversation_participants.role AS target_role
      FROM users
      INNER JOIN conversation_participants
        ON conversation_participants.user_id = users.id
        AND conversation_participants.conversation_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE users.public_id = ?
      LIMIT 1`,
      [conversationId, targetPublicId],
    )
    const targetUser = targetRows[0]

    if (!targetUser) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy thành viên trong nhóm!',
      })
    }

    const isSelf = Number(targetUser.id) === Number(currentUserId)
    if (!isSelf) {
      if (!canManageGroup(groupRows[0].caller_role)) {
        await connection.rollback()
        return response.status(403).json({
          message: 'Chỉ Owner, Admin hoặc chính thành viên đó mới có thể đổi biệt danh!',
        })
      }
      if (getGroupRoleRank(groupRows[0].caller_role) <= getGroupRoleRank(targetUser.target_role)) {
        await connection.rollback()
        return response.status(403).json({
          code: 'NICKNAME_RANK_FORBIDDEN',
          message: 'Bạn không thể đổi biệt danh của thành viên có quyền ngang hàng hoặc cao hơn!',
        })
      }
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET custom_title = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL`,
      [nickname, conversationId, targetUser.id],
    )

    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:member:nickname')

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

async function leaveGroupConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const [memberRows] = await connection.execute(
      `SELECT users.full_name, conversation_participants.role
      FROM conversations
      INNER JOIN conversation_participants
        ON conversation_participants.conversation_id = conversations.id
        AND conversation_participants.user_id = ?
        AND conversation_participants.left_at IS NULL
      INNER JOIN users ON users.id = conversation_participants.user_id
      WHERE conversations.id = ?
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [currentUserId, conversationId],
    )
    const currentMember = memberRows[0]

    if (!currentMember) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    const requestedSuccessorId = typeof request.body?.successorUserId === 'string'
      ? request.body.successorUserId.trim()
      : ''

    const [remainingRows] = await connection.execute(
      `SELECT cp.user_id, u.public_id, u.full_name
      FROM conversation_participants cp
      INNER JOIN users u ON u.id = cp.user_id
      WHERE cp.conversation_id = ?
        AND cp.user_id <> ?
        AND cp.left_at IS NULL
      ORDER BY FIELD(cp.role, 'admin', 'moderator', 'member'), cp.joined_at ASC`,
      [conversationId, currentUserId],
    )

    if (currentMember.role === 'owner' && remainingRows[0]) {
      let successor = remainingRows[0]
      if (requestedSuccessorId) {
        const matched = remainingRows.find((row) => String(row.public_id) === requestedSuccessorId)
        if (!matched) {
          await connection.rollback()
          return response.status(422).json({
            code: 'INVALID_SUCCESSOR',
            message: 'Người kế nhiệm quyền trưởng nhóm không hợp lệ hoặc không còn trong nhóm!',
          })
        }
        successor = matched
      }
      await connection.execute(
        `UPDATE conversation_participants
        SET role = 'owner'
        WHERE conversation_id = ? AND user_id = ?`,
        [conversationId, successor.user_id],
      )
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET left_at = CURRENT_TIMESTAMP,
        role = 'member'
      WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )

    if (!remainingRows[0]) {
      await connection.execute(
        `UPDATE conversations
        SET deleted_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
        [conversationId],
      )
      await connection.execute(
        `UPDATE group_invite_tokens
        SET revoked_at = CURRENT_TIMESTAMP
        WHERE conversation_id = ? AND revoked_at IS NULL`,
        [conversationId],
      )
    } else {
      await createSystemMessage(connection, conversationId, currentUserId, `${currentMember.full_name} đã rời nhóm!`)
    }

    await connection.commit()
    await evictUsersFromConversation(conversationId, [currentUserId])
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:members', [currentUserId])

    response.status(204).send()
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function disbandGroupConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const [groupRows] = await connection.execute(
      `SELECT conversations.id, conversations.title, conversation_participants.role
      FROM conversations
      INNER JOIN conversation_participants
        ON conversation_participants.conversation_id = conversations.id
        AND conversation_participants.user_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE conversations.id = ?
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [currentUserId, conversationId],
    )
    const group = groupRows[0]

    if (!group) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (group.role !== 'owner') {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ owner nhóm mới có quyền giải tán!',
      })
    }

    const [participantRows] = await connection.execute(
      `SELECT user_id
      FROM conversation_participants
      WHERE conversation_id = ? AND left_at IS NULL`,
      [conversationId],
    )
    const participantUserIds = participantRows.map((row) => Number(row.user_id))

    await createSystemMessage(
      connection,
      conversationId,
      currentUserId,
      `${group.title || 'Nhóm'} đã bị giải tán bởi ${request.user.full_name || 'Chủ nhóm'}!`,
    )

    await connection.execute(
      `UPDATE conversations
      SET deleted_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [conversationId],
    )

    await connection.execute(
      `UPDATE conversation_participants
      SET left_at = CURRENT_TIMESTAMP
      WHERE conversation_id = ? AND left_at IS NULL`,
      [conversationId],
    )

    await connection.commit()
    await evictUsersFromConversation(conversationId, participantUserIds)
    emitToUsers(participantUserIds, 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'group:disbanded',
      userIds: participantUserIds,
    })

    response.json({
      message: 'Nhóm đã được giải tán!',
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

module.exports = {
  addGroupMember,
  createGroupConversation,
  disbandGroupConversation,
  getConversationMembers,
  leaveGroupConversation,
  removeGroupMember,
  transferGroupOwner,
  updateGroupConversation,
  updateGroupMemberNickname,
  updateGroupMemberRole,
}
