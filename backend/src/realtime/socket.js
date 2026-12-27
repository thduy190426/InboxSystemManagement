const { Server } = require('socket.io')
const logger = require('../utils/logger')
const {
  authenticateSocket,
  getSocketUserContext,
  joinConversationRooms,
  logSocketEvent,
} = require('./socketAuth')
const {
  cleanupOrphanedCallsOnDisconnect,
  registerCallSignalingHandlers,
} = require('./callSignaling.handlers')
const { registerTypingHandlers } = require('./typing.handlers')
const PRESENCE_OFFLINE_GRACE_MS = 2500
const PRESENCE_HEARTBEAT_INTERVAL_MS = 45000
const {
  disconnectUserSessions,
  disconnectUserSockets,
  emitBroadcast,
  emitToAdmins,
  emitToConversation,
  emitToConversationExceptUser,
  emitToUsers,
  evictUsersFromConversation,
  getAdminAlertsRoom,
  getConversationRoom,
  getIO,
  getUserRoom,
  joinUsersToConversation,
  setIO,
  syncAdminRoomMembership,
} = require('./socketEmitters')

function initRealtime(server, corsOrigin) {
  const io = new Server(server, {
    maxHttpBufferSize: 64 * 1024,
    cors: {
      origin: corsOrigin,
      credentials: true,
    },
  })
  setIO(io)
  const {
    markUserOfflineFromSocket,
    markUserOnlineFromSocket,
    touchOnlineUsersLastSeen,
  } = require('../services/presence.service')
  const pendingOfflineTimers = new Map()
  const connectedSocketCounts = new Map()

  const presenceHeartbeatTimer = setInterval(() => {
    const activeUserIds = [...connectedSocketCounts.keys()]
    if (activeUserIds.length > 0) {
      void touchOnlineUsersLastSeen(activeUserIds)
    }
  }, PRESENCE_HEARTBEAT_INTERVAL_MS)
  if (typeof presenceHeartbeatTimer.unref === 'function') {
    presenceHeartbeatTimer.unref()
  }

  io.engine.on('connection_error', (err) => {
    logger.warn('[BE][SOCKET][ENGINE_ERROR]', {
      code: err?.code,
      message: err?.message,
    })
  })

  io.use(authenticateSocket)

  io.on('connection', async (socket) => {
    const debugEnabled = typeof logger.isDebugEnabled === 'function' && logger.isDebugEnabled()
    logger.info('[BE][SOCKET][CONNECTED]', {
      socketId: socket.id,
      user: getSocketUserContext(socket),
      ...(debugEnabled
        ? {
            ip: socket.handshake.address,
            userAgent: socket.handshake.headers['user-agent'],
          }
        : {}),
    })

    try {
      socket.join(getUserRoom(socket.user.id))
      if (socket.user?.role === 'admin' || socket.user?.role === 'owner') {
        socket.join(getAdminAlertsRoom())
      }
      await joinConversationRooms(socket)
      const numericUserId = Number(socket.user?.id)
      if (numericUserId > 0) {
        const pendingTimer = pendingOfflineTimers.get(numericUserId)
        if (pendingTimer) {
          clearTimeout(pendingTimer)
          pendingOfflineTimers.delete(numericUserId)
        }
        const prevCount = connectedSocketCounts.get(numericUserId) || 0
        connectedSocketCounts.set(numericUserId, prevCount + 1)
        void markUserOnlineFromSocket(numericUserId, { emit: prevCount === 0 && !pendingTimer })
      }
    } catch (error) {
      logger.error('[BE][SOCKET][ERROR]', {
        socketId: socket.id,
        event: 'connection:join-rooms',
        user: getSocketUserContext(socket),
        error: typeof logger.sanitizeError === 'function' ? logger.sanitizeError(error) : { message: error?.message },
      })
    }

    socket.data.typingConversations = new Set()
    socket.data.activeCallIds = new Set()

    const finishCall = registerCallSignalingHandlers(io, socket)
    registerTypingHandlers(io, socket)

    socket.on('disconnect', async (reason) => {
      if (socket.data.typingConversations && socket.data.typingConversations.size > 0 && socket.user) {
        const publicUserId = socket.user.public_id || String(socket.user.id)
        for (const convId of socket.data.typingConversations) {
          io.to(getConversationRoom(convId))
            .except(getUserRoom(socket.user.id))
            .emit('conversation:typing', {
              conversationId: convId,
              userId: publicUserId,
              userNumericId: socket.user.id,
              userName: socket.user.display_name || socket.user.full_name,
              isTyping: false,
            })
        }
        socket.data.typingConversations.clear()
      }

      await cleanupOrphanedCallsOnDisconnect(io, socket, finishCall)

      const disconnectedUserId = Number(socket.user?.id)
      if (disconnectedUserId > 0) {
        const nextCount = Math.max(0, (connectedSocketCounts.get(disconnectedUserId) || 1) - 1)
        if (nextCount === 0) {
          connectedSocketCounts.delete(disconnectedUserId)
          const existingTimer = pendingOfflineTimers.get(disconnectedUserId)
          if (existingTimer) {
            clearTimeout(existingTimer)
          }
          const timer = setTimeout(async () => {
            pendingOfflineTimers.delete(disconnectedUserId)
            try {
              const remainingSockets = await io.in(getUserRoom(disconnectedUserId)).fetchSockets()
              if (remainingSockets.length === 0) {
                await markUserOfflineFromSocket(disconnectedUserId)
              }
            } catch (err) {
              logger.debug('presence offline timer note:', err?.message || err)
            }
          }, PRESENCE_OFFLINE_GRACE_MS)
          if (typeof timer.unref === 'function') {
            timer.unref()
          }
          pendingOfflineTimers.set(disconnectedUserId, timer)
        } else {
          connectedSocketCounts.set(disconnectedUserId, nextCount)
        }
      }

      logger.info('[BE][SOCKET][DISCONNECTED]', {
        socketId: socket.id,
        user: getSocketUserContext(socket),
        reason,
      })
    })

    socket.on('realtime:refresh-conversations', async () => {
      try {
        logSocketEvent(socket, 'realtime:refresh-conversations')
        await joinConversationRooms(socket)
        logger.debug('[BE][SOCKET][SUCCESS]', {
          socketId: socket.id,
          event: 'realtime:refresh-conversations',
          user: getSocketUserContext(socket),
        })
      } catch (error) {
        logger.error('[BE][SOCKET][ERROR]', {
          socketId: socket.id,
          event: 'realtime:refresh-conversations',
          user: getSocketUserContext(socket),
          message: error.message,
        })
      }
    })
  })

  return io
}

module.exports = {
  disconnectUserSessions,
  disconnectUserSockets,
  emitBroadcast,
  emitToAdmins,
  emitToConversation,
  emitToConversationExceptUser,
  emitToUsers,
  evictUsersFromConversation,
  getIO,
  initRealtime,
  joinUsersToConversation,
  syncAdminRoomMembership,
}
