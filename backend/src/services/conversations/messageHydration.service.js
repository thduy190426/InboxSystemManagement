const { pool } = require('../../config/db')
const { assertSchemaReady } = require('../schemaReadiness.service')
const {
  accentColors,
  formatRelativeTime,
  getConversationLastMessagePreview,
  getPresenceLabel,
  mapAttachment,
  mapMessage,
} = require('./conversationFormatters.service')
const { isCurrentlyMuted } = require('./conversationMembership.service')
const { resolveVerifiedBadge } = require('../../utils/userDto')

async function loadConversationMessages(
  connection,
  conversationId,
  currentUserId,
  options = {},
) {
  await assertSchemaReady()
  const requestedLimit = Number(options.limit)
  const limit =
    Number.isInteger(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, 100)
      : 40
  const targetMessageId = Number(options.messageId)
  const hasTargetMessageId = Number.isInteger(targetMessageId) && targetMessageId > 0
  const targetMessageIds = Array.isArray(options.messageIds)
    ? [...new Set(options.messageIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))]
    : []
  const hasTargetMessageIds = !hasTargetMessageId && targetMessageIds.length > 0
  if (Array.isArray(options.messageIds) && !hasTargetMessageId && targetMessageIds.length === 0) {
    return {
      messages: [],
      hasMore: false,
      nextCursor: null,
    }
  }
  const aroundMessageId = Number(options.aroundMessageId)
  const hasAroundMessageId = Number.isInteger(aroundMessageId) && aroundMessageId > 0
  const beforeMessageId = Number(options.beforeMessageId)
  let beforeCreatedAt = null
  let aroundCreatedAt = null

  if (!hasTargetMessageId && hasAroundMessageId) {
    const [targetRows] = await connection.execute(
      `SELECT id, created_at
      FROM messages
      WHERE id = ?
        AND conversation_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
      [aroundMessageId, conversationId],
    )

    if (!targetRows[0]) {
      return {
        messages: [],
        hasMore: false,
        nextCursor: null,
      }
    }

    aroundCreatedAt = targetRows[0].created_at
  }

  if (!hasTargetMessageId && !hasAroundMessageId && Number.isInteger(beforeMessageId) && beforeMessageId > 0) {
    const [cursorRows] = await connection.execute(
      `SELECT id, created_at
      FROM messages
      WHERE id = ?
        AND conversation_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
      [beforeMessageId, conversationId],
    )

    if (!cursorRows[0]) {
      return {
        messages: [],
        hasMore: false,
        nextCursor: null,
      }
    }

    beforeCreatedAt = cursorRows[0].created_at
  }

  const halfAroundLimit = Math.max(10, Math.floor(limit / 2))
  const olderAroundLimit = limit - halfAroundLimit + 1
  const messageFilterClause = hasTargetMessageId
    ? 'AND messages.id = ?'
    : hasTargetMessageIds
      ? `AND messages.id IN (${targetMessageIds.map(() => '?').join(', ')})`
      : hasAroundMessageId
        ? `AND (
          messages.created_at < ?
          OR (messages.created_at = ? AND messages.id <= ?)
        )`
      : beforeCreatedAt
        ? `AND (
          messages.created_at < ?
          OR (messages.created_at = ? AND messages.id < ?)
        )`
        : ''
  const messageFilterParams = hasTargetMessageId
    ? [targetMessageId]
    : hasTargetMessageIds
      ? targetMessageIds
      : hasAroundMessageId
        ? [aroundCreatedAt, aroundCreatedAt, aroundMessageId]
      : beforeCreatedAt
        ? [beforeCreatedAt, beforeCreatedAt, beforeMessageId]
        : []
  const messageQueryParams = [
    currentUserId,
    currentUserId,
    conversationId,
    ...messageFilterParams,
  ]
  const queryLimit = hasTargetMessageId
    ? 1
    : hasTargetMessageIds
      ? targetMessageIds.length
      : hasAroundMessageId
        ? olderAroundLimit
        : limit + 1

  // Paginate clean message rows without 1:N joins (receipts/pins) to avoid Cartesian blowup and TEXT GROUP BY temp tables.
  const baseSelectSql = `SELECT
      messages.id,
      messages.parent_message_id,
      messages.sender_id,
      messages.type,
      messages.body,
      messages.metadata,
      messages.is_e2ee,
      messages.e2ee_type,
      messages.status,
      messages.edited_at,
      messages.recalled_at,
      messages.created_at,
      messages.updated_at,
      users.full_name AS sender_name,
      users.avatar_url AS sender_avatar_url,
      users.role AS sender_role,
      users.is_verified_badge AS sender_verified_badge,
      parent_messages.sender_id AS parent_sender_id,
      parent_messages.type AS parent_type,
      parent_messages.body AS parent_body,
      parent_messages.is_e2ee AS parent_is_e2ee,
      parent_messages.deleted_at AS parent_deleted_at,
      parent_messages.recalled_at AS parent_recalled_at,
      parent_users.full_name AS parent_sender_name
    FROM messages
    INNER JOIN users ON users.id = messages.sender_id
    LEFT JOIN conversation_participants AS viewer_participant
      ON viewer_participant.conversation_id = messages.conversation_id
      AND viewer_participant.user_id = ?
    LEFT JOIN messages AS parent_messages
      ON parent_messages.id = messages.parent_message_id
      AND parent_messages.conversation_id = messages.conversation_id
    LEFT JOIN users AS parent_users ON parent_users.id = parent_messages.sender_id
    LEFT JOIN message_hidden_entries
      ON message_hidden_entries.message_id = messages.id
      AND message_hidden_entries.user_id = ?`

  const [messageRows] = await connection.execute(
    `${baseSelectSql}
    WHERE messages.conversation_id = ?
      AND messages.deleted_at IS NULL
      AND message_hidden_entries.id IS NULL
      AND (viewer_participant.cleared_at IS NULL OR messages.created_at > viewer_participant.cleared_at)
      ${messageFilterClause}
    ORDER BY messages.created_at DESC, messages.id DESC
    LIMIT ${queryLimit}`,
    messageQueryParams,
  )

  let hasMore = false
  let visibleMessageRows = []

  if (hasAroundMessageId) {
    hasMore = messageRows.length > limit - halfAroundLimit
    const olderRows = hasMore ? messageRows.slice(0, limit - halfAroundLimit) : messageRows
    olderRows.reverse()
    const [newerRows] = await connection.execute(
      `${baseSelectSql}
      WHERE messages.conversation_id = ?
        AND messages.deleted_at IS NULL
        AND message_hidden_entries.id IS NULL
        AND (viewer_participant.cleared_at IS NULL OR messages.created_at > viewer_participant.cleared_at)
        AND (
          messages.created_at > ?
          OR (messages.created_at = ? AND messages.id > ?)
        )
      ORDER BY messages.created_at ASC, messages.id ASC
      LIMIT ${halfAroundLimit}`,
      [currentUserId, currentUserId, conversationId, aroundCreatedAt, aroundCreatedAt, aroundMessageId],
    )
    visibleMessageRows = [...olderRows, ...newerRows]
  } else {
    hasMore = !hasTargetMessageId && !hasTargetMessageIds && messageRows.length > limit
    visibleMessageRows = hasMore ? messageRows.slice(0, limit) : messageRows
    visibleMessageRows.reverse()
  }

  const allVisibleMessageIds = visibleMessageRows.map((row) => row.id)
  if (allVisibleMessageIds.length > 0) {
    const allPlaceholders = allVisibleMessageIds.map(() => '?').join(',')
    const [[receiptSummaryRows], [pinSummaryRows]] = await Promise.all([
      connection.execute(
        `SELECT
          mr.message_id,
          MAX(mr.delivered_at) AS latest_delivered_at,
          MAX(
            CASE
              WHEN COALESCE(ru.show_read_receipts, 1) = 1 THEN mr.read_at
              ELSE NULL
            END
          ) AS latest_read_at
        FROM message_receipts mr
        INNER JOIN messages m ON m.id = mr.message_id
        LEFT JOIN users ru ON ru.id = mr.user_id
        WHERE mr.message_id IN (${allPlaceholders})
          AND mr.user_id <> m.sender_id
        GROUP BY mr.message_id`,
        allVisibleMessageIds,
      ),
      connection.execute(
        `SELECT
          mp.message_id,
          MIN(mp.created_at) AS pinned_at,
          MAX(COALESCE(NULLIF(pu.display_name, ''), pu.full_name)) AS pinned_by_name
        FROM message_pins mp
        LEFT JOIN users pu ON pu.id = mp.user_id
        WHERE mp.message_id IN (${allPlaceholders})
          AND (mp.conversation_id = ? OR mp.conversation_id IS NULL)
        GROUP BY mp.message_id`,
        [...allVisibleMessageIds, conversationId],
      ),
    ])

    const receiptByMessageId = new Map(receiptSummaryRows.map((r) => [Number(r.message_id), r]))
    const pinByMessageId = new Map(pinSummaryRows.map((r) => [Number(r.message_id), r]))
    for (const row of visibleMessageRows) {
      const receipt = receiptByMessageId.get(Number(row.id))
      const pin = pinByMessageId.get(Number(row.id))
      row.latest_delivered_at = receipt?.latest_delivered_at ?? null
      row.latest_read_at = receipt?.latest_read_at ?? null
      row.pinned_at = pin?.pinned_at ?? null
      row.pinned_by_name = pin?.pinned_by_name ?? null
    }
  }

  const messageIds = visibleMessageRows
    .filter((row) => !row.recalled_at)
    .map((row) => row.id)
  let attachmentRows = []
  let reactionRows = []
  let mentionRows = []
  let commentCountRows = []
  let reportedByMeRows = []

  if (messageIds.length > 0) {
    const placeholders = messageIds.map(() => '?').join(',')

    const [[attRes], [reactRes], [mentionRes], [commentCountRes], [reportRes]] = await Promise.all([
      pool.execute(
        `SELECT
          id,
          message_id,
          original_name,
          mime_type,
          file_size_bytes,
          storage_url,
          view_once,
          viewed_at
        FROM message_attachments
        WHERE message_id IN (${placeholders})
        ORDER BY created_at ASC`,
        messageIds,
      ),
      pool.execute(
        `SELECT
          mr.message_id,
          mr.emoji,
          mr.user_id,
          u.public_id AS user_public_id,
          COALESCE(NULLIF(u.display_name, ''), u.full_name) AS user_name,
          u.avatar_url AS user_avatar_url
        FROM message_reactions mr
        INNER JOIN users u ON u.id = mr.user_id
        WHERE mr.message_id IN (${placeholders})
        ORDER BY mr.created_at ASC`,
        messageIds,
      ),
      pool.execute(
        `SELECT
          notifications.message_id,
          users.public_id,
          users.full_name,
          users.handle,
          users.avatar_url
        FROM notifications
        INNER JOIN users ON users.id = notifications.user_id
        WHERE notifications.type = 'mention'
          AND notifications.message_id IN (${placeholders})
        ORDER BY users.full_name ASC`,
        messageIds,
      ),
      pool.execute(
        `SELECT
          message_id,
          COUNT(*) AS comment_count
        FROM message_comments
        WHERE message_id IN (${placeholders})
          AND deleted_at IS NULL
        GROUP BY message_id`,
        messageIds,
      ),
      pool.execute(
        `SELECT message_id
        FROM message_reports
        WHERE reporter_id = ?
          AND message_id IN (${placeholders})`,
        [currentUserId, ...messageIds],
      ),
    ])
    attachmentRows = attRes
    reactionRows = reactRes
    mentionRows = mentionRes
    commentCountRows = commentCountRes
    reportedByMeRows = reportRes
  }

  const attachmentsByMessage = attachmentRows.reduce((result, row) => {
    result[row.message_id] = result[row.message_id] || []
    const mapped = mapAttachment(row)
    const isViewOnce = Boolean(row.view_once)
    const isViewed = Boolean(row.viewed_at)
    result[row.message_id].push({
      ...mapped,
      id: row.id ? String(row.id) : undefined,
      messageId: row.message_id ? String(row.message_id) : undefined,
      viewOnce: isViewOnce,
      viewedAt: row.viewed_at || null,
      url: isViewOnce && isViewed ? '' : mapped.url,
    })
    return result
  }, {})

  const reactionsByMessage = reactionRows.reduce((result, row) => {
    const list = (result[row.message_id] = result[row.message_id] || [])
    let bucket = list.find((item) => item.emoji === row.emoji)
    if (!bucket) {
      bucket = {
        emoji: row.emoji,
        count: 0,
        reactedByMe: false,
        reactors: [],
      }
      list.push(bucket)
    }
    bucket.count += 1
    if (Number(row.user_id) === Number(currentUserId)) {
      bucket.reactedByMe = true
    }
    bucket.reactors.push({
      id: String(row.user_public_id),
      fullName: row.user_name,
      avatarUrl: row.user_avatar_url || null,
    })
    return result
  }, {})

  const mentionsByMessage = mentionRows.reduce((result, row) => {
    result[row.message_id] = result[row.message_id] || []
    result[row.message_id].push({
      id: row.public_id,
      fullName: row.full_name,
      handle: row.handle,
      avatarUrl: row.avatar_url,
    })
    return result
  }, {})

  const pollsByMessage = {}
  const pollMessageIds = visibleMessageRows
    .filter((row) => row.type === 'poll' && !row.recalled_at)
    .map((row) => row.id)

  if (pollMessageIds.length > 0) {
    await assertSchemaReady()
    const pollPlaceholders = pollMessageIds.map(() => '?').join(', ')
    const [pollRows] = await connection.execute(
      `SELECT id, message_id, question, allow_multiple, is_closed
       FROM message_polls
       WHERE message_id IN (${pollPlaceholders})`,
      pollMessageIds,
    )
    const pollIds = pollRows.map((p) => p.id)
    let optionRows = []
    let voteRows = []
    if (pollIds.length > 0) {
      const optPlaceholders = pollIds.map(() => '?').join(', ')
      ;[optionRows] = await connection.execute(
        `SELECT id, poll_id, option_text, position
         FROM message_poll_options
         WHERE poll_id IN (${optPlaceholders})
         ORDER BY position ASC, id ASC`,
        pollIds,
      )
      ;[voteRows] = await connection.execute(
        `SELECT v.option_id, u.public_id AS voter_public_id
         FROM message_poll_votes v
         INNER JOIN message_poll_options o ON o.id = v.option_id
         INNER JOIN users u ON u.id = v.user_id
         WHERE o.poll_id IN (${optPlaceholders})`,
        pollIds,
      )
    }

    const votersByOption = voteRows.reduce((acc, row) => {
      acc[row.option_id] = acc[row.option_id] || []
      acc[row.option_id].push(String(row.voter_public_id))
      return acc
    }, {})

    for (const pollRow of pollRows) {
      const opts = optionRows
        .filter((o) => Number(o.poll_id) === Number(pollRow.id))
        .map((o) => ({
          id: String(o.id),
          text: o.option_text,
          voterIds: votersByOption[o.id] || [],
        }))
      const uniqueVoters = new Set(opts.flatMap((o) => o.voterIds))
      pollsByMessage[pollRow.message_id] = {
        id: String(pollRow.id),
        question: pollRow.question,
        options: opts,
        allowMultipleAnswers: Boolean(pollRow.allow_multiple),
        isAnonymous: false,
        hideResultsUntilEnd: false,
        isClosed: Boolean(pollRow.is_closed),
        totalVotes: uniqueVoters.size,
      }
    }
  }

  const commentCountByMessage = commentCountRows.reduce((result, row) => {
    result[row.message_id] = Number(row.comment_count || 0)
    return result
  }, {})

  const reportedMessageIdSet = new Set(reportedByMeRows.map((row) => Number(row.message_id)))

  const messages = visibleMessageRows.map((row) => {
    const mapped = mapMessage(
      row,
      currentUserId,
      attachmentsByMessage,
      reactionsByMessage,
      mentionsByMessage,
      commentCountByMessage,
      reportedMessageIdSet,
    )
    if (!row.recalled_at && pollsByMessage[row.id]) {
      mapped.poll = pollsByMessage[row.id]
    }
    return mapped
  })

  return {
    messages,
    hasMore,
    nextCursor: hasMore && messages.length > 0 ? messages[0].id : null,
  }
}

async function touchDeliveredReceipts(connection, conversationId, currentUserId) {
  const [result] = await connection.execute(
    `INSERT INTO message_receipts (message_id, user_id, delivered_at)
    SELECT messages.id, ?, CURRENT_TIMESTAMP
    FROM messages
    INNER JOIN conversation_participants AS cp_self
      ON cp_self.conversation_id = messages.conversation_id
      AND cp_self.user_id = ?
      AND cp_self.left_at IS NULL
    LEFT JOIN message_receipts AS existing_receipts
      ON existing_receipts.message_id = messages.id
      AND existing_receipts.user_id = ?
    WHERE messages.conversation_id = ?
      AND messages.sender_id <> ?
      AND messages.deleted_at IS NULL
      AND messages.id > COALESCE(cp_self.last_read_message_id, 0)
      AND messages.created_at >= cp_self.joined_at
      AND (existing_receipts.delivered_at IS NULL OR existing_receipts.id IS NULL)
    ON DUPLICATE KEY UPDATE
      delivered_at = COALESCE(message_receipts.delivered_at, VALUES(delivered_at))`,
    [currentUserId, currentUserId, currentUserId, conversationId, currentUserId],
  )
  return Number(result?.affectedRows || 0)
}

async function loadConversationSummary(connection, conversationId, currentUserId) {
  await assertSchemaReady()

  const [conversationRows] = await connection.execute(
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
      last_message_attachments.mime_type AS last_message_attachment_mime,
      last_messages.sender_id AS last_message_sender_id,
      last_message_sender.full_name AS last_message_sender_name,
      other_users.id AS direct_user_id,
      other_users.public_id AS direct_public_id,
      other_users.full_name AS direct_name,
      other_users.avatar_url AS direct_avatar_url,
      other_users.role AS direct_user_role,
      other_users.is_verified_badge AS direct_verified_badge,
      other_users.bio AS direct_role,
      other_users.show_bio AS direct_show_bio,
      other_users.status_message AS direct_status,
      other_users.show_status_message AS direct_show_status_message,
      other_users.status_expires_at AS direct_status_expires_at,
      other_users.show_activity_status AS direct_show_activity_status,
      other_users.last_seen_at AS direct_last_seen_at,
      other_users.online_since AS direct_online_since,
      direct_contacts.id AS direct_contact_id,
      direct_contacts.status AS direct_friendship_status,
      direct_contacts.nickname AS direct_nickname,
      member_counts.member_count,
      (
        SELECT COUNT(unread_msgs.id)
        FROM messages AS unread_msgs
        LEFT JOIN message_hidden_entries AS unread_hidden
          ON unread_hidden.message_id = unread_msgs.id
          AND unread_hidden.user_id = participant_settings.user_id
        WHERE unread_msgs.conversation_id = conversations.id
          AND unread_msgs.sender_id <> participant_settings.user_id
          AND unread_msgs.deleted_at IS NULL
          AND unread_msgs.recalled_at IS NULL
          AND unread_msgs.type <> 'system'
          AND unread_hidden.id IS NULL
          AND (participant_settings.joined_at IS NULL OR unread_msgs.created_at >= participant_settings.joined_at)
          AND (participant_settings.cleared_at IS NULL OR unread_msgs.created_at > participant_settings.cleared_at)
          AND (
            participant_settings.last_read_message_id IS NULL
            OR unread_msgs.id > participant_settings.last_read_message_id
          )
      ) AS unread_count,
      CASE
        WHEN other_users.show_activity_status = 1
          AND other_users.presence = 'online'
          AND other_users.last_seen_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 MINUTE)
          THEN 'online'
        WHEN other_users.show_activity_status = 1
          AND other_users.presence IN ('away', 'busy') THEN other_users.presence
        ELSE 'offline'
      END AS direct_presence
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
    LEFT JOIN (
      SELECT
        conversation_id,
        MIN(user_id) AS user_id
      FROM conversation_participants
      WHERE user_id <> ?
        AND left_at IS NULL
      GROUP BY conversation_id
    ) AS other_participants
      ON other_participants.conversation_id = conversations.id
    LEFT JOIN users AS other_users
      ON other_users.id = other_participants.user_id
    LEFT JOIN contacts AS direct_contacts
      ON direct_contacts.owner_user_id = ?
      AND direct_contacts.contact_user_id = other_users.id
    LEFT JOIN (
      SELECT conversation_id, COUNT(*) AS member_count
      FROM conversation_participants
      WHERE left_at IS NULL
      GROUP BY conversation_id
    ) AS member_counts
      ON member_counts.conversation_id = conversations.id
    WHERE conversations.id = ?
      AND conversations.deleted_at IS NULL
    LIMIT 1`,
    [currentUserId, currentUserId, currentUserId, currentUserId, conversationId],
  )

  const row = conversationRows[0]

  if (!row) {
    return null
  }

  const isDirect = row.type === 'direct' || row.type === 'secret'
  const name = isDirect ? row.direct_nickname || row.direct_name : row.title
  const avatar = isDirect ? row.direct_avatar_url : row.avatar_url
  const memberCount = Number(row.member_count || 0)
  const lastMessagePreview = getConversationLastMessagePreview(row)
  const directActivityVisible = row.direct_show_activity_status === undefined || Boolean(row.direct_show_activity_status)
  const directBioVisible = row.direct_show_bio === undefined || Boolean(row.direct_show_bio)
  const directStatusExpired = row.direct_status_expires_at && new Date(row.direct_status_expires_at).getTime() <= Date.now()
  const directStatusVisible = !directStatusExpired && (row.direct_show_status_message === undefined || Boolean(row.direct_show_status_message))
  const computedUnread = Math.max(Number(row.unread_count || 0), row.is_marked_unread ? 1 : 0)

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
    accent: accentColors[0],
    lastMessage: lastMessagePreview.text,
    lastMessageType: row.last_message_type || null,
    lastMessageByMe: row.last_message_sender_id === currentUserId,
    lastMessageSenderName: row.last_message_sender_name || null,
    lastMessageIsAttachment: lastMessagePreview.isAttachment,
    lastMessageIsE2ee: Boolean(lastMessagePreview.isE2ee),
    lastMessageRecalled: Boolean(lastMessagePreview.isRecalled),
    lastTime: formatRelativeTime(row.visible_last_message_at),
    lastMessageAt: row.visible_last_message_at || null,
    unread: computedUnread,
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
    memberCount,
    messages: [],
    attachments: [],
  }
}

async function loadConversationPinnedMessages(connection, conversationId, currentUserId) {
  await assertSchemaReady()

  const [pinRows] = await connection.execute(
    `SELECT
      message_pins.message_id,
      MAX(message_pins.created_at) AS latest_pinned_at
    FROM message_pins
    INNER JOIN messages
      ON messages.id = message_pins.message_id
      AND messages.conversation_id = ?
      AND messages.deleted_at IS NULL
      AND messages.recalled_at IS NULL
    LEFT JOIN conversation_participants AS viewer_participant
      ON viewer_participant.conversation_id = messages.conversation_id
      AND viewer_participant.user_id = ?
    LEFT JOIN message_hidden_entries
      ON message_hidden_entries.message_id = messages.id
      AND message_hidden_entries.user_id = ?
    WHERE (message_pins.conversation_id = ? OR message_pins.conversation_id IS NULL)
      AND message_hidden_entries.id IS NULL
      AND (viewer_participant.cleared_at IS NULL OR messages.created_at > viewer_participant.cleared_at)
    GROUP BY message_pins.message_id
    ORDER BY latest_pinned_at DESC, message_pins.message_id DESC`,
    [conversationId, currentUserId, currentUserId, conversationId],
  )

  const messageIds = pinRows.map((row) => Number(row.message_id)).filter((id) => Number.isInteger(id) && id > 0)
  if (messageIds.length === 0) {
    return []
  }

  const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, {
    messageIds,
  })
  const orderMap = new Map(messageIds.map((id, idx) => [String(id), idx]))
  return messages
    .filter((msg) => msg.isPinned)
    .sort((a, b) => (orderMap.get(a.id) ?? 9999) - (orderMap.get(b.id) ?? 9999))
}

module.exports = {
  loadConversationMessages,
  loadConversationPinnedMessages,
  loadConversationSummary,
  touchDeliveredReceipts,
}
