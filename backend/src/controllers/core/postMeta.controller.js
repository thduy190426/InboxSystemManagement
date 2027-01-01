const crypto = require('crypto')
const { pool } = require('../../config/db')
const { timelineMediaUrl } = require('../../utils/timelineMediaAccess')
const { resolveVerifiedBadge } = require('../../utils/userDto')
const { assertTargetUserAccess } = require('../../utils/adminAccessPolicy')
const { emitToUsers } = require('../../realtime/socket')
const { sendWebPushToUsers } = require('../../services/push.service')
const { searchPlaces } = require('../../services/postPlaces.service')
const {
  buildNgramBooleanQuery,
  escapeLikePattern,
  foldVietnamese,
} = require('../../utils/searchNormalization')

const MAX_TAGS_PER_POST = 20
const VALID_TAG_ACTIONS = new Set(['approve', 'reject', 'hide', 'unhide'])

function normalizePercent(raw) {
  if (raw === undefined || raw === null || raw === '') return null
  const num = Number(raw)
  if (!Number.isFinite(num) || num < 0 || num > 100) return null
  return Number(num.toFixed(2))
}

function parseTaggedUsersInput(rawValue) {
  if (rawValue === undefined) return { provided: false, tags: [] }
  if (rawValue === null || rawValue === '') return { provided: true, tags: [] }

  let parsed = rawValue
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim()
    if (!trimmed || trimmed === 'null') return { provided: true, tags: [] }
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return { provided: true, error: 'Danh sách gắn thẻ không hợp lệ' }
    }
  }

  if (!Array.isArray(parsed)) {
    return { provided: true, error: 'Danh sách gắn thẻ không hợp lệ' }
  }

  const seen = new Set()
  const tags = []
  for (const item of parsed) {
    let rawUserId = ''
    let rawMediaId = null
    let rawMediaUrl = null
    let rawMediaIndex = null
    let posX = null
    let posY = null

    if (typeof item === 'string' || typeof item === 'number') {
      rawUserId = String(item).trim()
    } else if (item && typeof item === 'object') {
      rawUserId = String(item.userId || item.id || '').trim()
      if (item.mediaId !== undefined && item.mediaId !== null && item.mediaId !== '') {
        const parsedMediaId = Number(item.mediaId)
        if (Number.isInteger(parsedMediaId) && parsedMediaId > 0) {
          rawMediaId = parsedMediaId
        }
      }
      if (typeof item.mediaUrl === 'string' && item.mediaUrl.trim()) {
        rawMediaUrl = item.mediaUrl.trim()
      }
      if (item.mediaIndex !== undefined && item.mediaIndex !== null && item.mediaIndex !== '') {
        const parsedIdx = Number(item.mediaIndex)
        if (Number.isInteger(parsedIdx) && parsedIdx >= 0) {
          rawMediaIndex = parsedIdx
        }
      }
      posX = normalizePercent(item.posX)
      posY = normalizePercent(item.posY)
    }

    if (!rawUserId) continue
    const key = rawUserId.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)

    tags.push({
      userId: rawUserId,
      mediaId: rawMediaId,
      mediaUrl: rawMediaUrl,
      mediaIndex: rawMediaIndex,
      posX,
      posY,
    })
  }

  if (tags.length > MAX_TAGS_PER_POST) {
    return {
      provided: true,
      error: `Mỗi bài viết chỉ được gắn thẻ tối đa ${MAX_TAGS_PER_POST} người`,
    }
  }

  return { provided: true, tags }
}

async function resolveAndValidatePostTags({
  actorUser,
  inputTags,
  keptMediaList = [],
  postId = null,
  existingTags = [],
}) {
  const actorId = Number(actorUser.id)
  if (!Array.isArray(inputTags) || inputTags.length === 0) {
    return { resolved: [] }
  }

  const existingByUserId = new Map(existingTags.map((t) => [Number(t.tagged_user_id), t]))
  const mediaIdByUrl = new Map()
  const keptMediaIds = new Set()
  for (const media of keptMediaList) {
    const mid = Number(media.id)
    keptMediaIds.add(mid)
    mediaIdByUrl.set(media.media_url, mid)
    if (postId) {
      mediaIdByUrl.set(timelineMediaUrl({ ...media, post_id: postId }), mid)
    }
  }

  const publicOrHandleKeys = [...new Set(inputTags.map((item) => item.userId))]
  const numericIds = publicOrHandleKeys.filter((k) => /^\d+$/.test(k)).map((k) => Number(k))
  const textKeys = publicOrHandleKeys.filter((k) => !/^\d+$/.test(k))
  const handleKeys = textKeys.map((k) => k.replace(/^@/, '').toLowerCase())

  const conditions = []
  const params = []
  if (numericIds.length > 0) {
    conditions.push(`id IN (${numericIds.map(() => '?').join(', ')})`)
    params.push(...numericIds)
  }
  if (textKeys.length > 0) {
    conditions.push(`public_id IN (${textKeys.map(() => '?').join(', ')})`)
    params.push(...textKeys)
    conditions.push(`LOWER(handle) IN (${handleKeys.map(() => '?').join(', ')})`)
    params.push(...handleKeys)
  }

  if (conditions.length === 0) {
    return { error: 'Danh sách gắn thẻ không hợp lệ', statusCode: 422 }
  }

  const [userRows] = await pool.query(
    `SELECT id, public_id, full_name, display_name, handle, role,
            allow_post_tagging, review_tagged_posts
     FROM users
     WHERE (${conditions.join(' OR ')})
       AND is_active = 1
       AND deleted_at IS NULL
       AND deactivated_at IS NULL
       AND deletion_scheduled_at IS NULL`,
    params,
  )

  const userMap = new Map()
  for (const u of userRows) {
    userMap.set(String(u.id), u)
    userMap.set(String(u.public_id).toLowerCase(), u)
    if (u.handle) userMap.set(String(u.handle).toLowerCase(), u)
  }

  const resolved = []
  const seenResolvedIds = new Set()

  for (const tag of inputTags) {
    const rawKey = tag.userId
    const matched =
      userMap.get(rawKey) ||
      userMap.get(rawKey.toLowerCase()) ||
      userMap.get(rawKey.replace(/^@/, '').toLowerCase())

    if (!matched) {
      return { error: 'Người dùng được gắn thẻ không tồn tại hoặc không khả dụng', statusCode: 404 }
    }

    const taggedUserId = Number(matched.id)
    if (taggedUserId === actorId) {
      return { error: 'Bạn không thể tự gắn thẻ chính mình', statusCode: 422 }
    }
    if (seenResolvedIds.has(taggedUserId)) continue
    seenResolvedIds.add(taggedUserId)

    const [blockRows] = await pool.query(
      `SELECT 1 FROM contacts
       WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
         AND status = 'blocked'
       LIMIT 1`,
      [actorId, taggedUserId, taggedUserId, actorId],
    )
    if (blockRows.length > 0) {
      return { error: 'Không thể gắn thẻ người dùng này', statusCode: 403 }
    }

    const access = await assertTargetUserAccess(pool, actorUser, {
      id: taggedUserId,
      role: matched.role,
    })
    if (!access.allowed) {
      return { error: 'Bạn không có quyền gắn thẻ tài khoản này', statusCode: access.statusCode || 403 }
    }

    const existingRow = existingByUserId.get(taggedUserId)
    if (!existingRow && matched.allow_post_tagging !== undefined && Number(matched.allow_post_tagging) === 0) {
      return {
        error: `${matched.display_name || matched.full_name} hiện không cho phép gắn thẻ`,
        code: 'TAGGING_DISABLED',
        statusCode: 403,
      }
    }

    let resolvedMediaId = null
    if (tag.mediaId !== null) {
      if (!keptMediaIds.has(tag.mediaId)) {
        return { error: 'Ảnh/video được gắn thẻ không thuộc bài viết này', statusCode: 422 }
      }
      resolvedMediaId = tag.mediaId
    } else if (tag.mediaUrl) {
      const matchedMediaId = mediaIdByUrl.get(tag.mediaUrl)
      if (!matchedMediaId) {
        return { error: 'Ảnh/video được gắn thẻ không thuộc bài viết này', statusCode: 422 }
      }
      resolvedMediaId = matchedMediaId
    }

    const needsReview = Boolean(matched.review_tagged_posts)
    const status = existingRow ? existingRow.status : (needsReview ? 'pending' : 'approved')

    resolved.push({
      taggedUserId,
      mediaId: resolvedMediaId,
      mediaIndex: tag.mediaIndex,
      posX: tag.posX,
      posY: tag.posY,
      status,
      isHiddenFromProfile: existingRow ? Number(existingRow.is_hidden_from_profile || 0) : 0,
      isNew: !existingRow,
    })
  }

  return { resolved }
}

function finalizeNewMediaTagBindings(resolvedTags, uploadedMediaIds) {
  if (!Array.isArray(resolvedTags) || resolvedTags.length === 0) return []
  return resolvedTags.map((tag) => {
    if (tag.mediaId === null && tag.mediaIndex !== null && tag.mediaIndex < uploadedMediaIds.length) {
      return { ...tag, mediaId: Number(uploadedMediaIds[tag.mediaIndex]) }
    }
    return tag
  })
}

async function syncPostTags({
  postId,
  actorUser,
  postContent = '',
  postPrivacy = 'public',
  resolvedTags = [],
  existingTags = [],
  isCreate = false,
}) {
  const actorId = Number(actorUser.id)
  const existingByUserId = new Map(existingTags.map((t) => [Number(t.tagged_user_id), t]))
  const keepUserIds = new Set(resolvedTags.map((t) => t.taggedUserId))

  const removedIds = existingTags
    .filter((row) => !keepUserIds.has(Number(row.tagged_user_id)))
    .map((row) => row.id)

  if (removedIds.length > 0) {
    await pool.query(
      `DELETE FROM profile_post_tags WHERE post_id = ? AND id IN (${removedIds.map(() => '?').join(', ')})`,
      [postId, ...removedIds],
    )
  }

  const newlyTaggedForNotif = []
  for (const tag of resolvedTags) {
    const existing = existingByUserId.get(tag.taggedUserId)
    if (existing) {
      await pool.query(
        `UPDATE profile_post_tags
         SET media_id = ?, pos_x = ?, pos_y = ?, updated_at = NOW()
         WHERE id = ? AND post_id = ?`,
        [tag.mediaId, tag.posX, tag.posY, existing.id, postId],
      )
    } else {
      await pool.query(
        `INSERT INTO profile_post_tags
          (id, post_id, media_id, tagged_user_id, tagged_by_user_id, pos_x, pos_y, status, is_hidden_from_profile, reviewed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        [
          crypto.randomUUID(),
          postId,
          tag.mediaId,
          tag.taggedUserId,
          actorId,
          tag.posX,
          tag.posY,
          tag.status,
          tag.status === 'approved' ? new Date() : null,
        ],
      )
      newlyTaggedForNotif.push(tag)
    }
  }

  if (newlyTaggedForNotif.length > 0 && postPrivacy !== 'only_me') {
    let eligibleRecipients = newlyTaggedForNotif
    if (postPrivacy === 'friends') {
      const candidateIds = newlyTaggedForNotif.map((t) => t.taggedUserId)
      const [friendRows] = await pool.query(
        `SELECT CASE WHEN owner_user_id = ? THEN contact_user_id ELSE owner_user_id END AS friend_id
         FROM contacts
         WHERE status = 'accepted'
           AND ((owner_user_id = ? AND contact_user_id IN (${candidateIds.map(() => '?').join(', ')}))
             OR (contact_user_id = ? AND owner_user_id IN (${candidateIds.map(() => '?').join(', ')})))`,
        [actorId, actorId, ...candidateIds, actorId, ...candidateIds],
      )
      const friendSet = new Set(friendRows.map((r) => Number(r.friend_id)))
      eligibleRecipients = newlyTaggedForNotif.filter((t) => friendSet.has(t.taggedUserId))
    }
    const actorName = actorUser.display_name || actorUser.full_name
    const previewBody = String(postContent || '').trim().slice(0, 140)
    const approvedIds = []
    const reviewIds = []

    for (const tag of eligibleRecipients) {
      const isPending = tag.status === 'pending'
      const actionType = isPending ? 'post_tag_review' : 'post_tag'
      const title = (isPending
        ? `${actorName} đã gắn thẻ bạn (chờ duyệt)`
        : `${actorName} đã gắn thẻ bạn trong một bài viết`).slice(0, 160)
      try {
        await pool.execute(
          `INSERT INTO notifications (user_id, actor_id, type, action_type, post_id, title, body)
           VALUES (?, ?, 'mention', ?, ?, ?, ?)`,
          [tag.taggedUserId, actorId, actionType, postId, title, previewBody],
        )
        if (isPending) {
          reviewIds.push(tag.taggedUserId)
        } else {
          approvedIds.push(tag.taggedUserId)
        }
      } catch {
        // Non-fatal notification insert
      }
    }

    if (approvedIds.length > 0) {
      emitToUsers(approvedIds, 'notifications:changed', {
        eventType: 'post_tag',
        postId,
        actorUserId: String(actorId),
      })
      sendWebPushToUsers(approvedIds, {
        type: 'mention',
        title: `${actorName} đã gắn thẻ bạn trong một bài viết`.slice(0, 160),
        body: previewBody || (isCreate ? 'Bài viết mới' : 'Bài viết đã cập nhật'),
        tag: `post-tag:${postId}:${actorId}`,
        url: `/post/${encodeURIComponent(postId)}`,
      }).catch(() => undefined)
    }

    if (reviewIds.length > 0) {
      emitToUsers(reviewIds, 'notifications:changed', {
        eventType: 'post_tag_review',
        postId,
        actorUserId: String(actorId),
      })
      sendWebPushToUsers(reviewIds, {
        type: 'mention',
        title: `${actorName} đã gắn thẻ bạn (chờ duyệt)`.slice(0, 160),
        body: previewBody || 'Nhấn để xét duyệt thẻ bài viết',
        tag: `post-tag-review:${postId}:${actorId}`,
        url: `/post/${encodeURIComponent(postId)}`,
      }).catch(() => undefined)
    }
  }
}

async function hydratePostTagsForPosts(postRows, viewerId, mediaRows = []) {
  const tagsByPost = new Map()
  const myTagByPost = new Map()
  if (!Array.isArray(postRows) || postRows.length === 0) {
    return { tagsByPost, myTagByPost }
  }

  const postIds = postRows.map((p) => p.id)
  const postAuthorMap = new Map(postRows.map((p) => [p.id, Number(p.user_id)]))
  const numericViewerId = viewerId ? Number(viewerId) : 0
  const placeholders = postIds.map(() => '?').join(', ')

  const [[tagRows], resolvedMediaRows] = await Promise.all([
    pool.query(
      `SELECT t.id, t.post_id, t.media_id, t.tagged_user_id, t.pos_x, t.pos_y,
              t.status, t.is_hidden_from_profile, t.reviewed_at, t.created_at,
              u.public_id AS user_public_id, u.full_name, u.display_name,
              u.handle, u.avatar_url, u.role AS user_role, u.is_verified_badge AS user_verified_badge
       FROM profile_post_tags t
       JOIN users u ON u.id = t.tagged_user_id
       WHERE t.post_id IN (${placeholders})
         AND t.status IN ('approved', 'pending')
         AND u.is_active = 1
         AND u.deleted_at IS NULL
         AND u.deactivated_at IS NULL
         AND u.deletion_scheduled_at IS NULL
         AND (
           ? = 0 OR NOT EXISTS (
             SELECT 1 FROM contacts blk
             WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = t.tagged_user_id)
                 OR (blk.owner_user_id = t.tagged_user_id AND blk.contact_user_id = ?))
               AND blk.status = 'blocked'
           )
         )
       ORDER BY t.created_at ASC, t.id ASC`,
      [...postIds, numericViewerId, numericViewerId, numericViewerId],
    ),
    Promise.resolve(mediaRows),
  ])

  const mediaUrlById = new Map()
  for (const m of resolvedMediaRows || []) {
    mediaUrlById.set(Number(m.id), timelineMediaUrl(m))
  }

  for (const row of tagRows) {
    const postAuthorId = postAuthorMap.get(row.post_id)
    const isSelfTag = numericViewerId > 0 && Number(row.tagged_user_id) === numericViewerId
    const isAuthor = numericViewerId > 0 && postAuthorId === numericViewerId
    const mediaId = row.media_id ? Number(row.media_id) : null
    const mediaUrl = mediaId ? (mediaUrlById.get(mediaId) || null) : null

    const mappedTag = {
      id: row.id,
      userId: row.user_public_id,
      userName: row.display_name || row.full_name,
      userHandle: row.handle || null,
      userAvatar: row.avatar_url || null,
      userRole: row.user_role || 'user',
      userVerifiedBadge: resolveVerifiedBadge(row.user_verified_badge, row.user_role),
      mediaId,
      mediaUrl,
      posX: row.pos_x !== null && row.pos_x !== undefined ? Number(row.pos_x) : null,
      posY: row.pos_y !== null && row.pos_y !== undefined ? Number(row.pos_y) : null,
      status: row.status,
      isHiddenFromProfile: Boolean(row.is_hidden_from_profile),
      createdAt: row.created_at,
    }

    if (isSelfTag) {
      myTagByPost.set(row.post_id, {
        id: row.id,
        status: row.status,
        isHiddenFromProfile: Boolean(row.is_hidden_from_profile),
        mediaId,
        mediaUrl,
      })
    }

    if (row.status === 'pending' && !isSelfTag && !isAuthor) {
      continue
    }

    if (!tagsByPost.has(row.post_id)) tagsByPost.set(row.post_id, [])
    tagsByPost.get(row.post_id).push(mappedTag)
  }

  return { tagsByPost, myTagByPost }
}

async function listTaggableUsers(req, res, next) {
  try {
    const viewerId = Number(req.user.id)
    const viewerRole = String(req.user.role || '').toLowerCase()
    const isViewerPrivileged = viewerRole === 'admin' || viewerRole === 'owner'
    const rawQuery = String(req.query.q || '').trim().slice(0, 80)
    const rawLimit = Number(req.query.limit)
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 30) : 15

    const isFriendExpr = `
      EXISTS (
        SELECT 1 FROM contacts cf
        WHERE cf.status = 'accepted'
          AND ((cf.owner_user_id = ? AND cf.contact_user_id = u.id)
            OR (cf.owner_user_id = u.id AND cf.contact_user_id = ?))
      )
    `
    const params = [viewerId, viewerId, viewerId, viewerId, viewerId]
    let searchSql = ''
    if (rawQuery) {
      const cleanedQuery = rawQuery.replace(/^@/, '')
      const folded = foldVietnamese(cleanedQuery)
      const like = `%${escapeLikePattern(folded || cleanedQuery)}%`
      const ngramQuery = buildNgramBooleanQuery(folded)
      if (ngramQuery) {
        searchSql = `AND MATCH(u.search_folded) AGAINST (? IN BOOLEAN MODE) AND u.search_folded LIKE ? ESCAPE '\\\\'`
        params.push(ngramQuery, like)
      } else {
        searchSql = `AND u.search_folded LIKE ? ESCAPE '\\\\'`
        params.push(like)
      }
    }
    const privilegedGuardSql = isViewerPrivileged
      ? '1 = 1'
      : `(u.role NOT IN ('admin', 'owner') OR ${isFriendExpr})`
    if (!isViewerPrivileged) {
      params.push(viewerId, viewerId)
    }
    params.push(limit)

    const [rows] = await pool.query(
      `SELECT u.public_id, u.full_name, u.display_name, u.handle, u.avatar_url,
              u.role, u.is_verified_badge, u.review_tagged_posts,
              (${isFriendExpr}) AS is_friend
       FROM users u
       WHERE u.id <> ?
         AND u.is_active = 1
         AND u.deleted_at IS NULL
         AND u.deactivated_at IS NULL
         AND u.deletion_scheduled_at IS NULL
         AND u.allow_post_tagging = 1
         AND NOT EXISTS (
           SELECT 1 FROM contacts blk
           WHERE blk.status = 'blocked'
             AND ((blk.owner_user_id = ? AND blk.contact_user_id = u.id)
               OR (blk.owner_user_id = u.id AND blk.contact_user_id = ?))
         )
         ${searchSql}
         AND ${privilegedGuardSql}
       ORDER BY is_friend DESC, COALESCE(u.display_name, u.full_name) ASC
       LIMIT ?`,
      params,
    )

    return res.json({
      users: rows.map((row) => ({
        userId: row.public_id,
        userName: row.display_name || row.full_name,
        userHandle: row.handle || null,
        userAvatar: row.avatar_url || null,
        userRole: row.role || 'user',
        userVerifiedBadge: resolveVerifiedBadge(row.user_verified_badge, row.role),
        isFriend: Boolean(row.is_friend),
        requiresReview: Boolean(row.review_tagged_posts),
      })),
    })
  } catch (error) {
    next(error)
  }
}

async function searchPlacesHandler(req, res, next) {
  try {
    const query = typeof req.query.q === 'string' ? req.query.q : ''
    const lat = req.query.lat
    const lng = req.query.lng
    const lang = typeof req.query.lang === 'string' ? req.query.lang : 'vi'
    const result = await searchPlaces({ query, lat, lng, lang })
    return res.json(result)
  } catch (error) {
    next(error)
  }
}

function createPostTagManagementHandlers({ ensureTimelineSchema, hydratePosts, fetchSingleHydratedPost, canViewPost }) {
  async function listMyTaggedPosts(req, res, next) {
    try {
      await ensureTimelineSchema()
      const viewerId = Number(req.user.id)
      const rawStatus = String(req.query.status || 'all').trim().toLowerCase()
      const rawLimit = Number(req.query.limit)
      const rawOffset = Number(req.query.offset)
      const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 40) : 20
      const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0

      let tagFilterSql = `t.status IN ('pending', 'approved')`
      if (rawStatus === 'pending') {
        tagFilterSql = `t.status = 'pending'`
      } else if (rawStatus === 'approved') {
        tagFilterSql = `t.status = 'approved' AND t.is_hidden_from_profile = 0`
      } else if (rawStatus === 'hidden') {
        tagFilterSql = `t.status = 'approved' AND t.is_hidden_from_profile = 1`
      }

      const activeVisibilitySql = `
        p.deleted_at IS NULL
        AND u.is_active = 1
        AND u.deleted_at IS NULL
        AND u.deactivated_at IS NULL
        AND u.deletion_scheduled_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM contacts blk
          WHERE blk.status = 'blocked'
            AND ((blk.owner_user_id = ? AND blk.contact_user_id = p.user_id)
              OR (blk.owner_user_id = p.user_id AND blk.contact_user_id = ?))
        )
        AND (
          p.privacy = 'public'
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

      const [[[pendingRow]], [[countRow]], [rows]] = await Promise.all([
        pool.query(
          `SELECT COUNT(*) AS total
           FROM profile_post_tags t
           JOIN profile_posts p ON p.id = t.post_id
           JOIN users u ON u.id = p.user_id
           WHERE t.tagged_user_id = ?
             AND t.status = 'pending'
             AND ${activeVisibilitySql}`,
          [viewerId, viewerId, viewerId, viewerId, viewerId],
        ),
        pool.query(
          `SELECT COUNT(*) AS total
           FROM profile_post_tags t
           JOIN profile_posts p ON p.id = t.post_id
           JOIN users u ON u.id = p.user_id
           WHERE t.tagged_user_id = ?
             AND ${tagFilterSql}
             AND ${activeVisibilitySql}`,
          [viewerId, viewerId, viewerId, viewerId, viewerId],
        ),
        pool.query(
          `SELECT p.*, u.public_id AS author_public_id, u.full_name AS author_full_name,
                  u.display_name AS author_display_name, u.avatar_url AS author_avatar_url,
                  u.handle AS author_handle, u.role AS author_role, u.is_verified_badge AS author_verified_badge
           FROM profile_post_tags t
           JOIN profile_posts p ON p.id = t.post_id
           JOIN users u ON u.id = p.user_id
           WHERE t.tagged_user_id = ?
             AND ${tagFilterSql}
             AND ${activeVisibilitySql}
           ORDER BY CASE WHEN t.status = 'pending' THEN 0 ELSE 1 END, t.created_at DESC
           LIMIT ? OFFSET ?`,
          [viewerId, viewerId, viewerId, viewerId, viewerId, limit, offset],
        ),
      ])

      const posts = await hydratePosts(rows, viewerId)
      const total = Number(countRow?.total || 0)
      return res.json({
        posts,
        total,
        pendingCount: Number(pendingRow?.total || 0),
        hasMore: offset + posts.length < total,
      })
    } catch (error) {
      next(error)
    }
  }

  async function manageMyPostTag(req, res, next) {
    try {
      await ensureTimelineSchema()
      const viewerId = Number(req.user.id)
      const postId = String(req.params.postId || '').trim()
      const action = String(req.body?.action || '').trim().toLowerCase()

      if (!postId || !VALID_TAG_ACTIONS.has(action)) {
        return res.status(422).json({ message: 'Hành động cập nhật thẻ không hợp lệ' })
      }

      const [tagRows] = await pool.query(
        `SELECT t.id, t.post_id, t.status, t.is_hidden_from_profile, p.user_id, p.privacy, p.deleted_at
         FROM profile_post_tags t
         JOIN profile_posts p ON p.id = t.post_id
         WHERE t.post_id = ? AND t.tagged_user_id = ? AND p.deleted_at IS NULL
         LIMIT 1`,
        [postId, viewerId],
      )
      const tag = tagRows[0]
      if (!tag) {
        return res.status(404).json({ message: 'Không tìm thấy thẻ gắn với bạn trên bài viết này' })
      }
      if (!(await canViewPost(viewerId, tag))) {
        return res.status(403).json({ message: 'Bạn không có quyền thao tác với bài viết này' })
      }

      if (action === 'approve') {
        await pool.query(
          `UPDATE profile_post_tags
           SET status = 'approved', is_hidden_from_profile = 0, reviewed_at = NOW(), updated_at = NOW()
           WHERE id = ? AND tagged_user_id = ?`,
          [tag.id, viewerId],
        )
      } else if (action === 'reject') {
        await pool.query(
          `UPDATE profile_post_tags
           SET status = 'rejected', is_hidden_from_profile = 1, reviewed_at = NOW(), updated_at = NOW()
           WHERE id = ? AND tagged_user_id = ?`,
          [tag.id, viewerId],
        )
      } else if (action === 'hide') {
        await pool.query(
          `UPDATE profile_post_tags
           SET is_hidden_from_profile = 1, updated_at = NOW()
           WHERE id = ? AND tagged_user_id = ?`,
          [tag.id, viewerId],
        )
      } else if (action === 'unhide') {
        await pool.query(
          `UPDATE profile_post_tags
           SET status = 'approved', is_hidden_from_profile = 0, reviewed_at = COALESCE(reviewed_at, NOW()), updated_at = NOW()
           WHERE id = ? AND tagged_user_id = ?`,
          [tag.id, viewerId],
        )
      }

      const post = await fetchSingleHydratedPost(postId, viewerId)
      return res.json({
        success: true,
        action,
        postId,
        post,
      })
    } catch (error) {
      next(error)
    }
  }

  async function removeMyPostTag(req, res, next) {
    try {
      await ensureTimelineSchema()
      const viewerId = Number(req.user.id)
      const postId = String(req.params.postId || '').trim()

      const [result] = await pool.query(
        'DELETE FROM profile_post_tags WHERE post_id = ? AND tagged_user_id = ?',
        [postId, viewerId],
      )
      if (!result || result.affectedRows === 0) {
        return res.status(404).json({ message: 'Không tìm thấy thẻ gắn với bạn trên bài viết này' })
      }

      const post = await fetchSingleHydratedPost(postId, viewerId)
      return res.json({
        success: true,
        removed: true,
        postId,
        post,
      })
    } catch (error) {
      next(error)
    }
  }

  return {
    listMyTaggedPosts,
    manageMyPostTag,
    removeMyPostTag,
  }
}

module.exports = {
  MAX_TAGS_PER_POST,
  createPostTagManagementHandlers,
  finalizeNewMediaTagBindings,
  hydratePostTagsForPosts,
  listTaggableUsers,
  parseTaggedUsersInput,
  resolveAndValidatePostTags,
  searchPlacesHandler,
  syncPostTags,
}
