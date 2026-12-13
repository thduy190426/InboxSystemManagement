import localforage from 'localforage'
import type { Conversation, Message } from '../../types'
import type { QueuedMessage } from './offlineQueue'
import {
  OFFLINE_CACHE_VERSION, isNormalConversationType, isNormalPendingMessage, isRecord,
  sanitizeConversationsForPersistence, sanitizeMessageForPersistence,
} from '../../lib/e2ee/secretPersistence'

export const conversationsStore = localforage.createInstance({
  name: 'inbox_offline_db',
  storeName: 'conversations'
})

export const messagesStore = localforage.createInstance({
  name: 'inbox_offline_db',
  storeName: 'messages'
})

export const pendingMessagesStore = localforage.createInstance({
  name: 'inbox_offline_db',
  storeName: 'pending_messages'
})

export const authStore = localforage.createInstance({
  name: 'inbox_offline_db',
  storeName: 'auth'
})

function cacheKey(userId: string, recordId: string) {
  return `safe-v2:${encodeURIComponent(userId)}:${encodeURIComponent(recordId)}`
}

export async function cacheConversations(conversations: Conversation[], userId?: string) {
  if (!userId) return
  await conversationsStore.setItem(cacheKey(userId, 'all'), {
    version: OFFLINE_CACHE_VERSION, userId, data: sanitizeConversationsForPersistence(conversations),
  })
}

export async function getCachedConversations(userId?: string): Promise<Conversation[]> {
  if (!userId) return []
  const record = await conversationsStore.getItem<unknown>(cacheKey(userId, 'all'))
  if (!isRecord(record) || record.version !== OFFLINE_CACHE_VERSION || record.userId !== userId) return []
  return sanitizeConversationsForPersistence(record.data)
}

export async function cacheMessages(
  conversationId: string, messages: Message[], userId?: string, conversationType?: Conversation['type'],
) {
  if (!userId || !isNormalConversationType(conversationType)) return
  const data = messages.flatMap((message) => sanitizeMessageForPersistence(message, conversationType) ?? [])
  await messagesStore.setItem(cacheKey(userId, conversationId), {
    version: OFFLINE_CACHE_VERSION, userId, conversationId, conversationType, data,
  })
}

export async function getCachedMessages(conversationId: string, userId?: string): Promise<Message[]> {
  if (!userId) return []
  const record = await messagesStore.getItem<unknown>(cacheKey(userId, conversationId))
  if (!isRecord(record) || record.version !== OFFLINE_CACHE_VERSION || record.userId !== userId ||
    record.conversationId !== conversationId || !Array.isArray(record.data) ||
    !isNormalConversationType(record.conversationType)) return []
  return record.data.flatMap((message) => sanitizeMessageForPersistence(message, record.conversationType) ?? [])
}

function makePendingKey(userId: string | undefined, messageId: string) {
  return `${userId ? String(userId) : 'anon'}:${messageId}`
}

function normalPendingRow(value: unknown): QueuedMessage | null {
  if (!isNormalPendingMessage(value)) return null
  const item = value as QueuedMessage
  const message = sanitizeMessageForPersistence(item.message, item.conversationType)
  if (!message) return null
  return { conversationId: item.conversationId, conversationType: item.conversationType,
    userId: item.userId, message,
    ...(typeof item.parentMessageId === 'string' ? { parentMessageId: item.parentMessageId } : {}) }
}

export async function savePendingMessage(item: QueuedMessage) {
  const safe = normalPendingRow(item)
  if (!safe) throw new Error('Secret or unclassified pending messages require the unlocked vault')
  await pendingMessagesStore.setItem(makePendingKey(safe.userId, safe.message.id), safe)
}

export async function getPendingMessages(): Promise<QueuedMessage[]> {
  const items: QueuedMessage[] = []
  await pendingMessagesStore.iterate<unknown, void>((value, key) => {
    if (key === 'queue' && Array.isArray(value)) {
      for (const entry of value) {
        const safe = normalPendingRow(entry)
        if (safe) items.push(safe)
      }
      return
    }
    const safe = normalPendingRow(value)
    if (safe) items.push(safe)
  })

  return items.sort((a, b) => {
    const timeA = new Date(a.message.createdAt || 0).getTime()
    const timeB = new Date(b.message.createdAt || 0).getTime()
    if (timeA !== timeB) return timeA - timeB
    return String(a.message.id).localeCompare(String(b.message.id))
  })
}

async function removeNormalPendingMatching(predicate: (item: QueuedMessage) => boolean) {
  const changes: { key: string; remaining?: unknown[] }[] = []
  await pendingMessagesStore.iterate<unknown, void>((value, key) => {
    if (key === 'queue' && Array.isArray(value)) {
      const remaining = value.filter((entry) => {
        const safe = normalPendingRow(entry)
        return !safe || !predicate(safe)
      })
      if (remaining.length !== value.length) changes.push({ key, remaining })
    } else {
      const safe = normalPendingRow(value)
      if (safe && predicate(safe)) changes.push({ key })
    }
  })
  await Promise.all(changes.map(({ key, remaining }) => remaining?.length
    ? pendingMessagesStore.setItem(key, remaining) : pendingMessagesStore.removeItem(key)))
}

// Unknown/secret legacy rows are quarantined for explicit migration, never cleared on logout.
export async function clearPendingMessages() {
  await removeNormalPendingMatching(() => true)
}

export async function clearPendingMessagesForUser(userId: string) {
  if (userId) await removeNormalPendingMatching((item) => item.userId === userId)
}

export async function removePendingMessagesForConversation(conversationId: string, userId?: string) {
  if (conversationId) await removeNormalPendingMatching((item) => item.conversationId === conversationId &&
    (!userId || item.userId === userId))
}

export async function removePendingMessage(messageId: string, userId?: string) {
  if (messageId) await removeNormalPendingMatching((item) => item.message.id === messageId &&
    (!userId || item.userId === userId))
}

export async function cacheAuthToken(token: string, userId?: string | number) {
  await authStore.setItem('session', {
    refreshToken: token,
    userId: userId !== undefined && userId !== null ? String(userId) : null,
  })
  await authStore.removeItem('refreshToken').catch(() => undefined)
}

export async function clearAuthTokenCache() {
  await Promise.allSettled([
    authStore.removeItem('session'),
    authStore.removeItem('refreshToken'),
  ])
}

export async function getCachedAuthToken(): Promise<string | null> {
  const session = await authStore.getItem<{ refreshToken?: string }>('session')
  if (session?.refreshToken) return session.refreshToken
  return await authStore.getItem<string>('refreshToken')
}

export async function clearOfflineUserCaches(options?: {
  preservePendingQueue?: boolean
  clearPendingForUserId?: string
}) {
  const clearSafeRecords = async (store: LocalForage) => {
    const keys: string[] = []
    await store.iterate<unknown, void>((value, key) => {
      if (key.startsWith('safe-v2:') && isRecord(value) && value.version === OFFLINE_CACHE_VERSION &&
        typeof value.userId === 'string') keys.push(key)
    })
    await Promise.all(keys.map((key) => store.removeItem(key)))
  }
  // Unscoped legacy caches may contain plaintext awaiting consented migration.
  const tasks: Promise<unknown>[] = [clearSafeRecords(conversationsStore), clearSafeRecords(messagesStore)]
  if (options?.clearPendingForUserId) {
    tasks.push(clearPendingMessagesForUser(options.clearPendingForUserId))
  } else if (!options?.preservePendingQueue) {
    tasks.push(clearPendingMessages())
  }
  await Promise.allSettled(tasks)
}

export async function registerBackgroundSync() {
  if (
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('SyncManager' in window)
  ) {
    return
  }
  try {
    const registration = (await navigator.serviceWorker.getRegistration()) as
      | (ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } })
      | undefined
    if (!registration?.active) {
      return
    }
    await registration.sync?.register('sync-messages')
  } catch (err) {
    console.error('Failed to register background sync', err)
  }
}
