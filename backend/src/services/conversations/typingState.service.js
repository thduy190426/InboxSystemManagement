const typingIndicators = new Map()
const TYPING_TTL_MS = 5000
const MAX_TYPING_INDICATORS = 10000

function getTypingKey(conversationId, userId) {
  return `${conversationId}:${userId}`
}

function pruneTypingIndicators(now = Date.now()) {
  for (const [key, indicator] of typingIndicators.entries()) {
    if (indicator.expiresAt <= now) {
      typingIndicators.delete(key)
    }
  }
  if (typingIndicators.size > MAX_TYPING_INDICATORS) {
    const excess = typingIndicators.size - MAX_TYPING_INDICATORS
    let removed = 0
    for (const key of typingIndicators.keys()) {
      typingIndicators.delete(key)
      removed += 1
      if (removed >= excess) break
    }
  }
}

const typingCleanupInterval = setInterval(() => {
  pruneTypingIndicators()
}, 30000)
if (typingCleanupInterval.unref) {
  typingCleanupInterval.unref()
}

function hasOtherTypingUsers(conversationId, currentUserId, now = Date.now()) {
  pruneTypingIndicators(now)
  return Array.from(typingIndicators.values()).some(
    (indicator) =>
      indicator.conversationId === conversationId &&
      indicator.userId !== currentUserId &&
      indicator.expiresAt > now,
  )
}

function setTypingIndicator({ conversationId, userId, userName, isTyping }) {
  const key = getTypingKey(conversationId, userId)
  if (isTyping) {
    typingIndicators.set(key, {
      conversationId,
      userId,
      userName,
      expiresAt: Date.now() + TYPING_TTL_MS,
    })
  } else {
    typingIndicators.delete(key)
  }
}

function clearTypingIndicator(conversationId, userId) {
  typingIndicators.delete(getTypingKey(conversationId, userId))
}

module.exports = {
  clearTypingIndicator,
  hasOtherTypingUsers,
  setTypingIndicator,
}
