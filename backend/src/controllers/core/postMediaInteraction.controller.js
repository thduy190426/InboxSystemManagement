const crypto = require('crypto')
const { pool: defaultPool } = require('../../config/db')
const { applyTextModeration: defaultApplyTextModeration } = require('../../services/platformSettings.service')
const { ensureUserProfileColumns: defaultEnsureUserProfileColumns } = require('../../utils/userProfileColumns')
const { resolveVerifiedBadge: defaultResolveVerifiedBadge } = require('../../utils/userDto')
const { assertTargetUserAccess: defaultAssertTargetUserAccess } = require('../../utils/adminAccessPolicy')
const { emitToUsers: defaultEmitToUsers } = require('../../realtime/socket')
const { sendWebPushToUsers: defaultSendWebPushToUsers } = require('../../services/push.service')
const {
  ensureTimelineSchema: defaultEnsureTimelineSchema,
  canViewPost: defaultCanViewPost,
} = require('./timeline.controller')

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const VALID_MEDIA_REACTIONS = new Set(['like', 'love', 'haha', 'wow', 'sad', 'angry'])
const MAX_MEDIA_COMMENT_LENGTH = 500
const MAX_COMMENTS_LIMIT = 50
const DEFAULT_COMMENTS_LIMIT = 20

const VISIBLE_USER_SQL = `
  u.is_active = 1
  AND u.deleted_at IS NULL
  AND u.deactivated_at IS NULL
  AND u.deletion_scheduled_at IS NULL
`

function parsePositiveIntId(raw) {
  const str = String(raw || '').trim()
  if (!/^[1-9][0-9]{0,19}$/.test(str)) return null
  const num = Number(str)
  return Number.isSafeInteger(num) && num > 0 ? num : null
}

function isValidUuid(raw) {
  return typeof raw === 'string' && UUID_RE.test(raw.trim())
}

function isPrivilegedRole(role) {
  const normalized = String(role || '').toLowerCase()
  return normalized === 'admin' || normalized === 'owner'
}

function createPostMediaInteractionController(overrides = {}) {
  const pool = overrides.pool || defaultPool
  const canViewPost = overrides.canViewPost || defaultCanViewPost
  const assertTargetUserAccess = overrides.assertTargetUserAccess || defaultAssertTargetUserAccess
  const applyTextModeration = overrides.applyTextModeration || defaultApplyTextModeration
  const ensureTimelineSchema = overrides.ensureTimelineSchema || defaultEnsureTimelineSchema
  const ensureUserProfileColumns = overrides.ensureUserProfileColumns || defaultEnsureUserProfileColumns
  const resolveVerifiedBadge = overrides.resolveVerifiedBadge || defaultResolveVerifiedBadge
  const emitToUsers = overrides.emitToUsers || defaultEmitToUsers
  const sendWebPushToUsers = overrides.sendWebPushToUsers || defaultSendWebPushToUsers

  async function resolveAccessiblePost(viewerUser, postId) {
    if (!isValidUuid(postId)) {
      return {
        ok: false,
        statusCode: 404,
        code: 'POST_NOT_FOUND',
        message: 'Bài viết không tồn tại hoặc đã bị xóa',
      }
    }

    const [rows] = await pool.query(
      `SELECT p.id, p.user_id, p.content, p.privacy, p.deleted_at,
              u.role AS author_role, u.public_id AS author_public_id
       FROM profile_posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ?
         AND p.deleted_at IS NULL
         AND ${VISIBLE_USER_SQL}
       LIMIT 1`,
      [postId],
    )
    const post = rows?.[0]
    if (!post) {
      return {
        ok: false,
        statusCode: 404,
        code: 'POST_NOT_FOUND',
        message: 'Bài viết không tồn tại hoặc đã bị xóa',
      }
    }

    const access = await assertTargetUserAccess(pool, viewerUser, {
      id: post.user_id,
      role: post.author_role,
    })
    if (!access.allowed) {
      return {
        ok: false,
        statusCode: access.statusCode || 403,
        code: 'POST_ACCESS_DENIED',
        message: access.message || 'Bạn không có quyền xem nội dung này',
      }
    }

    const allowed = await canViewPost(Number(viewerUser.id), post)
    if (!allowed) {
      return {
        ok: false,
        statusCode: 403,
        code: 'POST_ACCESS_DENIED',
        message: 'Bạn không có quyền xem hoặc tương tác với nội dung này',
      }
    }

    return { ok: true, post }
  }

  async function resolveAccessiblePostMedia(viewerUser, postId, rawMediaId) {
    const postCheck = await resolveAccessiblePost(viewerUser, postId)
    if (!postCheck.ok) return postCheck

    const mediaId = parsePositiveIntId(rawMediaId)
    if (!mediaId) {
      return {
        ok: false,
        statusCode: 404,
        code: 'MEDIA_NOT_FOUND',
        message: 'Không tìm thấy ảnh hoặc video trong bài viết này',
      }
    }

    const [mediaRows] = await pool.query(
      `SELECT id, post_id, media_type, order_index
       FROM profile_post_media
       WHERE id = ? AND post_id = ?
       LIMIT 1`,
      [mediaId, postCheck.post.id],
    )
    const media = mediaRows?.[0]
    if (!media) {
      return {
        ok: false,
        statusCode: 404,
        code: 'MEDIA_NOT_FOUND',
        message: 'Không tìm thấy ảnh hoặc video trong bài viết này',
      }
    }

    return { ok: true, post: postCheck.post, media }
  }

  async function fetchReactionsSnapshot(postId, mediaId, viewerId) {
    const [rows] = await pool.query(
      `SELECT l.user_id, l.reaction, l.created_at,
              u.public_id AS user_public_id,
              u.full_name, u.display_name, u.avatar_url, u.handle,
              u.role AS user_role, u.is_verified_badge AS user_verified_badge
       FROM profile_post_media_likes l
       JOIN users u ON u.id = l.user_id
       WHERE l.post_id = ?
         AND l.media_id = ?
         AND ${VISIBLE_USER_SQL}
         AND NOT EXISTS (
           SELECT 1 FROM contacts cb
           WHERE cb.status = 'blocked'
             AND ((cb.owner_user_id = ? AND cb.contact_user_id = l.user_id)
               OR (cb.owner_user_id = l.user_id AND cb.contact_user_id = ?))
         )
       ORDER BY l.created_at DESC`,
      [postId, mediaId, viewerId, viewerId],
    )

    const summary = {}
    let myReaction = null
    const reactions = []
    for (const row of rows || []) {
      const type = VALID_MEDIA_REACTIONS.has(row.reaction) ? row.reaction : 'like'
      summary[type] = (summary[type] || 0) + 1
      if (Number(row.user_id) === Number(viewerId)) {
        myReaction = type
      }
      reactions.push({
        userId: String(row.user_public_id || row.user_id),
        userName: row.display_name || row.full_name || 'Người dùng',
        userAvatar: row.avatar_url || null,
        userHandle: row.handle || null,
        userRole: row.user_role || null,
        userVerifiedBadge: resolveVerifiedBadge(row.user_role, row.user_verified_badge),
        type,
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || ''),
      })
    }

    return {
      reactionsCount: reactions.length,
      reactionSummary: summary,
      myReaction,
      reactions: reactions.slice(0, 30),
    }
  }

  function mapMediaCommentRow(row, viewerId, postAuthorId, isAdmin) {
    return {
      id: String(row.id),
      postId: String(row.post_id),
      mediaId: Number(row.media_id),
      userId: String(row.user_public_id || row.user_id),
      userName: row.display_name || row.full_name || 'Người dùng',
      userAvatar: row.avatar_url || null,
      userHandle: row.handle || null,
      userRole: row.user_role || null,
      userVerifiedBadge: resolveVerifiedBadge(row.user_role, row.user_verified_badge),
      isPostAuthor: Number(row.user_id) === Number(postAuthorId),
      content: String(row.content || ''),
      canDelete:
        Number(row.user_id) === Number(viewerId) ||
        Number(postAuthorId) === Number(viewerId) ||
        Boolean(isAdmin),
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || ''),
      updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at || ''),
    }
  }

  async function getPostMediaSummary(req, res, next) {
    try {
      await ensureTimelineSchema()
      await ensureUserProfileColumns()
      const viewerId = Number(req.user.id)
      const postId = String(req.params.postId || '').trim()

      const postCheck = await resolveAccessiblePost(req.user, postId)
      if (!postCheck.ok) {
        return res.status(postCheck.statusCode).json({
          code: postCheck.code,
          message: postCheck.message,
        })
      }

      const [mediaRows] = await pool.query(
        'SELECT id FROM profile_post_media WHERE post_id = ? ORDER BY order_index ASC, id ASC',
        [postId],
      )
      const byMediaId = {}
      for (const m of mediaRows || []) {
        byMediaId[String(m.id)] = {
          mediaId: Number(m.id),
          reactionsCount: 0,
          commentsCount: 0,
          myReaction: null,
          reactionSummary: {},
        }
      }

      if ((mediaRows || []).length > 0) {
        const [[likeRows], [commentCountRows]] = await Promise.all([
          pool.query(
            `SELECT l.media_id, l.user_id, l.reaction
             FROM profile_post_media_likes l
             JOIN users u ON u.id = l.user_id
             WHERE l.post_id = ?
               AND ${VISIBLE_USER_SQL}
               AND NOT EXISTS (
                 SELECT 1 FROM contacts cb
                 WHERE cb.status = 'blocked'
                   AND ((cb.owner_user_id = ? AND cb.contact_user_id = l.user_id)
                     OR (cb.owner_user_id = l.user_id AND cb.contact_user_id = ?))
               )`,
            [postId, viewerId, viewerId],
          ),
          pool.query(
            `SELECT c.media_id, COUNT(*) AS cnt
             FROM profile_post_media_comments c
             JOIN users u ON u.id = c.user_id
             WHERE c.post_id = ?
               AND c.deleted_at IS NULL
               AND ${VISIBLE_USER_SQL}
               AND NOT EXISTS (
                 SELECT 1 FROM contacts cb
                 WHERE cb.status = 'blocked'
                   AND ((cb.owner_user_id = ? AND cb.contact_user_id = c.user_id)
                     OR (cb.owner_user_id = c.user_id AND cb.contact_user_id = ?))
               )
             GROUP BY c.media_id`,
            [postId, viewerId, viewerId],
          ),
        ])

        for (const row of likeRows || []) {
          const entry = byMediaId[String(row.media_id)]
          if (!entry) continue
          const type = VALID_MEDIA_REACTIONS.has(row.reaction) ? row.reaction : 'like'
          entry.reactionsCount += 1
          entry.reactionSummary[type] = (entry.reactionSummary[type] || 0) + 1
          if (Number(row.user_id) === viewerId) {
            entry.myReaction = type
          }
        }

        for (const row of commentCountRows || []) {
          const entry = byMediaId[String(row.media_id)]
          if (!entry) continue
          entry.commentsCount = Number(row.cnt || 0)
        }
      }

      return res.json({ postId, byMediaId })
    } catch (error) {
      next(error)
    }
  }

  async function getPostMediaInteractions(req, res, next) {
    try {
      await ensureTimelineSchema()
      await ensureUserProfileColumns()
      const viewerId = Number(req.user.id)
      const isAdmin = isPrivilegedRole(req.user.role)
      const postId = String(req.params.postId || '').trim()
      const rawMediaId = req.params.mediaId

      const check = await resolveAccessiblePostMedia(req.user, postId, rawMediaId)
      if (!check.ok) {
        return res.status(check.statusCode).json({
          code: check.code,
          message: check.message,
        })
      }

      const rawLimit = Number(req.query?.limit)
      const rawOffset = Number(req.query?.offset)
      const limit =
        Number.isInteger(rawLimit) && rawLimit > 0
          ? Math.min(rawLimit, MAX_COMMENTS_LIMIT)
          : DEFAULT_COMMENTS_LIMIT
      const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0

      const mediaId = Number(check.media.id)
      const [reactionSnap, [[countRow]], [commentRows]] = await Promise.all([
        fetchReactionsSnapshot(postId, mediaId, viewerId),
        pool.query(
          `SELECT COUNT(*) AS total
           FROM profile_post_media_comments c
           JOIN users u ON u.id = c.user_id
           WHERE c.post_id = ?
             AND c.media_id = ?
             AND c.deleted_at IS NULL
             AND ${VISIBLE_USER_SQL}
             AND NOT EXISTS (
               SELECT 1 FROM contacts cb
               WHERE cb.status = 'blocked'
                 AND ((cb.owner_user_id = ? AND cb.contact_user_id = c.user_id)
                   OR (cb.owner_user_id = c.user_id AND cb.contact_user_id = ?))
             )`,
          [postId, mediaId, viewerId, viewerId],
        ),
        pool.query(
          `SELECT c.id, c.post_id, c.media_id, c.user_id, c.content, c.created_at, c.updated_at,
                  u.public_id AS user_public_id,
                  u.full_name, u.display_name, u.avatar_url, u.handle,
                  u.role AS user_role, u.is_verified_badge AS user_verified_badge
           FROM profile_post_media_comments c
           JOIN users u ON u.id = c.user_id
           WHERE c.post_id = ?
             AND c.media_id = ?
             AND c.deleted_at IS NULL
             AND ${VISIBLE_USER_SQL}
             AND NOT EXISTS (
               SELECT 1 FROM contacts cb
               WHERE cb.status = 'blocked'
                 AND ((cb.owner_user_id = ? AND cb.contact_user_id = c.user_id)
                   OR (cb.owner_user_id = c.user_id AND cb.contact_user_id = ?))
             )
           ORDER BY c.created_at ASC, c.id ASC
           LIMIT ? OFFSET ?`,
          [postId, mediaId, viewerId, viewerId, limit, offset],
        ),
      ])

      const commentsCount = Number(countRow?.total || 0)
      const comments = (commentRows || []).map((row) =>
        mapMediaCommentRow(row, viewerId, check.post.user_id, isAdmin),
      )

      return res.json({
        postId,
        mediaId,
        reactionsCount: reactionSnap.reactionsCount,
        reactionSummary: reactionSnap.reactionSummary,
        myReaction: reactionSnap.myReaction,
        reactions: reactionSnap.reactions,
        comments,
        commentsCount,
        hasMoreComments: offset + comments.length < commentsCount,
      })
    } catch (error) {
      next(error)
    }
  }

  async function togglePostMediaReaction(req, res, next) {
    try {
      await ensureTimelineSchema()
      await ensureUserProfileColumns()
      const viewerId = Number(req.user.id)
      const postId = String(req.params.postId || '').trim()
      const rawMediaId = req.params.mediaId
      const reactionType = String(req.body?.type || 'like').trim().toLowerCase()

      if (!VALID_MEDIA_REACTIONS.has(reactionType)) {
        return res.status(422).json({ message: 'Loại cảm xúc không hợp lệ' })
      }

      const check = await resolveAccessiblePostMedia(req.user, postId, rawMediaId)
      if (!check.ok) {
        return res.status(check.statusCode).json({
          code: check.code,
          message: check.message,
        })
      }

      const mediaId = Number(check.media.id)
      const [existing] = await pool.query(
        'SELECT id, reaction FROM profile_post_media_likes WHERE media_id = ? AND user_id = ? LIMIT 1',
        [mediaId, viewerId],
      )

      if (existing?.[0] && existing[0].reaction === reactionType) {
        await pool.query('DELETE FROM profile_post_media_likes WHERE id = ?', [existing[0].id])
      } else if (existing?.[0]) {
        await pool.query('UPDATE profile_post_media_likes SET reaction = ? WHERE id = ?', [
          reactionType,
          existing[0].id,
        ])
      } else {
        await pool.query(
          'INSERT INTO profile_post_media_likes (post_id, media_id, user_id, reaction) VALUES (?, ?, ?, ?)',
          [postId, mediaId, viewerId, reactionType],
        )

        const authorId = Number(check.post.user_id)
        if (authorId && authorId !== viewerId) {
          try {
            const actorName = req.user.display_name || req.user.full_name || 'Người dùng'
            const notifTitle = `${actorName} đã bày tỏ cảm xúc với một ảnh trong bài viết của bạn`.slice(0, 160)
            const notifBody = String(check.post.content || '').slice(0, 140)
            await pool.execute(
              `INSERT INTO notifications (user_id, actor_id, type, action_type, post_id, title, body)
               VALUES (?, ?, 'reaction', 'post_reaction', ?, ?, ?)`,
              [authorId, viewerId, postId, notifTitle, notifBody],
            )
            emitToUsers([authorId], 'notifications:changed', {
              eventType: 'post_media_reaction',
              postId,
              mediaId,
              actorUserId: String(viewerId),
            })
            sendWebPushToUsers([authorId], {
              type: 'reaction',
              title: notifTitle,
              body: notifBody || '❤️',
              tag: `post-media-like:${postId}:${mediaId}:${viewerId}`,
              url: `/post/${encodeURIComponent(postId)}?media=${mediaId}`,
            }).catch(() => undefined)
          } catch {
            // Non-fatal notification delivery failure
          }
        }
      }

      const snapshot = await fetchReactionsSnapshot(postId, mediaId, viewerId)
      return res.json({
        postId,
        mediaId,
        ...snapshot,
      })
    } catch (error) {
      next(error)
    }
  }

  async function addPostMediaComment(req, res, next) {
    try {
      await ensureTimelineSchema()
      await ensureUserProfileColumns()
      const viewerId = Number(req.user.id)
      const isAdmin = isPrivilegedRole(req.user.role)
      const postId = String(req.params.postId || '').trim()
      const rawMediaId = req.params.mediaId
      const rawContent = typeof req.body?.content === 'string' ? req.body.content.trim() : ''

      if (!rawContent) {
        return res.status(422).json({ message: 'Vui lòng nhập nội dung bình luận' })
      }
      if (rawContent.length > MAX_MEDIA_COMMENT_LENGTH) {
        return res.status(422).json({
          message: `Bình luận không được vượt quá ${MAX_MEDIA_COMMENT_LENGTH} ký tự`,
        })
      }

      const check = await resolveAccessiblePostMedia(req.user, postId, rawMediaId)
      if (!check.ok) {
        return res.status(check.statusCode).json({
          code: check.code,
          message: check.message,
        })
      }

      const mod = await applyTextModeration(rawContent)
      if (mod.blocked) {
        return res.status(422).json({ code: 'MODERATION_BLOCKED', message: mod.errorMessage })
      }

      const mediaId = Number(check.media.id)
      const commentId = crypto.randomUUID()
      await pool.query(
        `INSERT INTO profile_post_media_comments (id, post_id, media_id, user_id, content)
         VALUES (?, ?, ?, ?, ?)`,
        [commentId, postId, mediaId, viewerId, mod.text],
      )

      const [[createdRows], [[countRow]]] = await Promise.all([
        pool.query(
          `SELECT c.id, c.post_id, c.media_id, c.user_id, c.content, c.created_at, c.updated_at,
                  u.public_id AS user_public_id,
                  u.full_name, u.display_name, u.avatar_url, u.handle,
                  u.role AS user_role, u.is_verified_badge AS user_verified_badge
           FROM profile_post_media_comments c
           JOIN users u ON u.id = c.user_id
           WHERE c.id = ?
           LIMIT 1`,
          [commentId],
        ),
        pool.query(
          `SELECT COUNT(*) AS total
           FROM profile_post_media_comments
           WHERE post_id = ? AND media_id = ? AND deleted_at IS NULL`,
          [postId, mediaId],
        ),
      ])

      const authorId = Number(check.post.user_id)
      if (authorId && authorId !== viewerId) {
        try {
          const actorName = req.user.display_name || req.user.full_name || 'Người dùng'
          const notifTitle = `${actorName} đã bình luận về một ảnh trong bài viết của bạn`.slice(0, 160)
          const notifBody = String(mod.text || '').slice(0, 140)
          await pool.execute(
            `INSERT INTO notifications (user_id, actor_id, type, action_type, post_id, title, body)
             VALUES (?, ?, 'comment', 'post_comment', ?, ?, ?)`,
            [authorId, viewerId, postId, notifTitle, notifBody],
          )
          emitToUsers([authorId], 'notifications:changed', {
            eventType: 'post_media_comment',
            postId,
            mediaId,
            commentId,
            actorUserId: String(viewerId),
          })
          sendWebPushToUsers([authorId], {
            type: 'comment',
            title: notifTitle,
            body: notifBody,
            tag: `post-media-comment:${postId}:${mediaId}:${commentId}`,
            url: `/post/${encodeURIComponent(postId)}?media=${mediaId}`,
          }).catch(() => undefined)
        } catch {
          // Non-fatal
        }
      }

      const comment = createdRows?.[0]
        ? mapMediaCommentRow(createdRows[0], viewerId, check.post.user_id, isAdmin)
        : null

      return res.status(201).json({
        comment,
        commentsCount: Number(countRow?.total || 0),
      })
    } catch (error) {
      next(error)
    }
  }

  async function deletePostMediaComment(req, res, next) {
    try {
      await ensureTimelineSchema()
      const viewerId = Number(req.user.id)
      const isAdmin = isPrivilegedRole(req.user.role)
      const postId = String(req.params.postId || '').trim()
      const rawMediaId = req.params.mediaId
      const commentId = String(req.params.commentId || '').trim()

      if (!isValidUuid(commentId)) {
        return res.status(404).json({ message: 'Không tìm thấy bình luận' })
      }

      const check = await resolveAccessiblePostMedia(req.user, postId, rawMediaId)
      if (!check.ok) {
        return res.status(check.statusCode).json({
          code: check.code,
          message: check.message,
        })
      }

      const mediaId = Number(check.media.id)
      const [rows] = await pool.query(
        `SELECT id, user_id
         FROM profile_post_media_comments
         WHERE id = ? AND post_id = ? AND media_id = ? AND deleted_at IS NULL
         LIMIT 1`,
        [commentId, postId, mediaId],
      )
      const comment = rows?.[0]
      if (!comment) {
        return res.status(404).json({ message: 'Không tìm thấy bình luận' })
      }

      const canDelete =
        Number(comment.user_id) === viewerId ||
        Number(check.post.user_id) === viewerId ||
        isAdmin
      if (!canDelete) {
        return res.status(403).json({ message: 'Bạn không có quyền xóa bình luận này' })
      }

      await pool.query(
        'UPDATE profile_post_media_comments SET deleted_at = NOW() WHERE id = ?',
        [commentId],
      )

      const [[countRow]] = await pool.query(
        `SELECT COUNT(*) AS total
         FROM profile_post_media_comments
         WHERE post_id = ? AND media_id = ? AND deleted_at IS NULL`,
        [postId, mediaId],
      )

      return res.json({
        success: true,
        commentId,
        commentsCount: Number(countRow?.total || 0),
      })
    } catch (error) {
      next(error)
    }
  }

  return {
    resolveAccessiblePost,
    resolveAccessiblePostMedia,
    getPostMediaSummary,
    getPostMediaInteractions,
    togglePostMediaReaction,
    addPostMediaComment,
    deletePostMediaComment,
  }
}

const defaultController = createPostMediaInteractionController()

module.exports = {
  ...defaultController,
  createPostMediaInteractionController,
  parsePositiveIntId,
  VALID_MEDIA_REACTIONS,
}
