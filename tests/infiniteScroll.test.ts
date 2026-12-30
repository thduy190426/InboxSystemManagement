import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { shouldTriggerInfiniteLoad } from '../src/hooks/useInfiniteScroll.ts'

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
