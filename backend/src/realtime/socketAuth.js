const { createHash } = require('crypto')
const { pool } = require('../config/db')
const logger = require('../utils/logger')
const { getConversationRoom } = require('./socketEmitters')
const { isSignedAccessToken, verifyAccessToken } = require('../services/auth/accessToken.service')

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function getSocketUserContext(socket) {
  if (!socket.user) {
    return null
  }

  return { authenticated: true }
}

function logSocketEvent(socket, eventName, payload, ack) {
  const startedAt = process.hrtime.bigint()
  const isProduction = process.env.NODE_ENV === 'production'
  const isDebug =
    typeof logger.isDebugEnabled === 'function'
      ? logger.isDebugEnabled()
      : process.env.DEBUG === 'true' || process.env.LOG_LEVEL === 'debug'

  logger.debug('[BE][SOCKET][START]', {
    socketId: socket.id,
    event: eventName,
    authenticated: Boolean(socket.user),
  })

  if (typeof ack !== 'function') {
    return ack
  }

  return (response) => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000
    const isError = response && response.ok === false

    if (isError || !isProduction || isDebug) {
      const level = isError ? 'warn' : 'info'
      const label = isError ? 'ERROR' : 'SUCCESS'

      logger[level](`[BE][SOCKET][${label}]`, {
        socketId: socket.id,
        event: eventName,
        durationMs: Number(durationMs.toFixed(2)),
        authenticated: Boolean(socket.user),
      })
    }

    return ack(response)
  }
}

async function authenticateSocket(socket, next) {
  try {
    const token = socket.handshake.auth?.token

    if (!token) {
      next(new Error('Missing auth token!'))
      return
    }

    let rows = []
    if (isSignedAccessToken(token)) {
      const payload = verifyAccessToken(token)
      if (!payload) {
        next(new Error('Invalid or expired access token!'))
        return
      }
      ;[rows] = await pool.execute(
        `SELECT
          users.id,
          users.public_id,
          users.full_name,
          users.display_name,
          users.avatar_url,
          users.role,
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
    } else if (
      process.env.NODE_ENV !== 'production' &&
      String(process.env.ALLOW_LEGACY_BEARER_REFRESH || '').trim().toLowerCase() === 'true'
    ) {
      ;[rows] = await pool.execute(
        `SELECT
          users.id,
          users.public_id,
          users.full_name,
          users.display_name,
          users.avatar_url,
          users.role,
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
        [hashToken(token)],
      )
    }

    if (!rows[0]) {
      next(new Error('Invalid auth token!'))
      return
    }

    socket.user = rows[0]
    socket.data.sessionId = Number(rows[0].session_id)
    next()
  } catch (error) {
    next(error)
  }
}

async function joinConversationRooms(socket) {
  const [rows] = await pool.execute(
    `SELECT conversation_id
    FROM conversation_participants
    WHERE user_id = ? AND left_at IS NULL`,
    [socket.user.id],
  )

  const activeRooms = new Set(rows.map((row) => getConversationRoom(row.conversation_id)))
  for (const room of socket.rooms) {
    if (room.startsWith('conversation:') && !activeRooms.has(room)) {
      socket.leave(room)
    }
  }
  activeRooms.forEach((room) => {
    socket.join(room)
  })
}

module.exports = {
  authenticateSocket,
  getSocketUserContext,
  hashToken,
  joinConversationRooms,
  logSocketEvent,
}
