import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  addOrFocusBubble,
  clampDockPosition,
  clampLiveDragPosition,
  formatMiniChatSystemOrCallText,
  getDefaultDockPosition,
  getMaxBubblesForViewport,
  isWithinDismissDropZone,
  loadFloatingChatHeadsState,
  reconcileBubblesWithConversations,
  removeBubble,
  resolveDockFromDragEnd,
  saveFloatingChatHeadsState,
  shouldAutoOpenChatHead,
  toggleBubblePopup,
  type FloatingChatHeadState,
} from '../src/utils/floatingChatHeads.ts'

describe('floatingChatHeads utilities', () => {
  it('enforces viewport-aware bubble caps and LRU eviction', () => {
    assert.equal(getMaxBubblesForViewport(1440), 5)
    assert.equal(getMaxBubblesForViewport(375), 3)

    let state: FloatingChatHeadState = {
      bubbleIds: [],
      activeBubbleId: null,
      dock: getDefaultDockPosition(1440, 900, 1),
    }

    for (const id of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) {
      state = addOrFocusBubble(state, id, { openPopup: false, maxBubbles: 5 })
    }

    assert.deepEqual(state.bubbleIds, ['c6', 'c5', 'c4', 'c3', 'c2'])

    // Focusing an existing bubble promotes it to front without evicting
    state = addOrFocusBubble(state, 'c3', { openPopup: true, maxBubbles: 5 })
    assert.deepEqual(state.bubbleIds, ['c3', 'c6', 'c5', 'c4', 'c2'])
    assert.equal(state.activeBubbleId, 'c3')

    // Zero cap clears all bubbles and blocks opening (e.g. Free tier on mobile)
    const blocked = addOrFocusBubble(state, 'c9', { openPopup: true, maxBubbles: 0 })
    assert.deepEqual(blocked.bubbleIds, [])
    assert.equal(blocked.activeBubbleId, null)

    const reconciledZero = reconcileBubblesWithConversations(
      state,
      [{ id: 'c3' }, { id: 'c6' }],
      0,
    )
    assert.deepEqual(reconciledZero.bubbleIds, [])
    assert.equal(reconciledZero.activeBubbleId, null)
  })

  it('toggles mini chat popup open/close and removes cleanly', () => {
    const base: FloatingChatHeadState = {
      bubbleIds: ['c1', 'c2'],
      activeBubbleId: 'c1',
      dock: { edge: 'right', top: 400 },
    }

    const collapsed = toggleBubblePopup(base, 'c1')
    assert.equal(collapsed.activeBubbleId, null)

    const switched = toggleBubblePopup(collapsed, 'c2')
    assert.equal(switched.activeBubbleId, 'c2')
    assert.deepEqual(switched.bubbleIds, ['c2', 'c1'])

    const removed = removeBubble(switched, 'c2')
    assert.equal(removed.activeBubbleId, null)
    assert.deepEqual(removed.bubbleIds, ['c1'])
  })

  it('clamps dock positions above mobile nav-rail clearance and snaps to nearest edge', () => {
    const mobileClamped = clampDockPosition({ edge: 'right', top: 900 }, 375, 667, 2)
    assert.ok(mobileClamped.top <= 667 - 88 - (2 * 46 + 10))
    assert.ok(mobileClamped.top >= 16)

    const snappedLeft = resolveDockFromDragEnd(120, 240, 1280, 800, 1)
    assert.equal(snappedLeft.edge, 'left')
    assert.equal(snappedLeft.top, 240)

    const snappedRight = resolveDockFromDragEnd(960, 240, 1280, 800, 1)
    assert.equal(snappedRight.edge, 'right')

    // Bottom-center dismiss target hit detection on mobile & desktop
    assert.equal(isWithinDismissDropZone(640, 800 - 24 - 26, 1280, 800), true)
    assert.equal(isWithinDismissDropZone(100, 100, 1280, 800), false)
  })

  it('reconciles removed or archived conversations out of bubble list', () => {
    const state: FloatingChatHeadState = {
      bubbleIds: ['c1', 'c2', 'c3'],
      activeBubbleId: 'c2',
      dock: { edge: 'right', top: 300 },
    }

    const next = reconcileBubblesWithConversations(state, [
      { id: 'c1', archived: false },
      { id: 'c2', archived: true },
    ])
    assert.deepEqual(next.bubbleIds, ['c1'])
    assert.equal(next.activeBubbleId, null)
  })

  it('guards auto-open behavior against active chat, muted, pending, blocked, archived, or DND', () => {
    const normalConv = { id: 'c1', archived: false, blocked: false, restricted: false, muted: false }

    assert.equal(
      shouldAutoOpenChatHead({
        conversation: normalConv,
        activeView: 'contacts',
        activeConversationId: 'c1',
        autoOpenEnabled: true,
        doNotDisturb: false,
      }),
      true,
    )

    assert.equal(
      shouldAutoOpenChatHead({
        conversation: normalConv,
        activeView: 'chat',
        activeConversationId: 'c1',
        autoOpenEnabled: true,
        doNotDisturb: false,
      }),
      false,
    )

    assert.equal(
      shouldAutoOpenChatHead({
        conversation: { id: 'c2', messageRequestStatus: 'pending' },
        activeView: 'chat',
        activeConversationId: 'c1',
        autoOpenEnabled: true,
        doNotDisturb: false,
      }),
      false,
    )

    assert.equal(
      shouldAutoOpenChatHead({
        conversation: { id: 'c3', muted: true },
        activeView: 'chat',
        activeConversationId: 'c1',
        autoOpenEnabled: true,
        doNotDisturb: false,
      }),
      false,
    )

    assert.equal(
      shouldAutoOpenChatHead({
        conversation: normalConv,
        activeView: 'contacts',
        activeConversationId: 'c2',
        autoOpenEnabled: false,
        doNotDisturb: false,
      }),
      false,
    )

    assert.equal(
      shouldAutoOpenChatHead({
        conversation: { id: 'c4', blocked: true },
        activeView: 'contacts',
        activeConversationId: 'c1',
        autoOpenEnabled: true,
        doNotDisturb: false,
      }),
      false,
    )

    assert.equal(
      shouldAutoOpenChatHead({
        conversation: { id: 'c5', restricted: true },
        activeView: 'contacts',
        activeConversationId: 'c1',
        autoOpenEnabled: true,
        doNotDisturb: false,
      }),
      false,
    )

    assert.equal(
      shouldAutoOpenChatHead({
        conversation: { id: 'c6', archived: true },
        activeView: 'contacts',
        activeConversationId: 'c1',
        autoOpenEnabled: true,
        doNotDisturb: false,
      }),
      false,
    )

    assert.equal(
      shouldAutoOpenChatHead({
        conversation: normalConv,
        activeView: 'contacts',
        activeConversationId: 'c2',
        autoOpenEnabled: true,
        doNotDisturb: true,
      }),
      false,
    )

    const futureMutedUntil = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    assert.equal(
      shouldAutoOpenChatHead({
        conversation: { id: 'c7', muted: true, mutedUntil: futureMutedUntil },
        activeView: 'contacts',
        activeConversationId: 'c1',
        autoOpenEnabled: true,
        doNotDisturb: false,
      }),
      false,
    )

    const expiredMutedUntil = new Date(Date.now() - 60 * 1000).toISOString()
    assert.equal(
      shouldAutoOpenChatHead({
        conversation: { id: 'c8', muted: true, mutedUntil: expiredMutedUntil },
        activeView: 'contacts',
        activeConversationId: 'c1',
        autoOpenEnabled: true,
        doNotDisturb: false,
      }),
      true,
    )
  })

  it('isolates persisted bubble state per account in localStorage', () => {
    const store = new Map<string, string>()
    const originalWindow = (globalThis as any).window
    ;(globalThis as any).window = {
      innerWidth: 1280,
      innerHeight: 800,
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, val: string) => {
          store.set(key, val)
        },
      },
    }

    try {
      const stateA: FloatingChatHeadState = {
        bubbleIds: ['conv-a1'],
        activeBubbleId: 'conv-a1',
        dock: { edge: 'left', top: 200 },
      }
      const stateB: FloatingChatHeadState = {
        bubbleIds: ['conv-b1', 'conv-b2'],
        activeBubbleId: null,
        dock: { edge: 'right', top: 450 },
      }

      saveFloatingChatHeadsState('user-A', stateA)
      saveFloatingChatHeadsState('user-B', stateB)

      const loadedA = loadFloatingChatHeadsState('user-A', { width: 1280, height: 800 })
      const loadedB = loadFloatingChatHeadsState('user-B', { width: 1280, height: 800 })

      assert.deepEqual(loadedA.bubbleIds, ['conv-a1'])
      assert.equal(loadedA.activeBubbleId, 'conv-a1')
      assert.equal(loadedA.dock.edge, 'left')

      assert.deepEqual(loadedB.bubbleIds, ['conv-b1', 'conv-b2'])
      assert.equal(loadedB.activeBubbleId, null)
      assert.equal(loadedB.dock.edge, 'right')
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as any).window
      } else {
        ;(globalThis as any).window = originalWindow
      }
    }
  })

  it('clamps live drag coordinates inside viewport bounds and formats mini-chat call/system text', () => {
    const clampedMin = clampLiveDragPosition(-50, -30, 1280, 800, 1)
    assert.deepEqual(clampedMin, { left: 8, top: 8 })

    const clampedMax = clampLiveDragPosition(2000, 1200, 1280, 800, 1)
    assert.equal(clampedMax.left, 1280 - 52 - 8)
    assert.equal(clampedMax.top, 800 - 52 - 8)

    const panelDict: Record<string, string> = {
      inboxCallCanceled: 'Cuộc gọi: Đã hủy',
      inboxMissedCall: 'Cuộc gọi nhỡ',
      inboxDeclined: 'Đã từ chối',
    }
    const translatePanel = (key: string, opts?: Record<string, unknown>) =>
      panelDict[key] ?? String(opts?.defaultValue ?? key)

    const canceled = formatMiniChatSystemOrCallText('Cuộc gọi thoại: Đã hủy!', translatePanel, {
      localeLanguage: 'vi',
    })
    assert.equal(canceled.isCall, true)
    assert.equal(canceled.text, 'Cuộc gọi: Đã hủy')

    const strippedSystem = formatMiniChatSystemOrCallText('Đã ghim một tin nhắn!', translatePanel, {
      localeLanguage: 'vi',
    })
    assert.equal(strippedSystem.isCall, false)
    assert.ok(!strippedSystem.text.endsWith('!'))
  })
})
