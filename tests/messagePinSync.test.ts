import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  applyPinStateToMessages,
  removeMessageFromPinnedList,
  sortPinnedMessagesDesc,
  upsertPinnedMessage,
} from '../src/utils/messagePinSync.ts'
import type { Message } from '../src/types'

function makeMsg(overrides: Partial<Message> & { id: string }): Message {
  return {
    author: 'them',
    text: `Message ${overrides.id}`,
    time: '12:00',
    ...overrides,
  }
}

describe('messagePinSync utilities', () => {
  it('patches pin state onto matching loaded message and clears metadata on unpin', () => {
    const list = [
      makeMsg({ id: '1', isPinned: false }),
      makeMsg({ id: '2', isPinned: false }),
    ]

    const pinned = applyPinStateToMessages(list, {
      messageId: '2',
      isPinned: true,
      pinnedAt: '2026-12-27T16:45:00.000Z',
      pinnedBy: 'Admin Test',
    })
    assert.equal(pinned[0].isPinned, false)
    assert.equal(pinned[1].isPinned, true)
    assert.equal(pinned[1].pinnedAt, '2026-12-27T16:45:00.000Z')
    assert.equal(pinned[1].pinnedBy, 'Admin Test')

    const unpinned = applyPinStateToMessages(pinned, {
      messageId: '2',
      isPinned: false,
      pinnedAt: null,
      pinnedBy: null,
    })
    assert.equal(unpinned[1].isPinned, false)
    assert.equal(unpinned[1].pinnedAt, undefined)
    assert.equal(unpinned[1].pinnedBy, undefined)
  })

  it('returns original array reference when messageId is not loaded in page', () => {
    const list = [makeMsg({ id: '100', isPinned: false })]
    const result = applyPinStateToMessages(list, {
      messageId: '5',
      isPinned: true,
      pinnedAt: '2026-12-27T16:45:00.000Z',
      pinnedBy: 'Admin',
    })
    assert.equal(result, list)
  })

  it('sorts pinned messages newest-pinned first with deterministic fallback', () => {
    const sorted = sortPinnedMessagesDesc([
      makeMsg({ id: '10', isPinned: true, pinnedAt: '2026-12-27T10:00:00.000Z' }),
      makeMsg({ id: '2', isPinned: true, pinnedAt: '2026-12-27T12:00:00.000Z' }),
      makeMsg({ id: '7', isPinned: true, pinnedAt: '2026-12-27T11:00:00.000Z' }),
    ])
    assert.deepEqual(
      sorted.map((m) => m.id),
      ['2', '7', '10'],
    )
  })

  it('upserts newly pinned message, replaces existing, and removes on unpin or recall', () => {
    const initial = [
      makeMsg({ id: '1', isPinned: true, pinnedAt: '2026-12-27T10:00:00.000Z', text: 'Old' }),
    ]
    const added = upsertPinnedMessage(
      initial,
      makeMsg({ id: '2', isPinned: true, pinnedAt: '2026-12-27T11:00:00.000Z', text: 'New' }),
    )
    assert.deepEqual(
      added.map((m) => m.id),
      ['2', '1'],
    )

    const removedOnRecall = upsertPinnedMessage(
      added,
      makeMsg({ id: '2', isPinned: true, isRecalled: true }),
    )
    assert.deepEqual(
      removedOnRecall.map((m) => m.id),
      ['1'],
    )

    const removed = removeMessageFromPinnedList(removedOnRecall, '1')
    assert.deepEqual(removed, [])
  })
})
