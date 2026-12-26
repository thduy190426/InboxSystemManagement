import { useCallback, useEffect, useRef, useState } from 'react'
import type { Conversation } from '../../types'
import {
  addOrFocusBubble,
  clampDockPosition,
  getMaxBubblesForViewport,
  loadFloatingChatHeadsState,
  reconcileBubblesWithConversations,
  removeBubble,
  saveFloatingChatHeadsState,
  shouldAutoOpenChatHead,
  toggleBubblePopup,
  type BubbleDockPosition,
  type FloatingChatHeadState,
} from '../../utils/floatingChatHeads'
import {
  getNotificationPrefs,
  subscribeNotificationPrefs,
} from '../../services/storage/notificationPrefs'
import { fetchClientState, patchClientState, type ClientStatePayload } from '../../services/api/clientStateApi'
import { getRealtimeSocket } from '../../services/realtime/realtime'

type UseFloatingChatHeadsProps = {
  accountId?: string | number | null
  conversations: Conversation[]
  isConversationsReady: boolean
  activeView: string
  activeId: string
  maxBubblesDesktop?: number
  maxBubblesMobile?: number
  ensureConversationMessagesLoaded: (conversationId: string, options?: { force?: boolean }) => Promise<void> | void
  markConversationReadDeduped: (conversationId: string) => Promise<void> | void
}

function resolveTierMaxBubbles(viewportWidth: number, desktopCap?: number, mobileCap?: number): number {
  const baseCap = getMaxBubblesForViewport(viewportWidth)
  if (viewportWidth < 768) {
    return typeof mobileCap === 'number' && mobileCap >= 0 ? Math.min(baseCap, mobileCap) : baseCap
  }
  return typeof desktopCap === 'number' && desktopCap >= 0 ? Math.min(baseCap, desktopCap) : baseCap
}

export function useFloatingChatHeads({
  accountId,
  conversations,
  isConversationsReady,
  activeView,
  activeId,
  maxBubblesDesktop,
  maxBubblesMobile,
  ensureConversationMessagesLoaded,
  markConversationReadDeduped,
}: UseFloatingChatHeadsProps) {
  const [state, setState] = useState<FloatingChatHeadState>(() => loadFloatingChatHeadsState(accountId))
  const [autoOpenEnabled, setAutoOpenEnabled] = useState<boolean>(
    () => getNotificationPrefs().autoOpenChatHeads,
  )
  const [doNotDisturb, setDoNotDisturb] = useState<boolean>(
    () => getNotificationPrefs().doNotDisturb,
  )

  const stateRef = useRef(state)
  stateRef.current = state

  const activeViewRef = useRef(activeView)
  activeViewRef.current = activeView

  const activeIdRef = useRef(activeId)
  activeIdRef.current = activeId

  const bubbleIdsSetRef = useRef<Set<string>>(new Set(state.bubbleIds))
  bubbleIdsSetRef.current = new Set(state.bubbleIds)

  const activeBubbleIdRef = useRef<string | null>(state.activeBubbleId)
  activeBubbleIdRef.current = state.activeBubbleId

  const conversationsRef = useRef(conversations)
  conversationsRef.current = conversations

  useEffect(() => {
    setState(loadFloatingChatHeadsState(accountId))
  }, [accountId])

  const skipNextRemotePushRef = useRef(true)
  const remoteHydratedRef = useRef(false)
  const syncTimerRef = useRef<number | null>(null)
  const tabUpdateIdRef = useRef(`ch-${Math.random().toString(36).slice(2, 10)}`)

  useEffect(() => {
    if (!accountId) return
    let active = true
    remoteHydratedRef.current = false
    skipNextRemotePushRef.current = true

    const applyRemoteChatHeads = (remote: ClientStatePayload['chatHeads']) => {
      if (!remote) return
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800
      const maxBubbles = resolveTierMaxBubbles(vw, maxBubblesDesktop, maxBubblesMobile)
      skipNextRemotePushRef.current = true
      setState((current) => {
        const nextIds = Array.isArray(remote.bubbleIds) ? remote.bubbleIds.slice(0, maxBubbles) : current.bubbleIds
        const nextDock = remote.dock ? clampDockPosition(remote.dock, vw, vh, Math.max(1, nextIds.length)) : current.dock
        const nextActive = current.activeBubbleId && nextIds.includes(current.activeBubbleId) ? current.activeBubbleId : null
        return { bubbleIds: nextIds, activeBubbleId: nextActive, dock: nextDock }
      })
    }

    void fetchClientState()
      .then((res) => {
        if (!active) return
        if (res?.chatHeads) applyRemoteChatHeads(res.chatHeads)
      })
      .catch(() => {})
      .finally(() => {
        if (active) remoteHydratedRef.current = true
      })

    const socket = getRealtimeSocket()
    const handleClientStateUpdated = (payload: ClientStatePayload) => {
      if (!active || !payload?.chatHeads) return
      if (payload.clientUpdateId && payload.clientUpdateId === tabUpdateIdRef.current) return
      applyRemoteChatHeads(payload.chatHeads)
    }
    socket?.on('user:client-state-updated', handleClientStateUpdated)
    return () => {
      active = false
      socket?.off('user:client-state-updated', handleClientStateUpdated)
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current)
        syncTimerRef.current = null
      }
    }
  }, [accountId, maxBubblesDesktop, maxBubblesMobile])

  useEffect(() => {
    return subscribeNotificationPrefs((prefs) => {
      setAutoOpenEnabled(prefs.autoOpenChatHeads)
      setDoNotDisturb(prefs.doNotDisturb)
    })
  }, [])

  useEffect(() => {
    saveFloatingChatHeadsState(accountId, state)
    if (!accountId || !remoteHydratedRef.current) return
    if (skipNextRemotePushRef.current) {
      skipNextRemotePushRef.current = false
      return
    }
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current)
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null
      void patchClientState({
        chatHeads: { bubbleIds: state.bubbleIds, dock: state.dock },
        clientUpdateId: tabUpdateIdRef.current,
      }).catch(() => {})
    }, 600)
  }, [accountId, state])

  useEffect(() => {
    if (!isConversationsReady) return
    const maxBubbles = resolveTierMaxBubbles(
      typeof window !== 'undefined' ? window.innerWidth : 1280,
      maxBubblesDesktop,
      maxBubblesMobile,
    )
    setState((current) => reconcileBubblesWithConversations(current, conversations, maxBubbles))
  }, [conversations, isConversationsReady, maxBubblesDesktop, maxBubblesMobile])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleResize = () => {
      const maxBubbles = resolveTierMaxBubbles(
        window.innerWidth,
        maxBubblesDesktop,
        maxBubblesMobile,
      )
      setState((current) => {
        const reconciled = reconcileBubblesWithConversations(
          current,
          conversationsRef.current,
          maxBubbles,
        )
        return {
          ...reconciled,
          dock: clampDockPosition(
            reconciled.dock,
            window.innerWidth,
            window.innerHeight,
            Math.max(1, reconciled.bubbleIds.length),
          ),
        }
      })
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [maxBubblesDesktop, maxBubblesMobile])

  const activeBubbleConv = state.activeBubbleId
    ? conversations.find((c) => c.id === state.activeBubbleId)
    : undefined

  useEffect(() => {
    if (!state.activeBubbleId) return
    void ensureConversationMessagesLoaded(state.activeBubbleId)
  }, [state.activeBubbleId, ensureConversationMessagesLoaded])

  useEffect(() => {
    if (!state.activeBubbleId || !activeBubbleConv) return
    if (
      (activeBubbleConv.unread ?? 0) > 0 &&
      !activeBubbleConv.markedUnread &&
      activeBubbleConv.messageRequestStatus !== 'pending'
    ) {
      void markConversationReadDeduped(state.activeBubbleId)
    }
  }, [
    state.activeBubbleId,
    activeBubbleConv?.unread,
    activeBubbleConv?.markedUnread,
    activeBubbleConv?.messageRequestStatus,
    markConversationReadDeduped,
  ])

  const openChatBubble = useCallback(
    (conversationId: string, options: { openPopup?: boolean } = { openPopup: true }) => {
      if (!conversationId) return
      const maxBubbles = resolveTierMaxBubbles(
        typeof window !== 'undefined' ? window.innerWidth : 1280,
        maxBubblesDesktop,
        maxBubblesMobile,
      )
      if (maxBubbles <= 0) {
        setState((current) =>
          current.bubbleIds.length === 0 && current.activeBubbleId === null
            ? current
            : { ...current, bubbleIds: [], activeBubbleId: null },
        )
        return
      }
      setState((current) => addOrFocusBubble(current, conversationId, { ...options, maxBubbles }))
      void ensureConversationMessagesLoaded(conversationId)
    },
    [ensureConversationMessagesLoaded, maxBubblesDesktop, maxBubblesMobile],
  )

  const closeChatBubble = useCallback((conversationId: string) => {
    setState((current) => removeBubble(current, conversationId))
  }, [])

  const closeAllChatBubbles = useCallback(() => {
    setState((current) => ({
      ...current,
      bubbleIds: [],
      activeBubbleId: null,
    }))
  }, [])

  const toggleChatBubble = useCallback(
    (conversationId: string) => {
      const maxBubbles = resolveTierMaxBubbles(
        typeof window !== 'undefined' ? window.innerWidth : 1280,
        maxBubblesDesktop,
        maxBubblesMobile,
      )
      if (maxBubbles <= 0) {
        setState((current) =>
          current.bubbleIds.length === 0 && current.activeBubbleId === null
            ? current
            : { ...current, bubbleIds: [], activeBubbleId: null },
        )
        return
      }
      setState((current) => toggleBubblePopup(current, conversationId, maxBubbles))
      void ensureConversationMessagesLoaded(conversationId)
    },
    [ensureConversationMessagesLoaded, maxBubblesDesktop, maxBubblesMobile],
  )

  const collapseActiveBubblePopup = useCallback(() => {
    setState((current) => (current.activeBubbleId ? { ...current, activeBubbleId: null } : current))
  }, [])

  const setDockPosition = useCallback((nextDock: BubbleDockPosition) => {
    setState((current) => ({
      ...current,
      dock: nextDock,
    }))
  }, [])

  const handleIncomingConversationForBubble = useCallback(
    (conversationId: string, nextConversations: Conversation[]) => {
      const targetConv = nextConversations.find((c) => c.id === conversationId)
      const isCurrentlyActiveChat =
        activeViewRef.current === 'chat' && activeIdRef.current === conversationId
      const isAlreadyBubble = bubbleIdsSetRef.current.has(conversationId)

      if (isAlreadyBubble && !isCurrentlyActiveChat) {
        void ensureConversationMessagesLoaded(conversationId, { force: true })
      }

      if (
        shouldAutoOpenChatHead({
          conversation: targetConv,
          activeView: activeViewRef.current,
          activeConversationId: activeIdRef.current,
          autoOpenEnabled,
          doNotDisturb,
        })
      ) {
        openChatBubble(conversationId, { openPopup: false })
      }
    },
    [autoOpenEnabled, doNotDisturb, ensureConversationMessagesLoaded, openChatBubble],
  )

  return {
    bubbleIds: state.bubbleIds,
    activeBubbleId: state.activeBubbleId,
    dockPosition: state.dock,
    bubbleIdsSetRef,
    activeBubbleIdRef,
    openChatBubble,
    closeChatBubble,
    closeAllChatBubbles,
    toggleChatBubble,
    collapseActiveBubblePopup,
    setDockPosition,
    handleIncomingConversationForBubble,
  }
}
