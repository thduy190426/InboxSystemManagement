import { describe, expect, it } from 'vitest'
import { shouldTriggerInfiniteLoad } from '../src/hooks/useInfiniteScroll'

describe('shouldTriggerInfiniteLoad', () => {
  it('triggers only when enabled, hasMore, intersecting, idle, and error-free', () => {
    expect(
      shouldTriggerInfiniteLoad({
        enabled: true,
        hasMore: true,
        isLoading: false,
        hasError: false,
        isIntersecting: true,
      }),
    ).toBe(true)
  })

  it('blocks duplicate loads while already loading', () => {
    expect(
      shouldTriggerInfiniteLoad({
        enabled: true,
        hasMore: true,
        isLoading: true,
        hasError: false,
        isIntersecting: true,
      }),
    ).toBe(false)
  })

  it('pauses auto-loading when a previous page fetch failed', () => {
    expect(
      shouldTriggerInfiniteLoad({
        enabled: true,
        hasMore: true,
        isLoading: false,
        hasError: true,
        isIntersecting: true,
      }),
    ).toBe(false)
  })

  it('does not trigger when disabled, out of view, or no more pages', () => {
    expect(
      shouldTriggerInfiniteLoad({
        enabled: false,
        hasMore: true,
        isLoading: false,
        hasError: false,
        isIntersecting: true,
      }),
    ).toBe(false)
    expect(
      shouldTriggerInfiniteLoad({
        enabled: true,
        hasMore: false,
        isLoading: false,
        hasError: false,
        isIntersecting: true,
      }),
    ).toBe(false)
    expect(
      shouldTriggerInfiniteLoad({
        enabled: true,
        hasMore: true,
        isLoading: false,
        hasError: false,
        isIntersecting: false,
      }),
    ).toBe(false)
  })
})
