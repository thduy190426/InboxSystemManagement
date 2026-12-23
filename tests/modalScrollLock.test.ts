import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  canElementConsumeScroll,
  isOverlayLockTarget,
  isScrollableOverflow,
  shouldPreventModalScrollKey,
} from '../src/utils/modalScrollLock.ts'

describe('modalScrollLock helpers', () => {
  it('recognizes modal dialogs and dropdown menus/listboxes as lock targets', () => {
    assert.equal(isOverlayLockTarget({ ariaModal: 'true', role: 'dialog' }), true)
    assert.equal(isOverlayLockTarget({ ariaModal: null, role: 'menu' }), true)
    assert.equal(isOverlayLockTarget({ ariaModal: null, role: 'listbox' }), true)
    assert.equal(isOverlayLockTarget({ ariaModal: 'false', role: 'dialog' }), false)
    assert.equal(isOverlayLockTarget({ ariaModal: null, role: 'region' }), false)
  })

  it('detects scrollable overflow values', () => {
    assert.equal(isScrollableOverflow('auto'), true)
    assert.equal(isScrollableOverflow('scroll'), true)
    assert.equal(isScrollableOverflow('overlay'), true)
    assert.equal(isScrollableOverflow('hidden'), false)
    assert.equal(isScrollableOverflow('visible'), false)
  })

  it('allows scrolling inside a modal container until hitting boundaries', () => {
    const mid = {
      overflowY: 'auto',
      overflowX: 'hidden',
      scrollTop: 50,
      clientHeight: 200,
      scrollHeight: 500,
      scrollLeft: 0,
      clientWidth: 300,
      scrollWidth: 300,
    }
    assert.equal(canElementConsumeScroll(mid, 0, 20), true)
    assert.equal(canElementConsumeScroll(mid, 0, -20), true)

    const atTop = { ...mid, scrollTop: 0 }
    assert.equal(canElementConsumeScroll(atTop, 0, -20), false)
    assert.equal(canElementConsumeScroll(atTop, 0, 20), true)

    const atBottom = { ...mid, scrollTop: 300 }
    assert.equal(canElementConsumeScroll(atBottom, 0, 20), false)
    assert.equal(canElementConsumeScroll(atBottom, 0, -20), true)

    const nonScrollable = { ...mid, scrollHeight: 200, scrollTop: 0 }
    assert.equal(canElementConsumeScroll(nonScrollable, 0, 20), false)
  })

  it('blocks background scroll keys while preserving editable and button interactions', () => {
    assert.equal(
      shouldPreventModalScrollKey('ArrowDown', {
        tagName: 'DIV',
        insideActiveDialog: false,
        insideScrollableDialogRegion: false,
      }),
      true,
    )
    assert.equal(
      shouldPreventModalScrollKey('Space', {
        tagName: 'TEXTAREA',
        insideActiveDialog: true,
        insideScrollableDialogRegion: false,
      }),
      false,
    )
    assert.equal(
      shouldPreventModalScrollKey('Space', {
        tagName: 'BUTTON',
        insideActiveDialog: true,
        insideScrollableDialogRegion: false,
      }),
      false,
    )
    assert.equal(
      shouldPreventModalScrollKey('PageDown', {
        tagName: 'DIV',
        insideActiveDialog: true,
        insideScrollableDialogRegion: true,
      }),
      false,
    )
    assert.equal(
      shouldPreventModalScrollKey('Enter', {
        tagName: 'DIV',
        insideActiveDialog: false,
        insideScrollableDialogRegion: false,
      }),
      false,
    )
  })
})
