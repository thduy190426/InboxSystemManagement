import { useEffect, useState } from 'react'
import type { MessageSearchFilters, MessageSearchType } from '../../services/api/chatApi'
import type { Message } from '../../types'

type UseMessageSearchParams = {
  conversationId: string
  onSearchMessages: (filters: MessageSearchFilters) => Promise<Message[]>
  onJumpToMessage: (messageId: string) => Promise<void> | void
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
  const [isSearchingMessages, setIsSearchingMessages] = useState(false)
  const [isSearchFilterOpen, setIsSearchFilterOpen] = useState(false)
  const [activeSearchIndex, setActiveSearchIndex] = useState(0)

  const normalizedSearch = messageSearch.trim().toLocaleLowerCase('vi-VN')
  const hasSearchFilters = Boolean(
    normalizedSearch || searchDateFrom || searchDateTo || searchSenderId || searchType !== 'all',
  )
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
    setMessageSearch('')
    setSearchResults([])
    setSearchDateFrom('')
    setSearchDateTo('')
    setSearchSenderId('')
    setSearchType('all')
    setIsSearchFilterOpen(false)
    setActiveSearchIndex(0)
  }, [conversationId])

  async function jumpToSearchResult(index: number) {
    const result = searchMatches[index]

    if (!result) {
      return
    }

    setActiveSearchIndex(index)
    await onJumpToMessage(result.id)
  }

  async function moveSearchResult(direction: 'next' | 'previous') {
    if (searchMatches.length === 0) {
      return
    }

    const nextIndex =
      direction === 'next'
        ? (activeSearchIndex + 1) % searchMatches.length
        : (activeSearchIndex - 1 + searchMatches.length) % searchMatches.length

    await jumpToSearchResult(nextIndex)
  }

  async function runAdvancedSearch() {
    if (!hasSearchFilters || isSearchingMessages) {
      setSearchResults([])
      return
    }

    setIsSearchingMessages(true)

    try {
      const results = await onSearchMessages({
        query: messageSearch,
        dateFrom: searchDateFrom,
        dateTo: searchDateTo,
        senderId: searchSenderId,
        type: searchType,
        limit: 50,
      })

      setSearchResults(results)
      setActiveSearchIndex(0)

      if (results[0]) {
        await onJumpToMessage(results[0].id)
      }
    } finally {
      setIsSearchingMessages(false)
    }
  }

  return {
    activeSearchIndex,
    activeSearchMessageId,
    hasSearchFilters,
    isSearchFilterOpen,
    isSearchingMessages,
    jumpToSearchResult,
    messageSearch,
    moveSearchResult,
    normalizedSearch,
    runAdvancedSearch,
    searchDateFrom,
    searchDateTo,
    searchMatches,
    searchResults,
    searchSenderId,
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
