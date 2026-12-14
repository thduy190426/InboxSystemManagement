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
const {
  disconnectUserSessions,
  disconnectUserSockets,
  emitBroadcast,
  emitToConversation,
  emitToConversationExceptUser,
  emitToUsers,
  evictUsersFromConversation,
  getConversationRoom,
  getIO,
  getUserRoom,
  joinUsersToConversation,
  setIO,
} = require('./socketEmitters')

function initRealtime(server, corsOrigin) {
  const io = new Server(server, {
    cors: {
      origin: corsOrigin,
      credentials: true,
    },
  })
  setIO(io)

  io.use(authenticateSocket)

  io.on('connection', async (socket) => {
    logger.info('[BE][SOCKET][CONNECTED]', {
      socketId: socket.id,
      user: getSocketUserContext(socket),
      ip: socket.handshake.address,
      userAgent: socket.handshake.headers['user-agent'],
    })

    try {
      socket.join(getUserRoom(socket.user.id))
      await joinConversationRooms(socket)
    } catch (error) {
      logger.error('[BE][SOCKET][ERROR]', {
        socketId: socket.id,
        event: 'connection:join-rooms',
        user: getSocketUserContext(socket),
        message: error.message,
        stack: error.stack,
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
  emitToConversation,
  emitToConversationExceptUser,
  emitToUsers,
  evictUsersFromConversation,
  getIO,
  initRealtime,
  joinUsersToConversation,
}
