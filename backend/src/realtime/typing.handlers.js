const { pool } = require('../config/db')
const { checkSocketRateLimit } = require('../middleware/rateLimit.middleware')
const { getConversationRoom, getUserRoom } = require('./socketEmitters')

const TYPING_PERMISSION_CACHE_TTL_MS = 30_000
const TYPING_PERMISSION_CACHE_MAX = 5_000
const typingPermissionCache = new Map()

function readTypingPermissionCache(conversationId, userId, now = Date.now()) {
  const key = `${conversationId}:${userId}`
  const entry = typingPermissionCache.get(key)
  if (!entry) return null
  if (entry.expiresAt <= now) {
    typingPermissionCache.delete(key)
    return null
  }
  typingPermissionCache.delete(key)
  typingPermissionCache.set(key, entry)
  return entry
}

function writeTypingPermissionCache(conversationId, userId, entry, now = Date.now()) {
  const key = `${conversationId}:${userId}`
  if (typingPermissionCache.has(key)) typingPermissionCache.delete(key)
  while (typingPermissionCache.size >= TYPING_PERMISSION_CACHE_MAX) {
    const oldest = typingPermissionCache.keys().next().value
    if (oldest === undefined) break
    typingPermissionCache.delete(oldest)
  }
  typingPermissionCache.set(key, { ...entry, expiresAt: now + TYPING_PERMISSION_CACHE_TTL_MS })
}

function invalidateTypingPermissionCache(conversationId, userId) {
  if (conversationId !== undefined && userId !== undefined) {
    typingPermissionCache.delete(`${conversationId}:${userId}`)
    return
  }
  if (conversationId !== undefined) {
    const prefix = `${conversationId}:`
    for (const key of typingPermissionCache.keys()) {
      if (key.startsWith(prefix)) typingPermissionCache.delete(key)
    }
    return
  }
  if (userId !== undefined) {
    const suffix = `:${userId}`
    for (const key of typingPermissionCache.keys()) {
      if (key.endsWith(suffix)) typingPermissionCache.delete(key)
    }
  }
}

function _resetTypingPermissionCacheForTests() {
  typingPermissionCache.clear()
}

function registerTypingHandlers(io, socket) {
    socket.on('typing:start', async (payload = {}) => {
      const conversationId = String(payload.conversationId || '')
      const numericConvId = Number(conversationId)
      if (!conversationId || !Number.isInteger(numericConvId) || !socket.user) return
      if (!socket.rooms.has(getConversationRoom(conversationId))) return
      if (!checkSocketRateLimit(`typing:${socket.user.id}`, 20, 10_000)) return

      const cached = readTypingPermissionCache(numericConvId, socket.user.id)
      if (cached) {
        if (cached.leaveRoom) {
          socket.leave(getConversationRoom(conversationId))
          return
        }
        if (!cached.allowed) return
      } else {
        try {
          const [memberRows] = await pool.execute(
            `SELECT cp.id, c.type AS conversation_type, u.show_typing_indicator
             FROM conversation_participants cp
             INNER JOIN conversations c ON c.id = cp.conversation_id
             INNER JOIN users u ON u.id = cp.user_id
             WHERE cp.conversation_id = ? AND cp.user_id = ? AND cp.left_at IS NULL AND c.deleted_at IS NULL
             LIMIT 1`,
            [numericConvId, socket.user.id],
          )
          if (!memberRows[0]) {
            writeTypingPermissionCache(numericConvId, socket.user.id, { allowed: false, leaveRoom: true })
            socket.leave(getConversationRoom(conversationId))
            return
          }
          if (memberRows[0].show_typing_indicator === 0) {
            writeTypingPermissionCache(numericConvId, socket.user.id, { allowed: false })
            return
          }
          if (memberRows[0].conversation_type === 'direct' || memberRows[0].conversation_type === 'secret') {
            const [otherRows] = await pool.execute(
              `SELECT cp.user_id, cp.is_restricted
               FROM conversation_participants cp
               WHERE cp.conversation_id = ? AND cp.user_id <> ? AND cp.left_at IS NULL
               LIMIT 1`,
              [numericConvId, socket.user.id],
            )
            const other = otherRows[0]
            if (other) {
              if (other.is_restricted) {
                writeTypingPermissionCache(numericConvId, socket.user.id, { allowed: false })
                return
              }
              const [blockedRows] = await pool.execute(
                `SELECT 1 FROM contacts
                 WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
                   AND status = 'blocked'
                 LIMIT 1`,
                [socket.user.id, other.user_id, other.user_id, socket.user.id],
              )
              if (blockedRows[0]) {
                writeTypingPermissionCache(numericConvId, socket.user.id, { allowed: false })
                return
              }
            }
          }
          writeTypingPermissionCache(numericConvId, socket.user.id, { allowed: true })
        } catch {
          return
        }
      }

      socket.data.typingConversations?.add(conversationId)
      io.to(getConversationRoom(conversationId))
        .except(getUserRoom(socket.user.id))
        .emit('conversation:typing', {
          conversationId,
          userId: socket.user.public_id || String(socket.user.id),
          userNumericId: socket.user.id,
          userName: socket.user.display_name || socket.user.full_name,
          isTyping: true,
        })
    })

    socket.on('typing:stop', (payload = {}) => {
      const conversationId = String(payload.conversationId || '')
      if (!conversationId || !socket.user) return
      socket.data.typingConversations?.delete(conversationId)
      if (!socket.rooms.has(getConversationRoom(conversationId))) return

      io.to(getConversationRoom(conversationId))
        .except(getUserRoom(socket.user.id))
        .emit('conversation:typing', {
          conversationId,
          userId: socket.user.public_id || String(socket.user.id),
          userNumericId: socket.user.id,
          userName: socket.user.display_name || socket.user.full_name,
          isTyping: false,
        })
    })
}

module.exports = {
  registerTypingHandlers,
  invalidateTypingPermissionCache,
  _resetTypingPermissionCacheForTests,
}
