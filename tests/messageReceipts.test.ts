import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { Message } from '../src/types.ts'
import { computeMessageReceipts } from '../src/utils/messageReceipts.ts'

function msg(overrides: Partial<Message> & { id: string }): Message {
  return {
    author: 'me',
    text: 'hello',
    time: '12:00',
    state: 'seen',
    ...overrides,
  }
}

describe('computeMessageReceipts (Messenger-style)', () => {
  it('shows only the peer avatar on the furthest read message in a 1-on-1 chat without duplicate text', () => {
    const messages: Message[] = [
      msg({ id: '10', text: 'YouTube link', state: 'seen' }),
      msg({ id: '11', text: 'Pinned a message', state: 'seen' }),
      msg({ id: '12', text: 'Unpinned a message', state: 'seen' }),
      msg({ id: '13', text: 'hi', state: 'seen' }),
      msg({ id: '14', text: 'OpenXML-LICENSE.txt', state: 'seen' }),
    ]
    const members = [
      { id: 'me-uuid', userId: 1, fullName: 'Me', lastReadMessageId: '14' },
      { id: 'peer-uuid', userId: 2, fullName: 'Peer', lastReadMessageId: '14', lastReadAt: '2026-12-29T12:04:00Z' },
    ]

    const result = computeMessageReceipts({ messages, members, currentUserId: 'me-uuid' })
    assert.deepEqual([...result.statusToShowByMessageId.entries()], [])
    assert.equal(result.seenByMessageId.size, 1)
    assert.deepEqual(
      result.seenByMessageId.get('14')?.map((m) => m.userId),
      [2],
    )
  })

  it('shows exact frontier statuses for sending, failed, delivered, and sent after a seen message', () => {
    const messages: Message[] = [
      msg({ id: '10', state: 'seen' }),
      msg({ id: '11', state: 'delivered' }),
      msg({ id: '12', state: 'delivered' }),
      msg({ id: '13', state: 'sent' }),
      msg({ id: '14', state: 'sent' }),
      msg({ id: '15', state: 'sending' }),
      msg({ id: '16', state: 'failed' }),
    ]
    const members = [
      { id: 'me-uuid', userId: 1, fullName: 'Me', lastReadMessageId: '10' },
      { id: 'peer-uuid', userId: 2, fullName: 'Peer', lastReadMessageId: '10' },
    ]

    const result = computeMessageReceipts({ messages, members, currentUserId: 'me-uuid' })
    assert.deepEqual(result.seenByMessageId.get('10')?.map((m) => m.userId), [2])
    assert.equal(result.statusToShowByMessageId.get('10'), undefined)
    assert.equal(result.statusToShowByMessageId.get('11'), undefined)
    assert.equal(result.statusToShowByMessageId.get('12'), 'delivered')
    assert.equal(result.statusToShowByMessageId.get('13'), undefined)
    assert.equal(result.statusToShowByMessageId.get('14'), 'sent')
    assert.equal(result.statusToShowByMessageId.get('15'), 'sending')
    assert.equal(result.statusToShowByMessageId.get('16'), 'failed')
  })

  it('places group seen avatars on each member furthest visible message, including incoming messages', () => {
    const messages: Message[] = [
      msg({ id: '10', author: 'me', senderId: 1, state: 'seen' }),
      msg({ id: '11', author: 'them', senderId: 2, text: 'from Alice' }),
      msg({ id: '12', author: 'them', senderId: 3, text: 'from Bob' }),
    ]
    const members = [
      { id: 'me-uuid', userId: 1, fullName: 'Me', lastReadMessageId: '12' },
      { id: 'alice-uuid', userId: 2, fullName: 'Alice', lastReadMessageId: '12', lastReadAt: '2026-12-29T12:05:00Z' },
      { id: 'bob-uuid', userId: 3, fullName: 'Bob', lastReadMessageId: '12', lastReadAt: '2026-12-29T12:06:00Z' },
      { id: 'carol-uuid', userId: 4, fullName: 'Carol', lastReadMessageId: '10', lastReadAt: '2026-12-29T12:01:00Z' },
    ]

    const result = computeMessageReceipts({ messages, members, currentUserId: 'me-uuid' })
    assert.deepEqual(result.seenByMessageId.get('10')?.map((m) => m.userId), [4])
    // On #12 (sent by Bob): Bob's own avatar is skipped; Alice's avatar appears.
    assert.deepEqual(result.seenByMessageId.get('12')?.map((m) => m.userId), [2])
    assert.equal(result.statusToShowByMessageId.size, 0)
  })

  it('falls back to the furthest visible message <= lastReadMessageId when read target is missing', () => {
    const messages: Message[] = [
      msg({ id: '20', author: 'me', senderId: 1, state: 'seen' }),
      msg({ id: '22', author: 'me', senderId: 1, state: 'seen' }),
    ]
    const members = [
      { id: 'me-uuid', userId: 1, fullName: 'Me', lastReadMessageId: '21' },
      { id: 'peer-uuid', userId: 2, fullName: 'Peer', lastReadMessageId: '21' },
    ]

    const result = computeMessageReceipts({ messages, members, currentUserId: 'me-uuid' })
    assert.deepEqual(result.seenByMessageId.get('20')?.map((m) => m.userId), [2])
    assert.equal(result.statusToShowByMessageId.get('22'), 'seen')
  })

  it('hides seen avatars and degrades seen to delivered when showReadReceipts is false or restricted', () => {
    const messages: Message[] = [
      msg({ id: '1', state: 'seen' }),
      msg({ id: '2', state: 'seen' }),
    ]
    const members = [
      { id: 'me-uuid', userId: 1, fullName: 'Me', lastReadMessageId: '2' },
      { id: 'peer-uuid', userId: 2, fullName: 'Peer', lastReadMessageId: '2' },
    ]

    const hidden = computeMessageReceipts({
      messages,
      members,
      currentUserId: 'me-uuid',
      showReadReceipts: false,
    })
    assert.equal(hidden.seenByMessageId.size, 0)
    assert.equal(hidden.statusToShowByMessageId.get('1'), undefined)
    assert.equal(hidden.statusToShowByMessageId.get('2'), 'delivered')

    const restricted = computeMessageReceipts({
      messages,
      members,
      currentUserId: 'me-uuid',
      restricted: true,
    })
    assert.equal(restricted.seenByMessageId.size, 0)
    assert.equal(restricted.statusToShowByMessageId.get('2'), 'delivered')
  })

  it('shows compact seen text only on the latest outgoing seen message when no avatar receipt exists', () => {
    const messages: Message[] = [
      msg({ id: '30', state: 'seen' }),
      msg({ id: '31', state: 'seen' }),
    ]
    const result = computeMessageReceipts({ messages, members: [], currentUserId: 'me-uuid' })
    assert.equal(result.seenByMessageId.size, 0)
    assert.equal(result.statusToShowByMessageId.get('30'), undefined)
    assert.equal(result.statusToShowByMessageId.get('31'), 'seen')
  })
})
