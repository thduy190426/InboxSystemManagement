import type { Conversation, Message } from '../../types'

export const OFFLINE_CACHE_VERSION = 2
export const QUERY_CACHE_BUSTER = 'account-scoped-secret-safe-v2'

type RecordValue = Record<string, unknown>
export function isRecord(value: unknown): value is RecordValue {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

export function isNormalConversationType(type: unknown): type is 'direct' | 'group' | 'support' {
  return type === 'direct' || type === 'group' || type === 'support'
}

// Classification must come from the containing conversation, not absence of isE2ee.
export function containsSecretMaterial(value: unknown, seen = new WeakSet<object>(), depth = 0): boolean {
  if (!value || typeof value !== 'object') return false
  if (depth > 64 || seen.has(value)) return true
  seen.add(value)
  if (isRecord(value) && (
    value.isE2ee === true || value.type === 'secret' || value.conversationType === 'secret' ||
    value.e2eeType != null || 'ciphertext' in value || 'wrappedKey' in value
  )) return true
  for (const nested of Object.values(value)) {
    if (containsSecretMaterial(nested, seen, depth + 1)) return true
  }
  seen.delete(value)
  return false
}

const MESSAGE_FIELDS = [
  'id', 'author', 'text', 'time', 'type', 'state', 'createdAt', 'updatedAt', 'readAt', 'seenAt',
  'isEdited', 'isPinned', 'pinnedBy', 'pinnedAt', 'senderAvatar', 'senderName', 'replyTo',
  'mentions', 'reactions', 'attachments', 'poll', 'senderId', 'isE2ee', 'metadata',
] as const
const CONVERSATION_FIELDS = [
  'id', 'type', 'name', 'role', 'userRole', 'status', 'avatar', 'backgroundImage', 'themeColor',
  'requireJoinApproval', 'onlyAdminsCanSend', 'accent', 'lastMessage', 'lastMessageType',
  'lastMessageByMe', 'lastMessageSenderName', 'lastMessageIsAttachment', 'lastTime', 'lastMessageAt',
  'unread', 'markedUnread', 'pinned', 'muted', 'mutedUntil', 'archived', 'messageRequestStatus',
  'contactId', 'userId', 'nickname', 'onlineSince', 'lastSeenAt', 'friendshipStatus', 'blocked',
  'restricted', 'presence', 'quickEmoji', 'unreadSenders', 'memberCount', 'members', 'attachments',
] as const

function stripTransientContent(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripTransientContent)
  if (!isRecord(value)) return value
  const result: RecordValue = {}
  for (const [key, nested] of Object.entries(value)) {
    if (/draft|plaintext|decrypted|secret|password|privatekey/i.test(key)) continue
    result[key] = stripTransientContent(nested)
  }
  return result
}

function pick(value: RecordValue, fields: readonly string[]): RecordValue {
  const result: RecordValue = {}
  for (const field of fields) {
    if (Object.hasOwn(value, field)) result[field] = stripTransientContent(value[field])
  }
  return result
}

export function sanitizeMessageForPersistence(value: unknown, conversationType: unknown): Message | null {
  if (!isNormalConversationType(conversationType) || !isRecord(value) ||
    typeof value.id !== 'string' || typeof value.text !== 'string' || containsSecretMaterial(value)) return null
  return pick(value, MESSAGE_FIELDS) as Message
}

export function sanitizeConversationsForPersistence(value: unknown): Conversation[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.id !== 'string') return []
    if (entry.type === 'secret') {
      // Deliberately reconstruct: spread would retain optimistic text, quotes and draft extensions.
      return [{
        id: entry.id, type: 'secret', name: typeof entry.name === 'string' ? entry.name : '',
        role: '', status: '', avatar: null, accent: '', lastMessage: '', lastTime: '',
        unread: typeof entry.unread === 'number' ? entry.unread : 0,
        pinned: entry.pinned === true, muted: entry.muted === true, archived: entry.archived === true,
        contactId: typeof entry.contactId === 'string' ? entry.contactId : null,
        friendshipStatus: null, blocked: entry.blocked === true, presence: 'offline',
        messages: [], attachments: [],
      } as Conversation]
    }
    if (!isNormalConversationType(entry.type)) return []
    // A secret marker outside messages can taint the preview/metadata as well.
    const { messages: _messages, ...metadata } = entry
    if (containsSecretMaterial(metadata)) return []
    const safe = pick(entry, CONVERSATION_FIELDS)
    safe.messages = Array.isArray(entry.messages)
      ? entry.messages.flatMap((message) => sanitizeMessageForPersistence(message, entry.type) ?? []) : []
    return [safe as Conversation]
  })
}

export function isNormalPendingMessage(value: unknown): boolean {
  if (!isRecord(value) || !isNormalConversationType(value.conversationType) ||
    typeof value.userId !== 'string' || !value.userId || typeof value.conversationId !== 'string' ||
    !value.conversationId || !isRecord(value.message) || typeof value.message.id !== 'string' ||
    !value.message.id || typeof value.message.text !== 'string') return false
  return !containsSecretMaterial(value)
}

// Unknown queries (including notification snippets/URL previews) and mutations are not safe to persist.
export function sanitizePersistedQueryClient(value: unknown): RecordValue | null {
  if (!isRecord(value) || value.buster !== QUERY_CACHE_BUSTER || !isRecord(value.clientState)) return null
  const queries = Array.isArray(value.clientState.queries) ? value.clientState.queries : []
  const safeQueries = queries.flatMap((query) => {
    if (!isRecord(query) || !Array.isArray(query.queryKey) || query.queryKey.length !== 1 ||
      !['conversations', 'archivedConversations'].includes(query.queryKey[0]) || !isRecord(query.state)) return []
    return [{
      queryKey: query.queryKey, queryHash: JSON.stringify(query.queryKey),
      state: {
        data: sanitizeConversationsForPersistence(query.state.data),
        dataUpdatedAt: typeof query.state.dataUpdatedAt === 'number' ? query.state.dataUpdatedAt : 0,
        dataUpdateCount: 1, error: null, errorUpdateCount: 0, errorUpdatedAt: 0,
        fetchFailureCount: 0, fetchFailureReason: null, fetchMeta: null,
        isInvalidated: false, status: 'success', fetchStatus: 'idle',
      },
    }]
  })
  return { timestamp: typeof value.timestamp === 'number' ? value.timestamp : 0,
    buster: QUERY_CACHE_BUSTER, clientState: { mutations: [], queries: safeQueries } }
}
