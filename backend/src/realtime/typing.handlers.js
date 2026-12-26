const { pool } = require('../config/db')
const { checkSocketRateLimit } = require('../middleware/rateLimit.middleware')
const { getConversationRoom, getUserRoom } = require('./socketEmitters')

function registerTypingHandlers(io, socket) {
    socket.on('typing:start', async (payload = {}) => {
      const conversationId = String(payload.conversationId || '')
      const numericConvId = Number(conversationId)
      if (!conversationId || !Number.isInteger(numericConvId) || !socket.user) return
      if (!socket.rooms.has(getConversationRoom(conversationId))) return
      if (!checkSocketRateLimit(`typing:${socket.user.id}`, 20, 10_000)) return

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
          socket.leave(getConversationRoom(conversationId))
          return
        }
        if (memberRows[0].show_typing_indicator === 0) {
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
            if (other.is_restricted) return
            const [blockedRows] = await pool.execute(
              `SELECT 1 FROM contacts
               WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
                 AND status = 'blocked'
               LIMIT 1`,
              [socket.user.id, other.user_id, other.user_id, socket.user.id],
            )
            if (blockedRows[0]) return
          }
        }
      } catch {
        return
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

module.exports = { registerTypingHandlers }
