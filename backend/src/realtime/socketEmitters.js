const { deletePushSubscriptionsByUser } = require('../services/push.service')
const logger = require('../utils/logger')

function getUserRoom(userId) {
  return `user:${userId}`
}

function getConversationRoom(conversationId) {
  return `conversation:${conversationId}`
}

function getAdminAlertsRoom() {
  return 'admin:alerts'
}

let io = null

function setIO(instance) {
  io = instance
}

function emitToUsers(userIds, eventName, payload = {}) {
  if (!io) {
    return
  }

  const rooms = [...new Set(userIds.filter(Boolean))].map(getUserRoom)
  if (rooms.length > 0) {
    io.to(rooms).emit(eventName, payload)
  }
}

function emitToConversation(conversationId, eventName, payload = {}) {
  if (!io) {
    return
  }

  io.to(getConversationRoom(conversationId)).emit(eventName, payload)
}

function emitToConversationExceptUser(conversationId, excludeUserId, eventName, payload = {}) {
  if (!io) {
    return
  }

  const room = getConversationRoom(conversationId)
  if (excludeUserId) {
    io.to(room).except(getUserRoom(excludeUserId)).emit(eventName, payload)
    return
  }
  io.to(room).emit(eventName, payload)
}

function emitBroadcast(eventName, payload = {}) {
  if (!io) {
    return
  }

  io.emit(eventName, payload)
}

function emitToAdmins(eventName, payload = {}) {
  if (!io) {
    return
  }

  io.to(getAdminAlertsRoom()).emit(eventName, payload)
}

function syncAdminRoomMembership(userId, role) {
  if (!io || !userId) return
  const room = getAdminAlertsRoom()
  const isAdminRole = role === 'admin' || role === 'owner'
  if (isAdminRole) {
    io.in(getUserRoom(userId)).socketsJoin(room)
  } else {
    io.in(getUserRoom(userId)).socketsLeave(room)
  }
}

async function disconnectUserSockets(userIds = [], payload = {}) {
  const uniqueIds = [...new Set(userIds.filter(Boolean))]
  for (const uid of uniqueIds) {
    deletePushSubscriptionsByUser(uid).catch(() => undefined)
    if (!io) continue
    const userRoom = getUserRoom(uid)
    io.to(userRoom).emit('auth:force-logout', {
      reason: payload.reason || 'session_revoked',
      message: payload.message || 'Phiên đăng nhập của bạn đã bị thu hồi.',
    })
    try {
      const sockets = await io.in(userRoom).fetchSockets()
      for (const socketInstance of sockets) {
        socketInstance.disconnect(true)
      }
    } catch {
      io.in(userRoom).disconnectSockets(true)
    }
  }
}

async function disconnectUserSessions(userId, options = {}) {
  const normalized = Array.isArray(options)
    ? { targetSessionIds: options }
    : options && typeof options === 'object'
      ? options
      : {}
  const {
    targetSessionIds = null,
    excludeSessionId = null,
    reason = 'session_revoked',
    message = 'Phiên đăng nhập của bạn đã bị thu hồi.',
  } = normalized
  if (!io || !userId) return
  try {
    const sockets = await io.in(getUserRoom(userId)).fetchSockets()
    const targetSet = Array.isArray(targetSessionIds)
      ? new Set(targetSessionIds.map((id) => Number(id)))
      : null
    for (const socketInstance of sockets) {
      const sid = Number(socketInstance.data?.sessionId)
      const shouldDisconnect = targetSet
        ? targetSet.has(sid)
        : excludeSessionId
          ? sid !== Number(excludeSessionId)
          : true
      if (!shouldDisconnect) continue
      socketInstance.emit('auth:force-logout', { reason, message })
      socketInstance.disconnect(true)
    }
  } catch (err) {
    logger.debug('disconnectUserSessions note:', err?.message || err)
  }
}

function evictUsersFromConversation(conversationId, userIds = []) {
  if (!io) return
  const room = getConversationRoom(conversationId)
  const uniqueIds = [...new Set(userIds.filter(Boolean))]
  for (const uid of uniqueIds) {
    io.in(getUserRoom(uid)).socketsLeave(room)
  }
}

function joinUsersToConversation(conversationId, userIds = []) {
  if (!io) return
  const room = getConversationRoom(conversationId)
  const uniqueIds = [...new Set(userIds.filter(Boolean))]
  for (const uid of uniqueIds) {
    io.in(getUserRoom(uid)).socketsJoin(room)
  }
}

function getIO() {
  if (!io) {
    throw new Error('Socket.io is not initialized!')
  }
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
  getAdminAlertsRoom,
  getConversationRoom,
  getIO,
  getUserRoom,
  joinUsersToConversation,
  setIO,
  syncAdminRoomMembership,
}
