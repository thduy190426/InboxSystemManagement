import { useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import {
  dedupeMessagesById,
  getQueuedMessagesForUser,
  removeQueuedMessage,
  mergeQueuedMessages,
  markQueueItemFlushing,
  type QueuedMessage,
} from '../../services/core/offlineQueue'
import { ApiRequestError } from '../../services/api/apiClient'
import { sendMessage, fetchConversationMembers } from '../../services/api/chatApi'
import { saveE2eePlaintext } from '../../lib/e2ee/e2eePlaintextCache'
import type { Conversation, ConversationMember, Message } from '../../types'

type UseOfflineQueueProps = {
  currentUserId: string | undefined;
  socketStatus?: 'connected' | 'reconnecting' | 'disconnected';
  conversationsRef?: React.MutableRefObject<Conversation[]>;
  membersByConversationRef?: React.MutableRefObject<Record<string, ConversationMember[]>>;
  setMessagesByConversation: React.Dispatch<React.SetStateAction<Record<string, Message[]>>>;
  pushToast: (text: string, tone?: 'info' | 'error') => void;
}

function isPermanentQueueError(error: unknown): boolean {
  if (!(error instanceof ApiRequestError)) return false
  return (
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 401 &&
    error.status !== 408 &&
    error.status !== 429
  )
}

export function useOfflineQueue({
  currentUserId,
  socketStatus,
  conversationsRef,
  membersByConversationRef,
  setMessagesByConversation,
  pushToast,
}: UseOfflineQueueProps) {
  const { t } = useTranslation('chatapp')
  const isFlushingOfflineQueueRef = useRef(false)
  const prevSocketStatusRef = useRef(socketStatus)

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

  useEffect(() => {
    if (!currentUserId || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return

    function handleSwMessage(event: MessageEvent) {
      const data = event.data
      if (!data || data.type !== 'MESSAGES_SYNCED') return
      if (data.userId && String(data.userId) !== String(currentUserId)) return

      const syncedList = Array.isArray(data.synced) ? data.synced : []
      const failedList = Array.isArray(data.failedIds) ? data.failedIds : []
      if (syncedList.length === 0 && failedList.length === 0) return

      setMessagesByConversation((current) => {
        const next = { ...current }
        for (const entry of syncedList) {
          if (!entry?.conversationId || !entry?.tempId || !entry?.message) continue
          const existing = next[entry.conversationId]
          if (!existing) continue
          next[entry.conversationId] = dedupeMessagesById(
            existing.map((msg) => (msg.id === entry.tempId ? entry.message : msg)),
          )
        }
        for (const failed of failedList) {
          if (!failed?.conversationId || !failed?.tempId) continue
          const existing = next[failed.conversationId]
          if (!existing) continue
          next[failed.conversationId] = existing.map((msg) =>
            msg.id === failed.tempId ? { ...msg, state: 'failed' } : msg,
          )
        }
        return next
      })
    }

    navigator.serviceWorker.addEventListener('message', handleSwMessage)
    return () => navigator.serviceWorker.removeEventListener('message', handleSwMessage)
  }, [currentUserId, setMessagesByConversation])

  const flushOfflineMessageQueue = useCallback(async () => {
    if (!currentUserId) return
    if (isFlushingOfflineQueueRef.current || !navigator.onLine) {
      return
    }

    isFlushingOfflineQueueRef.current = true

    const runFlush = async () => {
      const queuedMessages = await getQueuedMessagesForUser(currentUserId)
      if (queuedMessages.length === 0) return

      for (const queuedItem of queuedMessages) {
        markQueueItemFlushing(queuedItem.message.id, true)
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
          const isSecret = conv?.type === 'secret' || queuedItem.conversationType === 'secret'
          if (isSecret) {
            let members = membersByConversationRef?.current[queuedItem.conversationId] || []
            if (members.length === 0) {
              members = await fetchConversationMembers(queuedItem.conversationId).catch(() => [])
            }
            const remoteUser = members.find((m) => String(m.id) !== String(currentUserId))
            if (!remoteUser) {
              throw new Error('Missing peer for secret message')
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
            queuedItem.message.id,
          )

          if (isE2ee && createdMessage.id) {
            await saveE2eePlaintext(currentUserId, createdMessage.id, queuedItem.message.text)
          }

          await removeQueuedMessage(queuedItem.message.id, currentUserId)
          setMessagesByConversation((current) => ({
            ...current,
            [queuedItem.conversationId]: dedupeMessagesById(
              (current[queuedItem.conversationId] ?? []).map((message) =>
                message.id === queuedItem.message.id ? createdMessage : message,
              ),
            ),
          }))
        } catch (error) {
          const permanent = isPermanentQueueError(error)
          if (permanent) {
            await removeQueuedMessage(queuedItem.message.id, currentUserId).catch(() => undefined)
          }
          setMessagesByConversation((current) => ({
            ...current,
            [queuedItem.conversationId]: (current[queuedItem.conversationId] ?? []).map((message) =>
              message.id === queuedItem.message.id ? { ...message, state: 'failed' } : message,
            ),
          }))
          if (!permanent) {
            break
          }
        } finally {
          markQueueItemFlushing(queuedItem.message.id, false)
        }
      }
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.locks?.request) {
        await navigator.locks.request(
          'inbox_offline_queue_sync',
          { ifAvailable: true },
          async (lock) => {
            if (!lock) return
            await runFlush()
          },
        )
      } else {
        await runFlush()
      }
    } finally {
      isFlushingOfflineQueueRef.current = false
    }
  }, [currentUserId, conversationsRef, membersByConversationRef, setMessagesByConversation])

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
  }, [currentUserId, flushOfflineMessageQueue, pushToast, t])

  useEffect(() => {
    const prevStatus = prevSocketStatusRef.current
    prevSocketStatusRef.current = socketStatus
    if (currentUserId && prevStatus && prevStatus !== 'connected' && socketStatus === 'connected') {
      flushOfflineMessageQueue().catch(() => undefined)
    }
  }, [currentUserId, socketStatus, flushOfflineMessageQueue])

  return { flushOfflineMessageQueue }
}
