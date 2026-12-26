import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { getRealtimeSocket } from '../../services/realtime/realtime'
import { expireSession } from '../../services/api/apiClient'
import { fetchConversations, fetchMessagesPage, fetchConversationMembers, markConversationRead } from '../../services/api/chatApi'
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

const FINISHED_CALL_STATUSES: CallSession['status'][] = ['declined', 'missed', 'cancelled', 'completed', 'failed']
const ROOM_MEMBERSHIP_SYNC_EVENTS = new Set([
  'group:created',
  'group:members',
  'group:join:reviewed',
  'message_request:accepted',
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
  useEffect(() => {
    const socket = getRealtimeSocket()

    if (!socket) {
      return
    }

    const realtimeSocket = socket

    async function refreshActiveConversation(
      conversationId: string,
      notifyBubbleOnUpdate = false,
    ) {
      const [nextConversations, nextMessagePage] = await Promise.all([
        fetchConversations(),
        fetchMessagesPage(conversationId, { limit: MESSAGE_PAGE_LIMIT }),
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

      const members = await fetchConversationMembers(conversationId)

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
          fetchConversations().then(setConversations).catch(() => undefined)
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
        fetchConversations().then(setConversations).catch(() => undefined)
        return
      }

      if (conversationId && conversationId === activeIdRef.current) {
        const shouldNotifyBubble =
          !isFromCurrentUser &&
          (payload.eventType === 'message:created' || payload.eventType === 'message:forwarded')
        refreshActiveConversation(conversationId, shouldNotifyBubble).catch(() => undefined)
        return
      }

      fetchConversations()
        .then((nextConversations) => {
          setConversations(nextConversations)
          if (
            payload.eventType === 'message:created' ||
            payload.eventType === 'message:forwarded'
          ) {
            notifyConversationUpdate(conversationId, nextConversations)
            if (!isFromCurrentUser && conversationId) {
              onIncomingConversationMessage?.(conversationId, nextConversations)
            }
          }
        })
        .catch(() => undefined)
    }

    function handleContactsChanged(payload?: { eventType?: string; actorUserId?: string }) {
      realtimeSocket.emit('realtime:refresh-conversations')
      Promise.all([fetchFriends(), fetchIncomingRequests(), fetchConversations()])
        .then(([nextFriends, nextFriendRequests, nextConversations]) => {
          setFriends(nextFriends)
          setFriendRequests(nextFriendRequests)
          setConversations(nextConversations)
        })
        .catch(() => undefined)
      onContactsRealtimeEvent?.(payload)
    }

    function handlePresenceChanged(payload: { userId: string; presence: string }) {
      setFriends((current) =>
        current?.map((f) =>
          String(f.userId) === String(payload.userId) ? { ...f, presence: payload.presence as any } : f
        )
      )

      setConversations((current) =>
        current?.map((c) => {
          if ((c.type === 'direct' || c.type === 'secret') && String(c.userId) === String(payload.userId)) {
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
            return {
              ...c,
              members: c.members.map((m) =>
                String(m.userId) === String(payload.userId) ? { ...m, presence: payload.presence as any } : m
              ),
            }
          }
          return c
        })
      )

      setMembersByConversation((current) => {
        let changed = false
        const next: Record<string, ConversationMember[]> = {}
        for (const [convId, members] of Object.entries(current)) {
          let listChanged = false
          const updated = members.map((m) => {
            if (String(m.userId) === String(payload.userId) && m.presence !== payload.presence) {
              listChanged = true
              return { ...m, presence: payload.presence as any }
            }
            return m
          })
          if (listChanged) {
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
      fetchNotifications()
        .then((nextNotifications) => {
          setNotifications(nextNotifications)
          notifyAppNotifications(nextNotifications)
        })
        .catch(() => undefined)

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
      fetchNotifications().then(setNotifications).catch(() => undefined)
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

    realtimeSocket.on('conversation:changed', handleConversationChanged)
    realtimeSocket.on('message:comment:created', handleMessageCommentCreated)
    realtimeSocket.on('message:comment:liked', handleMessageCommentLiked)
    realtimeSocket.on('message:comment:deleted', handleMessageCommentDeleted)
    realtimeSocket.on('contacts:changed', handleContactsChanged)
    realtimeSocket.on('presence:changed', handlePresenceChanged)
    realtimeSocket.on('notifications:changed', handleNotificationsChanged)
    realtimeSocket.on('story:viewed', handleStoryViewed)
    realtimeSocket.on('admin:alerts-changed', handleAdminAlertsChanged)
    realtimeSocket.on('call:incoming', handleIncomingCall)
    realtimeSocket.on('call:ringing', handleRingingCall)
    realtimeSocket.on('call:accepted', handleAcceptedCall)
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

    let wasDisconnected = false
    function handleSocketConnect() {
      onSocketStatusChange?.('connected')
      if (wasDisconnected) {
        wasDisconnected = false
        realtimeSocket.emit('realtime:refresh-conversations')
        if (activeIdRef.current) {
          refreshActiveConversation(activeIdRef.current).catch(() => undefined)
        } else {
          fetchConversations().then(setConversations).catch(() => undefined)
        }
        window.dispatchEvent(new CustomEvent('realtime:reconnected'))
      }
    }

    function handleSocketDisconnect() {
      wasDisconnected = true
      onSocketStatusChange?.('reconnecting')
    }

    function handleSocketConnectError() {
      wasDisconnected = true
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
      realtimeSocket.off('message:comment:created', handleMessageCommentCreated)
      realtimeSocket.off('message:comment:liked', handleMessageCommentLiked)
      realtimeSocket.off('message:comment:deleted', handleMessageCommentDeleted)
      realtimeSocket.off('contacts:changed', handleContactsChanged)
      realtimeSocket.off('presence:changed', handlePresenceChanged)
      realtimeSocket.off('notifications:changed', handleNotificationsChanged)
      realtimeSocket.off('story:viewed', handleStoryViewed)
      realtimeSocket.off('admin:alerts-changed', handleAdminAlertsChanged)
      realtimeSocket.off('call:incoming', handleIncomingCall)
      realtimeSocket.off('call:ringing', handleRingingCall)
      realtimeSocket.off('call:accepted', handleAcceptedCall)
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
  ])
}
