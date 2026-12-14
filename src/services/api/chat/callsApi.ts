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

export async function fetchActiveConversationCall(conversationId: string) {
  const response = await request<{ activeCall: import('../../../types').CallSession | null }>(
    `/conversations/${conversationId}/calls/active`,
  )

  return response.activeCall
}
