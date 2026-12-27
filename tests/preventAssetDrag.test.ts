import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  PROTECTED_CHAT_ASSET_SELECTOR,
  handlePreventAssetDragStart,
  isProtectedChatAssetTarget,
} from '../src/utils/preventAssetDrag.ts'

function fakeTarget(matchedSelectors: string[]) {
  return {
    closest(selector: string) {
      const tokens = selector.split(',').map((s) => s.trim())
      return tokens.some((token) => matchedSelectors.includes(token)) ? {} : null
    },
  }
}

describe('preventAssetDrag utilities', () => {
  it('blocks dragging images, videos, links, and file cards', () => {
    for (const sel of ['img', 'video', 'a', '.message-image-link', '.message-file-link', '.attachment-download-button']) {
      assert.ok(PROTECTED_CHAT_ASSET_SELECTOR.includes(sel))
      assert.equal(isProtectedChatAssetTarget(fakeTarget([sel])), true)

      let prevented = false
      let stopped = false
      handlePreventAssetDragStart({
        target: fakeTarget([sel]) as unknown as EventTarget,
        preventDefault() {
          prevented = true
        },
        stopPropagation() {
          stopped = true
        },
      })
      assert.equal(prevented, true)
      assert.equal(stopped, true)
    }
  })

  it('does not block regular text selection or inputs', () => {
    assert.equal(isProtectedChatAssetTarget(fakeTarget([])), false)
    assert.equal(isProtectedChatAssetTarget(null), false)

    let prevented = false
    handlePreventAssetDragStart({
      target: fakeTarget([]) as unknown as EventTarget,
      preventDefault() {
        prevented = true
      },
    })
    assert.equal(prevented, false)
  })
})
