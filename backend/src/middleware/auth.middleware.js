const { createHash } = require('crypto')
const { pool } = require('../config/db')
const { ensureUserProfileColumns } = require('../utils/userProfileColumns')
const { getSystemSettings } = require('../services/platformSettings.service')

const sessionCache = new Map()
const CACHE_TTL = 30000
const MAX_CACHE_SIZE = 1000

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function invalidateTokenCache(rawToken) {
  if (!rawToken) return
  sessionCache.delete(hashToken(rawToken))
}

function invalidateUserSessionCache(userId) {
  if (!userId) return
  const targetId = Number(userId)
  for (const [key, entry] of sessionCache.entries()) {
    if (Number(entry?.user?.id) === targetId) {
      sessionCache.delete(key)
    }
  }
}

async function authenticate(request, response, next) {
  try {
    const authorization = request.get('authorization') || ''
    const [scheme, token] = authorization.split(' ')

    if (scheme !== 'Bearer' || !token) {
      return response.status(401).json({
        message: 'Bạn cần đăng nhập để tiếp tục!',
      })
    }

    const hashedToken = hashToken(token)

    if (sessionCache.has(hashedToken)) {
      const cached = sessionCache.get(hashedToken)
      if (Date.now() - cached.timestamp < CACHE_TTL) {
        const sysSettings = await getSystemSettings()
        const canBypassMaintenance =
          cached.user.role === 'admin' ||
          cached.user.role === 'owner' ||
          String(request.originalUrl || '').startsWith('/api/auth/logout')
        if (sysSettings.maintenanceMode && !canBypassMaintenance) {
          return response.status(503).json({
            code: 'MAINTENANCE_MODE',
            message: sysSettings.maintenanceMessage || 'Hệ thống đang bảo trì. Vui lòng quay lại sau!',
          })
        }
        request.user = cached.user
        return next()
      } else {
        sessionCache.delete(hashedToken)
      }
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

    if (!rows[0]) {
      return response.status(401).json({
        message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn!',
      })
    }

    if (sessionCache.size >= MAX_CACHE_SIZE) {
      const firstKey = sessionCache.keys().next().value
      sessionCache.delete(firstKey)
    }

    sessionCache.set(hashedToken, {
      user: rows[0],
      timestamp: Date.now()
    })

    const sysSettings = await getSystemSettings()
    const canBypassMaintenance =
      rows[0].role === 'admin' ||
      rows[0].role === 'owner' ||
      String(request.originalUrl || '').startsWith('/api/auth/logout')
    if (sysSettings.maintenanceMode && !canBypassMaintenance) {
      return response.status(503).json({
        code: 'MAINTENANCE_MODE',
        message: sysSettings.maintenanceMessage || 'Hệ thống đang bảo trì. Vui lòng quay lại sau!',
      })
    }

    request.user = rows[0]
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

    const hashedToken = hashToken(token)
    if (sessionCache.has(hashedToken)) {
      const cached = sessionCache.get(hashedToken)
      if (Date.now() - cached.timestamp < CACHE_TTL) {
        request.user = cached.user
        return next()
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
        users.presence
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
    request.user = rows[0] || null
    next()
  } catch {
    request.user = null
    next()
  }
}

function requireAdmin(request, response, next) {
  if (!request.user) {
    return response.status(401).json({
      message: 'Bạn cần đăng nhập để tiếp tục!',
    })
  }

  if (request.user.role !== 'admin' && request.user.role !== 'owner') {
    return response.status(403).json({
      message: 'Bạn không có quyền truy cập khu vực quản trị!',
    })
  }

  next()
}

module.exports = {
  authenticate,
  optionalAuthenticate,
  requireAdmin,
  invalidateTokenCache,
  invalidateUserSessionCache,
}
