import type { Message } from '../types.ts'
import { isCallSystemText } from './callFormatters.ts'

export type CollapsedSystemMessagesResult = {
  messages: Message[]
  groupCountById: Record<string, number>
  collapsedToLeaderId: Record<string, string>
}

function parseDateSafe(message?: Message): Date | null {
  const value = message?.createdAt || message?.updatedAt
  if (!value) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function isSameCalendarDay(left: Date | null, right: Date | null): boolean {
  if (!left || !right) return false
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  )
}

export const MESSAGE_GROUP_TIME_WINDOW_MS = 10 * 60 * 1000

function isCollapsibleSystemMessage(message?: Message): boolean {
  return Boolean(message && message.author === 'system' && !isCallSystemText(message.text))
}

export function shouldGroupConsecutiveMessages(
  message: Message,
  sibling?: Message,
  timeWindowMs = MESSAGE_GROUP_TIME_WINDOW_MS,
): boolean {
  if (!sibling) return false

  const isMessageNonCallSystem = message.author === 'system' && !isCallSystemText(message.text)
  const isSiblingNonCallSystem = sibling.author === 'system' && !isCallSystemText(sibling.text)
  if (isMessageNonCallSystem || isSiblingNonCallSystem) {
    return false
  }

  const sameAuthor =
    message.author === sibling.author &&
    (message.author === 'me' || (message.senderName || '') === (sibling.senderName || ''))
  if (!sameAuthor) return false

  const date1 = parseDateSafe(message)
  const date2 = parseDateSafe(sibling)
  if (!date1 || !date2) return false

  return (
    isSameCalendarDay(date1, date2) &&
    Math.abs(date1.getTime() - date2.getTime()) <= timeWindowMs
  )
}

/**
 * Collapses consecutive identical same-day non-call system messages into a single leader entry
 * so virtualized lists never mount zero-height placeholder rows (`display: none`).
 */
export function collapseConsecutiveSystemMessages(
  messages: Message[],
): CollapsedSystemMessagesResult {
  const visibleMessages: Message[] = []
  const groupCountById: Record<string, number> = {}
  const collapsedToLeaderId: Record<string, string> = {}

  for (const message of messages) {
    const previousLeader = visibleMessages[visibleMessages.length - 1]

    if (
      isCollapsibleSystemMessage(message) &&
      isCollapsibleSystemMessage(previousLeader) &&
      previousLeader.text === message.text &&
      (previousLeader.senderName || '') === (message.senderName || '') &&
      isSameCalendarDay(parseDateSafe(message), parseDateSafe(previousLeader))
    ) {
      groupCountById[previousLeader.id] = (groupCountById[previousLeader.id] ?? 1) + 1
      collapsedToLeaderId[message.id] = previousLeader.id
      continue
    }

    visibleMessages.push(message)
    if (isCollapsibleSystemMessage(message)) {
      groupCountById[message.id] = 1
    }
  }

  return {
    messages: visibleMessages,
    groupCountById,
    collapsedToLeaderId,
  }
}
