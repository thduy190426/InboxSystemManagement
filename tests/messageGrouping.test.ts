import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { Message } from '../src/types.ts'
import { collapseConsecutiveSystemMessages } from '../src/utils/messageGrouping.ts'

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
