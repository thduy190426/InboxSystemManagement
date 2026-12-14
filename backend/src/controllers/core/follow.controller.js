const { pool } = require('../../config/db');
const { attachMutualFriendsSummary } = require('../../services/mutualFriends.service');
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns');
const {
  PRIVILEGED_ACCOUNT_ROLES_SQL,
  assertTargetUserAccess,
  isPrivilegedAccountRole,
} = require('../../utils/adminAccessPolicy');
const {
  ensureTimelineSchema,
  resolveTargetUser,
  isBlockedBetween,
  canViewPost,
  fetchSingleHydratedPost,
} = require('./timeline.controller')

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
