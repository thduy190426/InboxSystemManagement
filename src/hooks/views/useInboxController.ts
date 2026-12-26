import type { ChangeEvent, KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { globalSearch, type GlobalSearchResponse } from '../../services/api/searchApi'
import type { ContactUser, Conversation, UserStoryGroup } from '../../types'
import { getLastNameWord, getResolvedConversationName } from '../../utils/inboxFormatters'

export type ConversationFilter = 'all' | 'unread' | 'requests' | 'group' | 'secret' | 'archived'
export type DirectMessageUser = Pick<ContactUser, 'id' | 'fullName' | 'friendshipStatus' | 'contactId'>

type UseInboxControllerParams = {
  activeFilter: ConversationFilter
  conversations: Conversation[]
  allConversations?: Conversation[]
  query: string
  onStartDirectMessage: (user: DirectMessageUser) => Promise<boolean | void> | void
  onDeleteConversation: (conversationId: string) => void
  onQueryChange: (query: string) => void
  onSelectConversation: (conversationId: string) => void
  onSelectMessageFromSearch?: (conversationId: string, messageId: string) => Promise<void> | void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

export function useInboxController({
  activeFilter,
  conversations,
  allConversations,
  query,
  onStartDirectMessage,
  onDeleteConversation,
  onQueryChange,
  onSelectConversation,
  onSelectMessageFromSearch,
  pushToast,
}: UseInboxControllerParams) {
  const { t, i18n } = useTranslation('panels')
  const [isCreateGroupOpen, setIsCreateGroupOpen] = useState(false)
  const [isCreateGroupClosing, setIsCreateGroupClosing] = useState(false)
  const [globalResults, setGlobalResults] = useState<GlobalSearchResponse | null>(null)
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false)
  const [isSearchingGlobally, setIsSearchingGlobally] = useState(false)
  const [showStoryCreator, setShowStoryCreator] = useState(false)
  const [isStoryCreatorClosing, setIsStoryCreatorClosing] = useState(false)
  const [viewingStoryGroup, setViewingStoryGroup] = useState<UserStoryGroup | null>(null)
  const [isStoryViewerClosing, setIsStoryViewerClosing] = useState(false)
  const [isMoreFiltersOpen, setIsMoreFiltersOpen] = useState(false)
  const [allStoryGroups, setAllStoryGroups] = useState<UserStoryGroup[]>([])
  const [globalSearchError, setGlobalSearchError] = useState('')
  const [conversationMenu, setConversationMenu] = useState<{
    conversationId: string
    x: number
    y: number
  } | null>(null)
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1)

  const quickFiltersRef = useRef<HTMLDivElement>(null)
  const longPressTimerRef = useRef<number | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const searchFieldRef = useRef<HTMLLabelElement>(null)
  const globalSearchPanelRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!isMoreFiltersOpen) return undefined
    const handlePointerDown = (event: MouseEvent) => {
      if (quickFiltersRef.current && !quickFiltersRef.current.contains(event.target as Node)) {
        setIsMoreFiltersOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMoreFiltersOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isMoreFiltersOpen])

  function handleCloseStoryViewer() {
    setIsStoryViewerClosing(true)
    setTimeout(() => {
      setViewingStoryGroup(null)
      setIsStoryViewerClosing(false)
    }, 300)
  }

  function handleCloseStoryCreator() {
    setIsStoryCreatorClosing(true)
    setTimeout(() => {
      setShowStoryCreator(false)
      setIsStoryCreatorClosing(false)
    }, 300)
  }

  const hasGlobalResults = useMemo(
    () =>
      Boolean(
        globalResults &&
          (globalResults.conversations.length > 0 ||
            globalResults.messages.length > 0 ||
            globalResults.users.length > 0),
      ),
    [globalResults],
  )

  function openConversationFromSearch(conversationId: string) {
    setIsGlobalSearchOpen(false)
    onSelectConversation(conversationId)
  }

  const openMessageFromSearch = (conversationId: string, messageId: string) => {
    setIsGlobalSearchOpen(false)
    if (onSelectMessageFromSearch) {
      void onSelectMessageFromSearch(conversationId, messageId)
    } else {
      onSelectConversation(conversationId)
    }
  }

  const openUserFromSearch = async (user: NonNullable<GlobalSearchResponse['users']>[number]) => {
    const directConversation = conversations.find(
      (conversation) =>
        conversation.type === 'direct' &&
        Boolean(user.contactId) &&
        conversation.contactId === user.contactId,
    )

    if (directConversation) {
      openConversationFromSearch(directConversation.id)
      return
    }

    setIsGlobalSearchOpen(false)
    try {
      await onStartDirectMessage(user)
    } catch {
      pushToast?.(t('openChatErr'), 'error')
    }
  }

  const flatGlobalSearchActions = useMemo(() => {
    if (!globalResults) return [] as Array<{ disabled?: boolean; run: () => void }>
    const convItems = globalResults.conversations.map((conversation) => ({
      disabled: false,
      run: () => openConversationFromSearch(conversation.id),
    }))
    const msgItems = globalResults.messages.map((message) => ({
      disabled: false,
      run: () => openMessageFromSearch(message.conversationId, message.id),
    }))
    const userItems = globalResults.users.map((user) => ({
      disabled: user.friendshipStatus === 'blocked',
      run: () => {
        void openUserFromSearch(user)
      },
    }))
    return [...convItems, ...msgItems, ...userItems]
  }, [globalResults, conversations])

  useEffect(() => {
    setActiveSearchIndex(-1)
  }, [globalResults, isGlobalSearchOpen])

  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      } else if (event.key === 'Escape' && isGlobalSearchOpen) {
        setIsGlobalSearchOpen(false)
      }
    }
    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [isGlobalSearchOpen])

  useEffect(() => {
    if (!isGlobalSearchOpen) return
    function handleOutsideClick(event: MouseEvent) {
      const target = event.target as Node
      if (
        searchFieldRef.current?.contains(target) ||
        globalSearchPanelRef.current?.contains(target)
      ) {
        return
      }
      setIsGlobalSearchOpen(false)
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [isGlobalSearchOpen])

  function handleQueryChange(event: ChangeEvent<HTMLInputElement>) {
    onQueryChange(event.target.value)
  }

  function handleSearchInputKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (!isGlobalSearchOpen || flatGlobalSearchActions.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveSearchIndex((prev) => {
        let next = prev
        for (let i = 0; i < flatGlobalSearchActions.length; i += 1) {
          next = (next + 1) % flatGlobalSearchActions.length
          if (!flatGlobalSearchActions[next]?.disabled) return next
        }
        return prev
      })
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveSearchIndex((prev) => {
        let next = prev <= 0 ? flatGlobalSearchActions.length - 1 : prev - 1
        for (let i = 0; i < flatGlobalSearchActions.length; i += 1) {
          if (!flatGlobalSearchActions[next]?.disabled) return next
          next = next <= 0 ? flatGlobalSearchActions.length - 1 : next - 1
        }
        return prev
      })
    } else if (e.key === 'Enter' && activeSearchIndex >= 0) {
      const targetItem = flatGlobalSearchActions[activeSearchIndex]
      if (targetItem && !targetItem.disabled) {
        e.preventDefault()
        targetItem.run()
      }
    }
  }

  useEffect(() => {
    if (!conversationMenu) {
      return
    }

    function closeConversationMenu() {
      setConversationMenu(null)
    }

    window.addEventListener('click', closeConversationMenu)
    window.addEventListener('scroll', closeConversationMenu, true)
    window.addEventListener('resize', closeConversationMenu)

    return () => {
      window.removeEventListener('click', closeConversationMenu)
      window.removeEventListener('scroll', closeConversationMenu, true)
      window.removeEventListener('resize', closeConversationMenu)
    }
  }, [conversationMenu])

  useEffect(() => {
    const keyword = query.trim()

    if (keyword.length < 2) {
      setGlobalResults(null)
      setIsGlobalSearchOpen(false)
      setGlobalSearchError('')
      return
    }

    let isMounted = true
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setIsSearchingGlobally(true)
      setGlobalSearchError('')

      globalSearch(keyword, controller.signal)
        .then((results) => {
          if (!isMounted || controller.signal.aborted) {
            return
          }

          setGlobalResults(results)
          setIsGlobalSearchOpen(true)
        })
        .catch((error) => {
          if (!isMounted || controller.signal.aborted || error?.name === 'AbortError') {
            return
          }

          setGlobalSearchError(error instanceof Error ? error.message : t('searchGlobalErr'))
          setGlobalResults(null)
          setIsGlobalSearchOpen(true)
        })
        .finally(() => {
          if (isMounted && !controller.signal.aborted) {
            setIsSearchingGlobally(false)
          }
        })
    }, 280)

    return () => {
      isMounted = false
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [query])

  function closeCreateGroup() {
    setIsCreateGroupClosing(true)
    window.setTimeout(() => {
      setIsCreateGroupOpen(false)
      setIsCreateGroupClosing(false)
    }, 140)
  }

  function clearLongPressTimer() {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }

  function openConversationMenu(conversationId: string, x: number, y: number) {
    const menuWidth = 216
    const menuHeight = 228
    const safeX = Math.min(Math.max(x, 12), window.innerWidth - menuWidth - 12)
    const safeY = Math.min(Math.max(y, 12), window.innerHeight - menuHeight - 12)

    setConversationMenu({ conversationId, x: safeX, y: safeY })
  }

  const filterBadgeCounts = useMemo(() => {
    const source = allConversations || conversations
    const unread = source.filter(
      (c) => c.unread > 0 && c.messageRequestStatus !== 'pending' && !c.restricted,
    ).length
    const requests = source.filter(
      (c) => c.messageRequestStatus === 'pending' || c.restricted,
    ).length
    return { unread, requests }
  }, [allConversations, conversations])

  function startConversationLongPress(conversationId: string, x: number, y: number) {
    clearLongPressTimer()
    longPressTimerRef.current = window.setTimeout(() => {
      openConversationMenu(conversationId, x, y)
    }, 520)
  }

  function handleDeleteConversation(conversationId: string) {
    setConversationMenu(null)
    onDeleteConversation(conversationId)
  }

  const directFriends = useMemo(
    () =>
      conversations.filter(
        (conversation) => !conversation.type || conversation.type === 'direct',
      ),
    [conversations],
  )
  const stripConversations = useMemo(
    () =>
      activeFilter === 'all'
        ? directFriends
        : activeFilter === 'unread'
          ? conversations.filter((conversation) => conversation.unread > 0)
          : activeFilter === 'group'
            ? conversations.filter((conversation) => conversation.type === 'group')
            : conversations,
    [activeFilter, directFriends, conversations],
  )

  function getStripLabel(conversation: Conversation) {
    if (activeFilter === 'unread' && conversation.unreadSenders?.length) {
      return conversation.unreadSenders.length === 1
        ? getLastNameWord(conversation.unreadSenders[0].fullName)
        : t('nSenders', { count: conversation.unreadSenders.length })
    }

    const resolvedName = getResolvedConversationName(conversation, t)
    if (resolvedName === t('unknownUser')) {
      return t('anonymous')
    }

    return getLastNameWord(resolvedName)
  }

  return {
    t,
    i18n,
    isCreateGroupOpen,
    setIsCreateGroupOpen,
    isCreateGroupClosing,
    setIsCreateGroupClosing,
    closeCreateGroup,
    globalResults,
    isGlobalSearchOpen,
    setIsGlobalSearchOpen,
    isSearchingGlobally,
    hasGlobalResults,
    globalSearchError,
    activeSearchIndex,
    showStoryCreator,
    setShowStoryCreator,
    isStoryCreatorClosing,
    handleCloseStoryCreator,
    viewingStoryGroup,
    setViewingStoryGroup,
    isStoryViewerClosing,
    handleCloseStoryViewer,
    allStoryGroups,
    setAllStoryGroups,
    isMoreFiltersOpen,
    setIsMoreFiltersOpen,
    quickFiltersRef,
    searchInputRef,
    searchFieldRef,
    globalSearchPanelRef,
    conversationMenu,
    setConversationMenu,
    filterBadgeCounts,
    stripConversations,
    getStripLabel,
    handleQueryChange,
    handleSearchInputKeyDown,
    openConversationFromSearch,
    openMessageFromSearch,
    openUserFromSearch,
    openConversationMenu,
    clearLongPressTimer,
    startConversationLongPress,
    handleDeleteConversation,
  }
}
