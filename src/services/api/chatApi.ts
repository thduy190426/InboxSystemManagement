import type { CallHistoryItem, Conversation, ConversationLink, ConversationMember, GroupJoinRequest, Message } from '../../types'
import { API_BASE_URL, ApiRequestError, apiFetch, expireSession } from './apiClient'
import { getStoredRefreshToken } from '../storage/authStorage'
import { captureAuthSnapshot, assertAuthSnapshot } from '../../lib/e2ee/vaultSession'
import { vault } from '../../lib/e2ee/vault'

const conversationTypes = new Map<string, Conversation['type']>()
import i18n from '../../i18n'
import { cacheConversations, getCachedConversations, cacheMessages, getCachedMessages } from '../core/indexedDB'

type ConversationsResponse = {
  conversations: Conversation[]
}

type MessagesResponse = {
  messages: Message[]
  hasMore?: boolean
  nextCursor?: string | null
}

export type MessageSearchType = 'all' | 'text' | 'image' | 'audio' | 'attachment'

export type MessageSearchFilters = {
  query?: string
  senderId?: string
  type?: MessageSearchType
  dateFrom?: string
  dateTo?: string
  limit?: number
}

type CreateMessageResponse = {
  message: Message
}

type UploadAttachmentResponse = {
  message: Message
}

type SendGifResponse = {
  message: Message
}

type UpdateMessageResponse = {
  message: Message
}

type MarkConversationReadResponse = {
  messages: Message[]
  readMessageId: string | null
}

type MarkConversationDeliveredResponse = {
  messages: Message[]
}

type ConversationResponse = {
  conversation: Conversation
}

type ForwardMessageResponse = {
  conversation: Conversation
  message: Message
}

type TypingStatusResponse = {
  isTyping: boolean
}

type ConversationMembersResponse = {
  members: ConversationMember[]
}

type GroupInviteResponse = {
  token: string
}

type GroupJoinRequestsResponse = {
  requests: GroupJoinRequest[]
}

type GroupJoinResponse = {
  status: 'pending' | 'joined'
  message?: string
  conversation?: Conversation
}

type ConversationCallsResponse = {
  calls: CallHistoryItem[]
}

async function request<T>(path: string, options: RequestInit = {}) {
  const session = captureAuthSnapshot()
  const response = await apiFetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })

  const body = await response.json().catch(() => ({}))
  assertAuthSnapshot(session)

  if (!response.ok) {
    throw new ApiRequestError(
      body.message ?? i18n.t('api.error', { defaultValue: 'Không thể tải dữ liệu từ máy chủ!' }),
      response.status,
      body.errors,
      body.retryAfterSeconds,
      body.code,
    )
  }

  return body as T
}

export async function fetchConversations(options: { archived?: boolean } = {}) {
  const session = captureAuthSnapshot()
  const qs = new URLSearchParams()
  if (options.archived) {
    qs.set('archived', 'true')
  }
  qs.set('_t', Date.now().toString())

  const path = `/conversations?${qs.toString()}`
  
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

export type MessagesPage = {
  messages: Message[]
  hasMore: boolean
  nextCursor: string | null
}

export async function fetchMessagesPage(
  conversationId: string,
  options: { around?: string | null; before?: string | null; limit?: number } = {},
) {
  const session = captureAuthSnapshot()
  const params = new URLSearchParams()

  if (options.around) {
    params.set('around', options.around)
  }

  if (options.before) {
    params.set('before', options.before)
  }

  if (options.limit) {
    params.set('limit', String(options.limit))
  }

  const query = params.toString()
  
  if (!navigator.onLine) {
    if (!options.before && !options.around) {
      const cached = await getCachedMessages(conversationId, session.accountId ?? undefined)
      assertAuthSnapshot(session)
      return {
        messages: cached,
        hasMore: false,
        nextCursor: null,
      }
    }
    return {
      messages: [],
      hasMore: false,
      nextCursor: null,
    }
  }

  const response = await request<MessagesResponse>(
    `/conversations/${conversationId}/messages${query ? `?${query}` : ''}`,
  )

  if (!options.before && !options.around) {
    assertAuthSnapshot(session)
    await cacheMessages(conversationId, response.messages, session.accountId ?? undefined,
      conversationTypes.get(`${session.accountId}:${conversationId}`))
  }

  assertAuthSnapshot(session)
  return {
    messages: response.messages,
    hasMore: Boolean(response.hasMore),
    nextCursor: response.nextCursor ?? null,
  }
}

export async function searchConversationMessages(
  conversationId: string,
  filters: MessageSearchFilters = {},
) {
  const params = new URLSearchParams()

  if (filters.query?.trim()) {
    params.set('q', filters.query.trim())
  }

  if (filters.senderId) {
    params.set('senderId', filters.senderId)
  }

  if (filters.type && filters.type !== 'all') {
    params.set('type', filters.type)
  }

  if (filters.dateFrom) {
    params.set('dateFrom', filters.dateFrom)
  }

  if (filters.dateTo) {
    params.set('dateTo', filters.dateTo)
  }

  if (filters.limit) {
    params.set('limit', String(filters.limit))
  }

  const query = params.toString()
  const response = await request<MessagesResponse>(
    `/conversations/${conversationId}/messages/search${query ? `?${query}` : ''}`,
  )

  return response.messages
}

export async function fetchMessages(conversationId: string) {
  const response = await fetchMessagesPage(conversationId)

  return response.messages
}

export async function sendMessage(
  conversationId: string,
  text: string,
  parentMessageId?: string | null,
  isE2ee?: boolean,
  e2eeType?: number,
  clientMessageId?: string,
) {
  const secretSnapshot = isE2ee ? vault.snapshot() : null
  if (secretSnapshot) {
    vault.assertSnapshot(secretSnapshot)
    if (!clientMessageId || (e2eeType !== 1 && e2eeType !== 3)) throw new Error('Invalid secret message envelope.')
  }
  const safeParentMessageId =
    parentMessageId && !String(parentMessageId).startsWith('temp-') ? parentMessageId : undefined

  const response = await request<CreateMessageResponse>(
    `/conversations/${conversationId}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({
        text,
        parentMessageId: safeParentMessageId,
        isE2ee,
        e2eeType,
        clientMessageId,
      }),
    },
  )

  if (secretSnapshot) vault.assertSnapshot(secretSnapshot)
  return response.message
}

export async function sendPoll(
  conversationId: string,
  pollData: Omit<import('../../types').MessagePoll, 'id' | 'totalVotes' | 'isClosed'>,
  parentMessageId?: string | null,
) {
  const response = await request<CreateMessageResponse>(
    `/conversations/${conversationId}/messages/poll`,
    {
      method: 'POST',
      body: JSON.stringify({ poll: pollData, parentMessageId }),
    },
  )

  return response.message
}

export async function votePoll(
  conversationId: string,
  messageId: string,
  optionIds: string[]
) {
  const response = await request<CreateMessageResponse>(
    `/conversations/${conversationId}/messages/${messageId}/vote`,
    {
      method: 'POST',
      body: JSON.stringify({ optionIds }),
    },
  )

  return response.message
}

export async function closePoll(conversationId: string, messageId: string) {
  const response = await request<CreateMessageResponse>(
    `/conversations/${conversationId}/polls/${messageId}/close`,
    {
      method: 'POST',
    },
  )

  return response.message
}

export async function markAttachmentViewedOnce(conversationId: string, messageId: string) {
  const response = await request<{ url: string; message: Message }>(
    `/conversations/${conversationId}/messages/${messageId}/view-once`,
    {
      method: 'POST',
    },
  )

  return response
}

export async function fetchConversationLinks(conversationId: string) {
  const response = await request<{ links: ConversationLink[] }>(
    `/conversations/${conversationId}/links`,
  )

  return response.links
}

export async function uploadMessageAttachment(
  conversationId: string,
  file: File,
  options?: {
    caption?: string
    parentMessageId?: string | null
    viewOnce?: boolean
    signal?: AbortSignal
    onProgress?: (percent: number) => void
  },
) {
  const formData = new FormData()
  formData.append('attachment', file)
  if (options?.caption?.trim()) {
    formData.append('caption', options.caption.trim())
  }
  if (options?.parentMessageId) {
    formData.append('parentMessageId', options.parentMessageId)
  }
  if (options?.viewOnce) {
    formData.append('viewOnce', 'true')
  }

  if (options?.onProgress) {
    const token = getStoredRefreshToken()
    if (!token) {
      expireSession()
      throw new Error(i18n.t('app.sessionExpired'))
    }

    return new Promise<Message>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${API_BASE_URL}/conversations/${conversationId}/messages/attachments`)
      xhr.setRequestHeader('Authorization', `Bearer ${token}`)

      const handleAbort = () => {
        xhr.abort()
        reject(new DOMException('Upload cancelled', 'AbortError'))
      }

      if (options.signal) {
        if (options.signal.aborted) {
          handleAbort()
          return
        }
        options.signal.addEventListener('abort', handleAbort, { once: true })
      }

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          options.onProgress?.(Math.min(100, Math.round((event.loaded / event.total) * 100)))
        }
      }

      xhr.onload = () => {
        options.signal?.removeEventListener('abort', handleAbort)
        let body: any = {}
        try {
          body = JSON.parse(xhr.responseText || '{}')
        } catch {
          body = {}
        }
        if (xhr.status === 401) {
          expireSession()
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          options.onProgress?.(100)
          resolve((body as UploadAttachmentResponse).message)
        } else {
          reject(new Error(body.message ?? i18n.t('api.error', { defaultValue: 'Không thể tải file lên!' })))
        }
      }

      xhr.onerror = () => {
        options.signal?.removeEventListener('abort', handleAbort)
        reject(new Error(i18n.t('api.error', { defaultValue: 'Không thể tải file lên!' })))
      }

      xhr.send(formData)
    })
  }

  const response = await apiFetch(`/conversations/${conversationId}/messages/attachments`, {
    method: 'POST',
    body: formData,
    signal: options?.signal,
  })

  const body = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(body.message ?? i18n.t('api.error', { defaultValue: 'Không thể tải file lên!' }))
  }

  return (body as UploadAttachmentResponse).message
}

export async function sendGifMessage(
  conversationId: string,
  gif: { url: string; title: string; width?: number; height?: number; sizeBytes?: number },
) {
  const response = await request<SendGifResponse>(
    `/conversations/${conversationId}/messages/gif`,
    {
      method: 'POST',
      body: JSON.stringify(gif),
    },
  )

  return response.message
}

export async function updateMessage(conversationId: string, messageId: string, text: string) {
  const response = await request<UpdateMessageResponse>(
    `/conversations/${conversationId}/messages/${messageId}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ text }),
    },
  )

  return response.message
}

export async function deleteMessage(conversationId: string, messageId: string) {
  await request(`/conversations/${conversationId}/messages/${messageId}`, {
    method: 'DELETE',
  })
}

export async function recallMessage(conversationId: string, messageId: string) {
  const response = await request<ConversationResponse>(
    `/conversations/${conversationId}/messages/${messageId}/recall`,
    {
      method: 'DELETE',
    },
  )

  return response.conversation
}

export async function toggleMessagePin(conversationId: string, messageId: string) {
  const response = await request<UpdateMessageResponse>(
    `/conversations/${conversationId}/messages/${messageId}/pin`,
    {
      method: 'POST',
    },
  )

  return response.message
}

export async function forwardMessage(
  conversationId: string,
  messageId: string,
  targetConversationId: string,
) {
  return request<ForwardMessageResponse>(
    `/conversations/${conversationId}/messages/${messageId}/forward`,
    {
      method: 'POST',
      body: JSON.stringify({ targetConversationId }),
    },
  )
}

export async function reportMessage(
  conversationId: string,
  messageId: string,
  reason?: string,
) {
  const response = await request<{ message: string }>(
    `/conversations/${conversationId}/messages/${messageId}/report`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
  )

  return response.message
}

export async function toggleMessageReaction(
  conversationId: string,
  messageId: string,
  emoji: string,
) {
  const response = await request<UpdateMessageResponse>(
    `/conversations/${conversationId}/messages/${messageId}/reactions`,
    {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    },
  )

  return response.message
}

export async function removeMessageReaction(
  conversationId: string,
  messageId: string,
  emoji: string,
) {
  const response = await request<UpdateMessageResponse>(
    `/conversations/${conversationId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
    {
      method: 'DELETE',
    },
  )

  return response.message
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

export async function createGroupConversation(payload: {
  title: string
  description?: string
  memberIds: string[]
  avatar?: File | null
}) {
  const formData = new FormData()

  formData.append('title', payload.title)
  if (payload.description) {
    formData.append('description', payload.description)
  }
  formData.append('memberIds', JSON.stringify(payload.memberIds))

  if (payload.avatar) {
    formData.append('avatar', payload.avatar)
  }

  const response = await apiFetch('/conversations/groups', {
    method: 'POST',
    body: formData,
  })
  const body = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(body.message ?? i18n.t('api.error', { defaultValue: 'Không thể tạo nhóm!' }))
  }

  return (body as ConversationResponse).conversation
}

export async function fetchConversationMembers(conversationId: string) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/members`,
  )

  return response.members
}

export async function fetchGroupInvite(conversationId: string) {
  const response = await request<GroupInviteResponse>(`/conversations/${conversationId}/invite`)

  return response.token
}

export async function resetGroupInvite(conversationId: string) {
  const response = await request<GroupInviteResponse>(
    `/conversations/${conversationId}/invite/reset`,
    {
      method: 'POST',
    },
  )

  return response.token
}

export type GroupInvitePreviewStatus =
  | 'unauthenticated'
  | 'eligible'
  | 'pending'
  | 'joined'
  | 'invalid'

export type GroupInvitePreview = {
  status: GroupInvitePreviewStatus
  message?: string
  invite?: {
    title: string
    avatarUrl: string | null
    memberCount: number
    requireJoinApproval: boolean
    conversationId: string | null
  }
}

export async function fetchGroupInvitePreview(token: string): Promise<GroupInvitePreview> {
  const hasToken = Boolean(getStoredRefreshToken())
  const response = await apiFetch(`/conversations/join/${encodeURIComponent(token)}/preview`, {
    method: 'GET',
    auth: hasToken,
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    return {
      status: 'invalid',
      message: payload?.message || i18n.t('chat.groupJoinReqErr'),
    }
  }
  return payload as GroupInvitePreview
}

export async function requestGroupJoin(token: string) {
  return request<GroupJoinResponse>(`/conversations/join/${encodeURIComponent(token)}`, {
    method: 'POST',
  })
}

export async function fetchGroupJoinRequests(conversationId: string) {
  const response = await request<GroupJoinRequestsResponse>(
    `/conversations/${conversationId}/join-requests`,
  )

  return response.requests
}

export async function reviewGroupJoinRequest(
  conversationId: string,
  requestId: string,
  action: 'approve' | 'decline',
) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/join-requests/${requestId}/review`,
    {
      method: 'POST',
      body: JSON.stringify({ action }),
    },
  )

  return response.members
}

export async function fetchConversationCalls(conversationId: string) {
  const response = await request<ConversationCallsResponse>(
    `/conversations/${conversationId}/calls`,
  )

  return response.calls
}

export async function fetchActiveConversationCall(conversationId: string) {
  const response = await request<{ activeCall: import('../../types').CallSession | null }>(
    `/conversations/${conversationId}/calls/active`,
  )

  return response.activeCall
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
    throw new Error(body.message ?? i18n.t('api.error', { defaultValue: 'Cập nhật ảnh nền thất bại!' }))
  }

  return (body as ConversationResponse).conversation
}

export async function updateGroupConversation(
  conversationId: string,
  payload: { title?: string; avatar?: File | null },
) {
  const formData = new FormData()

  if (typeof payload.title === 'string') {
    formData.append('title', payload.title)
  }

  if (payload.avatar) {
    formData.append('avatar', payload.avatar)
  }

  const response = await apiFetch(`/conversations/${conversationId}/group`, {
    method: 'PATCH',
    body: formData,
  })
  const body = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(body.message ?? i18n.t('api.error', { defaultValue: 'Không thể cập nhật nhóm!' }))
  }

  return (body as ConversationResponse).conversation
}

export async function addGroupMember(conversationId: string, userId: string) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/members`,
    {
      method: 'POST',
      body: JSON.stringify({ userId }),
    },
  )

  return response.members
}

export async function removeGroupMember(conversationId: string, userId: string) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/members/${userId}`,
    {
      method: 'DELETE',
    },
  )

  return response.members
}

export async function updateGroupMemberNickname(
  conversationId: string,
  userId: string,
  nickname: string,
) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/members/${userId}/nickname`,
    {
      method: 'PATCH',
      body: JSON.stringify({ nickname }),
    },
  )

  return response.members
}

export async function updateGroupMemberRole(
  conversationId: string,
  userId: string,
  role: 'admin' | 'moderator' | 'member',
) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/members/${userId}/role`,
    {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    },
  )

  return response.members
}

export async function transferGroupOwner(conversationId: string, userId: string) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/members/${userId}/owner`,
    {
      method: 'PATCH',
    },
  )

  return response.members
}

export async function leaveGroupConversation(conversationId: string) {
  await request(`/conversations/${conversationId}/leave`, {
    method: 'POST',
  })
}

export async function disbandGroupConversation(conversationId: string) {
  await request(`/conversations/${conversationId}/group`, {
    method: 'DELETE',
  })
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
