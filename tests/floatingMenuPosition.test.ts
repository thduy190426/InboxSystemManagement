import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  canScrollContainerConsumeDelta,
  computeFloatingMenuPosition,
} from '../src/utils/floatingMenuPosition.ts'

describe('computeFloatingMenuPosition', () => {
  it('places menu below trigger and aligns start for incoming messages when space permits', () => {
    const pos = computeFloatingMenuPosition({
      anchorRect: { top: 120, left: 160, right: 190, bottom: 150, width: 30, height: 30 },
      menuWidth: 200,
      menuHeight: 260,
      viewportWidth: 1280,
      viewportHeight: 800,
      align: 'start',
      gap: 6,
    })

    assert.equal(pos.placement, 'bottom')
    assert.equal(pos.top, 156)
    assert.equal(pos.left, 160)
  })

  it('flips menu above trigger when near the bottom edge of the viewport', () => {
    const pos = computeFloatingMenuPosition({
      anchorRect: { top: 680, left: 900, right: 930, bottom: 710, width: 30, height: 30 },
      menuWidth: 200,
      menuHeight: 280,
      viewportWidth: 1280,
      viewportHeight: 800,
      align: 'end',
      gap: 6,
      margin: 8,
    })

    assert.equal(pos.placement, 'top')
    assert.equal(pos.top, 680 - 6 - 280)
    assert.equal(pos.left, 930 - 200)
  })

  it('clamps horizontal placement inside viewport margins on narrow mobile screens', () => {
    const pos = computeFloatingMenuPosition({
      anchorRect: { top: 200, left: 320, right: 350, bottom: 230, width: 30, height: 30 },
      menuWidth: 240,
      menuHeight: 220,
      viewportWidth: 360,
      viewportHeight: 640,
      align: 'start',
      margin: 8,
    })

    assert.equal(pos.left, 360 - 240 - 8)
    assert.equal(pos.placement, 'bottom')
  })

  it('flips inline reaction picker to opposite side when clipped on left edge', () => {
    const pos = computeFloatingMenuPosition({
      anchorRect: { top: 300, left: 40, right: 70, bottom: 330, width: 30, height: 30 },
      menuWidth: 260,
      menuHeight: 46,
      viewportWidth: 1024,
      viewportHeight: 768,
      side: 'inline-start',
      preferredVertical: 'center',
      gap: 8,
      margin: 8,
    })

    assert.equal(pos.placement, 'inline-end')
    assert.equal(pos.left, 78)
  })

  it('caps maxHeight when viewport is shorter than menu', () => {
    const pos = computeFloatingMenuPosition({
      anchorRect: { top: 140, left: 200, right: 230, bottom: 170, width: 30, height: 30 },
      menuWidth: 200,
      menuHeight: 400,
      viewportWidth: 800,
      viewportHeight: 300,
      margin: 8,
    })

    assert.ok(pos.maxHeight <= 284)
    assert.ok(pos.top >= 8)
  })
})

describe('canScrollContainerConsumeDelta', () => {
  it('returns false for non-overflowing containers', () => {
    assert.equal(
      canScrollContainerConsumeDelta({ scrollTop: 0, scrollHeight: 200, clientHeight: 200 }, 24),
      false,
    )
    assert.equal(
      canScrollContainerConsumeDelta({ scrollTop: 0, scrollHeight: 200, clientHeight: 200 }, -24),
      false,
    )
  })

  it('prevents scroll chaining at top and bottom boundaries', () => {
    assert.equal(
      canScrollContainerConsumeDelta({ scrollTop: 0, scrollHeight: 500, clientHeight: 200 }, -10),
      false,
    )
    assert.equal(
      canScrollContainerConsumeDelta({ scrollTop: 0, scrollHeight: 500, clientHeight: 200 }, 10),
      true,
    )
    assert.equal(
      canScrollContainerConsumeDelta({ scrollTop: 300, scrollHeight: 500, clientHeight: 200 }, 10),
      false,
    )
    assert.equal(
      canScrollContainerConsumeDelta({ scrollTop: 300, scrollHeight: 500, clientHeight: 200 }, -10),
      true,
    )
  })
})
