const crypto = require('crypto');
const { pool } = require('../../config/db');
const { applyTextModeration } = require('../../services/platformSettings.service');
const { emitToUsers } = require('../../realtime/socket');
const { sendWebPushToUsers } = require('../../services/push.service');
const {
  ensureTimelineSchema,
  resolveTargetUser,
  isBlockedBetween,
  canViewPost,
  fetchSingleHydratedPost,
} = require('./timeline.controller')

exports.addPostComment = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const userId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()
    const rawContent = typeof req.body?.content === 'string' ? req.body.content.trim() : ''

    if (!rawContent) {
      return res.status(422).json({ message: 'Nội dung bình luận không được để trống!' })
    }
    if (rawContent.length > 500) {
      return res.status(422).json({ message: 'Bình luận không được vượt quá 500 ký tự!' })
    }

    const [rows] = await pool.query(
      'SELECT * FROM profile_posts WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [postId],
    )
    if (!(await canViewPost(userId, rows[0]))) {
      return res.status(403).json({ message: 'Bạn không thể bình luận bài viết này!' })
    }

    const mod = await applyTextModeration(rawContent)
    if (mod.blocked) {
      return res.status(422).json({ code: 'MODERATION_BLOCKED', message: mod.errorMessage })
    }

    const commentId = crypto.randomUUID()
    await pool.query(
      'INSERT INTO profile_post_comments (id, post_id, user_id, content) VALUES (?, ?, ?, ?)',
      [commentId, postId, userId, mod.text],
    )
    await pool.query('UPDATE profile_posts SET comments_count = comments_count + 1 WHERE id = ?', [postId])

    const authorId = Number(rows[0].user_id)
    if (authorId && authorId !== userId) {
      try {
        const [authorRows] = await pool.query('SELECT public_id FROM users WHERE id = ? LIMIT 1', [authorId])
        const authorPublicId = authorRows[0]?.public_id
        const actorName = req.user.display_name || req.user.full_name
        const notifTitle = `${actorName} đã bình luận bài viết của bạn!`.slice(0, 160)
        const notifBody = mod.text.slice(0, 200)
        await pool.execute(
          `INSERT INTO notifications (user_id, actor_id, type, title, body)
           VALUES (?, ?, 'system', ?, ?)`,
          [authorId, userId, notifTitle, notifBody],
        )
        emitToUsers([authorId], 'notifications:changed', {
          eventType: 'post_comment',
          actorUserId: String(userId),
        })
        sendWebPushToUsers([authorId], {
          type: 'system',
          title: notifTitle,
          body: notifBody,
          tag: `post-comment:${postId}`,
          renotify: true,
          url: authorPublicId ? `/?profile=${encodeURIComponent(authorPublicId)}` : '/profile',
        }).catch(() => undefined)
      } catch {
        // Non-fatal
      }
    }

    const [commentRows] = await pool.query(
      `SELECT pc.id, pc.post_id, pc.content, pc.created_at, pc.updated_at,
              u.public_id AS user_public_id, u.full_name, u.display_name, u.avatar_url, u.handle
       FROM profile_post_comments pc
       JOIN users u ON u.id = pc.user_id
       WHERE pc.id = ? LIMIT 1`,
      [commentId],
    )
    const c = commentRows[0]
    res.status(201).json({
      comment: {
        id: c.id,
        postId: c.post_id,
        userId: c.user_public_id,
        userName: c.display_name || c.full_name,
        userAvatar: c.avatar_url || null,
        userHandle: c.handle || null,
        content: c.content,
        createdAt: c.created_at,
        updatedAt: c.updated_at,
      },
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

    if (!rawContent || rawContent.length > 500) {
      return res.status(422).json({ message: 'Nội dung bình luận phải từ 1 đến 500 ký tự!' })
    }

    const [rows] = await pool.query(
      `SELECT c.*, u.public_id AS user_public_id, u.full_name, u.display_name, u.avatar_url
         FROM profile_post_comments c
         INNER JOIN users u ON u.id = c.user_id
        WHERE c.id = ? AND c.post_id = ? AND c.deleted_at IS NULL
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

    res.json({
      comment: {
        id: commentId,
        postId: rows[0].post_id,
        userId: rows[0].user_public_id,
        userName: rows[0].display_name || rows[0].full_name,
        userAvatar: rows[0].avatar_url || null,
        content: mod.text,
        createdAt: rows[0].created_at ? new Date(rows[0].created_at).toISOString() : new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    })
  } catch (error) {
    next(error)
  }
}

exports.deletePostComment = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const userId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()
    const commentId = String(req.params.commentId || '').trim()

    const [rows] = await pool.query(
      `SELECT pc.id, pc.user_id, p.user_id AS post_author_id
       FROM profile_post_comments pc
       JOIN profile_posts p ON p.id = pc.post_id
       WHERE pc.id = ? AND pc.post_id = ? AND pc.deleted_at IS NULL
       LIMIT 1`,
      [commentId, postId],
    )
    const comment = rows[0]
    if (!comment) {
      return res.status(404).json({ message: 'Bình luận không tồn tại!' })
    }
    const isAdmin = req.user.role === 'admin' || req.user.role === 'owner'
    if (
      Number(comment.user_id) !== userId &&
      Number(comment.post_author_id) !== userId &&
      !isAdmin
    ) {
      return res.status(403).json({ message: 'Bạn không có quyền xóa bình luận này!' })
    }

    await pool.query('DELETE FROM profile_post_comments WHERE id = ?', [commentId])
    await pool.query(
      'UPDATE profile_posts SET comments_count = GREATEST(0, CAST(comments_count AS SIGNED) - 1) WHERE id = ?',
      [postId],
    )

    res.json({ success: true })
  } catch (error) {
    next(error)
  }
}
