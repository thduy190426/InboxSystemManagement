export type KeyboardEventLike = {
  key: string
  defaultPrevented?: boolean
  isComposing?: boolean
  keyCode?: number
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
  target?: EventTarget | null
}

const MODAL_CLOSE_FALLBACK_SELECTOR = [
  '.confirm-dialog-close',
  '.post-composer-dialog__close',
  '.admin-config-dialog__close',
  '.admin-drawer-close-btn',
  '.sub-modal-close',
  '.cp-close-btn',
  '.gsearch-close-overlay-btn',
  '.pmv-close-btn',
  '.message-remove-close',
  '.forward-msg-close',
].join(', ')

const NATIVE_INTERACTIVE_ENTER_SELECTOR = [
  'button',
  'a[href]',
  'summary',
  'select',
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="combobox"]',
  '[role="listbox"]',
  '[role="treeitem"]',
  '[role="switch"]',
].join(', ')

const NATIVE_FORM_SUBMIT_INPUT_TYPES = new Set([
  'text',
  'password',
  'email',
  'number',
  'tel',
  'url',
  'date',
  'datetime-local',
  'month',
  'week',
  'time',
])

export function isImeComposingEvent(event: Pick<KeyboardEventLike, 'isComposing' | 'keyCode'>): boolean {
  return Boolean(event.isComposing || event.keyCode === 229)
}

const MODAL_CONTAINER_TAGS = new Set(['DIV', 'SECTION', 'ASIDE', 'DIALOG', 'FORM', 'MAIN', 'NAV'])
const NON_MODAL_LIST_ITEM_SELECTOR = '.feed-post-wrapper, .timeline-post-card, .message-row, .message-group, .mc-root-item'

export function isModalElementVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false
  if (el.hidden) return false
  if (el.getAttribute('aria-hidden') === 'true') return false
  if (el.style.display === 'none' || el.style.visibility === 'hidden') return false
  if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return false
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return false
  }
  return true
}

export function isExitingModalElement(el: HTMLElement): boolean {
  return Boolean(el.closest('.is-exiting, .is-closing, .cp-backdrop--exiting'))
}

export function isRelevantModalMutation(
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
      if (attr === 'open') {
        if (target.tagName === 'DIALOG') return true
        continue
      }
      if (attr === 'aria-hidden' || attr === 'hidden') {
        if (target.getAttribute('aria-modal') === 'true' || target.tagName === 'DIALOG') return true
        for (let j = 0; j < trackedDialogs.length; j += 1) {
          if (target.contains(trackedDialogs[j])) return true
        }
        if (
          target.childElementCount > 0 &&
          !target.hidden &&
          target.getAttribute('aria-hidden') !== 'true' &&
          target.querySelector('[aria-modal="true"], dialog[open]') !== null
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
        if (el.tagName === 'DIALOG' || el.getAttribute('aria-modal') === 'true') return true
        if (!MODAL_CONTAINER_TAGS.has(el.tagName)) continue
        if (el.childElementCount === 0) continue
        if (
          el.hasAttribute('data-index') ||
          el.hasAttribute('data-item-index') ||
          el.hasAttribute('data-known-size') ||
          el.matches(NON_MODAL_LIST_ITEM_SELECTOR)
        ) {
          continue
        }
        if (el.querySelector('[aria-modal="true"], dialog[open]') !== null) return true
      }
    }
  }
  return false
}

export function getModalEffectiveZIndex(el: HTMLElement): number {
  if (el.tagName === 'DIALOG' && (el as HTMLDialogElement).open) {
    return Number.POSITIVE_INFINITY
  }
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return 0
  }
  let highest = 0
  let curr: HTMLElement | null = el
  while (curr && curr !== document.body && curr !== document.documentElement) {
    const z = Number.parseInt(window.getComputedStyle(curr).zIndex, 10)
    if (Number.isFinite(z) && z > highest) {
      highest = z
    }
    curr = curr.parentElement
  }
  return highest
}

export function getVisibleActiveModals(root: ParentNode | null = typeof document !== 'undefined' ? document : null): HTMLElement[] {
  if (!root) return []
  const candidates = root.querySelectorAll<HTMLElement>('[aria-modal="true"], dialog[open]')
  if (candidates.length === 0) return []

  const visible: HTMLElement[] = []
  const seen = new Set<HTMLElement>()

  for (let i = 0; i < candidates.length; i += 1) {
    const el = candidates[i]
    if (seen.has(el)) continue
    seen.add(el)
    if (!isModalElementVisible(el) || isExitingModalElement(el)) continue
    visible.push(el)
  }

  // Only pay the computed z-index walk when 2+ modals are stacked simultaneously.
  if (visible.length <= 1) return visible

  return visible
    .map((el, order) => ({ el, z: getModalEffectiveZIndex(el), order }))
    .sort((a, b) => (a.z !== b.z ? a.z - b.z : a.order - b.order))
    .map((entry) => entry.el)
}

export function getTopmostActiveModal(root: ParentNode | null = typeof document !== 'undefined' ? document : null): HTMLElement | null {
  const visible = getVisibleActiveModals(root)
  return visible.length > 0 ? visible[visible.length - 1] : null
}

export function isTopmostActiveModal(
  el: HTMLElement | null,
  root: ParentNode | null = typeof document !== 'undefined' ? document : null,
): boolean {
  if (!el) return false
  const top = getTopmostActiveModal(root)
  return top === el
}

export function isModalCloseControl(el: HTMLElement): boolean {
  if (el.dataset?.modalClose === 'true') return true
  if (typeof el.matches === 'function' && el.matches(MODAL_CLOSE_FALLBACK_SELECTOR)) {
    return true
  }
  return false
}

export function getPreferredInitialFocusTarget<T extends HTMLElement>(
  container: T,
  focusables: T[],
): T {
  if (focusables.length === 0) return container

  const autoFocusEl = focusables.find((el) => el.hasAttribute('autofocus'))
  if (autoFocusEl) return autoFocusEl

  if (container.dataset?.modalInitialFocus === 'container') {
    return container
  }

  const firstEditableField = focusables.find((el) => {
    if (isModalCloseControl(el)) return false
    const tag = el.tagName
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true
    if (tag === 'INPUT') {
      const inputType = ((el as unknown as HTMLInputElement).type || 'text').toLowerCase()
      return inputType !== 'hidden' && inputType !== 'button' && inputType !== 'submit' && inputType !== 'reset'
    }
    return false
  })
  if (firstEditableField) return firstEditableField

  // Avoid landing initial focus on a header Close (X) button so pressing Enter does not dismiss instead of confirming.
  if (isModalCloseControl(focusables[0])) {
    return container
  }

  return focusables[0]
}

function queryOwnModalButtons(modal: HTMLElement, selector: string): HTMLButtonElement[] {
  const nodes = modal.querySelectorAll<HTMLButtonElement>(selector)
  const own: HTMLButtonElement[] = []
  for (let i = 0; i < nodes.length; i += 1) {
    const btn = nodes[i]
    if (!isModalElementVisible(btn)) continue
    const owningModal = btn.closest<HTMLElement>('[aria-modal="true"], dialog[open]')
    if (owningModal && owningModal !== modal) continue
    own.push(btn)
  }
  return own
}

export function findModalCloseButton(modal: HTMLElement): HTMLButtonElement | null {
  const explicit = queryOwnModalButtons(modal, 'button[data-modal-close="true"]')
  if (explicit.length > 0) {
    return explicit.find((btn) => !btn.disabled) ?? null
  }
  const fallback = queryOwnModalButtons(modal, MODAL_CLOSE_FALLBACK_SELECTOR)
  if (fallback.length > 0) {
    return fallback.find((btn) => !btn.disabled) ?? null
  }
  return null
}

export type ModalConfirmTarget = {
  button: HTMLButtonElement
  disabled: boolean
}

export function findModalConfirmButton(modal: HTMLElement): ModalConfirmTarget | null {
  const explicit = queryOwnModalButtons(modal, 'button[data-modal-confirm="true"]')
  if (explicit.length > 0) {
    const btn = explicit[0]
    return { button: btn, disabled: Boolean(btn.disabled) }
  }

  const submits = queryOwnModalButtons(
    modal,
    'form button[type="submit"]:not([data-modal-enter="ignore"])',
  )
  if (submits.length === 1) {
    const btn = submits[0]
    return { button: btn, disabled: Boolean(btn.disabled) }
  }
  return null
}

export type ModalEnterDecisionInput = {
  key: string
  defaultPrevented?: boolean
  isComposing?: boolean
  keyCode?: number
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
  modalEnterMode?: string | null
  confirmDisabled: boolean
  isMultilineTextTarget: boolean
  isInteractiveControlTarget: boolean
  isEnterIgnoredTarget: boolean
  isCtrlEnterIgnoredTarget: boolean
  isNativeFormSubmitInput: boolean
}

export function evaluateModalEnterDecision(input: ModalEnterDecisionInput): boolean {
  if (input.key !== 'Enter') return false
  if (input.defaultPrevented) return false
  if (isImeComposingEvent(input)) return false
  if (input.altKey || input.shiftKey) return false
  if (input.modalEnterMode === 'ignore') return false
  if (input.confirmDisabled) return false

  const isCtrlOrMeta = Boolean(input.ctrlKey || input.metaKey)
  if (isCtrlOrMeta) {
    return !input.isCtrlEnterIgnoredTarget
  }

  if (input.isMultilineTextTarget) return false
  if (input.isInteractiveControlTarget) return false
  if (input.isEnterIgnoredTarget) return false
  if (input.isNativeFormSubmitInput) return false

  return true
}

export function shouldTriggerModalEnter(
  event: KeyboardEvent,
  modal: HTMLElement,
  confirmButton: HTMLButtonElement,
): boolean {
  const target = event.target instanceof HTMLElement ? event.target : null
  const isMultilineTextTarget = Boolean(
    target && (target.tagName === 'TEXTAREA' || target.isContentEditable || target.closest('[contenteditable="true"]')),
  )
  const isInteractiveControlTarget = Boolean(
    target && target.closest(NATIVE_INTERACTIVE_ENTER_SELECTOR),
  )
  const isSearchInput = Boolean(
    target && target.tagName === 'INPUT' && (target as HTMLInputElement).type.toLowerCase() === 'search',
  )
  const isEnterIgnoredTarget = Boolean(
    isSearchInput || (target && target.closest('[data-modal-enter="ignore"]')),
  )
  const isCtrlEnterIgnoredTarget = Boolean(
    target && target.closest('[data-modal-ctrl-enter="ignore"]'),
  )
  const isNativeFormSubmitInput = Boolean(
    target &&
      target.tagName === 'INPUT' &&
      NATIVE_FORM_SUBMIT_INPUT_TYPES.has((target as HTMLInputElement).type.toLowerCase()) &&
      confirmButton.type === 'submit' &&
      confirmButton.form &&
      (target as HTMLInputElement).form === confirmButton.form,
  )

  return evaluateModalEnterDecision({
    key: event.key,
    defaultPrevented: event.defaultPrevented,
    isComposing: event.isComposing,
    keyCode: event.keyCode,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    shiftKey: event.shiftKey,
    modalEnterMode: modal.dataset?.modalEnter ?? null,
    confirmDisabled: Boolean(confirmButton.disabled),
    isMultilineTextTarget,
    isInteractiveControlTarget,
    isEnterIgnoredTarget,
    isCtrlEnterIgnoredTarget,
    isNativeFormSubmitInput,
  })
}

export function shouldTriggerModalEscape(event: KeyboardEvent, modal: HTMLElement): boolean {
  if (event.key !== 'Escape') return false
  if (event.defaultPrevented) return false
  if (isImeComposingEvent(event)) return false
  if (event.ctrlKey || event.metaKey || event.altKey) return false
  if (modal.dataset?.modalEscape === 'ignore') return false
  if (modal.tagName === 'DIALOG') return false
  return true
}

export function triggerModalConfirmButton(button: HTMLButtonElement): boolean {
  if (button.disabled) return false
  if (button.type === 'submit' && button.form && typeof button.form.requestSubmit === 'function') {
    button.form.requestSubmit(button)
    return true
  }
  button.click()
  return true
}
