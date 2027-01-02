import { useEffect, useRef, type RefObject } from 'react'
import {
  findModalCloseButton,
  findModalConfirmButton,
  getPreferredInitialFocusTarget,
  getTopmostActiveModal,
  getVisibleActiveModals,
  isImeComposingEvent,
  isRelevantModalMutation,
  isTopmostActiveModal,
  shouldTriggerModalEnter,
  shouldTriggerModalEscape,
  triggerModalConfirmButton,
} from '../../utils/modalKeyboard.ts'

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'summary',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

type MinimalFocusable = {
  focus: (options?: { preventScroll?: boolean }) => void
  tabIndex?: number
  disabled?: boolean
  hidden?: boolean
  getAttribute?: (name: string) => string | null
  closest?: (selector: string) => unknown
}

export function isElementVisibleForFocus(el: HTMLElement): boolean {
  if (el.hidden) return false
  if (el.getAttribute('aria-hidden') === 'true') return false
  if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return false
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return false
  }
  return true
}

export function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return []
  const candidates = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
  const focusable: HTMLElement[] = []
  for (let i = 0; i < candidates.length; i += 1) {
    const el = candidates[i]
    if (el.tabIndex < 0) continue
    if (!isElementVisibleForFocus(el)) continue
    focusable.push(el)
  }
  return focusable
}

/**
 * Pure, testable Tab / Shift+Tab cycling helper.
 * Returns true if focus was moved and the keyboard event should be prevented.
 */
export function resolveNextTrappedFocus<T extends MinimalFocusable>(options: {
  focusables: T[]
  activeElement: unknown
  shiftKey: boolean
  container: T
}): T {
  const { focusables, activeElement, shiftKey, container } = options
  if (focusables.length === 0) {
    return container
  }
  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  const currentIndex = focusables.indexOf(activeElement as T)

  if (shiftKey) {
    if (currentIndex <= 0) return last
    return focusables[currentIndex - 1]
  }
  if (currentIndex === -1 || currentIndex >= focusables.length - 1) {
    return first
  }
  return focusables[currentIndex + 1]
}

export function trapTabKeyInContainer(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>,
  container: HTMLElement,
): boolean {
  if (event.key !== 'Tab') return false
  const focusables = getFocusableElements(container)
  if (focusables.length === 0) {
    if (!container.hasAttribute('tabindex')) {
      container.setAttribute('tabindex', '-1')
    }
    event.preventDefault()
    container.focus({ preventScroll: true })
    return true
  }

  const active = document.activeElement
  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  const inside = Boolean(active && (active === container || container.contains(active)))

  if (!inside) {
    event.preventDefault()
    ;(event.shiftKey ? last : first).focus({ preventScroll: true })
    return true
  }

  if (event.shiftKey && (active === first || active === container)) {
    event.preventDefault()
    last.focus({ preventScroll: true })
    return true
  }

  if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus({ preventScroll: true })
    return true
  }

  return false
}

export type UseFocusTrapOptions = {
  initialFocusRef?: RefObject<HTMLElement | null>
  restoreFocus?: boolean
  onEscape?: () => void
  onConfirm?: () => void
}

/**
 * Shared React hook that traps keyboard Tab focus inside an open modal/drawer
 * and restores focus to the triggering element when it closes.
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  isOpen: boolean,
  options: UseFocusTrapOptions = {},
): void {
  const { initialFocusRef, restoreFocus = true, onEscape, onConfirm } = options
  const onEscapeRef = useRef(onEscape)
  onEscapeRef.current = onEscape
  const onConfirmRef = useRef(onConfirm)
  onConfirmRef.current = onConfirm

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return
    const container = containerRef.current
    if (!container) return

    const previousActive =
      document.activeElement instanceof HTMLElement ? document.activeElement : null

    // Mark as explicitly trapped so the global fallback trap does not double-handle it.
    container.dataset.focusTrapManaged = 'true'

    const rafId = window.requestAnimationFrame(() => {
      const target = initialFocusRef?.current
      if (target && container.contains(target)) {
        target.focus({ preventScroll: true })
        return
      }
      if (document.activeElement && container.contains(document.activeElement)) {
        return
      }
      const focusables = getFocusableElements(container)
      const preferred = getPreferredInitialFocusTarget(container, focusables)
      if (preferred === container && !container.hasAttribute('tabindex')) {
        container.setAttribute('tabindex', '-1')
      }
      preferred.focus({ preventScroll: true })
    })

    const handleKeyDown = (event: KeyboardEvent) => {
      const key = event.key
      if (key !== 'Escape' && key !== 'Tab' && !(key === 'Enter' && onConfirmRef.current)) {
        return
      }
      if (isImeComposingEvent(event)) return
      if (!isTopmostActiveModal(container)) return
      if (key === 'Escape' && onEscapeRef.current) {
        if (event.ctrlKey || event.metaKey || event.altKey) return
        event.preventDefault()
        event.stopPropagation()
        onEscapeRef.current()
        return
      }
      if (key === 'Enter' && onConfirmRef.current) {
        const confirmTarget = findModalConfirmButton(container)
        if (confirmTarget && !confirmTarget.disabled && shouldTriggerModalEnter(event, container, confirmTarget.button)) {
          event.preventDefault()
          event.stopPropagation()
          onConfirmRef.current()
          return
        }
      }
      if (key === 'Tab') {
        trapTabKeyInContainer(event, container)
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)

    return () => {
      window.cancelAnimationFrame(rafId)
      document.removeEventListener('keydown', handleKeyDown, true)
      delete container.dataset.focusTrapManaged
      if (restoreFocus && previousActive && previousActive.isConnected) {
        previousActive.focus({ preventScroll: true })
      }
    }
  }, [containerRef, initialFocusRef, isOpen, restoreFocus])
}

/**
 * Installs a global focus trap, focus restoration stack, and unified Escape/Enter
 * keyboard handling for every visible `[aria-modal="true"]` and `<dialog open>` overlay.
 */
export function installGlobalModalFocusTrap(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined
  }

  const stack: Array<{ dialog: HTMLElement; previousFocus: HTMLElement | null }> = []
  let rafId: number | null = null

  const syncDialogStack = () => {
    rafId = null
    const visible = getVisibleActiveModals()
    const visibleSet = new Set(visible)

    // Pop closed dialogs from top-down and restore focus when the top closes.
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      const entry = stack[i]
      if (!entry.dialog.isConnected || !visibleSet.has(entry.dialog)) {
        stack.splice(i, 1)
        const isManagedLocally = entry.dialog.dataset.focusTrapManaged === 'true'
        if (!isManagedLocally && i === stack.length && entry.previousFocus?.isConnected) {
          entry.previousFocus.focus({ preventScroll: true })
        }
      }
    }

    // Push newly opened dialogs and move focus inside if not already focused inside.
    for (const dialog of visible) {
      if (stack.some((entry) => entry.dialog === dialog)) continue
      const previousFocus =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
      stack.push({ dialog, previousFocus })

      if (dialog.dataset.focusTrapManaged === 'true') continue
      if (document.activeElement && dialog.contains(document.activeElement)) continue

      const focusables = getFocusableElements(dialog)
      const preferred = getPreferredInitialFocusTarget(dialog, focusables)
      if (preferred === dialog && !dialog.hasAttribute('tabindex')) {
        dialog.setAttribute('tabindex', '-1')
      }
      preferred.focus({ preventScroll: true })
    }
  }

  const scheduleSync = () => {
    if (rafId !== null) return
    rafId = window.requestAnimationFrame(syncDialogStack)
  }

  const handleCaptureKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Tab' || event.defaultPrevented) return
    const topDialog = getTopmostActiveModal()
    if (!topDialog || topDialog.dataset.focusTrapManaged === 'true') return
    trapTabKeyInContainer(event, topDialog)
  }

  // Bubble-phase fallback lets modal-local keydown handlers take priority via preventDefault().
  const handleBubbleKeyDown = (event: KeyboardEvent) => {
    const key = event.key
    if (key !== 'Escape' && key !== 'Enter') return
    if (event.defaultPrevented || isImeComposingEvent(event)) return
    const topModal = getTopmostActiveModal()
    if (!topModal) return

    if (key === 'Escape') {
      if (!shouldTriggerModalEscape(event, topModal)) return
      const closeBtn = findModalCloseButton(topModal)
      if (!closeBtn) return
      event.preventDefault()
      closeBtn.click()
      return
    }

    const confirmTarget = findModalConfirmButton(topModal)
    if (!confirmTarget || confirmTarget.disabled) return
    if (!shouldTriggerModalEnter(event, topModal, confirmTarget.button)) return
    event.preventDefault()
    triggerModalConfirmButton(confirmTarget.button)
  }

  const observer = new MutationObserver((mutations) => {
    if (rafId !== null) return
    const trackedDialogs = stack.map((entry) => entry.dialog)
    if (!isRelevantModalMutation(mutations, trackedDialogs)) return
    scheduleSync()
  })
  // Omit 'class' to avoid running DOM scans on hover/scroll/animation class toggles across the page.
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-modal', 'aria-hidden', 'hidden', 'open'],
  })

  syncDialogStack()
  document.addEventListener('keydown', handleCaptureKeyDown, true)
  document.addEventListener('keydown', handleBubbleKeyDown, false)

  return () => {
    observer.disconnect()
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }
    document.removeEventListener('keydown', handleCaptureKeyDown, true)
    document.removeEventListener('keydown', handleBubbleKeyDown, false)
    stack.length = 0
  }
}
