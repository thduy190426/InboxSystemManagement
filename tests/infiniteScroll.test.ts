import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { mergeUniqueFeedItems, shouldTriggerInfiniteLoad } from '../src/hooks/useInfiniteScroll.ts'

describe('shouldTriggerInfiniteLoad', () => {
  it('triggers only when enabled, hasMore, intersecting, idle, and error-free', () => {
    assert.equal(
      shouldTriggerInfiniteLoad({
        enabled: true,
        hasMore: true,
        isLoading: false,
        hasError: false,
        isIntersecting: true,
      }),
      true,
    )
  })

  it('blocks duplicate loads while already loading', () => {
    assert.equal(
      shouldTriggerInfiniteLoad({
        enabled: true,
        hasMore: true,
        isLoading: true,
        hasError: false,
        isIntersecting: true,
      }),
      false,
    )
  })

  it('pauses auto-loading when a previous page fetch failed', () => {
    assert.equal(
      shouldTriggerInfiniteLoad({
        enabled: true,
        hasMore: true,
        isLoading: false,
        hasError: true,
        isIntersecting: true,
      }),
      false,
    )
  })

  it('does not trigger when disabled, out of view, or no more pages', () => {
    assert.equal(
      shouldTriggerInfiniteLoad({
        enabled: false,
        hasMore: true,
        isLoading: false,
        hasError: false,
        isIntersecting: true,
      }),
      false,
    )
    assert.equal(
      shouldTriggerInfiniteLoad({
        enabled: true,
        hasMore: false,
        isLoading: false,
        hasError: false,
        isIntersecting: true,
      }),
      false,
    )
    assert.equal(
      shouldTriggerInfiniteLoad({
        enabled: true,
        hasMore: true,
        isLoading: false,
        hasError: false,
        isIntersecting: false,
      }),
      false,
    )
  })
})

describe('mergeUniqueFeedItems', () => {
  it('appends only unseen items while preserving order', () => {
    const prev = [{ id: 'a' }, { id: 'b' }]
    const incoming = [{ id: 'b' }, { id: 'c' }, { id: 'a' }, { id: 'd' }]
    const merged = mergeUniqueFeedItems(prev, incoming)
    assert.deepEqual(merged.items, [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }])
    assert.equal(merged.addedCount, 2)
  })

  it('returns the original array reference when nothing new arrives', () => {
    const prev = [{ id: 'a' }, { id: 'b' }]
    const duplicate = mergeUniqueFeedItems(prev, [{ id: 'a' }, { id: 'b' }])
    assert.equal(duplicate.items, prev)
    assert.equal(duplicate.addedCount, 0)

    const empty = mergeUniqueFeedItems(prev, [])
    assert.equal(empty.items, prev)
    assert.equal(empty.addedCount, 0)
  })
})
