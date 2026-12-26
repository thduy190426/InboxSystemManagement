import { requestJson } from './apiClient'
import i18n from '../../i18n'
import type { TimelinePost } from '../../types/timeline'
import type { SearchTab } from '../../utils/searchUtils'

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

export type SearchSuggestionUser = {
  id: string
  fullName: string
  displayName: string | null
  handle: string | null
  avatarUrl: string | null
  role?: string
  isVerifiedBadge?: boolean
  planTier?: 'free' | 'plus' | 'pro'
  effectivePlanTier?: 'free' | 'plus' | 'pro'
}

export type SearchSuggestionsResponse = {
  query: string
  users: SearchSuggestionUser[]
}

export type SearchPersonResult = SearchSuggestionUser & {
  friendshipStatus: 'none' | 'pending' | 'accepted' | 'blocked'
  requestDirection?: 'incoming' | 'outgoing' | null
  contactId: string | null
  isSelf?: boolean
}

export type SearchSectionResult<T> = {
  items: T[]
  hasMore: boolean
  nextOffset: number | null
}

export type SearchResultsResponse = {
  query: string
  tab: SearchTab
  people: SearchSectionResult<SearchPersonResult>
  posts: SearchSectionResult<TimelinePost>
  errors?: {
    people?: string
    posts?: string
  }
}

export function globalSearch(query: string, signal?: AbortSignal) {
  return requestJson<GlobalSearchResponse>(
    `/search?q=${encodeURIComponent(query)}`,
    { signal },
    i18n.t('api.error', { defaultValue: 'Không thể tìm kiếm!' }),
  )
}

export function fetchSearchSuggestions(query: string, signal?: AbortSignal) {
  return requestJson<SearchSuggestionsResponse>(
    `/search/suggestions?q=${encodeURIComponent(query)}`,
    { signal },
    i18n.t('api.error', { defaultValue: 'Không thể tải gợi ý tìm kiếm!' }),
  )
}

export function fetchSearchResults(params: {
  q: string
  tab: SearchTab
  offset?: number
  limit?: number
  signal?: AbortSignal
}) {
  const sp = new URLSearchParams()
  sp.set('q', params.q)
  sp.set('tab', params.tab)
  if (typeof params.offset === 'number' && params.offset > 0) {
    sp.set('offset', String(params.offset))
  }
  if (typeof params.limit === 'number' && params.limit > 0) {
    sp.set('limit', String(params.limit))
  }
  return requestJson<SearchResultsResponse>(
    `/search/results?${sp.toString()}`,
    { signal: params.signal },
    i18n.t('api.error', { defaultValue: 'Không thể thực hiện tìm kiếm!' }),
  )
}
