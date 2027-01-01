import { useModerationSettings } from '../../hooks/useModerationSettings'
import { getErrorMessage } from '../../utils/errorMessage'
import { localizeServerMessage } from '../../utils/localizeServerMessage'
import { formatNotificationDisplay } from '../../utils/notificationFormatters'
import { vault } from '../../lib/e2ee/vault'
import { useVaultState } from './useVaultState'
import { useVaultDrafts } from './useVaultDrafts'
import type { FormEvent } from 'react'
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import type { AuthUser } from '../../services/api/authApi'
import { touchPresence } from '../../services/api/authApi'
import { readAppRouteFromLocation, toAppPath } from '../../services/core/appRoutes'
import {
  getBrowserNotificationPermission,
  registerWebPushSubscription,
  showBrowserNotification,
  type BrowserNotificationPermission,
} from '../../services/core/browserNotifications'
import {
  getNotificationPrefs,
  subscribeNotificationPrefs,
} from '../../services/storage/notificationPrefs'
import { fetchActiveConversationCall, fetchConversations, fetchConversationCalls, fetchConversationMembers, fetchGroupInvite, fetchGroupJoinRequests, fetchPinnedMessages, markConversationDelivered, markConversationRead, updateTypingStatus, fetchMessagesPage } from '../../services/api/chatApi'
import { fetchNotifications, markConversationNotificationsRead } from '../../services/api/notificationApi'
import { disconnectRealtimeSocket, emitTypingStart, emitTypingStop, isRealtimeSocketConnected } from '../../services/realtime/realtime'
import { playAlertSound, flashDocumentTitle, playCallRing } from '../../services/core/alertNotifier'
import type { AppNotification, AppView, CallHistoryItem, CallSession, ContactUser, Conversation, ConversationMember, GroupJoinRequest, Message, TypingUser } from '../../types'
import { useOfflineQueue } from '../../hooks/chat/useOfflineQueue'
import { useChatData } from '../../hooks/chat/useChatData'
import { useInboxResizer } from '../../hooks/chat/useInboxResizer'
import { useNotificationActions } from '../../hooks/chat/useNotificationActions'
import { useChatCallActions } from '../../hooks/chat/useChatCallActions'
import { useGroupManagement } from '../../hooks/chat/useGroupManagement'
import { useConversationActions } from '../../hooks/chat/useConversationActions'
import { useChatMessageActions } from '../../hooks/chat/useChatMessageActions'
import { useChatRealtime } from '../../hooks/chat/useChatRealtime'
import { useFloatingChatHeads } from '../../hooks/chat/useFloatingChatHeads'
import { useComposerLinkPreview } from '../../hooks/chat/useComposerLinkPreview'
import { getClientEntitlements } from '../../utils/subscriptionPlans'
import type { SearchTab } from '../../utils/searchUtils'
import { buildPostShareUrl } from '../../utils/postShare'
import { sortPinnedMessagesDesc } from '../../utils/messagePinSync'
import { getQueuedMessagesForUser, isQueueItemFlushing, mergeQueuedMessages, mergeLatestMessages, getInitialCompactLayoutState, MESSAGE_PAGE_LIMIT, CONVERSATION_FILTERS } from '../../services/core/offlineQueue'
import type { ConfirmDialogState } from '../../components/ui/ConfirmDialog'
import type { ConversationFilter } from '../../components/panels/InboxPanel'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useTutorialStore } from '../../features/tutorial'
import { fetchAdminStats } from '../../services/api/adminApi'
import {
  createAutoScrollRequest,
  type ChatAutoScrollBehavior,
  type ChatAutoScrollRequest,
} from '../../utils/chatAutoScroll'
import {
  countPendingFriendRequests,
  countUnreadChatMessages,
  countUnreadNotifications,
  isProfileRealtimeEventType,
  type NavBadgeCounts,
} from '../../utils/navBadges'

type ChatAppProps = {
  currentUser: AuthUser | null
  onAccountDeleted: (deletionScheduledAt?: string | null) => void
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
  const vaultState = useVaultState()
  const initialRoute = readAppRouteFromLocation()
  const initialChatQueryParams = readChatQueryParams()
  const { applyModerationToText, isFileBlocked } = useModerationSettings()
  const [activeView, setActiveView] = useState<AppView>(initialRoute.view)
  const [routeProfileId, setRouteProfileId] = useState<string | null>(initialRoute.profileUserId ?? null)
  const [routePostId, setRoutePostId] = useState<string | null>(
    initialRoute.view === 'post' ? (initialRoute.postId ?? null) : null,
  )
  const [routeSearchQuery, setRouteSearchQuery] = useState<string>(
    initialRoute.view === 'search' ? (initialRoute.searchQuery ?? '') : '',
  )
  const [routeSearchTab, setRouteSearchTab] = useState<SearchTab>(
    initialRoute.view === 'search' ? (initialRoute.searchTab ?? 'all') : 'all',
  )
  const [routeMediaTab, setRouteMediaTab] = useState<'image' | 'file' | 'link'>(
    initialRoute.view === 'conversation-media' ? (initialRoute.mediaTab ?? 'image') : 'image',
  )
  const [activeId, setActiveId] = useState(initialRoute.conversationId ?? '')
  const [query, setQuery] = useState(initialRoute.view === 'chat' ? initialChatQueryParams.query : '')
  const [conversationFilter, setConversationFilter] = useState<ConversationFilter>(
    initialRoute.view === 'chat' ? initialChatQueryParams.filter : 'all',
  )
  const [replyingByConversation, setReplyingByConversation] = useState<Record<string, Message | null>>({})
  const [unreadAnchorByConversation, setUnreadAnchorByConversation] = useState<Record<string, string>>({})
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
  const { t } = useTranslation(['chatapp', 'notifications'])

  useEffect(() => {
    if (vaultState.status !== 'unlocked') return
    let cancelled = false
    void import('../../lib/e2ee/KeyManager')
      .then(({ keyManager }) => {
        if (cancelled || !vault.isUnlocked()) return
        return keyManager.initializeKeysIfNeeded(currentUser?.id)
      })
      .catch(() => {
        if (!cancelled) {
          toast.error(
            t('secretKeysUnavailable', {
              defaultValue: 'Không thể truy cập khóa bí mật. Hãy mở thanh kho mã hóa để kiểm tra.',
            }),
          )
        }
      })
    return () => {
      cancelled = true
    }
  }, [currentUser?.id, t, vaultState.status])
  const {
    handleResizerMouseDown,
    inboxWidth,
    isResizing,
    isSidebarOpen,
    setInboxWidth,
    setIsResizing,
    setIsSidebarOpen,
  } = useInboxResizer()
  const [isInboxOpen, setIsInboxOpen] = useState(
    () =>
      getInitialCompactLayoutState() &&
      initialRoute.view === 'chat' &&
      !initialRoute.conversationId,
  )
  const [isDetailOpen, setIsDetailOpen] = useState(false)

  const {
    conversations,
    isConversationsLoading,
    isConversationsError,
    setConversations,
    archivedConversations,
    isArchivedConversationsLoading,
    isArchivedConversationsError,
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
  const replyingTo = activeId && (vaultState.status === 'unlocked' ||
    conversations.find(c => c.id === activeId)?.type !== 'secret') ? replyingByConversation[activeId] ?? null : null
  const allConversationsForDrafts = useMemo(
    () => [...conversations, ...archivedConversations],
    [conversations, archivedConversations],
  )
  const { draft, setDraft, error: draftError } = useVaultDrafts(currentUser?.id, allConversationsForDrafts, activeId)
  useEffect(() => { if (draftError) toast.error(draftError) }, [draftError])

  const isLoading = isConversationsLoading

  const [profileContactToOpen, setProfileContactToOpen] = useState<ContactUser | null>(null)
  const [isProfileClosing, setIsProfileClosing] = useState(false)
  const [browserNotificationPermission, setBrowserNotificationPermission] =
    useState<BrowserNotificationPermission>(() => getBrowserNotificationPermission())
  const [membersByConversation, setMembersByConversation] = useState<Record<string, ConversationMember[]>>({})
  const [groupInviteTokensByConversation, setGroupInviteTokensByConversation] = useState<Record<string, string>>({})
  const [groupJoinRequestsByConversation, setGroupJoinRequestsByConversation] = useState<Record<string, GroupJoinRequest[]>>({})
  const [messagesByConversation, setMessagesByConversation] = useState<Record<string, Message[]>>({})
  const [pinnedMessagesByConversation, setPinnedMessagesByConversation] = useState<Record<string, Message[]>>({})
  useEffect(() => vault.subscribe(() => {
    if (vault.isUnlocked()) return
    const secretIds = new Set(conversationsRef.current.filter(c => c.type === 'secret').map(c => c.id))
    setReplyingByConversation({})
    setMessagesByConversation(current => Object.fromEntries(Object.entries(current).filter(([id, items]) =>
      !secretIds.has(id) && !items.some(m => m.isE2ee),
    )))
    setPinnedMessagesByConversation(current => Object.fromEntries(Object.entries(current).filter(([id, items]) =>
      !secretIds.has(id) && !items.some(m => m.isE2ee),
    )))
    setMessagePaginationByConversation(current => Object.fromEntries(Object.entries(current).filter(([id]) => !secretIds.has(id))))
    setIsSending(false)
  }), [])
  const typingStopTimerRef = useRef<number | null>(null)
  const lastSentTypingRef = useRef<{ conversationId: string; isTyping: boolean } | null>(null)
  const lastAutoScrolledConversationIdRef = useRef('')
  const activeIdRef = useRef(activeId)
  const activeViewRef = useRef(activeView)
  activeViewRef.current = activeView
  const onIncomingConversationMessageRef = useRef<
    ((conversationId: string, nextConversations: Conversation[]) => void) | null
  >(null)
  const loadingMessageIdsRef = useRef(new Set<string>())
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

  const [autoScrollRequest, setAutoScrollRequest] = useState<ChatAutoScrollRequest | null>(null)

  const requestAutoScrollToLatest = useCallback((behavior: ChatAutoScrollBehavior = 'smooth') => {
    setAutoScrollRequest((current) => createAutoScrollRequest(current, behavior))
  }, [])

  const clearAutoScrollRequest = useCallback(() => {
    setAutoScrollRequest(null)
  }, [])

  useEffect(() => {
    if (!activeId || lastAutoScrolledConversationIdRef.current === activeId) {
      return
    }

    lastAutoScrolledConversationIdRef.current = activeId
    requestAutoScrollToLatest('auto')
  }, [activeId, requestAutoScrollToLatest])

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
      const localized = localizeServerMessage(text)
      if (!localized) return
      if (tone === 'error') {
        toast.error(localized, id ? { id } : undefined)
      } else {
        toast.success(localized, id ? { id } : undefined)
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
  const messagePaginationRef = useRef(messagePaginationByConversation)
  messagePaginationRef.current = messagePaginationByConversation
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


  const canNotifyConversation = useCallback((conversationId: string) => {
    return (
      document.visibilityState === 'hidden' ||
      activeViewRef.current !== 'chat' ||
      activeIdRef.current !== conversationId
    )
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

        const display = formatNotificationDisplay(notification, (key, opts) =>
          t(`notifications:${key}`, opts),
        )
        showDedupedBrowserNotification(`notification:${notification.id}`, display.title, {
          body: display.body,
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
      if (
        document.visibilityState === 'hidden' ||
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        isRealtimeSocketConnected()
      ) {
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

  const handleIncomingConversationMessageStable = useCallback(
    (conversationId: string, nextConversations: Conversation[]) => {
      onIncomingConversationMessageRef.current?.(conversationId, nextConversations)
    },
    [],
  )

  const isAdminOrOwner = currentUser?.role === 'admin' || currentUser?.role === 'owner'
  const [unseenProfileCount, setUnseenProfileCount] = useState(0)
  const [unseenContactsCount, setUnseenContactsCount] = useState(0)
  const [unseenSettingsCount, setUnseenSettingsCount] = useState(0)
  const [adminAlertBadgeCount, setAdminAlertBadgeCount] = useState(0)

  const refreshAdminBadgeCount = useCallback(async () => {
    const role = currentUser?.role
    if (role !== 'admin' && role !== 'owner') {
      setAdminAlertBadgeCount(0)
      return
    }
    try {
      const adminStats = await fetchAdminStats('7days')
      const nextTotal = (Number(adminStats.alertCount) || 0) + (Number(adminStats.openSupportTickets) || 0)
      setAdminAlertBadgeCount(nextTotal)
      window.dispatchEvent(
        new CustomEvent('admin:alerts-synced', {
          detail: {
            alertCount: Number(adminStats.alertCount) || 0,
            pendingMessageReports: Number(adminStats.pendingMessageReports) || 0,
            pendingUserReports: Number(adminStats.pendingUserReports) || 0,
            openSupportTickets: Number(adminStats.openSupportTickets) || 0,
          },
        }),
      )
    } catch {
      // Non-fatal: nav badge keeps previous count on transient failure
    }
  }, [currentUser?.role])

  useEffect(() => {
    setUnseenProfileCount(0)
    setUnseenContactsCount(0)
    setUnseenSettingsCount(0)
    if (!isAdminOrOwner) {
      setAdminAlertBadgeCount(0)
      return
    }
    void refreshAdminBadgeCount()
  }, [currentUser?.id, isAdminOrOwner, refreshAdminBadgeCount])

  useEffect(() => {
    const handleAdminAlertsWindow = (event: Event) => {
      const detail = (event as CustomEvent<{ count?: number }>).detail
      if (typeof detail?.count === 'number') {
        setAdminAlertBadgeCount(Math.max(0, detail.count))
        return
      }
      void refreshAdminBadgeCount()
    }
    const handleSettingsRealtime = () => {
      if (activeViewRef.current !== 'settings') {
        setUnseenSettingsCount((prev) => prev + 1)
      }
    }
    window.addEventListener('admin:alerts-changed', handleAdminAlertsWindow)
    window.addEventListener('system:settings-updated', handleSettingsRealtime)
    window.addEventListener('auth:role-updated', handleSettingsRealtime)
    return () => {
      window.removeEventListener('admin:alerts-changed', handleAdminAlertsWindow)
      window.removeEventListener('system:settings-updated', handleSettingsRealtime)
      window.removeEventListener('auth:role-updated', handleSettingsRealtime)
    }
  }, [refreshAdminBadgeCount])

  const handleProfileRealtimeEvent = useCallback((eventType: string) => {
    if (activeViewRef.current === 'profile') return
    if (isProfileRealtimeEventType(eventType)) {
      setUnseenProfileCount((prev) => prev + 1)
    }
  }, [])

  const handleContactsRealtimeEvent = useCallback(
    (payload?: { eventType?: string; actorUserId?: string }) => {
      if (activeViewRef.current === 'contacts') return
      if (payload?.eventType === 'contact:accepted') {
        const myPublicId = currentUserIdRef.current ? String(currentUserIdRef.current) : ''
        const myNumId = currentUserNumericIdRef?.current ? String(currentUserNumericIdRef.current) : ''
        const actorId = payload.actorUserId ? String(payload.actorUserId) : ''
        const isSelfActor = Boolean(actorId && ((myPublicId && actorId === myPublicId) || (myNumId && actorId === myNumId)))
        if (!isSelfActor) {
          setUnseenContactsCount((prev) => prev + 1)
        }
      }
    },
    [],
  )

  const handleAdminAlertsChangedRealtime = useCallback(() => {
    void refreshAdminBadgeCount()
  }, [refreshAdminBadgeCount])

  useChatRealtime({
    activeIdRef,
    activeCallRef,
    currentUserIdRef,
    currentUserNumericIdRef,
    conversationsRef,
    locallyDisbandedConversationIdsRef,
    setConversations,
    setMessagesByConversation,
    setPinnedMessagesByConversation,
    setMessagePaginationByConversation,
    setMembersByConversation,
    setActiveId,
    setIsDetailOpen,
    requestAutoScrollToLatest,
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
    onIncomingConversationMessage: handleIncomingConversationMessageStable,
    onProfileRealtimeEvent: handleProfileRealtimeEvent,
    onContactsRealtimeEvent: handleContactsRealtimeEvent,
    onAdminAlertsChanged: handleAdminAlertsChangedRealtime,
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



  useEffect(() => {
    if (activeView === 'profile') setUnseenProfileCount(0)
    if (activeView === 'contacts') setUnseenContactsCount(0)
    if (activeView === 'settings') setUnseenSettingsCount(0)
    if (activeView === 'admin' && isAdminOrOwner) {
      void refreshAdminBadgeCount()
    }
  }, [activeView, isAdminOrOwner, refreshAdminBadgeCount])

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
      setRoutePostId(route.view === 'post' ? (route.postId ?? null) : null)
      setRouteSearchQuery(route.view === 'search' ? (route.searchQuery ?? '') : '')
      setRouteSearchTab(route.view === 'search' ? (route.searchTab ?? 'all') : 'all')
      setRouteMediaTab(route.view === 'conversation-media' ? (route.mediaTab ?? 'image') : 'image')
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

  const invalidDeepLinkNotifiedRef = useRef<string | null>(null)

  useEffect(() => {
    if (activeView !== 'chat' || isConversationsLoading || isConversationsError) {
      return
    }

    if (!activeId) {
      invalidDeepLinkNotifiedRef.current = null
      return
    }

    const hasActiveConversation =
      conversations.some((conversation) => conversation.id === activeId) ||
      archivedConversations.some((conversation) => conversation.id === activeId)

    if (hasActiveConversation) {
      invalidDeepLinkNotifiedRef.current = null
      return
    }

    if (isArchivedConversationsLoading || isArchivedConversationsError) {
      return
    }

    if (invalidDeepLinkNotifiedRef.current !== activeId) {
      invalidDeepLinkNotifiedRef.current = activeId
      pushToast(
        t('conversationNotFoundFallback', {
          defaultValue: 'Không tìm thấy cuộc trò chuyện hoặc bạn không có quyền truy cập',
        }),
        'error',
      )
    }

    const nextConversationId = conversations[0]?.id ?? ''
    if (nextConversationId !== activeId) {
      setActiveId(nextConversationId)
      setPageErrorMessage('')
    }

    const nextPath = appendChatQueryParams(
      toAppPath({ view: 'chat', conversationId: nextConversationId || undefined }),
      { filter: conversationFilter, query },
    )

    if (`${window.location.pathname}${window.location.search}` !== nextPath) {
      window.history.replaceState(null, '', nextPath)
    }
  }, [
    activeId,
    activeView,
    archivedConversations,
    conversationFilter,
    conversations,
    isArchivedConversationsError,
    isArchivedConversationsLoading,
    isConversationsError,
    isConversationsLoading,
    pushToast,
    query,
    t,
  ])

  const ensureConversationMessagesLoaded = useCallback(
    async (conversationId: string, options: { force?: boolean; reportError?: boolean } = {}) => {
      if (!conversationId) return
      if (!options.force && messagePaginationRef.current[conversationId]) {
        return
      }
      if (loadingMessageIdsRef.current.has(conversationId)) {
        return
      }
      loadingMessageIdsRef.current.add(conversationId)
      try {
        const [messagePage, serverPinnedMessages] = await Promise.all([
          fetchMessagesPage(conversationId, { limit: MESSAGE_PAGE_LIMIT }),
          fetchPinnedMessages(conversationId).catch(() => null),
        ])
        if (serverPinnedMessages !== null) {
          setPinnedMessagesByConversation((current) => ({
            ...current,
            [conversationId]: sortPinnedMessagesDesc(serverPinnedMessages),
          }))
        }
        const queued = await getQueuedMessagesForUser(currentUserIdRef.current)
        const queuedMessages = queued
          .filter((queuedItem) => queuedItem.conversationId === conversationId)
          .map((queuedItem) => ({
            ...queuedItem.message,
            state: isQueueItemFlushing(queuedItem.message.id)
              ? ('sending' as const)
              : ('failed' as const),
          }))

        setMessagesByConversation((current) => ({
          ...current,
          [conversationId]: mergeLatestMessages(
            mergeQueuedMessages(current[conversationId] ?? [], queuedMessages),
            mergeQueuedMessages(messagePage.messages, queuedMessages),
          ),
        }))
        setMessagePaginationByConversation((current) => ({
          ...current,
          [conversationId]: {
            hasMore: current[conversationId]?.hasMore ?? messagePage.hasMore,
            isLoadingOlder: false,
            nextCursor: current[conversationId]?.nextCursor ?? messagePage.nextCursor,
          },
        }))

        const latestIncomingMessage = [...messagePage.messages]
          .reverse()
          .find((message: any) => message.author === 'them')
        if (latestIncomingMessage?.id) {
          syncDeliveredReceipts(conversationId, latestIncomingMessage.id).catch(() => undefined)
        }
      } catch (error) {
        if (options.reportError) {
          setPageErrorMessage(error instanceof Error ? error.message : t('loadMessagesErr'))
        }
      } finally {
        loadingMessageIdsRef.current.delete(conversationId)
      }
    },
    [syncDeliveredReceipts, t],
  )

  useEffect(() => {
    if (!activeId || messagePaginationByConversation[activeId]) {
      return
    }
    void ensureConversationMessagesLoaded(activeId, { reportError: true })
  }, [activeId, ensureConversationMessagesLoaded, messagePaginationByConversation])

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
  const pinnedMessages = useMemo(() => {
    if (activeId && Object.prototype.hasOwnProperty.call(pinnedMessagesByConversation, activeId)) {
      return pinnedMessagesByConversation[activeId]
    }
    return sortPinnedMessagesDesc(messages.filter((message) => message.isPinned))
  }, [activeId, messages, pinnedMessagesByConversation])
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

  const ensureConversationMessagesLoadedForBubble = useCallback(
    async (conversationId: string, options?: { force?: boolean }) => {
      await ensureConversationMessagesLoaded(conversationId, {
        force: Boolean(options?.force && messagePaginationRef.current[conversationId]),
      })
    },
    [ensureConversationMessagesLoaded],
  )

  const tierEntitlements = getClientEntitlements(currentUser?.planTier, currentUser?.role)
  const floatingChatHeads = useFloatingChatHeads({
    accountId: currentUser?.id,
    conversations,
    isConversationsReady: !isConversationsLoading,
    activeView,
    activeId,
    maxBubblesDesktop: tierEntitlements.maxFloatingBubblesDesktop,
    maxBubblesMobile: tierEntitlements.maxFloatingBubblesMobile,
    ensureConversationMessagesLoaded: ensureConversationMessagesLoadedForBubble,
    markConversationReadDeduped,
  })
  onIncomingConversationMessageRef.current = floatingChatHeads.handleIncomingConversationForBubble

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
    () => countUnreadNotifications(notifications),
    [notifications],
  )

  const navBadgeCounts = useMemo<NavBadgeCounts>(
    () => ({
      chat: countUnreadChatMessages(conversations),
      contacts: countPendingFriendRequests(friendRequests) + unseenContactsCount,
      profile: unseenProfileCount,
      admin: isAdminOrOwner ? adminAlertBadgeCount : 0,
      notifications: notificationBadgeCount,
      settings: unseenSettingsCount,
    }),
    [
      adminAlertBadgeCount,
      conversations,
      friendRequests,
      isAdminOrOwner,
      notificationBadgeCount,
      unseenContactsCount,
      unseenProfileCount,
      unseenSettingsCount,
    ],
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

  useEffect(() => {
    window.dispatchEvent(new Event('app:route-changed'))
  }, [activeView, activeId, routeProfileId, routePostId, routeSearchQuery, routeSearchTab, routeMediaTab])

  function handleOpenConversationMedia(
    conversationId?: string | null,
    tab: 'image' | 'file' | 'link' = 'image',
  ) {
    const targetId = (conversationId || activeIdRef.current || '').trim()
    if (!targetId) return
    setActiveId(targetId)
    setRouteMediaTab(tab)
    setActiveView('conversation-media')
    window.history.pushState(
      null,
      '',
      toAppPath({ view: 'conversation-media', conversationId: targetId, mediaTab: tab }),
    )
  }

  function handleChangeConversationMediaTab(tab: 'image' | 'file' | 'link') {
    setRouteMediaTab(tab)
    const targetId = activeIdRef.current || activeId
    if (!targetId) return
    window.history.replaceState(
      null,
      '',
      toAppPath({ view: 'conversation-media', conversationId: targetId, mediaTab: tab }),
    )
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

  function handleOpenPostFromSearch(profileSlug: string, postId: string) {
    setProfileContactToOpen(null)
    const normalizedSlug = profileSlug.trim().replace(/^@/, '')
    if (!normalizedSlug) return
    const targetUrl = buildPostShareUrl('', normalizedSlug, postId)
    window.history.pushState(null, '', targetUrl)
    setActiveView('profile')
    setRouteProfileId(normalizedSlug)
  }

  function handleOpenPostDetail(postId: string) {
    const cleaned = postId.trim()
    if (!cleaned) return
    setProfileContactToOpen(null)
    setRouteProfileId(null)
    setRoutePostId(cleaned)
    setActiveView('post')
    window.history.pushState(null, '', toAppPath({ view: 'post', postId: cleaned }))
  }

  function handleOpenSearch(
    nextQuery: string,
    tab: SearchTab = 'all',
    options?: { replace?: boolean },
  ) {
    setProfileContactToOpen(null)
    const cleaned = nextQuery.trim().replace(/\s+/g, ' ').slice(0, 100)
    const safeTab: SearchTab = tab === 'people' || tab === 'posts' || tab === 'chats' ? tab : 'all'
    setRouteProfileId(null)
    setRouteSearchQuery(cleaned)
    setRouteSearchTab(safeTab)
    setActiveView('search')
    const targetPath = toAppPath({
      view: 'search',
      searchQuery: cleaned,
      searchTab: safeTab,
    })
    if (options?.replace) {
      window.history.replaceState(null, '', targetPath)
    } else {
      window.history.pushState(null, '', targetPath)
    }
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

  const {
    isLoadingMoreNotifications,
    handleEnableBrowserNotifications,
    handleOpenNotification,
    handleMarkSingleNotificationRead,
    handleLoadMoreNotifications,
    handleAcceptFriendRequestFromNotification,
    handleDeclineFriendRequestFromNotification,
    handleMarkAllNotificationsRead,
    handleDeleteNotification,
    handleClearAllNotifications,
  } = useNotificationActions({
    notifications,
    notificationsHasMore,
    hasSyncedWebPushRef,
    pushToast,
    setBrowserNotificationPermission,
    setFriendRequests,
    setFriends,
    setNotifications,
    setNotificationsHasMore,
    handleAcceptedFriend,
    handleOpenContacts,
    handleOpenProfile,
    handleSelectConversation,
    handleSelectConversationMessage,
    t,
  })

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

  const composerLinkPreview = useComposerLinkPreview(draft, {
    disabled: !activeConversation || activeConversation.type === 'secret' || Boolean(activeConversation.blocked),
    conversationId: activeConversation?.id,
  })

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const linkPreviewMeta = composerLinkPreview.getSubmitMetadata(draft)
    composerLinkPreview.reset()
    await sendActiveConversationMessage(draft, true, undefined, linkPreviewMeta)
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

  const {
    handleStartCall,
    handleStartDirectCall,
    handleJoinActiveCall,
  } = useChatCallActions({
    activeCallRef,
    activeConversation,
    activeConversationCall,
    activeId,
    conversationsRef,
    currentUserId: currentUser?.id,
    isStartingCallRef,
    socketStatus,
    pushToast,
    setActiveCall,
    setActiveConversationCall,
    setActiveId,
    setActiveView,
    setConversations,
    setErrorMessage,
    t,
  })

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
        handleSyncGroupInviteToken,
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
        currentUserId: currentUser?.id,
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

      const { handleDeleteMessage, handleRecallMessage, handleEditMessage, handleForwardMessage, handleReportMessage, handleSendGif, handleToggleMessagePin, handleRemoveMessageReaction, handleRetryMessage, handleDiscardFailedMessage, handleLoadOlderMessages, handleSendQuickMessage, handleSendPoll, handleVotePoll, handleClosePoll, handleMarkAttachmentViewedOnce, handleToggleMessageReaction, handleUploadAttachment, handleSearchMessages, handleJumpToMessage, handleSendSticker, sendConversationMessage, sendActiveConversationMessage } = useChatMessageActions({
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
        setPinnedMessagesByConversation,
        setMessagePaginationByConversation,
        setReplyingTo,
        requestAutoScrollToLatest,
      });

  async function handleResetE2eeSession(peerNumericId?: string | number) {
    const fallbackPeer =
      activeConversation?.userId ||
      activeMembers.find((member) => String(member.id) !== String(currentUser?.id))?.userId
    const targetNumericId = peerNumericId ?? fallbackPeer
    if (!targetNumericId) {
      pushToast(
        t('secretChatNoPeer', { defaultValue: 'Không tìm thấy khóa người nhận trong hội thoại bí mật' }),
        'error',
      )
      return
    }
    try {
      const { e2eeEngine } = await import('../../lib/e2ee/E2EEEngine')
      await e2eeEngine.resetPeerSession(targetNumericId)
      pushToast(
        t('e2eeSessionResetSuccess', { defaultValue: 'Đã làm mới phiên mã hóa đầu cuối' }),
        'info',
      )
    } catch {
      pushToast(
        t('e2eeSessionResetErr', { defaultValue: 'Không thể làm mới phiên mã hóa' }),
        'error',
      )
    }
  }

  const handleSendBubbleMessage = useCallback(
    async (conversationId: string, textValue: string): Promise<boolean> => {
      const targetConversation = conversationsRef.current.find((c) => c.id === conversationId)
      if (!targetConversation) return false
      return sendConversationMessage(targetConversation, textValue, {
        clearDraft: false,
        useReplyContext: false,
        scrollMainToLatest: conversationId === activeIdRef.current,
      })
    },
    [sendConversationMessage],
  )

  const handleUpdateMessageCommentCount = useCallback(
    (conversationId: string, messageId: string, totalCount: number) => {
      const nextCount = Math.max(0, totalCount)
      setMessagesByConversation((current) => {
        const list = current[conversationId]
        if (!list) return current
        const idx = list.findIndex((item) => item.id === messageId)
        if (idx === -1 || list[idx].commentCount === nextCount) return current
        const nextList = [...list]
        nextList[idx] = { ...nextList[idx], commentCount: nextCount }
        return { ...current, [conversationId]: nextList }
      })
    },
    [],
  )

  return {
    filteredConversations,
    activeView, setActiveView, routeProfileId, setRouteProfileId, routePostId, setRoutePostId, routeSearchQuery, routeSearchTab, routeMediaTab, activeId, setActiveId, query, setQuery, conversationFilter, setConversationFilter,
    draft, setDraft, replyingTo, setReplyingTo, focusedMessageId, setFocusedMessageId,
    isSidebarOpen, setIsSidebarOpen, inboxWidth, setInboxWidth, isResizing, setIsResizing, isInboxOpen, setIsInboxOpen, isDetailOpen, setIsDetailOpen,
    conversations, isConversationsLoading, setConversations, archivedConversations, setArchivedConversations, friends, setFriends, friendRequests, setFriendRequests, notifications, notificationsHasMore, isNotificationsLoading, isNotificationsError, refetchNotifications, isLoadingMoreNotifications, setNotifications,
    profileContactToOpen, setProfileContactToOpen, isProfileClosing, setIsProfileClosing, browserNotificationPermission, setBrowserNotificationPermission,
    membersByConversation, groupInviteTokensByConversation, groupJoinRequestsByConversation, messagesByConversation,
    messagePaginationByConversation, isSending, isCreatingGroup, setIsCreatingGroup, isUploadingAttachment, busyMessageId, busyConversationAction, confirmDialog, setConfirmDialog, isConfirming,
    readSyncKey, pageErrorMessage, typingByConversation, typingUsersByConversation, socketStatus, isChatAtBottomRef, restrictedContacts, unreadAnchorMessageId, activeCall, activeConversationCall, setActiveCall, autoScrollRequest, requestAutoScrollToLatest, clearAutoScrollRequest, handleJoinActiveCall,
    activeConversation, messages, activeMessagePagination, hasOlderMessages, isLoadingOlderMessages, pinnedMessages, activeMembers, activeGroupInviteToken, activeGroupJoinRequests, activeMemberRole, canManageActiveGroup,
    activeCallHistory: activeId ? (callHistoryByConversation[activeId] || []) : [],
    isLoading, notificationBadgeCount, navBadgeCounts,
    handleAcceptedFriend, handleEnableBrowserNotifications, handleChangeView, handleOpenConversationMedia, handleChangeConversationMediaTab, handleOpenProfile, handleOpenPostFromSearch, handleOpenPostDetail, handleOpenSearch, handleOpenContacts, handleOpenActiveContactProfile, closeContactProfile, handleSelectConversation, handleOpenNotification, handleMarkSingleNotificationRead, handleLoadMoreNotifications, handleAcceptFriendRequestFromNotification, handleDeclineFriendRequestFromNotification, handleMarkAllNotificationsRead, handleDeleteNotification, handleClearAllNotifications, handleDraftChange, handleSubmit, handleConfirmDialog, handleOpenPinnedMessage, handleSelectConversationMessage, handleStartCall, handleStartDirectCall, handleResetE2eeSession, handleLogout, handleResizerMouseDown, pushToast,
    handleUpdateGroup, handleAddMember, handleRemoveMember, handleUpdateMemberNickname, handleUpdateMemberRole, handleTransferOwner, handleCopyGroupInviteLink, handleResetGroupInviteLink, handleSyncGroupInviteToken, handleReviewGroupJoinRequest, handleLeaveGroup, handleDisbandGroup,
    handleDeleteConversation, handleRestoreConversation, handleArchiveConversation, handleArchiveConversationById, handleStartDirectMessage, handleStartSecretChat, handleTogglePinConversation, handleToggleMuted, handleToggleRestricted, handleUpdateThemeColor, handleUpdateGroupSettings, handleToggleMarkUnread, handleAcceptMessageRequest, handleDeclineMessageRequest, handleToggleBlocked, handleCreateGroup, handleUpdateContactNickname, handleTogglePinned, handleUpdateBackground, handleUpdateQuickEmoji,
    handleDeleteMessage, handleRecallMessage, handleEditMessage, handleForwardMessage, handleReportMessage, handleSendGif, handleToggleMessagePin, handleRemoveMessageReaction, handleRetryMessage, handleDiscardFailedMessage, handleLoadOlderMessages, handleSendQuickMessage, handleSendPoll, handleVotePoll, handleClosePoll, handleMarkAttachmentViewedOnce, handleToggleMessageReaction, handleUploadAttachment, handleSearchMessages, handleJumpToMessage, handleSendSticker, sendActiveConversationMessage, handleSendBubbleMessage,
    markConversationReadDeduped, floatingChatHeads, composerLinkPreview, handleUpdateMessageCommentCount,
    isVaultUnlocked: vaultState.status === 'unlocked' && vaultState.accountId === String(currentUser?.id ?? ''),
    t
  }
}
