export const RECALLED_MESSAGE_SENTINEL = '__MESSAGE_RECALLED__'

export type RecallableMessageReplyLike = {
  id: string
  author: 'me' | 'them' | 'system'
  text: string
  type?: string
  senderName?: string | null
  isRecalled?: boolean
  recalledAt?: string | null
  isE2ee?: boolean
}

export type RecallableMessageLike = {
  id: string
  author: 'me' | 'them' | 'system'
  text: string
  type?: string
  state?: string
  isRecalled?: boolean
  recalledAt?: string | null
  isE2ee?: boolean
  e2eeType?: number
  isEdited?: boolean
  isPinned?: boolean
  senderName?: string | null
  replyTo?: RecallableMessageReplyLike | null
  mentions?: unknown[]
  reactions?: unknown[]
  attachments?: unknown[]
  commentCount?: number
  poll?: unknown
  metadata?: Record<string, unknown> | null
}

export function isMessageRecalled(
  message: Pick<RecallableMessageLike, 'isRecalled' | 'recalledAt'> | null | undefined,
): boolean {
  if (!message) return false
  return Boolean(message.isRecalled || message.recalledAt)
}

export function canRecallMessageForEveryone(
  message:
    | Pick<RecallableMessageLike, 'id' | 'author' | 'type' | 'state' | 'isRecalled' | 'recalledAt'>
    | null
    | undefined,
): boolean {
  if (!message) return false
  if (message.author !== 'me') return false
  if (message.type === 'system') return false
  if (isMessageRecalled(message)) return false
  if (message.state === 'sending' || message.state === 'failed') return false
  if (String(message.id || '').startsWith('temp-')) return false
  return true
}

export function canRemoveMessageForSelf(
  message: Pick<RecallableMessageLike, 'id' | 'state'> | null | undefined,
): boolean {
  if (!message) return false
  if (message.state === 'sending') return false
  if (String(message.id || '').startsWith('temp-')) return false
  return true
}

export type RecalledPlaceholderKey =
  | 'msgRecalledByMe'
  | 'msgRecalledByOther'
  | 'msgRecalledByOtherGeneric'

export type RecalledPlaceholderTranslator = (
  key: RecalledPlaceholderKey,
  options?: { name?: string },
) => string

export function formatRecalledMessagePlaceholder(
  params: {
    isOwnMessage: boolean
    senderName?: string | null
  },
  translate?: RecalledPlaceholderTranslator,
): string {
  const safeName = (params.senderName || '').trim()
  if (translate) {
    if (params.isOwnMessage) {
      return translate('msgRecalledByMe')
    }
    return safeName
      ? translate('msgRecalledByOther', { name: safeName })
      : translate('msgRecalledByOtherGeneric')
  }
  if (params.isOwnMessage) {
    return 'Bạn đã thu hồi một tin nhắn'
  }
  return safeName ? `${safeName} đã thu hồi một tin nhắn` : 'Tin nhắn đã được thu hồi'
}

export function applyMessageRecalledToList<T extends RecallableMessageLike>(
  messages: T[],
  messageId: string,
  recalledAt: string,
  senderName?: string | null,
): T[] {
  let changed = false
  const next = messages.map((msg) => {
    if (msg.id === messageId) {
      changed = true
      return {
        ...msg,
        text: '',
        type: 'text',
        isRecalled: true,
        recalledAt,
        isE2ee: false,
        e2eeType: undefined,
        isEdited: false,
        isPinned: false,
        state: undefined,
        replyTo: null,
        mentions: [],
        reactions: [],
        attachments: [],
        commentCount: 0,
        poll: undefined,
        metadata: undefined,
        ...(senderName && !msg.senderName ? { senderName } : {}),
      } as T
    }

    if (msg.replyTo && msg.replyTo.id === messageId && !msg.replyTo.isRecalled) {
      changed = true
      return {
        ...msg,
        replyTo: {
          ...msg.replyTo,
          text: '',
          type: 'text',
          isRecalled: true,
          recalledAt,
          isE2ee: false,
        },
      } as T
    }

    return msg
  })

  return changed ? next : messages
}
