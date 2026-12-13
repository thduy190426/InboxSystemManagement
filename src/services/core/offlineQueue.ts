import type { Message } from '../../types'
import { isNormalPendingMessage } from '../../lib/e2ee/secretPersistence'
import {
  savePendingMessage,
  getPendingMessages,
  removePendingMessage as removePendingIndexedDB,
  removePendingMessagesForConversation as removeConversationPendingIndexedDB,
  registerBackgroundSync,
} from './indexedDB'

export const SIDEBAR_STATE_KEY = 'sidebar_is_open'
export const INBOX_WIDTH_KEY = 'inbox_width'

export const COMPACT_LAYOUT_MEDIA_QUERY = '(max-width: 1024px)'
export const MESSAGE_PAGE_LIMIT = 40
export const CONVERSATION_FILTERS: string[] = ['all', 'unread', 'requests', 'group', 'secret', 'archived']

export type QueuedMessage = {
  conversationId: string
  conversationType?: 'direct' | 'group' | 'support' | 'secret'
  message: Message
  parentMessageId?: string
  userId: string
}

export function dedupeMessagesById(messages: Message[]) {
  const seen = new Map<string, Message>()
  for (const msg of messages) {
    if (!msg?.id) continue
    seen.set(msg.id, msg)
  }
  return Array.from(seen.values())
}

export function mergeLatestMessages(existingMessages: Message[], incomingMessages: Message[]) {
  const incomingById = new Map(incomingMessages.map((message) => [message.id, message]))
  const existingIds = new Set(existingMessages.map((message) => message.id))
  const updatedMessages = existingMessages.map((message) => incomingById.get(message.id) ?? message)
  const newMessages = incomingMessages.filter((message) => !existingIds.has(message.id))

  const merged = dedupeMessagesById([...updatedMessages, ...newMessages])
  return merged.sort((a, b) => {
    const aTime = new Date(a.createdAt || a.updatedAt || 0).getTime()
    const bTime = new Date(b.createdAt || b.updatedAt || 0).getTime()
    if (aTime !== bTime) return aTime - bTime
    const aNum = Number(a.id)
    const bNum = Number(b.id)
    if (Number.isFinite(aNum) && Number.isFinite(bNum)) return aNum - bNum
    return a.id.localeCompare(b.id)
  })
}

export function prependOlderMessages(existingMessages: Message[], olderMessages: Message[]) {
  const existingIds = new Set(existingMessages.map((message) => message.id))
  const newOlderMessages = olderMessages.filter((message) => !existingIds.has(message.id))

  const merged = dedupeMessagesById([...newOlderMessages, ...existingMessages])
  return merged.sort((a, b) => {
    const aTime = new Date(a.createdAt || a.updatedAt || 0).getTime()
    const bTime = new Date(b.createdAt || b.updatedAt || 0).getTime()
    if (aTime !== bTime) return aTime - bTime
    const aNum = Number(a.id)
    const bNum = Number(b.id)
    if (Number.isFinite(aNum) && Number.isFinite(bNum)) return aNum - bNum
    return a.id.localeCompare(b.id)
  })
}

export function getInitialSidebarState() {
  return localStorage.getItem(SIDEBAR_STATE_KEY) === 'true'
}

export function getInitialInboxWidth() {
  const saved = localStorage.getItem(INBOX_WIDTH_KEY)
  const width = saved ? parseInt(saved, 10) : 420
  return Math.max(350, Math.min(width, 600))
}

export function getInitialCompactLayoutState() {
  return typeof window !== 'undefined' && window.matchMedia(COMPACT_LAYOUT_MEDIA_QUERY).matches
}

const activeFlushingIds = new Set<string>()

export function markQueueItemFlushing(messageId: string, isFlushing: boolean) {
  if (!messageId) return
  if (isFlushing) {
    activeFlushingIds.add(messageId)
  } else {
    activeFlushingIds.delete(messageId)
  }
}

export function isQueueItemFlushing(messageId: string): boolean {
  return activeFlushingIds.has(messageId)
}

export async function getQueuedMessagesForUser(userId: string) {
  if (!userId) {
    return []
  }

  const queue = await getPendingMessages()
  return queue.filter((item) => item.userId === userId)
}

export async function upsertQueuedMessage(
  item: QueuedMessage,
  options?: { scheduleBackgroundSync?: boolean },
) {
  if (!isNormalPendingMessage(item)) {
    throw new Error('Secret or unclassified pending messages require the unlocked vault')
  }
  await savePendingMessage(item)
  if (options?.scheduleBackgroundSync) {
    void registerBackgroundSync()
  }
}

export async function removeQueuedMessage(messageId: string, userId?: string) {
  await removePendingIndexedDB(messageId, userId)
}

export async function removeQueuedMessagesForConversation(conversationId: string, userId?: string) {
  await removeConversationPendingIndexedDB(conversationId, userId)
}

export function mergeQueuedMessages(existingMessages: Message[], queuedMessages: Message[]) {
  const queuedById = new Map(queuedMessages.map((message) => [message.id, message]))
  const mergedMessages = existingMessages.map((message) => queuedById.get(message.id) ?? message)
  const existingIds = new Set(existingMessages.map((message) => message.id))
  const missingQueuedMessages = queuedMessages.filter((message) => !existingIds.has(message.id))

  return [...mergedMessages, ...missingQueuedMessages]
}
