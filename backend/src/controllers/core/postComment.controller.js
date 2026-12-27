const crypto = require('crypto')
const { pool } = require('../../config/db')
const { applyTextModeration } = require('../../services/platformSettings.service')
const { emitToUsers } = require('../../realtime/socket')
const { sendWebPushToUsers } = require('../../services/push.service')
const {
  ensureTimelineSchema,
  canViewPost,
} = require('./timeline.controller')
const { resolveVerifiedBadge } = require('../../utils/userDto')

const ROOT_DEFAULT_LIMIT = 10
const REPLY_DEFAULT_LIMIT = 5
const MAX_PAGE_LIMIT = 50
const MAX_COMMENT_LENGTH = 500
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const VISIBLE_USER_FILTER = `
  AND u.is_active = 1
  AND u.deleted_at IS NULL
  AND u.deactivated_at IS NULL
  AND u.deletion_scheduled_at IS NULL
`

const COMMENT_SELECT_SQL = `
  SELECT
    pc.id,
    pc.post_id,
    pc.user_id,
    pc.parent_comment_id,
    pc.root_comment_id,
    pc.reply_to_user_id,
    pc.depth,
    pc.content,
    pc.created_at,
    pc.updated_at,
    u.public_id AS user_public_id,
    u.full_name,
    u.display_name,
    u.avatar_url,
    u.handle,
    u.role AS user_role,
    u.is_verified_badge AS user_verified_badge,
    ru.public_id AS reply_to_user_public_id,
    ru.full_name AS reply_to_full_name,
    ru.display_name AS reply_to_display_name,
    ru.handle AS reply_to_handle
  FROM profile_post_comments pc
  JOIN users u ON u.id = pc.user_id
  LEFT JOIN users ru ON ru.id = pc.reply_to_user_id
`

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

function mapPostCommentRow(row, context = {}) {
  const {
    currentUserId = 0,
    postAuthorId = 0,
    isAdmin = false,
    likesByComment = {},
    directRepliesByComment = {},
  } = context
  const likeInfo = likesByComment[row.id] || { count: 0, likedByMe: false }
  const userName = row.display_name || row.full_name || 'Người dùng'
  const replyToName = row.reply_to_display_name || row.reply_to_full_name || null

  return {
    id: String(row.id),
    postId: String(row.post_id),
    parentCommentId: row.parent_comment_id ? String(row.parent_comment_id) : null,
    rootCommentId: row.root_comment_id ? String(row.root_comment_id) : null,
    depth: Number(row.depth || 0),
    userId: String(row.user_public_id),
    userName,
    userAvatar: row.avatar_url || null,
    userHandle: row.handle || null,
    userRole: row.user_role || 'user',
    userVerifiedBadge: resolveVerifiedBadge(row.user_verified_badge, row.user_role),
    isPostAuthor: Number(row.user_id) === Number(postAuthorId),
    replyTo: row.reply_to_user_public_id
      ? {
          id: String(row.reply_to_user_public_id),
          fullName: replyToName || row.reply_to_full_name || '',
          handle: row.reply_to_handle || null,
        }
      : null,
    content: row.content || '',
    likesCount: Number(likeInfo.count || 0),
    likedByMe: Boolean(likeInfo.likedByMe),
    directReplyCount: Number(directRepliesByComment[row.id] || 0),
    canEdit: Number(row.user_id) === Number(currentUserId),
    canDelete:
      Number(row.user_id) === Number(currentUserId) ||
      Number(postAuthorId) === Number(currentUserId) ||
      Boolean(isAdmin),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  }
}

async function countVisiblePostComments(executor, postId) {
  const [rows] = await executor.query(
    `SELECT COUNT(*) AS total
     FROM profile_post_comments pc
     JOIN users u ON u.id = pc.user_id
     WHERE pc.post_id = ?
       AND pc.deleted_at IS NULL
       ${VISIBLE_USER_FILTER}`,
    [postId],
  )
  return Number(rows[0]?.total || 0)
}

async function countVisibleDirectReplies(executor, parentCommentId) {
  const [rows] = await executor.query(
    `SELECT COUNT(*) AS total
     FROM profile_post_comments pc
     JOIN users u ON u.id = pc.user_id
     WHERE pc.parent_comment_id = ?
       AND pc.deleted_at IS NULL
       ${VISIBLE_USER_FILTER}`,
    [parentCommentId],
  )
  return Number(rows[0]?.total || 0)
}

async function hydrateCommentMeta(executor, commentIds, currentUserId) {
  if (!commentIds.length) {
    return { likesByComment: {}, directRepliesByComment: {} }
  }
  const placeholders = commentIds.map(() => '?').join(',')
  const [[likeRows], [replyRows]] = await Promise.all([
    executor.query(
      `SELECT
          comment_id,
          COUNT(*) AS likes_count,
          MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS liked_by_me
       FROM profile_post_comment_likes
       WHERE comment_id IN (${placeholders})
       GROUP BY comment_id`,
      [currentUserId, ...commentIds],
    ),
    executor.query(
      `SELECT
          pc.parent_comment_id,
          COUNT(*) AS reply_count
       FROM profile_post_comments pc
       JOIN users u ON u.id = pc.user_id
       WHERE pc.parent_comment_id IN (${placeholders})
         AND pc.deleted_at IS NULL
         ${VISIBLE_USER_FILTER}
       GROUP BY pc.parent_comment_id`,
      commentIds,
    ),
  ])

  const likesByComment = {}
  for (const r of likeRows) {
    likesByComment[r.comment_id] = {
      count: Number(r.likes_count || 0),
      likedByMe: Boolean(Number(r.liked_by_me || 0)),
    }
  }
  const directRepliesByComment = {}
  for (const r of replyRows) {
    directRepliesByComment[r.parent_comment_id] = Number(r.reply_count || 0)
  }
  return { likesByComment, directRepliesByComment }
}

exports.listPostComments = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const userId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()
    if (!postId) {
      return res.status(400).json({ code: 'INVALID_POST_ID', message: 'Mã bài viết không hợp lệ!' })
    }

    const parentIdRaw = typeof req.query.parentId === 'string' ? req.query.parentId.trim() : ''
    const isRepliesQuery = parentIdRaw.length > 0
    if (isRepliesQuery && !isValidCommentId(parentIdRaw)) {
      return res.status(400).json({ code: 'INVALID_PARENT_ID', message: 'Mã bình luận cha không hợp lệ!' })
    }

    const limit = parsePageLimit(
      req.query.limit,
      isRepliesQuery ? REPLY_DEFAULT_LIMIT : ROOT_DEFAULT_LIMIT,
    )
    const cursorRaw =
      typeof req.query.cursor === 'string' && req.query.cursor.trim()
        ? req.query.cursor.trim()
        : typeof req.query.before === 'string' && req.query.before.trim()
          ? req.query.before.trim()
          : typeof req.query.after === 'string' && req.query.after.trim()
            ? req.query.after.trim()
            : ''

    if (cursorRaw && !isValidCommentId(cursorRaw)) {
      return res.status(400).json({ code: 'INVALID_CURSOR', message: 'Con trỏ phân trang không hợp lệ!' })
    }

    const [postRows] = await pool.query(
      'SELECT id, user_id, privacy, deleted_at FROM profile_posts WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [postId],
    )
    const post = postRows[0]
    if (!post) {
      return res.status(404).json({ code: 'POST_NOT_FOUND', message: 'Không tìm thấy bài viết!' })
    }
    if (!(await canViewPost(userId, post))) {
      return res.status(403).json({ code: 'FORBIDDEN', message: 'Bạn không có quyền xem bình luận của bài viết này!' })
    }

    const queryParams = [postId]
    if (isRepliesQuery) {
      const [parentRows] = await pool.query(
        'SELECT id, post_id, deleted_at FROM profile_post_comments WHERE id = ? LIMIT 1',
        [parentIdRaw],
      )
      const parent = parentRows[0]
      if (!parent || parent.deleted_at) {
        return res.status(404).json({ code: 'PARENT_NOT_FOUND', message: 'Không tìm thấy bình luận cha!' })
      }
      if (String(parent.post_id) !== postId) {
        return res.status(422).json({
          code: 'PARENT_POST_MISMATCH',
          message: 'Bình luận cha không thuộc bài viết này!',
        })
      }
      queryParams.push(parentIdRaw)
    }

    let cursorClause = ''
    if (cursorRaw) {
      const [cursorRows] = await pool.query(
        `SELECT id, created_at
         FROM profile_post_comments
         WHERE id = ?
           AND post_id = ?
           AND deleted_at IS NULL
           AND ${isRepliesQuery ? 'parent_comment_id = ?' : 'parent_comment_id IS NULL'}
         LIMIT 1`,
        isRepliesQuery ? [cursorRaw, postId, parentIdRaw] : [cursorRaw, postId],
      )
      if (!cursorRows[0]) {
        const totalCount = await countVisiblePostComments(pool, postId)
        return res.json({
          comments: [],
          hasMore: false,
          nextCursor: null,
          totalCount,
          ...(isRepliesQuery
            ? { parentCommentId: parentIdRaw, directTotal: await countVisibleDirectReplies(pool, parentIdRaw) }
            : {}),
        })
      }
      const cAt = cursorRows[0].created_at
      const cId = cursorRows[0].id
      cursorClause = isRepliesQuery
        ? 'AND (pc.created_at > ? OR (pc.created_at = ? AND pc.id > ?))'
        : 'AND (pc.created_at < ? OR (pc.created_at = ? AND pc.id < ?))'
      queryParams.push(cAt, cAt, cId)
    }

    const parentClause = isRepliesQuery
      ? 'AND pc.parent_comment_id = ?'
      : 'AND pc.parent_comment_id IS NULL'
    const orderSql = isRepliesQuery
      ? 'ORDER BY pc.created_at ASC, pc.id ASC'
      : 'ORDER BY pc.created_at DESC, pc.id DESC'

    const [rows] = await pool.query(
      `${COMMENT_SELECT_SQL}
       WHERE pc.post_id = ?
         AND pc.deleted_at IS NULL
         ${VISIBLE_USER_FILTER}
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
      hydrateCommentMeta(pool, commentIds, userId),
      countVisiblePostComments(pool, postId),
      isRepliesQuery ? countVisibleDirectReplies(pool, parentIdRaw) : Promise.resolve(null),
    ])

    const comments = pageRows.map((row) =>
      mapPostCommentRow(row, {
        currentUserId: userId,
        postAuthorId: post.user_id,
        isAdmin: isAdminRole(req.user.role),
        likesByComment,
        directRepliesByComment,
      }),
    )

    return res.json({
      comments,
      hasMore,
      nextCursor: hasMore && comments.length > 0 ? comments[comments.length - 1].id : null,
      totalCount,
      ...(isRepliesQuery ? { parentCommentId: parentIdRaw, directTotal } : {}),
    })
  } catch (error) {
    next(error)
  }
}

exports.addPostComment = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const userId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()
    const rawContent = typeof req.body?.content === 'string' ? req.body.content.trim() : ''
    const parentRaw = typeof req.body?.parentCommentId === 'string' ? req.body.parentCommentId.trim() : ''

    if (!rawContent) {
      return res.status(422).json({ code: 'EMPTY_COMMENT', message: 'Nội dung bình luận không được để trống!' })
    }
    if (rawContent.length > MAX_COMMENT_LENGTH) {
      return res.status(422).json({
        code: 'COMMENT_TOO_LONG',
        message: `Bình luận không được vượt quá ${MAX_COMMENT_LENGTH} ký tự!`,
      })
    }
    if (parentRaw && !isValidCommentId(parentRaw)) {
      return res.status(400).json({ code: 'INVALID_PARENT_ID', message: 'Mã bình luận cha không hợp lệ!' })
    }

    const [rows] = await pool.query(
      'SELECT * FROM profile_posts WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [postId],
    )
    const post = rows[0]
    if (!post) {
      return res.status(404).json({ code: 'POST_NOT_FOUND', message: 'Không tìm thấy bài viết!' })
    }
    if (!(await canViewPost(userId, post))) {
      return res.status(403).json({ code: 'FORBIDDEN', message: 'Bạn không thể bình luận bài viết này!' })
    }

    let parentComment = null
    if (parentRaw) {
      const [parentRows] = await pool.query(
        `SELECT id, post_id, user_id, root_comment_id, depth, deleted_at
         FROM profile_post_comments
         WHERE id = ?
         LIMIT 1`,
        [parentRaw],
      )
      parentComment = parentRows[0] || null
      if (!parentComment || parentComment.deleted_at) {
        return res.status(404).json({ code: 'PARENT_NOT_FOUND', message: 'Không tìm thấy bình luận cha!' })
      }
      if (String(parentComment.post_id) !== postId) {
        return res.status(422).json({
          code: 'PARENT_POST_MISMATCH',
          message: 'Bình luận cha không thuộc bài viết này!',
        })
      }
    }

    const mod = await applyTextModeration(rawContent)
    if (mod.blocked) {
      return res.status(422).json({ code: 'MODERATION_BLOCKED', message: mod.errorMessage })
    }

    const commentId = crypto.randomUUID()
    const depth = parentComment ? Number(parentComment.depth || 0) + 1 : 0
    const rootCommentId = parentComment ? (parentComment.root_comment_id || parentComment.id) : null
    const replyToUserId = parentComment ? Number(parentComment.user_id) : null

    await pool.query(
      `INSERT INTO profile_post_comments (
         id, post_id, user_id, parent_comment_id, root_comment_id, reply_to_user_id, depth, content
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        commentId,
        postId,
        userId,
        parentComment ? parentComment.id : null,
        rootCommentId,
        replyToUserId,
        depth,
        mod.text,
      ],
    )

    const [totalCount, parentDirectReplyCount] = await Promise.all([
      countVisiblePostComments(pool, postId),
      parentComment ? countVisibleDirectReplies(pool, parentComment.id) : Promise.resolve(null),
    ])
    await pool.query('UPDATE profile_posts SET comments_count = ? WHERE id = ?', [totalCount, postId])

    const postAuthorId = Number(post.user_id)
    const notifyTargets = new Set()
    if (postAuthorId && postAuthorId !== userId) notifyTargets.add(postAuthorId)
    if (replyToUserId && replyToUserId !== userId) notifyTargets.add(replyToUserId)

    if (notifyTargets.size > 0) {
      try {
        const [authorRows] = await pool.query('SELECT public_id FROM users WHERE id = ? LIMIT 1', [postAuthorId])
        const authorPublicId = authorRows[0]?.public_id
        const actorName = req.user.display_name || req.user.full_name
        const notifBody = mod.text.slice(0, 200)
        const targetList = Array.from(notifyTargets).map((targetId) => {
          const isReplyTarget = replyToUserId && targetId === replyToUserId && targetId !== postAuthorId
          const notifTitle = isReplyTarget
            ? `${actorName} đã phản hồi bình luận của bạn!`.slice(0, 160)
            : `${actorName} đã bình luận bài viết của bạn!`.slice(0, 160)
          return { targetId, isReplyTarget, notifTitle }
        })

        const placeholders = targetList.map(() => "(?, ?, 'system', ?, ?, ?, ?, ?)").join(', ')
        const values = targetList.flatMap((item) => [
          item.targetId,
          userId,
          item.isReplyTarget ? 'post_comment_reply' : 'post_comment',
          postId,
          commentId,
          item.notifTitle,
          notifBody,
        ])
        await pool.execute(
          `INSERT INTO notifications (user_id, actor_id, type, action_type, post_id, comment_id, title, body)
           VALUES ${placeholders}`,
          values,
        )

        for (const item of targetList) {
          emitToUsers([item.targetId], 'notifications:changed', {
            eventType: item.isReplyTarget ? 'post_comment_reply' : 'post_comment',
            postId,
            commentId,
            actorUserId: String(userId),
          })
          sendWebPushToUsers([item.targetId], {
            type: 'system',
            title: item.notifTitle,
            body: notifBody,
            tag: `post-comment:${postId}`,
            renotify: true,
            url: `/post/${encodeURIComponent(postId)}?comment=${encodeURIComponent(commentId)}`,
          }).catch(() => undefined)
        }
      } catch {
        // Non-fatal
      }
    }

    const [commentRows] = await pool.query(
      `${COMMENT_SELECT_SQL}
       WHERE pc.id = ?
       LIMIT 1`,
      [commentId],
    )
    const comment = mapPostCommentRow(commentRows[0], {
      currentUserId: userId,
      postAuthorId,
      isAdmin: isAdminRole(req.user.role),
      likesByComment: {},
      directRepliesByComment: {},
    })

    return res.status(201).json({
      comment,
      totalCount,
      parentCommentId: comment.parentCommentId,
      parentDirectReplyCount,
    })
  } catch (error) {
    next(error)
  }
}

exports.togglePostCommentLike = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const userId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()
    const commentId = String(req.params.commentId || '').trim()
    if (!postId || !isValidCommentId(commentId)) {
      return res.status(400).json({ code: 'INVALID_PATH', message: 'Đường dẫn bình luận không hợp lệ!' })
    }

    const [postRows] = await pool.query(
      'SELECT * FROM profile_posts WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [postId],
    )
    const post = postRows[0]
    if (!post) {
      return res.status(404).json({ code: 'POST_NOT_FOUND', message: 'Không tìm thấy bài viết!' })
    }
    if (!(await canViewPost(userId, post))) {
      return res.status(403).json({ code: 'FORBIDDEN', message: 'Bạn không có quyền tương tác bình luận này!' })
    }

    const [commentRows] = await pool.query(
      'SELECT id, post_id, deleted_at FROM profile_post_comments WHERE id = ? LIMIT 1',
      [commentId],
    )
    const comment = commentRows[0]
    if (!comment || comment.deleted_at) {
      return res.status(404).json({ code: 'COMMENT_NOT_FOUND', message: 'Bình luận không tồn tại!' })
    }
    if (String(comment.post_id) !== postId) {
      return res.status(422).json({
        code: 'PARENT_POST_MISMATCH',
        message: 'Bình luận không thuộc bài viết này!',
      })
    }

    const [existing] = await pool.query(
      'SELECT id FROM profile_post_comment_likes WHERE comment_id = ? AND user_id = ? LIMIT 1',
      [commentId, userId],
    )
    let likedByMe = false
    if (existing[0]) {
      await pool.query(
        'DELETE FROM profile_post_comment_likes WHERE comment_id = ? AND user_id = ?',
        [commentId, userId],
      )
      likedByMe = false
    } else {
      await pool.query(
        'INSERT INTO profile_post_comment_likes (comment_id, user_id) VALUES (?, ?)',
        [commentId, userId],
      )
      likedByMe = true
    }

    const [countRows] = await pool.query(
      'SELECT COUNT(*) AS total FROM profile_post_comment_likes WHERE comment_id = ?',
      [commentId],
    )
    return res.json({
      commentId,
      likedByMe,
      likesCount: Number(countRows[0]?.total || 0),
    })
  } catch (error) {
    next(error)
  }
}

exports.updatePostComment = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const userId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()
    const commentId = String(req.params.commentId || '').trim()
    const rawContent = typeof req.body?.content === 'string' ? req.body.content.trim() : ''

    if (!rawContent || rawContent.length > MAX_COMMENT_LENGTH) {
      return res.status(422).json({ message: `Nội dung bình luận phải từ 1 đến ${MAX_COMMENT_LENGTH} ký tự!` })
    }

    const [rows] = await pool.query(
      `${COMMENT_SELECT_SQL}
       JOIN profile_posts p ON p.id = pc.post_id
       WHERE pc.id = ? AND pc.post_id = ? AND pc.deleted_at IS NULL
       LIMIT 1`,
      [commentId, postId],
    )
    if (!rows[0] || Number(rows[0].user_id) !== userId) {
      return res.status(403).json({ message: 'Bạn không có quyền sửa bình luận này!' })
    }

    const mod = await applyTextModeration(rawContent)
    if (mod.blocked) {
      return res.status(422).json({ code: 'MODERATION_BLOCKED', message: mod.errorMessage })
    }

    await pool.query(
      'UPDATE profile_post_comments SET content = ?, updated_at = NOW() WHERE id = ? AND post_id = ?',
      [mod.text, commentId, postId],
    )

    const [{ likesByComment, directRepliesByComment }, [postRows]] = await Promise.all([
      hydrateCommentMeta(pool, [commentId], userId),
      pool.query('SELECT user_id FROM profile_posts WHERE id = ? LIMIT 1', [postId]),
    ])

    const [updatedRows] = await pool.query(
      `${COMMENT_SELECT_SQL} WHERE pc.id = ? LIMIT 1`,
      [commentId],
    )
    const comment = mapPostCommentRow(updatedRows[0], {
      currentUserId: userId,
      postAuthorId: postRows[0]?.user_id || 0,
      isAdmin: isAdminRole(req.user.role),
      likesByComment,
      directRepliesByComment,
    })
    return res.json({ comment })
  } catch (error) {
    next(error)
  }
}

exports.deletePostComment = async (req, res, next) => {
  const connection = await pool.getConnection()
  try {
    await ensureTimelineSchema()
    const userId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()
    const commentId = String(req.params.commentId || '').trim()

    await connection.beginTransaction()
    const [rows] = await connection.query(
      `SELECT pc.id, pc.user_id, pc.parent_comment_id, p.user_id AS post_author_id
       FROM profile_post_comments pc
       JOIN profile_posts p ON p.id = pc.post_id
       WHERE pc.id = ? AND pc.post_id = ? AND pc.deleted_at IS NULL
       LIMIT 1`,
      [commentId, postId],
    )
    const comment = rows[0]
    if (!comment) {
      await connection.rollback()
      return res.status(404).json({ code: 'COMMENT_NOT_FOUND', message: 'Bình luận không tồn tại!' })
    }
    const isAdmin = isAdminRole(req.user.role)
    if (
      Number(comment.user_id) !== userId &&
      Number(comment.post_author_id) !== userId &&
      !isAdmin
    ) {
      await connection.rollback()
      return res.status(403).json({ code: 'FORBIDDEN', message: 'Bạn không có quyền xóa bình luận này!' })
    }

    // Collect comment + all non-deleted descendants so counts stay consistent.
    const toDelete = new Set([String(comment.id)])
    let frontier = [String(comment.id)]
    let iterations = 0
    while (frontier.length > 0 && iterations < 50) {
      iterations += 1
      const placeholders = frontier.map(() => '?').join(',')
      const [childRows] = await connection.query(
        `SELECT id
         FROM profile_post_comments
         WHERE parent_comment_id IN (${placeholders})
           AND post_id = ?
           AND deleted_at IS NULL`,
        [...frontier, postId],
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
    await connection.query(
      `UPDATE profile_post_comments
       SET deleted_at = CURRENT_TIMESTAMP
       WHERE id IN (${deletePlaceholders}) AND post_id = ? AND deleted_at IS NULL`,
      [...deletedCommentIds, postId],
    )

    const parentCommentId = comment.parent_comment_id ? String(comment.parent_comment_id) : null
    const [totalCount, parentDirectReplyCount] = await Promise.all([
      countVisiblePostComments(connection, postId),
      parentCommentId ? countVisibleDirectReplies(connection, parentCommentId) : Promise.resolve(null),
    ])
    await connection.query('UPDATE profile_posts SET comments_count = ? WHERE id = ?', [totalCount, postId])

    await connection.commit()
    return res.json({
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

exports.ROOT_DEFAULT_LIMIT = ROOT_DEFAULT_LIMIT
exports.REPLY_DEFAULT_LIMIT = REPLY_DEFAULT_LIMIT
exports.MAX_PAGE_LIMIT = MAX_PAGE_LIMIT
exports.MAX_COMMENT_LENGTH = MAX_COMMENT_LENGTH
exports.parsePageLimit = parsePageLimit
exports.isValidCommentId = isValidCommentId
exports.mapPostCommentRow = mapPostCommentRow
