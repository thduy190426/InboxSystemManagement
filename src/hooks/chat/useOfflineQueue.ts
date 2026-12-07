import { useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import {
  dedupeMessagesById,
  getQueuedMessagesForUser,
  removeQueuedMessage,
  mergeQueuedMessages,
  type QueuedMessage,
} from '../../services/core/offlineQueue'
import { sendMessage } from '../../services/api/chatApi'
import type { Conversation, ConversationMember, Message } from '../../types'

type UseOfflineQueueProps = {
  currentUserId: string | undefined;
  conversationsRef?: React.MutableRefObject<Conversation[]>;
  membersByConversationRef?: React.MutableRefObject<Record<string, ConversationMember[]>>;
  setMessagesByConversation: React.Dispatch<React.SetStateAction<Record<string, Message[]>>>;
  pushToast: (text: string, tone?: 'info' | 'error') => void;
}

export function useOfflineQueue({
  currentUserId,
  conversationsRef,
  membersByConversationRef,
  setMessagesByConversation,
  pushToast,
}: UseOfflineQueueProps) {
  const { t } = useTranslation('chatapp')
  const isFlushingOfflineQueueRef = useRef(false)

  useEffect(() => {
    if (!currentUserId) return

    getQueuedMessagesForUser(currentUserId).then((queuedMessages) => {
      if (queuedMessages.length === 0) return

      setMessagesByConversation((current) => {
        const nextMessagesByConversation = { ...current }
        queuedMessages.forEach((queuedItem: QueuedMessage) => {
          nextMessagesByConversation[queuedItem.conversationId] = mergeQueuedMessages(
            nextMessagesByConversation[queuedItem.conversationId] ?? [],
            [{ ...queuedItem.message, state: 'failed' }],
          )
        })
        return nextMessagesByConversation
      })
    }).catch(() => undefined)
  }, [currentUserId, setMessagesByConversation])

  const flushOfflineMessageQueue = useCallback(async () => {
    if (!currentUserId) return
    if (isFlushingOfflineQueueRef.current || !navigator.onLine) {
      return
    }

    const queuedMessages = await getQueuedMessagesForUser(currentUserId)
    if (queuedMessages.length === 0) return

    isFlushingOfflineQueueRef.current = true

    try {
      for (const queuedItem of queuedMessages) {
        try {
          setMessagesByConversation((current) => ({
            ...current,
            [queuedItem.conversationId]: (current[queuedItem.conversationId] ?? []).map((message) =>
              message.id === queuedItem.message.id ? { ...message, state: 'sending' } : message,
            ),
          }))

          let sendText = queuedItem.message.text
          let isE2ee = false
          let e2eeType: number | undefined

          const conv = conversationsRef?.current.find((c) => c.id === queuedItem.conversationId)
          if (conv?.type === 'secret') {
            const members = membersByConversationRef?.current[queuedItem.conversationId] || []
            const remoteUser = members.find((m) => String(m.userId) !== String(currentUserId) && m.id !== currentUserId)
            if (!remoteUser) {
              // Skip secret conversation flush until members/keys are loaded so plaintext is never leaked
              continue
            }
            const { e2eeEngine } = await import('../../lib/e2ee/E2EEEngine')
            const cipherResult = await e2eeEngine.encryptMessage(remoteUser.userId, sendText)
            sendText = cipherResult.body ?? ''
            isE2ee = true
            e2eeType = cipherResult.type
          }

          const createdMessage = await sendMessage(
            queuedItem.conversationId,
            sendText,
            queuedItem.parentMessageId,
            isE2ee,
            e2eeType,
          )

          await removeQueuedMessage(queuedItem.message.id)
          setMessagesByConversation((current) => ({
            ...current,
            [queuedItem.conversationId]: dedupeMessagesById(
              (current[queuedItem.conversationId] ?? []).map((message) =>
                message.id === queuedItem.message.id ? createdMessage : message,
              ),
            ),
          }))
        } catch {
          setMessagesByConversation((current) => ({
            ...current,
            [queuedItem.conversationId]: (current[queuedItem.conversationId] ?? []).map((message) =>
              message.id === queuedItem.message.id ? { ...message, state: 'failed' } : message,
            ),
          }))
          continue
        }
      }
    } finally {
      isFlushingOfflineQueueRef.current = false
    }
  }, [currentUserId, setMessagesByConversation])

  useEffect(() => {
    if (!currentUserId) return
    
    flushOfflineMessageQueue().catch(() => undefined)

    function handleOnline() {
      getQueuedMessagesForUser(currentUserId as string)
        .then(async (queuedBefore) => {
          if (queuedBefore.length === 0) return
          await flushOfflineMessageQueue()
          const remaining = await getQueuedMessagesForUser(currentUserId as string)
          if (remaining.length < queuedBefore.length) {
            pushToast(t('offlineMessagesSent'), 'info')
          }
        })
        .catch(() => undefined)
    }

    window.addEventListener('online', handleOnline)
    return () => {
      window.removeEventListener('online', handleOnline)
    }
  }, [currentUserId, flushOfflineMessageQueue, pushToast])

  return { flushOfflineMessageQueue }
}
