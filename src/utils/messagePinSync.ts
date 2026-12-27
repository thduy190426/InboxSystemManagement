import type { Message } from '../types'

export type MessagePinChangePayload = {
  conversationId?: string
  messageId?: string
  isPinned?: boolean
  pinnedAt?: string | null
  pinnedBy?: string | null
}

function toTimestamp(value?: string | null): number {
  if (!value) return 0
  const ms = new Date(value).getTime()
  return Number.isFinite(ms) ? ms : 0
}

/**
 * Sorts pinned messages newest-pinned first, falling back to createdAt and numeric id.
 */
export function sortPinnedMessagesDesc(messages: Message[]): Message[] {
  return [...messages].sort((a, b) => {
    const aPin = toTimestamp(a.pinnedAt)
    const bPin = toTimestamp(b.pinnedAt)
    if (aPin !== bPin) return bPin - aPin

    const aCreated = toTimestamp(a.createdAt)
    const bCreated = toTimestamp(b.createdAt)
    if (aCreated !== bCreated) return bCreated - aCreated

    const aNum = Number(a.id)
    const bNum = Number(b.id)
    if (Number.isFinite(aNum) && Number.isFinite(bNum)) return bNum - aNum
    return String(b.id).localeCompare(String(a.id))
  })
}

/**
 * Patches pin metadata onto a loaded message list immutably without reordering.
 */
export function applyPinStateToMessages(
  messages: Message[],
  payload: {
    messageId: string
    isPinned: boolean
    pinnedAt?: string | null
    pinnedBy?: string | null
  },
): Message[] {
  let changed = false
  const next = messages.map((message) => {
    if (message.id !== payload.messageId) return message
    changed = true
    return {
      ...message,
      isPinned: payload.isPinned,
      pinnedAt: payload.isPinned ? (payload.pinnedAt ?? message.pinnedAt) : undefined,
      pinnedBy: payload.isPinned ? (payload.pinnedBy ?? message.pinnedBy) : undefined,
    }
  })
  return changed ? next : messages
}

/**
 * Removes a message ID from a cached pinned list (used on unpin, recall, or delete-for-me).
 */
export function removeMessageFromPinnedList(
  pinnedList: Message[],
  messageId: string,
): Message[] {
  const next = pinnedList.filter((message) => message.id !== messageId)
  return next.length === pinnedList.length ? pinnedList : next
}

/**
 * Applies a newly toggled Message object to the cached pinned list immediately
 * before the authoritative server refresh returns.
 */
export function upsertPinnedMessage(
  pinnedList: Message[],
  message: Message,
): Message[] {
  if (!message.isPinned || message.isRecalled) {
    return removeMessageFromPinnedList(pinnedList, message.id)
  }
  const withoutExisting = pinnedList.filter((item) => item.id !== message.id)
  return sortPinnedMessagesDesc([message, ...withoutExisting])
}
