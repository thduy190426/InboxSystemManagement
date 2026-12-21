import { useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  acceptFriendRequest,
  cancelFriendRequest,
  declineFriendRequest,
  fetchBlockedUsers,
  fetchFriends,
  fetchIncomingRequests,
  fetchOutgoingRequests,
  fetchSuggestions,
  searchUsers,
  sendFriendRequest,
  unblockContact,
  unfriend,
} from '../../services/api/contactApi'
import { getRealtimeSocket } from '../../services/realtime/realtime'
import type { ContactUser } from '../../types'
import type { ConfirmDialogState } from '../../components/ui/ConfirmDialog'
import { clearMutualFriendsCache } from '../../components/ui/MutualFriendsModal'
import type { UserQrModalMode } from '../../components/modals/UserQrModal'
import {
  getContactDisplayTitle,
  getPrimaryContactName,
  readContactsQuery,
  updateContactsQuery,
} from '../../utils/contactFormatters'
import {
  countActiveAdvancedFilters,
  DEFAULT_CONTACT_ADVANCED_FILTERS,
  filterAndSortContacts,
  hasAnyContactFilter,
  matchesContactQuery,
  sortContacts,
  type ContactAdvancedFilters,
  type ContactSortOrder,
  type ContactStatusFilter,
} from '../../utils/contactFilters'

export type ContactsTab = 'friends' | 'requests' | 'sent' | 'suggestions' | 'blocked'

type UseContactsControllerParams = {
  contactToOpen?: ContactUser | null
  restrictedUsers?: ContactUser[]
  onAccepted: (conversationId: string) => void
  onMessage: (user: ContactUser) => Promise<boolean | void> | void
  onStartSecretChat?: (user: ContactUser) => Promise<boolean | void> | void
  onProfileOpened?: () => void
  onViewFullProfile?: (user: ContactUser) => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
}

export function useContactsController({
  contactToOpen = null,
  restrictedUsers = [],
  onAccepted,
  onMessage,
  onStartSecretChat,
  onProfileOpened,
  onViewFullProfile,
  pushToast,
}: UseContactsControllerParams) {
  const { t, i18n } = useTranslation('panels')
  const [activeTab, setActiveTab] = useState<ContactsTab>('friends')
  const [qrModalMode, setQrModalMode] = useState<UserQrModalMode | null>(null)
  const [hasOpenedQrModal, setHasOpenedQrModal] = useState(false)
  const [statusFilter, setStatusFilter] = useState<ContactStatusFilter>('all')
  const [sortOrder, setSortOrder] = useState<ContactSortOrder>('default')
  const [advancedFilters, setAdvancedFilters] = useState<ContactAdvancedFilters>(
    DEFAULT_CONTACT_ADVANCED_FILTERS,
  )
  const [isAdvancedFilterOpen, setIsAdvancedFilterOpen] = useState(false)
  const [query, setQuery] = useState(readContactsQuery)
  const deferredQuery = useDeferredValue(query)
  const [results, setResults] = useState<ContactUser[]>([])
  const [friends, setFriends] = useState<ContactUser[]>([])
  const [requests, setRequests] = useState<ContactUser[]>([])
  const [sentRequests, setSentRequests] = useState<ContactUser[]>([])
  const [suggestions, setSuggestions] = useState<ContactUser[]>([])
  const [blockedUsers, setBlockedUsers] = useState<ContactUser[]>([])
  const [isDirectoryLoading, setIsDirectoryLoading] = useState(true)
  const [isLoading, setIsLoading] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [message, setMessage] = useState('')
  const [selectedUser, setSelectedUser] = useState<ContactUser | null>(null)
  const [isProfileClosing, setIsProfileClosing] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [isConfirming, setIsConfirming] = useState(false)
  const [mutualModalUser, setMutualModalUser] = useState<{ id: string; name: string } | null>(null)
  const pendingContactActionsRef = useRef(new Set<string>())
  const queryRef = useRef(query)
  const searchRequestIdRef = useRef(0)
  const closeTimerRef = useRef<number | null>(null)
  const isMountedRef = useRef(true)

  useEffect(() => {
    if (qrModalMode) setHasOpenedQrModal(true)
  }, [qrModalMode])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
  }, [])

  const sortLocale = i18n.language?.startsWith('en') ? 'en' : 'vi'

  const activeListForCounts = useMemo(() => {
    if (activeTab === 'requests') return requests
    if (activeTab === 'sent') return sentRequests
    if (activeTab === 'suggestions') return suggestions
    return friends
  }, [activeTab, friends, requests, sentRequests, suggestions])

  const onlineCount = useMemo(
    () => activeListForCounts.filter((f) => f.presence === 'online').length,
    [activeListForCounts],
  )

  const recentCount = useMemo(
    () => activeListForCounts.filter((f) => ['online', 'away', 'busy'].includes(f.presence)).length,
    [activeListForCounts],
  )

  const offlineCount = useMemo(
    () => activeListForCounts.filter((f) => f.presence === 'offline').length,
    [activeListForCounts],
  )

  const activeAdvancedFilterCount = useMemo(
    () => countActiveAdvancedFilters(advancedFilters),
    [advancedFilters],
  )

  const hasActiveFilters = useMemo(
    () => hasAnyContactFilter(statusFilter, advancedFilters, query),
    [statusFilter, advancedFilters, query],
  )

  const resetAllFilters = () => {
    setStatusFilter('all')
    setAdvancedFilters(DEFAULT_CONTACT_ADVANCED_FILTERS)
    setSortOrder('default')
  }

  const updateAdvancedFilter = <K extends keyof ContactAdvancedFilters>(
    key: K,
    value: ContactAdvancedFilters[K],
  ) => {
    setAdvancedFilters((prev) => ({ ...prev, [key]: value }))
  }

  const filteredFriends = useMemo(
    () =>
      filterAndSortContacts(friends, {
        query: deferredQuery,
        statusFilter,
        advancedFilters,
        sortOrder,
        sortLocale,
      }),
    [friends, deferredQuery, statusFilter, advancedFilters, sortOrder, sortLocale],
  )

  const filteredSuggestions = useMemo(
    () =>
      filterAndSortContacts(suggestions, {
        query: deferredQuery,
        statusFilter,
        advancedFilters,
        sortOrder,
        sortLocale,
      }),
    [suggestions, deferredQuery, statusFilter, advancedFilters, sortOrder, sortLocale],
  )

  const filteredRequests = useMemo(
    () =>
      filterAndSortContacts(requests, {
        query: deferredQuery,
        statusFilter,
        advancedFilters,
        sortOrder,
        sortLocale,
      }),
    [requests, deferredQuery, statusFilter, advancedFilters, sortOrder, sortLocale],
  )

  const filteredSentRequests = useMemo(
    () =>
      filterAndSortContacts(sentRequests, {
        query: deferredQuery,
        statusFilter,
        advancedFilters,
        sortOrder,
        sortLocale,
      }),
    [sentRequests, deferredQuery, statusFilter, advancedFilters, sortOrder, sortLocale],
  )

  const filteredBlockedUsers = useMemo(() => {
    const matched = deferredQuery.trim()
      ? blockedUsers.filter((user) => matchesContactQuery(user, deferredQuery))
      : blockedUsers
    return sortContacts(matched, sortOrder, sortLocale)
  }, [blockedUsers, deferredQuery, sortOrder, sortLocale])

  const filteredRestrictedUsers = useMemo(() => {
    const matched = deferredQuery.trim()
      ? restrictedUsers.filter((user) => matchesContactQuery(user, deferredQuery))
      : restrictedUsers
    return sortContacts(matched, sortOrder, sortLocale)
  }, [restrictedUsers, deferredQuery, sortOrder, sortLocale])

  function handleViewFullProfile(user: ContactUser) {
    setSelectedUser(null)
    onViewFullProfile?.(user)
  }

  function openMutualModal(userId: string, name: string) {
    setMutualModalUser({ id: userId, name })
  }

  useEffect(() => {
    queryRef.current = query
  }, [query])

  async function runGuardedSearch(keyword: string) {
    const reqId = ++searchRequestIdRef.current
    const users = await searchUsers(keyword)
    if (reqId !== searchRequestIdRef.current) {
      return null
    }
    setResults(users)
    return users
  }

  async function loadDirectory() {
    const [nextFriends, nextRequests, nextOutgoing, nextSuggestions, nextBlocked] =
      await Promise.all([
        fetchFriends(),
        fetchIncomingRequests(),
        fetchOutgoingRequests(),
        fetchSuggestions(),
        fetchBlockedUsers(),
      ])
    setFriends(nextFriends)
    setRequests(nextRequests)
    setSentRequests(nextOutgoing)
    setSuggestions(nextSuggestions)
    setBlockedUsers(nextBlocked)
  }

  async function loadDirectoryAndCurrentSearch() {
    await loadDirectory()
    const keyword = queryRef.current.trim()
    if (keyword.length >= 2) {
      await runGuardedSearch(keyword)
    }
  }

  useEffect(() => {
    setIsDirectoryLoading(true)
    loadDirectoryAndCurrentSearch()
      .catch((err) => {
        if (!isMountedRef.current) return
        pushToast(err instanceof Error ? err.message : t('contactsLoadErr'), 'error')
      })
      .finally(() => {
        if (isMountedRef.current) {
          setIsDirectoryLoading(false)
        }
      })
  }, [])

  useEffect(() => {
    function handleLocationChange() {
      const nextQuery = readContactsQuery()
      setQuery(nextQuery)
      queryRef.current = nextQuery
      if (nextQuery.length >= 2) {
        const reqId = ++searchRequestIdRef.current
        setIsLoading(true)
        setMessage('')
        searchUsers(nextQuery)
          .then((users) => {
            if (reqId === searchRequestIdRef.current) {
              setResults(users)
            }
          })
          .catch((err) => {
            if (reqId === searchRequestIdRef.current) {
              pushToast(err instanceof Error ? err.message : t('searchErr'), 'error')
            }
          })
          .finally(() => {
            if (reqId === searchRequestIdRef.current) {
              setIsLoading(false)
            }
          })
        return
      }
      searchRequestIdRef.current += 1
      setResults([])
      setMessage('')
    }
    window.addEventListener('popstate', handleLocationChange)
    return () => window.removeEventListener('popstate', handleLocationChange)
  }, [pushToast, t])

  useEffect(() => {
    const socket = getRealtimeSocket()
    if (!socket) return

    function handleRealtimeContactsChanged() {
      clearMutualFriendsCache()
      loadDirectoryAndCurrentSearch().catch(() => undefined)
    }

    function handlePresenceChanged(payload: { userId?: string | number; presence?: ContactUser['presence'] }) {
      if (!payload?.userId || !payload?.presence) return
      const targetUserId = String(payload.userId)
      const nextPresence = payload.presence
      const updateList = (list: ContactUser[]) => {
        let changed = false
        const mapped = list.map((item) => {
          if (String(item.userId) === targetUserId && item.presence !== nextPresence) {
            changed = true
            return { ...item, presence: nextPresence }
          }
          return item
        })
        return changed ? mapped : list
      }
      setFriends(updateList)
      setRequests(updateList)
      setSentRequests(updateList)
      setSuggestions(updateList)
      setResults(updateList)
    }

    socket.on('contacts:changed', handleRealtimeContactsChanged)
    socket.on('presence:changed', handlePresenceChanged)
    return () => {
      socket.off('contacts:changed', handleRealtimeContactsChanged)
      socket.off('presence:changed', handlePresenceChanged)
    }
  }, [])

  function resolveKnownUser(user: ContactUser): ContactUser {
    const matched = [...friends, ...requests, ...sentRequests, ...suggestions, ...results].find(
      (item) => item.id === user.id || (user.userId && item.userId === user.userId),
    )
    return matched || user
  }

  function openContactProfile(user: ContactUser) {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    setIsProfileClosing(false)
    setSelectedUser(resolveKnownUser(user))
  }

  function closeContactProfile() {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
    }
    setIsProfileClosing(true)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      if (!isMountedRef.current) return
      setSelectedUser(null)
      setIsProfileClosing(false)
    }, 140)
  }

  useEffect(() => {
    if (!contactToOpen) return
    const allKnownUsers = [...friends, ...requests, ...sentRequests, ...suggestions, ...results]
    const latestUser =
      allKnownUsers.find((u) => {
        if (contactToOpen.contactId && u.contactId === contactToOpen.contactId) return true
        return u.id === contactToOpen.id || u.userId === contactToOpen.userId
      }) ?? contactToOpen
    openContactProfile(latestUser)
    onProfileOpened?.()
  }, [contactToOpen, friends, onProfileOpened, requests, sentRequests, results, suggestions])

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const keyword = query.trim()
    if (keyword.length < 2) {
      setResults([])
      setMessage(t('minSearchLen'))
      return
    }
    const reqId = searchRequestIdRef.current + 1
    try {
      setIsLoading(true)
      setMessage('')
      updateContactsQuery(keyword)
      await runGuardedSearch(keyword)
    } catch (err) {
      if (reqId === searchRequestIdRef.current) {
        pushToast(err instanceof Error ? err.message : t('searchUserErr'), 'error')
      }
    } finally {
      if (reqId === searchRequestIdRef.current) {
        setIsLoading(false)
      }
    }
  }

  function handleQueryChange(value: string) {
    setQuery(value)
    if (!value.trim()) {
      searchRequestIdRef.current += 1
      updateContactsQuery('')
      setResults([])
      setMessage('')
    }
  }

  async function handleSendRequest(user: ContactUser) {
    const isCancelling =
      user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing' && Boolean(user.contactId)
    const isAccepting =
      user.friendshipStatus === 'pending' && user.requestDirection === 'incoming' && Boolean(user.contactId)

    if (user.friendshipStatus === 'pending' && !user.contactId) {
      pushToast(t('syncErr'), 'error')
      await loadDirectoryAndCurrentSearch()
      return
    }

    const actionKey = isCancelling
      ? `cancel:${user.contactId}`
      : isAccepting
      ? `accept:${user.contactId}`
      : `send:${user.id}`
    if (pendingContactActionsRef.current.has(actionKey)) return
    pendingContactActionsRef.current.add(actionKey)
    try {
      setBusyId(user.id)
      setMessage('')
      if (isCancelling && user.contactId) {
        await cancelFriendRequest(user.contactId)
        await loadDirectoryAndCurrentSearch()
        pushToast(t('reqCanceled'), 'info')
        return
      }
      if (isAccepting && user.contactId) {
        const res = await acceptFriendRequest(user.contactId)
        await loadDirectoryAndCurrentSearch()
        onAccepted(res.conversationId)
        return
      }
      await sendFriendRequest(user.id)
      await loadDirectoryAndCurrentSearch()
      pushToast(t('reqSent'), 'info')
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('reqHandleErr'), 'error')
    } finally {
      pendingContactActionsRef.current.delete(actionKey)
      setBusyId('')
    }
  }

  async function handleCancelOutgoingRequest(reqUser: ContactUser) {
    if (!reqUser.contactId) return
    try {
      setBusyId(reqUser.id)
      await cancelFriendRequest(reqUser.contactId)
      await loadDirectoryAndCurrentSearch()
      pushToast(t('reqCanceled'), 'info')
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('reqHandleErr'), 'error')
    } finally {
      setBusyId('')
    }
  }

  async function handleAcceptRequest(request: ContactUser) {
    if (!request.contactId) return
    try {
      setBusyId(request.id)
      const res = await acceptFriendRequest(request.contactId)
      await loadDirectoryAndCurrentSearch()
      onAccepted(res.conversationId)
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('reqAcceptErr'), 'error')
    } finally {
      setBusyId('')
    }
  }

  async function handleDeclineRequest(request: ContactUser) {
    if (!request.contactId) return
    try {
      setBusyId(request.id)
      await declineFriendRequest(request.contactId)
      await loadDirectoryAndCurrentSearch()
      pushToast(t('reqRejected'), 'info')
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('reqRejectErr'), 'error')
    } finally {
      setBusyId('')
    }
  }

  async function handleUnfriend(friend: ContactUser) {
    if (!friend.contactId) return
    try {
      setBusyId(friend.id)
      await unfriend(friend.contactId)
      await loadDirectoryAndCurrentSearch()
      pushToast(t('unfriended'), 'info')
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('unfriendErr'), 'error')
    } finally {
      setBusyId('')
    }
  }

  async function handleUnblockUser(blocked: ContactUser) {
    if (!blocked.contactId) return
    try {
      setBusyId(blocked.id)
      await unblockContact(blocked.contactId)
      await loadDirectoryAndCurrentSearch()
      pushToast(t('unblockedToast', { defaultValue: 'Đã bỏ chặn người dùng!' }), 'info')
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('unblockErr', { defaultValue: 'Không thể bỏ chặn người dùng!' }),
        'error',
      )
    } finally {
      setBusyId('')
    }
  }

  function confirmUnblockUser(blocked: ContactUser) {
    setConfirmDialog({
      title: t('unblockBtn', { defaultValue: 'Bỏ chặn' }),
      description: t('unblockConfirmDesc', {
        defaultValue: `Bạn có chắc chắn muốn bỏ chặn {{name}} không?`,
        name: getPrimaryContactName(blocked),
      }),
      confirmLabel: t('unblockBtn', { defaultValue: 'Bỏ chặn' }),
      tone: 'default',
      onConfirm: () => handleUnblockUser(blocked),
    })
  }

  async function handleMessageUser(user: ContactUser) {
    try {
      setBusyId(`message:${user.id}`)
      const opened = await onMessage(user)
      if (opened !== false) {
        closeContactProfile()
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('openChatErr'), 'error')
    } finally {
      setBusyId('')
    }
  }

  async function handleStartSecretChatUser(user: ContactUser) {
    if (!onStartSecretChat) return
    try {
      setBusyId(`secret:${user.id}`)
      const opened = await onStartSecretChat(user)
      if (opened !== false) {
        closeContactProfile()
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('secretChatOpenErr', { defaultValue: 'Không thể mở cuộc trò chuyện bí mật!' }),
        'error',
      )
    } finally {
      setBusyId('')
    }
  }

  async function handleConfirmDialog() {
    if (!confirmDialog || isConfirming) return
    try {
      setIsConfirming(true)
      await confirmDialog.onConfirm()
      setConfirmDialog(null)
    } finally {
      setIsConfirming(false)
    }
  }

  function confirmUnfriend(friend: ContactUser) {
    setConfirmDialog({
      title: t('unfriendConfirmTitle'),
      description: t('unfriendConfirmDesc', {
        defaultValue: `Bạn sẽ hủy kết bạn với {{name}}. Hai bạn cần gửi lại lời mời nếu muốn kết bạn tiếp.`,
        name: getContactDisplayTitle(friend),
      }),
      confirmLabel: t('unfriendConfirmBtn'),
      tone: 'danger',
      onConfirm: () => handleUnfriend(friend),
    })
  }

  const tabsOrder: ContactsTab[] = ['friends', 'requests', 'sent', 'suggestions', 'blocked']

  function handleTabKeyDown(e: React.KeyboardEvent, tab: ContactsTab) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const currentIndex = tabsOrder.indexOf(tab)
    const nextIndex =
      e.key === 'ArrowRight'
        ? (currentIndex + 1) % tabsOrder.length
        : (currentIndex - 1 + tabsOrder.length) % tabsOrder.length
    const nextTab = tabsOrder[nextIndex]
    setActiveTab(nextTab)
    document.getElementById(`cp-tab-${nextTab}`)?.focus()
  }

  return {
    t,
    activeTab,
    setActiveTab,
    qrModalMode,
    setQrModalMode,
    hasOpenedQrModal,
    statusFilter,
    setStatusFilter,
    sortOrder,
    setSortOrder,
    advancedFilters,
    updateAdvancedFilter,
    isAdvancedFilterOpen,
    setIsAdvancedFilterOpen,
    activeAdvancedFilterCount,
    hasActiveFilters,
    resetAllFilters,
    query,
    results,
    friends,
    requests,
    sentRequests,
    suggestions,
    blockedUsers,
    isDirectoryLoading,
    isLoading,
    busyId,
    message,
    selectedUser,
    isProfileClosing,
    confirmDialog,
    setConfirmDialog,
    isConfirming,
    mutualModalUser,
    setMutualModalUser,
    onlineCount,
    recentCount,
    offlineCount,
    activeListCount: activeListForCounts.length,
    filteredFriends,
    filteredSuggestions,
    filteredRequests,
    filteredSentRequests,
    filteredBlockedUsers,
    filteredRestrictedUsers,
    handleViewFullProfile,
    openMutualModal,
    loadDirectory,
    handleSearch,
    handleQueryChange,
    handleSendRequest,
    handleCancelOutgoingRequest,
    handleAcceptRequest,
    handleDeclineRequest,
    confirmUnblockUser,
    handleMessageUser,
    handleStartSecretChatUser,
    handleConfirmDialog,
    confirmUnfriend,
    openContactProfile,
    closeContactProfile,
    handleTabKeyDown,
  }
}
