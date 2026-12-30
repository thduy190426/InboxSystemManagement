const { createHash } = require('crypto')
const { pool } = require('../config/db')
const { ensureUserProfileColumns } = require('../utils/userProfileColumns')
const { getSystemSettings } = require('../services/platformSettings.service')
const { isSignedAccessToken, verifyAccessToken } = require('../services/auth/accessToken.service')
const { publishSessionInvalidation } = require('../config/redis')

const sessionCache = new Map()
const CACHE_TTL = 30000
const MAX_CACHE_SIZE = 1000

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function cacheKeyForSessionId(sessionId) {
  return `sid:${Number(sessionId)}`
}

function invalidateSessionCacheLocal(sessionId) {
  if (!sessionId) return
  sessionCache.delete(cacheKeyForSessionId(sessionId))
}

function invalidateUserSessionCacheLocal(userId) {
  if (!userId) return
  const targetId = Number(userId)
  for (const [key, entry] of sessionCache.entries()) {
    if (Number(entry?.user?.id) === targetId) {
      sessionCache.delete(key)
    }
  }
}

function applyRemoteSessionInvalidation(payload) {
  if (!payload || typeof payload !== 'object') return
  if (payload.sessionId) {
    invalidateSessionCacheLocal(payload.sessionId)
  }
  if (payload.userId) {
    invalidateUserSessionCacheLocal(payload.userId)
  }
}

function invalidateTokenCache(rawToken) {
  if (!rawToken) return
  if (isSignedAccessToken(rawToken)) {
    const payload = verifyAccessToken(rawToken, { nowMs: 0 })
    if (payload?.sessionId) {
      invalidateSessionCacheById(payload.sessionId)
    }
    return
  }
  sessionCache.delete(hashToken(rawToken))
}

function invalidateSessionCacheById(sessionId) {
  if (!sessionId) return
  invalidateSessionCacheLocal(sessionId)
  void publishSessionInvalidation({ sessionId: Number(sessionId) })
}

function invalidateUserSessionCache(userId) {
  if (!userId) return
  invalidateUserSessionCacheLocal(userId)
  void publishSessionInvalidation({ userId: Number(userId) })
}

function isLegacyBearerRefreshAllowed() {
  if (process.env.NODE_ENV === 'production') return false
  return String(process.env.ALLOW_LEGACY_BEARER_REFRESH || '').trim().toLowerCase() === 'true'
}

function setSessionCacheEntry(key, user) {
  if (sessionCache.size >= MAX_CACHE_SIZE) {
    const firstKey = sessionCache.keys().next().value
    sessionCache.delete(firstKey)
  }
  sessionCache.set(key, {
    user,
    timestamp: Date.now(),
  })
}

async function resolveAuthenticatedUserFromToken(token) {
  if (isSignedAccessToken(token)) {
    const payload = verifyAccessToken(token)
    if (!payload) return null
    const key = cacheKeyForSessionId(payload.sessionId)
    if (sessionCache.has(key)) {
      const cached = sessionCache.get(key)
      if (
        Date.now() - cached.timestamp < CACHE_TTL &&
        Number(cached.user?.id) === payload.userId &&
        payload.exp * 1000 > Date.now()
      ) {
        return cached.user
      }
      sessionCache.delete(key)
    }

    await ensureUserProfileColumns()
    const [rows] = await pool.execute(
      `SELECT
        users.id,
        users.public_id,
        users.full_name,
        users.display_name,
        users.email,
        users.avatar_url,
        users.role,
        users.is_verified_badge,
        users.plan_tier,
        users.presence,
        users.show_activity_status,
        users.show_typing_indicator,
        users.show_read_receipts,
        users.allow_post_tagging,
        users.review_tagged_posts,
        user_sessions.id AS session_id
      FROM user_sessions
      INNER JOIN users ON users.id = user_sessions.user_id
      WHERE user_sessions.id = ?
        AND user_sessions.user_id = ?
        AND user_sessions.revoked_at IS NULL
        AND user_sessions.expires_at > CURRENT_TIMESTAMP
        AND users.is_active = 1
        AND users.deleted_at IS NULL
        AND users.deactivated_at IS NULL
        AND users.deletion_scheduled_at IS NULL
      LIMIT 1`,
      [payload.sessionId, payload.userId],
    )
    if (!rows[0]) return null
    setSessionCacheEntry(key, rows[0])
    return rows[0]
  }

  if (!isLegacyBearerRefreshAllowed()) {
    return null
  }

  const hashedToken = hashToken(token)
  if (sessionCache.has(hashedToken)) {
    const cached = sessionCache.get(hashedToken)
    if (Date.now() - cached.timestamp < CACHE_TTL) {
      return cached.user
    }
    sessionCache.delete(hashedToken)
  }

  await ensureUserProfileColumns()
  const [rows] = await pool.execute(
    `SELECT
      users.id,
      users.public_id,
      users.full_name,
      users.display_name,
      users.email,
      users.avatar_url,
      users.role,
      users.is_verified_badge,
      users.plan_tier,
      users.presence,
      users.show_activity_status,
      users.show_typing_indicator,
      users.show_read_receipts,
      users.allow_post_tagging,
      users.review_tagged_posts,
      user_sessions.id AS session_id
    FROM user_sessions
    INNER JOIN users ON users.id = user_sessions.user_id
    WHERE user_sessions.refresh_token_hash = ?
      AND user_sessions.revoked_at IS NULL
      AND user_sessions.expires_at > CURRENT_TIMESTAMP
      AND users.is_active = 1
      AND users.deleted_at IS NULL
      AND users.deactivated_at IS NULL
      AND users.deletion_scheduled_at IS NULL
    LIMIT 1`,
    [hashedToken],
  )
  if (!rows[0]) return null
  setSessionCacheEntry(hashedToken, rows[0])
  return rows[0]
}

async function authenticate(request, response, next) {
  try {
    const authorization = request.get('authorization') || ''
    const [scheme, token] = authorization.split(' ')

    if (scheme !== 'Bearer' || !token) {
      return response.status(401).json({
        message: 'Bạn cần đăng nhập để tiếp tục',
      })
    }

    const user = await resolveAuthenticatedUserFromToken(token)
    if (!user) {
      return response.status(401).json({
        message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn',
      })
    }

    const sysSettings = await getSystemSettings()
    const canBypassMaintenance =
      user.role === 'admin' ||
      user.role === 'owner' ||
      String(request.originalUrl || '').startsWith('/api/auth/logout')
    if (sysSettings.maintenanceMode && !canBypassMaintenance) {
      return response.status(503).json({
        code: 'MAINTENANCE_MODE',
        message: sysSettings.maintenanceMessage || 'Hệ thống đang bảo trì. Vui lòng quay lại sau.',
      })
    }

    request.user = user
    next()
  } catch (error) {
    next(error)
  }
}

async function optionalAuthenticate(request, _response, next) {
  try {
    const authorization = request.get('authorization') || ''
    const [scheme, token] = authorization.split(' ')
    if (scheme !== 'Bearer' || !token) {
      request.user = null
      return next()
    }

    request.user = await resolveAuthenticatedUserFromToken(token)
    next()
  } catch {
    request.user = null
    next()
  }
}

function requireAdmin(request, response, next) {
  if (!request.user) {
    return response.status(401).json({
      message: 'Bạn cần đăng nhập để tiếp tục',
    })
  }

  if (request.user.role !== 'admin' && request.user.role !== 'owner') {
    return response.status(403).json({
      message: 'Bạn không có quyền truy cập khu vực quản trị',
    })
  }

  const rawIp = request.ip || request.socket?.remoteAddress || null
  if (rawIp) {
    request.user._requestIp = String(rawIp).replace(/^::ffff:/, '').trim().slice(0, 45)
  }

  next()
}

function requireOwner(request, response, next) {
  if (!request.user) {
    return response.status(401).json({
      message: 'Bạn cần đăng nhập để tiếp tục',
    })
  }

  if (request.user.role !== 'owner') {
    return response.status(403).json({
      message: 'Chỉ chủ sở hữu hệ thống (owner) mới có quyền thực hiện thao tác này',
    })
  }

  next()
}

module.exports = {
  authenticate,
  optionalAuthenticate,
  requireAdmin,
  requireOwner,
  applyRemoteSessionInvalidation,
  invalidateSessionCacheById,
  invalidateTokenCache,
  invalidateUserSessionCache,
}
