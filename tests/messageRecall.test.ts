import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  RECALLED_MESSAGE_SENTINEL,
  applyMessageRecalledToList,
  canRecallMessageForEveryone,
  canRemoveMessageForSelf,
  formatRecalledMessagePlaceholder,
  isMessageRecalled,
  type RecallableMessageLike,
} from '../src/utils/messageRecall.ts'

describe('messageRecall helpers', () => {
  it('detects recalled state from isRecalled or recalledAt', () => {
    assert.equal(isMessageRecalled(null), false)
    assert.equal(isMessageRecalled({ isRecalled: false, recalledAt: null }), false)
    assert.equal(isMessageRecalled({ isRecalled: true }), true)
    assert.equal(isMessageRecalled({ recalledAt: '2026-12-26T04:00:00.000Z' }), true)
  })

  it('allows recall-for-everyone only for own sent non-system non-recalled messages', () => {
    assert.equal(canRecallMessageForEveryone({ id: '10', author: 'me', type: 'text', state: 'sent' }), true)
    assert.equal(canRecallMessageForEveryone({ id: '10', author: 'me', type: 'image', state: 'seen' }), true)
    assert.equal(canRecallMessageForEveryone({ id: '10', author: 'them', type: 'text', state: 'sent' }), false)
    assert.equal(canRecallMessageForEveryone({ id: '10', author: 'me', type: 'system', state: 'sent' }), false)
    assert.equal(
      canRecallMessageForEveryone({ id: '10', author: 'me', type: 'text', state: 'sent', isRecalled: true }),
      false,
    )
    assert.equal(canRecallMessageForEveryone({ id: 'temp-1', author: 'me', type: 'text', state: 'sent' }), false)
    assert.equal(canRecallMessageForEveryone({ id: '10', author: 'me', type: 'text', state: 'sending' }), false)
    assert.equal(canRecallMessageForEveryone({ id: '10', author: 'me', type: 'text', state: 'failed' }), false)
  })

  it('allows remove-for-self for own, others, and already recalled persisted messages', () => {
    assert.equal(canRemoveMessageForSelf({ id: '10', state: 'sent' }), true)
    assert.equal(canRemoveMessageForSelf({ id: '11', state: undefined }), true)
    assert.equal(canRemoveMessageForSelf({ id: 'temp-2', state: 'sending' }), false)
    assert.equal(canRemoveMessageForSelf({ id: '12', state: 'sending' }), false)
  })

  it('formats localized recalled placeholder for sender and others', () => {
    assert.equal(
      formatRecalledMessagePlaceholder({ isOwnMessage: true, senderName: 'Duy' }),
      'Bạn đã thu hồi một tin nhắn',
    )
    assert.equal(
      formatRecalledMessagePlaceholder({ isOwnMessage: false, senderName: 'Minh An' }),
      'Minh An đã thu hồi một tin nhắn',
    )
    assert.equal(
      formatRecalledMessagePlaceholder({ isOwnMessage: false, senderName: '' }),
      'Tin nhắn đã được thu hồi',
    )

    const enTranslate = (key: string, opts?: { name?: string }) => {
      if (key === 'msgRecalledByMe') return 'You unsent a message'
      if (key === 'msgRecalledByOther') return `${opts?.name} unsent a message`
      return 'This message was unsent'
    }
    assert.equal(
      formatRecalledMessagePlaceholder({ isOwnMessage: true, senderName: 'Duy' }, enTranslate),
      'You unsent a message',
    )
    assert.equal(
      formatRecalledMessagePlaceholder({ isOwnMessage: false, senderName: 'Alex' }, enTranslate),
      'Alex unsent a message',
    )
  })

  it('applyMessageRecalledToList wipes content, attachments, metadata, and reply quotes referencing the recalled message', () => {
    const recalledAt = '2026-12-26T04:15:00.000Z'
    const messages: RecallableMessageLike[] = [
      {
        id: '100',
        author: 'me',
        text: 'Secret text https://example.com',
        type: 'image',
        state: 'seen',
        isE2ee: true,
        isEdited: true,
        isPinned: true,
        senderName: 'Duy',
        attachments: [{ name: 'photo.jpg', url: '/uploads/photo.jpg' }],
        reactions: [{ emoji: '❤️', count: 1 }],
        mentions: [{ id: 'u2' }],
        commentCount: 3,
        metadata: { linkPreview: { title: 'Example' } },
      },
      {
        id: '101',
        author: 'them',
        text: 'Replying to secret',
        type: 'text',
        replyTo: {
          id: '100',
          author: 'me',
          text: 'Secret text https://example.com',
          type: 'image',
          senderName: 'Duy',
          isE2ee: true,
        },
      },
      {
        id: '102',
        author: 'them',
        text: 'Unrelated message',
        type: 'text',
      },
    ]

    const next = applyMessageRecalledToList(messages, '100', recalledAt)
    assert.notEqual(next, messages)

    const recalledMsg = next[0]
    assert.equal(recalledMsg.isRecalled, true)
    assert.equal(recalledMsg.recalledAt, recalledAt)
    assert.equal(recalledMsg.text, '')
    assert.equal(recalledMsg.type, 'text')
    assert.equal(recalledMsg.isE2ee, false)
    assert.equal(recalledMsg.isPinned, false)
    assert.equal(recalledMsg.isEdited, false)
    assert.deepEqual(recalledMsg.attachments, [])
    assert.deepEqual(recalledMsg.reactions, [])
    assert.deepEqual(recalledMsg.mentions, [])
    assert.equal(recalledMsg.commentCount, 0)
    assert.equal(recalledMsg.metadata, undefined)

    const replyMsg = next[1]
    assert.equal(replyMsg.replyTo?.isRecalled, true)
    assert.equal(replyMsg.replyTo?.recalledAt, recalledAt)
    assert.equal(replyMsg.replyTo?.text, '')
    assert.equal(replyMsg.replyTo?.isE2ee, false)

    // Unrelated message stays untouched by reference
    assert.equal(next[2], messages[2])
    assert.equal(RECALLED_MESSAGE_SENTINEL, '__MESSAGE_RECALLED__')
  })
})
