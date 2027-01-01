const { createHmac } = require('crypto')
const { pool } = require('../../config/db')
const {
  emitToConversationExceptUser,
  emitToUsers,
} = require('../../realtime/socket')
const { canManageGroup } = require('../../utils/groupRoles')
const { resolveVerifiedBadge } = require('../../utils/userDto')
const {
  buildUpgradeRequiredPayload,
  getEntitlements,
  resolveEffectiveTier,
} = require('../../services/subscriptions/subscriptionPlans')
const {
  areUsersAcceptedFriends,
  isPrivilegedAccountRole,
} = require('../../utils/adminAccessPolicy')
const { assertSchemaReady } = require('../../services/schemaReadiness.service')
const {
  buildFastSqlFoldedExpr,
  escapeLikePattern,
  foldVietnamese,
  normalizeSearchQuery,
} = require('../../utils/searchNormalization')
const {
  formatCallDateTime,
  formatCallDuration,
  getCallStatusLabel,
} = require('../../utils/callFormatters')
const {
  accentColors,
  formatRelativeTime,
  getConversationLastMessagePreview,
  getPresenceLabel,
  mapAttachment,
} = require('../../services/conversations/conversationFormatters.service')
const {
  clearTypingIndicator,
  hasOtherTypingUsers,
  setTypingIndicator,
} = require('../../services/conversations/typingState.service')
const {
  emitConversationChanged,
  ensureDirectConversationForMessageRequest,
  findActiveParticipant,
  findDirectConversation,
  hasBlockedDirectContact,
  isCurrentlyMuted,
} = require('../../services/conversations/conversationMembership.service')
const { loadConversationSummary } = require('../../services/conversations/messageHydration.service')

async function ensureConversationSchemaOnce() {
  await assertSchemaReady()
}

async function deleteCallHistoryEntry(request, response, next) {
  try {
    await assertSchemaReady()
    const currentUserId = Number(request.user.id)
    const callPublicId = String(request.params.callId || '').trim()
    if (!callPublicId) {
      return response.status(400).json({ message: 'Mã cuộc gọi không hợp lệ' })
    }
    const [rows] = await pool.execute(
      `SELECT call_logs.id
       FROM call_logs
       INNER JOIN conversation_participants cp
         ON cp.conversation_id = call_logs.conversation_id
         AND cp.user_id = ?
         AND cp.left_at IS NULL
       WHERE call_logs.public_id = ?
       LIMIT 1`,
      [currentUserId, callPublicId],
    )
    if (!rows[0]) {
      return response.status(404).json({ message: 'Không tìm thấy bản ghi cuộc gọi' })
    }
    await pool.execute(
      `INSERT INTO call_log_hidden_entries (call_log_id, user_id)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE created_at = created_at`,
      [rows[0].id, currentUserId],
    )
    response.status(204).send()
  } catch (error) {
    next(error)
  }
}

async function clearAllCallHistory(request, response, next) {
  try {
    await assertSchemaReady()
    const currentUserId = Number(request.user.id)
    await pool.execute(
      `INSERT IGNORE INTO call_log_hidden_entries (call_log_id, user_id)
       SELECT call_logs.id, ?
       FROM call_logs
       INNER JOIN conversation_participants cp
         ON cp.conversation_id = call_logs.conversation_id
         AND cp.user_id = ?
         AND cp.left_at IS NULL`,
      [currentUserId, currentUserId],
    )
    response.json({ cleared: true, message: 'Đã xóa toàn bộ lịch sử cuộc gọi của bạn' })
  } catch (error) {
    next(error)
  }
}

async function listConversations(request, response, next) {
  try {
    const currentUserId = request.user.id
    const includeArchived = request.query.archived === 'true'
    const rawLimit = Number(request.query.limit)
    const rawOffset = Number(request.query.offset)
    const limit =
      Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50
    const offset =
      Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0
    const fetchLimit = limit + 1

    await assertSchemaReady()

    const [rawConversationRows] = await pool.execute(
      `SELECT
        conversations.id,
        conversations.public_id,
        conversations.type,
        conversations.title,
        conversations.avatar_url,
        conversations.quick_emoji,
        conversations.backgroundImage,
        conversations.theme_color,
        conversations.require_join_approval,
        conversations.only_admins_can_send,
        last_messages.created_at AS visible_last_message_at,
        participant_settings.archived_at,
        participant_settings.is_pinned,
        participant_settings.is_muted,
        participant_settings.muted_until,
        participant_settings.is_marked_unread,
        participant_settings.is_restricted,
        participant_settings.message_request_status,
        participant_settings.last_read_message_id,
        last_messages.body AS last_message_body,
        last_messages.is_e2ee AS last_message_is_e2ee,
        last_messages.type AS last_message_type,
        last_messages.recalled_at AS last_message_recalled_at,
        last_messages.id AS last_message_id,
        last_message_attachments.mime_type AS last_message_attachment_mime,
        last_messages.sender_id AS last_message_sender_id,
        last_message_sender.full_name AS last_message_sender_name
      FROM conversations
      INNER JOIN conversation_participants AS participant_settings
        ON participant_settings.conversation_id = conversations.id
        AND participant_settings.user_id = ?
        AND participant_settings.left_at IS NULL
        AND participant_settings.hidden_at IS NULL
      LEFT JOIN messages AS last_messages
        ON last_messages.id = (
          SELECT visible_messages.id
          FROM messages AS visible_messages
          LEFT JOIN message_hidden_entries AS hidden_messages
            ON hidden_messages.message_id = visible_messages.id
            AND hidden_messages.user_id = ?
          WHERE visible_messages.conversation_id = conversations.id
            AND visible_messages.deleted_at IS NULL
            AND hidden_messages.id IS NULL
            AND (participant_settings.cleared_at IS NULL OR visible_messages.created_at > participant_settings.cleared_at)
          ORDER BY visible_messages.created_at DESC, visible_messages.id DESC
          LIMIT 1
        )
      LEFT JOIN users AS last_message_sender
        ON last_message_sender.id = last_messages.sender_id
      LEFT JOIN message_attachments AS last_message_attachments
        ON last_message_attachments.id = (
          SELECT message_attachments.id
          FROM message_attachments
          WHERE message_attachments.message_id = last_messages.id
          ORDER BY message_attachments.created_at ASC, message_attachments.id ASC
          LIMIT 1
        )
      WHERE conversations.deleted_at IS NULL
        AND ${includeArchived ? 'participant_settings.archived_at IS NOT NULL' : 'participant_settings.archived_at IS NULL'}
      ORDER BY participant_settings.is_pinned DESC, visible_last_message_at DESC, conversations.updated_at DESC
      LIMIT ${fetchLimit} OFFSET ${offset}`,
      [currentUserId, currentUserId],
    )

    const hasMore = rawConversationRows.length > limit
    const conversationRows = hasMore ? rawConversationRows.slice(0, limit) : rawConversationRows
    const conversationIds = conversationRows.map((row) => row.id)
    let attachmentRows = []
    let unreadRows = []
    let unreadSenderRows = []
    let directPeerRows = []
    let memberCountRows = []

    if (conversationIds.length > 0) {
      const placeholders = conversationIds.map(() => '?').join(',')

      const [
        [batchAttachmentRows],
        [batchUnreadRows],
        [batchUnreadSenderRows],
        [batchDirectPeerRows],
        [batchMemberCountRows],
      ] = await Promise.all([
        pool.execute(
          `SELECT
            messages.conversation_id,
            message_attachments.id,
            message_attachments.message_id,
            message_attachments.original_name,
            message_attachments.mime_type,
            message_attachments.file_size_bytes,
            message_attachments.storage_url,
            message_attachments.view_once,
            message_attachments.viewed_at
          FROM message_attachments
          INNER JOIN messages ON messages.id = message_attachments.message_id
          INNER JOIN conversation_participants AS viewer_cp
            ON viewer_cp.conversation_id = messages.conversation_id
            AND viewer_cp.user_id = ?
          LEFT JOIN message_hidden_entries
            ON message_hidden_entries.message_id = messages.id
            AND message_hidden_entries.user_id = ?
          WHERE messages.conversation_id IN (${placeholders})
            AND messages.deleted_at IS NULL
            AND messages.recalled_at IS NULL
            AND message_hidden_entries.id IS NULL
            AND (viewer_cp.cleared_at IS NULL OR messages.created_at > viewer_cp.cleared_at)
            AND (COALESCE(message_attachments.view_once, 0) = 0 OR message_attachments.viewed_at IS NULL)
          ORDER BY message_attachments.created_at DESC
          LIMIT 120`,
          [currentUserId, currentUserId, ...conversationIds],
        ),
        pool.execute(
          `SELECT
            conversation_participants.conversation_id,
            COUNT(messages.id) AS unread_count
          FROM conversation_participants
          LEFT JOIN messages
            ON messages.conversation_id = conversation_participants.conversation_id
            AND messages.sender_id <> conversation_participants.user_id
            AND messages.deleted_at IS NULL
            AND messages.recalled_at IS NULL
            AND messages.type <> 'system'
            AND (conversation_participants.joined_at IS NULL OR messages.created_at >= conversation_participants.joined_at)
            AND (conversation_participants.cleared_at IS NULL OR messages.created_at > conversation_participants.cleared_at)
            AND (
              conversation_participants.last_read_message_id IS NULL
              OR messages.id > conversation_participants.last_read_message_id
            )
          LEFT JOIN message_hidden_entries
            ON message_hidden_entries.message_id = messages.id
            AND message_hidden_entries.user_id = conversation_participants.user_id
          WHERE conversation_participants.user_id = ?
            AND conversation_participants.conversation_id IN (${placeholders})
            AND (messages.id IS NULL OR message_hidden_entries.id IS NULL)
          GROUP BY conversation_participants.conversation_id`,
          [currentUserId, ...conversationIds],
        ),
        pool.execute(
          `SELECT
            messages.conversation_id,
            users.public_id,
            users.full_name,
            users.avatar_url,
            CASE
              WHEN users.show_activity_status = 1
                AND users.presence = 'online'
                AND users.last_seen_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 MINUTE)
                THEN 'online'
              WHEN users.show_activity_status = 1
                AND users.presence IN ('away', 'busy') THEN users.presence
              ELSE 'offline'
            END AS presence,
            MAX(messages.created_at) AS latest_unread_at
          FROM conversation_participants
          INNER JOIN messages
            ON messages.conversation_id = conversation_participants.conversation_id
            AND messages.sender_id <> conversation_participants.user_id
            AND messages.deleted_at IS NULL
            AND messages.recalled_at IS NULL
            AND messages.type <> 'system'
            AND (conversation_participants.joined_at IS NULL OR messages.created_at >= conversation_participants.joined_at)
            AND (conversation_participants.cleared_at IS NULL OR messages.created_at > conversation_participants.cleared_at)
            AND (
              conversation_participants.last_read_message_id IS NULL
              OR messages.id > conversation_participants.last_read_message_id
            )
          LEFT JOIN message_hidden_entries
            ON message_hidden_entries.message_id = messages.id
            AND message_hidden_entries.user_id = conversation_participants.user_id
          INNER JOIN users ON users.id = messages.sender_id
          WHERE conversation_participants.user_id = ?
            AND conversation_participants.conversation_id IN (${placeholders})
            AND message_hidden_entries.id IS NULL
          GROUP BY
            messages.conversation_id,
            users.public_id,
            users.full_name,
            users.avatar_url,
            users.show_activity_status,
            users.presence,
            users.last_seen_at
          ORDER BY latest_unread_at DESC`,
          [currentUserId, ...conversationIds],
        ),
        pool.execute(
          `SELECT
            peer_cp.conversation_id,
            other_users.id AS direct_user_id,
            other_users.public_id AS direct_public_id,
            other_users.full_name AS direct_name,
            other_users.avatar_url AS direct_avatar_url,
            other_users.role AS direct_user_role,
            other_users.is_verified_badge AS direct_verified_badge,
            other_users.bio AS direct_role,
            other_users.status_message AS direct_status,
            other_users.status_expires_at AS direct_status_expires_at,
            other_users.show_activity_status AS direct_show_activity_status,
            other_users.show_bio AS direct_show_bio,
            other_users.show_status_message AS direct_show_status_message,
            other_users.last_seen_at AS direct_last_seen_at,
            other_users.online_since AS direct_online_since,
            direct_contacts.id AS direct_contact_id,
            direct_contacts.status AS direct_friendship_status,
            direct_contacts.nickname AS direct_nickname,
            CASE
              WHEN other_users.show_activity_status = 1
                AND other_users.presence = 'online'
                AND other_users.last_seen_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 MINUTE)
                THEN 'online'
              WHEN other_users.show_activity_status = 1
                AND other_users.presence IN ('away', 'busy') THEN other_users.presence
              ELSE 'offline'
            END AS direct_presence
          FROM (
            SELECT conversation_id, MIN(user_id) AS user_id
            FROM conversation_participants
            WHERE conversation_id IN (${placeholders})
              AND user_id <> ?
              AND left_at IS NULL
            GROUP BY conversation_id
          ) AS peer_cp
          INNER JOIN users AS other_users ON other_users.id = peer_cp.user_id
          LEFT JOIN contacts AS direct_contacts
            ON direct_contacts.owner_user_id = ?
            AND direct_contacts.contact_user_id = other_users.id`,
          [...conversationIds, currentUserId, currentUserId],
        ),
        pool.execute(
          `SELECT conversation_id, COUNT(*) AS member_count
          FROM conversation_participants
          WHERE conversation_id IN (${placeholders})
            AND left_at IS NULL
          GROUP BY conversation_id`,
          conversationIds,
        ),
      ])

      attachmentRows = batchAttachmentRows
      unreadRows = batchUnreadRows
      unreadSenderRows = batchUnreadSenderRows
      directPeerRows = batchDirectPeerRows
      memberCountRows = batchMemberCountRows
    }

    const directPeerByConversation = new Map(
      directPeerRows.map((peer) => [peer.conversation_id, peer]),
    )
    const memberCountByConversation = new Map(
      memberCountRows.map((entry) => [entry.conversation_id, Number(entry.member_count || 0)]),
    )
    for (const row of conversationRows) {
      const peer = directPeerByConversation.get(row.id)
      if (peer) {
        Object.assign(row, peer)
      }
      row.member_count = memberCountByConversation.get(row.id) || 0
    }

    const attachmentsByConversation = attachmentRows.reduce((result, row) => {
      const key = row.conversation_id
      result[key] = result[key] || []
      result[key].push(mapAttachment(row))
      return result
    }, {})

    const unreadByConversation = unreadRows.reduce((result, row) => {
      result[row.conversation_id] = Number(row.unread_count || 0)
      return result
    }, {})

    const unreadSendersByConversation = unreadSenderRows.reduce((result, row) => {
      const key = row.conversation_id
      result[key] = result[key] || []
      result[key].push({
        id: row.public_id,
        fullName: row.full_name,
        avatarUrl: row.avatar_url,
        presence: row.presence,
      })
      return result
    }, {})

    const conversations = conversationRows.map((row, index) => {
      const isDirect = row.type === 'direct' || row.type === 'secret'
      const name = isDirect ? row.direct_nickname || row.direct_name : row.title
      const avatar = isDirect ? row.direct_avatar_url : row.avatar_url
      const memberCount = Number(row.member_count || 0)
      const lastMessagePreview = getConversationLastMessagePreview(row)
      const directActivityVisible = row.direct_show_activity_status === undefined || Boolean(row.direct_show_activity_status)
      const directBioVisible = row.direct_show_bio === undefined || Boolean(row.direct_show_bio)
      const directStatusExpired = row.direct_status_expires_at && new Date(row.direct_status_expires_at).getTime() <= Date.now()
      const directStatusVisible = !directStatusExpired && (row.direct_show_status_message === undefined || Boolean(row.direct_show_status_message))
      const unreadCount = Math.max(unreadByConversation[row.id] || 0, row.is_marked_unread ? 1 : 0)

      return {
        id: String(row.id),
        publicId: row.public_id,
        type: row.type,
        name: name || 'Hội thoại',
        role: isDirect ? (directBioVisible ? row.direct_role : null) || 'Thành viên' : row.type === 'support' ? 'Nhóm hỗ trợ' : `${memberCount} thành viên`,
        userRole: isDirect ? (row.direct_user_role || 'user') : null,
        isVerifiedBadge: isDirect ? resolveVerifiedBadge(row.direct_verified_badge, row.direct_user_role) : false,
        status: isDirect
          ? (directStatusVisible ? row.direct_status : null) || (directActivityVisible ? getPresenceLabel(row.direct_presence, row.direct_last_seen_at) : 'Ngoại tuyến')
          : row.type === 'support'
            ? 'Đang xử lý hỗ trợ'
            : `${memberCount} thành viên`,
        avatar: avatar || null,
        quickEmoji: row.quick_emoji || '👍',
        backgroundImage: row.backgroundImage || null,
        themeColor: row.theme_color || null,
        requireJoinApproval: row.require_join_approval === undefined || row.require_join_approval === null ? true : Boolean(row.require_join_approval),
        onlyAdminsCanSend: Boolean(row.only_admins_can_send),
        accent: accentColors[index % accentColors.length],
        lastMessage: lastMessagePreview.text,
        lastMessageType: row.last_message_type || null,
        lastMessageByMe: row.last_message_sender_id === currentUserId,
        lastMessageSenderName: row.last_message_sender_name || null,
        lastMessageIsAttachment: lastMessagePreview.isAttachment,
        lastMessageIsE2ee: Boolean(lastMessagePreview.isE2ee),
        lastMessageRecalled: Boolean(lastMessagePreview.isRecalled),
        lastTime: formatRelativeTime(row.visible_last_message_at),
        lastMessageAt: row.visible_last_message_at || null,
        unread: unreadCount,
        markedUnread: Boolean(row.is_marked_unread),
        pinned: Boolean(row.is_pinned),
        muted: isCurrentlyMuted(row.is_muted, row.muted_until),
        mutedUntil: row.muted_until || null,
        restricted: Boolean(row.is_restricted),
        archived: Boolean(row.archived_at),
        messageRequestStatus: row.message_request_status || 'none',
        contactId: row.direct_contact_id ? String(row.direct_contact_id) : null,
        userId: isDirect ? row.direct_user_id : undefined,
        userPublicId: isDirect ? row.direct_public_id || null : null,
        nickname: isDirect ? row.direct_nickname || null : null,
        onlineSince: isDirect && directActivityVisible ? row.direct_online_since || null : null,
        lastSeenAt: isDirect && directActivityVisible ? row.direct_last_seen_at || null : null,
        friendshipStatus: row.direct_friendship_status || null,
        blocked: row.direct_friendship_status === 'blocked',
        presence: isDirect ? row.direct_presence || 'offline' : 'online',
        unreadSenders: unreadSendersByConversation[row.id] || [],
        memberCount,
        messages: [],
        attachments: attachmentsByConversation[row.id] || [],
      }
    })

    response.setHeader('Cache-Control', 'private, no-cache')
    response.json({
      conversations,
      hasMore,
      pagination: {
        limit,
        offset,
        hasMore,
      },
    })
  } catch (error) {
    next(error)
  }
}

async function createOneToOneConversation(request, response, next, conversationType = 'direct') {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const targetPublicId = typeof request.body.userId === 'string' ? request.body.userId : ''

    if (!targetPublicId) {
      return response.status(422).json({
        message: 'Vui lòng chọn người nhận tin nhắn',
      })
    }

    const [userRows] = await connection.execute(
      `SELECT id, role
      FROM users
      WHERE public_id = ?
        AND is_active = 1
        AND deleted_at IS NULL
        AND deactivated_at IS NULL
      LIMIT 1`,
      [targetPublicId],
    )
    const targetUser = userRows[0]

    if (!targetUser) {
      return response.status(404).json({
        message: 'Không tìm thấy người dùng',
      })
    }

    if (targetUser.id === currentUserId) {
      return response.status(422).json({
        message: 'Bạn không thể tự nhắn tin cho chính mình',
      })
    }

    if (isPrivilegedAccountRole(targetUser.role) && !isPrivilegedAccountRole(request.user.role)) {
      const existingDirectId = await findDirectConversation(connection, currentUserId, targetUser.id, conversationType)
      const isAcceptedFriend = existingDirectId ? true : await areUsersAcceptedFriends(connection, currentUserId, targetUser.id)
      if (!isAcceptedFriend) {
        return response.status(403).json({
          message: 'Bạn không có quyền nhắn tin trực tiếp cho tài khoản quản trị viên này',
        })
      }
    }

    await connection.beginTransaction()
    const conversationId = await ensureDirectConversationForMessageRequest(
      connection,
      currentUserId,
      targetUser.id,
      conversationType,
    )
    await connection.commit()

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    emitToUsers([currentUserId, targetUser.id], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: conversationType === 'secret' ? 'conversation:secret' : 'conversation:direct',
      userIds: [currentUserId, targetUser.id],
    })

    response.status(201).json({
      conversation,
    })
  } catch (error) {
    await connection.rollback().catch(() => undefined)

    if (error.statusCode) {
      return response.status(error.statusCode).json({
        message: error.message,
      })
    }

    next(error)
  } finally {
    connection.release()
  }
}

async function createDirectConversation(request, response, next) {
  return createOneToOneConversation(request, response, next, 'direct')
}

async function createSecretConversation(request, response, next) {
  return createOneToOneConversation(request, response, next, 'secret')
}

async function listAllUserCalls(request, response, next) {
  try {
    const currentUserId = Number(request.user.id)
    const rawFilter = String(request.query.filter || 'all').trim().toLowerCase()
    const filter = ['all', 'missed', 'incoming', 'outgoing', 'video', 'audio'].includes(rawFilter)
      ? rawFilter
      : 'all'
    const rawQuery = normalizeSearchQuery(request.query.q)
    const foldedQuery = foldVietnamese(rawQuery)
    const rawLimit = Number(request.query.limit)
    const rawOffset = Number(request.query.offset)
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 50) : 25
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0

    const filters = [
      'cp.user_id = ?',
      'cp.left_at IS NULL',
      'cp.hidden_at IS NULL',
      'c.deleted_at IS NULL',
      'hidden_call.id IS NULL',
      '(cp.cleared_at IS NULL OR call_logs.started_at > cp.cleared_at)',
    ]
    const params = [currentUserId]

    if (filter === 'missed') {
      filters.push(
        "(current_participant.status = 'missed' OR (call_logs.status = 'missed' AND call_logs.started_by <> ?))",
      )
      params.push(currentUserId)
    } else if (filter === 'incoming') {
      filters.push('call_logs.started_by <> ?')
      params.push(currentUserId)
    } else if (filter === 'outgoing') {
      filters.push('call_logs.started_by = ?')
      params.push(currentUserId)
    } else if (filter === 'video') {
      filters.push("call_logs.type = 'video'")
    } else if (filter === 'audio') {
      filters.push("call_logs.type = 'audio'")
    }

    if (foldedQuery) {
      const escaped = `%${escapeLikePattern(foldedQuery)}%`
      const callerExpr = buildFastSqlFoldedExpr('callers.full_name', foldedQuery)
      const titleExpr = buildFastSqlFoldedExpr('c.title', foldedQuery)
      const peerExpr = buildFastSqlFoldedExpr('peer_user.full_name', foldedQuery)
      filters.push(
        `(${callerExpr} LIKE ? ESCAPE '\\\\' OR ${titleExpr} LIKE ? ESCAPE '\\\\' OR ${peerExpr} LIKE ? ESCAPE '\\\\')`,
      )
      params.push(escaped, escaped, escaped)
    }

    const whereSql = filters.join(' AND ')
    const baseFromSql = `
      FROM call_logs
      INNER JOIN conversations AS c ON c.id = call_logs.conversation_id
      INNER JOIN conversation_participants AS cp
        ON cp.conversation_id = c.id
      INNER JOIN users AS callers ON callers.id = call_logs.started_by
      LEFT JOIN call_participants AS current_participant
        ON current_participant.call_log_id = call_logs.id
        AND current_participant.user_id = ?
      LEFT JOIN call_log_hidden_entries AS hidden_call
        ON hidden_call.call_log_id = call_logs.id
        AND hidden_call.user_id = ?
      LEFT JOIN conversation_participants AS peer_cp
        ON peer_cp.conversation_id = c.id
        AND c.type IN ('direct', 'secret')
        AND peer_cp.user_id <> ?
        AND peer_cp.left_at IS NULL
      LEFT JOIN users AS peer_user ON peer_user.id = peer_cp.user_id
    `
    const joinParams = [currentUserId, currentUserId, currentUserId]

    const [[[countRow]], [rows]] = await Promise.all([
      pool.execute(
        `SELECT COUNT(DISTINCT call_logs.id) AS total ${baseFromSql} WHERE ${whereSql}`,
        [...joinParams, ...params],
      ),
      pool.execute(
        `SELECT
          call_logs.public_id,
          call_logs.conversation_id,
          call_logs.started_by,
          call_logs.type,
          call_logs.status,
          call_logs.started_at,
          call_logs.ended_at,
          call_logs.duration_seconds,
          c.type AS conversation_type,
          c.title AS conversation_title,
          c.avatar_url AS conversation_avatar_url,
          MAX(peer_user.full_name) AS peer_name,
          MAX(peer_user.avatar_url) AS peer_avatar_url,
          callers.public_id AS caller_public_id,
          callers.full_name AS caller_name,
          callers.avatar_url AS caller_avatar_url,
          MAX(current_participant.status) AS participant_status
        ${baseFromSql}
        WHERE ${whereSql}
        GROUP BY call_logs.id
        ORDER BY call_logs.started_at DESC, call_logs.id DESC
        LIMIT ${limit} OFFSET ${offset}`,
        [...joinParams, ...params],
      ),
    ])

    const calls = (rows || []).map((row) => {
      const durationSeconds = Number(row.duration_seconds || 0)
      const direction = Number(row.started_by) === currentUserId ? 'outgoing' : 'incoming'
      const isMissed =
        row.participant_status === 'missed' ||
        (row.status === 'missed' && direction === 'incoming')
      const conversationName =
        row.conversation_type === 'group'
          ? row.conversation_title || 'Nhóm chat'
          : row.peer_name || row.caller_name
      const conversationAvatar =
        row.conversation_type === 'group'
          ? row.conversation_avatar_url || null
          : row.peer_avatar_url || row.caller_avatar_url || null

      return {
        id: String(row.public_id),
        conversationId: String(row.conversation_id),
        conversationType: row.conversation_type,
        conversationName,
        conversationAvatar,
        type: row.type,
        status: row.status,
        direction,
        startedAt: row.started_at,
        endedAt: row.ended_at || null,
        durationSeconds,
        time: formatCallDateTime(row.started_at),
        durationLabel: formatCallDuration(durationSeconds),
        statusLabel: getCallStatusLabel(row.status, row.participant_status),
        isMissed,
        caller: {
          id: String(row.caller_public_id),
          userId: Number(row.started_by),
          fullName: row.caller_name,
          avatarUrl: row.caller_avatar_url || null,
        },
      }
    })

    const total = Number(countRow?.total || 0)
    response.json({
      calls,
      total,
      hasMore: offset + calls.length < total,
    })
  } catch (error) {
    next(error)
  }
}

async function listConversationCalls(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    const [rows] = await connection.execute(
      `SELECT
        call_logs.public_id,
        call_logs.started_by,
        call_logs.type,
        call_logs.status,
        call_logs.started_at,
        call_logs.ended_at,
        call_logs.duration_seconds,
        callers.public_id AS caller_public_id,
        callers.full_name AS caller_name,
        callers.avatar_url AS caller_avatar_url,
        current_participant.status AS participant_status
      FROM call_logs
      INNER JOIN users AS callers ON callers.id = call_logs.started_by
      INNER JOIN conversation_participants AS cp_self
        ON cp_self.conversation_id = call_logs.conversation_id
        AND cp_self.user_id = ?
        AND cp_self.left_at IS NULL
      LEFT JOIN call_log_hidden_entries AS hidden_call
        ON hidden_call.call_log_id = call_logs.id
        AND hidden_call.user_id = ?
      LEFT JOIN call_participants AS current_participant
        ON current_participant.call_log_id = call_logs.id
        AND current_participant.user_id = ?
      WHERE call_logs.conversation_id = ?
        AND hidden_call.id IS NULL
        AND (cp_self.cleared_at IS NULL OR call_logs.started_at > cp_self.cleared_at)
      ORDER BY call_logs.started_at DESC, call_logs.id DESC
      LIMIT 30`,
      [currentUserId, currentUserId, currentUserId, conversationId],
    )

    const calls = rows.map((row) => {
      const durationSeconds = Number(row.duration_seconds || 0)
      const direction = row.started_by === currentUserId ? 'outgoing' : 'incoming'
      const isMissed =
        row.participant_status === 'missed' ||
        (row.status === 'missed' && direction === 'incoming')

      return {
        id: String(row.public_id),
        type: row.type,
        status: row.status,
        direction,
        startedAt: row.started_at,
        endedAt: row.ended_at || null,
        durationSeconds,
        time: formatCallDateTime(row.started_at),
        durationLabel: formatCallDuration(durationSeconds),
        statusLabel: getCallStatusLabel(row.status, row.participant_status),
        isMissed,
        caller: {
          id: String(row.caller_public_id),
          userId: Number(row.started_by),
          fullName: row.caller_name,
          avatarUrl: row.caller_avatar_url || null,
        },
      }
    })

    response.json({
      calls,
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function getCallIceServers(request, response) {
  const defaultIceServers = [{ urls: 'stun:stun.l.google.com:19302' }]
  let iceServers = defaultIceServers

  if (process.env.RTC_ICE_SERVERS) {
    try {
      const parsed = JSON.parse(process.env.RTC_ICE_SERVERS)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const valid = parsed.filter((item) => item && typeof item === 'object' && Boolean(item.urls))
        if (valid.length > 0) {
          iceServers = valid
        }
      }
    } catch {
      // ignore malformed RTC_ICE_SERVERS
    }
  } else if (process.env.TURN_URLS) {
    const turnUrls = process.env.TURN_URLS.split(',')
      .map((u) => u.trim())
      .filter(Boolean)
    if (turnUrls.length > 0) {
      const turnSecret = String(process.env.TURN_SECRET || '').trim()
      if (turnSecret) {
        // Ephemeral HMAC-SHA1 TURN REST API credentials (coturn use-auth-secret)
        const ttlSec = Math.max(60, Math.min(86400, Number(process.env.TURN_CREDENTIAL_TTL_SECONDS || 3600)))
        const expiry = Math.floor(Date.now() / 1000) + ttlSec
        const userTag = request?.user?.public_id || request?.user?.id || 'guest'
        const username = `${expiry}:${userTag}`
        const credential = createHmac('sha1', turnSecret).update(username).digest('base64')
        iceServers = [
          ...defaultIceServers,
          {
            urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls,
            username,
            credential,
          },
        ]
      } else {
        iceServers = [
          ...defaultIceServers,
          {
            urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls,
            ...(process.env.TURN_USERNAME ? { username: process.env.TURN_USERNAME } : {}),
            ...(process.env.TURN_CREDENTIAL ? { credential: process.env.TURN_CREDENTIAL } : {}),
          },
        ]
      }
    }
  }

  response.json({ iceServers })
}

async function getActiveConversationCall(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    const [rows] = await connection.execute(
      `SELECT
        call_logs.id,
        call_logs.public_id,
        call_logs.conversation_id,
        call_logs.started_by,
        call_logs.type,
        call_logs.status,
        call_logs.started_at,
        conversations.type AS conversation_type,
        conversations.title AS conversation_title,
        conversations.avatar_url AS conversation_avatar_url,
        users.public_id AS caller_public_id,
        users.full_name AS caller_name,
        users.avatar_url AS caller_avatar_url
      FROM call_logs
      INNER JOIN conversations ON conversations.id = call_logs.conversation_id
      INNER JOIN users ON users.id = call_logs.started_by
      WHERE call_logs.conversation_id = ?
        AND call_logs.status IN ('ringing', 'ongoing')
      ORDER BY call_logs.id DESC
      LIMIT 1`,
      [conversationId],
    )

    const call = rows[0]
    if (!call) {
      return response.json({ activeCall: null })
    }

    const [participantRows] = await connection.execute(
      `SELECT users.id, users.public_id, users.full_name, users.avatar_url
      FROM conversation_participants
      INNER JOIN users ON users.id = conversation_participants.user_id
      WHERE conversation_participants.conversation_id = ?
        AND conversation_participants.left_at IS NULL
        AND users.is_active = 1
        AND users.deleted_at IS NULL`,
      [conversationId],
    )

    const [activeRows] = await connection.execute(
      `SELECT users.id, users.public_id, users.full_name, users.avatar_url
      FROM call_participants
      INNER JOIN users ON users.id = call_participants.user_id
      WHERE call_participants.call_log_id = ?
        AND call_participants.status = 'joined'
        AND users.is_active = 1
        AND users.deleted_at IS NULL`,
      [call.id],
    )

    let conversationName = call.conversation_title || 'Nhóm chat'
    let conversationAvatar = call.conversation_avatar_url || null
    if (call.conversation_type === 'direct' || call.conversation_type === 'secret') {
      const other = participantRows.find((row) => Number(row.id) !== Number(currentUserId))
      conversationName = other?.full_name || 'Hội thoại'
      conversationAvatar = other?.avatar_url || null
    }

    response.json({
      activeCall: {
        callId: String(call.public_id),
        conversationId: String(call.conversation_id),
        conversationName,
        conversationAvatar,
        type: call.type,
        status: call.status,
        startedAt: call.started_at,
        direction: Number(call.started_by) === Number(currentUserId) ? 'outgoing' : 'incoming',
        caller: {
          id: String(call.caller_public_id),
          userId: Number(call.started_by),
          fullName: call.caller_name,
          avatarUrl: call.caller_avatar_url || null,
        },
        participants: participantRows.map((row) => ({
          id: String(row.public_id),
          userId: Number(row.id),
          fullName: row.full_name,
          avatarUrl: row.avatar_url || null,
        })),
        activeParticipants: activeRows.map((row) => ({
          id: String(row.public_id),
          userId: Number(row.id),
          fullName: row.full_name,
          avatarUrl: row.avatar_url || null,
        })),
      },
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function getTypingStatus(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    response.json({
      isTyping: hasOtherTypingUsers(conversationId, currentUserId),
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function updateTypingStatus(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const isTyping = Boolean(request.body.isTyping)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn',
      })
    }

    const [typingPrefRows] = await connection.execute(
      `SELECT show_typing_indicator FROM users WHERE id = ? LIMIT 1`,
      [currentUserId],
    )
    if (typingPrefRows[0]?.show_typing_indicator === 0) {
      clearTypingIndicator(conversationId, currentUserId)
      return response.json({ isTyping: false })
    }

    setTypingIndicator({
      conversationId,
      userId: currentUserId,
      userName: request.user.display_name || request.user.full_name || 'Thành viên',
      isTyping,
    })

    emitToConversationExceptUser(conversationId, currentUserId, 'conversation:typing', {
      conversationId: String(conversationId),
      userId: request.user.public_id || String(currentUserId),
      userNumericId: currentUserId,
      userName: request.user.display_name || request.user.full_name || 'Thành viên',
      isTyping,
    })

    response.json({
      isTyping,
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function updateConversationSettings(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const hasPinned = typeof request.body.pinned === 'boolean'
    const hasMuted = typeof request.body.muted === 'boolean'
    const hasMutedUntil = Object.prototype.hasOwnProperty.call(request.body || {}, 'mutedUntil')
    const hasRestricted = typeof request.body.restricted === 'boolean'
    const hasThemeColor = Object.prototype.hasOwnProperty.call(request.body || {}, 'themeColor')
    const hasRequireJoinApproval = typeof request.body.requireJoinApproval === 'boolean'
    const hasOnlyAdminsCanSend = typeof request.body.onlyAdminsCanSend === 'boolean'

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    if (
      !hasPinned &&
      !hasMuted &&
      !hasMutedUntil &&
      !hasRestricted &&
      !hasThemeColor &&
      !hasRequireJoinApproval &&
      !hasOnlyAdminsCanSend
    ) {
      return response.status(422).json({
        message: 'Cần chọn thiết lập cần cập nhật',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    const [convRows] = await connection.execute(
      `SELECT type FROM conversations WHERE id = ? LIMIT 1`,
      [conversationId],
    )
    const convType = convRows[0]?.type

    if (
      (hasRequireJoinApproval || hasOnlyAdminsCanSend) &&
      (convType !== 'group' || !canManageGroup(participant.role))
    ) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin nhóm mới có quyền thay đổi cài đặt nhóm',
      })
    }

    if (hasThemeColor && convType === 'group' && !canManageGroup(participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin nhóm mới có quyền đổi chủ đề màu',
      })
    }

    const participantUpdates = []
    const participantParams = []

    if (hasPinned) {
      if (request.body.pinned && !participant.is_pinned) {
        const currentTier = resolveEffectiveTier(request.user.plan_tier, request.user.role)
        const maxPinned = getEntitlements(request.user.plan_tier, request.user.role).maxPinnedConversations
        if (maxPinned !== null) {
          // Serialize concurrent pin requests for the same user inside the transaction
          await connection.execute(
            `SELECT id FROM users WHERE id = ? FOR UPDATE`,
            [currentUserId],
          )
          const [[pinCountRow]] = await connection.execute(
            `SELECT COUNT(*) AS cnt
             FROM conversation_participants
             WHERE user_id = ?
               AND left_at IS NULL
               AND is_pinned = 1`,
            [currentUserId],
          )
          if (Number(pinCountRow?.cnt || 0) >= maxPinned) {
            await connection.rollback()
            const requiredTier = currentTier === 'free' ? 'plus' : 'pro'
            return response.status(403).json(
              buildUpgradeRequiredPayload({
                feature: 'pinned_conversations',
                requiredTier,
                currentTier,
                limit: maxPinned,
                message: `Gói hiện tại cho phép ghim tối đa ${maxPinned} hội thoại. Nâng cấp lên gói ${requiredTier === 'pro' ? 'Pro' : 'Plus'} để ghim thêm.`,
              }),
            )
          }
        }
      }
      participantUpdates.push('is_pinned = ?')
      participantParams.push(request.body.pinned ? 1 : 0)
    }

    if (hasMuted || hasMutedUntil) {
      const nextMuted = hasMuted ? request.body.muted : Boolean(request.body.mutedUntil)
      participantUpdates.push('is_muted = ?')
      participantParams.push(nextMuted ? 1 : 0)
      if (!nextMuted) {
        participantUpdates.push('muted_until = NULL')
      } else if (hasMutedUntil) {
        const rawUntil = request.body.mutedUntil
        if (!rawUntil) {
          participantUpdates.push('muted_until = NULL')
        } else {
          const parsedDate = new Date(rawUntil)
          if (Number.isNaN(parsedDate.getTime())) {
            await connection.rollback()
            return response.status(422).json({ message: 'Thời gian tắt thông báo không hợp lệ' })
          }
          participantUpdates.push('muted_until = ?')
          participantParams.push(parsedDate)
        }
      }
    }

    if (hasRestricted) {
      participantUpdates.push('is_restricted = ?')
      participantParams.push(request.body.restricted ? 1 : 0)
      if (request.body.restricted) {
        participantUpdates.push('is_muted = 1')
      }
    }

    if (participantUpdates.length > 0) {
      await connection.execute(
        `UPDATE conversation_participants
        SET ${participantUpdates.join(', ')}
        WHERE conversation_id = ? AND user_id = ?`,
        [...participantParams, conversationId, currentUserId],
      )
    }

    const convUpdates = []
    const convParams = []

    if (hasThemeColor) {
      const rawColor = request.body.themeColor
      if (rawColor === null || rawColor === '') {
        convUpdates.push('theme_color = NULL')
      } else if (typeof rawColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(rawColor.trim())) {
        const currentTier = resolveEffectiveTier(request.user.plan_tier, request.user.role)
        const canCustomTheme = getEntitlements(request.user.plan_tier, request.user.role).customChatTheme
        if (!canCustomTheme) {
          await connection.rollback()
          return response.status(403).json(
            buildUpgradeRequiredPayload({
              feature: 'custom_chat_theme',
              requiredTier: 'pro',
              currentTier,
              limit: null,
              message: 'Tùy chỉnh màu chủ đề cuộc trò chuyện yêu cầu gói Pro',
            }),
          )
        }
        convUpdates.push('theme_color = ?')
        convParams.push(rawColor.trim())
      } else {
        await connection.rollback()
        return response.status(422).json({ message: 'Mã màu chủ đề không hợp lệ' })
      }
    }

    if (hasRequireJoinApproval) {
      convUpdates.push('require_join_approval = ?')
      convParams.push(request.body.requireJoinApproval ? 1 : 0)
    }

    if (hasOnlyAdminsCanSend) {
      convUpdates.push('only_admins_can_send = ?')
      convParams.push(request.body.onlyAdminsCanSend ? 1 : 0)
    }

    if (convUpdates.length > 0) {
      await connection.execute(
        `UPDATE conversations
        SET ${convUpdates.join(', ')}
        WHERE id = ?`,
        [...convParams, conversationId],
      )
    }

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()

    if (convUpdates.length > 0) {
      await emitConversationChanged(connection, conversationId, currentUserId, 'conversation:settings')
    } else {
      emitToUsers([currentUserId], 'conversation:changed', {
        conversationId: String(conversationId),
        actorUserId: String(currentUserId),
        eventType: 'conversation:settings',
      })
    }

    if (hasPinned) {
      emitToUsers([currentUserId], 'user:subscription_updated', {
        reason: 'pinned_usage_changed',
      })
    }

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

async function archiveConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET archived_at = CURRENT_TIMESTAMP,
        is_pinned = 0
      WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()
    emitToUsers([currentUserId], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'conversation:archived',
    })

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

async function hideConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await assertSchemaReady()

    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET hidden_at = CURRENT_TIMESTAMP,
        cleared_at = CURRENT_TIMESTAMP,
        is_pinned = 0,
        is_marked_unread = 0
      WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )

    await connection.commit()

    emitToUsers([currentUserId], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'conversation:hidden',
    })

    response.status(204).end()
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function unarchiveConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET archived_at = NULL
      WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()
    emitToUsers([currentUserId], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'conversation:unarchived',
    })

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


async function updateConversationBackground(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const backgroundImage = request.file ? request.file.cloudinary.url : null
    const isRemoving = request.body.removeBackground === 'true'

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    if (!backgroundImage && !isRemoving) {
      return response.status(422).json({
        message: 'Vui lòng chọn ảnh nền để tải lên',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn',
      })
    }

    const [convTypeRows] = await connection.execute('SELECT type FROM conversations WHERE id = ? LIMIT 1', [conversationId])
    if (convTypeRows[0]?.type === 'group' && !canManageGroup(participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ quản trị viên nhóm mới có quyền thay đổi ảnh nền',
      })
    }

    const newBg = isRemoving ? null : backgroundImage
    await connection.execute('UPDATE conversations SET backgroundImage = ? WHERE id = ?', [newBg, conversationId])

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'background:changed')

    response.json({
      message: isRemoving ? 'Đã xoá ảnh nền hội thoại' : 'Cập nhật ảnh nền thành công',
      conversation
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function updateConversationQuickEmoji(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const emoji = request.body.emoji

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    if (!emoji || typeof emoji !== 'string' || emoji.trim().length === 0 || emoji.trim().length > 20) {
      return response.status(422).json({
        message: 'Thiếu emoji hợp lệ',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn',
      })
    }

    const [convTypeRows] = await connection.execute('SELECT type FROM conversations WHERE id = ? LIMIT 1', [conversationId])
    if (convTypeRows[0]?.type === 'group' && !canManageGroup(participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ quản trị viên nhóm mới có quyền thay đổi emoji nhanh',
      })
    }

    await connection.execute(
      `UPDATE conversations
      SET quick_emoji = ?
      WHERE id = ?`,
      [emoji.trim(), conversationId],
    )

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'quick_emoji:changed')

    response.json({
      message: 'Cập nhật emoji thành công',
      conversation
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function acceptMessageRequest(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({ message: 'Đường dẫn hội thoại không hợp lệ' })
    }
    await connection.beginTransaction()
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy hội thoại' })
    }
    await connection.execute(
      `UPDATE conversation_participants SET message_request_status = 'none', hidden_at = NULL WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )
    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)
    await connection.commit()
    emitToUsers([currentUserId], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'message_request:accepted',
    })
    response.json({ message: 'Đã chấp nhận tin nhắn chờ', conversation })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function declineMessageRequest(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({ message: 'Đường dẫn hội thoại không hợp lệ' })
    }
    await connection.beginTransaction()
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy hội thoại' })
    }
    await connection.execute(
      `UPDATE conversation_participants
       SET message_request_status = 'pending',
         hidden_at = CURRENT_TIMESTAMP,
         cleared_at = CURRENT_TIMESTAMP,
         is_pinned = 0,
         is_marked_unread = 0
       WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )
    await connection.commit()
    emitToUsers([currentUserId], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'message_request:declined',
    })
    response.json({ message: 'Đã từ chối và ẩn tin nhắn chờ' })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function markConversationUnread(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({ message: 'Đường dẫn hội thoại không hợp lệ' })
    }
    await connection.beginTransaction()
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy hội thoại' })
    }
    await connection.execute(
      `UPDATE conversation_participants
       SET is_marked_unread = 1
       WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )
    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)
    await connection.commit()
    emitToUsers([currentUserId], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'conversation:unread',
    })
    response.json({ conversation })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

module.exports = {
  acceptMessageRequest,
  archiveConversation,
  clearAllCallHistory,
  createDirectConversation,
  createSecretConversation,
  declineMessageRequest,
  deleteCallHistoryEntry,
  ensureConversationSchemaOnce,
  getActiveConversationCall,
  getCallIceServers,
  getTypingStatus,
  hideConversation,
  listAllUserCalls,
  listConversationCalls,
  listConversations,
  markConversationUnread,
  unarchiveConversation,
  updateConversationBackground,
  updateConversationQuickEmoji,
  updateConversationSettings,
  updateTypingStatus,
}
