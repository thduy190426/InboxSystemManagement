import { useEffect, useRef, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  dedupeMessagesById,
  getQueuedMessagesForUser,
  removeQueuedMessage,
  mergeQueuedMessages,
  markQueueItemFlushing,
  isQueueItemFlushing,
  type QueuedMessage,
} from '../../services/core/offlineQueue'
import { ApiRequestError } from '../../services/api/apiClient'
import { sendMessage } from '../../services/api/chatApi'
import { vault } from '../../lib/e2ee/vault'
import { deliverSecretOutbox, listSecretOutbox, type SecretOutboxSnapshot } from '../../lib/e2ee/secretOutbox'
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
  return error instanceof ApiRequestError && error.status >= 400 && error.status < 500 &&
    error.status !== 401 && error.status !== 408 && error.status !== 429
}

export function useOfflineQueue({
  currentUserId,
  socketStatus,
  conversationsRef,
  setMessagesByConversation,
  pushToast,
}: UseOfflineQueueProps) {
  const { t } = useTranslation('chatapp')
  const flushingContexts = useRef(new Set<string>())
  const prevSocketStatusRef = useRef(socketStatus)
  const accountContext = useRef({ accountId: currentUserId, generation: 0 })
  if (accountContext.current.accountId !== currentUserId) {
    accountContext.current = { accountId: currentUserId, generation: accountContext.current.generation + 1 }
  }
  const [vaultRevision, setVaultRevision] = useState(0)
  useEffect(() => vault.subscribe(() => setVaultRevision((revision) => revision + 1)), [])

  const isNormalQueueItem = useCallback((item: QueuedMessage) =>
    item.conversationType !== 'secret' && !item.message.isE2ee &&
    conversationsRef?.current.find((conversation) => conversation.id === item.conversationId)?.type !== 'secret',
  [conversationsRef])

  useEffect(() => {
    if (!currentUserId) return
    const context = accountContext.current
    let cancelled = false
    const current = () => !cancelled && accountContext.current === context
    getQueuedMessagesForUser(currentUserId).then((items) => {
      if (!current()) return
      const queued = items.filter(isNormalQueueItem)
      setMessagesByConversation((messages) => {
        if (!current()) return messages
        const next = { ...messages }
        for (const item of queued) {
          next[item.conversationId] = mergeQueuedMessages(next[item.conversationId] ?? [], [
            { ...item.message, state: isQueueItemFlushing(item.message.id) ? 'sending' : 'failed' },
          ])
        }
        return next
      })
    }).catch(() => undefined)
    if (vault.isUnlocked()) {
      const snapshot = vault.snapshot()
      if (snapshot.accountId === currentUserId) {
        listSecretOutbox(vault, snapshot).then((entries) => {
          if (!current()) return
          vault.assertSnapshot(snapshot)
          setMessagesByConversation((messages) => {
            if (!current()) return messages
            try { vault.assertSnapshot(snapshot) } catch { return messages }
            const next = { ...messages }
            for (const entry of entries) {
              next[entry.conversationId] = mergeQueuedMessages(next[entry.conversationId] ?? [], [
                { ...entry.message, state: isQueueItemFlushing(entry.clientMessageId) ? 'sending' : 'failed' },
              ])
            }
            return next
          })
        }).catch(() => undefined)
      }
    }
    return () => { cancelled = true }
  }, [currentUserId, vaultRevision, isNormalQueueItem, setMessagesByConversation])

  useEffect(() => {
    if (!currentUserId || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
    const context = accountContext.current
    function handleSwMessage(event: MessageEvent) {
      if (accountContext.current !== context) return
      const data = event.data
      if (!data || data.type !== 'MESSAGES_SYNCED' || String(data.userId ?? '') !== currentUserId) return
      const synced = Array.isArray(data.synced) ? data.synced : []
      const failed = Array.isArray(data.failedIds) ? data.failedIds : []
      setMessagesByConversation((messages) => {
        if (accountContext.current !== context) return messages
        const next = { ...messages }
        for (const entry of synced) {
          if (!entry?.conversationId || !entry?.tempId || !entry?.message || entry.message.isE2ee) continue
          if (conversationsRef?.current.find((c) => c.id === entry.conversationId)?.type === 'secret') continue
          const existing = next[entry.conversationId]
          if (!existing) continue
          next[entry.conversationId] = dedupeMessagesById(existing.map((message) =>
            message.id === entry.tempId && !message.isE2ee ? entry.message : message,
          ))
        }
        for (const entry of failed) {
          if (!entry?.conversationId || !entry?.tempId) continue
          const existing = next[entry.conversationId]
          if (!existing) continue
          next[entry.conversationId] = existing.map((message) =>
            message.id === entry.tempId && !message.isE2ee ? { ...message, state: 'failed' } : message,
          )
        }
        return next
      })
    }
    navigator.serviceWorker.addEventListener('message', handleSwMessage)
    return () => navigator.serviceWorker.removeEventListener('message', handleSwMessage)
  }, [currentUserId, conversationsRef, setMessagesByConversation])

  const flushOfflineMessageQueue = useCallback(async () => {
    if (!currentUserId || typeof navigator === 'undefined' || !navigator.onLine) return
    const context = accountContext.current
    const current = () => accountContext.current === context
    let snapshot: SecretOutboxSnapshot | undefined
    if (vault.isUnlocked()) {
      const candidate = vault.snapshot()
      if (candidate.accountId === currentUserId) snapshot = candidate
    }
    const flushKey = `${currentUserId}:${context.generation}:${snapshot?.epoch ?? 'locked'}`
    if (flushingContexts.current.has(flushKey)) return
    flushingContexts.current.add(flushKey)
    const updateMessage = (conversationId: string, tempId: string, replace: (message: Message) => Message, secret = false) => {
      setMessagesByConversation((messages) => {
        if (!current()) return messages
        if (secret) {
          try { vault.assertSnapshot(snapshot!) } catch { return messages }
        }
        return {
          ...messages,
          [conversationId]: dedupeMessagesById((messages[conversationId] ?? []).map((message) =>
            message.id === tempId ? replace(message) : message,
          )),
        }
      })
    }
    const runFlush = async () => {
      const queued = await getQueuedMessagesForUser(currentUserId)
      if (!current()) return
      for (const item of queued.filter(isNormalQueueItem)) {
        if (!current()) return
        if (isQueueItemFlushing(item.message.id)) continue
        markQueueItemFlushing(item.message.id, true)
        try {
          updateMessage(item.conversationId, item.message.id, (message) => ({ ...message, state: 'sending' }))
          const created = await sendMessage(item.conversationId, item.message.text, item.parentMessageId, false, undefined, item.message.id)
          if (!current()) return
          await removeQueuedMessage(item.message.id, currentUserId)
          updateMessage(item.conversationId, item.message.id, () => created)
        } catch (error) {
          if (!current()) return
          const permanent = isPermanentQueueError(error)
          if (permanent) await removeQueuedMessage(item.message.id, currentUserId)
          updateMessage(item.conversationId, item.message.id, (message) => ({ ...message, state: 'failed' }))
          if (!permanent) break
        } finally {
          markQueueItemFlushing(item.message.id, false)
        }
      }
      if (!snapshot || !current()) return
      const entries = await listSecretOutbox(vault, snapshot)
      for (const entry of entries) {
        if (!current()) return
        vault.assertSnapshot(snapshot)
        if (isQueueItemFlushing(entry.clientMessageId)) continue
        markQueueItemFlushing(entry.clientMessageId, true)
        try {
          updateMessage(entry.conversationId, entry.clientMessageId, (message) => ({ ...message, state: 'sending' }), true)
          const created = await deliverSecretOutbox(vault, snapshot, entry.clientMessageId, (pending) =>
            sendMessage(pending.conversationId, pending.ciphertext, pending.parentMessageId, true, pending.type, pending.clientMessageId),
          )
          if (!current()) return
          vault.assertSnapshot(snapshot)
          updateMessage(entry.conversationId, entry.clientMessageId, () => created, true)
        } catch (error) {
          if (!current()) return
          try { vault.assertSnapshot(snapshot) } catch { return }
          const permanent = isPermanentQueueError(error)
          updateMessage(entry.conversationId, entry.clientMessageId, (message) => ({ ...message, state: 'failed' }), true)
          // Retain the committed envelope until explicit discard, but do not head-of-line block
          // other secret conversations when this entry fails with a permanent 4xx error.
          if (permanent) continue
          break
        } finally {
          markQueueItemFlushing(entry.clientMessageId, false)
        }
      }
    }
    try {
      if (navigator.locks?.request) {
        await navigator.locks.request('inbox_offline_queue_sync', { ifAvailable: true }, async (lock) => {
          if (lock && current()) await runFlush()
        })
      } else {
        // Secret work is still gated by the vault's origin-wide owner lock.
        await runFlush()
      }
    } finally {
      flushingContexts.current.delete(flushKey)
    }
  }, [currentUserId, vaultRevision, isNormalQueueItem, setMessagesByConversation])

  useEffect(() => {
    if (!currentUserId) return
    flushOfflineMessageQueue().catch(() => undefined)
    const context = accountContext.current
    function handleOnline() {
      getQueuedMessagesForUser(currentUserId!).then(async (before) => {
        if (accountContext.current !== context) return
        await flushOfflineMessageQueue()
        const remaining = await getQueuedMessagesForUser(currentUserId!)
        if (accountContext.current === context && remaining.length < before.length) pushToast(t('offlineMessagesSent'), 'info')
      }).catch(() => undefined)
    }
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [currentUserId, flushOfflineMessageQueue, pushToast, t])

  useEffect(() => {
    const previous = prevSocketStatusRef.current
    prevSocketStatusRef.current = socketStatus
    if (currentUserId && previous && previous !== 'connected' && socketStatus === 'connected') {
      flushOfflineMessageQueue().catch(() => undefined)
    }
  }, [currentUserId, socketStatus, flushOfflineMessageQueue])

  return { flushOfflineMessageQueue }
}
