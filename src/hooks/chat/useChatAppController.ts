import { useModerationSettings } from '../../hooks/useModerationSettings'
import { keyManager } from '../../lib/e2ee/KeyManager'
import type { FormEvent } from 'react'
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import type { AuthUser } from '../../services/api/authApi'
import { touchPresence } from '../../services/api/authApi'
import { readAppRouteFromLocation, toAppPath } from '../../services/core/appRoutes'
import {
  getBrowserNotificationPermission,
  registerWebPushSubscription,
  requestBrowserNotificationPermission,
  showBrowserNotification,
  type BrowserNotificationPermission,
} from '../../services/core/browserNotifications'
import {
  getNotificationPrefs,
  subscribeNotificationPrefs,
  updateNotificationPrefs,
} from '../../services/storage/notificationPrefs'
import { acceptFriendRequest, declineFriendRequest, fetchFriends } from '../../services/api/contactApi'
import { createDirectConversation, fetchActiveConversationCall, fetchConversations, fetchConversationCalls, fetchConversationMembers, fetchGroupInvite, fetchGroupJoinRequests, markConversationDelivered, markConversationRead, updateTypingStatus, fetchMessagesPage } from '../../services/api/chatApi'
import { acceptRealtimeCall, startRealtimeCall } from '../../services/realtime/callRealtime'
import { fetchNotifications, fetchNotificationsPage, markAllNotificationsRead, markConversationNotificationsRead, markNotificationRead, deleteNotification, clearAllNotifications } from '../../services/api/notificationApi'
import { disconnectRealtimeSocket, emitTypingStart, emitTypingStop } from '../../services/realtime/realtime'
import { playAlertSound, flashDocumentTitle, playCallRing } from '../../services/core/alertNotifier'
import type { AppNotification, AppView, CallHistoryItem, CallSession, CallType, ContactUser, Conversation, ConversationMember, GroupJoinRequest, Message, TypingUser } from '../../types'
import { useOfflineQueue } from '../../hooks/chat/useOfflineQueue'
import { useChatData } from '../../hooks/chat/useChatData'
import { useGroupManagement } from '../../hooks/chat/useGroupManagement'
import { useConversationActions } from '../../hooks/chat/useConversationActions'
import { useChatMessageActions } from '../../hooks/chat/useChatMessageActions'
import { useChatRealtime } from '../../hooks/chat/useChatRealtime'
import { getQueuedMessagesForUser, isQueueItemFlushing, mergeQueuedMessages, mergeLatestMessages, getInitialSidebarState, getInitialInboxWidth, getInitialCompactLayoutState, MESSAGE_PAGE_LIMIT, CONVERSATION_FILTERS, SIDEBAR_STATE_KEY, INBOX_WIDTH_KEY } from '../../services/core/offlineQueue'
import type { ConfirmDialogState } from '../../components/ui/ConfirmDialog'
import type { ConversationFilter } from '../../components/panels/InboxPanel'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useTutorialStore } from '../../stores/tutorialStore'

type ChatAppProps = {
  currentUser: AuthUser | null
  onAccountDeleted: () => void
  onLogout: () => void
  onUserChange: (user: AuthUser) => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

type MessagePaginationState = {
  hasMore: boolean
  isLoadingOlder: boolean
  nextCursor: string | null
}


function readChatQueryParams() {
  const params = new URLSearchParams(window.location.search)
  const filterParam = params.get('filter') as ConversationFilter | null

  return {
    query: params.get('q')?.trim() ?? '',
    filter: filterParam && CONVERSATION_FILTERS.includes(filterParam) ? filterParam : 'all',
  }
}

function appendChatQueryParams(path: string, params: { query: string; filter: ConversationFilter }) {
  const query = new URLSearchParams()
  const keyword = params.query.trim()

  if (keyword) {
    query.set('q', keyword)
  }

  if (params.filter !== 'all') {
    query.set('filter', params.filter)
  }

  const queryString = query.toString()

  return queryString ? `${path}?${queryString}` : path
}

export function useChatAppController({ currentUser, onLogout }: ChatAppProps) {
  const initialRoute = readAppRouteFromLocation()
  const initialChatQueryParams = readChatQueryParams()
  const { applyModerationToText, isFileBlocked } = useModerationSettings()
  const [activeView, setActiveView] = useState<AppView>(initialRoute.view)
  const [routeProfileId, setRouteProfileId] = useState<string | null>(initialRoute.profileUserId ?? null)
  const [activeId, setActiveId] = useState(initialRoute.conversationId ?? '')
  const [query, setQuery] = useState(initialRoute.view === 'chat' ? initialChatQueryParams.query : '')
  const [conversationFilter, setConversationFilter] = useState<ConversationFilter>(
    initialRoute.view === 'chat' ? initialChatQueryParams.filter : 'all',
  )
  const draftsStorageKey = currentUser?.id
    ? `chat_drafts_by_conversation_${currentUser.id}`
    : 'chat_drafts_by_conversation'
  const [draftsByConversation, setDraftsByConversation] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(draftsStorageKey)
      return saved ? JSON.parse(saved) : {}
    } catch {
      return {}
    }
  })
  useEffect(() => {
    try {
      const saved = localStorage.getItem(draftsStorageKey)
      setDraftsByConversation(saved ? JSON.parse(saved) : {})
    } catch {
      setDraftsByConversation({})
    }
  }, [draftsStorageKey])
  const [replyingByConversation, setReplyingByConversation] = useState<Record<string, Message | null>>({})
  const [unreadAnchorByConversation, setUnreadAnchorByConversation] = useState<Record<string, string>>({})
  const draft = activeId ? draftsByConversation[activeId] ?? '' : ''
  const draftSaveTimerRef = useRef<number | null>(null)
  const latestDraftsRef = useRef(draftsByConversation)
  latestDraftsRef.current = draftsByConversation

  useEffect(() => {
    return () => {
      if (draftSaveTimerRef.current !== null) {
        window.clearTimeout(draftSaveTimerRef.current)
        draftSaveTimerRef.current = null
        try {
          localStorage.setItem(draftsStorageKey, JSON.stringify(latestDraftsRef.current))
        } catch {}
      }
    }
  }, [draftsStorageKey])

  const setDraft = useCallback(
    (next: string | ((prev: string) => string)) => {
      const targetId = activeIdRef.current
      if (!targetId) return
      setDraftsByConversation((current) => {
        const prev = current[targetId] ?? ''
        const value = typeof next === 'function' ? next(prev) : next
        if (value === prev) return current
        const updated = { ...current }
        if (value) {
          updated[targetId] = value
        } else {
          delete updated[targetId]
        }
        latestDraftsRef.current = updated
        if (draftSaveTimerRef.current !== null) {
          window.clearTimeout(draftSaveTimerRef.current)
        }
        draftSaveTimerRef.current = window.setTimeout(() => {
          draftSaveTimerRef.current = null
          try {
            localStorage.setItem(draftsStorageKey, JSON.stringify(latestDraftsRef.current))
          } catch {}
        }, 350)
        return updated
      })
    },
    [draftsStorageKey],
  )
  const replyingTo = activeId ? replyingByConversation[activeId] ?? null : null
  const setReplyingTo = useCallback(
    (next: Message | null | ((prev: Message | null) => Message | null)) => {
      const targetId = activeIdRef.current
      if (!targetId) return
      setReplyingByConversation((current) => {
        const prev = current[targetId] ?? null
        const value = typeof next === 'function' ? next(prev) : next
        return { ...current, [targetId]: value }
      })
    },
    [],
  )
  const [focusedMessageId, setFocusedMessageId] = useState('')

  useEffect(() => {
    keyManager.initializeKeysIfNeeded(currentUser?.id).catch(console.error)
  }, [currentUser?.id])
  const [isSidebarOpen, setIsSidebarOpen] = useState(getInitialSidebarState)
  const [inboxWidth, setInboxWidth] = useState(getInitialInboxWidth)
  const [isResizing, setIsResizing] = useState(false)
  const [isInboxOpen, setIsInboxOpen] = useState(
    () =>
      getInitialCompactLayoutState() &&
      initialRoute.view === 'chat' &&
      !initialRoute.conversationId,
  )
  const [isDetailOpen, setIsDetailOpen] = useState(false)
  const { t } = useTranslation(['chatapp', 'notifications'])

  const {
    conversations,
    isConversationsLoading,
    setConversations,
    archivedConversations,
    setArchivedConversations,
    invalidateArchivedConversations,
    friends,
    setFriends,
    friendRequests,
    setFriendRequests,
    notifications,
    notificationsHasMore,
    isNotificationsLoading,
    isNotificationsError,
    refetchNotifications,
    setNotifications,
    setNotificationsHasMore,
  } = useChatData()

  const isLoading = isConversationsLoading

  const [profileContactToOpen, setProfileContactToOpen] = useState<ContactUser | null>(null)
  const [isProfileClosing, setIsProfileClosing] = useState(false)
  const [browserNotificationPermission, setBrowserNotificationPermission] =
    useState<BrowserNotificationPermission>(() => getBrowserNotificationPermission())
  const [membersByConversation, setMembersByConversation] = useState<Record<string, ConversationMember[]>>({})
  const [groupInviteTokensByConversation, setGroupInviteTokensByConversation] = useState<Record<string, string>>({})
  const [groupJoinRequestsByConversation, setGroupJoinRequestsByConversation] = useState<Record<string, GroupJoinRequest[]>>({})
  const [messagesByConversation, setMessagesByConversation] = useState<Record<string, Message[]>>({})
  const typingStopTimerRef = useRef<number | null>(null)
  const lastSentTypingRef = useRef<{ conversationId: string; isTyping: boolean } | null>(null)
  const lastAutoScrolledConversationIdRef = useRef('')
  const activeIdRef = useRef(activeId)
  const currentUserIdRef = useRef(currentUser?.id ?? '')
  const currentUserNumericIdRef = useRef<number | string | undefined>(currentUser?.userId)
  const lastDeliveredIncomingIdByConvRef = useRef(new Map<string, string>())
  const conversationsRef = useRef<Conversation[]>([])
  const membersByConversationRef = useRef<Record<string, ConversationMember[]>>({})
  const isChatAtBottomRef = useRef(true)
  const pendingReadConversationIdsRef = useRef(new Set<string>())
  const locallyDisbandedConversationIdsRef = useRef(new Set<string>())
  const deliveredSyncKeysRef = useRef(new Set<string>())
  const notifiedNotificationIdsRef = useRef(new Set<string>())
  const hasSeededNotificationsRef = useRef(false)
  const recentBrowserNotificationKeysRef = useRef(new Set<string>())
  const hasSyncedWebPushRef = useRef(false)

  const [isLoadingMoreNotifications, setIsLoadingMoreNotifications] = useState(false)

  useEffect(() => {
    hasSeededNotificationsRef.current = false
    notifiedNotificationIdsRef.current.clear()
    hasSyncedWebPushRef.current = false
  }, [currentUser?.id])

  useEffect(() => {
    if (hasSeededNotificationsRef.current) return
    if (isNotificationsLoading) return
    hasSeededNotificationsRef.current = true
    notifications.forEach((n) => {
      notifiedNotificationIdsRef.current.add(n.id)
    })
  }, [isNotificationsLoading, notifications])

  useEffect(() => {
    activeIdRef.current = activeId
  }, [activeId])

  useEffect(() => {
    if (!('permissions' in navigator) || !navigator.permissions?.query) return
    let mounted = true
    let permStatus: PermissionStatus | null = null
    const syncPermission = () => {
      setBrowserNotificationPermission(getBrowserNotificationPermission())
    }
    navigator.permissions
      .query({ name: 'notifications' as PermissionName })
      .then((status) => {
        if (!mounted) return
        permStatus = status
        status.addEventListener('change', syncPermission)
      })
      .catch(() => undefined)
    return () => {
      mounted = false
      if (permStatus) {
        permStatus.removeEventListener('change', syncPermission)
      }
    }
  }, [])

  useEffect(() => {
    const syncPush = () => {
      const prefs = getNotificationPrefs()
      if (browserNotificationPermission !== 'granted' || !prefs.webPushEnabled) {
        return
      }
      if (hasSyncedWebPushRef.current) return
      hasSyncedWebPushRef.current = true
      registerWebPushSubscription().catch(() => {
        hasSyncedWebPushRef.current = false
      })
    }
    syncPush()
    return subscribeNotificationPrefs((prefs) => {
      if (!prefs.webPushEnabled) {
        hasSyncedWebPushRef.current = false
      } else {
        syncPush()
      }
    })
  }, [browserNotificationPermission])

  useEffect(() => {
    currentUserIdRef.current = currentUser?.id ?? ''
    currentUserNumericIdRef.current = currentUser?.userId
    lastDeliveredIncomingIdByConvRef.current.clear()
  }, [currentUser?.id, currentUser?.userId])

  useEffect(() => {
    conversationsRef.current = conversations
  }, [conversations])

  useEffect(() => {
    membersByConversationRef.current = membersByConversation
  }, [membersByConversation])

  useEffect(() => {
    if (!activeId || lastAutoScrolledConversationIdRef.current === activeId) {
      return
    }

    lastAutoScrolledConversationIdRef.current = activeId
    setShouldAutoScrollToLatest(true)
  }, [activeId])

  const loadConversations = useCallback(async () => {
    setPageErrorMessage('')

    const nextConversations = await fetchConversations()

    setConversations(nextConversations)

    return nextConversations
  }, [])

  const [callHistoryByConversation, setCallHistoryByConversation] = useState<Record<string, CallHistoryItem[]>>({})

  const loadCallHistory = useCallback(async (conversationId: string) => {
    if (!conversationId) {
      return []
    }

    const calls = await fetchConversationCalls(conversationId)
    setCallHistoryByConversation((current) => ({
      ...current,
      [conversationId]: calls,
    }))

    return calls
  }, [])

  const pushToast = useCallback(
    (text: string, tone: 'info' | 'error' = 'error', id?: string) => {
      if (tone === 'error') {
        toast.error(text, id ? { id } : undefined)
      } else {
        toast.success(text, id ? { id } : undefined)
      }
    },
    [],
  )
  const [socketStatus, setSocketStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'disconnected' : 'connected',
  )

  useEffect(() => {
    const handleBrowserOffline = () => setSocketStatus('disconnected')
    const handleBrowserOnline = () => {
      setSocketStatus((current) => (current === 'disconnected' ? 'reconnecting' : current))
    }
    window.addEventListener('offline', handleBrowserOffline)
    window.addEventListener('online', handleBrowserOnline)
    return () => {
      window.removeEventListener('offline', handleBrowserOffline)
      window.removeEventListener('online', handleBrowserOnline)
    }
  }, [])

  useOfflineQueue({
    currentUserId: currentUser?.id,
    socketStatus,
    conversationsRef,
    membersByConversationRef,
    setMessagesByConversation,
    pushToast
  })

  const [messagePaginationByConversation, setMessagePaginationByConversation] = useState<Record<string, MessagePaginationState>>({})
  const [isSending, setIsSending] = useState(false)
  const [isCreatingGroup, setIsCreatingGroup] = useState(false)
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false)
  const [busyMessageId, setBusyMessageId] = useState('')
  const [busyConversationAction, setBusyConversationAction] = useState('')
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [isConfirming, setIsConfirming] = useState(false)
  const [readSyncKey, setReadSyncKey] = useState('')
  const [pageErrorMessage, setPageErrorMessage] = useState('')
  const [typingByConversation, setTypingByConversation] = useState<Record<string, boolean>>({})
  const [typingUsersByConversation, setTypingUsersByConversation] = useState<Record<string, TypingUser[]>>({})
  const [activeCall, setActiveCall] = useState<CallSession | null>(null)
  const [activeConversationCall, setActiveConversationCall] = useState<CallSession | null>(null)
  const activeCallRef = useRef<CallSession | null>(null)
  const isStartingCallRef = useRef(false)
  const [shouldAutoScrollToLatest, setShouldAutoScrollToLatest] = useState(false)

  useEffect(() => {
    activeCallRef.current = activeCall
  }, [activeCall])




  const setErrorMessage = useCallback(
    (message: string) => {
      if (message) {
        pushToast(message)
      }
    },
    [pushToast],
  )

  function getErrorMessage(error: unknown, fallbackMessage: string) {
    return error instanceof Error ? error.message : fallbackMessage
  }

  const canNotifyConversation = useCallback((conversationId: string) => {
    return document.visibilityState === 'hidden' || activeIdRef.current !== conversationId
  }, [])

  const isConversationNotificationSuppressed = useCallback((conversation?: Conversation | null) => {
    if (!conversation) return false
    if (
      conversation.blocked ||
      conversation.restricted ||
      conversation.messageRequestStatus === 'pending'
    ) {
      return true
    }
    if (conversation.muted) {
      if (!conversation.mutedUntil) return true
      const untilMs = new Date(conversation.mutedUntil).getTime()
      if (!Number.isNaN(untilMs) && untilMs > Date.now()) {
        return true
      }
    }
    return false
  }, [])

  const showDedupedBrowserNotification = useCallback(
    (
      key: string,
      title: string,
      payload: { body?: string; url?: string; requireInteraction?: boolean; silent?: boolean } = {},
    ) => {
      const prefs = getNotificationPrefs()
      if (prefs.doNotDisturb) {
        return
      }

      if (recentBrowserNotificationKeysRef.current.has(key)) {
        return
      }

      recentBrowserNotificationKeysRef.current.add(key)
      window.setTimeout(() => {
        recentBrowserNotificationKeysRef.current.delete(key)
      }, 4500)

      if (prefs.soundEnabled) {
        if (key.startsWith('call:')) {
          playCallRing()
        } else {
          playAlertSound()
        }
      }

      flashDocumentTitle(`(1) ${title}`)

      // Avoid duplicate desktop popups: when tab is backgrounded and Service Worker Web Push
      // is registered for this device, SW handles OS notification delivery.
      const swHandlesBackground =
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden' &&
        prefs.webPushEnabled &&
        hasSyncedWebPushRef.current &&
        !key.startsWith('call:')

      if (swHandlesBackground) {
        return
      }

      const safeBody = prefs.hidePreviewOnLockScreen
        ? t('notifications:hiddenPreviewBody', { defaultValue: 'Bạn có thông báo mới' })
        : payload.body

      showBrowserNotification(title, {
        ...payload,
        body: safeBody,
        silent: !prefs.soundEnabled || payload.silent,
        tag: key,
      })
    },
    [t],
  )

  const notifyConversationUpdate = useCallback(
    (conversationId: string, nextConversations: Conversation[]) => {
      if (!conversationId || !canNotifyConversation(conversationId)) {
        return
      }

      const conversation = nextConversations.find((item) => item.id === conversationId)

      if (!conversation || conversation.unread === 0 || isConversationNotificationSuppressed(conversation)) {
        return
      }

      showDedupedBrowserNotification(`conversation:${conversationId}`, conversation.name, {
        body:
          conversation.lastMessage === '[Tin nhắn được mã hóa đầu cuối]'
            ? t('e2eeEncryptedPreview', { defaultValue: 'Tin nhắn được mã hóa đầu cuối' })
            : conversation.lastMessage,
        url: toAppPath({ view: 'chat', conversationId }),
        requireInteraction: true,
      })
    },
    [canNotifyConversation, isConversationNotificationSuppressed, showDedupedBrowserNotification, t],
  )

  const notifyAppNotifications = useCallback(
    (nextNotifications: AppNotification[]) => {
      if (!hasSeededNotificationsRef.current) {
        hasSeededNotificationsRef.current = true
        nextNotifications.forEach((n) => notifiedNotificationIdsRef.current.add(n.id))
        return
      }

      nextNotifications.forEach((notification) => {
        if (notification.readAt || notifiedNotificationIdsRef.current.has(notification.id)) {
          return
        }

        notifiedNotificationIdsRef.current.add(notification.id)

        if (notification.conversationId) {
          if (!canNotifyConversation(notification.conversationId)) {
            return
          }
          const conv = conversationsRef.current.find((c) => c.id === notification.conversationId)
          if (isConversationNotificationSuppressed(conv)) {
            return
          }
        }

        showDedupedBrowserNotification(`notification:${notification.id}`, notification.title, {
          body: notification.body,
          url: notification.conversationId
            ? toAppPath({ view: 'chat', conversationId: notification.conversationId })
            : toAppPath({ view: 'notifications' }),
        })
      })
    },
    [canNotifyConversation, isConversationNotificationSuppressed, showDedupedBrowserNotification],
  )

  const markConversationNotificationsReadLocally = useCallback(
    (conversationId: string) => {
      const readAt = new Date().toISOString()

      setNotifications((current: AppNotification[] = []) =>
        current.map((notification) =>
          notification.conversationId === conversationId && !notification.readAt
            ? {
              ...notification,
              readAt,
            }
            : notification,
        ),
      )
    },
    [setNotifications],
  )

  const syncDeliveredReceipts = useCallback(async (conversationId: string, incomingMessageId?: string) => {
    if (!conversationId) {
      return
    }

    if (
      incomingMessageId &&
      lastDeliveredIncomingIdByConvRef.current.get(conversationId) === incomingMessageId
    ) {
      return
    }

    if (deliveredSyncKeysRef.current.has(conversationId)) {
      return
    }

    deliveredSyncKeysRef.current.add(conversationId)

    try {
      const response = await markConversationDelivered(conversationId)
      const latestIncoming = [...response.messages]
        .reverse()
        .find((msg) => msg.author === 'them')
      const resolvedMarker = latestIncoming?.id ?? incomingMessageId
      if (resolvedMarker) {
        lastDeliveredIncomingIdByConvRef.current.set(conversationId, resolvedMarker)
      }

      setMessagesByConversation((current) =>
        current[conversationId]
          ? {
            ...current,
            [conversationId]: mergeLatestMessages(current[conversationId], response.messages),
          }
          : current,
      )
    } catch {
    } finally {
      deliveredSyncKeysRef.current.delete(conversationId)
    }
  }, [])

  useEffect(() => {
    if (typeof navigator === 'undefined' || navigator.onLine) {
      touchPresence().catch(() => undefined)
    }

    const presenceTimer = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        return
      }
      touchPresence().catch(() => undefined)
    }, 60_000)

    return () => {
      window.clearInterval(presenceTimer)
    }
  }, [])



  const handleGroupJoinRequestsChanged = useCallback((conversationId: string) => {
    fetchGroupJoinRequests(conversationId)
      .then((requests) => {
        setGroupJoinRequestsByConversation((current) => ({
          ...current,
          [conversationId]: requests,
        }))
      })
      .catch(() => undefined)
  }, [])

  useChatRealtime({
    activeIdRef,
    activeCallRef,
    currentUserIdRef,
    currentUserNumericIdRef,
    conversationsRef,
    locallyDisbandedConversationIdsRef,
    setConversations,
    setMessagesByConversation,
    setMessagePaginationByConversation,
    setMembersByConversation,
    setActiveId,
    setIsDetailOpen,
    setShouldAutoScrollToLatest,
    pushToast,
    setFriends,
    setFriendRequests,
    setNotifications,
    setActiveCall,
    setActiveConversationCall,
    loadCallHistory,
    syncDeliveredReceipts,
    notifyConversationUpdate,
    notifyAppNotifications,
    showDedupedBrowserNotification,
    setTypingByConversation,
    setTypingUsersByConversation,
    onGroupJoinRequestsChanged: handleGroupJoinRequestsChanged,
    onSocketStatusChange: setSocketStatus,
    isChatAtBottomRef,
  })

  useEffect(
    () => () => {
      if (typingStopTimerRef.current) {
        window.clearTimeout(typingStopTimerRef.current)
      }

      if (lastSentTypingRef.current?.isTyping) {
        emitTypingStop(lastSentTypingRef.current.conversationId)
        updateTypingStatus(lastSentTypingRef.current.conversationId, false).catch(() => undefined)
      }


    },
    [],
  )

  const inboxWidthRef = useRef(inboxWidth)
  inboxWidthRef.current = inboxWidth
  const resizerCleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    localStorage.setItem(SIDEBAR_STATE_KEY, String(isSidebarOpen))
  }, [isSidebarOpen])

  useEffect(() => {
    return () => {
      resizerCleanupRef.current?.()
    }
  }, [])

  const handleResizerMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    resizerCleanupRef.current?.()
    const startX = e.clientX
    const startWidth = inboxWidthRef.current
    let latestWidth = startWidth
    let rafId: number | null = null
    setIsResizing(true)

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX
      let newWidth = startWidth + deltaX

      if (newWidth < 350) {
        newWidth = 350
      } else if (newWidth > 600) {
        newWidth = 600
      }
      latestWidth = newWidth
      if (rafId === null) {
        rafId = window.requestAnimationFrame(() => {
          rafId = null
          setInboxWidth(latestWidth)
        })
      }
    }

    const cleanup = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      resizerCleanupRef.current = null
    }

    const handleMouseUp = () => {
      cleanup()
      setIsResizing(false)
      setInboxWidth(latestWidth)
      try {
        localStorage.setItem(INBOX_WIDTH_KEY, String(latestWidth))
      } catch {}
    }

    resizerCleanupRef.current = cleanup
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }



  useEffect(() => {
    if (activeView !== 'chat') {
      setIsInboxOpen(false)
      return
    }

    if (!activeId) {
      setIsInboxOpen(true)
    }
  }, [activeId, activeView])

  useEffect(() => {
    function handleLocationChange() {
      const route = readAppRouteFromLocation()
      const params = readChatQueryParams()

      setActiveView(route.view)
      setRouteProfileId(route.view === 'profile' ? (route.profileUserId ?? null) : null)
      setActiveId(route.conversationId ?? '')
      setQuery(route.view === 'chat' ? params.query : '')
      setConversationFilter(route.view === 'chat' ? params.filter : 'all')
      setIsInboxOpen(
        route.view === 'chat' && !route.conversationId,
      )
    }

    function handleTourInboxDrawer(event: Event) {
      const open = Boolean((event as CustomEvent<{ open: boolean }>).detail?.open)
      setIsInboxOpen(open)
    }

    window.addEventListener('popstate', handleLocationChange)
    window.addEventListener('hashchange', handleLocationChange)
    window.addEventListener('app:tour-inbox-drawer', handleTourInboxDrawer)

    return () => {
      window.removeEventListener('popstate', handleLocationChange)
      window.removeEventListener('hashchange', handleLocationChange)
      window.removeEventListener('app:tour-inbox-drawer', handleTourInboxDrawer)
    }
  }, [])

  const swNavHandlersRef = useRef({
    openConversation: (conversationId: string) => {
      handleSelectConversation(conversationId)
    },
    openConversationMessage: (conversationId: string, messageId: string) => {
      handleSelectConversationMessage(conversationId, messageId)
    },
  })
  swNavHandlersRef.current = {
    openConversation: handleSelectConversation,
    openConversationMessage: handleSelectConversationMessage,
  }

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return
    }

    function handleSwMessage(event: MessageEvent) {
      const data = event.data as
        | {
            type?: string
            url?: string | null
            conversationId?: string | null
            messageId?: string | null
          }
        | undefined
      if (!data || data.type !== 'NOTIFICATION_CLICK') {
        return
      }

      if (data.conversationId && data.messageId) {
        swNavHandlersRef.current.openConversationMessage(
          String(data.conversationId),
          String(data.messageId),
        )
        return
      }

      if (data.conversationId) {
        swNavHandlersRef.current.openConversation(String(data.conversationId))
        return
      }

      if (typeof data.url === 'string' && data.url.startsWith('/')) {
        window.history.pushState(null, '', data.url)
        window.dispatchEvent(new PopStateEvent('popstate'))
      }
    }

    navigator.serviceWorker.addEventListener('message', handleSwMessage)
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage)
    }
  }, [])

  useEffect(() => {
    if (activeView !== 'chat') {
      return
    }

    const nextPath = appendChatQueryParams(
      toAppPath({ view: 'chat', conversationId: activeId || undefined }),
      { filter: conversationFilter, query },
    )
    const currentPath = `${window.location.pathname}${window.location.search}`

    if (currentPath !== nextPath) {
      window.history.replaceState(null, '', nextPath)
    }
  }, [activeId, activeView, conversationFilter, query])

  useEffect(() => {
    if (activeView !== 'chat' || conversations.length === 0) {
      return
    }

    const hasActiveConversation = conversations.some(
      (conversation) => conversation.id === activeId,
    )
    const nextConversationId = hasActiveConversation ? activeId : conversations[0].id

    if (nextConversationId !== activeId) {
      setActiveId(nextConversationId)
    }

    const nextPath = appendChatQueryParams(
      toAppPath({ view: 'chat', conversationId: nextConversationId }),
      { filter: conversationFilter, query },
    )

    if (`${window.location.pathname}${window.location.search}` !== nextPath) {
      window.history.replaceState(null, '', nextPath)
    }
  }, [activeId, activeView, conversationFilter, conversations, query])

  useEffect(() => {
    if (!activeId || messagePaginationByConversation[activeId]) {
      return
    }

    let isMounted = true

    async function loadMessages() {
      try {
        const messagePage = await fetchMessagesPage(activeId, { limit: MESSAGE_PAGE_LIMIT })

        if (isMounted) {
          const queued = await getQueuedMessagesForUser(currentUserIdRef.current)
          const queuedMessages = queued
            .filter((queuedItem) => queuedItem.conversationId === activeId)
            .map((queuedItem) => ({
              ...queuedItem.message,
              state: isQueueItemFlushing(queuedItem.message.id) ? ('sending' as const) : ('failed' as const),
            }))

          setMessagesByConversation((current) => ({
            ...current,
            [activeId]: mergeQueuedMessages(messagePage.messages, queuedMessages),
          }))
          setMessagePaginationByConversation((current) => ({
            ...current,
            [activeId]: {
              hasMore: messagePage.hasMore,
              isLoadingOlder: false,
              nextCursor: messagePage.nextCursor,
            },
          }))

          const latestIncomingMessage = [...messagePage.messages]
            .reverse()
            .find((message: any) => message.author === 'them')
          if (latestIncomingMessage?.id) {
            syncDeliveredReceipts(activeId, latestIncomingMessage.id).catch(() => undefined)
          }
        }
      } catch (error) {
        if (isMounted) {
          setPageErrorMessage(error instanceof Error ? error.message : t('loadMessagesErr'))
        }
      }
    }

    loadMessages()

    return () => {
      isMounted = false
    }
  }, [activeId, messagePaginationByConversation, syncDeliveredReceipts])

  const rawActiveConversation = useMemo(
    () => conversations.find((conversation) => conversation.id === activeId),
    [conversations, activeId],
  )
  const [bgOverrideByConvId, setBgOverrideByConvId] = useState<Record<string, string | null>>({})

  useEffect(() => {
    if (!rawActiveConversation) return
    try {
      const convId = rawActiveConversation.id
      const savedOverride = localStorage.getItem(`bg-override-${convId}`)
      const knownBackend = localStorage.getItem(`bg-known-backend-${convId}`)
      const currentBackendBg = rawActiveConversation.backgroundImage || ''

      if (knownBackend !== null && currentBackendBg !== knownBackend && currentBackendBg !== savedOverride) {
        localStorage.removeItem(`bg-override-${convId}`)
        localStorage.removeItem(`bg-known-backend-${convId}`)
        setBgOverrideByConvId((prev) => {
          if (!(convId in prev)) return prev
          const next = { ...prev }
          delete next[convId]
          return next
        })
      } else if (savedOverride !== null) {
        const nextBg = savedOverride === 'null' ? null : savedOverride
        setBgOverrideByConvId((prev) => (prev[convId] === nextBg ? prev : { ...prev, [convId]: nextBg }))
      }
    } catch {}
  }, [rawActiveConversation?.id, rawActiveConversation?.backgroundImage])

  const activeConversation = useMemo(() => {
    if (!rawActiveConversation) return undefined
    if (Object.prototype.hasOwnProperty.call(bgOverrideByConvId, rawActiveConversation.id)) {
      return {
        ...rawActiveConversation,
        backgroundImage: bgOverrideByConvId[rawActiveConversation.id] ?? null,
      }
    }
    return rawActiveConversation
  }, [rawActiveConversation, bgOverrideByConvId])

  const messages = activeId ? messagesByConversation[activeId] ?? [] : []
  const activeMessagePagination = activeId ? messagePaginationByConversation[activeId] : undefined
  const hasOlderMessages = Boolean(activeMessagePagination?.hasMore)
  const isLoadingOlderMessages = Boolean(activeMessagePagination?.isLoadingOlder)
  const pinnedMessages = useMemo(
    () => messages.filter((message) => message.isPinned),
    [messages],
  )
  const activeMembers = activeId ? membersByConversation[activeId] ?? [] : []
  const activeGroupInviteToken = activeId ? groupInviteTokensByConversation[activeId] || '' : ''
  const activeGroupJoinRequests = activeId ? groupJoinRequestsByConversation[activeId] ?? [] : []
  const activeMemberRole =
    activeMembers.find((member) => member.id === currentUser?.id)?.role || 'member'
  const canManageActiveGroup =
    activeMemberRole === 'owner' || activeMemberRole === 'admin' || activeMemberRole === 'moderator'

  function getContactProfileFromConversation(conversation: Conversation): ContactUser | null {
    if (conversation.type !== 'direct' && conversation.type !== 'secret') {
      return null
    }

    const friend = friends.find((item) => {
      if (conversation.contactId && item.contactId === conversation.contactId) {
        return true
      }

      return item.fullName === conversation.name || item.nickname === conversation.name
    })

    if (friend) {
      return friend
    }

    return {
      id: conversation.contactId || conversation.id,
      userId: conversation.userId || Number(conversation.contactId || 0),
      fullName: conversation.name,
      email: '',
      phone: null,
      avatarUrl: conversation.avatar,
      bio: null,
      statusMessage: conversation.status || null,
      presence: conversation.presence,
      friendshipStatus: conversation.friendshipStatus || 'accepted',
      requestDirection: null,
      nickname: conversation.nickname,
      contactId: conversation.contactId,
      onlineSince: conversation.onlineSince,
    }
  }

  useEffect(() => {
    if (!activeConversation) {
      return
    }

    let isMounted = true
    const conversationId = activeConversation.id
    const isGroup = activeConversation.type === 'group'

    async function loadMembers() {
      try {
        const members = await fetchConversationMembers(conversationId)

        if (isMounted) {
          setMembersByConversation((current) => ({
            ...current,
            [conversationId]: members,
          }))
        }
      } catch (error) {
        if (isMounted && isGroup) {
          setPageErrorMessage(error instanceof Error ? error.message : t('loadMembersErr'))
        }
      }
    }

    loadMembers()

    return () => {
      isMounted = false
    }
  }, [activeConversation?.id, activeConversation?.type])

  useEffect(() => {
    if (!activeConversation || activeConversation.type !== 'group' || !canManageActiveGroup) {
      return
    }

    let isMounted = true
    const conversationId = activeConversation.id

    async function loadAdvancedGroupManagement() {
      try {
        const [token, requests] = await Promise.all([
          fetchGroupInvite(conversationId),
          fetchGroupJoinRequests(conversationId),
        ])

        if (isMounted) {
          setGroupInviteTokensByConversation((current) => ({
            ...current,
            [conversationId]: token,
          }))
          setGroupJoinRequestsByConversation((current) => ({
            ...current,
            [conversationId]: requests,
          }))
        }
      } catch {
        if (isMounted) {
          setGroupInviteTokensByConversation((current) => {
            const next = { ...current }
            delete next[conversationId]
            return next
          })
          setGroupJoinRequestsByConversation((current) => {
            const next = { ...current }
            delete next[conversationId]
            return next
          })
        }
      }
    }

    loadAdvancedGroupManagement()

    return () => {
      isMounted = false
    }
  }, [activeConversation?.id, activeConversation?.type, canManageActiveGroup])

  useEffect(() => {
    if (!activeId) {
      setActiveConversationCall(null)
      return
    }
    let mounted = true
    fetchActiveConversationCall(activeId)
      .then((call) => {
        if (mounted) {
          setActiveConversationCall(call)
        }
      })
      .catch(() => {
        if (mounted) setActiveConversationCall(null)
      })
    return () => {
      mounted = false
    }
  }, [activeId])

  useEffect(() => {
    if (!isDetailOpen || !activeId) {
      return
    }

    loadCallHistory(activeId).catch((error) => {
      pushToast(getErrorMessage(error, t('loadCallHistoryErr')))
    })
  }, [activeId, isDetailOpen, loadCallHistory, pushToast])

  useEffect(() => {
    if (activeView !== 'chat' || !activeId) {
      return
    }

    return () => {
      setTypingByConversation((current) => ({
        ...current,
        [activeId]: false,
      }))
    }
  }, [activeId, activeView])

  const restrictedContacts = useMemo<ContactUser[]>(() => {
    return conversations
      .filter((c) => (c.type === 'direct' || c.type === 'secret') && c.restricted)
      .map((c) => {
        const matched = friends.find(
          (f) => (c.contactId && f.contactId === c.contactId) || (c.userId && f.userId === c.userId),
        )
        if (matched) return matched
        return {
          id: c.contactId || c.id,
          userId: c.userId || 0,
          fullName: c.name,
          email: '',
          phone: null,
          avatarUrl: c.avatar,
          bio: null,
          statusMessage: c.status || null,
          presence: c.presence,
          friendshipStatus: c.friendshipStatus || 'accepted',
          requestDirection: null,
          nickname: c.nickname,
          contactId: c.contactId,
        }
      })
  }, [conversations, friends])

  const unreadAnchorMessageId = activeId ? unreadAnchorByConversation[activeId] || '' : ''

  const markConversationReadDeduped = useCallback(
    async (conversationId: string) => {
      if (!conversationId || pendingReadConversationIdsRef.current.has(conversationId)) {
        return
      }
      pendingReadConversationIdsRef.current.add(conversationId)
      try {
        const response = await markConversationRead(conversationId)
        setMessagesByConversation((current) => ({
          ...current,
          [conversationId]: mergeLatestMessages(current[conversationId] ?? [], response.messages),
        }))
        setConversations((current: Conversation[] = []) =>
          current.map((conversation) =>
            conversation.id === conversationId
              ? {
                ...conversation,
                unread: 0,
                markedUnread: false,
                unreadSenders: [],
              }
              : conversation,
          ),
        )
        markConversationNotificationsReadLocally(conversationId)
      } catch {
      } finally {
        pendingReadConversationIdsRef.current.delete(conversationId)
      }
    },
    [],
  )

  useEffect(() => {
    if (activeView !== 'chat' || !activeId) {
      return
    }

    const activeConversationForRead = conversations.find(
      (conversation) => conversation.id === activeId,
    )
    const unreadCount = activeConversationForRead?.unread ?? 0
    const nextReadSyncKey = `${activeId}:${unreadCount}:${activeConversationForRead?.lastMessageAt ?? ''}`

    if (unreadCount === 0 || readSyncKey === nextReadSyncKey || activeConversationForRead?.markedUnread) {
      return
    }

    setReadSyncKey(nextReadSyncKey)
    void markConversationReadDeduped(activeId)
  }, [activeId, activeView, conversations, readSyncKey, markConversationReadDeduped])

  useEffect(() => {
    function handleVisibilityOrFocus() {
      if (document.visibilityState === 'visible' && activeView === 'chat' && activeId) {
        const activeConv = conversationsRef.current.find((c) => c.id === activeId)
        if (activeConv && activeConv.unread > 0 && !activeConv.markedUnread) {
          void markConversationReadDeduped(activeId)
        }
      }
    }

    window.addEventListener('focus', handleVisibilityOrFocus)
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)

    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus)
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
    }
  }, [activeId, activeView, markConversationReadDeduped])

  const deferredQuery = useDeferredValue(query)
  const filteredConversations = useMemo(() => {
    const keyword = deferredQuery.trim().toLocaleLowerCase('vi-VN')
    const sourceConversations =
      conversationFilter === 'archived' ? archivedConversations : conversations
    const filteredByType = sourceConversations.filter((conversation) => {
      if (conversationFilter === 'archived') {
        return true
      }

      if (conversationFilter === 'unread') {
        return conversation.unread > 0 && conversation.messageRequestStatus !== 'pending' && !conversation.restricted
      }

      if (conversationFilter === 'requests') {
        return conversation.messageRequestStatus === 'pending' || conversation.restricted
      }

      if (conversationFilter === 'group') {
        return conversation.type === 'group' && conversation.messageRequestStatus !== 'pending' && !conversation.restricted
      }

      if (conversationFilter === 'secret') {
        return conversation.type === 'secret' && conversation.messageRequestStatus !== 'pending' && !conversation.restricted
      }

      return conversation.messageRequestStatus !== 'pending' && !conversation.restricted
    })

    const sortedByType = [
      ...filteredByType.filter((c: Conversation) => c.pinned),
      ...filteredByType.filter((c: Conversation) => !c.pinned),
    ]

    if (!keyword) {
      return sortedByType
    }

    return sortedByType.filter((conversation) =>
      `${conversation.name} ${conversation.role} ${conversation.lastMessage}`
        .toLocaleLowerCase('vi-VN')
        .includes(keyword),
    )
  }, [archivedConversations, conversationFilter, conversations, deferredQuery])

  const notificationBadgeCount = useMemo(
    () => notifications.filter((notification) => !notification.readAt).length,
    [notifications],
  )

  async function handleAcceptedFriend(conversationId: string) {
    try {
      const nextConversations = await loadConversations()
      const nextConversationId = conversationId || nextConversations[0]?.id || ''

      handleSelectConversation(nextConversationId)
      setMessagesByConversation((current) => {
        const next = { ...current }
        delete next[conversationId]
        return next
      })
      setMessagePaginationByConversation((current) => {
        const next = { ...current }
        delete next[conversationId]
        return next
      })
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : t('loadNewConversationErr'))
    }
  }

  async function handleEnableBrowserNotifications() {
    const permission = await requestBrowserNotificationPermission()

    setBrowserNotificationPermission(permission)

    if (permission === 'granted') {
      updateNotificationPrefs({ webPushEnabled: true })
      const pushResult = await registerWebPushSubscription().catch(() => ({
        enabled: false,
        reason: 'register-failed' as const,
      }))
      hasSyncedWebPushRef.current = pushResult.enabled

      showBrowserNotification(t('browserNotificationTitle'), {
        body: t('browserNotificationBody'),
        tag: 'browser-notifications-enabled',
        url: toAppPath({ view: 'notifications' }),
      })

      if (!pushResult.enabled && pushResult.reason === 'missing-vapid') {
        pushToast(t('pushMissingVapid'))
      } else if (!pushResult.enabled && pushResult.reason === 'ios-install-required') {
        pushToast(
          t('notifications:iosInstallRequired', {
            defaultValue: 'Trên iPhone/iPad, hãy thêm ứng dụng vào Màn hình chính để bật thông báo đẩy!',
          }),
        )
      } else if (!pushResult.enabled && pushResult.reason === 'register-failed') {
        pushToast(t('pushRegisterFailed'))
      }

      return { granted: true, pushEnabled: pushResult.enabled, reason: pushResult.reason }
    }

    if (permission === 'denied') {
      pushToast(t('browserNotificationDenied'))
    }
    return { granted: false, pushEnabled: false, reason: permission }
  }

  function handleOpenProfile(profileUserId?: string | null) {
    setProfileContactToOpen(null)
    const normalized = profileUserId?.trim() ? profileUserId.trim().replace(/^@/, '') : null
    setActiveView('profile')
    setRouteProfileId(normalized)
    window.history.pushState(
      null,
      '',
      toAppPath({ view: 'profile', profileUserId: normalized || undefined }),
    )
  }

  function handleChangeView(view: AppView) {
    if (view !== 'profile') {
      setProfileContactToOpen(null)
    }
    setRouteProfileId(null)
    setActiveView(view)

    if (view === 'chat') {
      const pendingTour = useTutorialStore.getState().pendingTourKey
      if (pendingTour === 'story') {
        setIsInboxOpen(true)
      }
      const conversationId = activeId || conversations[0]?.id || ''

      setActiveId(conversationId)
      window.history.pushState(null, '', toAppPath({ view: 'chat', conversationId }))
      return
    }

    window.history.pushState(null, '', toAppPath({ view }))
  }

  function handleOpenContacts() {
    setProfileContactToOpen(null)
    setActiveView('contacts')
    window.history.pushState(null, '', toAppPath({ view: 'contacts' }))
  }

  function handleOpenActiveContactProfile() {
    if (!activeConversation) {
      return
    }

    const contactProfile = getContactProfileFromConversation(activeConversation)

    if (!contactProfile) {
      return
    }

    setProfileContactToOpen(contactProfile)
    setIsProfileClosing(false)
  }

  function closeContactProfile() {
    setIsProfileClosing(true)
    window.setTimeout(() => {
      setProfileContactToOpen(null)
      setIsProfileClosing(false)
    }, 140)
  }

  function handleSelectConversation(conversationId: string) {
    if (lastSentTypingRef.current?.isTyping) {
      emitTypingStop(lastSentTypingRef.current.conversationId)
      updateTypingStatus(lastSentTypingRef.current.conversationId, false).catch(() => undefined)
      lastSentTypingRef.current = null
    }

    if (typingStopTimerRef.current) {
      window.clearTimeout(typingStopTimerRef.current)
      typingStopTimerRef.current = null
    }

    const targetConv = conversationsRef.current.find((c) => c.id === conversationId)
    const unreadCount = targetConv?.unread ?? 0
    const existingMsgs = messagesByConversation[conversationId] ?? []
    if (unreadCount > 0 && existingMsgs.length > 0) {
      const incomingMsgs = existingMsgs.filter((m) => m.author === 'them')
      const firstUnread = incomingMsgs[Math.max(0, incomingMsgs.length - unreadCount)]
      if (firstUnread) {
        setUnreadAnchorByConversation((prev) => ({ ...prev, [conversationId]: firstUnread.id }))
      }
    } else {
      setUnreadAnchorByConversation((prev) => {
        if (!prev[conversationId]) return prev
        const next = { ...prev }
        delete next[conversationId]
        return next
      })
    }

    setActiveView('chat')
    setActiveId(conversationId)
    setIsInboxOpen(false)
    setFocusedMessageId('')
    setConversations((current: Conversation[] = []) =>
      current.map((conversation) =>
        conversation.id === conversationId
          ? {
            ...conversation,
            unread: 0,
            markedUnread: false,
            unreadSenders: [],
          }
          : conversation,
      ),
    )
    void markConversationReadDeduped(conversationId)
    markConversationNotificationsRead(conversationId)
      .then(() => fetchNotifications().then(setNotifications))
      .catch(() => undefined)
    window.history.pushState(null, '', toAppPath({ view: 'chat', conversationId }))
  }

  function handleOpenNotification(notification: AppNotification) {
    if (!notification.readAt) {
      const readAt = new Date().toISOString()
      setNotifications((current: AppNotification[] = []) =>
        current.map((item) =>
          item.id === notification.id
            ? { ...item, readAt: item.readAt || readAt }
            : item,
        ),
      )
      markNotificationRead(notification.id).catch(() => undefined)
    }

    if (notification.conversationId && notification.messageId) {
      handleSelectConversationMessage(notification.conversationId, notification.messageId)
      return
    }

    if (notification.conversationId) {
      handleSelectConversation(notification.conversationId)
      return
    }

    if (notification.type === 'contact_request') {
      handleOpenContacts()
      return
    }

    if (
      notification.actor?.id &&
      (notification.type === 'contact_accepted' ||
        notification.type === 'reaction' ||
        notification.type === 'story_reaction' ||
        notification.type === 'system')
    ) {
      handleOpenProfile(String(notification.actor.id))
    }
  }

  async function handleMarkSingleNotificationRead(notificationId: string) {
    try {
      const readAt = new Date().toISOString()
      setNotifications((current: AppNotification[] = []) =>
        current.map((item) =>
          item.id === notificationId
            ? { ...item, readAt: item.readAt || readAt }
            : item,
        ),
      )
      await markNotificationRead(notificationId)
    } catch {
      fetchNotifications().then(setNotifications).catch(() => undefined)
    }
  }

  async function handleLoadMoreNotifications() {
    if (isLoadingMoreNotifications || !notificationsHasMore) return
    try {
      setIsLoadingMoreNotifications(true)
      const nextPage = await fetchNotificationsPage(50, notifications.length)
      setNotifications((current: AppNotification[] = []) => {
        const existingIds = new Set(current.map((item) => item.id))
        const fresh = nextPage.notifications.filter((item) => !existingIds.has(item.id))
        return [...current, ...fresh]
      })
      setNotificationsHasMore(Boolean(nextPage.hasMore))
    } catch {
      pushToast(t('notifications:loadError', { defaultValue: 'Không thể tải thêm thông báo!' }), 'error')
    } finally {
      setIsLoadingMoreNotifications(false)
    }
  }

  async function handleAcceptFriendRequestFromNotification(contactId: string) {
    try {
      const res = await acceptFriendRequest(contactId)
      await handleAcceptedFriend(res.conversationId)
      const [nextFriends, nextNotifs] = await Promise.all([
        fetchFriends(),
        fetchNotifications(),
      ])
      setFriends(nextFriends)
      setNotifications(nextNotifs)
      setFriendRequests((current: ContactUser[] = []) =>
        current.filter((item) => String(item.contactId) !== String(contactId)),
      )
      pushToast(t('notifications:friendRequestAccepted', { defaultValue: 'Đã chấp nhận lời mời kết bạn!' }), 'info')
    } catch (error) {
      pushToast(getErrorMessage(error, t('notifications:friendActionErr', { defaultValue: 'Không thể xử lý lời mời kết bạn!' })), 'error')
    }
  }

  async function handleDeclineFriendRequestFromNotification(contactId: string) {
    try {
      await declineFriendRequest(contactId)
      setFriendRequests((current: ContactUser[] = []) =>
        current.filter((item) => String(item.contactId) !== String(contactId)),
      )
      const nextNotifs = await fetchNotifications()
      setNotifications(nextNotifs)
      pushToast(t('notifications:friendRequestDeclined', { defaultValue: 'Đã từ chối lời mời kết bạn.' }), 'info')
    } catch (error) {
      pushToast(getErrorMessage(error, t('notifications:friendActionErr', { defaultValue: 'Không thể xử lý lời mời kết bạn!' })), 'error')
    }
  }

  async function handleMarkAllNotificationsRead() {
    try {
      const readAt = new Date().toISOString()
      setNotifications((current: AppNotification[] = []) =>
        current.map((notification) => ({
          ...notification,
          readAt: notification.readAt || readAt,
        })),
      )
      await markAllNotificationsRead()
      const refreshed = await fetchNotifications()
      setNotifications(refreshed)
      pushToast(t('notifications:markedAllAsReadSuccess'), 'info')
    } catch {
      pushToast(t('notifications:markedAllAsReadError'), 'error')
    }
  }

  async function handleDeleteNotification(notificationId: string) {
    try {
      setNotifications((current: AppNotification[] = []) =>
        current.filter((item) => item.id !== notificationId),
      )
      await deleteNotification(notificationId)
      pushToast(t('notifications:deleteSuccess'), 'info')
    } catch {
      pushToast(t('notifications:deleteError'), 'error')
      fetchNotifications().then(setNotifications).catch(() => undefined)
    }
  }

  async function handleClearAllNotifications() {
    try {
      setNotifications([])
      await clearAllNotifications()
      pushToast(t('notifications:clearAllSuccess'), 'info')
    } catch {
      pushToast(t('notifications:clearAllError'), 'error')
      fetchNotifications().then(setNotifications).catch(() => undefined)
    }
  }

  function handleDraftChange(nextDraft: string) {
    setDraft(nextDraft)

    if (!activeConversation || activeConversation.blocked || currentUser?.showTypingIndicator === false) {
      if (typingStopTimerRef.current) {
        window.clearTimeout(typingStopTimerRef.current)
      }
      return
    }

    if (typingStopTimerRef.current) {
      window.clearTimeout(typingStopTimerRef.current)
    }

    const shouldSendTyping = nextDraft.trim().length > 0
    const lastSentTyping = lastSentTypingRef.current

    if (
      shouldSendTyping &&
      (!lastSentTyping ||
        lastSentTyping.conversationId !== activeConversation.id ||
        !lastSentTyping.isTyping)
    ) {
      lastSentTypingRef.current = {
        conversationId: activeConversation.id,
        isTyping: true,
      }
      emitTypingStart(activeConversation.id)
      updateTypingStatus(activeConversation.id, true).catch(() => undefined)
    }

    if (!shouldSendTyping) {
      lastSentTypingRef.current = {
        conversationId: activeConversation.id,
        isTyping: false,
      }
      emitTypingStop(activeConversation.id)
      updateTypingStatus(activeConversation.id, false).catch(() => undefined)
      return
    }

    typingStopTimerRef.current = window.setTimeout(() => {
      lastSentTypingRef.current = {
        conversationId: activeConversation.id,
        isTyping: false,
      }
      emitTypingStop(activeConversation.id)
      updateTypingStatus(activeConversation.id, false).catch(() => undefined)
    }, 2500)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await sendActiveConversationMessage(draft, true)
  }

  async function handleConfirmDialog() {
    if (!confirmDialog || isConfirming) {
      return
    }

    try {
      setIsConfirming(true)
      await confirmDialog.onConfirm()
      setConfirmDialog(null)
    } finally {
      setIsConfirming(false)
    }
  }

  function handleOpenPinnedMessage(messageId: string) {
    setActiveView('chat')
    handleJumpToMessage(messageId).catch(() => {
      setFocusedMessageId('')
      window.requestAnimationFrame(() => {
        setFocusedMessageId(messageId)
      })
    })
  }

  function handleSelectConversationMessage(conversationId: string, messageId: string) {
    handleSelectConversation(conversationId)
    handleJumpToMessage(messageId, conversationId).catch(() => {
      setFocusedMessageId('')
      window.requestAnimationFrame(() => {
        setFocusedMessageId(messageId)
      })
    })
  }

  async function handleStartCall(type: CallType) {
    if (!activeConversation) return
    if (activeConversation.blocked || activeConversation.restricted || activeConversation.messageRequestStatus === 'pending') {
      pushToast(t('callRestrictedErr', { defaultValue: 'Không thể gọi trong hội thoại đang bị chặn, hạn chế hoặc chờ chấp nhận!' }))
      return
    }
    if (socketStatus !== 'connected') {
      pushToast(t('panels:socketDisconnected'))
      return
    }
    if (activeCallRef.current || isStartingCallRef.current) {
      pushToast(t('alreadyInCallErr', { defaultValue: 'Bạn đang ở trong một cuộc gọi khác!' }))
      return
    }

    isStartingCallRef.current = true
    try {
      setErrorMessage('')
      const call = await startRealtimeCall(activeConversation.id, type)

      setActiveCall({
        ...call,
        direction: 'outgoing',
      })
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('startCallErr')
      setErrorMessage(msg)
      fetchActiveConversationCall(activeConversation.id)
        .then((existing) => setActiveConversationCall(existing))
        .catch(() => undefined)
    } finally {
      isStartingCallRef.current = false
    }
  }

  async function handleStartDirectCall(user: ContactUser, type: CallType) {
    if (user.friendshipStatus === 'blocked') {
      pushToast(t('callRestrictedErr', { defaultValue: 'Không thể gọi người dùng đã bị chặn!' }))
      return
    }
    if (socketStatus !== 'connected') {
      pushToast(t('panels:socketDisconnected'))
      return
    }
    if (activeCallRef.current || isStartingCallRef.current) {
      pushToast(t('alreadyInCallErr', { defaultValue: 'Bạn đang ở trong một cuộc gọi khác!' }))
      return
    }

    isStartingCallRef.current = true
    try {
      let targetConversation = conversationsRef.current.find(
        (conv) => conv.type === 'direct' && (conv.userId === user.userId || conv.contactId === user.contactId),
      )
      if (!targetConversation) {
        const created = await createDirectConversation(user.id)
        targetConversation = created
        setConversations((current: Conversation[] = []) => {
          const filtered = current.filter((item) => item.id !== created.id)
          return [created, ...filtered]
        })
      }

      if (targetConversation.blocked || targetConversation.restricted || targetConversation.messageRequestStatus === 'pending') {
        pushToast(t('callRestrictedErr', { defaultValue: 'Không thể gọi trong hội thoại đang bị chặn, hạn chế hoặc chờ chấp nhận!' }))
        return
      }

      setActiveView('chat')
      setActiveId(targetConversation.id)
      const call = await startRealtimeCall(targetConversation.id, type)
      setActiveCall({
        ...call,
        direction: 'outgoing',
      })
    } catch (error) {
      pushToast(error instanceof Error ? error.message : t('startCallErr'))
    } finally {
      isStartingCallRef.current = false
    }
  }

  async function handleJoinActiveCall() {
    if (!activeConversationCall || activeCallRef.current || isStartingCallRef.current) {
      return
    }

    isStartingCallRef.current = true
    try {
      const joinedCall = await acceptRealtimeCall(activeConversationCall.callId)
      const sessionBase = joinedCall || activeConversationCall
      setActiveCall({
        ...sessionBase,
        direction: sessionBase.caller.id === currentUser?.id ? 'outgoing' : 'incoming',
        status: 'ongoing',
      })
    } catch (error) {
      pushToast(error instanceof Error ? error.message : t('translation:errReceiveCall'))
      if (activeId) {
        fetchActiveConversationCall(activeId).then(setActiveConversationCall).catch(() => undefined)
      }
    } finally {
      isStartingCallRef.current = false
    }
  }

  function handleLogout() {
    disconnectRealtimeSocket()
    onLogout()
  }


      const {
        handleUpdateGroup,
        handleAddMember,
        handleRemoveMember,
        handleUpdateMemberNickname,
        handleUpdateMemberRole,
        handleTransferOwner,
        handleCopyGroupInviteLink,
        handleResetGroupInviteLink,
        handleReviewGroupJoinRequest,
        handleLeaveGroup,
        handleDisbandGroup,
      } = useGroupManagement({
        activeConversation,
        activeGroupInviteToken,
        busyConversationAction,
        conversations,
        locallyDisbandedConversationIdsRef,
        t,
        pushToast,
        setBusyConversationAction,
        setConfirmDialog,
        setConversations,
        setMembersByConversation,
        setMessagesByConversation,
        setMessagePaginationByConversation,
        setGroupInviteTokensByConversation,
        setGroupJoinRequestsByConversation,
        setActiveId,
        setIsDetailOpen,
      });

      const {
        handleDeleteConversation,
        handleRestoreConversation,
        handleArchiveConversation,
        handleArchiveConversationById,
        handleStartDirectMessage,
        handleStartSecretChat,
        handleTogglePinConversation,
        handleToggleMuted,
        handleToggleRestricted,
        handleUpdateThemeColor,
        handleUpdateGroupSettings,
        handleToggleMarkUnread,
        handleAcceptMessageRequest,
        handleDeclineMessageRequest,
        handleToggleBlocked,
        handleCreateGroup,
        handleUpdateContactNickname,
        handleTogglePinned,
        handleUpdateBackground,
        handleUpdateQuickEmoji,
      } = useConversationActions({
        activeConversation,
        activeId,
        archivedConversations,
        busyConversationAction,
        conversations,
        isCreatingGroup,
        t,
        pushToast,
        setActiveId,
        setActiveView,
        setArchivedConversations,
        invalidateArchivedConversations,
        setBusyConversationAction,
        setConfirmDialog,
        setConversations,
        setConversationFilter,
        setIsCreatingGroup,
        setIsDetailOpen,
        setFriends,
        setMembersByConversation,
        setMessagesByConversation,
        setMessagePaginationByConversation,
        setDraft,
        handleSelectConversation,
      });

      const { handleDeleteMessage, handleRecallMessage, handleEditMessage, handleForwardMessage, handleReportMessage, handleSendGif, handleToggleMessagePin, handleRemoveMessageReaction, handleRetryMessage, handleDiscardFailedMessage, handleLoadOlderMessages, handleSendQuickMessage, handleSendPoll, handleVotePoll, handleClosePoll, handleMarkAttachmentViewedOnce, handleToggleMessageReaction, handleUploadAttachment, handleSearchMessages, handleJumpToMessage, handleSendSticker, sendActiveConversationMessage } = useChatMessageActions({
        activeConversation,
        activeId,
        activeMessagePagination,
        busyMessageId,
        currentUser,
        currentUserIdRef,
        isUploadingAttachment,
        lastSentTypingRef,
        membersByConversation,
        messagesByConversation,
        replyingTo,
        typingStopTimerRef,
        t,
        applyModerationToText,
        isFileBlocked,
        pushToast,
        setBusyMessageId,
        setConversations,
        setDraft,
        setFocusedMessageId,
        setIsSending,
        setIsUploadingAttachment,
        setMessagesByConversation,
        setMessagePaginationByConversation,
        setReplyingTo,
        setShouldAutoScrollToLatest,
      });

  async function handleResetE2eeSession(peerNumericId?: string | number) {
    const fallbackPeer =
      activeConversation?.userId ||
      activeMembers.find((member) => String(member.id) !== String(currentUser?.id))?.userId
    const targetNumericId = peerNumericId ?? fallbackPeer
    if (!targetNumericId) {
      pushToast(
        t('secretChatNoPeer', { defaultValue: 'Không tìm thấy khóa người nhận trong hội thoại bí mật!' }),
        'error',
      )
      return
    }
    try {
      const { e2eeEngine } = await import('../../lib/e2ee/E2EEEngine')
      await e2eeEngine.resetPeerSession(targetNumericId)
      pushToast(
        t('e2eeSessionResetSuccess', { defaultValue: 'Đã làm mới phiên mã hóa đầu cuối!' }),
        'info',
      )
    } catch {
      pushToast(
        t('e2eeSessionResetErr', { defaultValue: 'Không thể làm mới phiên mã hóa!' }),
        'error',
      )
    }
  }

  return {
    filteredConversations,
    activeView, setActiveView, routeProfileId, setRouteProfileId, activeId, setActiveId, query, setQuery, conversationFilter, setConversationFilter,
    draft, setDraft, replyingTo, setReplyingTo, focusedMessageId, setFocusedMessageId,
    isSidebarOpen, setIsSidebarOpen, inboxWidth, setInboxWidth, isResizing, setIsResizing, isInboxOpen, setIsInboxOpen, isDetailOpen, setIsDetailOpen,
    conversations, isConversationsLoading, setConversations, archivedConversations, setArchivedConversations, friends, setFriends, friendRequests, setFriendRequests, notifications, notificationsHasMore, isNotificationsLoading, isNotificationsError, refetchNotifications, isLoadingMoreNotifications, setNotifications,
    profileContactToOpen, setProfileContactToOpen, isProfileClosing, setIsProfileClosing, browserNotificationPermission, setBrowserNotificationPermission,
    membersByConversation, groupInviteTokensByConversation, groupJoinRequestsByConversation, messagesByConversation,
    messagePaginationByConversation, isSending, isCreatingGroup, setIsCreatingGroup, isUploadingAttachment, busyMessageId, busyConversationAction, confirmDialog, setConfirmDialog, isConfirming,
    readSyncKey, pageErrorMessage, typingByConversation, typingUsersByConversation, socketStatus, isChatAtBottomRef, restrictedContacts, unreadAnchorMessageId, activeCall, activeConversationCall, setActiveCall, shouldAutoScrollToLatest, setShouldAutoScrollToLatest, handleJoinActiveCall,
    activeConversation, messages, activeMessagePagination, hasOlderMessages, isLoadingOlderMessages, pinnedMessages, activeMembers, activeGroupInviteToken, activeGroupJoinRequests, activeMemberRole, canManageActiveGroup,
    activeCallHistory: activeId ? (callHistoryByConversation[activeId] || []) : [],
    isLoading, notificationBadgeCount,
    handleAcceptedFriend, handleEnableBrowserNotifications, handleChangeView, handleOpenProfile, handleOpenContacts, handleOpenActiveContactProfile, closeContactProfile, handleSelectConversation, handleOpenNotification, handleMarkSingleNotificationRead, handleLoadMoreNotifications, handleAcceptFriendRequestFromNotification, handleDeclineFriendRequestFromNotification, handleMarkAllNotificationsRead, handleDeleteNotification, handleClearAllNotifications, handleDraftChange, handleSubmit, handleConfirmDialog, handleOpenPinnedMessage, handleSelectConversationMessage, handleStartCall, handleStartDirectCall, handleResetE2eeSession, handleLogout, handleResizerMouseDown, pushToast,
    handleUpdateGroup, handleAddMember, handleRemoveMember, handleUpdateMemberNickname, handleUpdateMemberRole, handleTransferOwner, handleCopyGroupInviteLink, handleResetGroupInviteLink, handleReviewGroupJoinRequest, handleLeaveGroup, handleDisbandGroup,
    handleDeleteConversation, handleRestoreConversation, handleArchiveConversation, handleArchiveConversationById, handleStartDirectMessage, handleStartSecretChat, handleTogglePinConversation, handleToggleMuted, handleToggleRestricted, handleUpdateThemeColor, handleUpdateGroupSettings, handleToggleMarkUnread, handleAcceptMessageRequest, handleDeclineMessageRequest, handleToggleBlocked, handleCreateGroup, handleUpdateContactNickname, handleTogglePinned, handleUpdateBackground, handleUpdateQuickEmoji,
    handleDeleteMessage, handleRecallMessage, handleEditMessage, handleForwardMessage, handleReportMessage, handleSendGif, handleToggleMessagePin, handleRemoveMessageReaction, handleRetryMessage, handleDiscardFailedMessage, handleLoadOlderMessages, handleSendQuickMessage, handleSendPoll, handleVotePoll, handleClosePoll, handleMarkAttachmentViewedOnce, handleToggleMessageReaction, handleUploadAttachment, handleSearchMessages, handleJumpToMessage, handleSendSticker, sendActiveConversationMessage,
    t
  }
}
