import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  evaluateModalEnterDecision,
  getPreferredInitialFocusTarget,
  isImeComposingEvent,
  type ModalEnterDecisionInput,
} from '../src/utils/modalKeyboard.ts'

function makeBaseEnterInput(overrides: Partial<ModalEnterDecisionInput> = {}): ModalEnterDecisionInput {
  return {
    key: 'Enter',
    defaultPrevented: false,
    isComposing: false,
    keyCode: 13,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    modalEnterMode: null,
    confirmDisabled: false,
    isMultilineTextTarget: false,
    isInteractiveControlTarget: false,
    isEnterIgnoredTarget: false,
    isCtrlEnterIgnoredTarget: false,
    isNativeFormSubmitInput: false,
    ...overrides,
  }
}

type FakeEl = {
  id: string
  tagName: string
  type?: string
  dataset: Record<string, string>
  autofocus?: boolean
  classList?: string[]
  hasAttribute: (name: string) => boolean
  matches: (selector: string) => boolean
}

function makeFakeEl(opts: {
  id: string
  tagName: string
  type?: string
  dataset?: Record<string, string>
  autofocus?: boolean
  classes?: string[]
}): FakeEl {
  const classes = opts.classes ?? []
  return {
    id: opts.id,
    tagName: opts.tagName.toUpperCase(),
    type: opts.type,
    dataset: opts.dataset ?? {},
    autofocus: opts.autofocus,
    hasAttribute: (name: string) => name === 'autofocus' && Boolean(opts.autofocus),
    matches: (selector: string) =>
      classes.some((cls) => selector.split(',').some((part) => part.trim() === `.${cls}`)),
  }
}

describe('modalKeyboard pure Enter / IME / initial-focus rules', () => {
  it('detects IME composition events safely', () => {
    assert.equal(isImeComposingEvent({ isComposing: true, keyCode: 13 }), true)
    assert.equal(isImeComposingEvent({ isComposing: false, keyCode: 229 }), true)
    assert.equal(isImeComposingEvent({ isComposing: false, keyCode: 13 }), false)
  })

  it('triggers confirm on plain Enter for enabled non-interactive targets', () => {
    assert.equal(evaluateModalEnterDecision(makeBaseEnterInput()), true)
  })

  it('does not trigger when disabled, prevented, composing, or using Shift/Alt', () => {
    assert.equal(evaluateModalEnterDecision(makeBaseEnterInput({ confirmDisabled: true })), false)
    assert.equal(evaluateModalEnterDecision(makeBaseEnterInput({ defaultPrevented: true })), false)
    assert.equal(evaluateModalEnterDecision(makeBaseEnterInput({ isComposing: true })), false)
    assert.equal(evaluateModalEnterDecision(makeBaseEnterInput({ keyCode: 229 })), false)
    assert.equal(evaluateModalEnterDecision(makeBaseEnterInput({ shiftKey: true })), false)
    assert.equal(evaluateModalEnterDecision(makeBaseEnterInput({ altKey: true })), false)
    assert.equal(evaluateModalEnterDecision(makeBaseEnterInput({ modalEnterMode: 'ignore' })), false)
  })

  it('preserves multiline newlines on plain Enter but submits on Ctrl/Cmd+Enter', () => {
    assert.equal(
      evaluateModalEnterDecision(makeBaseEnterInput({ isMultilineTextTarget: true })),
      false,
    )
    assert.equal(
      evaluateModalEnterDecision(makeBaseEnterInput({ isMultilineTextTarget: true, ctrlKey: true })),
      true,
    )
    assert.equal(
      evaluateModalEnterDecision(makeBaseEnterInput({ isMultilineTextTarget: true, metaKey: true })),
      true,
    )
    assert.equal(
      evaluateModalEnterDecision(
        makeBaseEnterInput({ isMultilineTextTarget: true, ctrlKey: true, isCtrlEnterIgnoredTarget: true }),
      ),
      false,
    )
  })

  it('does not hijack Enter on focused buttons/links, search inputs, or native form submit inputs', () => {
    assert.equal(
      evaluateModalEnterDecision(makeBaseEnterInput({ isInteractiveControlTarget: true })),
      false,
    )
    assert.equal(
      evaluateModalEnterDecision(makeBaseEnterInput({ isEnterIgnoredTarget: true })),
      false,
    )
    assert.equal(
      evaluateModalEnterDecision(makeBaseEnterInput({ isNativeFormSubmitInput: true })),
      false,
    )
  })

  it('avoids landing initial focus on a header Close (X) button', () => {
    const dialog = makeFakeEl({ id: 'dialog', tagName: 'SECTION' })
    const closeBtn = makeFakeEl({ id: 'close', tagName: 'BUTTON', dataset: { modalClose: 'true' } })
    const cancelBtn = makeFakeEl({ id: 'cancel', tagName: 'BUTTON' })
    const confirmBtn = makeFakeEl({ id: 'confirm', tagName: 'BUTTON', dataset: { modalConfirm: 'true' } })

    const target = getPreferredInitialFocusTarget(
      dialog as unknown as HTMLElement,
      [closeBtn, cancelBtn, confirmBtn] as unknown as HTMLElement[],
    )
    assert.equal((target as unknown as FakeEl).id, 'dialog')
  })

  it('prefers autofocus or first editable input over buttons when opening form modals', () => {
    const dialog = makeFakeEl({ id: 'dialog', tagName: 'DIV' })
    const closeBtn = makeFakeEl({ id: 'close', tagName: 'BUTTON', dataset: { modalClose: 'true' } })
    const nameInput = makeFakeEl({ id: 'name', tagName: 'INPUT', type: 'text' })
    const autoInput = makeFakeEl({ id: 'code', tagName: 'INPUT', type: 'text', autofocus: true })

    const editable = getPreferredInitialFocusTarget(
      dialog as unknown as HTMLElement,
      [closeBtn, nameInput] as unknown as HTMLElement[],
    )
    assert.equal((editable as unknown as FakeEl).id, 'name')

    const focused = getPreferredInitialFocusTarget(
      dialog as unknown as HTMLElement,
      [closeBtn, nameInput, autoInput] as unknown as HTMLElement[],
    )
    assert.equal((focused as unknown as FakeEl).id, 'code')
  })
})
