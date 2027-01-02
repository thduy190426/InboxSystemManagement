import { useEffect, useRef, type RefObject } from 'react'

export type InfiniteScrollTriggerState = {
  enabled: boolean
  hasMore: boolean
  isLoading: boolean
  hasError: boolean
  isIntersecting: boolean
}

export function shouldTriggerInfiniteLoad({
  enabled,
  hasMore,
  isLoading,
  hasError,
  isIntersecting,
}: InfiniteScrollTriggerState): boolean {
  return enabled && hasMore && !isLoading && !hasError && isIntersecting
}

export function mergeUniqueFeedItems<T extends { id: string }>(
  prev: T[],
  incoming: T[],
): { items: T[]; addedCount: number } {
  if (incoming.length === 0) {
    return { items: prev, addedCount: 0 }
  }
  const seen = new Set(prev.map((item) => item.id))
  const uniqueNext: T[] = []
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id)
      uniqueNext.push(item)
    }
  }
  if (uniqueNext.length === 0) {
    return { items: prev, addedCount: 0 }
  }
  return {
    items: [...prev, ...uniqueNext],
    addedCount: uniqueNext.length,
  }
}

function findScrollableAncestor(node: HTMLElement | null): HTMLElement | null {
  let current = node?.parentElement ?? null
  while (current && current !== document.body && current !== document.documentElement) {
    const style = window.getComputedStyle(current)
    const overflowY = style.overflowY
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
      return current
    }
    current = current.parentElement
  }
  return null
}

type UseInfiniteScrollOptions = {
  rootRef?: RefObject<HTMLElement | null>
  enabled: boolean
  hasMore: boolean
  isLoading: boolean
  hasError?: boolean
  itemCount: number
  onLoadMore: () => void | Promise<unknown>
  rootMargin?: string
}

export function useInfiniteScroll<T extends HTMLElement = HTMLDivElement>({
  rootRef,
  enabled,
  hasMore,
  isLoading,
  hasError = false,
  itemCount,
  onLoadMore,
  rootMargin = '280px 0px',
}: UseInfiniteScrollOptions): RefObject<T | null> {
  const sentinelRef = useRef<T | null>(null)
  const onLoadMoreRef = useRef(onLoadMore)
  onLoadMoreRef.current = onLoadMore
  const inFlightLockRef = useRef(false)

  useEffect(() => {
    if (!isLoading) {
      inFlightLockRef.current = false
    }
  }, [isLoading])

  useEffect(() => {
    const sentinel = sentinelRef.current
    if (
      !sentinel ||
      !enabled ||
      !hasMore ||
      isLoading ||
      hasError ||
      typeof window === 'undefined' ||
      !('IntersectionObserver' in window)
    ) {
      return
    }

    const root = rootRef?.current ?? findScrollableAncestor(sentinel) ?? null
    const observer = new IntersectionObserver(
      (entries) => {
        const isIntersecting = entries.some((entry) => entry.isIntersecting)
        if (
          inFlightLockRef.current ||
          !shouldTriggerInfiniteLoad({
            enabled,
            hasMore,
            isLoading,
            hasError,
            isIntersecting,
          })
        ) {
          return
        }
        inFlightLockRef.current = true
        void Promise.resolve(onLoadMoreRef.current()).finally(() => {
          inFlightLockRef.current = false
        })
      },
      {
        root,
        rootMargin,
        threshold: 0,
      },
    )

    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [rootRef, enabled, hasMore, isLoading, hasError, itemCount, rootMargin])

  return sentinelRef
}
