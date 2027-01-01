import { formatLocalizedCallDuration, parseCallSummaryText } from './callFormatters.ts'
import { translateSystemMessageText } from './systemMessageFormatters.ts'

export type BubbleEdge = 'left' | 'right'

export type BubbleDockPosition = {
  edge: BubbleEdge
  top: number
}

export type FloatingChatHeadState = {
  bubbleIds: string[]
  activeBubbleId: string | null
  dock: BubbleDockPosition
}

export const MAX_BUBBLES_DESKTOP = 5
export const MAX_BUBBLES_MOBILE = 3
export const BUBBLE_SIZE_DESKTOP = 52
export const BUBBLE_SIZE_MOBILE = 46
export const BUBBLE_GAP = 10
export const EDGE_PADDING = 16
export const TOP_CLEARANCE = 20
export const BOTTOM_CLEARANCE_DESKTOP = 24
export const BOTTOM_CLEARANCE_MOBILE = 88
export const MOBILE_RAIL_BREAKPOINT = 900

const STORAGE_PREFIX = 'tduyy_chat_heads_v1'

export function getBubbleMetrics(viewportWidth: number) {
  const safeWidth = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280
  const isCompact = safeWidth <= MOBILE_RAIL_BREAKPOINT
  return {
    isCompact,
    bubbleSize: safeWidth < 640 ? BUBBLE_SIZE_MOBILE : BUBBLE_SIZE_DESKTOP,
    edgePadding: safeWidth < 640 ? 12 : EDGE_PADDING,
    topClearance: safeWidth < 640 ? 16 : TOP_CLEARANCE,
    bottomClearance: isCompact ? BOTTOM_CLEARANCE_MOBILE : BOTTOM_CLEARANCE_DESKTOP,
    maxBubbles: safeWidth < 768 ? MAX_BUBBLES_MOBILE : MAX_BUBBLES_DESKTOP,
  }
}

export function getMaxBubblesForViewport(viewportWidth: number): number {
  return getBubbleMetrics(viewportWidth).maxBubbles
}

export function estimateDockHeight(bubbleCount: number, viewportWidth: number): number {
  const { bubbleSize, maxBubbles } = getBubbleMetrics(viewportWidth)
  const visibleCount = Math.max(1, Math.min(bubbleCount || 1, maxBubbles))
  const bubblesHeight = visibleCount * bubbleSize + Math.max(0, visibleCount - 1) * BUBBLE_GAP
  const dismissToolbarHeight = bubbleCount > 1 ? 36 : 0
  return bubblesHeight + dismissToolbarHeight
}

export function getDefaultDockPosition(
  viewportWidth: number,
  viewportHeight: number,
  bubbleCount = 1,
): BubbleDockPosition {
  const safeHeight = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800
  const { topClearance, bottomClearance } = getBubbleMetrics(viewportWidth)
  const dockHeight = estimateDockHeight(bubbleCount, viewportWidth)
  const idealTop = safeHeight - bottomClearance - dockHeight
  return {
    edge: 'right',
    top: Math.max(topClearance, Math.round(idealTop)),
  }
}

export function clampDockPosition(
  pos: BubbleDockPosition,
  viewportWidth: number,
  viewportHeight: number,
  bubbleCount = 1,
): BubbleDockPosition {
  const safeHeight = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800
  const { topClearance, bottomClearance } = getBubbleMetrics(viewportWidth)
  const dockHeight = estimateDockHeight(bubbleCount, viewportWidth)
  const maxTop = Math.max(topClearance, safeHeight - bottomClearance - dockHeight)
  const rawTop = Number.isFinite(pos?.top) ? pos.top : maxTop
  const clampedTop = Math.min(maxTop, Math.max(topClearance, Math.round(rawTop)))
  const edge: BubbleEdge = pos?.edge === 'left' ? 'left' : 'right'
  return {
    edge,
    top: clampedTop,
  }
}

export function clampLiveDragPosition(
  left: number,
  top: number,
  viewportWidth: number,
  viewportHeight: number,
  bubbleCount = 1,
): { left: number; top: number } {
  const safeWidth = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280
  const safeHeight = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800
  const { bubbleSize } = getBubbleMetrics(safeWidth)
  const dockHeight = estimateDockHeight(bubbleCount, safeWidth)
  const minPad = 8
  const maxLeft = Math.max(minPad, safeWidth - bubbleSize - minPad)
  const maxTop = Math.max(minPad, safeHeight - dockHeight - minPad)
  return {
    left: Math.min(maxLeft, Math.max(minPad, Math.round(Number.isFinite(left) ? left : maxLeft))),
    top: Math.min(maxTop, Math.max(minPad, Math.round(Number.isFinite(top) ? top : maxTop))),
  }
}

export function resolveDockFromDragEnd(
  pointerCenterX: number,
  nextTop: number,
  viewportWidth: number,
  viewportHeight: number,
  bubbleCount = 1,
): BubbleDockPosition {
  const safeWidth = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280
  const edge: BubbleEdge = pointerCenterX < safeWidth / 2 ? 'left' : 'right'
  return clampDockPosition({ edge, top: nextTop }, safeWidth, viewportHeight, bubbleCount)
}

export function isWithinDismissDropZone(
  clientX: number,
  clientY: number,
  viewportWidth: number,
  viewportHeight: number,
): boolean {
  const safeWidth = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280
  const safeHeight = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800
  const { bottomClearance } = getBubbleMetrics(safeWidth)
  const targetCenterX = safeWidth / 2
  const targetCenterY = safeHeight - bottomClearance - 26
  const dx = clientX - targetCenterX
  const dy = clientY - targetCenterY
  return dx * dx + dy * dy <= 52 * 52
}

export function addOrFocusBubble(
  state: FloatingChatHeadState,
  conversationId: string,
  options: { openPopup?: boolean; maxBubbles?: number } = {},
): FloatingChatHeadState {
  if (!conversationId) return state
  const rawMax = options.maxBubbles ?? MAX_BUBBLES_DESKTOP
  if (rawMax <= 0) {
    return {
      ...state,
      bubbleIds: [],
      activeBubbleId: null,
    }
  }
  const maxBubbles = Math.max(1, rawMax)
  const deduped = [conversationId, ...state.bubbleIds.filter((id) => id !== conversationId)]
  const bubbleIds = deduped.slice(0, maxBubbles)
  let activeBubbleId = state.activeBubbleId
  if (options.openPopup) {
    activeBubbleId = conversationId
  } else if (activeBubbleId && !bubbleIds.includes(activeBubbleId)) {
    activeBubbleId = null
  }
  return {
    ...state,
    bubbleIds,
    activeBubbleId,
  }
}

export function removeBubble(
  state: FloatingChatHeadState,
  conversationId: string,
): FloatingChatHeadState {
  if (!conversationId) return state
  const bubbleIds = state.bubbleIds.filter((id) => id !== conversationId)
  const activeBubbleId = state.activeBubbleId === conversationId ? null : state.activeBubbleId
  return {
    ...state,
    bubbleIds,
    activeBubbleId,
  }
}

export function toggleBubblePopup(
  state: FloatingChatHeadState,
  conversationId: string,
  maxBubbles = MAX_BUBBLES_DESKTOP,
): FloatingChatHeadState {
  if (!conversationId) return state
  if (state.activeBubbleId === conversationId) {
    return {
      ...state,
      activeBubbleId: null,
    }
  }
  return addOrFocusBubble(state, conversationId, { openPopup: true, maxBubbles })
}

export function reconcileBubblesWithConversations(
  state: FloatingChatHeadState,
  conversations: Array<{ id: string; archived?: boolean }>,
  maxBubbles = MAX_BUBBLES_DESKTOP,
): FloatingChatHeadState {
  const validIds = new Set(
    conversations
      .filter((conversation) => Boolean(conversation?.id) && !conversation.archived)
      .map((conversation) => String(conversation.id)),
  )
  const safeMax = Math.max(0, maxBubbles)
  const bubbleIds =
    safeMax === 0
      ? []
      : state.bubbleIds
          .filter((id) => validIds.has(id))
          .slice(0, safeMax)
  const activeBubbleId =
    state.activeBubbleId && bubbleIds.includes(state.activeBubbleId)
      ? state.activeBubbleId
      : null

  if (
    bubbleIds.length === state.bubbleIds.length &&
    bubbleIds.every((id, index) => id === state.bubbleIds[index]) &&
    activeBubbleId === state.activeBubbleId
  ) {
    return state
  }

  return {
    ...state,
    bubbleIds,
    activeBubbleId,
  }
}

export function shouldAutoOpenChatHead(params: {
  conversation?: {
    id: string
    archived?: boolean
    blocked?: boolean
    restricted?: boolean
    messageRequestStatus?: string
    muted?: boolean
    mutedUntil?: string | null
  } | null
  activeView: string
  activeConversationId: string
  autoOpenEnabled: boolean
  doNotDisturb: boolean
}): boolean {
  const { conversation, activeView, activeConversationId, autoOpenEnabled, doNotDisturb } = params
  if (!autoOpenEnabled || doNotDisturb || !conversation?.id) {
    return false
  }
  if (activeView === 'chat' && activeConversationId === conversation.id) {
    return false
  }
  if (
    conversation.archived ||
    conversation.blocked ||
    conversation.restricted ||
    conversation.messageRequestStatus === 'pending'
  ) {
    return false
  }
  if (conversation.muted) {
    if (!conversation.mutedUntil) return false
    const untilMs = new Date(conversation.mutedUntil).getTime()
    if (!Number.isNaN(untilMs) && untilMs > Date.now()) {
      return false
    }
  }
  return true
}

function getStorageKey(accountId?: string | number | null): string {
  return `${STORAGE_PREFIX}:${accountId ? String(accountId) : 'anon'}`
}

export function loadFloatingChatHeadsState(
  accountId?: string | number | null,
  viewport: { width: number; height: number } = {
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  },
): FloatingChatHeadState {
  const fallbackDock = getDefaultDockPosition(viewport.width, viewport.height, 1)
  const fallback: FloatingChatHeadState = {
    bubbleIds: [],
    activeBubbleId: null,
    dock: fallbackDock,
  }

  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return fallback
  }

  try {
    const raw = window.localStorage.getItem(getStorageKey(accountId))
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<FloatingChatHeadState>
    const { maxBubbles } = getBubbleMetrics(viewport.width)
    const bubbleIds = Array.isArray(parsed.bubbleIds)
      ? Array.from(
          new Set(
            parsed.bubbleIds
              .filter((item): item is string => typeof item === 'string' && item.trim().length > 0),
          ),
        ).slice(0, maxBubbles)
      : []
    const activeBubbleId =
      typeof parsed.activeBubbleId === 'string' && bubbleIds.includes(parsed.activeBubbleId)
        ? parsed.activeBubbleId
        : null
    const dock = clampDockPosition(
      {
        edge: parsed.dock?.edge === 'left' ? 'left' : 'right',
        top: typeof parsed.dock?.top === 'number' ? parsed.dock.top : fallbackDock.top,
      },
      viewport.width,
      viewport.height,
      Math.max(1, bubbleIds.length),
    )

    return {
      bubbleIds,
      activeBubbleId,
      dock,
    }
  } catch {
    return fallback
  }
}

export function formatMiniChatSystemOrCallText(
  rawText: string,
  translatePanel: (key: string, options?: Record<string, unknown>) => string,
  options: { localeLanguage?: string; actorName?: string | null } = {},
): { text: string; isCall: boolean } {
  const normalized = String(rawText || '').replace(/\s+/g, ' ').trim()
  if (!normalized) return { text: '', isCall: false }

  const isEnglish = (options.localeLanguage || 'vi').startsWith('en')
  const parsedCall = parseCallSummaryText(normalized)
  if (parsedCall) {
    if (parsedCall.status === 'ended' && parsedCall.durationRaw) {
      return {
        isCall: true,
        text: translatePanel('inboxCallEndedDuration', {
          duration: formatLocalizedCallDuration(parsedCall.durationRaw, isEnglish),
          defaultValue: isEnglish
            ? `Call ended · ${formatLocalizedCallDuration(parsedCall.durationRaw, true)}`
            : `Cuộc gọi đã kết thúc · ${formatLocalizedCallDuration(parsedCall.durationRaw, false)}`,
        }),
      }
    }
    if (parsedCall.status === 'ongoing' && parsedCall.durationRaw) {
      return {
        isCall: true,
        text: translatePanel('inboxCallOngoingDuration', {
          duration: formatLocalizedCallDuration(parsedCall.durationRaw, isEnglish),
          defaultValue: isEnglish
            ? `Call in progress · ${formatLocalizedCallDuration(parsedCall.durationRaw, true)}`
            : `Đang trong cuộc gọi · ${formatLocalizedCallDuration(parsedCall.durationRaw, false)}`,
        }),
      }
    }
    if (parsedCall.status === 'missed') {
      return {
        isCall: true,
        text: /^Cuộc gọi nhỡ!?$/i.test(normalized)
          ? translatePanel('inboxMissedCall', { defaultValue: isEnglish ? 'Missed call' : 'Cuộc gọi nhỡ' })
          : translatePanel('inboxCallNoAnswer', { defaultValue: isEnglish ? 'Call: No answer' : 'Cuộc gọi: Không trả lời' }),
      }
    }
    if (parsedCall.status === 'canceled') {
      return {
        isCall: true,
        text: translatePanel('inboxCallCanceled', { defaultValue: isEnglish ? 'Call: Canceled' : 'Cuộc gọi: Đã hủy' }),
      }
    }
    if (parsedCall.status === 'declined') {
      return {
        isCall: true,
        text: translatePanel('inboxDeclined', { defaultValue: isEnglish ? 'Call: Declined' : 'Cuộc gọi: Đã từ chối' }),
      }
    }
  }

  const translatedSystem = translateSystemMessageText(normalized, translatePanel, options.actorName)
  if (translatedSystem) {
    return { text: translatedSystem.replace(/!+$/, ''), isCall: false }
  }

  return { text: normalized.replace(/!+$/, ''), isCall: false }
}

export function saveFloatingChatHeadsState(
  accountId: string | number | null | undefined,
  state: FloatingChatHeadState,
): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return
  }
  try {
    window.localStorage.setItem(getStorageKey(accountId), JSON.stringify(state))
  } catch {
    // Ignore storage quota / restricted context errors
  }
}
