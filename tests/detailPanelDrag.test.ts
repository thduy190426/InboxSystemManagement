import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeDetailDragProgress,
  isWithinLeftDragEdge,
  shouldDismissDetailPanel,
} from '../src/utils/detailPanelDrag.ts'

describe('detailPanelDrag utilities', () => {
  it('detects pointer starts inside the left-edge drag zone', () => {
    assert.equal(isWithinLeftDragEdge(800, 796), true)
    assert.equal(isWithinLeftDragEdge(820, 796), true)
    assert.equal(isWithinLeftDragEdge(860, 796), false)
    assert.equal(isWithinLeftDragEdge(780, 796), false)
  })

  it('clamps horizontal drag distance and computes normalized progress', () => {
    assert.deepEqual(computeDetailDragProgress(-30, 400), {
      clampedOffset: 0,
      progress: 0,
    })
    assert.deepEqual(computeDetailDragProgress(200, 400), {
      clampedOffset: 200,
      progress: 0.5,
    })
    assert.deepEqual(computeDetailDragProgress(520, 400), {
      clampedOffset: 400,
      progress: 1,
    })
  })

  it('dismisses on sufficient drag distance or fast rightward flick and snaps back on short slow drags', () => {
    assert.equal(shouldDismissDetailPanel(120, 400, 350), true)
    assert.equal(shouldDismissDetailPanel(45, 400, 60), true)
    assert.equal(shouldDismissDetailPanel(45, 400, 350), false)
    assert.equal(shouldDismissDetailPanel(-80, 400, 100), false)
  })
})
