import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getRealtimeSocket, subscribeRealtimeSocketChange } from '../../services/realtime/realtime'
import { expireSession } from '../../services/api/apiClient'
import { fetchConversations, fetchMessagesPage, fetchConversationMembers, fetchPinnedMessages, markConversationRead } from '../../services/api/chatApi'
import { mergeLatestMessages, removeQueuedMessagesForConversation } from '../../services/core/offlineQueue'
import { fetchFriends, fetchIncomingRequests } from '../../services/api/contactApi'
import { fetchNotifications } from '../../services/api/notificationApi'
import { toAppPath } from '../../services/core/appRoutes'
import type { ChatAutoScrollBehavior } from '../../utils/chatAutoScroll'
import type { Conversation, ConversationMember, ContactUser, AppNotification, CallSession, Message, TypingUser } from '../../types'
import type { CallSignalPayload } from '../../services/realtime/callRealtime'
import { declineRealtimeCall } from '../../services/realtime/callRealtime'
import { MESSAGE_PAGE_LIMIT } from '../../services/core/offlineQueue'
import { localizeServerMessage } from '../../utils/localizeServerMessage'
import {
  RECALLED_MESSAGE_SENTINEL,
  applyMessageRecalledToList,
} from '../../utils/messageRecall'
import { removeE2eePlaintext } from '../../lib/e2ee/e2eePlaintextCache'
import { emitChatMediaChanged } from '../../utils/chatEvents'
import { applyPresenceToMembers } from '../../utils/groupPresence'
import {
  applyPinStateToMessages,
  removeMessageFromPinnedList,
  sortPinnedMessagesDesc,
  type MessagePinChangePayload,
} from '../../utils/messagePinSync'

const FINISHED_CALL_STATUSES: CallSession['status'][] = ['declined', 'missed', 'cancelled', 'completed', 'failed']
const ROOM_MEMBERSHIP_SYNC_EVENTS = new Set([
  'group:created',
  'group:members',
  'group:join:reviewed',
  'message_request:accepted',
])
const MEMBER_SYNC_EVENTS = new Set([
  'group:members',
  'group:join:reviewed',
  'group:member:role',
  'group:member:nickname',
  'group:owner:transferred',
])

export type UseChatRealtimeProps = {
  activeIdRef: React.MutableRefObject<string>
  activeCallRef?: React.MutableRefObject<CallSession | null>
  currentUserIdRef: React.MutableRefObject<string | undefined>
  currentUserNumericIdRef?: React.MutableRefObject<number | string | undefined>
  conversationsRef: React.MutableRefObject<Conversation[]>
  locallyDisbandedConversationIdsRef: React.MutableRefObject<Set<string>>
  setConversations: React.Dispatch<React.SetStateAction<Conversation[]>>
  setMessagesByConversation: React.Dispatch<React.SetStateAction<Record<string, Message[]>>>
  setPinnedMessagesByConversation?: React.Dispatch<React.SetStateAction<Record<string, Message[]>>>
  setMessagePaginationByConversation: React.Dispatch<React.SetStateAction<Record<string, { hasMore: boolean; isLoadingOlder: boolean; nextCursor: string | null }>>>
  setMembersByConversation: React.Dispatch<React.SetStateAction<Record<string, ConversationMember[]>>>
  setActiveId: (id: string) => void
  setIsDetailOpen: (isOpen: boolean) => void
  requestAutoScrollToLatest: (behavior?: ChatAutoScrollBehavior) => void
  pushToast: (message: string) => void
  setFriends: React.Dispatch<React.SetStateAction<ContactUser[]>>
  setFriendRequests: React.Dispatch<React.SetStateAction<ContactUser[]>>
  setNotifications: React.Dispatch<React.SetStateAction<AppNotification[]>>
  setActiveCall: React.Dispatch<React.SetStateAction<CallSession | null>>
  setActiveConversationCall?: React.Dispatch<React.SetStateAction<CallSession | null>>
  loadCallHistory: (conversationId: string) => Promise<any>
  syncDeliveredReceipts: (conversationId: string) => Promise<void>
  notifyConversationUpdate: (conversationId: string, nextConversations: Conversation[]) => void
  notifyAppNotifications: (nextNotifications: AppNotification[]) => void
  showDedupedBrowserNotification: (key: string, title: string, options?: any) => void
  setTypingByConversation?: React.Dispatch<React.SetStateAction<Record<string, boolean>>>
  setTypingUsersByConversation?: React.Dispatch<React.SetStateAction<Record<string, TypingUser[]>>>
  onGroupJoinRequestsChanged?: (conversationId: string) => void
  onIncomingConversationMessage?: (conversationId: string, nextConversations: Conversation[]) => void
  onProfileRealtimeEvent?: (eventType: string) => void
  onContactsRealtimeEvent?: (payload?: { eventType?: string; actorUserId?: string }) => void
  onAdminAlertsChanged?: (payload?: { source?: string }) => void
  onSocketStatusChange?: (status: 'connected' | 'reconnecting' | 'disconnected') => void
  isChatAtBottomRef?: React.MutableRefObject<boolean>
}

export function useChatRealtime({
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
  onGroupJoinRequestsChanged,
  onIncomingConversationMessage,
  onProfileRealtimeEvent,
  onContactsRealtimeEvent,
  onAdminAlertsChanged,
  onSocketStatusChange,
  isChatAtBottomRef,
}: UseChatRealtimeProps) {
  const { t } = useTranslation('chatapp')
  const onAdminAlertsChangedRef = useRef(onAdminAlertsChanged)
  onAdminAlertsChangedRef.current = onAdminAlertsChanged
  const wasDisconnectedRef = useRef(false)
  const [socketVersion, setSocketVersion] = useState(0)

  useEffect(() => {
    return subscribeRealtimeSocketChange(() => {
      setSocketVersion((v) => v + 1)
    })
  }, [])

  useEffect(() => {
    const socket = getRealtimeSocket()

    if (!socket) {
      return
    }

    const realtimeSocket = socket
    const pinnedFetchSeqMap = new Map<string, number>()

    async function refreshPinnedMessages(conversationId: string) {
      if (!conversationId || !setPinnedMessagesByConversation) return
      const nextSeq = (pinnedFetchSeqMap.get(conversationId) ?? 0) + 1
      pinnedFetchSeqMap.set(conversationId, nextSeq)
      try {
        const serverPinned = await fetchPinnedMessages(conversationId)
        if (pinnedFetchSeqMap.get(conversationId) !== nextSeq) return
        setPinnedMessagesByConversation((current) => ({
          ...current,
          [conversationId]: sortPinnedMessagesDesc(serverPinned),
        }))
        const pinnedById = new Map(serverPinned.map((m) => [m.id, m]))
        setMessagesByConversation((current) => {
          const list = current[conversationId]
          if (!list || list.length === 0) return current
          let changed = false
          const nextList = list.map((msg) => {
            const matchedPin = pinnedById.get(msg.id)
            if (matchedPin) {
              if (
                msg.isPinned &&
                msg.pinnedAt === matchedPin.pinnedAt &&
                msg.pinnedBy === matchedPin.pinnedBy
              ) {
                return msg
              }
              changed = true
              return {
                ...msg,
                isPinned: true,
                pinnedAt: matchedPin.pinnedAt,
                pinnedBy: matchedPin.pinnedBy,
              }
            }
            if (msg.isPinned) {
              changed = true
              return { ...msg, isPinned: false, pinnedAt: undefined, pinnedBy: undefined }
            }
            return msg
          })
          return changed ? { ...current, [conversationId]: nextList } : current
        })
      } catch {
        // Ignore transient network errors; next event or conversation open will resync.
      }
    }

    const REALTIME_REFETCH_COALESCE_MS = 200
    let conversationsRefreshTimer: number | null = null
    const pendingNotifyConvIds = new Set<string>()
    const pendingIncomingConvIds = new Set<string>()
    let activeRefreshTimer: number | null = null
    let pendingActiveRefresh: { conversationId: string; notifyBubble: boolean } | null = null
    let contactsRefreshTimer: number | null = null
    let notificationsRefreshTimer: number | null = null
    let pendingNotifyAppNotifications = false

    function scheduleConversationsRefresh(options?: {
      notifyConversationId?: string
      incomingConversationId?: string
    }) {
      if (options?.notifyConversationId) {
        pendingNotifyConvIds.add(options.notifyConversationId)
      }
      if (options?.incomingConversationId) {
        pendingIncomingConvIds.add(options.incomingConversationId)
      }
      if (conversationsRefreshTimer !== null) {
        window.clearTimeout(conversationsRefreshTimer)
      }
      conversationsRefreshTimer = window.setTimeout(() => {
        conversationsRefreshTimer = null
        const notifyIds = Array.from(pendingNotifyConvIds)
        const incomingIds = Array.from(pendingIncomingConvIds)
        pendingNotifyConvIds.clear()
        pendingIncomingConvIds.clear()
        fetchConversations()
          .then((nextConversations) => {
            setConversations(nextConversations)
            for (const id of notifyIds) {
              notifyConversationUpdate(id, nextConversations)
            }
            for (const id of incomingIds) {
              onIncomingConversationMessage?.(id, nextConversations)
            }
          })
          .catch(() => undefined)
      }, REALTIME_REFETCH_COALESCE_MS)
    }

    function scheduleActiveConversationRefresh(conversationId: string, notifyBubbleOnUpdate = false) {
      if (pendingActiveRefresh && pendingActiveRefresh.conversationId === conversationId) {
        pendingActiveRefresh.notifyBubble = pendingActiveRefresh.notifyBubble || notifyBubbleOnUpdate
      } else {
        pendingActiveRefresh = { conversationId, notifyBubble: notifyBubbleOnUpdate }
      }
      if (activeRefreshTimer !== null) {
        window.clearTimeout(activeRefreshTimer)
      }
      activeRefreshTimer = window.setTimeout(() => {
        activeRefreshTimer = null
        const target = pendingActiveRefresh
        pendingActiveRefresh = null
        if (!target) return
        refreshActiveConversation(target.conversationId, target.notifyBubble).catch(() => undefined)
      }, 180)
    }

    function scheduleContactsRefresh() {
      if (contactsRefreshTimer !== null) {
        window.clearTimeout(contactsRefreshTimer)
      }
      contactsRefreshTimer = window.setTimeout(() => {
        contactsRefreshTimer = null
        Promise.all([fetchFriends(), fetchIncomingRequests(), fetchConversations()])
          .then(([nextFriends, nextFriendRequests, nextConversations]) => {
            setFriends(nextFriends)
            setFriendRequests(nextFriendRequests)
            setConversations(nextConversations)
          })
          .catch(() => undefined)
      }, REALTIME_REFETCH_COALESCE_MS)
    }

    function scheduleNotificationsRefresh(withAppNotify = false) {
      pendingNotifyAppNotifications = pendingNotifyAppNotifications || withAppNotify
      if (notificationsRefreshTimer !== null) {
        window.clearTimeout(notificationsRefreshTimer)
      }
      notificationsRefreshTimer = window.setTimeout(() => {
        notificationsRefreshTimer = null
        const shouldNotifyApp = pendingNotifyAppNotifications
        pendingNotifyAppNotifications = false
        fetchNotifications()
          .then((nextNotifications) => {
            setNotifications(nextNotifications)
            if (shouldNotifyApp) {
              notifyAppNotifications(nextNotifications)
            }
          })
          .catch(() => undefined)
      }, REALTIME_REFETCH_COALESCE_MS)
    }

    async function refreshActiveConversation(
      conversationId: string,
      notifyBubbleOnUpdate = false,
    ) {
      const [nextConversations, nextMessagePage, members] = await Promise.all([
        fetchConversations(),
        fetchMessagesPage(conversationId, { limit: MESSAGE_PAGE_LIMIT }),
        fetchConversationMembers(conversationId),
      ])

      setConversations(nextConversations)
      notifyConversationUpdate(conversationId, nextConversations)
      if (notifyBubbleOnUpdate) {
        onIncomingConversationMessage?.(conversationId, nextConversations)
      }
      setMessagesByConversation((current) => ({
        ...current,
        [conversationId]: mergeLatestMessages(current[conversationId] ?? [], nextMessagePage.messages),
      }))
      setMessagePaginationByConversation((current) => ({
        ...current,
        [conversationId]: {
          hasMore: current[conversationId]?.hasMore ?? nextMessagePage.hasMore,
          isLoadingOlder: false,
          nextCursor: current[conversationId]?.nextCursor ?? nextMessagePage.nextCursor,
        },
      }))
      setMembersByConversation((current) => ({
        ...current,
        [conversationId]: members,
      }))
    }

    function removeConversationLocally(conversationId: string) {
      setConversations((current: Conversation[] = []) => {
        const nextConversations = current.filter((conversation) => conversation.id !== conversationId)
        const nextConversationId =
          activeIdRef.current === conversationId ? nextConversations[0]?.id || '' : activeIdRef.current

        if (activeIdRef.current === conversationId) {
          setActiveId(nextConversationId)
          setIsDetailOpen(false)
          window.history.replaceState(
            null,
            '',
            nextConversationId
              ? toAppPath({ view: 'chat', conversationId: nextConversationId })
              : toAppPath({ view: 'chat' }),
          )
        }

        return nextConversations
      })
      void removeQueuedMessagesForConversation(conversationId, currentUserIdRef.current).catch(() => undefined)
      setMessagesByConversation((current) => {
        const next = { ...current }
        delete next[conversationId]
        return next
      })
      setPinnedMessagesByConversation?.((current) => {
        if (!(conversationId in current)) return current
        const next = { ...current }
        delete next[conversationId]
        return next
      })
      setMessagePaginationByConversation((current) => {
        const next = { ...current }
        delete next[conversationId]
        return next
      })
      setMembersByConversation((current) => {
        const next = { ...current }
        delete next[conversationId]
        return next
      })
    }

    function handleConversationChanged(payload: {
      actorUserId?: string
      actorPublicId?: string
      conversationId?: string
      eventType?: string
      memberCount?: number
    }) {
      if (payload.eventType && ROOM_MEMBERSHIP_SYNC_EVENTS.has(payload.eventType)) {
        realtimeSocket.emit('realtime:refresh-conversations')
      }
      const conversationId = payload.conversationId || ''
      const numericUserId = currentUserNumericIdRef?.current
      const isFromCurrentUser = Boolean(
        (payload.actorPublicId && payload.actorPublicId === currentUserIdRef.current) ||
          (payload.actorUserId &&
            (payload.actorUserId === currentUserIdRef.current ||
              (numericUserId != null && String(payload.actorUserId) === String(numericUserId)))),
      )

      if (isFromCurrentUser && payload.eventType === 'message:delivered') {
        return
      }

      if (
        isFromCurrentUser &&
        (payload.eventType === 'message:read' || payload.eventType === 'message:read_self')
      ) {
        if (conversationId) {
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
        }
        return
      }

      if (
        conversationId &&
        !isFromCurrentUser &&
        (payload.eventType === 'message:created' || payload.eventType === 'message:forwarded')
      ) {
        syncDeliveredReceipts(conversationId).catch(() => undefined)
        if (conversationId === activeIdRef.current && document.visibilityState === 'visible') {
          markConversationRead(conversationId).catch(() => undefined)
        }
      }

      if (
        conversationId === activeIdRef.current &&
        (payload.eventType === 'message:created' || payload.eventType === 'message:forwarded') &&
        (isFromCurrentUser || !isChatAtBottomRef || isChatAtBottomRef.current)
      ) {
        requestAutoScrollToLatest('smooth')
      }

      if (
        conversationId &&
        (payload.eventType === 'group:join:requested' || payload.eventType === 'group:join:reviewed')
      ) {
        onGroupJoinRequestsChanged?.(conversationId)
      }

      if (conversationId && payload.eventType === 'group:disbanded') {
        if (locallyDisbandedConversationIdsRef.current.has(conversationId)) {
          locallyDisbandedConversationIdsRef.current.delete(conversationId)
          removeConversationLocally(conversationId)
          scheduleConversationsRefresh()
          return
        }

        const disbandedConversation = conversationsRef.current.find(
          (conversation) => conversation.id === conversationId,
        )

        pushToast(
          disbandedConversation
            ? t('groupDisbandedNamed', { name: disbandedConversation.name })
            : t('groupDisbanded'),
        )
        removeConversationLocally(conversationId)
        scheduleConversationsRefresh()
        return
      }

      if (conversationId && typeof payload.memberCount === 'number') {
        const nextMemberCount = payload.memberCount
        setConversations((current: Conversation[] = []) =>
          current.map((conversation) =>
            conversation.id === conversationId && conversation.memberCount !== nextMemberCount
              ? { ...conversation, memberCount: nextMemberCount }
              : conversation,
          ),
        )
      }

      if (conversationId && payload.eventType === 'message:pinned') {
        void refreshPinnedMessages(conversationId)
        return
      }

      if (conversationId && payload.eventType === 'message:deleted') {
        void refreshPinnedMessages(conversationId)
      }

      if (conversationId && payload.eventType) {
        if (
          payload.eventType === 'message:created' ||
          payload.eventType === 'message:forwarded' ||
          payload.eventType === 'message:edited' ||
          payload.eventType === 'message:deleted' ||
          payload.eventType === 'message:recalled'
        ) {
          emitChatMediaChanged(conversationId, payload.eventType)
        }
      }

      if (conversationId && conversationId === activeIdRef.current) {
        const shouldNotifyBubble =
          !isFromCurrentUser &&
          (payload.eventType === 'message:created' || payload.eventType === 'message:forwarded')
        scheduleActiveConversationRefresh(conversationId, shouldNotifyBubble)
        return
      }

      if (
        conversationId &&
        payload.eventType &&
        MEMBER_SYNC_EVENTS.has(payload.eventType)
      ) {
        fetchConversationMembers(conversationId)
          .then((nextMembers) => {
            setMembersByConversation((current) => ({
              ...current,
              [conversationId]: nextMembers,
            }))
          })
          .catch(() => undefined)
      }

      const isNewMessageEvent =
        payload.eventType === 'message:created' ||
        payload.eventType === 'message:forwarded'
      scheduleConversationsRefresh({
        notifyConversationId: isNewMessageEvent ? conversationId : undefined,
        incomingConversationId: isNewMessageEvent && !isFromCurrentUser && conversationId ? conversationId : undefined,
      })
    }

    function handleContactsChanged(payload?: { eventType?: string; actorUserId?: string }) {
      realtimeSocket.emit('realtime:refresh-conversations')
      scheduleContactsRefresh()
      onContactsRealtimeEvent?.(payload)
    }

    function handlePresenceChanged(payload: { userId: string; userPublicId?: string; presence: string }) {
      setFriends((current) =>
        current?.map((f) =>
          String(f.userId) === String(payload.userId) ||
          (payload.userPublicId && String(f.id) === String(payload.userPublicId))
            ? { ...f, presence: payload.presence as any }
            : f
        )
      )

      setConversations((current) =>
        current?.map((c) => {
          if (
            (c.type === 'direct' || c.type === 'secret') &&
            (String(c.userId) === String(payload.userId) ||
              (payload.userPublicId && String(c.userPublicId) === String(payload.userPublicId)))
          ) {
            const nextLastSeenAt =
              payload.presence === 'offline' ? new Date().toISOString() : c.lastSeenAt
            const nextOnlineSince =
              payload.presence === 'online' ? c.onlineSince || new Date().toISOString() : c.onlineSince
            return {
              ...c,
              presence: payload.presence as any,
              lastSeenAt: nextLastSeenAt,
              onlineSince: nextOnlineSince,
            }
          }
          if (c.type === 'group' && c.members) {
            const updatedMembers = applyPresenceToMembers(c.members, payload)
            return updatedMembers === c.members ? c : { ...c, members: updatedMembers }
          }
          return c
        })
      )

      setMembersByConversation((current) => {
        let changed = false
        const next: Record<string, ConversationMember[]> = {}
        for (const [convId, members] of Object.entries(current)) {
          const updated = applyPresenceToMembers(members, payload)
          if (updated !== members) {
            changed = true
            next[convId] = updated
          } else {
            next[convId] = members
          }
        }
        return changed ? next : current
      })
    }

    function handleNotificationsChanged(payload?: { eventType?: string; actorUserId?: string }) {
      scheduleNotificationsRefresh(true)

      if (payload?.eventType) {
        const myPublicId = currentUserIdRef.current ? String(currentUserIdRef.current) : ''
        const myNumId = currentUserNumericIdRef?.current ? String(currentUserNumericIdRef.current) : ''
        const actorId = payload.actorUserId ? String(payload.actorUserId) : ''
        const isSelfActor = Boolean(actorId && ((myPublicId && actorId === myPublicId) || (myNumId && actorId === myNumId)))
        if (!isSelfActor) {
          onProfileRealtimeEvent?.(payload.eventType)
        }
      }
    }

    function handleStoryViewed(payload?: { viewerId?: string | number }) {
      const viewerId = payload?.viewerId !== undefined && payload?.viewerId !== null ? String(payload.viewerId) : ''
      const myPublicId = currentUserIdRef.current ? String(currentUserIdRef.current) : ''
      const myNumId = currentUserNumericIdRef?.current ? String(currentUserNumericIdRef.current) : ''
      const isSelfViewer = Boolean(viewerId && ((myPublicId && viewerId === myPublicId) || (myNumId && viewerId === myNumId)))
      if (!isSelfViewer) {
        onProfileRealtimeEvent?.('story:viewed')
      }
    }

    function handleAdminAlertsChanged(payload?: { source?: string }) {
      onAdminAlertsChangedRef.current?.(payload)
    }

    function toCallSession(payload: Omit<CallSession, 'direction'>, direction: CallSession['direction']) {
      return {
        ...payload,
        direction,
      }
    }

    function handleIncomingCall(payload: Omit<CallSession, 'direction'>) {
      if (payload.caller.id === currentUserIdRef.current) {
        return
      }

      if (payload.conversationId === activeIdRef.current) {
        setActiveConversationCall?.(toCallSession(payload, 'incoming'))
      }

      const currentCall = activeCallRef?.current
      if (currentCall && !FINISHED_CALL_STATUSES.includes(currentCall.status) && currentCall.callId !== payload.callId) {
        declineRealtimeCall(payload.callId, 'busy')
        pushToast(
          t('incomingCallWhileBusy', {
            name: payload.caller.fullName,
            defaultValue: `${payload.caller.fullName} đã gọi trong khi bạn đang bận`,
          }),
        )
        return
      }

      const targetConv = conversationsRef.current.find((c) => c.id === payload.conversationId)
      const convMutedActive =
        targetConv &&
        Boolean(targetConv.muted) &&
        (!targetConv.mutedUntil || new Date(targetConv.mutedUntil).getTime() > Date.now())
      const isCallSuppressed = Boolean(
        targetConv &&
          (convMutedActive ||
            targetConv.restricted ||
            targetConv.blocked ||
            targetConv.messageRequestStatus === 'pending'),
      )

      setActiveCall(toCallSession(payload, 'incoming'))
      if (!isCallSuppressed) {
        showDedupedBrowserNotification(`call:${payload.callId}`, t('incomingCallPushTitle', {
          type: payload.type === 'video' ? 'video' : 'audio',
          defaultValue: `Cuộc gọi ${payload.type === 'video' ? 'video' : 'audio'} đến`,
        }), {
          body: payload.caller.fullName,
          url: toAppPath({ view: 'chat', conversationId: payload.conversationId }),
        })
      }
    }

    function handleRingingCall(payload: Omit<CallSession, 'direction'>) {
      if (payload.callerSocketId && realtimeSocket.id && payload.callerSocketId !== realtimeSocket.id) {
        return
      }
      setActiveCall(toCallSession(payload, 'outgoing'))
    }

    function handleAcceptedCall(payload: Omit<CallSession, 'direction'>) {
      if (payload.conversationId === activeIdRef.current) {
        setActiveConversationCall?.({
          ...payload,
          direction: payload.caller.id === currentUserIdRef.current ? 'outgoing' : 'incoming',
          status: 'ongoing',
        })
      }

      const answeredHere =
        payload.acceptedBy?.id === currentUserIdRef.current &&
        payload.acceptedSocketId &&
        realtimeSocket.id &&
        payload.acceptedSocketId !== realtimeSocket.id

      if (answeredHere) {
        setActiveCall((current) => (current?.callId === payload.callId ? null : current))
        return
      }

      setActiveCall((current) =>
        current?.callId === payload.callId
          ? {
            ...current,
            ...payload,
            status: 'ongoing',
          }
          : current,
      )
    }

    function handleUpgradedCall(payload: Omit<CallSession, 'direction'>) {
      if (payload.conversationId === activeIdRef.current) {
        setActiveConversationCall?.((current) =>
          current?.callId === payload.callId
            ? { ...current, ...payload, type: 'video' }
            : current,
        )
      }

      setActiveCall((current) =>
        current?.callId === payload.callId
          ? { ...current, ...payload, type: 'video' }
          : current,
      )
    }

    function handleFinishedCall(payload: Omit<CallSession, 'direction'>) {
      const isFinished = FINISHED_CALL_STATUSES.includes(payload.status)

      if (payload.conversationId === activeIdRef.current) {
        setActiveConversationCall?.((current) => {
          if (current?.callId !== payload.callId) return current
          if (isFinished) return null
          return {
            ...current,
            ...payload,
          }
        })
      }

      setActiveCall((current) =>
        current?.callId === payload.callId
          ? {
            ...current,
            ...payload,
          }
          : current,
      )
      scheduleNotificationsRefresh(false)
      loadCallHistory(payload.conversationId).catch(() => undefined)
    }

    function handleCallSignal(payload: Partial<CallSignalPayload>) {
      if (!payload.callId || !payload.data) {
        return
      }

      window.dispatchEvent(
        new CustomEvent(`call-signal:${payload.callId}`, {
          detail: payload,
        }),
      )
    }

    function handleMessageCommentCreated(payload: {
      conversationId?: string
      messageId?: string
      comment?: import('../../types').MessageComment
      totalCount?: number
      parentCommentId?: string | null
      parentDirectReplyCount?: number | null
      actorUserId?: string
      actorPublicId?: string
    }) {
      if (!payload?.conversationId || !payload?.messageId || !payload?.comment) return
      const convId = String(payload.conversationId)
      const msgId = String(payload.messageId)
      if (typeof payload.totalCount === 'number') {
        const nextCount = Math.max(0, payload.totalCount)
        setMessagesByConversation((current) => {
          const list = current[convId]
          if (!list) return current
          const idx = list.findIndex((m) => m.id === msgId)
          if (idx === -1 || list[idx].commentCount === nextCount) return current
          const nextList = [...list]
          nextList[idx] = { ...nextList[idx], commentCount: nextCount }
          return { ...current, [convId]: nextList }
        })
      }
      window.dispatchEvent(
        new CustomEvent('message-comments:event', {
          detail: {
            type: 'created',
            conversationId: convId,
            messageId: msgId,
            comment: payload.comment,
            totalCount: payload.totalCount ?? 0,
            parentCommentId: payload.parentCommentId ?? null,
            parentDirectReplyCount: payload.parentDirectReplyCount ?? null,
            actorUserId: payload.actorUserId,
            actorPublicId: payload.actorPublicId,
          },
        }),
      )
    }

    function handleMessageCommentLiked(payload: {
      conversationId?: string
      messageId?: string
      commentId?: string
      likesCount?: number
      likedByActor?: boolean
      actorUserId?: string
      actorPublicId?: string
    }) {
      if (!payload?.conversationId || !payload?.messageId || !payload?.commentId) return
      window.dispatchEvent(
        new CustomEvent('message-comments:event', {
          detail: {
            type: 'liked',
            conversationId: String(payload.conversationId),
            messageId: String(payload.messageId),
            commentId: String(payload.commentId),
            likesCount: Number(payload.likesCount || 0),
            likedByActor: Boolean(payload.likedByActor),
            actorUserId: payload.actorUserId,
            actorPublicId: payload.actorPublicId,
          },
        }),
      )
    }

    function handleMessageCommentDeleted(payload: {
      conversationId?: string
      messageId?: string
      deletedCommentIds?: string[]
      parentCommentId?: string | null
      parentDirectReplyCount?: number | null
      totalCount?: number
      actorUserId?: string
      actorPublicId?: string
    }) {
      if (!payload?.conversationId || !payload?.messageId || !Array.isArray(payload.deletedCommentIds)) return
      const convId = String(payload.conversationId)
      const msgId = String(payload.messageId)
      if (typeof payload.totalCount === 'number') {
        const nextCount = Math.max(0, payload.totalCount)
        setMessagesByConversation((current) => {
          const list = current[convId]
          if (!list) return current
          const idx = list.findIndex((m) => m.id === msgId)
          if (idx === -1 || list[idx].commentCount === nextCount) return current
          const nextList = [...list]
          nextList[idx] = { ...nextList[idx], commentCount: nextCount }
          return { ...current, [convId]: nextList }
        })
      }
      window.dispatchEvent(
        new CustomEvent('message-comments:event', {
          detail: {
            type: 'deleted',
            conversationId: convId,
            messageId: msgId,
            deletedCommentIds: payload.deletedCommentIds.map(String),
            parentCommentId: payload.parentCommentId ?? null,
            parentDirectReplyCount: payload.parentDirectReplyCount ?? null,
            totalCount: payload.totalCount ?? 0,
            actorUserId: payload.actorUserId,
            actorPublicId: payload.actorPublicId,
          },
        }),
      )
    }

    function handleMessageCommentUpdated(payload: {
      conversationId?: string
      messageId?: string
      commentId?: string
      content?: string
      editedAt?: string
      actorUserId?: string
      actorPublicId?: string
    }) {
      if (!payload?.conversationId || !payload?.messageId || !payload?.commentId) return
      window.dispatchEvent(
        new CustomEvent('message-comments:event', {
          detail: {
            type: 'updated',
            conversationId: String(payload.conversationId),
            messageId: String(payload.messageId),
            commentId: String(payload.commentId),
            content: String(payload.content ?? ''),
            editedAt: String(payload.editedAt || new Date().toISOString()),
            actorUserId: payload.actorUserId,
            actorPublicId: payload.actorPublicId,
          },
        }),
      )
    }

    function handleMessageRecalled(payload: {
      conversationId?: string
      messageId?: string
      recalledAt?: string
      senderId?: number | string
      senderName?: string
    }) {
      const conversationId = payload?.conversationId ? String(payload.conversationId) : ''
      const messageId = payload?.messageId ? String(payload.messageId) : ''
      if (!conversationId || !messageId) return

      const recalledAt = payload.recalledAt || new Date().toISOString()
      void removeE2eePlaintext(currentUserIdRef.current, messageId)

      let wasLatestInConversation = false
      setMessagesByConversation((current) => {
        const list = current[conversationId]
        if (!list || list.length === 0) return current
        if (list.at(-1)?.id === messageId) {
          wasLatestInConversation = true
        }
        const nextList = applyMessageRecalledToList(list, messageId, recalledAt, payload.senderName)
        if (nextList === list) return current
        return {
          ...current,
          [conversationId]: nextList,
        }
      })

      if (wasLatestInConversation) {
        const numericUserId = currentUserNumericIdRef?.current
        const recalledByMe = Boolean(
          payload.senderId != null &&
            ((numericUserId != null && String(payload.senderId) === String(numericUserId)) ||
              String(payload.senderId) === String(currentUserIdRef.current)),
        )
        setConversations((current: Conversation[] = []) =>
          current.map((conversation) =>
            conversation.id === conversationId
              ? {
                  ...conversation,
                  lastMessage: RECALLED_MESSAGE_SENTINEL,
                  lastMessageType: 'text',
                  lastMessageByMe: recalledByMe,
                  lastMessageSenderName: payload.senderName || conversation.lastMessageSenderName,
                  lastMessageIsAttachment: false,
                  lastMessageIsE2ee: false,
                  lastMessageRecalled: true,
                }
              : conversation,
          ),
        )
      }

      emitChatMediaChanged(conversationId, 'message:recalled')
      setPinnedMessagesByConversation?.((current) => {
        const list = current[conversationId]
        if (!list) return current
        const nextList = removeMessageFromPinnedList(list, messageId)
        return nextList === list ? current : { ...current, [conversationId]: nextList }
      })

      window.dispatchEvent(
        new CustomEvent('chat:message-recalled', {
          detail: {
            conversationId,
            messageId,
            recalledAt,
            senderId: payload.senderId,
            senderName: payload.senderName,
          },
        }),
      )
    }

    function handleMessagePinned(payload: MessagePinChangePayload) {
      const conversationId = payload?.conversationId ? String(payload.conversationId) : ''
      const messageId = payload?.messageId ? String(payload.messageId) : ''
      if (!conversationId) return

      if (messageId && typeof payload.isPinned === 'boolean') {
        const isPinned = payload.isPinned
        setMessagesByConversation((current) => {
          const list = current[conversationId]
          if (!list || list.length === 0) return current
          const nextList = applyPinStateToMessages(list, {
            messageId,
            isPinned,
            pinnedAt: payload.pinnedAt,
            pinnedBy: payload.pinnedBy,
          })
          return nextList === list ? current : { ...current, [conversationId]: nextList }
        })
        if (!isPinned && setPinnedMessagesByConversation) {
          setPinnedMessagesByConversation((current) => {
            const list = current[conversationId]
            if (!list) return current
            const nextList = removeMessageFromPinnedList(list, messageId)
            return nextList === list ? current : { ...current, [conversationId]: nextList }
          })
        }
      }

      void refreshPinnedMessages(conversationId)
    }

    realtimeSocket.on('conversation:changed', handleConversationChanged)
    realtimeSocket.on('message:pinned', handleMessagePinned)
    realtimeSocket.on('message:recalled', handleMessageRecalled)
    realtimeSocket.on('message:comment:created', handleMessageCommentCreated)
    realtimeSocket.on('message:comment:liked', handleMessageCommentLiked)
    realtimeSocket.on('message:comment:updated', handleMessageCommentUpdated)
    realtimeSocket.on('message:comment:deleted', handleMessageCommentDeleted)
    realtimeSocket.on('contacts:changed', handleContactsChanged)
    realtimeSocket.on('presence:changed', handlePresenceChanged)
    realtimeSocket.on('notifications:changed', handleNotificationsChanged)
    realtimeSocket.on('story:viewed', handleStoryViewed)
    realtimeSocket.on('admin:alerts-changed', handleAdminAlertsChanged)
    realtimeSocket.on('call:incoming', handleIncomingCall)
    realtimeSocket.on('call:ringing', handleRingingCall)
    realtimeSocket.on('call:accepted', handleAcceptedCall)
    realtimeSocket.on('call:upgraded', handleUpgradedCall)
    realtimeSocket.on('call:declined', handleFinishedCall)
    realtimeSocket.on('call:missed', handleFinishedCall)
    realtimeSocket.on('call:cancelled', handleFinishedCall)
    realtimeSocket.on('call:completed', handleFinishedCall)
    realtimeSocket.on('call:left', handleAcceptedCall)
    realtimeSocket.on('call:signal', handleCallSignal)

    const typingTimeouts = new Map<string, number>()

    function handleTyping(payload: {
      conversationId: string
      userId: number | string
      userPublicId?: string
      userNumericId?: number | string
      userName?: string
      isTyping: boolean
    }) {
      if (!payload?.conversationId) return
      const myUserId = currentUserIdRef.current ? String(currentUserIdRef.current) : ''
      const candidateIds = [payload.userId, payload.userPublicId, payload.userNumericId]
        .filter((v) => v !== undefined && v !== null && v !== '')
        .map(String)
      if (myUserId && candidateIds.includes(myUserId)) return

      const convId = String(payload.conversationId)
      const userId = String(payload.userId)
      const userName = payload.userName || t('memberFallback', { defaultValue: 'Thành viên' })
      const isTyping = Boolean(payload.isTyping)
      const timerKey = `${convId}:${userId}`

      const existingTimer = typingTimeouts.get(timerKey)
      if (existingTimer) {
        window.clearTimeout(existingTimer)
        typingTimeouts.delete(timerKey)
      }

      if (setTypingUsersByConversation) {
        setTypingUsersByConversation((current) => {
          const existing = current[convId] ?? []
          const nextList = isTyping
            ? [...existing.filter((u) => u.userId !== userId), { userId, userName }]
            : existing.filter((u) => u.userId !== userId)
          setTypingByConversation?.((prev) => ({ ...prev, [convId]: nextList.length > 0 }))
          return { ...current, [convId]: nextList }
        })
      } else {
        setTypingByConversation?.((current) => ({
          ...current,
          [convId]: isTyping,
        }))
      }

      if (isTyping) {
        const timer = window.setTimeout(() => {
          if (setTypingUsersByConversation) {
            setTypingUsersByConversation((current) => {
              const nextList = (current[convId] ?? []).filter((u) => u.userId !== userId)
              setTypingByConversation?.((prev) => ({ ...prev, [convId]: nextList.length > 0 }))
              return { ...current, [convId]: nextList }
            })
          } else {
            setTypingByConversation?.((current) => ({
              ...current,
              [convId]: false,
            }))
          }
          typingTimeouts.delete(timerKey)
        }, 3500)
        typingTimeouts.set(timerKey, timer)
      }
    }

    function handleSocketConnect() {
      onSocketStatusChange?.('connected')
      if (wasDisconnectedRef.current) {
        wasDisconnectedRef.current = false
        realtimeSocket.emit('realtime:refresh-conversations')
        if (activeIdRef.current) {
          refreshActiveConversation(activeIdRef.current).catch(() => undefined)
          void refreshPinnedMessages(activeIdRef.current)
        } else {
          fetchConversations().then(setConversations).catch(() => undefined)
        }
        window.dispatchEvent(new CustomEvent('realtime:reconnected'))
      }
    }

    function handleSocketDisconnect() {
      wasDisconnectedRef.current = true
      onSocketStatusChange?.('reconnecting')
    }

    function handleSocketConnectError() {
      wasDisconnectedRef.current = true
      onSocketStatusChange?.('disconnected')
    }

    function handleForceLogout(payload: { reason?: string; message?: string }) {
      if (payload?.message) {
        pushToast(localizeServerMessage(payload.message))
      }
      expireSession()
    }

    function handleRoleUpdated(payload: { role?: string }) {
      window.dispatchEvent(new CustomEvent('auth:role-updated', { detail: payload }))
    }

    function handleSubscriptionUpdated(payload: { planTier?: string; effectiveTier?: string }) {
      window.dispatchEvent(new CustomEvent('user:subscription_updated', { detail: payload }))
    }

    function handlePlansCatalogUpdated(payload: { plans?: unknown; updatedTier?: string }) {
      window.dispatchEvent(new CustomEvent('subscription:plans_updated', { detail: payload }))
    }

    function handleSystemSettingsUpdated(payload: { settings?: Record<string, unknown> }) {
      window.dispatchEvent(new CustomEvent('system:settings-updated', { detail: payload }))
    }

    onSocketStatusChange?.(realtimeSocket.connected ? 'connected' : 'reconnecting')
    realtimeSocket.on('connect', handleSocketConnect)
    realtimeSocket.on('disconnect', handleSocketDisconnect)
    realtimeSocket.on('connect_error', handleSocketConnectError)
    realtimeSocket.on('conversation:typing', handleTyping)
    realtimeSocket.on('auth:force-logout', handleForceLogout)
    realtimeSocket.on('auth:role-updated', handleRoleUpdated)
    realtimeSocket.on('user:subscription_updated', handleSubscriptionUpdated)
    realtimeSocket.on('subscription:plans_updated', handlePlansCatalogUpdated)
    realtimeSocket.on('system:settings-updated', handleSystemSettingsUpdated)

    return () => {
      if (conversationsRefreshTimer !== null) window.clearTimeout(conversationsRefreshTimer)
      if (activeRefreshTimer !== null) window.clearTimeout(activeRefreshTimer)
      if (contactsRefreshTimer !== null) window.clearTimeout(contactsRefreshTimer)
      if (notificationsRefreshTimer !== null) window.clearTimeout(notificationsRefreshTimer)
      typingTimeouts.forEach((timer) => window.clearTimeout(timer))
      typingTimeouts.clear()
      realtimeSocket.off('connect', handleSocketConnect)
      realtimeSocket.off('disconnect', handleSocketDisconnect)
      realtimeSocket.off('connect_error', handleSocketConnectError)
      realtimeSocket.off('conversation:typing', handleTyping)
      realtimeSocket.off('auth:force-logout', handleForceLogout)
      realtimeSocket.off('auth:role-updated', handleRoleUpdated)
      realtimeSocket.off('user:subscription_updated', handleSubscriptionUpdated)
      realtimeSocket.off('subscription:plans_updated', handlePlansCatalogUpdated)
      realtimeSocket.off('system:settings-updated', handleSystemSettingsUpdated)
      realtimeSocket.off('conversation:changed', handleConversationChanged)
      realtimeSocket.off('message:pinned', handleMessagePinned)
      realtimeSocket.off('message:recalled', handleMessageRecalled)
      realtimeSocket.off('message:comment:created', handleMessageCommentCreated)
      realtimeSocket.off('message:comment:liked', handleMessageCommentLiked)
      realtimeSocket.off('message:comment:updated', handleMessageCommentUpdated)
      realtimeSocket.off('message:comment:deleted', handleMessageCommentDeleted)
      realtimeSocket.off('contacts:changed', handleContactsChanged)
      realtimeSocket.off('presence:changed', handlePresenceChanged)
      realtimeSocket.off('notifications:changed', handleNotificationsChanged)
      realtimeSocket.off('story:viewed', handleStoryViewed)
      realtimeSocket.off('admin:alerts-changed', handleAdminAlertsChanged)
      realtimeSocket.off('call:incoming', handleIncomingCall)
      realtimeSocket.off('call:ringing', handleRingingCall)
      realtimeSocket.off('call:accepted', handleAcceptedCall)
      realtimeSocket.off('call:upgraded', handleUpgradedCall)
      realtimeSocket.off('call:declined', handleFinishedCall)
      realtimeSocket.off('call:missed', handleFinishedCall)
      realtimeSocket.off('call:cancelled', handleFinishedCall)
      realtimeSocket.off('call:completed', handleFinishedCall)
      realtimeSocket.off('call:left', handleAcceptedCall)
      realtimeSocket.off('call:signal', handleCallSignal)
    }
  }, [
    activeIdRef,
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
    loadCallHistory,
    syncDeliveredReceipts,
    notifyConversationUpdate,
    notifyAppNotifications,
    showDedupedBrowserNotification,
    setTypingByConversation,
    setTypingUsersByConversation,
    onGroupJoinRequestsChanged,
    onIncomingConversationMessage,
    onSocketStatusChange,
    isChatAtBottomRef,
    socketVersion,
  ])
}
