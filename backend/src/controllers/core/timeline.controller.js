const crypto = require('crypto');
const { pool } = require('../../config/db');
const {
  uploadBufferToCloudinary,
  readUploadHeaderBytes,
  cleanupTempUploadFiles,
  deleteStoredMedia,
  validateMediaMagicBytes,
  deliverTimelineMedia,
} = require('../../config/upload');
const {
  timelineMediaUrl,
  resolveTimelineStorage,
  createTimelineMediaHandler,
} = require('../../utils/timelineMediaAccess');
const {
  applyTextModeration,
  validateUploadFileAgainstModeration,
} = require('../../services/platformSettings.service');
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns');
const { resolveVerifiedBadge } = require('../../utils/userDto');
const { assertTargetUserAccess } = require('../../utils/adminAccessPolicy');
const { ROLE_RANK } = require('../../services/admin/adminFormatters.service');
const { emitToUsers } = require('../../realtime/socket');
const { sendWebPushToUsers } = require('../../services/push.service');
const {
  buildUpgradeRequiredPayload,
  getEntitlements,
  getPlanDefinition,
  resolveEffectiveTier,
} = require('../../services/subscriptions/subscriptionPlans');
const {
  normalizePostLocation,
  serializePostLocation,
} = require('../../services/postPlaces.service');
const {
  createPostTagManagementHandlers,
  finalizeNewMediaTagBindings,
  hydratePostTagsForPosts,
  parseTaggedUsersInput,
  resolveAndValidatePostTags,
  syncPostTags,
} = require('./postMeta.controller');
const logger = require('../../utils/logger');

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
       AND deletion_scheduled_at IS NULL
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

const FEED_CURSOR_DATETIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/

function encodeFeedCursor(createdAtSql, id) {
  if (!createdAtSql || !id || !FEED_CURSOR_DATETIME_RE.test(String(createdAtSql))) return null
  return Buffer.from(JSON.stringify({ c: String(createdAtSql), i: String(id) }), 'utf8').toString('base64url')
}

function decodeFeedCursor(rawCursor) {
  if (typeof rawCursor !== 'string') return null
  const trimmed = rawCursor.trim()
  if (!trimmed || trimmed.length > 256) return null
  try {
    const parsed = JSON.parse(Buffer.from(trimmed, 'base64url').toString('utf8'))
    const createdAt = typeof parsed?.c === 'string' ? parsed.c.trim() : ''
    const id = typeof parsed?.i === 'string' ? parsed.i.trim() : ''
    if (!FEED_CURSOR_DATETIME_RE.test(createdAt) || !id || id.length > 64) return null
    return { createdAt, id }
  } catch {
    return null
  }
}

exports.getSocialFeed = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    await ensureUserProfileColumns()
    const viewerId = Number(req.user.id)
    const viewerRole = String(req.user.role || '').toLowerCase()
    const isViewerPrivileged = viewerRole === 'admin' || viewerRole === 'owner'
    const rawFilter = String(req.query.filter || 'all').trim().toLowerCase()
    const filter = ['all', 'friends', 'following', 'saved'].includes(rawFilter) ? rawFilter : 'all'
    const rawLimit = Number(req.query.limit)
    const rawOffset = Number(req.query.offset)
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 40) : 15
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0
    const cursor = decodeFeedCursor(req.query.cursor)

    const activeAuthorSql = `
      u.is_active = 1
      AND u.deleted_at IS NULL
      AND u.deactivated_at IS NULL
      AND u.deletion_scheduled_at IS NULL
      AND p.deleted_at IS NULL
    `
    const notBlockedSql = `
      NOT EXISTS (
        SELECT 1 FROM contacts cb
        WHERE cb.status = 'blocked'
          AND ((cb.owner_user_id = ? AND cb.contact_user_id = p.user_id)
            OR (cb.owner_user_id = p.user_id AND cb.contact_user_id = ?))
      )
    `
    const isFriendSql = `
      EXISTS (
        SELECT 1 FROM contacts cf
        WHERE cf.status = 'accepted'
          AND ((cf.owner_user_id = ? AND cf.contact_user_id = p.user_id)
            OR (cf.owner_user_id = p.user_id AND cf.contact_user_id = ?))
      )
    `
    const isFollowingSql = `
      EXISTS (
        SELECT 1 FROM user_follows uf
        WHERE uf.follower_id = ? AND uf.following_id = p.user_id
      )
    `
    const privilegedGuardSql = isViewerPrivileged
      ? '1 = 1'
      : `(u.role NOT IN ('admin', 'owner') OR p.user_id = ? OR ${isFriendSql})`
    const privilegedParams = isViewerPrivileged ? [] : [viewerId, viewerId, viewerId]

    let scopeSql = ''
    let scopeParams = []
    if (filter === 'saved') {
      scopeSql = `
        EXISTS (
          SELECT 1 FROM profile_post_saves ps
          WHERE ps.post_id = p.id AND ps.user_id = ?
        )
        AND (p.user_id = ? OR p.privacy = 'public' OR (p.privacy = 'friends' AND ${isFriendSql}))
      `
      scopeParams = [viewerId, viewerId, viewerId, viewerId]
    } else if (filter === 'friends') {
      scopeSql = `
        ((p.user_id = ?) OR (${isFriendSql} AND p.privacy IN ('public', 'friends')))
      `
      scopeParams = [viewerId, viewerId, viewerId]
    } else if (filter === 'following') {
      scopeSql = `
        (${isFollowingSql} AND (p.privacy = 'public' OR (p.privacy = 'friends' AND ${isFriendSql})))
      `
      scopeParams = [viewerId, viewerId, viewerId]
    } else {
      scopeSql = `
        (
          p.user_id = ?
          OR (${isFriendSql} AND p.privacy IN ('public', 'friends'))
          OR (${isFollowingSql} AND p.privacy = 'public')
        )
      `
      scopeParams = [viewerId, viewerId, viewerId, viewerId]
    }

    const whereClause = `
      WHERE ${activeAuthorSql}
        AND ${notBlockedSql}
        AND ${privilegedGuardSql}
        AND ${scopeSql}
    `
    const baseParams = [viewerId, viewerId, ...privilegedParams, ...scopeParams]
    const cursorSql = cursor ? 'AND (p.created_at < ? OR (p.created_at = ? AND p.id < ?))' : ''
    const cursorParams = cursor ? [cursor.createdAt, cursor.createdAt, cursor.id] : []
    const fetchLimit = limit + 1

    const selectRowsSql = `
      SELECT p.*, DATE_FORMAT(p.created_at, '%Y-%m-%d %H:%i:%s') AS cursor_created_at,
             u.public_id AS author_public_id, u.full_name AS author_full_name,
             u.display_name AS author_display_name, u.avatar_url AS author_avatar_url,
             u.handle AS author_handle, u.role AS author_role, u.is_verified_badge AS author_verified_badge
      FROM profile_posts p
      JOIN users u ON u.id = p.user_id
      ${whereClause}
      ${cursorSql}
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT ?${cursor ? '' : ' OFFSET ?'}
    `
    const selectParams = cursor
      ? [...baseParams, ...cursorParams, fetchLimit]
      : [...baseParams, fetchLimit, offset]

    // Skip COUNT(*) on subsequent cursor pages so deep infinite scrolling stays O(page).
    const shouldCountTotal = !cursor && offset === 0
    const [countResult, [rows]] = await Promise.all([
      shouldCountTotal
        ? pool.query(
            `SELECT COUNT(*) AS total
             FROM profile_posts p
             JOIN users u ON u.id = p.user_id
             ${whereClause}`,
            baseParams,
          )
        : Promise.resolve([[{ total: null }]]),
      pool.query(selectRowsSql, selectParams),
    ])

    const hasMore = rows.length > limit
    const pageRows = hasMore ? rows.slice(0, limit) : rows
    const lastRow = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null
    const nextCursor = hasMore && lastRow ? encodeFeedCursor(lastRow.cursor_created_at, lastRow.id) : null
    const posts = await hydratePosts(pageRows, viewerId)
    const rawTotal = countResult?.[0]?.[0]?.total
    res.json({
      posts,
      total: rawTotal === null || rawTotal === undefined ? posts.length : Number(rawTotal),
      hasMore,
      nextCursor,
      filter,
    })
  } catch (error) {
    next(error)
  }
}

exports.getPostById = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    await ensureUserProfileColumns()
    const viewerId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()
    if (!postId) {
      return res.status(400).json({ message: 'Mã bài viết không hợp lệ' })
    }

    const [rows] = await pool.query(
      `SELECT p.*, u.public_id AS author_public_id, u.full_name AS author_full_name,
              u.display_name AS author_display_name, u.avatar_url AS author_avatar_url,
              u.handle AS author_handle, u.role AS author_role, u.is_verified_badge AS author_verified_badge,
              u.is_active AS author_is_active, u.deleted_at AS author_deleted_at,
              u.deactivated_at AS author_deactivated_at, u.deletion_scheduled_at AS author_deletion_scheduled_at
       FROM profile_posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ?
         AND p.deleted_at IS NULL
         AND u.is_active = 1
         AND u.deleted_at IS NULL
         AND u.deactivated_at IS NULL
         AND u.deletion_scheduled_at IS NULL
       LIMIT 1`,
      [postId],
    )
    const rawPost = rows[0]
    if (!rawPost) {
      return res.status(404).json({ message: 'Không tìm thấy bài viết' })
    }

    const access = await assertTargetUserAccess(pool, req.user, {
      id: rawPost.user_id,
      role: rawPost.author_role,
    })
    if (!access.allowed) {
      return res.status(access.statusCode).json({ message: access.message })
    }

    const allowed = await canViewPost(viewerId, rawPost)
    if (!allowed) {
      return res.status(403).json({ message: 'Bạn không có quyền xem bài viết này' })
    }

    const [post] = await hydratePosts([rawPost], viewerId)
    res.json({ post })
  } catch (error) {
    next(error)
  }
}


async function hydratePosts(postRows, viewerId = null) {
  if (!postRows || postRows.length === 0) return []
  const postIds = postRows.map((p) => p.id)
  const placeholders = postIds.map(() => '?').join(', ')
  const isSinglePost = postIds.length === 1
  const maxLikesPerPost = isSinglePost ? 50 : 25
  const maxCommentsPerPost = isSinglePost ? 50 : 15
  const numericViewerId = viewerId ? Number(viewerId) : 0

  const mediaQueryPromise = pool.query(
    `SELECT id, post_id, media_type, order_index
     FROM profile_post_media
     WHERE post_id IN (${placeholders})
     ORDER BY order_index ASC, id ASC`,
    postIds,
  )

  const authorIdsToCheck =
    numericViewerId > 0
      ? Array.from(
          new Set(
            postRows
              .map((p) => Number(p.user_id))
              .filter((id) => Number.isSafeInteger(id) && id > 0 && id !== numericViewerId),
          ),
        )
      : []
  const authorPlaceholders = authorIdsToCheck.map(() => '?').join(', ')

  const [
    [mediaRows],
    [likeRows],
    [likeSummaryRows],
    [commentRows],
    [commentCountRows],
    saveQueryResult,
    tagResult,
    authorFriendResult,
    authorFollowResult,
  ] = await Promise.all([
    mediaQueryPromise,
    pool.query(
      `SELECT ranked.post_id, ranked.reaction, ranked.created_at, ranked.user_public_id, ranked.full_name, ranked.display_name
       FROM (
         SELECT pl.post_id, pl.reaction, pl.created_at, u.public_id AS user_public_id, u.full_name, u.display_name,
                ROW_NUMBER() OVER (
                  PARTITION BY pl.post_id
                  ORDER BY CASE WHEN pl.user_id = ? THEN 0 ELSE 1 END, pl.created_at DESC
                ) AS rn
         FROM profile_post_likes pl
         JOIN users u ON u.id = pl.user_id
         WHERE pl.post_id IN (${placeholders})
           AND u.is_active = 1
           AND u.deleted_at IS NULL
           AND u.deactivated_at IS NULL
           AND u.deletion_scheduled_at IS NULL
       ) ranked
       WHERE ranked.rn <= ?
       ORDER BY ranked.created_at ASC`,
      [numericViewerId, ...postIds, maxLikesPerPost],
    ),
    pool.query(
      `SELECT pl.post_id, COALESCE(pl.reaction, 'like') AS reaction, COUNT(*) AS total
       FROM profile_post_likes pl
       JOIN users u ON u.id = pl.user_id
       WHERE pl.post_id IN (${placeholders})
         AND u.is_active = 1
         AND u.deleted_at IS NULL
         AND u.deactivated_at IS NULL
         AND u.deletion_scheduled_at IS NULL
       GROUP BY pl.post_id, COALESCE(pl.reaction, 'like')`,
      postIds,
    ),
    pool.query(
      `SELECT ranked.id, ranked.post_id, ranked.parent_comment_id, ranked.root_comment_id, ranked.depth,
              ranked.content, ranked.created_at, ranked.updated_at,
              ranked.user_public_id, ranked.full_name, ranked.display_name, ranked.avatar_url, ranked.handle,
              ranked.user_role, ranked.user_verified_badge,
              ranked.reply_to_user_public_id, ranked.reply_to_full_name,
              ranked.reply_to_display_name, ranked.reply_to_handle
       FROM (
         SELECT pc.id, pc.post_id, pc.parent_comment_id, pc.root_comment_id, pc.depth,
                pc.content, pc.created_at, pc.updated_at,
                u.public_id AS user_public_id, u.full_name, u.display_name, u.avatar_url, u.handle,
                u.role AS user_role, u.is_verified_badge AS user_verified_badge,
                ru.public_id AS reply_to_user_public_id, ru.full_name AS reply_to_full_name,
                ru.display_name AS reply_to_display_name, ru.handle AS reply_to_handle,
                ROW_NUMBER() OVER (PARTITION BY pc.post_id ORDER BY pc.created_at ASC, pc.id ASC) AS rn
         FROM profile_post_comments pc
         JOIN users u ON u.id = pc.user_id
         LEFT JOIN users ru ON ru.id = pc.reply_to_user_id
         WHERE pc.post_id IN (${placeholders})
           AND pc.deleted_at IS NULL
           AND u.is_active = 1
           AND u.deleted_at IS NULL
           AND u.deactivated_at IS NULL
           AND u.deletion_scheduled_at IS NULL
       ) ranked
       WHERE ranked.rn <= ?
       ORDER BY ranked.created_at ASC, ranked.id ASC`,
      [...postIds, maxCommentsPerPost],
    ),
    pool.query(
      `SELECT pc.post_id, COUNT(*) AS total
       FROM profile_post_comments pc
       JOIN users u ON u.id = pc.user_id
       WHERE pc.post_id IN (${placeholders})
         AND pc.deleted_at IS NULL
         AND u.is_active = 1
         AND u.deleted_at IS NULL
         AND u.deactivated_at IS NULL
         AND u.deletion_scheduled_at IS NULL
       GROUP BY pc.post_id`,
      postIds,
    ),
    viewerId
      ? pool.query(
          `SELECT post_id FROM profile_post_saves WHERE user_id = ? AND post_id IN (${placeholders})`,
          [Number(viewerId), ...postIds],
        )
      : Promise.resolve([[]]),
    typeof hydratePostTagsForPosts === 'function'
      ? hydratePostTagsForPosts(postRows, viewerId, mediaQueryPromise.then(([rows]) => rows))
      : Promise.resolve({ tagsByPost: new Map(), myTagByPost: new Map() }),
    authorIdsToCheck.length > 0
      ? pool
          .query(
            `SELECT owner_user_id, contact_user_id
             FROM contacts
             WHERE status = 'accepted'
               AND ((owner_user_id = ? AND contact_user_id IN (${authorPlaceholders}))
                 OR (contact_user_id = ? AND owner_user_id IN (${authorPlaceholders})))`,
            [numericViewerId, ...authorIdsToCheck, numericViewerId, ...authorIdsToCheck],
          )
          .catch(() => [[]])
      : Promise.resolve([[]]),
    authorIdsToCheck.length > 0
      ? pool
          .query(
            `SELECT following_id
             FROM user_follows
             WHERE follower_id = ? AND following_id IN (${authorPlaceholders})`,
            [numericViewerId, ...authorIdsToCheck],
          )
          .catch(() => [[]])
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
    const normalizedType = VALID_POST_REACTIONS.has(l.reaction) ? l.reaction : 'like'
    likesByPost.get(l.post_id).push({
      userId: l.user_public_id,
      userName: l.display_name || l.full_name,
      type: normalizedType,
      createdAt: l.created_at,
    })
  }

  const reactionSummaryByPost = new Map()
  const reactionTotalsByPost = new Map()
  for (const row of likeSummaryRows) {
    const count = Number(row.total || 0)
    const normalizedType = VALID_POST_REACTIONS.has(row.reaction) ? row.reaction : 'like'
    if (!reactionSummaryByPost.has(row.post_id)) reactionSummaryByPost.set(row.post_id, {})
    const summary = reactionSummaryByPost.get(row.post_id)
    summary[normalizedType] = (summary[normalizedType] || 0) + count
    reactionTotalsByPost.set(row.post_id, (reactionTotalsByPost.get(row.post_id) || 0) + count)
  }

  const commentCountByPost = new Map()
  for (const row of commentCountRows) {
    commentCountByPost.set(row.post_id, Number(row.total || 0))
  }

  const commentsByPost = new Map()
  for (const c of commentRows) {
    if (!commentsByPost.has(c.post_id)) commentsByPost.set(c.post_id, [])
    commentsByPost.get(c.post_id).push({
      id: c.id,
      postId: c.post_id,
      parentCommentId: c.parent_comment_id || null,
      rootCommentId: c.root_comment_id || null,
      depth: Number(c.depth || 0),
      userId: c.user_public_id,
      userName: c.display_name || c.full_name,
      userAvatar: c.avatar_url || null,
      userHandle: c.handle || null,
      userRole: c.user_role || 'user',
      userVerifiedBadge: resolveVerifiedBadge(c.user_verified_badge, c.user_role),
      replyTo: c.reply_to_user_public_id
        ? {
            id: c.reply_to_user_public_id,
            fullName: c.reply_to_display_name || c.reply_to_full_name || '',
            handle: c.reply_to_handle || null,
          }
        : null,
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

  const friendAuthorIds = new Set()
  const [friendRows] = authorFriendResult || [[]]
  for (const f of friendRows || []) {
    const ownerId = Number(f.owner_user_id)
    const contactId = Number(f.contact_user_id)
    if (ownerId === numericViewerId && Number.isSafeInteger(contactId)) {
      friendAuthorIds.add(contactId)
    } else if (contactId === numericViewerId && Number.isSafeInteger(ownerId)) {
      friendAuthorIds.add(ownerId)
    }
  }

  const followingAuthorIds = new Set()
  const [followRows] = authorFollowResult || [[]]
  for (const fl of followRows || []) {
    const followingId = Number(fl.following_id)
    if (Number.isSafeInteger(followingId)) {
      followingAuthorIds.add(followingId)
    }
  }

  const tagsByPost = tagResult?.tagsByPost || new Map()
  const myTagByPost = tagResult?.myTagByPost || new Map()

  return postRows.map((p) => {
    const hydratedComments = commentsByPost.get(p.id) || []
    const totalComments = commentCountByPost.get(p.id) ?? hydratedComments.length
    const hydratedReactions = likesByPost.get(p.id) || []
    const totalReactions = reactionTotalsByPost.get(p.id) ?? hydratedReactions.length
    const authorNumericId = Number(p.user_id)
    const hasRelationshipInfo = authorIdsToCheck.includes(authorNumericId)
    return {
      id: p.id,
      userId: p.author_public_id,
      authorName: p.author_display_name || p.author_full_name,
      authorAvatar: p.author_avatar_url || null,
      authorHandle: p.author_handle || null,
      authorRole: p.author_role || 'user',
      authorVerifiedBadge: resolveVerifiedBadge(p.author_verified_badge, p.author_role),
      ...(hasRelationshipInfo
        ? {
            authorIsFriend: friendAuthorIds.has(authorNumericId),
            authorIsFollowing: followingAuthorIds.has(authorNumericId),
          }
        : {}),
      content: p.content || '',
      mediaUrls: mediaByPost.get(p.id) || [],
      privacy: p.privacy || 'public',
      location: serializePostLocation(p),
      tags: tagsByPost.get(p.id) || [],
      myTag: myTagByPost.get(p.id) || null,
      reactions: hydratedReactions,
      reactionsCount: totalReactions,
      reactionSummary: reactionSummaryByPost.get(p.id) || {},
      comments: hydratedComments,
      commentsCount: totalComments,
      hasMoreComments: totalComments > hydratedComments.length,
      isSaved: savedPostIds.has(p.id),
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    }
  })
}

async function fetchSingleHydratedPost(postId, viewerId = null) {
  const [rows] = await pool.query(
    `SELECT p.*, u.public_id AS author_public_id, u.full_name AS author_full_name,
            u.display_name AS author_display_name, u.avatar_url AS author_avatar_url,
            u.handle AS author_handle, u.role AS author_role, u.is_verified_badge AS author_verified_badge
     FROM profile_posts p
     JOIN users u ON u.id = p.user_id
     WHERE p.id = ?
       AND p.deleted_at IS NULL
       AND u.is_active = 1
       AND u.deleted_at IS NULL
       AND u.deactivated_at IS NULL
       AND u.deletion_scheduled_at IS NULL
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
      return res.status(404).json({ message: 'Không tìm thấy người dùng' })
    }

    const targetId = Number(target.id)
    const access = await assertTargetUserAccess(pool, req.user, target)
    if (!access.allowed) {
      return res.status(access.statusCode).json({ message: access.message })
    }
    const isOwner = targetId === viewerId
    if (!isOwner && (await isBlockedBetween(viewerId, targetId))) {
      return res.status(403).json({ message: 'Bạn không có quyền xem bài viết của người dùng này' })
    }

    const isFriend = isOwner ? true : await areAcceptedFriends(viewerId, targetId)
    const rawLimit = Number(req.query.limit)
    const rawOffset = Number(req.query.offset)
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 50) : 20
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0

    const isViewerPrivileged = String(req.user.role || '').toLowerCase() === 'admin' || String(req.user.role || '').toLowerCase() === 'owner'
    const viewerFriendWithAuthorSql = `
      EXISTS (
        SELECT 1 FROM contacts cf
        WHERE cf.status = 'accepted'
          AND ((cf.owner_user_id = ? AND cf.contact_user_id = p.user_id)
            OR (cf.owner_user_id = p.user_id AND cf.contact_user_id = ?))
      )
    `
    const notBlockedWithAuthorSql = `
      NOT EXISTS (
        SELECT 1 FROM contacts cb
        WHERE cb.status = 'blocked'
          AND ((cb.owner_user_id = ? AND cb.contact_user_id = p.user_id)
            OR (cb.owner_user_id = p.user_id AND cb.contact_user_id = ?))
      )
    `
    const taggedVisibleSql = `
      EXISTS (
        SELECT 1 FROM profile_post_tags pt
        WHERE pt.post_id = p.id
          AND pt.tagged_user_id = ?
          AND pt.status = 'approved'
          AND pt.is_hidden_from_profile = 0
      )
    `
    const visibilityGuardSql = isOwner
      ? `(p.user_id = ? OR (${taggedVisibleSql} AND (p.privacy = 'public' OR (p.privacy = 'friends' AND ${viewerFriendWithAuthorSql}))))`
      : `(
          (p.user_id = ? AND ${isFriend ? "p.privacy IN ('public', 'friends')" : "p.privacy = 'public'"})
          OR (
            ${taggedVisibleSql}
            AND (
              p.user_id = ?
              OR p.privacy = 'public'
              OR (p.privacy = 'friends' AND ${viewerFriendWithAuthorSql})
            )
          )
        )`
    const roleGuardSql = isOwner || isViewerPrivileged
      ? '1 = 1'
      : `(u.role NOT IN ('admin', 'owner') OR p.user_id = ? OR ${viewerFriendWithAuthorSql})`
    const whereParams = isOwner
      ? [viewerId, viewerId, targetId, targetId, viewerId, viewerId]
      : [
          viewerId,
          viewerId,
          targetId,
          targetId,
          viewerId,
          viewerId,
          viewerId,
          ...(isViewerPrivileged ? [] : [viewerId, viewerId, viewerId]),
        ]

    const [[[countRow]], [rows]] = await Promise.all([
      pool.query(
        `SELECT COUNT(*) AS total
         FROM profile_posts p
         JOIN users u ON u.id = p.user_id
         WHERE p.deleted_at IS NULL
           AND u.is_active = 1
           AND u.deleted_at IS NULL
           AND u.deactivated_at IS NULL
           AND u.deletion_scheduled_at IS NULL
           AND ${notBlockedWithAuthorSql}
           AND ${visibilityGuardSql}
           AND ${roleGuardSql}`,
        whereParams,
      ),
      pool.query(
        `SELECT p.*, u.public_id AS author_public_id, u.full_name AS author_full_name,
                u.display_name AS author_display_name, u.avatar_url AS author_avatar_url,
                u.handle AS author_handle, u.role AS author_role, u.is_verified_badge AS author_verified_badge
         FROM profile_posts p
         JOIN users u ON u.id = p.user_id
         WHERE p.deleted_at IS NULL
           AND u.is_active = 1
           AND u.deleted_at IS NULL
           AND u.deactivated_at IS NULL
           AND u.deletion_scheduled_at IS NULL
           AND ${notBlockedWithAuthorSql}
           AND ${visibilityGuardSql}
           AND ${roleGuardSql}
         ORDER BY p.created_at DESC
         LIMIT ? OFFSET ?`,
        [...whereParams, limit, offset],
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
      return res.status(422).json({ message: 'Quyền riêng tư bài viết không hợp lệ' })
    }
    if (!rawContent && files.length === 0) {
      return res.status(422).json({ message: 'Vui lòng nhập nội dung hoặc đính kèm ảnh/video' })
    }
    if (rawContent.length > 2000) {
      return res.status(422).json({ message: 'Nội dung bài viết không được vượt quá 2000 ký tự' })
    }
    if (files.length > 10) {
      return res.status(422).json({ message: 'Chỉ được đính kèm tối đa 10 tệp cho mỗi bài viết' })
    }
    const currentTier = resolveEffectiveTier(req.user.plan_tier, req.user.role)
    const entitlements = getEntitlements(req.user.plan_tier, req.user.role)
    const plusEntitlements = getPlanDefinition('plus').entitlements
    if (rawContent.length > entitlements.maxPostLength) {
      const requiredTier = rawContent.length > plusEntitlements.maxPostLength ? 'pro' : 'plus'
      return res.status(403).json(
        buildUpgradeRequiredPayload({
          feature: 'post_length',
          requiredTier,
          currentTier,
          limit: entitlements.maxPostLength,
          message: `Gói hiện tại giới hạn bài đăng tối đa ${entitlements.maxPostLength} ký tự. Nâng cấp lên gói ${requiredTier === 'pro' ? 'Pro' : 'Plus'} để viết dài hơn.`,
        }),
      )
    }
    if (files.length > entitlements.maxPostMedia) {
      const requiredTier = files.length > plusEntitlements.maxPostMedia ? 'pro' : 'plus'
      return res.status(403).json(
        buildUpgradeRequiredPayload({
          feature: 'post_media',
          requiredTier,
          currentTier,
          limit: entitlements.maxPostMedia,
          message: `Gói hiện tại cho phép đính kèm tối đa ${entitlements.maxPostMedia} ảnh/video mỗi bài. Nâng cấp lên gói ${requiredTier === 'pro' ? 'Pro' : 'Plus'} để đăng thêm.`,
        }),
      )
    }

    const mod = rawContent ? await applyTextModeration(rawContent) : { text: '', blocked: false }
    if (mod.blocked) {
      return res.status(422).json({ code: 'MODERATION_BLOCKED', message: mod.errorMessage })
    }

    const parsedLocation = normalizePostLocation(req.body?.location)
    if (parsedLocation.error) {
      return res.status(422).json({ message: parsedLocation.error })
    }
    const locationData = parsedLocation.provided ? parsedLocation.value : null

    const parsedTags = parseTaggedUsersInput(req.body?.tags)
    if (parsedTags.error) {
      return res.status(422).json({ message: parsedTags.error })
    }
    const validatedTags = parsedTags.provided
      ? await resolveAndValidatePostTags({
          actorUser: req.user,
          inputTags: parsedTags.tags,
          keptMediaList: [],
          postId: null,
          existingTags: [],
        })
      : { resolved: [] }
    if (validatedTags.error) {
      return res.status(validatedTags.statusCode || 422).json({
        ...(validatedTags.code ? { code: validatedTags.code } : {}),
        message: validatedTags.error,
      })
    }

    // Validate all uploaded files before uploading any
    for (const file of files) {
      const isVideo = String(file.mimetype || '').startsWith('video/')
      const fileSizeBytes = Number(file.size || 0)
      if (fileSizeBytes > entitlements.maxAttachmentSizeMB * 1024 * 1024 && entitlements.maxAttachmentSizeMB < 50) {
        const requiredTier = fileSizeBytes > plusEntitlements.maxAttachmentSizeMB * 1024 * 1024 ? 'pro' : 'plus'
        return res.status(403).json(
          buildUpgradeRequiredPayload({
            feature: 'attachment_size',
            requiredTier,
            currentTier,
            limit: entitlements.maxAttachmentSizeMB,
            message: `Gói hiện tại hỗ trợ tải tệp tối đa ${entitlements.maxAttachmentSizeMB} MB. Nâng cấp lên gói ${requiredTier === 'pro' ? 'Pro' : 'Plus'} để tải tệp lớn hơn.`,
          }),
        )
      }
      const check = await validateUploadFileAgainstModeration(file, {
        enforceSizeLimit: true,
        maxSizeMBOverride: Math.min(isVideo ? 50 : 10, entitlements.maxAttachmentSizeMB),
      })
      if (!check.allowed) {
        return res.status(check.statusCode || 422).json({ message: check.message })
      }
      if (!validateMediaMagicBytes(await readUploadHeaderBytes(file, 64), file.mimetype)) {
        return res.status(422).json({ message: 'Nội dung tệp ảnh/video không hợp lệ' })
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
      `INSERT INTO profile_posts
         (id, user_id, content, privacy, location_name, location_address, location_lat, location_lng, location_place_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        postId,
        userId,
        mod.text,
        rawPrivacy,
        locationData?.name || null,
        locationData?.address || null,
        locationData?.lat ?? null,
        locationData?.lng ?? null,
        locationData?.placeId || null,
      ],
    )

    const uploadedMediaIds = []
    if (uploadedMedia.length > 0) {
      for (let idx = 0; idx < uploadedMedia.length; idx += 1) {
        const m = uploadedMedia[idx]
        const [insertResult] = await pool.query(
          `INSERT INTO profile_post_media (post_id, media_url, media_public_id, media_type, order_index)
           VALUES (?, ?, ?, ?, ?)`,
          [postId, m.url, m.publicId, m.type, idx],
        )
        uploadedMediaIds.push(insertResult?.insertId ?? null)
      }
    }

    if (validatedTags.resolved.length > 0) {
      const boundTags = finalizeNewMediaTagBindings(validatedTags.resolved, uploadedMediaIds)
      await syncPostTags({
        postId,
        actorUser: req.user,
        postContent: mod.text,
        postPrivacy: rawPrivacy,
        resolvedTags: boundTags,
        existingTags: [],
        isCreate: true,
      })
    }

    const post = await fetchSingleHydratedPost(postId, userId)
    res.status(201).json({ post })
  } catch (error) {
    next(error)
  } finally {
    await cleanupTempUploadFiles(Array.isArray(req.files) ? req.files : req.file ? [req.file] : [])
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
      'SELECT id, user_id, content, privacy, deleted_at FROM profile_posts WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [postId],
    )
    const existing = rows[0]
    if (!existing || Number(existing.user_id) !== userId) {
      return res.status(404).json({ message: 'Bài viết không tồn tại hoặc bạn không có quyền chỉnh sửa' })
    }

    const nextContent =
      req.body?.content !== undefined ? String(req.body.content).trim() : existing.content || ''
    const nextPrivacy =
      req.body?.privacy !== undefined ? String(req.body.privacy).trim() : existing.privacy
    const files = Array.isArray(req.files) ? req.files : []

    if (!VALID_POST_PRIVACIES.has(nextPrivacy)) {
      return res.status(422).json({ message: 'Quyền riêng tư bài viết không hợp lệ' })
    }
    const currentTier = resolveEffectiveTier(req.user.plan_tier, req.user.role)
    const entitlements = getEntitlements(req.user.plan_tier, req.user.role)
    const plusEntitlements = getPlanDefinition('plus').entitlements
    if (nextContent.length > entitlements.maxPostLength) {
      if (nextContent.length > 2000) {
        return res.status(422).json({ message: 'Nội dung bài viết không được vượt quá 2000 ký tự' })
      }
      const requiredTier = nextContent.length > plusEntitlements.maxPostLength ? 'pro' : 'plus'
      return res.status(403).json(
        buildUpgradeRequiredPayload({
          feature: 'post_length',
          requiredTier,
          currentTier,
          limit: entitlements.maxPostLength,
          message: `Gói hiện tại giới hạn bài đăng tối đa ${entitlements.maxPostLength} ký tự. Nâng cấp lên gói ${requiredTier === 'pro' ? 'Pro' : 'Plus'} để viết dài hơn.`,
        }),
      )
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
      return res.status(422).json({ message: 'Danh sách media bài viết không hợp lệ' })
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
      return res.status(422).json({ message: 'Chỉ được đính kèm tối đa 10 tệp cho mỗi bài viết' })
    }
    if (keptMedia.length + files.length > entitlements.maxPostMedia && files.length > 0) {
      const requiredTier = keptMedia.length + files.length > plusEntitlements.maxPostMedia ? 'pro' : 'plus'
      return res.status(403).json(
        buildUpgradeRequiredPayload({
          feature: 'post_media',
          requiredTier,
          currentTier,
          limit: entitlements.maxPostMedia,
          message: `Gói hiện tại cho phép đính kèm tối đa ${entitlements.maxPostMedia} ảnh/video mỗi bài. Nâng cấp lên gói ${requiredTier === 'pro' ? 'Pro' : 'Plus'} để đính kèm thêm.`,
        }),
      )
    }

    // Validate new uploaded files before modifying DB or deleting old media
    for (const file of files) {
      const isVideo = String(file.mimetype || '').startsWith('video/')
      const fileSizeBytes = Number(file.size || 0)
      if (fileSizeBytes > entitlements.maxAttachmentSizeMB * 1024 * 1024 && entitlements.maxAttachmentSizeMB < 50) {
        const requiredTier = fileSizeBytes > plusEntitlements.maxAttachmentSizeMB * 1024 * 1024 ? 'pro' : 'plus'
        return res.status(403).json(
          buildUpgradeRequiredPayload({
            feature: 'attachment_size',
            requiredTier,
            currentTier,
            limit: entitlements.maxAttachmentSizeMB,
            message: `Gói hiện tại hỗ trợ tải tệp tối đa ${entitlements.maxAttachmentSizeMB} MB. Nâng cấp lên gói ${requiredTier === 'pro' ? 'Pro' : 'Plus'} để tải tệp lớn hơn.`,
          }),
        )
      }
      const check = await validateUploadFileAgainstModeration(file, {
        enforceSizeLimit: true,
        maxSizeMBOverride: Math.min(isVideo ? 50 : 10, entitlements.maxAttachmentSizeMB),
      })
      if (!check.allowed) {
        return res.status(check.statusCode || 422).json({ message: check.message })
      }
      if (!validateMediaMagicBytes(await readUploadHeaderBytes(file, 64), file.mimetype)) {
        return res.status(422).json({ message: 'Nội dung tệp ảnh/video không hợp lệ' })
      }
    }

    if (!mod.text && keptMedia.length === 0 && files.length === 0) {
      return res.status(422).json({ message: 'Bài viết phải có nội dung hoặc ít nhất 1 ảnh/video' })
    }

    const parsedLocation = normalizePostLocation(req.body?.location)
    if (parsedLocation.error) {
      return res.status(422).json({ message: parsedLocation.error })
    }

    const parsedTags = parseTaggedUsersInput(req.body?.tags)
    if (parsedTags.error) {
      return res.status(422).json({ message: parsedTags.error })
    }
    let existingPostTags = []
    let validatedTags = { resolved: [] }
    if (parsedTags.provided) {
      const [existingTagRows] = await pool.query(
        `SELECT id, tagged_user_id, media_id, status, is_hidden_from_profile
         FROM profile_post_tags WHERE post_id = ?`,
        [postId],
      )
      existingPostTags = existingTagRows || []
      validatedTags = await resolveAndValidatePostTags({
        actorUser: req.user,
        inputTags: parsedTags.tags,
        keptMediaList: keptMedia,
        postId,
        existingTags: existingPostTags,
      })
      if (validatedTags.error) {
        return res.status(validatedTags.statusCode || 422).json({
          ...(validatedTags.code ? { code: validatedTags.code } : {}),
          message: validatedTags.error,
        })
      }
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

    const uploadedMediaIds = []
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
      for (let idx = 0; idx < uploadedMedia.length; idx += 1) {
        const m = uploadedMedia[idx]
        const [insertResult] = await pool.query(
          `INSERT INTO profile_post_media (post_id, media_url, media_public_id, media_type, order_index)
           VALUES (?, ?, ?, ?, ?)`,
          [postId, m.url, m.publicId, m.type, maxOrderIndex + 1 + idx],
        )
        uploadedMediaIds.push(insertResult?.insertId ?? null)
      }
    }

    if (parsedLocation.provided) {
      const loc = parsedLocation.value
      await pool.query(
        `UPDATE profile_posts
         SET content = ?, privacy = ?, location_name = ?, location_address = ?,
             location_lat = ?, location_lng = ?, location_place_id = ?, updated_at = NOW()
         WHERE id = ?`,
        [
          mod.text,
          nextPrivacy,
          loc?.name || null,
          loc?.address || null,
          loc?.lat ?? null,
          loc?.lng ?? null,
          loc?.placeId || null,
          postId,
        ],
      )
    } else {
      await pool.query(
        'UPDATE profile_posts SET content = ?, privacy = ?, updated_at = NOW() WHERE id = ?',
        [mod.text, nextPrivacy, postId],
      )
    }

    if (parsedTags.provided) {
      const boundTags = finalizeNewMediaTagBindings(validatedTags.resolved, uploadedMediaIds)
      await syncPostTags({
        postId,
        actorUser: req.user,
        postContent: mod.text,
        postPrivacy: nextPrivacy,
        resolvedTags: boundTags,
        existingTags: existingPostTags,
        isCreate: false,
      })
    }

    const post = await fetchSingleHydratedPost(postId, userId)
    res.json({ post })
  } catch (error) {
    next(error)
  } finally {
    await cleanupTempUploadFiles(Array.isArray(req.files) ? req.files : req.file ? [req.file] : [])
  }
}

exports.deletePost = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    const userId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()

    const [rows] = await pool.query(
      `SELECT p.id, p.user_id, u.role AS author_role
       FROM profile_posts p
       INNER JOIN users u ON u.id = p.user_id
       WHERE p.id = ? AND p.deleted_at IS NULL
       LIMIT 1`,
      [postId],
    )
    const existing = rows[0]
    if (!existing) {
      return res.status(404).json({ message: 'Bài viết không tồn tại' })
    }
    const isAdmin = req.user.role === 'admin' || req.user.role === 'owner'
    if (Number(existing.user_id) !== userId && !isAdmin) {
      return res.status(403).json({ message: 'Bạn không có quyền xóa bài viết này' })
    }
    if (
      Number(existing.user_id) !== userId &&
      (ROLE_RANK[existing.author_role] || 0) >= (ROLE_RANK[req.user.role] || 0)
    ) {
      return res.status(403).json({ message: 'Bạn không có quyền xóa bài viết của tài khoản ngang hàng hoặc cao hơn' })
    }

    await pool.query(
      'UPDATE profile_posts SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL',
      [postId],
    )

    res.json({ success: true, softDeleted: true, message: 'Đã xóa bài viết' })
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
      'SELECT id, user_id, content, privacy, deleted_at FROM profile_posts WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [postId],
    )
    if (!rows[0]) {
      return res.status(404).json({ message: 'Không tìm thấy bài viết' })
    }
    if (!(await canViewPost(userId, rows[0]))) {
      return res.status(403).json({ message: 'Bạn không thể tương tác với bài viết này' })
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
            `INSERT INTO notifications (user_id, actor_id, type, action_type, post_id, title, body)
             VALUES (?, ?, 'reaction', 'post_reaction', ?, ?, ?)`,
            [authorId, userId, postId, notifTitle, notifBody],
          )
          emitToUsers([authorId], 'notifications:changed', {
            eventType: 'post_reaction',
            postId,
            actorUserId: String(userId),
          })
          sendWebPushToUsers([authorId], {
            type: 'reaction',
            title: notifTitle,
            body: notifBody || '❤️',
            tag: `post-like:${postId}:${userId}`,
            url: `/post/${encodeURIComponent(postId)}`,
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
  } finally {
    await cleanupTempUploadFiles(Array.isArray(req.files) ? req.files : req.file ? [req.file] : [])
  }
}

exports.listPostReactions = async (req, res, next) => {
  try {
    await ensureTimelineSchema()
    await ensureUserProfileColumns()
    const viewerId = Number(req.user.id)
    const postId = String(req.params.postId || '').trim()
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(postId)) {
      return res.status(404).json({ message: 'Không tìm thấy bài viết' })
    }

    const rawType = String(req.query.type || 'all').trim().toLowerCase()
    if (rawType !== 'all' && !VALID_POST_REACTIONS.has(rawType)) {
      return res.status(400).json({ message: 'Loại cảm xúc lọc không hợp lệ' })
    }

    const rawLimit = Number(req.query.limit)
    const rawOffset = Number(req.query.offset)
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 30
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0

    const [postRows] = await pool.query(
      `SELECT p.id, p.user_id, p.privacy, p.deleted_at, u.role AS author_role
       FROM profile_posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ?
         AND p.deleted_at IS NULL
         AND u.is_active = 1
         AND u.deleted_at IS NULL
         AND u.deactivated_at IS NULL
         AND u.deletion_scheduled_at IS NULL
       LIMIT 1`,
      [postId],
    )
    const rawPost = postRows[0]
    if (!rawPost) {
      return res.status(404).json({ message: 'Không tìm thấy bài viết' })
    }

    const access = await assertTargetUserAccess(pool, req.user, {
      id: rawPost.user_id,
      role: rawPost.author_role,
    })
    if (!access.allowed) {
      return res.status(access.statusCode).json({ message: access.message })
    }

    if (!(await canViewPost(viewerId, rawPost))) {
      return res.status(403).json({ message: 'Bạn không có quyền xem bài viết này' })
    }

    const activeReactorGuard = `
      pl.post_id = ?
      AND u.is_active = 1
      AND u.deleted_at IS NULL
      AND u.deactivated_at IS NULL
      AND u.deletion_scheduled_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM contacts blk
        WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = pl.user_id)
            OR (blk.owner_user_id = pl.user_id AND blk.contact_user_id = ?))
          AND blk.status = 'blocked'
      )
    `
    const normalizedExpr = `CASE WHEN pl.reaction IN ('like', 'love', 'haha', 'wow', 'sad', 'angry') THEN pl.reaction ELSE 'like' END`
    const filterSql = rawType === 'all' ? '' : `AND (${normalizedExpr}) = ?`

    const [[summaryRows], [reactionRows]] = await Promise.all([
      pool.query(
        `SELECT ${normalizedExpr} AS reaction, COUNT(*) AS total
         FROM profile_post_likes pl
         JOIN users u ON u.id = pl.user_id
         WHERE ${activeReactorGuard}
         GROUP BY ${normalizedExpr}`,
        [postId, viewerId, viewerId],
      ),
      pool.query(
        `SELECT ${normalizedExpr} AS reaction, pl.created_at,
                u.public_id AS user_public_id, u.full_name, u.display_name,
                u.avatar_url, u.handle, u.role AS user_role, u.is_verified_badge AS user_verified_badge
         FROM profile_post_likes pl
         JOIN users u ON u.id = pl.user_id
         WHERE ${activeReactorGuard}
           ${filterSql}
         ORDER BY CASE WHEN pl.user_id = ? THEN 0 ELSE 1 END, pl.created_at DESC, pl.id DESC
         LIMIT ? OFFSET ?`,
        rawType === 'all'
          ? [postId, viewerId, viewerId, viewerId, limit, offset]
          : [postId, viewerId, viewerId, rawType, viewerId, limit, offset],
      ),
    ])

    const summary = {}
    let totalCount = 0
    for (const row of summaryRows) {
      const kind = VALID_POST_REACTIONS.has(row.reaction) ? row.reaction : 'like'
      const count = Number(row.total || 0)
      if (count > 0) {
        summary[kind] = (summary[kind] || 0) + count
        totalCount += count
      }
    }
    const totalFiltered = rawType === 'all' ? totalCount : Number(summary[rawType] || 0)
    const reactions = reactionRows.map((row) => ({
      userId: row.user_public_id,
      userName: row.display_name || row.full_name,
      userAvatar: row.avatar_url || null,
      userHandle: row.handle || null,
      userRole: row.user_role || 'user',
      userVerifiedBadge: resolveVerifiedBadge(row.user_verified_badge, row.user_role),
      type: VALID_POST_REACTIONS.has(row.reaction) ? row.reaction : 'like',
      createdAt: row.created_at,
    }))

    return res.json({
      postId,
      filter: rawType,
      totalCount,
      totalFiltered,
      summary,
      reactions,
      hasMore: offset + reactions.length < totalFiltered,
    })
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
      return res.status(404).json({ message: 'Bài viết không tồn tại' })
    }
    if (!(await canViewPost(userId, post))) {
      return res.status(403).json({ message: 'Bạn không có quyền lưu bài viết này' })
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
      AND u.deactivated_at IS NULL
      AND u.deletion_scheduled_at IS NULL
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
                u.handle AS author_handle, u.role AS author_role, u.is_verified_badge AS author_verified_badge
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

const postTagHandlers = createPostTagManagementHandlers({
  ensureTimelineSchema,
  hydratePosts,
  fetchSingleHydratedPost,
  canViewPost,
})

exports.listMyTaggedPosts = postTagHandlers.listMyTaggedPosts
exports.manageMyPostTag = postTagHandlers.manageMyPostTag
exports.removeMyPostTag = postTagHandlers.removeMyPostTag
exports.ensureTimelineSchema = ensureTimelineSchema
exports.resolveTargetUser = resolveTargetUser
exports.isBlockedBetween = isBlockedBetween
exports.canViewPost = canViewPost
exports.fetchSingleHydratedPost = fetchSingleHydratedPost
exports.hydratePosts = hydratePosts
