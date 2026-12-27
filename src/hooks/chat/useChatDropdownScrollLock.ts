import { useEffect, useSyncExternalStore } from 'react'
import { canScrollContainerConsumeDelta } from '../../utils/floatingMenuPosition'

const DROPDOWN_SCROLL_SELECTOR = '[data-chat-dropdown-scroll="true"]'
const SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  ' ',
  'Spacebar',
])

let activeLockCount = 0
let lastTouchY: number | null = null
let listenersAttached = false
const subscribers = new Set<() => void>()

function emitChange() {
  for (const listener of subscribers) {
    listener()
  }
}

function findScrollableDropdownAncestor(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null
  let current: HTMLElement | null = target.closest(DROPDOWN_SCROLL_SELECTOR)
  while (current) {
    const style = window.getComputedStyle(current)
    const overflowY = style.overflowY
    const isScrollableStyle = overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay'
    if (isScrollableStyle && current.scrollHeight > current.clientHeight + 1) {
      return current
    }
    current = current.parentElement?.closest(DROPDOWN_SCROLL_SELECTOR) ?? null
  }
  return null
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) {
    return true
  }
  return false
}

function handleWheel(event: WheelEvent) {
  if (activeLockCount <= 0) return
  if (event.ctrlKey || event.metaKey) return

  const scrollableDropdown = findScrollableDropdownAncestor(event.target)
  if (scrollableDropdown) {
    if (
      canScrollContainerConsumeDelta(
        {
          scrollTop: scrollableDropdown.scrollTop,
          scrollHeight: scrollableDropdown.scrollHeight,
          clientHeight: scrollableDropdown.clientHeight,
        },
        event.deltaY,
      )
    ) {
      return
    }
  }

  // Block scrolling on the thread scroller and outer page while any ChatPanel dropdown is open.
  event.preventDefault()
}

function handleTouchStart(event: TouchEvent) {
  if (activeLockCount <= 0) return
  lastTouchY = event.touches[0]?.clientY ?? null
}

function handleTouchMove(event: TouchEvent) {
  if (activeLockCount <= 0) return
  if (event.touches.length > 1) return

  const currentY = event.touches[0]?.clientY ?? null
  const deltaY = lastTouchY !== null && currentY !== null ? lastTouchY - currentY : 0
  if (currentY !== null) {
    lastTouchY = currentY
  }

  const scrollableDropdown = findScrollableDropdownAncestor(event.target)
  if (scrollableDropdown) {
    if (
      canScrollContainerConsumeDelta(
        {
          scrollTop: scrollableDropdown.scrollTop,
          scrollHeight: scrollableDropdown.scrollHeight,
          clientHeight: scrollableDropdown.clientHeight,
        },
        deltaY,
      )
    ) {
      return
    }
  }

  event.preventDefault()
}

function handleTouchEnd() {
  lastTouchY = null
}

function handleKeyDown(event: KeyboardEvent) {
  if (activeLockCount <= 0) return
  if (!SCROLL_KEYS.has(event.key)) return
  if (isEditableTarget(event.target)) return
  if (event.target instanceof Element && event.target.closest(DROPDOWN_SCROLL_SELECTOR)) {
    return
  }

  event.preventDefault()
}

function attachListeners() {
  if (listenersAttached || typeof window === 'undefined') return
  listenersAttached = true
  window.addEventListener('wheel', handleWheel, { capture: true, passive: false })
  window.addEventListener('touchstart', handleTouchStart, { capture: true, passive: true })
  window.addEventListener('touchmove', handleTouchMove, { capture: true, passive: false })
  window.addEventListener('touchend', handleTouchEnd, { capture: true, passive: true })
  window.addEventListener('touchcancel', handleTouchEnd, { capture: true, passive: true })
  window.addEventListener('keydown', handleKeyDown, { capture: true })
}

function detachListeners() {
  if (!listenersAttached || typeof window === 'undefined') return
  listenersAttached = false
  lastTouchY = null
  window.removeEventListener('wheel', handleWheel, { capture: true })
  window.removeEventListener('touchstart', handleTouchStart, { capture: true })
  window.removeEventListener('touchmove', handleTouchMove, { capture: true })
  window.removeEventListener('touchend', handleTouchEnd, { capture: true })
  window.removeEventListener('touchcancel', handleTouchEnd, { capture: true })
  window.removeEventListener('keydown', handleKeyDown, { capture: true })
}

function subscribe(listener: () => void) {
  subscribers.add(listener)
  return () => {
    subscribers.delete(listener)
  }
}

function getSnapshot(): boolean {
  return activeLockCount > 0
}

/**
 * Locks scrolling of the ChatPanel thread and underlying page while `isLocked`
 * is true without mutating document/body overflow (no layout shift or jump).
 */
export function useChatDropdownScrollLock(isLocked: boolean) {
  useEffect(() => {
    if (!isLocked) return undefined

    activeLockCount += 1
    if (activeLockCount === 1) {
      attachListeners()
      emitChange()
    }

    return () => {
      activeLockCount = Math.max(0, activeLockCount - 1)
      if (activeLockCount === 0) {
        detachListeners()
        emitChange()
      }
    }
  }, [isLocked])
}

/**
 * Returns true whenever any ChatPanel dropdown registered with
 * `useChatDropdownScrollLock` is currently open.
 */
export function useHasOpenChatDropdown(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
