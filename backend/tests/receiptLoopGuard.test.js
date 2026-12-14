const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

describe('delivered & read receipt loop prevention', () => {
  it('message/conversation services gate delivered/read socket broadcasts on actual state changes and emit actorPublicId', () => {
    const hydrationSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/services/conversations/messageHydration.service.js'),
      'utf8',
    )
    const messageCtrlSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/controllers/core/message.controller.js'),
      'utf8',
    )
    const membershipSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/services/conversations/conversationMembership.service.js'),
      'utf8',
    )

    assert.match(
      hydrationSrc,
      /async function touchDeliveredReceipts\([\s\S]*?return Number\(result\?\.affectedRows \|\| 0\)/,
    )
    assert.match(
      messageCtrlSrc,
      /const deliveredCount = await touchDeliveredReceipts\([\s\S]*?if \(deliveredCount > 0\) \{\s*await emitConversationChanged\(connection, conversationId, currentUserId, 'message:delivered'\)/,
    )
    assert.match(
      messageCtrlSrc,
      /const didReadStateChange =[\s\S]*?if \(didReadStateChange\) \{/,
    )
    assert.match(membershipSrc, /actorPublicId/)
  })

  it('useChatRealtime avoids re-calling syncDeliveredReceipts inside refreshActiveConversation and filters room refresh events', () => {
    const hookSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/hooks/chat/useChatRealtime.ts'),
      'utf8',
    )

    const refreshFnMatch = hookSrc.match(/async function refreshActiveConversation\([\s\S]*?\n    \}/)
    assert.ok(refreshFnMatch, 'Expected refreshActiveConversation function')
    assert.doesNotMatch(refreshFnMatch[0], /syncDeliveredReceipts/)
    assert.doesNotMatch(refreshFnMatch[0], /markConversationRead/)
    assert.match(hookSrc, /ROOM_MEMBERSHIP_SYNC_EVENTS\.has\(payload\.eventType\)/)
    assert.match(hookSrc, /isFromCurrentUser && payload\.eventType === 'message:delivered'/)
  })
})
