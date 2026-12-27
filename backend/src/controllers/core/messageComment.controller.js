const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const { emitToUsers } = require('../../realtime/socket')
const { applyTextModeration } = require('../../services/platformSettings.service')
const schemaReadiness = require('../../services/schemaReadiness.service')
const {
  findActiveParticipant,
  hasBlockedDirectContact,
  hasUnavailableDirectPeer,
  isGroupSendRestricted,
} = require('../../services/conversations/conversationMembership.service')
const { canManageGroup } = require('../../utils/groupRoles')
const logger = require('../../utils/logger')

const ROOT_DEFAULT_LIMIT = 10
const REPLY_DEFAULT_LIMIT = 5
const MAX_PAGE_LIMIT = 50
const MAX_COMMENT_LENGTH = 500
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function parsePositiveInt(value) {
  const num = Number(value)
  return Number.isInteger(num) && num > 0 ? num : null
}

function parsePageLimit(value, fallback) {
  const num = Number(value)
  if (!Number.isInteger(num) || num <= 0) return fallback
  return Math.min(num, MAX_PAGE_LIMIT)
}

function isValidCommentId(value) {
  return typeof value === 'string' && UUID_RE.test(value.trim())
}

function isAdminRole(role) {
  return role === 'admin' || role === 'owner'
}

function mapCommentRow(row, context) {
  const {
    currentUserId,
    messageSenderId,
    canModerateConversation,
    likesByComment = {},
    directRepliesByComment = {},
  } = context
  const likeInfo = likesByComment[row.id] || { count: 0, likedByMe: false }
  const authorName = row.author_display_name || row.author_full_name || 'Người dùng'
  const replyToName = row.reply_to_display_name || row.reply_to_full_name || null

  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    messageId: String(row.message_id),
    parentCommentId: row.parent_comment_id ? String(row.parent_comment_id) : null,
    rootCommentId: row.root_comment_id ? String(row.root_comment_id) : null,
    depth: Number(row.depth || 0),
    content: row.content || '',
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
    editedAt: row.edited_at ? new Date(row.edited_at).toISOString() : null,
    author: {
      id: String(row.author_public_id),
      fullName: row.author_full_name || authorName,
      displayName: authorName,
      handle: row.author_handle || null,
      avatarUrl: row.author_avatar_url || null,
      isMessageAuthor: Number(row.user_id) === Number(messageSenderId),
    },
    replyTo: row.reply_to_user_public_id
      ? {
          id: String(row.reply_to_user_public_id),
          fullName: replyToName || row.reply_to_full_name || '',
          handle: row.reply_to_handle || null,
        }
      : null,
    likesCount: Number(likeInfo.count || 0),
    likedByMe: Boolean(likeInfo.likedByMe),
    directReplyCount: Number(directRepliesByComment[row.id] || 0),
    canEdit: Number(row.user_id) === Number(currentUserId),
    canDelete: Number(row.user_id) === Number(currentUserId) || Boolean(canModerateConversation),
  }
}

async function assertReadableMessageContext(
  connection,
  conversationId,
  messageId,
  currentUserId,
  options = {},
) {
  const { requireWritable = false } = options
  const participant = await findActiveParticipant(connection, conversationId, currentUserId)
  if (!participant) {
    return { ok: false, status: 404, code: 'CONVERSATION_NOT_FOUND', message: 'Không tìm thấy hội thoại!' }
  }

  const [rows] = await connection.execute(
    `SELECT
        m.id,
        m.conversation_id,
        m.sender_id,
        m.type,
        m.is_e2ee,
        m.recalled_at,
        m.created_at,
        c.type AS conversation_type,
        cp.cleared_at,
        mhe.id AS hidden_entry_id
     FROM messages m
     INNER JOIN conversations c ON c.id = m.conversation_id
     INNER JOIN conversation_participants cp
       ON cp.conversation_id = m.conversation_id
      AND cp.user_id = ?
      AND cp.left_at IS NULL
     LEFT JOIN message_hidden_entries mhe
       ON mhe.message_id = m.id
      AND mhe.user_id = ?
     WHERE m.id = ?
       AND m.conversation_id = ?
       AND m.deleted_at IS NULL
     LIMIT 1`,
    [currentUserId, currentUserId, messageId, conversationId],
  )
  const message = rows[0]
  if (!message || message.hidden_entry_id) {
    return { ok: false, status: 404, code: 'MESSAGE_NOT_FOUND', message: 'Không tìm thấy tin nhắn!' }
  }
  if (message.cleared_at && new Date(message.created_at).getTime() <= new Date(message.cleared_at).getTime()) {
    return { ok: false, status: 404, code: 'MESSAGE_NOT_FOUND', message: 'Không tìm thấy tin nhắn!' }
  }
  if (message.type === 'system') {
    return { ok: false, status: 422, code: 'SYSTEM_MESSAGE_UNSUPPORTED', message: 'Không thể bình luận tin nhắn hệ thống!' }
  }
  if (message.recalled_at) {
    return { ok: false, status: 409, code: 'MESSAGE_RECALLED', message: 'Tin nhắn đã được thu hồi!' }
  }
  if (Boolean(message.is_e2ee) || message.conversation_type === 'secret') {
    return { ok: false, status: 422, code: 'E2EE_COMMENTS_UNSUPPORTED', message: 'Không hỗ trợ bình luận cho tin nhắn mã hóa đầu cuối!' }
  }

  if (requireWritable) {
    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      return { ok: false, status: 403, code: 'CONVERSATION_BLOCKED', message: 'Hội thoại đã bị chặn!' }
    }
    if (await hasUnavailableDirectPeer(connection, conversationId, currentUserId)) {
      return { ok: false, status: 403, code: 'PEER_UNAVAILABLE', message: 'Người dùng hiện không khả dụng!' }
    }
    if (await isGroupSendRestricted(connection, conversationId, participant.role)) {
      return {
        ok: false,
        status: 403,
        code: 'ONLY_ADMINS_CAN_SEND',
        message: 'Chỉ quản trị viên nhóm mới có thể gửi hoặc chỉnh sửa bình luận lúc này!',
      }
    }
  }

  return { ok: true, participant, message }
}

async function getConversationParticipantUserIds(connection, conversationId, actorUserId) {
  const [rows] = await connection.execute(
    `SELECT cp.user_id, u.public_id
     FROM conversation_participants cp
     INNER JOIN users u ON u.id = cp.user_id
     WHERE cp.conversation_id = ? AND cp.left_at IS NULL`,
    [conversationId],
  )
  let actorPublicId = rows.find((r) => Number(r.user_id) === Number(actorUserId))?.public_id || null
  if (!actorPublicId && actorUserId) {
    const [actorRows] = await connection.execute('SELECT public_id FROM users WHERE id = ? LIMIT 1', [actorUserId])
    actorPublicId = actorRows[0]?.public_id || null
  }
  return {
    userIds: [...new Set(rows.map((r) => Number(r.user_id)).filter(Boolean))],
    actorPublicId: actorPublicId ? String(actorPublicId) : null,
  }
}

async function countMessageComments(connection, messageId) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS total
     FROM message_comments
     WHERE message_id = ? AND deleted_at IS NULL`,
    [messageId],
  )
  return Number(rows[0]?.total || 0)
}

async function countDirectReplies(connection, parentCommentId) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS total
     FROM message_comments
     WHERE parent_comment_id = ? AND deleted_at IS NULL`,
    [parentCommentId],
  )
  return Number(rows[0]?.total || 0)
}

async function hydrateCommentMeta(connection, commentIds, currentUserId) {
  if (!commentIds.length) {
    return { likesByComment: {}, directRepliesByComment: {} }
  }
  const placeholders = commentIds.map(() => '?').join(',')
  const [[likeRows], [replyCountRows]] = await Promise.all([
    connection.execute(
      `SELECT
          comment_id,
          COUNT(*) AS likes_count,
          MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS liked_by_me
       FROM message_comment_likes
       WHERE comment_id IN (${placeholders})
       GROUP BY comment_id`,
      [currentUserId, ...commentIds],
    ),
    connection.execute(
      `SELECT
          parent_comment_id,
          COUNT(*) AS reply_count
       FROM message_comments
       WHERE parent_comment_id IN (${placeholders})
         AND deleted_at IS NULL
       GROUP BY parent_comment_id`,
      commentIds,
    ),
  ])

  const likesByComment = {}
  for (const row of likeRows) {
    likesByComment[row.comment_id] = {
      count: Number(row.likes_count || 0),
      likedByMe: Boolean(Number(row.liked_by_me || 0)),
    }
  }
  const directRepliesByComment = {}
  for (const row of replyCountRows) {
    directRepliesByComment[row.parent_comment_id] = Number(row.reply_count || 0)
  }
  return { likesByComment, directRepliesByComment }
}

const COMMENT_SELECT_SQL = `
  SELECT
    mc.id,
    mc.conversation_id,
    mc.message_id,
    mc.user_id,
    mc.parent_comment_id,
    mc.root_comment_id,
    mc.reply_to_user_id,
    mc.depth,
    mc.content,
    mc.created_at,
    mc.updated_at,
    u.public_id AS author_public_id,
    u.full_name AS author_full_name,
    u.display_name AS author_display_name,
    u.handle AS author_handle,
    u.avatar_url AS author_avatar_url,
    ru.public_id AS reply_to_user_public_id,
    ru.full_name AS reply_to_full_name,
    ru.display_name AS reply_to_display_name,
    ru.handle AS reply_to_handle
  FROM message_comments mc
  INNER JOIN users u ON u.id = mc.user_id
  LEFT JOIN users ru ON ru.id = mc.reply_to_user_id
`

async function listMessageComments(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await schemaReadiness.assertSchemaReady()
    const currentUserId = Number(request.user.id)
    const conversationId = parsePositiveInt(request.params.conversationId)
    const messageId = parsePositiveInt(request.params.messageId)
    if (!conversationId || !messageId) {
      return response.status(400).json({ code: 'INVALID_PATH', message: 'Đường dẫn tin nhắn không hợp lệ!' })
    }

    const parentIdRaw = typeof request.query.parentId === 'string' ? request.query.parentId.trim() : ''
    const isRepliesQuery = parentIdRaw.length > 0
    if (isRepliesQuery && !isValidCommentId(parentIdRaw)) {
      return response.status(400).json({ code: 'INVALID_PARENT_ID', message: 'Mã bình luận cha không hợp lệ!' })
    }

    const limit = parsePageLimit(
      request.query.limit,
      isRepliesQuery ? REPLY_DEFAULT_LIMIT : ROOT_DEFAULT_LIMIT,
    )
    const cursorRaw =
      typeof request.query.cursor === 'string' && request.query.cursor.trim()
        ? request.query.cursor.trim()
        : typeof request.query.before === 'string' && request.query.before.trim()
          ? request.query.before.trim()
          : typeof request.query.after === 'string' && request.query.after.trim()
            ? request.query.after.trim()
            : ''

    if (cursorRaw && !isValidCommentId(cursorRaw)) {
      return response.status(400).json({ code: 'INVALID_CURSOR', message: 'Con trỏ phân trang không hợp lệ!' })
    }

    const access = await assertReadableMessageContext(connection, conversationId, messageId, currentUserId)
    if (!access.ok) {
      return response.status(access.status).json({ code: access.code, message: access.message })
    }

    const canModerateConversation =
      canManageGroup(access.participant.role) || isAdminRole(request.user.role)

    let cursorClause = ''
    const queryParams = [messageId, conversationId]

    if (isRepliesQuery) {
      const [parentRows] = await connection.execute(
        `SELECT id, message_id, conversation_id, deleted_at
         FROM message_comments
         WHERE id = ?
         LIMIT 1`,
        [parentIdRaw],
      )
      const parent = parentRows[0]
      if (!parent || parent.deleted_at) {
        return response.status(404).json({ code: 'PARENT_NOT_FOUND', message: 'Không tìm thấy bình luận cha!' })
      }
      if (Number(parent.message_id) !== messageId || Number(parent.conversation_id) !== conversationId) {
        return response.status(422).json({ code: 'PARENT_MESSAGE_MISMATCH', message: 'Bình luận cha không thuộc tin nhắn này!' })
      }
      queryParams.push(parentIdRaw)
    }

    if (cursorRaw) {
      const [cursorRows] = await connection.execute(
        `SELECT id, created_at
         FROM message_comments
         WHERE id = ?
           AND message_id = ?
           AND conversation_id = ?
           AND deleted_at IS NULL
           AND ${isRepliesQuery ? 'parent_comment_id = ?' : 'parent_comment_id IS NULL'}
         LIMIT 1`,
        isRepliesQuery
          ? [cursorRaw, messageId, conversationId, parentIdRaw]
          : [cursorRaw, messageId, conversationId],
      )
      if (!cursorRows[0]) {
        const totalCount = await countMessageComments(connection, messageId)
        return response.json({
          comments: [],
          hasMore: false,
          nextCursor: null,
          totalCount,
          ...(isRepliesQuery ? { parentCommentId: parentIdRaw, directTotal: await countDirectReplies(connection, parentIdRaw) } : {}),
        })
      }
      const cAt = cursorRows[0].created_at
      const cId = cursorRows[0].id
      if (isRepliesQuery) {
        // Oldest first pagination
        cursorClause = 'AND (mc.created_at > ? OR (mc.created_at = ? AND mc.id > ?))'
      } else {
        // Newest first pagination
        cursorClause = 'AND (mc.created_at < ? OR (mc.created_at = ? AND mc.id < ?))'
      }
      queryParams.push(cAt, cAt, cId)
    }

    const orderSql = isRepliesQuery
      ? 'ORDER BY mc.created_at ASC, mc.id ASC'
      : 'ORDER BY mc.created_at DESC, mc.id DESC'
    const parentClause = isRepliesQuery
      ? 'AND mc.parent_comment_id = ?'
      : 'AND mc.parent_comment_id IS NULL'

    const [rows] = await connection.execute(
      `${COMMENT_SELECT_SQL}
       WHERE mc.message_id = ?
         AND mc.conversation_id = ?
         AND mc.deleted_at IS NULL
         ${parentClause}
         ${cursorClause}
       ${orderSql}
       LIMIT ${limit + 1}`,
      queryParams,
    )

    const hasMore = rows.length > limit
    const pageRows = hasMore ? rows.slice(0, limit) : rows
    const commentIds = pageRows.map((row) => row.id)

    const [{ likesByComment, directRepliesByComment }, totalCount, directTotal] = await Promise.all([
      hydrateCommentMeta(connection, commentIds, currentUserId),
      countMessageComments(connection, messageId),
      isRepliesQuery ? countDirectReplies(connection, parentIdRaw) : Promise.resolve(null),
    ])

    const comments = pageRows.map((row) =>
      mapCommentRow(row, {
        currentUserId,
        messageSenderId: access.message.sender_id,
        canModerateConversation,
        likesByComment,
        directRepliesByComment,
      }),
    )

    return response.json({
      comments,
      hasMore,
      nextCursor: hasMore && comments.length > 0 ? comments[comments.length - 1].id : null,
      totalCount,
      ...(isRepliesQuery ? { parentCommentId: parentIdRaw, directTotal } : {}),
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function createMessageComment(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await schemaReadiness.assertSchemaReady()
    const currentUserId = Number(request.user.id)
    const conversationId = parsePositiveInt(request.params.conversationId)
    const messageId = parsePositiveInt(request.params.messageId)
    if (!conversationId || !messageId) {
      return response.status(400).json({ code: 'INVALID_PATH', message: 'Đường dẫn tin nhắn không hợp lệ!' })
    }

    const rawContent = typeof request.body?.content === 'string' ? request.body.content.trim() : ''
    if (!rawContent) {
      return response.status(422).json({ code: 'EMPTY_COMMENT', message: 'Nội dung bình luận không được để trống!' })
    }
    if (rawContent.length > MAX_COMMENT_LENGTH) {
      return response.status(422).json({
        code: 'COMMENT_TOO_LONG',
        message: `Bình luận không được vượt quá ${MAX_COMMENT_LENGTH} ký tự!`,
      })
    }

    const parentRaw =
      typeof request.body?.parentCommentId === 'string' ? request.body.parentCommentId.trim() : ''
    if (parentRaw && !isValidCommentId(parentRaw)) {
      return response.status(400).json({ code: 'INVALID_PARENT_ID', message: 'Mã bình luận cha không hợp lệ!' })
    }

    await connection.beginTransaction()
    const access = await assertReadableMessageContext(connection, conversationId, messageId, currentUserId, {
      requireWritable: true,
    })
    if (!access.ok) {
      await connection.rollback()
      return response.status(access.status).json({ code: access.code, message: access.message })
    }

    let parentComment = null
    if (parentRaw) {
      const [parentRows] = await connection.execute(
        `SELECT id, conversation_id, message_id, user_id, root_comment_id, depth, deleted_at
         FROM message_comments
         WHERE id = ?
         LIMIT 1`,
        [parentRaw],
      )
      parentComment = parentRows[0] || null
      if (!parentComment || parentComment.deleted_at) {
        await connection.rollback()
        return response.status(404).json({ code: 'PARENT_NOT_FOUND', message: 'Không tìm thấy bình luận cha!' })
      }
      if (
        Number(parentComment.message_id) !== messageId ||
        Number(parentComment.conversation_id) !== conversationId
      ) {
        await connection.rollback()
        return response.status(422).json({
          code: 'PARENT_MESSAGE_MISMATCH',
          message: 'Bình luận cha không thuộc tin nhắn này!',
        })
      }
    }

    const mod = await applyTextModeration(rawContent)
    if (mod.blocked) {
      await connection.rollback()
      return response.status(422).json({ code: 'MODERATION_BLOCKED', message: mod.errorMessage })
    }

    const commentId = randomUUID()
    const depth = parentComment ? Number(parentComment.depth || 0) + 1 : 0
    const rootCommentId = parentComment ? (parentComment.root_comment_id || parentComment.id) : null
    const replyToUserId = parentComment ? Number(parentComment.user_id) : null

    await connection.execute(
      `INSERT INTO message_comments (
         id, conversation_id, message_id, user_id,
         parent_comment_id, root_comment_id, reply_to_user_id, depth, content
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        commentId,
        conversationId,
        messageId,
        currentUserId,
        parentComment ? parentComment.id : null,
        rootCommentId,
        replyToUserId,
        depth,
        mod.text,
      ],
    )

    const [createdRows] = await connection.execute(
      `${COMMENT_SELECT_SQL}
       WHERE mc.id = ?
       LIMIT 1`,
      [commentId],
    )
    const totalCount = await countMessageComments(connection, messageId)
    const parentDirectReplyCount = parentComment
      ? await countDirectReplies(connection, parentComment.id)
      : null
    const { userIds, actorPublicId } = await getConversationParticipantUserIds(
      connection,
      conversationId,
      currentUserId,
    )

    await connection.commit()

    const canModerateConversation =
      canManageGroup(access.participant.role) || isAdminRole(request.user.role)
    const comment = mapCommentRow(createdRows[0], {
      currentUserId,
      messageSenderId: access.message.sender_id,
      canModerateConversation,
      likesByComment: {},
      directRepliesByComment: {},
    })

    // Emit dedicated comment event without creating a chat message or bumping last_message_id.
    try {
      emitToUsers(userIds, 'message:comment:created', {
        conversationId: String(conversationId),
        messageId: String(messageId),
        comment: { ...comment, likedByMe: false, canDelete: false },
        totalCount,
        parentCommentId: comment.parentCommentId,
        parentDirectReplyCount,
        actorUserId: String(currentUserId),
        ...(actorPublicId ? { actorPublicId } : {}),
      })
    } catch (emitError) {
      logger.warn('Không thể phát sự kiện bình luận tin nhắn:', emitError?.message)
    }

    return response.status(201).json({
      comment,
      totalCount,
      parentCommentId: comment.parentCommentId,
      parentDirectReplyCount,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function toggleMessageCommentLike(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await schemaReadiness.assertSchemaReady()
    const currentUserId = Number(request.user.id)
    const conversationId = parsePositiveInt(request.params.conversationId)
    const messageId = parsePositiveInt(request.params.messageId)
    const commentId = typeof request.params.commentId === 'string' ? request.params.commentId.trim() : ''

    if (!conversationId || !messageId || !isValidCommentId(commentId)) {
      return response.status(400).json({ code: 'INVALID_PATH', message: 'Đường dẫn bình luận không hợp lệ!' })
    }

    await connection.beginTransaction()
    const access = await assertReadableMessageContext(connection, conversationId, messageId, currentUserId, {
      requireWritable: true,
    })
    if (!access.ok) {
      await connection.rollback()
      return response.status(access.status).json({ code: access.code, message: access.message })
    }

    const [commentRows] = await connection.execute(
      `SELECT id, conversation_id, message_id, deleted_at
       FROM message_comments
       WHERE id = ?
       LIMIT 1`,
      [commentId],
    )
    const comment = commentRows[0]
    if (!comment || comment.deleted_at) {
      await connection.rollback()
      return response.status(404).json({ code: 'COMMENT_NOT_FOUND', message: 'Không tìm thấy bình luận!' })
    }
    if (Number(comment.message_id) !== messageId || Number(comment.conversation_id) !== conversationId) {
      await connection.rollback()
      return response.status(422).json({ code: 'PARENT_MESSAGE_MISMATCH', message: 'Bình luận không thuộc tin nhắn này!' })
    }

    const [existingRows] = await connection.execute(
      `SELECT id
       FROM message_comment_likes
       WHERE comment_id = ? AND user_id = ?
       LIMIT 1`,
      [commentId, currentUserId],
    )
    let likedByMe = false
    if (existingRows[0]) {
      await connection.execute(
        'DELETE FROM message_comment_likes WHERE comment_id = ? AND user_id = ?',
        [commentId, currentUserId],
      )
      likedByMe = false
    } else {
      await connection.execute(
        'INSERT INTO message_comment_likes (comment_id, user_id) VALUES (?, ?)',
        [commentId, currentUserId],
      )
      likedByMe = true
    }

    const [countRows] = await connection.execute(
      'SELECT COUNT(*) AS total FROM message_comment_likes WHERE comment_id = ?',
      [commentId],
    )
    const likesCount = Number(countRows[0]?.total || 0)
    const { userIds, actorPublicId } = await getConversationParticipantUserIds(
      connection,
      conversationId,
      currentUserId,
    )

    await connection.commit()

    try {
      emitToUsers(userIds, 'message:comment:liked', {
        conversationId: String(conversationId),
        messageId: String(messageId),
        commentId: String(commentId),
        likesCount,
        likedByActor: likedByMe,
        actorUserId: String(currentUserId),
        ...(actorPublicId ? { actorPublicId } : {}),
      })
    } catch (emitError) {
      logger.warn('Không thể phát sự kiện thích bình luận tin nhắn:', emitError?.message)
    }

    return response.json({
      commentId: String(commentId),
      likedByMe,
      likesCount,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function deleteMessageComment(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await schemaReadiness.assertSchemaReady()
    const currentUserId = Number(request.user.id)
    const conversationId = parsePositiveInt(request.params.conversationId)
    const messageId = parsePositiveInt(request.params.messageId)
    const commentId = typeof request.params.commentId === 'string' ? request.params.commentId.trim() : ''

    if (!conversationId || !messageId || !isValidCommentId(commentId)) {
      return response.status(400).json({ code: 'INVALID_PATH', message: 'Đường dẫn bình luận không hợp lệ!' })
    }

    await connection.beginTransaction()
    const access = await assertReadableMessageContext(connection, conversationId, messageId, currentUserId, {
      requireWritable: true,
    })
    if (!access.ok) {
      await connection.rollback()
      return response.status(access.status).json({ code: access.code, message: access.message })
    }

    const [commentRows] = await connection.execute(
      `SELECT id, conversation_id, message_id, user_id, parent_comment_id, deleted_at
       FROM message_comments
       WHERE id = ?
       LIMIT 1`,
      [commentId],
    )
    const comment = commentRows[0]
    if (!comment || comment.deleted_at) {
      await connection.rollback()
      return response.status(404).json({ code: 'COMMENT_NOT_FOUND', message: 'Không tìm thấy bình luận!' })
    }
    if (Number(comment.message_id) !== messageId || Number(comment.conversation_id) !== conversationId) {
      await connection.rollback()
      return response.status(422).json({ code: 'PARENT_MESSAGE_MISMATCH', message: 'Bình luận không thuộc tin nhắn này!' })
    }

    const canModerateConversation =
      canManageGroup(access.participant.role) || isAdminRole(request.user.role)
    if (Number(comment.user_id) !== currentUserId && !canModerateConversation) {
      await connection.rollback()
      return response.status(403).json({ code: 'FORBIDDEN', message: 'Bạn không có quyền xóa bình luận này!' })
    }

    // Collect the comment and its non-deleted descendants so counts stay consistent.
    const toDelete = new Set([String(comment.id)])
    let frontier = [String(comment.id)]
    const maxIterations = 50
    let iteration = 0
    while (frontier.length > 0 && iteration < maxIterations) {
      iteration += 1
      const placeholders = frontier.map(() => '?').join(',')
      const [childRows] = await connection.execute(
        `SELECT id
         FROM message_comments
         WHERE parent_comment_id IN (${placeholders})
           AND message_id = ?
           AND deleted_at IS NULL`,
        [...frontier, messageId],
      )
      const nextFrontier = []
      for (const child of childRows) {
        const cid = String(child.id)
        if (!toDelete.has(cid)) {
          toDelete.add(cid)
          nextFrontier.push(cid)
        }
      }
      frontier = nextFrontier
    }

    const deletedCommentIds = [...toDelete]
    const deletePlaceholders = deletedCommentIds.map(() => '?').join(',')
    await connection.execute(
      `UPDATE message_comments
       SET deleted_at = CURRENT_TIMESTAMP
       WHERE id IN (${deletePlaceholders}) AND message_id = ? AND deleted_at IS NULL`,
      [...deletedCommentIds, messageId],
    )

    const parentCommentId = comment.parent_comment_id ? String(comment.parent_comment_id) : null
    const totalCount = await countMessageComments(connection, messageId)
    const parentDirectReplyCount = parentCommentId
      ? await countDirectReplies(connection, parentCommentId)
      : null
    const { userIds, actorPublicId } = await getConversationParticipantUserIds(
      connection,
      conversationId,
      currentUserId,
    )

    await connection.commit()

    try {
      emitToUsers(userIds, 'message:comment:deleted', {
        conversationId: String(conversationId),
        messageId: String(messageId),
        deletedCommentIds,
        parentCommentId,
        parentDirectReplyCount,
        totalCount,
        actorUserId: String(currentUserId),
        ...(actorPublicId ? { actorPublicId } : {}),
      })
    } catch (emitError) {
      logger.warn('Không thể phát sự kiện xóa bình luận tin nhắn:', emitError?.message)
    }

    return response.json({
      success: true,
      deletedCommentIds,
      parentCommentId,
      parentDirectReplyCount,
      totalCount,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function updateMessageComment(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await assertSchemaReady()
    const currentUserId = Number(request.user.id)
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)
    const commentId = String(request.params.commentId || '').trim()
    const rawContent = typeof request.body?.content === 'string' ? request.body.content.trim() : ''

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId) || !isValidCommentId(commentId)) {
      return response.status(400).json({ code: 'INVALID_PARAMS', message: 'Tham số bình luận không hợp lệ!' })
    }
    if (!rawContent) {
      return response.status(422).json({ code: 'CONTENT_REQUIRED', message: 'Nội dung bình luận là bắt buộc!' })
    }
    if (rawContent.length > MAX_COMMENT_LENGTH) {
      return response.status(422).json({
        code: 'COMMENT_TOO_LONG',
        message: `Bình luận tối đa ${MAX_COMMENT_LENGTH} ký tự!`,
      })
    }

    await connection.beginTransaction()
    const access = await assertReadableMessageContext(connection, conversationId, messageId, currentUserId, {
      requireWritable: true,
    })
    if (!access.ok) {
      await connection.rollback()
      return response.status(access.status).json({ code: access.code, message: access.message })
    }

    const [commentRows] = await connection.execute(
      `SELECT id, conversation_id, message_id, user_id, deleted_at
       FROM message_comments
       WHERE id = ?
       LIMIT 1`,
      [commentId],
    )
    const comment = commentRows[0]
    if (!comment || comment.deleted_at) {
      await connection.rollback()
      return response.status(404).json({ code: 'COMMENT_NOT_FOUND', message: 'Không tìm thấy bình luận!' })
    }
    if (Number(comment.message_id) !== messageId || Number(comment.conversation_id) !== conversationId) {
      await connection.rollback()
      return response.status(422).json({ code: 'PARENT_MESSAGE_MISMATCH', message: 'Bình luận không thuộc tin nhắn này!' })
    }
    if (Number(comment.user_id) !== currentUserId) {
      await connection.rollback()
      return response.status(403).json({ code: 'FORBIDDEN', message: 'Bạn chỉ có thể chỉnh sửa bình luận của chính mình!' })
    }

    const moderation = await applyTextModeration(rawContent, { isE2ee: false })
    if (moderation.blocked) {
      await connection.rollback()
      return response.status(422).json({ code: 'MODERATION_BLOCKED', message: moderation.errorMessage })
    }

    await connection.execute(
      `UPDATE message_comments
       SET content = ?, edited_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [moderation.text, commentId],
    )

    const [updatedRows] = await connection.execute(
      `SELECT c.*, u.public_id AS author_public_id, u.full_name AS author_full_name,
              u.display_name AS author_display_name, u.handle AS author_handle,
              u.avatar_url AS author_avatar_url
       FROM message_comments c
       INNER JOIN users u ON u.id = c.user_id
       WHERE c.id = ? LIMIT 1`,
      [commentId],
    )
    const { userIds, actorPublicId } = await getConversationParticipantUserIds(
      connection,
      conversationId,
      currentUserId,
    )
    await connection.commit()

    try {
      emitToUsers(userIds, 'message:comment:updated', {
        conversationId: String(conversationId),
        messageId: String(messageId),
        commentId,
        content: moderation.text,
        editedAt: updatedRows[0]?.edited_at || new Date().toISOString(),
        actorUserId: String(currentUserId),
        ...(actorPublicId ? { actorPublicId } : {}),
      })
    } catch (emitError) {
      logger.warn('Không thể phát sự kiện sửa bình luận tin nhắn:', emitError?.message)
    }

    return response.json({
      success: true,
      commentId,
      content: moderation.text,
      editedAt: updatedRows[0]?.edited_at || new Date().toISOString(),
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

module.exports = {
  ROOT_DEFAULT_LIMIT,
  REPLY_DEFAULT_LIMIT,
  MAX_PAGE_LIMIT,
  MAX_COMMENT_LENGTH,
  parsePageLimit,
  isValidCommentId,
  mapCommentRow,
  listMessageComments,
  createMessageComment,
  updateMessageComment,
  toggleMessageCommentLike,
  deleteMessageComment,
}
