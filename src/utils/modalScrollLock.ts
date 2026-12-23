const SCROLL_LOCK_CLASS = 'modal-scroll-locked'
const MODAL_SELECTOR = '[aria-modal="true"], [role="menu"], [role="listbox"]'
const DROPDOWN_ROLES = new Set(['menu', 'listbox'])
const SCROLL_KEYS = new Set([
  'Space',
  'PageUp',
  'PageDown',
  'End',
  'Home',
  'ArrowUp',
  'ArrowDown',
])
const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])
const INTERACTIVE_SPACE_TAGS = new Set(['BUTTON', 'A', 'SUMMARY'])
const INTERACTIVE_SPACE_ROLES = new Set([
  'button',
  'checkbox',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'switch',
  'tab',
])

export type ScrollMetrics = {
  overflowY: string
  overflowX: string
  scrollTop: number
  clientHeight: number
  scrollHeight: number
  scrollLeft: number
  clientWidth: number
  scrollWidth: number
}

export function isScrollableOverflow(overflow: string): boolean {
  return overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay'
}

/**
 * Returns true if the element can consume a scroll gesture along the requested delta.
 * Stops scroll chaining into the background page when reaching top/bottom/left/right boundaries.
 */
export function canElementConsumeScroll(
  metrics: ScrollMetrics,
  deltaX: number,
  deltaY: number,
): boolean {
  const canScrollY =
    isScrollableOverflow(metrics.overflowY) &&
    metrics.scrollHeight > metrics.clientHeight + 1
  const canScrollX =
    isScrollableOverflow(metrics.overflowX) &&
    metrics.scrollWidth > metrics.clientWidth + 1

  if (canScrollY) {
    if (deltaY === 0 && deltaX === 0) return true
    if (deltaY < 0 && metrics.scrollTop > 0) return true
    if (deltaY > 0 && metrics.scrollTop + metrics.clientHeight < metrics.scrollHeight - 1) {
      return true
    }
  }

  if (canScrollX && Math.abs(deltaX) > Math.abs(deltaY)) {
    if (deltaX < 0 && metrics.scrollLeft > 0) return true
    if (deltaX > 0 && metrics.scrollLeft + metrics.clientWidth < metrics.scrollWidth - 1) {
      return true
    }
  }

  return false
}

export function shouldPreventModalScrollKey(
  code: string,
  targetInfo: {
    tagName?: string
    isContentEditable?: boolean
    role?: string | null
    insideActiveDialog: boolean
    insideScrollableDialogRegion: boolean
  },
): boolean {
  if (!SCROLL_KEYS.has(code)) return false

  const tag = (targetInfo.tagName || '').toUpperCase()
  const role = (targetInfo.role || '').toLowerCase()

  if (EDITABLE_TAGS.has(tag) || targetInfo.isContentEditable) {
    return false
  }

  if (
    code === 'Space' &&
    (INTERACTIVE_SPACE_TAGS.has(tag) || INTERACTIVE_SPACE_ROLES.has(role))
  ) {
    return false
  }

  if (targetInfo.insideActiveDialog && targetInfo.insideScrollableDialogRegion) {
    return false
  }

  return true
}

export function isOverlayLockTarget(el: {
  ariaModal?: string | null
  role?: string | null
}): boolean {
  if (el.ariaModal === 'true') return true
  const role = (el.role || '').toLowerCase()
  return DROPDOWN_ROLES.has(role)
}

function isDialogVisible(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false
  if (
    !isOverlayLockTarget({
      ariaModal: el.getAttribute('aria-modal'),
      role: el.getAttribute('role'),
    })
  ) {
    return false
  }
  if (el.hidden || el.closest('[aria-hidden="true"]')) return false
  const style = window.getComputedStyle(el)
  if (style.display === 'none' || style.visibility === 'hidden') return false
  return true
}

function getVisibleModalDialogs(): HTMLElement[] {
  const candidates = document.querySelectorAll(MODAL_SELECTOR)
  if (candidates.length === 0) return []
  const visible: HTMLElement[] = []
  for (let i = 0; i < candidates.length; i += 1) {
    const el = candidates[i]
    if (isDialogVisible(el)) {
      visible.push(el)
    }
  }
  return visible
}

function getActiveDialogForTarget(target: EventTarget | null, dialogs: HTMLElement[]): HTMLElement | null {
  if (target instanceof Node) {
    for (let i = dialogs.length - 1; i >= 0; i -= 1) {
      const dialog = dialogs[i]
      if (dialog === target || dialog.contains(target)) {
        return dialog
      }
    }
  }
  return dialogs[dialogs.length - 1] ?? null
}

function canScrollInsideDialog(
  target: EventTarget | null,
  dialog: HTMLElement,
  deltaX: number,
  deltaY: number,
): boolean {
  if (!(target instanceof Node)) return false
  let current: Element | null = target instanceof Element ? target : target.parentElement
  while (current && (current === dialog || dialog.contains(current))) {
    if (current instanceof HTMLElement) {
      const style = window.getComputedStyle(current)
      if (
        canElementConsumeScroll(
          {
            overflowY: style.overflowY,
            overflowX: style.overflowX,
            scrollTop: current.scrollTop,
            clientHeight: current.clientHeight,
            scrollHeight: current.scrollHeight,
            scrollLeft: current.scrollLeft,
            clientWidth: current.clientWidth,
            scrollWidth: current.scrollWidth,
          },
          deltaX,
          deltaY,
        )
      ) {
        return true
      }
    }
    if (current === dialog) break
    current = current.parentElement
  }
  return false
}

function isInsideScrollableDialogRegion(target: EventTarget | null, dialog: HTMLElement): boolean {
  if (!(target instanceof Node)) return false
  let current: Element | null = target instanceof Element ? target : target.parentElement
  while (current && (current === dialog || dialog.contains(current))) {
    if (current instanceof HTMLElement) {
      const style = window.getComputedStyle(current)
      const canY = isScrollableOverflow(style.overflowY) && current.scrollHeight > current.clientHeight + 1
      const canX = isScrollableOverflow(style.overflowX) && current.scrollWidth > current.clientWidth + 1
      if (canY || canX) return true
    }
    if (current === dialog) break
    current = current.parentElement
  }
  return false
}

/**
 * Installs a global scroll lock that automatically engages whenever any visible
 * `[aria-modal="true"]` dialog or dropdown (`[role="menu"]`, `[role="listbox"]`)
 * is mounted (including portals, nested modals, and inner SPA scroll containers)
 * and releases as soon as all overlays close.
 */
export function installGlobalModalScrollLock(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined
  }

  let isLocked = false
  let rafId: number | null = null
  let lastTouchX = 0
  let lastTouchY = 0
  let activeDialogs: HTMLElement[] = []

  const syncLockState = () => {
    rafId = null
    activeDialogs = getVisibleModalDialogs()
    const shouldLock = activeDialogs.length > 0
    if (shouldLock === isLocked) return
    isLocked = shouldLock
    document.documentElement.classList.toggle(SCROLL_LOCK_CLASS, isLocked)
    document.body.classList.toggle(SCROLL_LOCK_CLASS, isLocked)
  }

  const scheduleSync = () => {
    if (rafId !== null) return
    rafId = window.requestAnimationFrame(syncLockState)
  }

  const handleWheel = (event: WheelEvent) => {
    const dialogs = getVisibleModalDialogs()
    if (dialogs.length === 0) return
    const dialog = getActiveDialogForTarget(event.target, dialogs)
    if (!dialog) return
    if (canScrollInsideDialog(event.target, dialog, event.deltaX, event.deltaY)) {
      return
    }
    if (event.cancelable) {
      event.preventDefault()
    }
  }

  const handleTouchStart = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (!touch) return
    lastTouchX = touch.clientX
    lastTouchY = touch.clientY
  }

  const handleTouchMove = (event: TouchEvent) => {
    const dialogs = getVisibleModalDialogs()
    if (dialogs.length === 0) return
    const dialog = getActiveDialogForTarget(event.target, dialogs)
    if (!dialog) return
    const touch = event.touches[0]
    if (!touch) return
    // Finger moving up (negative clientY change) scrolls content downward (positive deltaY)
    const deltaX = lastTouchX - touch.clientX
    const deltaY = lastTouchY - touch.clientY
    lastTouchX = touch.clientX
    lastTouchY = touch.clientY
    if (canScrollInsideDialog(event.target, dialog, deltaX, deltaY)) {
      return
    }
    if (event.cancelable) {
      event.preventDefault()
    }
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    const dialogs = getVisibleModalDialogs()
    if (dialogs.length === 0) return
    const target = event.target instanceof HTMLElement ? event.target : null
    const dialog = getActiveDialogForTarget(event.target, dialogs)
    const insideActiveDialog = Boolean(dialog && target && (dialog === target || dialog.contains(target)))
    const insideScrollableDialogRegion = Boolean(
      dialog && insideActiveDialog && isInsideScrollableDialogRegion(target, dialog),
    )
    if (
      shouldPreventModalScrollKey(event.code, {
        tagName: target?.tagName,
        isContentEditable: target?.isContentEditable,
        role: target?.getAttribute('role'),
        insideActiveDialog,
        insideScrollableDialogRegion,
      }) &&
      event.cancelable
    ) {
      event.preventDefault()
    }
  }

  const observer = new MutationObserver(scheduleSync)
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-modal', 'aria-hidden', 'hidden', 'role', 'class'],
  })

  syncLockState()

  window.addEventListener('wheel', handleWheel, { passive: false, capture: true })
  window.addEventListener('touchstart', handleTouchStart, { passive: true, capture: true })
  window.addEventListener('touchmove', handleTouchMove, { passive: false, capture: true })
  window.addEventListener('keydown', handleKeyDown, { passive: false, capture: true })

  return () => {
    observer.disconnect()
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }
    window.removeEventListener('wheel', handleWheel, { capture: true })
    window.removeEventListener('touchstart', handleTouchStart, { capture: true })
    window.removeEventListener('touchmove', handleTouchMove, { capture: true })
    window.removeEventListener('keydown', handleKeyDown, { capture: true })
    document.documentElement.classList.remove(SCROLL_LOCK_CLASS)
    document.body.classList.remove(SCROLL_LOCK_CLASS)
  }
}
