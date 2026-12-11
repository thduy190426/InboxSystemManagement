import localforage from 'localforage'
import type { Conversation, Message } from '../../types'
import type { QueuedMessage } from './offlineQueue'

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

export async function cacheConversations(conversations: Conversation[]) {
  await conversationsStore.setItem('all', conversations)
}

export async function getCachedConversations(): Promise<Conversation[]> {
  const data = await conversationsStore.getItem<Conversation[]>('all')
  return data || []
}

export async function cacheMessages(conversationId: string, messages: Message[]) {
  await messagesStore.setItem(conversationId, messages)
}

export async function getCachedMessages(conversationId: string): Promise<Message[]> {
  const data = await messagesStore.getItem<Message[]>(conversationId)
  return data || []
}

function makePendingKey(userId: string | undefined, messageId: string) {
  return `${userId ? String(userId) : 'anon'}:${messageId}`
}

export async function savePendingMessage(item: QueuedMessage) {
  await pendingMessagesStore.setItem(makePendingKey(item.userId, item.message.id), item)
}

export async function getPendingMessages(): Promise<QueuedMessage[]> {
  const items: QueuedMessage[] = []
  await pendingMessagesStore.iterate<unknown, void>((value, key) => {
    if (key === 'queue' && Array.isArray(value)) {
      for (const entry of value) {
        if (entry?.message?.id) items.push(entry as QueuedMessage)
      }
      return
    }
    const candidate = value as QueuedMessage | null
    if (candidate?.message?.id) {
      items.push(candidate)
    }
  })

  return items.sort((a, b) => {
    const timeA = new Date(a.message.createdAt || 0).getTime()
    const timeB = new Date(b.message.createdAt || 0).getTime()
    if (timeA !== timeB) return timeA - timeB
    return String(a.message.id).localeCompare(String(b.message.id))
  })
}

export async function clearPendingMessages() {
  await pendingMessagesStore.clear()
}

export async function clearPendingMessagesForUser(userId: string) {
  if (!userId) return
  const keysToRemove: string[] = []
  await pendingMessagesStore.iterate<unknown, void>((value, key) => {
    if (key === 'queue') return
    const item = value as QueuedMessage | null
    if (key.startsWith(`${userId}:`) || (item && String(item.userId) === String(userId))) {
      keysToRemove.push(key)
    }
  })
  await Promise.all(keysToRemove.map((k) => pendingMessagesStore.removeItem(k)))
}

export async function removePendingMessagesForConversation(conversationId: string, userId?: string) {
  if (!conversationId) return
  const keysToRemove: string[] = []
  let legacyQueue: QueuedMessage[] | null = null
  await pendingMessagesStore.iterate<unknown, void>((value, key) => {
    if (key === 'queue' && Array.isArray(value)) {
      legacyQueue = value as QueuedMessage[]
      return
    }
    const item = value as QueuedMessage | null
    if (
      item &&
      String(item.conversationId) === String(conversationId) &&
      (!userId || String(item.userId) === String(userId))
    ) {
      keysToRemove.push(key)
    }
  })
  await Promise.all(keysToRemove.map((k) => pendingMessagesStore.removeItem(k)))
  if (legacyQueue) {
    const filtered = (legacyQueue as QueuedMessage[]).filter(
      (item) =>
        !(
          String(item?.conversationId) === String(conversationId) &&
          (!userId || String(item?.userId) === String(userId))
        ),
    )
    if (filtered.length === 0) {
      await pendingMessagesStore.removeItem('queue')
    } else if (filtered.length !== (legacyQueue as QueuedMessage[]).length) {
      await pendingMessagesStore.setItem('queue', filtered)
    }
  }
}

export async function removePendingMessage(messageId: string, userId?: string) {
  if (!messageId) return
  if (userId) {
    const removed = await pendingMessagesStore.getItem(makePendingKey(userId, messageId))
    if (removed) {
      await pendingMessagesStore.removeItem(makePendingKey(userId, messageId))
      return
    }
  }
  const keysToRemove: string[] = []
  let legacyQueue: QueuedMessage[] | null = null
  await pendingMessagesStore.iterate<unknown, void>((value, key) => {
    if (key === 'queue' && Array.isArray(value)) {
      legacyQueue = value as QueuedMessage[]
      return
    }
    const item = value as QueuedMessage | null
    if (item?.message?.id === messageId && (!userId || String(item.userId) === String(userId))) {
      keysToRemove.push(key)
    }
  })
  await Promise.all(keysToRemove.map((k) => pendingMessagesStore.removeItem(k)))
  if (legacyQueue) {
    const filtered = (legacyQueue as QueuedMessage[]).filter((m) => m?.message?.id !== messageId)
    if (filtered.length === 0) {
      await pendingMessagesStore.removeItem('queue')
    } else if (filtered.length !== (legacyQueue as QueuedMessage[]).length) {
      await pendingMessagesStore.setItem('queue', filtered)
    }
  }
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
  const tasks: Promise<unknown>[] = [
    conversationsStore.clear(),
    messagesStore.clear(),
  ]
  if (options?.clearPendingForUserId) {
    tasks.push(clearPendingMessagesForUser(options.clearPendingForUserId))
  } else if (!options?.preservePendingQueue) {
    tasks.push(pendingMessagesStore.clear())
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
