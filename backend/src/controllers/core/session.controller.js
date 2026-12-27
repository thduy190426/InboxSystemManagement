const { pool } = require('../../config/db')
const { disconnectUserSessions } = require('../../realtime/socket')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const {
  deletePushSubscriptionsByUser,
  deleteInactivePushSubscriptionsByUser,
} = require('../../services/push.service')
const { updateUserPresenceFromSessions } = require('../../services/presence.service')

function getCurrentSessionId(request) {
  const sid = Number(request?.user?.session_id)
  return Number.isSafeInteger(sid) && sid > 0 ? sid : null
}

function toPublicSession(row, currentSessionId) {
  return {
    id: String(row.id),
    deviceName: row.device_name,
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
    isCurrent: currentSessionId !== null ? Number(row.id) === currentSessionId : false,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function listSessions(request, response, next) {
  try {
    const currentSessionId = getCurrentSessionId(request)
    const [rows] = await pool.execute(
      `SELECT
        id,
        device_name,
        ip_address,
        user_agent,
        expires_at,
        revoked_at,
        created_at,
        updated_at
      FROM user_sessions
      WHERE user_id = ?
      ORDER BY revoked_at IS NULL DESC, updated_at DESC, created_at DESC`,
      [request.user.id],
    )

    response.json({
      sessions: rows.map((row) => toPublicSession(row, currentSessionId)),
    })
  } catch (error) {
    next(error)
  }
}

async function revokeSession(request, response, next) {
  try {
    const sessionId = Number(request.params.sessionId)

    if (!Number.isSafeInteger(sessionId) || sessionId <= 0) {
      return response.status(400).json({
        message: 'Phiên đăng nhập không hợp lệ!',
      })
    }

    const currentSessionId = getCurrentSessionId(request)
    const [rows] = await pool.execute(
      `SELECT id, revoked_at
      FROM user_sessions
      WHERE id = ? AND user_id = ?
      LIMIT 1`,
      [sessionId, request.user.id],
    )
    const session = rows[0] || null

    if (!session) {
      return response.status(404).json({
        message: 'Không tìm thấy phiên đăng nhập!',
      })
    }

    if (!session.revoked_at) {
      await pool.execute(
        `UPDATE user_sessions
        SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND user_id = ?`,
        [sessionId, request.user.id],
      )
      invalidateUserSessionCache(request.user.id)
    }
    await deletePushSubscriptionsByUser(request.user.id, sessionId)
    if (!session.revoked_at) {
      await disconnectUserSessions(request.user.id, {
        targetSessionIds: [Number(session.id)],
        reason: 'session_revoked',
        message: 'Phiên đăng nhập này đã bị thu hồi.',
      })
      await updateUserPresenceFromSessions(request.user.id, { mode: 'offline-only' })
    }

    response.json({
      message: 'Đã thu hồi phiên đăng nhập!',
      revokedSessionId: String(session.id),
      revokedCurrentSession: currentSessionId !== null
        ? Number(session.id) === currentSessionId
        : false,
    })
  } catch (error) {
    next(error)
  }
}

async function revokeOtherSessions(request, response, next) {
  try {
    const currentSessionId = getCurrentSessionId(request)

    if (!currentSessionId) {
      return response.status(401).json({
        message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn!',
      })
    }

    const [result] = await pool.execute(
      `UPDATE user_sessions
      SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE user_id = ?
        AND id <> ?
        AND revoked_at IS NULL`,
      [request.user.id, currentSessionId],
    )

    invalidateUserSessionCache(request.user.id)
    await deleteInactivePushSubscriptionsByUser(request.user.id)
    await disconnectUserSessions(request.user.id, {
      excludeSessionId: currentSessionId,
      reason: 'session_revoked',
      message: 'Phiên đăng nhập đã bị đăng xuất từ xa.',
    })
    await updateUserPresenceFromSessions(request.user.id, { mode: 'offline-only' })

    response.json({
      message: 'Đã đăng xuất khỏi các thiết bị khác!',
      revokedCount: result.affectedRows || 0,
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  listSessions,
  revokeOtherSessions,
  revokeSession,
}
