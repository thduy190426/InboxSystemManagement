import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import type { TFunction } from 'i18next'
import { createDirectConversation, fetchActiveConversationCall } from '../../services/api/chatApi'
import { acceptRealtimeCall, startRealtimeCall } from '../../services/realtime/callRealtime'
import type { AppView, CallSession, CallType, ContactUser, Conversation } from '../../types'

type UseChatCallActionsParams = {
  activeCallRef: MutableRefObject<CallSession | null>
  activeConversation?: Conversation | null
  activeConversationCall: CallSession | null
  activeId: string
  conversationsRef: MutableRefObject<Conversation[]>
  currentUserId?: string
  isStartingCallRef: MutableRefObject<boolean>
  socketStatus: 'connected' | 'reconnecting' | 'disconnected'
  pushToast: (text: string, tone?: 'info' | 'error', id?: string) => void
  setActiveCall: Dispatch<SetStateAction<CallSession | null>>
  setActiveConversationCall: Dispatch<SetStateAction<CallSession | null>>
  setActiveId: Dispatch<SetStateAction<string>>
  setActiveView: Dispatch<SetStateAction<AppView>>
  setConversations: Dispatch<SetStateAction<Conversation[]>>
  setErrorMessage: (message: string) => void
  t: TFunction
}

export function useChatCallActions({
  activeCallRef,
  activeConversation,
  activeConversationCall,
  activeId,
  conversationsRef,
  currentUserId,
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
}: UseChatCallActionsParams) {
  async function handleStartCall(type: CallType, targetConversationId?: string) {
    const targetConversation = targetConversationId
      ? conversationsRef.current.find((item) => item.id === targetConversationId) ??
        (activeConversation?.id === targetConversationId ? activeConversation : null)
      : activeConversation
    const resolvedConversationId = targetConversationId || targetConversation?.id
    if (!resolvedConversationId) return
    if (
      targetConversation &&
      (targetConversation.blocked ||
        targetConversation.restricted ||
        targetConversation.messageRequestStatus === 'pending')
    ) {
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
      const call = await startRealtimeCall(resolvedConversationId, type)

      setActiveCall({
        ...call,
        direction: 'outgoing',
      })
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('startCallErr')
      setErrorMessage(msg)
      fetchActiveConversationCall(resolvedConversationId)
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
        direction: sessionBase.caller.id === currentUserId ? 'outgoing' : 'incoming',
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

  return {
    handleStartCall,
    handleStartDirectCall,
    handleJoinActiveCall,
  }
}
