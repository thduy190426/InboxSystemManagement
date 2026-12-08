import { requestJson } from './apiClient'
import i18n from '../../i18n'

export type GlobalSearchConversation = {
  id: string
  type: 'direct' | 'group' | 'support' | 'secret'
  name: string
  avatar: string | null
  lastMessage: string
  time: string
}

export type GlobalSearchMessage = {
  id: string
  conversationId: string
  conversationName: string
  senderName: string
  text: string
  type: 'text' | 'image' | 'file' | 'audio'
  time: string
}

export type GlobalSearchUser = {
  id: string
  fullName: string
  handle: string | null
  email: string | null
  avatarUrl: string | null
  bio: string | null
  friendshipStatus: 'none' | 'pending' | 'accepted' | 'blocked'
  requestDirection?: 'incoming' | 'outgoing' | null
  contactId: string | null
}

export type GlobalSearchResponse = {
  conversations: GlobalSearchConversation[]
  messages: GlobalSearchMessage[]
  users: GlobalSearchUser[]
}

export function globalSearch(query: string) {
  return requestJson<GlobalSearchResponse>(
    `/search?q=${encodeURIComponent(query)}`,
    {},
    i18n.t('api.error', { defaultValue: 'Không thể tìm kiếm!' }),
  )
}
