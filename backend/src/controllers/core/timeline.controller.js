const crypto = require('crypto')
const { pool } = require('../../config/db')
const {
  uploadBufferToCloudinary,
  deleteStoredMedia,
  validateMediaMagicBytes,
  deliverTimelineMedia,
} = require('../../config/upload')
const {
  timelineMediaUrl, resolveTimelineStorage, createTimelineMediaHandler,
} = require('../../utils/timelineMediaAccess')
const {
  applyTextModeration,
  validateUploadFileAgainstModeration,
} = require('../../services/platformSettings.service')
const { attachMutualFriendsSummary } = require('../../utils/mutualFriends.util')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const {
  PRIVILEGED_ACCOUNT_ROLES_SQL,
  assertTargetUserAccess,
  isPrivilegedAccountRole,
} = require('../../utils/adminAccessPolicy')
const { emitToUsers } = require('../../realtime/socket')
const { sendWebPushToUsers } = require('../../services/push.service')
const logger = require('../../utils/logger')

const VALID_POST_PRIVACIES = new Set(['public', 'friends', 'only_me'])
const VALID_POST_REACTIONS = new Set(['like', 'love', 'haha', 'wow', 'sad', 'angry'])

let timelineSchemaPromise = null

async function ensureTimelineSchema() {
  if (timelineSchemaPromise) return timelineSchemaPromise

  timelineSchemaPromise = (async () => {
    try {
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS profile_posts (
          id CHAR(36) NOT NULL,
          user_id BIGINT UNSIGNED NOT NULL,
          content TEXT NULL,
          privacy ENUM('public', 'friends', 'only_me') NOT NULL DEFAULT 'public',
          likes_count INT UNSIGNED NOT NULL DEFAULT 0,
          comments_count INT UNSIGNED NOT NULL DEFAULT 0,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          deleted_at DATETIME NULL,
          PRIMARY KEY (id),
          KEY idx_profile_posts_user_created (user_id, created_at),
          KEY idx_profile_posts_privacy_created (privacy, created_at),
          CONSTRAINT fk_profile_posts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `)

      await pool.execute(`
        CREATE TABLE IF NOT EXISTS profile_post_media (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          post_id CHAR(36) NOT NULL,
          media_url VARCHAR(500) NOT NULL,
          media_public_id VARCHAR(255) NULL,
          media_type ENUM('image', 'video') NOT NULL DEFAULT 'image',
          order_index INT UNSIGNED NOT NULL DEFAULT 0,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          KEY idx_profile_post_media_post (post_id, order_index),
          CONSTRAINT fk_profile_post_media_post FOREIGN KEY (post_id) REFERENCES profile_posts (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `)

      await pool.execute(`
        CREATE TABLE IF NOT EXISTS profile_post_likes (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          post_id CHAR(36) NOT NULL,
          user_id BIGINT UNSIGNED NOT NULL,
          reaction VARCHAR(16) NOT NULL DEFAULT 'like',
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_profile_post_user_like (post_id, user_id),
          KEY idx_profile_post_likes_post (post_id),
          CONSTRAINT fk_profile_post_likes_post FOREIGN KEY (post_id) REFERENCES profile_posts (id) ON DELETE CASCADE,
          CONSTRAINT fk_profile_post_likes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `)

      await pool.execute(`
        CREATE TABLE IF NOT EXISTS profile_post_comments (
          id CHAR(36) NOT NULL,
          post_id CHAR(36) NOT NULL,
          user_id BIGINT UNSIGNED NOT NULL,
          content TEXT NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          deleted_at DATETIME NULL,
          PRIMARY KEY (id),
          KEY idx_profile_post_comments_post (post_id, created_at),
          CONSTRAINT fk_profile_post_comments_post FOREIGN KEY (post_id) REFERENCES profile_posts (id) ON DELETE CASCADE,
          CONSTRAINT fk_profile_post_comments_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `)

      await pool.execute(`
        CREATE TABLE IF NOT EXISTS user_follows (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          follower_id BIGINT UNSIGNED NOT NULL,
          following_id BIGINT UNSIGNED NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_user_follow (follower_id, following_id),
          KEY idx_user_follows_follower (follower_id),
          KEY idx_user_follows_following (following_id),
          CONSTRAINT fk_user_follows_follower FOREIGN KEY (follower_id) REFERENCES users (id) ON DELETE CASCADE,
          CONSTRAINT fk_user_follows_following FOREIGN KEY (following_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `)

      await pool.execute(`
        CREATE TABLE IF NOT EXISTS profile_post_saves (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          post_id CHAR(36) NOT NULL,
          user_id BIGINT UNSIGNED NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_profile_post_user_save (post_id, user_id),
          KEY idx_profile_post_saves_user_created (user_id, created_at),
          CONSTRAINT fk_profile_post_saves_post FOREIGN KEY (post_id) REFERENCES profile_posts (id) ON DELETE CASCADE,
          CONSTRAINT fk_profile_post_saves_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `)
    } catch (err) {
      timelineSchemaPromise = null
      logger.warn('[timeline.controller] Schema init error:', err?.message || err)
      throw err
    }
  })()

  return timelineSchemaPromise
}

async function resolveTargetUser(rawTarget) {
  const cleaned = String(rawTarget || '').trim()
  if (!cleaned) return null
  const isNumeric = /^\d+$/.test(cleaned)
  const cleanHandle = cleaned.replace(/^@/, '').toLowerCase()
  const [rows] = await pool.execute(
    `SELECT id, public_id, full_name, display_name, handle, avatar_url, role
     FROM users
     WHERE ${isNumeric ? 'id = ?' : '(public_id = ? OR handle = ?)'}
       AND is_active = 1
       AND deleted_at IS NULL
       AND deactivated_at IS NULL
     LIMIT 1`,
    isNumeric ? [Number(cleaned)] : [cleaned, cleanHandle],
  )
  return rows[0] || null
}

async function isBlockedBetween(userA, userB) {
  if (Number(userA) === Number(userB)) return false
  const [rows] = await pool.query(
    `SELECT 1 FROM contacts
     WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
       AND status = 'blocked'
     LIMIT 1`,
    [userA, userB, userB, userA],
  )
  return rows.length > 0
}

async function areAcceptedFriends(userA, userB) {
  if (Number(userA) === Number(userB)) return true
  const [rows] = await pool.query(
    `SELECT 1 FROM contacts
     WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
       AND status = 'accepted'
     LIMIT 1`,
    [userA, userB, userB, userA],
  )
  return rows.length > 0
}

async function canViewPost(viewerId, post) {
  if (!post || post.deleted_at) return false
  if (Number(post.user_id) === Number(viewerId)) return true
  if (await isBlockedBetween(viewerId, post.user_id)) return false
  if (post.privacy === 'only_me') return false
  if (post.privacy === 'friends') {
    return areAcceptedFriends(viewerId, post.user_id)
  }
  return post.privacy === 'public'
}

exports.getPostMedia = createTimelineMediaHandler({
  pool, canViewPost, assertTargetUserAccess, deliverMedia: deliverTimelineMedia,
})

async function hydratePosts(postRows, viewerId = null) {
  if (!postRows || postRows.length === 0) return []
  const postIds = postRows.map((p) => p.id)
  const placeholders = postIds.map(() => '?').join(', ')

  const [
    [mediaRows],
    [likeRows],
    [commentRows],
    saveQueryResult,
  ] = await Promise.all([
    pool.query(
      `SELECT id, post_id, media_type, order_index
       FROM profile_post_media
       WHERE post_id IN (${placeholders})
       ORDER BY order_index ASC, id ASC`,
      postIds,
    ),
    pool.query(
      `SELECT pl.post_id, pl.reaction, pl.created_at, u.public_id AS user_public_id, u.full_name, u.display_name
       FROM profile_post_likes pl
       JOIN users u ON u.id = pl.user_id
       WHERE pl.post_id IN (${placeholders})
         AND u.is_active = 1
         AND u.deleted_at IS NULL
       ORDER BY pl.created_at ASC`,
      postIds,
    ),
    pool.query(
      `SELECT pc.id, pc.post_id, pc.content, pc.created_at, pc.updated_at,
              u.public_id AS user_public_id, u.full_name, u.display_name, u.avatar_url, u.handle
       FROM profile_post_comments pc
       JOIN users u ON u.id = pc.user_id
       WHERE pc.post_id IN (${placeholders})
         AND pc.deleted_at IS NULL
         AND u.is_active = 1
         AND u.deleted_at IS NULL
       ORDER BY pc.created_at ASC`,
      postIds,
    ),
    viewerId
      ? pool.query(
          `SELECT post_id FROM profile_post_saves WHERE user_id = ? AND post_id IN (${placeholders})`,
          [Number(viewerId), ...postIds],
        )
      : Promise.resolve([[]]),
  ])

  const mediaByPost = new Map()
  for (const m of mediaRows) {
    if (!mediaByPost.has(m.post_id)) mediaByPost.set(m.post_id, [])
    mediaByPost.get(m.post_id).push(timelineMediaUrl(m))
  }

  const likesByPost = new Map()
  for (const l of likeRows) {
    if (!likesByPost.has(l.post_id)) likesByPost.set(l.post_id, [])
    likesByPost.get(l.post_id).push({
      userId: l.user_public_id,
      userName: l.display_name || l.full_name,
      type: l.reaction || 'like',
      createdAt: l.created_at,
    })
  }

  const commentsByPost = new Map()
  for (const c of commentRows) {
    if (!commentsByPost.has(c.post_id)) commentsByPost.set(c.post_id, [])
    commentsByPost.get(c.post_id).push({
      id: c.id,
      postId: c.post_id,
      userId: c.user_public_id,
      userName: c.display_name || c.full_name,
      userAvatar: c.avatar_url || null,
      userHandle: c.handle || null,
      content: c.content,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
    })
  }

  const savedPostIds = new Set()
  const [saveRows] = saveQueryResult
  for (const s of saveRows) {
    savedPostIds.add(s.post_id)
  }

  return postRows.map((p) => ({
    id: p.id,
    userId: p.author_public_id,
    authorName: p.author_display_name || p.author_full_name,
    authorAvatar: p.author_avatar_url || null,
    authorHandle: p.author_handle || null,
    authorRole: p.author_role || 'user',
    content: p.content || '',
    mediaUrls: mediaByPost.get(p.id) || [],
    privacy: p.privacy || 'public',
    reactions: likesByPost.get(p.id) || [],
    comments: commentsByPost.get(p.id) || [],
    isSaved: savedPostIds.has(p.id),
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  }))
}

async function fetchSingleHydratedPost(postId, viewerId = null) {
  const [rows] = await pool.query(
    `SELECT p.*, u.public_id AS author_public_id, u.full_name AS author_full_name,
            u.display_name AS author_display_name, u.avatar_url AS author_avatar_url,
            u.handle AS author_handle, u.role AS author_role
     FROM profile_posts p
     JOIN users u ON u.id = p.user_id
     WHERE p.id = ? AND p.deleted_at IS NULL
     LIMIT 1`,
    [postId],
  )
  if (!rows[0]) return null
  const [hydrated] = await hydratePosts(rows, viewerId)
  return hydrated
}

exports.listUserPosts = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    await ensureUserProfileColumns()
    const viewerId = Number(req.user.id)
    const target = await resolveTargetUser(req.params.userId)
    if (!target) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }

    const targetId = Number(target.id)
    const access = await assertTargetUserAccess(pool, req.user, target)
    if (!access.allowed) {
      return res.status(access.statusCode).json({ message: access.message })
    }
    const isOwner = targetId === viewerId
    if (!isOwner && (await isBlockedBetween(viewerId, targetId))) {
      return res.status(403).json({ message: 'Bạn không có quyền xem bài viết của người dùng này!' })
    }

    const isFriend = isOwner ? true : await areAcceptedFriends(viewerId, targetId)
    const rawLimit = Number(req.query.limit)
    const rawOffset = Number(req.query.offset)
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 50) : 20
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0

    const privacyFilter = isOwner
      ? '1 = 1'
      : isFriend
        ? "p.privacy IN ('public', 'friends')"
        : "p.privacy = 'public'"

    const [[[countRow]], [rows]] = await Promise.all([
      pool.query(
        `SELECT COUNT(*) AS total FROM profile_posts p WHERE p.user_id = ? AND p.deleted_at IS NULL AND ${privacyFilter}`,
        [targetId],
      ),
      pool.query(
        `SELECT p.*, u.public_id AS author_public_id, u.full_name AS author_full_name,
                u.display_name AS author_display_name, u.avatar_url AS author_avatar_url,
                u.handle AS author_handle, u.role AS author_role
         FROM profile_posts p
         JOIN users u ON u.id = p.user_id
         WHERE p.user_id = ? AND p.deleted_at IS NULL AND ${privacyFilter}
         ORDER BY p.created_at DESC
         LIMIT ? OFFSET ?`,
        [targetId, limit, offset],
      ),
    ])

    const posts = await hydratePosts(rows, viewerId)
    const total = Number(countRow?.total || 0)

    res.json({
      posts,
      total,
      hasMore: offset + posts.length < total,
    })
  } catch (error) {
    next(error)
  }
}

exports.createPost = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const userId = Number(req.user.id)
    const rawContent = typeof req.body?.content === 'string' ? req.body.content.trim() : ''
    const rawPrivacy = typeof req.body?.privacy === 'string' ? req.body.privacy.trim() : 'public'
    const files = Array.isArray(req.files) ? req.files : []

    if (!VALID_POST_PRIVACIES.has(rawPrivacy)) {
      return res.status(422).json({ message: 'Quyền riêng tư bài viết không hợp lệ!' })
    }
    if (!rawContent && files.length === 0) {
      return res.status(422).json({ message: 'Vui lòng nhập nội dung hoặc đính kèm ảnh/video!' })
    }
    if (rawContent.length > 2000) {
      return res.status(422).json({ message: 'Nội dung bài viết không được vượt quá 2000 ký tự!' })
    }
    if (files.length > 10) {
      return res.status(422).json({ message: 'Chỉ được đính kèm tối đa 10 tệp cho mỗi bài viết!' })
    }

    const mod = rawContent ? await applyTextModeration(rawContent) : { text: '', blocked: false }
    if (mod.blocked) {
      return res.status(422).json({ code: 'MODERATION_BLOCKED', message: mod.errorMessage })
    }

    // Validate all uploaded files before uploading any
    for (const file of files) {
      const isVideo = String(file.mimetype || '').startsWith('video/')
      const check = await validateUploadFileAgainstModeration(file, {
        enforceSizeLimit: true,
        ...(isVideo ? { maxSizeMBOverride: 50 } : { maxSizeMBOverride: 10 }),
      })
      if (!check.allowed) {
        return res.status(check.statusCode || 422).json({ message: check.message })
      }
      if (!validateMediaMagicBytes(file.buffer, file.mimetype)) {
        return res.status(422).json({ message: 'Nội dung tệp ảnh/video không hợp lệ!' })
      }
    }

    const uploadedMedia = await Promise.all(
      files.map(async (file) => {
        const isVideo = String(file.mimetype || '').startsWith('video/')
        const result = await uploadBufferToCloudinary(file, {
          folder: 'posts',
          privateTimeline: true,
          resourceType: isVideo ? 'video' : 'image',
          request: req,
        })
        return {
          url: result.secure_url,
          publicId: result.public_id || null,
          type: isVideo ? 'video' : 'image',
        }
      }),
    )

    const postId = crypto.randomUUID()
    await pool.query(
      `INSERT INTO profile_posts (id, user_id, content, privacy) VALUES (?, ?, ?, ?)`,
      [postId, userId, mod.text, rawPrivacy],
    )

    if (uploadedMedia.length > 0) {
      const placeholders = uploadedMedia.map(() => '(?, ?, ?, ?, ?)').join(', ')
      const values = uploadedMedia.flatMap((m, idx) => [postId, m.url, m.publicId, m.type, idx])
      await pool.query(
        `INSERT INTO profile_post_media (post_id, media_url, media_public_id, media_type, order_index)
         VALUES ${placeholders}`,
        values,
      )
    }

    const post = await fetchSingleHydratedPost(postId, userId)
    res.status(201).json({ post })
  } catch (error) {
    next(error)
  }
}

function parseKeepMediaUrls(rawBody) {
  const candidate = rawBody?.keepMediaUrls !== undefined ? rawBody.keepMediaUrls : rawBody?.mediaUrls
  if (candidate === undefined) return null
  if (Array.isArray(candidate)) return candidate.map(String)
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim()
    if (!trimmed) return []
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) return parsed.map(String)
    } catch {
      return [trimmed]
    }
  }
  return []
}

exports.updatePost = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const userId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()

    const [rows] = await pool.query(
      'SELECT * FROM profile_posts WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [postId],
    )
    const existing = rows[0]
    if (!existing || Number(existing.user_id) !== userId) {
      return res.status(404).json({ message: 'Bài viết không tồn tại hoặc bạn không có quyền chỉnh sửa!' })
    }

    const nextContent =
      req.body?.content !== undefined ? String(req.body.content).trim() : existing.content || ''
    const nextPrivacy =
      req.body?.privacy !== undefined ? String(req.body.privacy).trim() : existing.privacy
    const files = Array.isArray(req.files) ? req.files : []

    if (!VALID_POST_PRIVACIES.has(nextPrivacy)) {
      return res.status(422).json({ message: 'Quyền riêng tư bài viết không hợp lệ!' })
    }
    if (nextContent.length > 2000) {
      return res.status(422).json({ message: 'Nội dung bài viết không được vượt quá 2000 ký tự!' })
    }

    const mod = nextContent ? await applyTextModeration(nextContent) : { text: '', blocked: false }
    if (mod.blocked) {
      return res.status(422).json({ code: 'MODERATION_BLOCKED', message: mod.errorMessage })
    }

    const [currentMedia] = await pool.query(
      'SELECT id, media_url, media_public_id, media_type, order_index FROM profile_post_media WHERE post_id = ? ORDER BY order_index ASC, id ASC',
      [postId],
    )

    const requestedKeepList = parseKeepMediaUrls(req.body)
    const keepSet = requestedKeepList !== null ? new Set(requestedKeepList) : null
    const keptMedia = keepSet
      ? currentMedia.filter((m) => keepSet.has(m.media_url) || keepSet.has(timelineMediaUrl({ ...m, post_id: postId })))
      : currentMedia

    if (requestedKeepList?.some((url) => !currentMedia.some((m) =>
      m.media_url === url || timelineMediaUrl({ ...m, post_id: postId }) === url))) {
      return res.status(422).json({ message: 'Danh sách media bài viết không hợp lệ!' })
    }
    // Changing a DB visibility flag cannot revoke a legacy public Cloudinary URL.
    if (nextPrivacy !== 'public' && nextPrivacy !== existing.privacy &&
        keptMedia.some((media) => !resolveTimelineStorage(media))) {
      return res.status(409).json({
        code: 'TIMELINE_MEDIA_ROLLOUT_BLOCKED',
        message: 'Chưa thể đổi quyền riêng tư: media cũ chưa được xác minh thu hồi URL công khai. Tệp gốc được giữ nguyên.',
      })
    }

    if (keptMedia.length + files.length > 10) {
      return res.status(422).json({ message: 'Chỉ được đính kèm tối đa 10 tệp cho mỗi bài viết!' })
    }

    // Validate new uploaded files before modifying DB or deleting old media
    for (const file of files) {
      const isVideo = String(file.mimetype || '').startsWith('video/')
      const check = await validateUploadFileAgainstModeration(file, {
        enforceSizeLimit: true,
        ...(isVideo ? { maxSizeMBOverride: 50 } : { maxSizeMBOverride: 10 }),
      })
      if (!check.allowed) {
        return res.status(check.statusCode || 422).json({ message: check.message })
      }
      if (!validateMediaMagicBytes(file.buffer, file.mimetype)) {
        return res.status(422).json({ message: 'Nội dung tệp ảnh/video không hợp lệ!' })
      }
    }

    if (!mod.text && keptMedia.length === 0 && files.length === 0) {
      return res.status(422).json({ message: 'Bài viết phải có nội dung hoặc ít nhất 1 ảnh/video!' })
    }

    if (keepSet) {
      const keptIds = new Set(keptMedia.map((m) => m.id))
      const removedMedia = currentMedia.filter((m) => !keptIds.has(m.id))
      if (removedMedia.length > 0) {
        const removedIds = removedMedia.map((m) => m.id)
        await pool.query('DELETE FROM profile_post_media WHERE id IN (?)', [removedIds])
        for (const m of removedMedia) {
          void deleteStoredMedia(m.media_url, m.media_public_id, m.media_type === 'video' ? 'video' : 'image')
        }
      }
    }

    if (files.length > 0) {
      const uploadedMedia = await Promise.all(
        files.map(async (file) => {
          const isVideo = String(file.mimetype || '').startsWith('video/')
          const result = await uploadBufferToCloudinary(file, {
            folder: 'posts',
            privateTimeline: true,
            resourceType: isVideo ? 'video' : 'image',
            request: req,
          })
          return {
            url: result.secure_url,
            publicId: result.public_id || null,
            type: isVideo ? 'video' : 'image',
          }
        }),
      )

      const maxOrderIndex = keptMedia.reduce(
        (max, m) => Math.max(max, Number(m.order_index || 0)),
        -1,
      )
      const placeholders = uploadedMedia.map(() => '(?, ?, ?, ?, ?)').join(', ')
      const values = uploadedMedia.flatMap((m, idx) => [
        postId,
        m.url,
        m.publicId,
        m.type,
        maxOrderIndex + 1 + idx,
      ])
      await pool.query(
        `INSERT INTO profile_post_media (post_id, media_url, media_public_id, media_type, order_index)
         VALUES ${placeholders}`,
        values,
      )
    }

    await pool.query(
      'UPDATE profile_posts SET content = ?, privacy = ?, updated_at = NOW() WHERE id = ?',
      [mod.text, nextPrivacy, postId],
    )

    const post = await fetchSingleHydratedPost(postId, userId)
    res.json({ post })
  } catch (error) {
    next(error)
  }
}

exports.deletePost = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const userId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()

    const [rows] = await pool.query(
      'SELECT id, user_id FROM profile_posts WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [postId],
    )
    const existing = rows[0]
    if (!existing) {
      return res.status(404).json({ message: 'Bài viết không tồn tại!' })
    }
    const isAdmin = req.user.role === 'admin' || req.user.role === 'owner'
    if (Number(existing.user_id) !== userId && !isAdmin) {
      return res.status(403).json({ message: 'Bạn không có quyền xóa bài viết này!' })
    }

    const [mediaRows] = await pool.query(
      'SELECT media_url, media_public_id, media_type FROM profile_post_media WHERE post_id = ?',
      [postId],
    )

    await pool.query('DELETE FROM profile_posts WHERE id = ?', [postId])

    for (const m of mediaRows) {
      void deleteStoredMedia(m.media_url, m.media_public_id, m.media_type === 'video' ? 'video' : 'image')
    }

    res.json({ success: true, message: 'Đã xóa bài viết!' })
  } catch (error) {
    next(error)
  }
}

exports.togglePostReaction = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const userId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()
    const reactionType = VALID_POST_REACTIONS.has(req.body?.type) ? req.body.type : 'like'

    const [rows] = await pool.query(
      'SELECT * FROM profile_posts WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [postId],
    )
    if (!(await canViewPost(userId, rows[0]))) {
      return res.status(403).json({ message: 'Bạn không thể tương tác với bài viết này!' })
    }

    const [existing] = await pool.query(
      'SELECT id, reaction FROM profile_post_likes WHERE post_id = ? AND user_id = ? LIMIT 1',
      [postId, userId],
    )

    if (existing[0] && existing[0].reaction === reactionType) {
      await pool.query('DELETE FROM profile_post_likes WHERE id = ?', [existing[0].id])
      await pool.query(
        'UPDATE profile_posts SET likes_count = GREATEST(0, CAST(likes_count AS SIGNED) - 1) WHERE id = ?',
        [postId],
      )
    } else if (existing[0]) {
      await pool.query('UPDATE profile_post_likes SET reaction = ? WHERE id = ?', [reactionType, existing[0].id])
    } else {
      await pool.query(
        'INSERT INTO profile_post_likes (post_id, user_id, reaction) VALUES (?, ?, ?)',
        [postId, userId, reactionType],
      )
      await pool.query('UPDATE profile_posts SET likes_count = likes_count + 1 WHERE id = ?', [postId])

      const authorId = Number(rows[0].user_id)
      if (authorId && authorId !== userId) {
        try {
          const [authorRows] = await pool.query('SELECT public_id FROM users WHERE id = ? LIMIT 1', [authorId])
          const authorPublicId = authorRows[0]?.public_id
          const actorName = req.user.display_name || req.user.full_name
          const notifTitle = `${actorName} đã thích bài viết của bạn!`.slice(0, 160)
          const notifBody = String(rows[0].content || '').slice(0, 140)
          await pool.execute(
            `INSERT INTO notifications (user_id, actor_id, type, title, body)
             VALUES (?, ?, 'reaction', ?, ?)`,
            [authorId, userId, notifTitle, notifBody],
          )
          emitToUsers([authorId], 'notifications:changed', {
            eventType: 'post_reaction',
            actorUserId: String(userId),
          })
          sendWebPushToUsers([authorId], {
            type: 'reaction',
            title: notifTitle,
            body: notifBody || '❤️',
            tag: `post-like:${postId}:${userId}`,
            url: authorPublicId ? `/?profile=${encodeURIComponent(authorPublicId)}` : '/profile',
          }).catch(() => undefined)
        } catch {
          // Non-fatal
        }
      }
    }

    const post = await fetchSingleHydratedPost(postId, userId)
    res.json({ post })
  } catch (error) {
    next(error)
  }
}

exports.toggleSavePost = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const userId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()

    const [rows] = await pool.query(
      'SELECT id, user_id, privacy FROM profile_posts WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [postId],
    )
    const post = rows[0]
    if (!post) {
      return res.status(404).json({ message: 'Bài viết không tồn tại!' })
    }
    if (!(await canViewPost(userId, post))) {
      return res.status(403).json({ message: 'Bạn không có quyền lưu bài viết này!' })
    }

    const [existing] = await pool.query(
      'SELECT id FROM profile_post_saves WHERE post_id = ? AND user_id = ? LIMIT 1',
      [postId, userId],
    )

    let saved = false
    if (existing.length > 0) {
      await pool.query('DELETE FROM profile_post_saves WHERE id = ?', [existing[0].id])
      saved = false
    } else {
      await pool.query(
        'INSERT INTO profile_post_saves (post_id, user_id) VALUES (?, ?)',
        [postId, userId],
      )
      saved = true
    }

    res.json({ saved, postId })
  } catch (error) {
    next(error)
  }
}

exports.listSavedPosts = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    await ensureUserProfileColumns()
    const viewerId = Number(req.user.id)
    const rawLimit = Number(req.query.limit)
    const rawOffset = Number(req.query.offset)
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 50) : 20
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0

    const visibilityCondition = `
      p.deleted_at IS NULL
      AND u.is_active = 1
      AND u.deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM contacts blk
        WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = p.user_id)
            OR (blk.owner_user_id = p.user_id AND blk.contact_user_id = ?))
          AND blk.status = 'blocked'
      )
      AND (
        p.user_id = ?
        OR p.privacy = 'public'
        OR (
          p.privacy = 'friends'
          AND EXISTS (
            SELECT 1 FROM contacts cf
            WHERE cf.status = 'accepted'
              AND ((cf.owner_user_id = ? AND cf.contact_user_id = p.user_id)
                OR (cf.owner_user_id = p.user_id AND cf.contact_user_id = ?))
          )
        )
      )
    `

    const [[[countRow]], [rows]] = await Promise.all([
      pool.query(
        `SELECT COUNT(*) AS total
         FROM profile_post_saves ps
         JOIN profile_posts p ON p.id = ps.post_id
         JOIN users u ON u.id = p.user_id
         WHERE ps.user_id = ? AND ${visibilityCondition}`,
        [viewerId, viewerId, viewerId, viewerId, viewerId, viewerId],
      ),
      pool.query(
        `SELECT p.*, u.public_id AS author_public_id, u.full_name AS author_full_name,
                u.display_name AS author_display_name, u.avatar_url AS author_avatar_url,
                u.handle AS author_handle, u.role AS author_role
         FROM profile_post_saves ps
         JOIN profile_posts p ON p.id = ps.post_id
         JOIN users u ON u.id = p.user_id
         WHERE ps.user_id = ? AND ${visibilityCondition}
         ORDER BY ps.created_at DESC
         LIMIT ? OFFSET ?`,
        [viewerId, viewerId, viewerId, viewerId, viewerId, viewerId, limit, offset],
      ),
    ])

    const posts = await hydratePosts(rows, viewerId)
    const total = Number(countRow?.total || 0)

    res.json({
      posts,
      total,
      hasMore: offset + posts.length < total,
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

exports.getFollowStats = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const viewerId = Number(req.user.id)
    const target = await resolveTargetUser(req.params.userId)
    if (!target) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }
    const access = await assertTargetUserAccess(pool, req.user, target)
    if (!access.allowed) {
      return res.status(access.statusCode).json({ message: access.message })
    }
    const targetId = Number(target.id)

    const [[[flrRow]], [[flgRow]], followCheckResult] = await Promise.all([
      pool.query('SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?', [targetId]),
      pool.query('SELECT COUNT(*) AS cnt FROM user_follows WHERE follower_id = ?', [targetId]),
      viewerId !== targetId
        ? pool.query(
            'SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
            [viewerId, targetId],
          )
        : Promise.resolve([[]]),
    ])
    const isFollowing = Array.isArray(followCheckResult[0]) && followCheckResult[0].length > 0

    res.json({
      followersCount: Number(flrRow?.cnt || 0),
      followingCount: Number(flgRow?.cnt || 0),
      isFollowing,
    })
  } catch (error) {
    next(error)
  }
}

exports.toggleFollow = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const viewerId = Number(req.user.id)
    const target = await resolveTargetUser(req.params.userId)
    if (!target) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }
    const access = await assertTargetUserAccess(pool, req.user, target)
    if (!access.allowed) {
      return res.status(access.statusCode).json({ message: access.message })
    }
    const targetId = Number(target.id)
    if (targetId === viewerId) {
      return res.status(400).json({ message: 'Không thể tự theo dõi chính mình!' })
    }
    if (await isBlockedBetween(viewerId, targetId)) {
      return res.status(403).json({ message: 'Không thể theo dõi người dùng bị chặn!' })
    }

    const [existing] = await pool.query(
      'SELECT id FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
      [viewerId, targetId],
    )
    let isFollowing = false
    if (existing[0]) {
      await pool.query('DELETE FROM user_follows WHERE id = ?', [existing[0].id])
      isFollowing = false
    } else {
      await pool.query('INSERT INTO user_follows (follower_id, following_id) VALUES (?, ?)', [viewerId, targetId])
      isFollowing = true
    }

    const [[flrRow]] = await pool.query('SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?', [targetId])
    const [[flgRow]] = await pool.query('SELECT COUNT(*) AS cnt FROM user_follows WHERE follower_id = ?', [targetId])

    res.json({
      isFollowing,
      stats: {
        followersCount: Number(flrRow?.cnt || 0),
        followingCount: Number(flgRow?.cnt || 0),
        isFollowing,
      },
    })
  } catch (error) {
    next(error)
  }
}

async function mapSocialUserList(viewerId, rows) {
  const enriched = await attachMutualFriendsSummary(viewerId, rows)
  return enriched.map((row) => ({
    id: row.public_id,
    userId: Number(row.id),
    fullName: row.full_name,
    displayName: row.display_name || row.full_name,
    handle: row.handle || null,
    email: null,
    phone: null,
    avatarUrl: row.avatar_url || null,
    bio: row.show_bio === undefined || Boolean(row.show_bio) ? row.bio || null : null,
    statusMessage: null,
    presence:
      row.show_activity_status === undefined || Boolean(row.show_activity_status)
        ? row.presence === 'online'
          ? row.last_seen_at && Date.now() - new Date(row.last_seen_at).getTime() <= 120_000
            ? 'online'
            : 'offline'
          : row.presence || 'offline'
        : 'offline',
    friendshipStatus: row.friendship_status || 'none',
    requestDirection: null,
    nickname: row.nickname || null,
    contactId: row.contact_id ? String(row.contact_id) : null,
    isFollowing: Boolean(row.viewer_is_following),
    mutualCount: row.mutualCount || 0,
    mutualPreviews: row.mutualPreviews || [],
  }))
}

exports.listFollowers = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    await ensureUserProfileColumns()
    const viewerId = Number(req.user.id)
    const target = await resolveTargetUser(req.params.userId)
    if (!target) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }
    const access = await assertTargetUserAccess(pool, req.user, target)
    if (!access.allowed) {
      return res.status(access.statusCode).json({ message: access.message })
    }
    const targetId = Number(target.id)
    if (viewerId !== targetId && (await isBlockedBetween(viewerId, targetId))) {
      return res.status(403).json({ message: 'Không thể xem danh sách người theo dõi này!' })
    }

    const viewerIsPrivileged = isPrivilegedAccountRole(req.user.role)
    const [rows] = await pool.query(
      `SELECT u.id, u.public_id, u.full_name, u.display_name, u.handle, u.avatar_url,
              u.bio, u.presence, u.last_seen_at, u.show_activity_status, u.show_bio,
              c.id AS contact_id, c.status AS friendship_status, c.nickname,
              EXISTS (
                SELECT 1 FROM user_follows vf WHERE vf.follower_id = ? AND vf.following_id = u.id
              ) AS viewer_is_following
       FROM user_follows uf
       JOIN users u ON u.id = uf.follower_id
       LEFT JOIN contacts c ON c.owner_user_id = ? AND c.contact_user_id = u.id
       WHERE uf.following_id = ?
         AND u.is_active = 1
         AND u.deleted_at IS NULL
         AND (? = 1 OR u.id = ? OR u.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL}) OR c.status = 'accepted')
         AND NOT EXISTS (
           SELECT 1 FROM contacts blk
           WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = u.id)
               OR (blk.owner_user_id = u.id AND blk.contact_user_id = ?))
             AND blk.status = 'blocked'
         )
       ORDER BY uf.created_at DESC
       LIMIT 100`,
      [viewerId, viewerId, targetId, viewerIsPrivileged ? 1 : 0, viewerId, viewerId, viewerId],
    )

    res.json({ users: await mapSocialUserList(viewerId, rows) })
  } catch (error) {
    next(error)
  }
}

exports.listFollowing = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    await ensureUserProfileColumns()
    const viewerId = Number(req.user.id)
    const target = await resolveTargetUser(req.params.userId)
    if (!target) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }
    const access = await assertTargetUserAccess(pool, req.user, target)
    if (!access.allowed) {
      return res.status(access.statusCode).json({ message: access.message })
    }
    const targetId = Number(target.id)
    if (viewerId !== targetId && (await isBlockedBetween(viewerId, targetId))) {
      return res.status(403).json({ message: 'Không thể xem danh sách đang theo dõi này!' })
    }

    const viewerIsPrivileged = isPrivilegedAccountRole(req.user.role)
    const [rows] = await pool.query(
      `SELECT u.id, u.public_id, u.full_name, u.display_name, u.handle, u.avatar_url,
              u.bio, u.presence, u.last_seen_at, u.show_activity_status, u.show_bio,
              c.id AS contact_id, c.status AS friendship_status, c.nickname,
              EXISTS (
                SELECT 1 FROM user_follows vf WHERE vf.follower_id = ? AND vf.following_id = u.id
              ) AS viewer_is_following
       FROM user_follows uf
       JOIN users u ON u.id = uf.following_id
       LEFT JOIN contacts c ON c.owner_user_id = ? AND c.contact_user_id = u.id
       WHERE uf.follower_id = ?
         AND u.is_active = 1
         AND u.deleted_at IS NULL
         AND (? = 1 OR u.id = ? OR u.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL}) OR c.status = 'accepted')
         AND NOT EXISTS (
           SELECT 1 FROM contacts blk
           WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = u.id)
               OR (blk.owner_user_id = u.id AND blk.contact_user_id = ?))
             AND blk.status = 'blocked'
         )
       ORDER BY uf.created_at DESC
       LIMIT 100`,
      [viewerId, viewerId, targetId, viewerIsPrivileged ? 1 : 0, viewerId, viewerId, viewerId],
    )

    res.json({ users: await mapSocialUserList(viewerId, rows) })
  } catch (error) {
    next(error)
  }
}

exports.listUserFriends = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    await ensureUserProfileColumns()
    const viewerId = Number(req.user.id)
    const target = await resolveTargetUser(req.params.userId)
    if (!target) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }
    const access = await assertTargetUserAccess(pool, req.user, target)
    if (!access.allowed) {
      return res.status(access.statusCode).json({ message: access.message })
    }
    const targetId = Number(target.id)
    if (viewerId !== targetId && (await isBlockedBetween(viewerId, targetId))) {
      return res.status(403).json({ message: 'Không thể xem danh sách bạn bè này!' })
    }

    const viewerIsPrivileged = isPrivilegedAccountRole(req.user.role)
    const [rows] = await pool.query(
      `SELECT u.id, u.public_id, u.full_name, u.display_name, u.handle, u.avatar_url,
              u.bio, u.presence, u.last_seen_at, u.show_activity_status, u.show_bio,
              vc.id AS contact_id, vc.status AS friendship_status, vc.nickname,
              EXISTS (
                SELECT 1 FROM user_follows vf WHERE vf.follower_id = ? AND vf.following_id = u.id
              ) AS viewer_is_following
       FROM contacts tc
       JOIN users u ON u.id = tc.contact_user_id
       LEFT JOIN contacts vc ON vc.owner_user_id = ? AND vc.contact_user_id = u.id
       WHERE tc.owner_user_id = ?
         AND tc.status = 'accepted'
         AND u.is_active = 1
         AND u.deleted_at IS NULL
         AND (? = 1 OR u.id = ? OR u.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL}) OR vc.status = 'accepted')
         AND NOT EXISTS (
           SELECT 1 FROM contacts blk
           WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = u.id)
               OR (blk.owner_user_id = u.id AND blk.contact_user_id = ?))
             AND blk.status = 'blocked'
         )
       ORDER BY u.full_name ASC
       LIMIT 100`,
      [viewerId, viewerId, targetId, viewerIsPrivileged ? 1 : 0, viewerId, viewerId, viewerId],
    )

    res.json({ friends: await mapSocialUserList(viewerId, rows) })
  } catch (error) {
    next(error)
  }
}

exports.ensureTimelineSchema = ensureTimelineSchema
