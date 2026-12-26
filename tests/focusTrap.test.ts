import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { resolveNextTrappedFocus } from '../src/hooks/ui/useFocusTrap.ts'

describe('useFocusTrap pure focus-cycling rules', () => {
  const makeNode = (id: string) => ({ id, focus() {} })

  it('cycles forward from last focusable element back to first', () => {
    const container = makeNode('dialog')
    const a = makeNode('a')
    const b = makeNode('b')
    const c = makeNode('c')

    assert.equal(resolveNextTrappedFocus({ focusables: [a, b, c], activeElement: a, shiftKey: false, container }), b)
    assert.equal(resolveNextTrappedFocus({ focusables: [a, b, c], activeElement: c, shiftKey: false, container }), a)
  })

  it('cycles backward with Shift+Tab from first focusable element to last', () => {
    const container = makeNode('dialog')
    const a = makeNode('a')
    const b = makeNode('b')
    const c = makeNode('c')

    assert.equal(resolveNextTrappedFocus({ focusables: [a, b, c], activeElement: a, shiftKey: true, container }), c)
    assert.equal(resolveNextTrappedFocus({ focusables: [a, b, c], activeElement: c, shiftKey: true, container }), b)
  })

  it('recovers focus into dialog when activeElement is outside or when dialog has no focusables', () => {
    const container = makeNode('dialog')
    const outside = makeNode('outside')
    const a = makeNode('a')
    const b = makeNode('b')

    assert.equal(resolveNextTrappedFocus({ focusables: [a, b], activeElement: outside, shiftKey: false, container }), a)
    assert.equal(resolveNextTrappedFocus({ focusables: [a, b], activeElement: outside, shiftKey: true, container }), b)
    assert.equal(resolveNextTrappedFocus({ focusables: [], activeElement: outside, shiftKey: false, container }), container)
  })
})
