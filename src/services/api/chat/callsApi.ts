import type { CallHistoryItem } from '../../../types'
import { request } from './chatApiRequest'

type ConversationCallsResponse = {
  calls: CallHistoryItem[]
}

export async function fetchConversationCalls(conversationId: string) {
  const response = await request<ConversationCallsResponse>(
    `/conversations/${conversationId}/calls`,
  )

  return response.calls
}

export type GlobalCallHistoryItem = CallHistoryItem & {
  conversationId: string
  conversationType: 'direct' | 'group' | 'support' | 'secret'
  conversationName: string
  conversationAvatar: string | null
}

export type GlobalCallsHistoryResponse = {
  calls: GlobalCallHistoryItem[]
  total: number
  hasMore: boolean
}

export async function fetchAllCallHistory(params: {
  filter?: 'all' | 'missed' | 'incoming' | 'outgoing' | 'video' | 'audio'
  q?: string
  limit?: number
  offset?: number
} = {}) {
  const query = new URLSearchParams()
  if (params.filter && params.filter !== 'all') query.set('filter', params.filter)
  if (params.q?.trim()) query.set('q', params.q.trim())
  if (params.limit) query.set('limit', String(params.limit))
  if (params.offset) query.set('offset', String(params.offset))
  const suffix = query.toString() ? `?${query.toString()}` : ''
  return request<GlobalCallsHistoryResponse>(`/conversations/calls/history${suffix}`)
}

export async function fetchActiveConversationCall(conversationId: string) {
  const response = await request<{ activeCall: import('../../../types').CallSession | null }>(
    `/conversations/${conversationId}/calls/active`,
  )

  return response.activeCall
}

export async function deleteCallHistoryEntry(callId: string) {
  await request(`/conversations/calls/history/${encodeURIComponent(callId)}`, {
    method: 'DELETE',
  })
}

export async function clearAllCallHistory() {
  return request<{ cleared: boolean; message?: string }>('/conversations/calls/history', {
    method: 'DELETE',
  })
}
