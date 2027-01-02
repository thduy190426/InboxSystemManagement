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
const OVERLAY_CONTAINER_TAGS = new Set(['DIV', 'SECTION', 'ASIDE', 'DIALOG', 'UL', 'OL', 'NAV', 'FORM', 'MENU'])
const NON_OVERLAY_LIST_ITEM_SELECTOR = '.feed-post-wrapper, .timeline-post-card, .message-row, .message-group, .mc-root-item'

function isRelevantScrollLockMutation(
  mutations: ReadonlyArray<MutationRecord>,
  trackedDialogs: ReadonlyArray<HTMLElement>,
): boolean {
  for (let i = 0; i < mutations.length; i += 1) {
    const m = mutations[i]
    if (m.type === 'attributes') {
      const target = m.target
      if (!(target instanceof HTMLElement)) continue
      const attr = m.attributeName
      if (attr === 'aria-modal') return true
      if (attr === 'role') {
        const role = (target.getAttribute('role') || '').toLowerCase()
        if (DROPDOWN_ROLES.has(role) || trackedDialogs.includes(target)) return true
        continue
      }
      if (attr === 'aria-hidden' || attr === 'hidden') {
        if (
          isOverlayLockTarget({
            ariaModal: target.getAttribute('aria-modal'),
            role: target.getAttribute('role'),
          })
        ) {
          return true
        }
        for (let j = 0; j < trackedDialogs.length; j += 1) {
          if (target.contains(trackedDialogs[j])) return true
        }
        if (
          target.childElementCount > 0 &&
          !target.hidden &&
          target.getAttribute('aria-hidden') !== 'true' &&
          target.querySelector(MODAL_SELECTOR) !== null
        ) {
          return true
        }
      }
      continue
    }

    if (m.type === 'childList') {
      if (m.removedNodes.length > 0 && trackedDialogs.length > 0) {
        for (let j = 0; j < trackedDialogs.length; j += 1) {
          if (!trackedDialogs[j].isConnected) return true
        }
      }
      for (let j = 0; j < m.addedNodes.length; j += 1) {
        const node = m.addedNodes[j]
        if (node.nodeType !== 1) continue
        const el = node as HTMLElement
        if (
          isOverlayLockTarget({
            ariaModal: el.getAttribute('aria-modal'),
            role: el.getAttribute('role'),
          })
        ) {
          return true
        }
        if (!OVERLAY_CONTAINER_TAGS.has(el.tagName)) continue
        if (el.childElementCount === 0) continue
        if (
          el.hasAttribute('data-index') ||
          el.hasAttribute('data-item-index') ||
          el.hasAttribute('data-known-size') ||
          el.matches(NON_OVERLAY_LIST_ITEM_SELECTOR)
        ) {
          continue
        }
        if (el.querySelector(MODAL_SELECTOR) !== null) return true
      }
    }
  }
  return false
}

export function installGlobalModalScrollLock(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined
  }

  let isLocked = false
  let listenersAttached = false
  let rafId: number | null = null
  let activeDialogs: HTMLElement[] = []

  const getLiveDialogs = (): HTMLElement[] => {
    if (activeDialogs.length === 0) return activeDialogs
    let allConnected = true
    for (let i = 0; i < activeDialogs.length; i += 1) {
      if (!activeDialogs[i].isConnected) {
        allConnected = false
        break
      }
    }
    if (!allConnected) {
      activeDialogs = getVisibleModalDialogs()
    }
    return activeDialogs
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (!SCROLL_KEYS.has(event.code)) return
    const dialogs = getLiveDialogs()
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

  // Rely on native CSS overflow:hidden + overscroll-behavior:contain for wheel/touch scrolling
  // so modal scroll stays 100% on the GPU compositor thread without non-passive wheel/touch blocking.
  const attachLockListeners = () => {
    if (listenersAttached) return
    listenersAttached = true
    window.addEventListener('keydown', handleKeyDown, { passive: false, capture: true })
  }

  const detachLockListeners = () => {
    if (!listenersAttached) return
    listenersAttached = false
    window.removeEventListener('keydown', handleKeyDown, { capture: true })
  }

  const syncLockState = () => {
    rafId = null
    activeDialogs = getVisibleModalDialogs()
    const shouldLock = activeDialogs.length > 0
    if (shouldLock === isLocked) return
    isLocked = shouldLock
    if (isLocked) {
      attachLockListeners()
    } else {
      detachLockListeners()
    }
    document.documentElement.classList.toggle(SCROLL_LOCK_CLASS, isLocked)
    document.body.classList.toggle(SCROLL_LOCK_CLASS, isLocked)
  }

  const scheduleSync = () => {
    if (rafId !== null) return
    rafId = window.requestAnimationFrame(syncLockState)
  }

  const observer = new MutationObserver((mutations) => {
    if (rafId !== null) return
    if (!isRelevantScrollLockMutation(mutations, activeDialogs)) return
    scheduleSync()
  })
  // Omit 'class' to avoid DOM scans on hover/scroll/animation class changes.
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-modal', 'aria-hidden', 'hidden', 'role'],
  })

  syncLockState()

  return () => {
    observer.disconnect()
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }
    detachLockListeners()
    document.documentElement.classList.remove(SCROLL_LOCK_CLASS)
    document.body.classList.remove(SCROLL_LOCK_CLASS)
  }
}
