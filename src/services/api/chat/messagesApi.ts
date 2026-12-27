import type {
  Conversation,
  ConversationLink,
  Message,
  MessageComment,
  MessageCommentsPage,
} from '../../../types'
import i18n from '../../../i18n'
import { API_BASE_URL, apiFetch, ensureAccessToken, expireSession } from '../apiClient'
import { assertAuthSnapshot, captureAuthSnapshot } from '../../../lib/e2ee/vaultSession'
import { vault } from '../../../lib/e2ee/vault'
import { cacheMessages, getCachedMessages } from '../../core/indexedDB'
import { conversationTypes, request } from './chatApiRequest'
import { localizeServerMessage } from '../../../utils/localizeServerMessage'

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

type ForwardMessageResponse = {
  conversation: Conversation
  message: Message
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

export type MessageSearchResponse = {
  messages: Message[]
  total: number
}

export async function searchConversationMessagesPage(
  conversationId: string,
  filters: MessageSearchFilters = {},
): Promise<MessageSearchResponse> {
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
  const response = await request<MessagesResponse & { total?: number }>(
    `/conversations/${conversationId}/messages/search${query ? `?${query}` : ''}`,
  )

  const messages = response.messages ?? []
  return {
    messages,
    total: typeof response.total === 'number' ? Math.max(response.total, messages.length) : messages.length,
  }
}

export async function searchConversationMessages(
  conversationId: string,
  filters: MessageSearchFilters = {},
) {
  const response = await searchConversationMessagesPage(conversationId, filters)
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
  metadata?: Record<string, unknown> | null,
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
        ...(!isE2ee && metadata ? { metadata } : {}),
      }),
    },
  )

  if (secretSnapshot) vault.assertSnapshot(secretSnapshot)
  return response.message
}

export async function sendPoll(
  conversationId: string,
  pollData: Omit<import('../../../types').MessagePoll, 'id' | 'totalVotes' | 'isClosed'>,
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

export type ConversationMediaItem = {
  id: string
  messageId: string
  name: string
  meta: string
  type: 'image' | 'video' | 'audio' | 'file'
  url: string | null
  mimeType?: string
  sizeBytes?: number
  senderName?: string
  createdAt?: string
}

export type ConversationMediaResponse = {
  items: ConversationMediaItem[]
  counts: { image: number; file: number }
  total: number
  hasMore: boolean
}

export async function fetchConversationMedia(
  conversationId: string,
  params?: { type?: 'all' | 'image' | 'file'; q?: string; limit?: number; offset?: number },
  signal?: AbortSignal,
) {
  const query = new URLSearchParams()
  if (params?.type) query.set('type', params.type)
  if (params?.q) query.set('q', params.q)
  if (params?.limit) query.set('limit', String(params.limit))
  if (typeof params?.offset === 'number') query.set('offset', String(params.offset))
  const qs = query.toString()
  return request<ConversationMediaResponse>(
    `/conversations/${conversationId}/media${qs ? `?${qs}` : ''}`,
    { signal },
  )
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
    const token = await ensureAccessToken()
    if (!token) {
      expireSession()
      throw new Error(i18n.t('app.sessionExpired'))
    }

    return new Promise<Message>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${API_BASE_URL}/conversations/${conversationId}/messages/attachments`)
      xhr.withCredentials = true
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
    throw new Error(localizeServerMessage(body.message) || i18n.t('api.error', { defaultValue: 'Không thể tải file lên!' }))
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

type RecallMessageResponse = {
  conversation: Conversation | null
  message?: Message | null
  messageId: string
  recalledAt?: string
  alreadyRecalled?: boolean
}

export async function recallMessage(conversationId: string, messageId: string) {
  return request<RecallMessageResponse>(
    `/conversations/${conversationId}/messages/${messageId}/recall`,
    {
      method: 'DELETE',
    },
  )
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

export async function fetchPinnedMessages(conversationId: string) {
  const response = await request<{ pinnedMessages: Message[] }>(
    `/conversations/${conversationId}/pins`,
  )

  return response.pinnedMessages ?? []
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

export type ReportMessageRequestPayload =
  | string
  | {
      reasonCode: string
      customReason?: string
    }

export async function reportMessage(
  conversationId: string,
  messageId: string,
  payload?: ReportMessageRequestPayload,
) {
  const body =
    typeof payload === 'string'
      ? { reason: payload }
      : payload && typeof payload === 'object'
        ? {
            reasonCode: payload.reasonCode,
            ...(payload.customReason ? { customReason: payload.customReason } : {}),
          }
        : {}

  const response = await request<{ message: string; reportedByMe?: boolean }>(
    `/conversations/${conversationId}/messages/${messageId}/report`,
    {
      method: 'POST',
      body: JSON.stringify(body),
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

export type CreateMessageCommentResponse = {
  comment: MessageComment
  totalCount: number
  parentCommentId: string | null
  parentDirectReplyCount: number | null
}

export type ToggleMessageCommentLikeResponse = {
  commentId: string
  likedByMe: boolean
  likesCount: number
}

export type DeleteMessageCommentResponse = {
  success: boolean
  deletedCommentIds: string[]
  parentCommentId: string | null
  parentDirectReplyCount: number | null
  totalCount: number
}

export async function fetchMessageComments(
  conversationId: string,
  messageId: string,
  options: { parentId?: string | null; cursor?: string | null; limit?: number } = {},
) {
  const params = new URLSearchParams()
  if (options.parentId) params.set('parentId', options.parentId)
  if (options.cursor) params.set('cursor', options.cursor)
  if (options.limit) params.set('limit', String(options.limit))
  const qs = params.toString()
  return request<MessageCommentsPage>(
    `/conversations/${conversationId}/messages/${messageId}/comments${qs ? `?${qs}` : ''}`,
  )
}

export async function createMessageComment(
  conversationId: string,
  messageId: string,
  payload: { content: string; parentCommentId?: string | null },
) {
  return request<CreateMessageCommentResponse>(
    `/conversations/${conversationId}/messages/${messageId}/comments`,
    {
      method: 'POST',
      body: JSON.stringify({
        content: payload.content,
        ...(payload.parentCommentId ? { parentCommentId: payload.parentCommentId } : {}),
      }),
    },
  )
}

export async function toggleMessageCommentLike(
  conversationId: string,
  messageId: string,
  commentId: string,
) {
  return request<ToggleMessageCommentLikeResponse>(
    `/conversations/${conversationId}/messages/${messageId}/comments/${encodeURIComponent(commentId)}/like`,
    {
      method: 'POST',
    },
  )
}

export async function updateMessageComment(
  conversationId: string,
  messageId: string,
  commentId: string,
  content: string,
) {
  return request<{ success: boolean; commentId: string; content: string; editedAt: string }>(
    `/conversations/${conversationId}/messages/${messageId}/comments/${encodeURIComponent(commentId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ content }),
    },
  )
}

export async function deleteMessageComment(
  conversationId: string,
  messageId: string,
  commentId: string,
) {
  return request<DeleteMessageCommentResponse>(
    `/conversations/${conversationId}/messages/${messageId}/comments/${encodeURIComponent(commentId)}`,
    {
      method: 'DELETE',
    },
  )
}
