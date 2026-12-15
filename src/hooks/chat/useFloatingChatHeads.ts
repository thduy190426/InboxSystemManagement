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

type UseFloatingChatHeadsProps = {
  accountId?: string | number | null
  conversations: Conversation[]
  isConversationsReady: boolean
  activeView: string
  activeId: string
  ensureConversationMessagesLoaded: (conversationId: string, options?: { force?: boolean }) => Promise<void> | void
  markConversationReadDeduped: (conversationId: string) => Promise<void> | void
}

export function useFloatingChatHeads({
  accountId,
  conversations,
  isConversationsReady,
  activeView,
  activeId,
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

  useEffect(() => {
    setState(loadFloatingChatHeadsState(accountId))
  }, [accountId])

  useEffect(() => {
    return subscribeNotificationPrefs((prefs) => {
      setAutoOpenEnabled(prefs.autoOpenChatHeads)
      setDoNotDisturb(prefs.doNotDisturb)
    })
  }, [])

  useEffect(() => {
    saveFloatingChatHeadsState(accountId, state)
  }, [accountId, state])

  useEffect(() => {
    if (!isConversationsReady) return
    const maxBubbles = getMaxBubblesForViewport(
      typeof window !== 'undefined' ? window.innerWidth : 1280,
    )
    setState((current) => reconcileBubblesWithConversations(current, conversations, maxBubbles))
  }, [conversations, isConversationsReady])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleResize = () => {
      setState((current) => ({
        ...current,
        dock: clampDockPosition(
          current.dock,
          window.innerWidth,
          window.innerHeight,
          Math.max(1, current.bubbleIds.length),
        ),
      }))
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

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
      const maxBubbles = getMaxBubblesForViewport(
        typeof window !== 'undefined' ? window.innerWidth : 1280,
      )
      setState((current) => addOrFocusBubble(current, conversationId, { ...options, maxBubbles }))
      void ensureConversationMessagesLoaded(conversationId)
    },
    [ensureConversationMessagesLoaded],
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
      const maxBubbles = getMaxBubblesForViewport(
        typeof window !== 'undefined' ? window.innerWidth : 1280,
      )
      setState((current) => toggleBubblePopup(current, conversationId, maxBubbles))
      void ensureConversationMessagesLoaded(conversationId)
    },
    [ensureConversationMessagesLoaded],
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
