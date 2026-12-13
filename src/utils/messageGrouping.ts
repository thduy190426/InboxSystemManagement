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

function isCollapsibleSystemMessage(message?: Message): boolean {
  return Boolean(message && message.author === 'system' && !isCallSystemText(message.text))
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
