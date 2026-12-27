import { useCallback, useEffect, useRef, useState } from 'react'
import type { MessageSearchFilters, MessageSearchResponse, MessageSearchType } from '../../services/api/chatApi'
import type { Message } from '../../types'
import { computeSearchNavigationIndex } from '../../utils/messageSearchHighlight'

const LIVE_SEARCH_DEBOUNCE_MS = 280
const SEARCH_RESULT_LIMIT = 100

type UseMessageSearchParams = {
  conversationId: string
  onSearchMessages: (filters: MessageSearchFilters) => Promise<Message[] | MessageSearchResponse>
  onJumpToMessage: (messageId: string) => Promise<void> | void
}

function normalizeSearchResponse(
  result: Message[] | MessageSearchResponse,
): { messages: Message[]; total: number } {
  if (Array.isArray(result)) {
    return { messages: result, total: result.length }
  }
  const messages = Array.isArray(result?.messages) ? result.messages : []
  const total = typeof result?.total === 'number' ? Math.max(result.total, messages.length) : messages.length
  return { messages, total }
}

export function useMessageSearch({
  conversationId,
  onSearchMessages,
  onJumpToMessage,
}: UseMessageSearchParams) {
  const [messageSearch, setMessageSearch] = useState('')
  const [searchDateFrom, setSearchDateFrom] = useState('')
  const [searchDateTo, setSearchDateTo] = useState('')
  const [searchSenderId, setSearchSenderId] = useState('')
  const [searchType, setSearchType] = useState<MessageSearchType>('all')
  const [searchResults, setSearchResults] = useState<Message[]>([])
  const [searchTotal, setSearchTotal] = useState(0)
  const [isSearchingMessages, setIsSearchingMessages] = useState(false)
  const [hasCompletedSearch, setHasCompletedSearch] = useState(false)
  const [lastSearchedKey, setLastSearchedKey] = useState('')
  const [isSearchFilterOpen, setIsSearchFilterOpen] = useState(false)
  const [activeSearchIndex, setActiveSearchIndex] = useState(0)
  const requestSeqRef = useRef(0)
  const onSearchMessagesRef = useRef(onSearchMessages)
  const onJumpToMessageRef = useRef(onJumpToMessage)
  onSearchMessagesRef.current = onSearchMessages
  onJumpToMessageRef.current = onJumpToMessage

  const normalizedSearch = messageSearch.trim().toLocaleLowerCase('vi-VN')
  const hasSearchFilters = Boolean(
    normalizedSearch || searchDateFrom || searchDateTo || searchSenderId || searchType !== 'all',
  )
  const currentFilterKey = JSON.stringify([
    conversationId,
    messageSearch.trim(),
    searchDateFrom,
    searchDateTo,
    searchSenderId,
    searchType,
  ])
  const hasPendingSearch = hasSearchFilters && currentFilterKey !== lastSearchedKey
  const searchMatches = searchResults
  const activeSearchMessageId = searchMatches[activeSearchIndex]?.id ?? ''

  useEffect(() => {
    setActiveSearchIndex(0)
  }, [normalizedSearch, searchDateFrom, searchDateTo, searchSenderId, searchType])

  useEffect(() => {
    if (activeSearchIndex >= searchMatches.length) {
      setActiveSearchIndex(0)
    }
  }, [activeSearchIndex, searchMatches.length])

  useEffect(() => {
    requestSeqRef.current += 1
    setMessageSearch('')
    setSearchResults([])
    setSearchTotal(0)
    setSearchDateFrom('')
    setSearchDateTo('')
    setSearchSenderId('')
    setSearchType('all')
    setIsSearchFilterOpen(false)
    setActiveSearchIndex(0)
    setIsSearchingMessages(false)
    setHasCompletedSearch(false)
    setLastSearchedKey('')
  }, [conversationId])

  const executeSearch = useCallback(
    async (options: { jumpToFirst?: boolean } = {}) => {
      if (!hasSearchFilters) {
        requestSeqRef.current += 1
        setSearchResults([])
        setSearchTotal(0)
        setIsSearchingMessages(false)
        setHasCompletedSearch(false)
        setLastSearchedKey('')
        return
      }

      const seq = ++requestSeqRef.current
      const key = currentFilterKey
      setIsSearchingMessages(true)

      try {
        const rawResult = await onSearchMessagesRef.current({
          query: messageSearch.trim(),
          dateFrom: searchDateFrom,
          dateTo: searchDateTo,
          senderId: searchSenderId,
          type: searchType,
          limit: SEARCH_RESULT_LIMIT,
        })

        if (requestSeqRef.current !== seq) {
          return
        }

        const { messages, total } = normalizeSearchResponse(rawResult)
        setSearchResults(messages)
        setSearchTotal(total)
        setActiveSearchIndex(0)
        setHasCompletedSearch(true)
        setLastSearchedKey(key)

        if (options.jumpToFirst && messages[0]) {
          await onJumpToMessageRef.current(messages[0].id)
        }
      } catch {
        if (requestSeqRef.current === seq) {
          setSearchResults([])
          setSearchTotal(0)
          setHasCompletedSearch(true)
          setLastSearchedKey(key)
        }
      } finally {
        if (requestSeqRef.current === seq) {
          setIsSearchingMessages(false)
        }
      }
    },
    [
      currentFilterKey,
      hasSearchFilters,
      messageSearch,
      searchDateFrom,
      searchDateTo,
      searchSenderId,
      searchType,
    ],
  )

  useEffect(() => {
    if (!hasSearchFilters) {
      requestSeqRef.current += 1
      setSearchResults([])
      setSearchTotal(0)
      setIsSearchingMessages(false)
      setHasCompletedSearch(false)
      setLastSearchedKey('')
      return undefined
    }

    if (currentFilterKey === lastSearchedKey) {
      return undefined
    }

    const timer = window.setTimeout(() => {
      void executeSearch({ jumpToFirst: true })
    }, LIVE_SEARCH_DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [currentFilterKey, executeSearch, hasSearchFilters, lastSearchedKey])

  async function jumpToSearchResult(index: number) {
    const result = searchMatches[index]

    if (!result) {
      return
    }

    setActiveSearchIndex(index)
    await onJumpToMessageRef.current(result.id)
  }

  async function moveSearchResult(direction: 'next' | 'previous') {
    if (searchMatches.length === 0) {
      return
    }

    const nextIndex = computeSearchNavigationIndex(
      activeSearchIndex,
      searchMatches.length,
      direction,
    )

    await jumpToSearchResult(nextIndex)
  }

  async function runAdvancedSearch() {
    await executeSearch({ jumpToFirst: true })
  }

  function resetSearchState() {
    requestSeqRef.current += 1
    setMessageSearch('')
    setSearchDateFrom('')
    setSearchDateTo('')
    setSearchSenderId('')
    setSearchType('all')
    setSearchResults([])
    setSearchTotal(0)
    setActiveSearchIndex(0)
    setIsSearchingMessages(false)
    setHasCompletedSearch(false)
    setLastSearchedKey('')
  }

  return {
    activeSearchIndex,
    activeSearchMessageId,
    hasCompletedSearch,
    hasPendingSearch,
    hasSearchFilters,
    isSearchFilterOpen,
    isSearchingMessages,
    jumpToSearchResult,
    messageSearch,
    moveSearchResult,
    normalizedSearch,
    resetSearchState,
    runAdvancedSearch,
    searchDateFrom,
    searchDateTo,
    searchMatches,
    searchResults,
    searchSenderId,
    searchTotal,
    searchType,
    setActiveSearchIndex,
    setIsSearchFilterOpen,
    setIsSearchingMessages,
    setMessageSearch,
    setSearchDateFrom,
    setSearchDateTo,
    setSearchResults,
    setSearchSenderId,
    setSearchType,
  }
}
