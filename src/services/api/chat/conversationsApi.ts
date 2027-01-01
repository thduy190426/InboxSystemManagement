import type { Conversation, Message } from '../../../types'
import i18n from '../../../i18n'
import { cacheConversations, getCachedConversations } from '../../core/indexedDB'
import { assertAuthSnapshot, captureAuthSnapshot } from '../../../lib/e2ee/vaultSession'
import { apiFetch } from '../apiClient'
import { conversationTypes, request } from './chatApiRequest'
import { localizeServerMessage } from '../../../utils/localizeServerMessage'

type ConversationsResponse = {
  conversations: Conversation[]
}

type ConversationResponse = {
  conversation: Conversation
}

type MarkConversationReadResponse = {
  messages: Message[]
  readMessageId: string | null
}

type MarkConversationDeliveredResponse = {
  messages: Message[]
}

type TypingStatusResponse = {
  isTyping: boolean
}

export async function fetchConversations(options: { archived?: boolean } = {}) {
  const session = captureAuthSnapshot()
  const qs = new URLSearchParams()
  if (options.archived) {
    qs.set('archived', 'true')
  }

  const query = qs.toString()
  const path = query ? `/conversations?${query}` : '/conversations'
  
  if (!navigator.onLine) {
    if (!options.archived) {
      return await getCachedConversations(session.accountId ?? undefined)
    }
    return []
  }

  const response = await request<ConversationsResponse>(path)

  assertAuthSnapshot(session)
  for (const conversation of response.conversations) {
    conversationTypes.set(`${session.accountId}:${conversation.id}`, conversation.type)
  }
  if (!options.archived) {
    await cacheConversations(response.conversations, session.accountId ?? undefined)
  }
  assertAuthSnapshot(session)

  return response.conversations
}

export async function markConversationRead(conversationId: string) {
  const response = await request<MarkConversationReadResponse>(
    `/conversations/${conversationId}/read`,
    {
      method: 'POST',
    },
  )

  return response
}

export async function markConversationUnread(conversationId: string) {
  const response = await request<ConversationResponse>(
    `/conversations/${conversationId}/unread`,
    {
      method: 'POST',
    },
  )

  return response.conversation
}

export async function acceptMessageRequest(conversationId: string) {
  const response = await request<{ message: string; conversation: Conversation }>(
    `/conversations/${conversationId}/message-request/accept`,
    {
      method: 'POST',
    },
  )

  return response
}

export async function declineMessageRequest(conversationId: string) {
  const response = await request<{ message: string }>(
    `/conversations/${conversationId}/message-request/decline`,
    {
      method: 'POST',
    },
  )

  return response
}

export async function markConversationDelivered(conversationId: string) {
  const response = await request<MarkConversationDeliveredResponse>(
    `/conversations/${conversationId}/delivered`,
    {
      method: 'POST',
    },
  )

  return response
}

export async function updateConversationSettings(
  conversationId: string,
  settings: {
    pinned?: boolean
    muted?: boolean
    mutedUntil?: string | null
    restricted?: boolean
    themeColor?: string | null
    requireJoinApproval?: boolean
    onlyAdminsCanSend?: boolean
    quickEmoji?: string
  },
) {
  const response = await request<ConversationResponse>(`/conversations/${conversationId}/settings`, {
    method: 'PATCH',
    body: JSON.stringify(settings),
  })

  return response.conversation
}

export async function archiveConversation(conversationId: string) {
  const response = await request<ConversationResponse>(`/conversations/${conversationId}/archive`, {
    method: 'POST',
  })

  return response.conversation
}

export async function unarchiveConversation(conversationId: string) {
  const response = await request<ConversationResponse>(`/conversations/${conversationId}/unarchive`, {
    method: 'POST',
  })

  return response.conversation
}

export async function hideConversation(conversationId: string) {
  await request(`/conversations/${conversationId}`, {
    method: 'DELETE',
  })
}

export async function fetchTypingStatus(conversationId: string) {
  const response = await request<TypingStatusResponse>(`/conversations/${conversationId}/typing`)

  return response.isTyping
}

export async function updateTypingStatus(conversationId: string, isTyping: boolean) {
  const response = await request<TypingStatusResponse>(`/conversations/${conversationId}/typing`, {
    method: 'POST',
    body: JSON.stringify({ isTyping }),
  })

  return response.isTyping
}

export async function createDirectConversation(userId: string) {
  const response = await request<ConversationResponse>('/conversations/direct', {
    method: 'POST',
    body: JSON.stringify({ userId }),
  })

  return response.conversation
}

export async function createSecretConversation(userId: string) {
  const response = await request<ConversationResponse>('/conversations/secret', {
    method: 'POST',
    body: JSON.stringify({ userId }),
  })

  return response.conversation
}

export async function updateConversationBackground(
  conversationId: string,
  payload: { backgroundImage?: File | null; removeBackground?: boolean },
) {
  const formData = new FormData()

  if (payload.backgroundImage) {
    formData.append('backgroundImage', payload.backgroundImage)
  }

  if (payload.removeBackground) {
    formData.append('removeBackground', 'true')
  }

  const response = await apiFetch(`/conversations/${conversationId}/background`, {
    method: 'PATCH',
    body: formData,
  })

  const body = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(localizeServerMessage(body.message) || i18n.t('api.error', { defaultValue: 'Cập nhật ảnh nền thất bại' }))
  }

  return (body as ConversationResponse).conversation
}

export async function updateConversationQuickEmoji(
  conversationId: string,
  emoji: string,
) {
  const response = await request<ConversationResponse>(`/conversations/${conversationId}/quick-emoji`, {
    method: 'PATCH',
    body: JSON.stringify({ emoji }),
  })

  return response.conversation
}
