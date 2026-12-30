import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { Message } from '../src/types.ts'
import {
  collapseConsecutiveSystemMessages,
  shouldGroupConsecutiveMessages,
} from '../src/utils/messageGrouping.ts'

function makeMsg(overrides: Partial<Message> & Pick<Message, 'id' | 'author' | 'text'>): Message {
  return {
    time: '12:00',
    state: 'sent',
    createdAt: '2026-12-13T10:00:00.000Z',
    ...overrides,
  } as Message
}

describe('collapseConsecutiveSystemMessages', () => {
  it('merges consecutive identical same-day system messages and preserves leader lookup', () => {
    const input: Message[] = [
      makeMsg({
        id: 's1',
        author: 'system',
        senderName: 'Admin',
        text: 'Trần Hoàng Duy đã được hạ xuống thành viên',
      }),
      makeMsg({
        id: 's2',
        author: 'system',
        senderName: 'Admin',
        text: 'Trần Hoàng Duy đã được hạ xuống thành viên',
      }),
      makeMsg({
        id: 's3',
        author: 'system',
        senderName: 'Admin',
        text: 'Trần Hoàng Duy đã được hạ xuống thành viên',
      }),
      makeMsg({
        id: 'm1',
        author: 'me',
        text: 'Hi',
      }),
    ]

    const result = collapseConsecutiveSystemMessages(input)
    assert.deepEqual(
      result.messages.map((m) => m.id),
      ['s1', 'm1'],
    )
    assert.equal(result.groupCountById.s1, 3)
    assert.equal(result.collapsedToLeaderId.s2, 's1')
    assert.equal(result.collapsedToLeaderId.s3, 's1')
  })

  it('does not collapse across different days, different actors, different text, or call system messages', () => {
    const input: Message[] = [
      makeMsg({
        id: 's1',
        author: 'system',
        senderName: 'Admin A',
        text: 'Đã đổi tên nhóm thành Test',
        createdAt: '2026-12-12T10:00:00.000Z',
      }),
      makeMsg({
        id: 's2',
        author: 'system',
        senderName: 'Admin A',
        text: 'Đã đổi tên nhóm thành Test',
        createdAt: '2026-12-13T10:00:00.000Z',
      }),
      makeMsg({
        id: 's3',
        author: 'system',
        senderName: 'Admin B',
        text: 'Đã đổi tên nhóm thành Test',
        createdAt: '2026-12-13T10:05:00.000Z',
      }),
      makeMsg({
        id: 'c1',
        author: 'system',
        text: 'Cuộc gọi video đã kết thúc',
        createdAt: '2026-12-13T10:10:00.000Z',
      }),
      makeMsg({
        id: 'c2',
        author: 'system',
        text: 'Cuộc gọi video đã kết thúc',
        createdAt: '2026-12-13T10:11:00.000Z',
      }),
    ]

    const result = collapseConsecutiveSystemMessages(input)
    assert.equal(result.messages.length, 5)
    assert.deepEqual(result.collapsedToLeaderId, {})
  })
})

describe('shouldGroupConsecutiveMessages', () => {
  it('groups consecutive same-sender messages and call logs within 10 minutes on the same day', () => {
    const c1 = makeMsg({ id: 'c1', author: 'me', text: 'Đã hủy cuộc gọi thoại', createdAt: '2026-12-28T15:02:00.000Z' })
    const c2 = makeMsg({ id: 'c2', author: 'me', text: 'Đã hủy cuộc gọi video', createdAt: '2026-12-28T15:08:00.000Z' })
    const c3 = makeMsg({ id: 'c3', author: 'me', text: 'Đã hủy cuộc gọi thoại', createdAt: '2026-12-28T15:10:00.000Z' })
    const c4 = makeMsg({ id: 'c4', author: 'me', text: 'Cuộc gọi thoại đã kết thúc · 3 phút 9 giây', createdAt: '2026-12-28T15:19:00.000Z' })
    const c5 = makeMsg({ id: 'c5', author: 'me', text: 'Cuộc gọi thoại đã kết thúc', createdAt: '2026-12-28T15:35:00.000Z' })

    assert.equal(shouldGroupConsecutiveMessages(c2, c1), true)
    assert.equal(shouldGroupConsecutiveMessages(c3, c2), true)
    assert.equal(shouldGroupConsecutiveMessages(c4, c3), true)
    assert.equal(shouldGroupConsecutiveMessages(c5, c4), false)
  })

  it('splits groups across different days, different senders, and non-call system messages', () => {
    const prev = makeMsg({ id: 'm1', author: 'them', senderName: 'Alice', text: 'Hi', createdAt: '2026-12-28T10:00:00.000Z' })
    const sameSender = makeMsg({ id: 'm2', author: 'them', senderName: 'Alice', text: 'How are you?', createdAt: '2026-12-28T10:04:00.000Z' })
    const otherSender = makeMsg({ id: 'm3', author: 'them', senderName: 'Bob', text: 'Hey!', createdAt: '2026-12-28T10:05:00.000Z' })
    const sysMsg = makeMsg({ id: 's1', author: 'system', text: 'Alice đã đổi tên nhóm', createdAt: '2026-12-28T10:06:00.000Z' })
    const nextDay = makeMsg({ id: 'm4', author: 'them', senderName: 'Alice', text: 'Morning', createdAt: '2026-12-29T00:01:00' })
    const lateNight = makeMsg({ id: 'm5', author: 'them', senderName: 'Alice', text: 'Night', createdAt: '2026-12-28T23:59:00' })

    assert.equal(shouldGroupConsecutiveMessages(sameSender, prev), true)
    assert.equal(shouldGroupConsecutiveMessages(otherSender, sameSender), false)
    assert.equal(shouldGroupConsecutiveMessages(sysMsg, otherSender), false)
    assert.equal(shouldGroupConsecutiveMessages(nextDay, lateNight), false)
  })
})
