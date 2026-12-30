import type { Message } from '../types.ts'
import { isCallSystemText } from './callFormatters.ts'

export type ReceiptMember = {
  id: string
  userId?: number | string
  fullName?: string | null
  handle?: string | null
  nickname?: string | null
  avatarUrl?: string | null
  lastReadMessageId?: string | number | null
  lastReadAt?: string | null
}

export type MessageReceiptStatus = 'sending' | 'failed' | 'sent' | 'delivered' | 'seen'

export type ComputedMessageReceipts = {
  seenByMessageId: Map<string, ReceiptMember[]>
  statusToShowByMessageId: Map<string, MessageReceiptStatus>
}

export const MAX_VISIBLE_READ_AVATARS = 4

function toPositiveSafeInt(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  if (!/^[1-9]\d*$/.test(text)) return null
  const num = Number(text)
  return Number.isSafeInteger(num) && num > 0 ? num : null
}

function getEffectiveAuthor(
  msg: Message,
  myNumericUserId: number | string | undefined,
): 'me' | 'them' | 'system' {
  if (msg.author === 'system' && isCallSystemText(msg.text)) {
    if (
      typeof msg.senderId === 'number' &&
      myNumericUserId !== undefined &&
      Number(msg.senderId) === Number(myNumericUserId)
    ) {
      return 'me'
    }
    const text = msg.text || ''
    return text.includes('Đã hủy') || text.includes('gọi đi') ? 'me' : 'them'
  }
  return msg.author
}

function isSameUserAsMember(
  userIdOrPublicId: string | number | undefined,
  member: ReceiptMember,
): boolean {
  if (userIdOrPublicId === undefined || userIdOrPublicId === null || userIdOrPublicId === '') {
    return false
  }
  const needle = String(userIdOrPublicId)
  return (
    needle === String(member.id) ||
    (member.userId !== undefined && member.userId !== null && needle === String(member.userId))
  )
}

function isMessageSentByMember(msg: Message, member: ReceiptMember): boolean {
  if (
    msg.senderId !== undefined &&
    msg.senderId !== null &&
    member.userId !== undefined &&
    member.userId !== null &&
    String(msg.senderId) === String(member.userId)
  ) {
    return true
  }
  return false
}

function sortReceiptMembers(list: ReceiptMember[]): ReceiptMember[] {
  return [...list].sort((a, b) => {
    const timeA = a.lastReadAt ? Date.parse(a.lastReadAt) : 0
    const timeB = b.lastReadAt ? Date.parse(b.lastReadAt) : 0
    const validA = Number.isNaN(timeA) ? 0 : timeA
    const validB = Number.isNaN(timeB) ? 0 : timeB
    if (validA !== validB) return validB - validA
    const nameA = (a.nickname || a.fullName || a.handle || '').toLowerCase()
    const nameB = (b.nickname || b.fullName || b.handle || '').toLowerCase()
    return nameA.localeCompare(nameB)
  })
}

/**
 * Computes Messenger-style read-receipt avatar anchors and minimal status-frontier labels
 * once per conversation render so MessageItem avoids repeating "Seen at..." on every bubble.
 */
export function computeMessageReceipts(params: {
  messages: Message[]
  members?: ReceiptMember[]
  currentUserId?: string
  showReadReceipts?: boolean
  restricted?: boolean
}): ComputedMessageReceipts {
  const {
    messages,
    members = [],
    currentUserId,
    showReadReceipts = true,
    restricted = false,
  } = params

  const seenByMessageId = new Map<string, ReceiptMember[]>()
  const statusToShowByMessageId = new Map<string, MessageReceiptStatus>()
  if (!messages.length) {
    return { seenByMessageId, statusToShowByMessageId }
  }

  const canShowRead = Boolean(showReadReceipts && !restricted)
  const selfMember = currentUserId
    ? members.find((m) => isSameUserAsMember(currentUserId, m))
    : undefined
  const myNumericUserId = selfMember?.userId

  const exactIndexById = new Map<string, number>()
  const numericEntries: Array<{ num: number; index: number }> = []
  const authors: Array<'me' | 'them' | 'system'> = []
  const isCallFlags: boolean[] = []

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i]
    exactIndexById.set(String(msg.id), i)
    const numId = toPositiveSafeInt(msg.id)
    if (numId !== null) {
      numericEntries.push({ num: numId, index: i })
    }
    const callFlag = msg.author === 'system' && isCallSystemText(msg.text)
    isCallFlags.push(callFlag)
    authors.push(getEffectiveAuthor(msg, myNumericUserId))
  }

  let lastSeenAvatarIndex = -1
  if (canShowRead && members.length > 0) {
    const buckets = new Map<number, ReceiptMember[]>()
    for (const member of members) {
      if (!member.lastReadMessageId) continue
      if (currentUserId && isSameUserAsMember(currentUserId, member)) continue

      const rawReadId = String(member.lastReadMessageId)
      let targetIndex = exactIndexById.get(rawReadId) ?? -1

      if (targetIndex === -1) {
        const readNum = toPositiveSafeInt(rawReadId)
        if (readNum !== null) {
          for (let j = numericEntries.length - 1; j >= 0; j -= 1) {
            if (numericEntries[j].num <= readNum) {
              targetIndex = numericEntries[j].index
              break
            }
          }
        }
      }

      if (targetIndex === -1) continue
      const targetMsg = messages[targetIndex]
      if (isMessageSentByMember(targetMsg, member)) continue

      const list = buckets.get(targetIndex)
      if (list) {
        list.push(member)
      } else {
        buckets.set(targetIndex, [member])
      }
      if (targetIndex > lastSeenAvatarIndex) {
        lastSeenAvatarIndex = targetIndex
      }
    }

    for (const [index, list] of buckets.entries()) {
      seenByMessageId.set(messages[index].id, sortReceiptMembers(list))
    }
  }

  let lastOutgoingSentIndex = -1
  let lastOutgoingDeliveredIndex = -1
  let lastOutgoingSeenIndex = -1

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i]
    if (authors[i] !== 'me' || isCallFlags[i] || msg.isRecalled) continue

    const state = msg.state
    if (state === 'sending' || state === 'failed') {
      statusToShowByMessageId.set(msg.id, state)
      continue
    }

    if (canShowRead && state === 'seen') {
      lastOutgoingSeenIndex = i
    } else if (state === 'delivered' || (!canShowRead && state === 'seen')) {
      lastOutgoingDeliveredIndex = i
    } else {
      lastOutgoingSentIndex = i
    }
  }

  if (
    lastOutgoingSeenIndex !== -1 &&
    lastOutgoingSeenIndex > lastSeenAvatarIndex &&
    !seenByMessageId.has(messages[lastOutgoingSeenIndex].id)
  ) {
    statusToShowByMessageId.set(messages[lastOutgoingSeenIndex].id, 'seen')
  }

  if (
    lastOutgoingDeliveredIndex !== -1 &&
    lastOutgoingDeliveredIndex > lastOutgoingSeenIndex &&
    lastOutgoingDeliveredIndex > lastSeenAvatarIndex
  ) {
    statusToShowByMessageId.set(messages[lastOutgoingDeliveredIndex].id, 'delivered')
  }

  if (
    lastOutgoingSentIndex !== -1 &&
    lastOutgoingSentIndex > lastOutgoingDeliveredIndex &&
    lastOutgoingSentIndex > lastOutgoingSeenIndex &&
    lastOutgoingSentIndex > lastSeenAvatarIndex
  ) {
    statusToShowByMessageId.set(messages[lastOutgoingSentIndex].id, 'sent')
  }

  return { seenByMessageId, statusToShowByMessageId }
}
