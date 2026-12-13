const path = require('path')

const PRIVATE_CLOUD_PREFIX = 'timeline-private:cloudinary/'
const MEDIA_FORMATS = Object.freeze({
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  webp: 'image/webp', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
})

function timelineMediaUrl(media) {
  return `/api/users/posts/${media.post_id}/media/${media.id}/${media.media_type}`
}

function resolveTimelineStorage(media) {
  const url = String(media.media_url || '')
  const publicId = String(media.media_public_id || '')
  if (url.startsWith(PRIVATE_CLOUD_PREFIX)) {
    const format = url.slice(PRIVATE_CLOUD_PREFIX.length)
    if (MEDIA_FORMATS[format]?.startsWith(`${media.media_type}/`) &&
        /^[a-zA-Z0-9_/-]+$/.test(publicId) &&
        !publicId.split('/').some((part) => !part || part === '.' || part === '..') &&
        !publicId.startsWith('local/')) {
      return { storage: 'cloudinary', publicId, format, contentType: MEDIA_FORMATS[format] }
    }
    return null
  }

  // Legacy local URLs are references only: their origin is never fetched.
  let pathname
  try { pathname = new URL(url, 'http://timeline.invalid').pathname } catch { return null }
  const match = /^\/uploads\/posts\/([a-zA-Z0-9_-]+\.(jpg|jpeg|png|gif|webp|avif|mp4|webm|mov))$/.exec(pathname)
  if (!match || (publicId && publicId !== `local/posts/${match[1]}`)) return null
  const contentType = MEDIA_FORMATS[match[2]]
  if (!contentType.startsWith(`${media.media_type}/`)) return null
  return { storage: 'local', filename: match[1], contentType }
}

function denyTimelineStatic(req, res, next) {
  let normalized
  try {
    normalized = path.posix.normalize(decodeURIComponent(req.path).replace(/\\/g, '/'))
  } catch {
    return res.status(404).end()
  }
  // Windows ignores trailing spaces/dots and treats paths case-insensitively.
  const isPosts = normalized.split('/').some((part) => part.split(':')[0].replace(/[ .]+$/g, '').toLowerCase() === 'posts')
  if (isPosts) {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0')
    return res.status(404).end()
  }
  next()
}

function createTimelineMediaHandler({ pool, canViewPost, assertTargetUserAccess, deliverMedia }) {
  return async (req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.vary('Authorization')
    if (!Number.isSafeInteger(Number(req.user?.id)) || Number(req.user.id) <= 0 ||
        !/^[1-9][0-9]{0,19}$/.test(String(req.user?.session_id || ''))) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập!' })
    }
    const { postId, mediaId, kind } = req.params
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(postId || '') ||
        !/^[1-9][0-9]{0,19}$/.test(mediaId || '') || !['image', 'video'].includes(kind)) {
      return res.status(404).json({ message: 'Không tìm thấy media!' })
    }
    try {
      // The shared auth middleware caches sessions. Media must not inherit its revocation delay.
      const [sessions] = await pool.query(
        `SELECT 1 FROM user_sessions viewer_session
         JOIN users viewer ON viewer.id = viewer_session.user_id
         WHERE viewer_session.id = ? AND viewer_session.user_id = ?
           AND viewer_session.revoked_at IS NULL
           AND viewer_session.expires_at > CURRENT_TIMESTAMP
           AND viewer.is_active = 1 AND viewer.deleted_at IS NULL AND viewer.deactivated_at IS NULL
         LIMIT 1`,
        [req.user.session_id, Number(req.user.id)],
      )
      if (!sessions.length) return res.status(401).json({ message: 'Phiên đăng nhập không còn hợp lệ!' })
      const [rows] = await pool.query(
        `SELECT m.media_url, m.media_public_id, m.media_type,
                p.id, p.user_id, p.privacy, p.deleted_at, u.role AS author_role
         FROM profile_post_media m
         JOIN profile_posts p ON p.id = m.post_id
         JOIN users u ON u.id = p.user_id
         WHERE m.id = ? AND p.id = ? AND p.deleted_at IS NULL
           AND u.is_active = 1 AND u.deleted_at IS NULL AND u.deactivated_at IS NULL
         LIMIT 1`,
        [mediaId, postId],
      )
      const media = rows[0]
      if (!media || media.media_type !== kind || !(await canViewPost(Number(req.user.id), media))) {
        return res.status(404).json({ message: 'Không tìm thấy media!' })
      }
      const access = await assertTargetUserAccess(pool, req.user, { id: media.user_id, role: media.author_role })
      if (!access.allowed) return res.status(404).json({ message: 'Không tìm thấy media!' })
      const storage = resolveTimelineStorage(media)
      if (!storage) {
        // Proxying a public legacy asset cannot revoke copies of its old URL.
        return res.status(409).json({
          code: 'TIMELINE_MEDIA_ROLLOUT_BLOCKED',
          message: 'Media cũ chưa được xác minh thu hồi quyền truy cập công khai. Tạm chặn hiển thị; không thay đổi hoặc xóa tệp gốc.',
        })
      }
      await deliverMedia(req, res, storage)
    } catch (error) {
      if (res.headersSent) return res.destroy()
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
        return res.status(404).json({ message: 'Không tìm thấy media!' })
      }
      // Never forward upstream errors: they can contain signed provider URLs.
      const safeError = new Error('Không thể tải media bài viết!')
      safeError.statusCode = 502
      next(safeError)
    }
  }
}

module.exports = {
  PRIVATE_CLOUD_PREFIX, MEDIA_FORMATS, timelineMediaUrl, resolveTimelineStorage,
  denyTimelineStatic, createTimelineMediaHandler,
}
