import { useTranslation } from 'react-i18next'
import type { CSSProperties, ChangeEvent } from 'react'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Archive, ArchiveRestore, Bell, BellOff, Check, Inbox, Lock, Mail, MailOpen, MessageCircle, MessageSquare, MessageSquareOff, MoreHorizontal, Pin, Plus, ScanLine, Search, SearchX, Trash2, UserRound, Users, X } from 'lucide-react'
import { globalSearch, type GlobalSearchResponse } from '../../services/api/searchApi'
import type { ContactUser, Conversation, Message } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { StoryFeed } from '../story/StoryFeed'
const StoryCreatorModal = lazy(() => import('../story/StoryCreatorModal').then((m) => ({ default: m.StoryCreatorModal })))
const StoryViewerOverlay = lazy(() => import('../story/StoryViewerOverlay').then((m) => ({ default: m.StoryViewerOverlay })))
import type { UserStoryGroup } from '../../types'
import { OnlineDurationBadge } from '../ui/OnlineDurationBadge'
import { CreateGroupModal } from './modals/CreateGroupModal'
import { Virtuoso } from 'react-virtuoso'
import { formatLocalizedCallDuration, parseCallSummaryText } from '../../utils/callFormatters'
import { translateSystemMessageText } from '../../utils/systemMessageFormatters'

export type ConversationFilter = 'all' | 'unread' | 'requests' | 'group' | 'secret' | 'archived'
type DirectMessageUser = Pick<ContactUser, 'id' | 'fullName' | 'friendshipStatus' | 'contactId'>

type InboxPanelProps = {
  activeConversation?: Conversation | null
  activeFilter: ConversationFilter
  conversations: Conversation[]
  allConversations?: Conversation[]
  friends: ContactUser[]
  isCompact?: boolean
  messagesByConversation?: Record<string, Message[]>
  isCollapsed?: boolean
  isCreatingGroup?: boolean
  query: string
  onCreateGroup: (payload: {
    title: string
    description?: string
    memberIds: string[]
    avatar?: File | null
  }) => Promise<void> | void
  onStartDirectMessage: (user: DirectMessageUser) => Promise<boolean | void> | void
  onFilterChange: (filter: ConversationFilter) => void
  onClosePanel?: () => void
  onDeleteConversation: (conversationId: string) => void
  onArchiveConversation?: (conversationId: string) => void
  onRestoreConversation: (conversationId: string) => Promise<void> | void
  onToggleMuteConversation?: (conversationId: string) => void
  onToggleMarkUnread?: (conversationId: string) => void
  onQueryChange: (query: string) => void
  onSelectConversation: (conversationId: string) => void
  onSelectMessageFromSearch?: (conversationId: string, messageId: string) => Promise<void> | void
  onTogglePinConversation: (conversationId: string, pinned: boolean) => void
  onOpenQrScanner?: () => void
  onResizeStart?: (e: React.MouseEvent) => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

function getStartOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function getStartOfWeek(date: Date) {
  const startOfDay = getStartOfDay(date)
  const day = startOfDay.getDay()
  const daysFromMonday = day === 0 ? 6 : day - 1

  startOfDay.setDate(startOfDay.getDate() - daysFromMonday)
  return startOfDay
}

const inboxFormatterCache = new Map<string, Intl.DateTimeFormat>()

function getCachedInboxFormatter(locale: string, key: string, options: Intl.DateTimeFormatOptions) {
  const cacheKey = `${locale}:${key}`
  let formatter = inboxFormatterCache.get(cacheKey)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options)
    inboxFormatterCache.set(cacheKey, formatter)
  }
  return formatter
}

function formatConversationLastTime(conversation: Conversation, locale = 'vi-VN') {
  if (!conversation.lastMessageAt) {
    return conversation.lastTime
  }

  const sentAt = new Date(conversation.lastMessageAt)

  if (Number.isNaN(sentAt.getTime())) {
    return conversation.lastTime
  }

  const now = new Date()
  const sentDay = getStartOfDay(sentAt)
  const today = getStartOfDay(now)

  if (sentDay.getTime() === today.getTime()) {
    return getCachedInboxFormatter(locale, 'time', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(sentAt)
  }

  if (sentDay >= getStartOfWeek(now)) {
    return getCachedInboxFormatter(locale, 'weekday', {
      weekday: 'short',
    }).format(sentAt)
  }

  return getCachedInboxFormatter(locale, 'date', {
    day: '2-digit',
    month: '2-digit',
  })
    .format(sentAt)
    .replace(/-/g, '/')
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const trimmed = query.trim()
  if (!text || trimmed.length < 2) {
    return <>{text}</>
  }
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'))
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <mark className="global-search-highlight" key={index}>
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  )
}

export function InboxPanel({
  activeConversation,
  activeFilter,
  conversations,
  allConversations,
  friends,
  messagesByConversation,
  isCompact = false,
  isCollapsed = false,
  isCreatingGroup = false,
  query,
  onCreateGroup,
  onStartDirectMessage,
  onClosePanel,
  onResizeStart,
  onDeleteConversation,
  onArchiveConversation,
  onFilterChange,
  onRestoreConversation,
  onToggleMuteConversation,
  onToggleMarkUnread,
  onQueryChange,
  onSelectConversation,
  onSelectMessageFromSearch,
  onTogglePinConversation,
  onOpenQrScanner,
  pushToast,
}: InboxPanelProps) {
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
  const quickFiltersRef = useRef<HTMLDivElement>(null)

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
  const [allStoryGroups, setAllStoryGroups] = useState<UserStoryGroup[]>([])
  const [globalSearchError, setGlobalSearchError] = useState('')
  const [conversationMenu, setConversationMenu] = useState<{
    conversationId: string
    x: number
    y: number
  } | null>(null)
  const longPressTimerRef = useRef<number | null>(null)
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

  const searchInputRef = useRef<HTMLInputElement>(null)
  const searchFieldRef = useRef<HTMLLabelElement>(null)
  const globalSearchPanelRef = useRef<HTMLElement>(null)
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1)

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
    const timer = window.setTimeout(() => {
      setIsSearchingGlobally(true)
      setGlobalSearchError('')

      globalSearch(keyword)
        .then((results) => {
          if (!isMounted) {
            return
          }

          setGlobalResults(results)
          setIsGlobalSearchOpen(true)
        })
        .catch((error) => {
          if (!isMounted) {
            return
          }

          setGlobalSearchError(error instanceof Error ? error.message : t('searchGlobalErr'))
          setGlobalResults(null)
          setIsGlobalSearchOpen(true)
        })
        .finally(() => {
          if (isMounted) {
            setIsSearchingGlobally(false)
          }
        })
    }, 280)

    return () => {
      isMounted = false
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

  function openConversationFromSearch(conversationId: string) {
    setIsGlobalSearchOpen(false)
    onSelectConversation(conversationId)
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
  function getResolvedConversationName(conversation: { type?: string; name: string }) {
    if (conversation.type !== 'group' && conversation.name === 'Hội thoại') {
      return t('unknownUser')
    }
    return conversation.name
  }

  function getLastNameWord(name: string) {
    const words = name.trim().split(/\s+/).filter(Boolean)

    return words.at(-1) || name
  }

  function getStripLabel(conversation: Conversation) {
    if (activeFilter === 'unread' && conversation.unreadSenders?.length) {
      return conversation.unreadSenders.length === 1
        ? getLastNameWord(conversation.unreadSenders[0].fullName)
        : t('nSenders', { count: conversation.unreadSenders.length })
    }

    const resolvedName = getResolvedConversationName(conversation)
    if (resolvedName === t('unknownUser')) {
      return t('anonymous')
    }

    return getLastNameWord(resolvedName)
  }

  function translateConversationPreviewText(message: string, systemActorName?: string | null) {
    const text = message.trim()
    const normalized = text.replace(/\s+/g, ' ')
    const isEnglish = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en')
    const parsedCall = parseCallSummaryText(normalized)

    if (parsedCall) {
      if (parsedCall.status === 'ended' && parsedCall.durationRaw) {
        return t('inboxCallEndedDuration', {
          duration: formatLocalizedCallDuration(parsedCall.durationRaw, isEnglish),
        })
      }
      if (parsedCall.status === 'ongoing' && parsedCall.durationRaw) {
        return t('inboxCallOngoingDuration', {
          duration: formatLocalizedCallDuration(parsedCall.durationRaw, isEnglish),
        })
      }
      if (parsedCall.status === 'missed') {
        return /^Cuộc gọi nhỡ!?$/i.test(normalized) ? t('inboxMissedCall') : t('inboxCallNoAnswer')
      }
      if (parsedCall.status === 'canceled') {
        return t('inboxCallCanceled')
      }
      if (parsedCall.status === 'declined') {
        return t('inboxDeclined')
      }
    }

    const knownPreviews: Record<string, string> = {
      'Đã gửi một GIF!': t('inboxSentGif'),
      'Đã gửi một ảnh!': t('inboxSentImage'),
      'Đã gửi một tin nhắn thoại!': t('inboxSentVoice'),
      'Đã gửi một video!': t('inboxSentVideo'),
      'Đã gửi một tệp!': t('inboxSentFile'),
      'Đã gửi một nhãn dán!': t('inboxSentSticker'),
      'Đã tạo một bình chọn': t('inboxPollCreated'),
      '[Tin nhắn được mã hóa đầu cuối]': t('e2eeEncryptedPreview', { defaultValue: 'Tin nhắn được mã hóa đầu cuối' }),
    }

    if (knownPreviews[normalized]) {
      return knownPreviews[normalized]
    }

    const translatedSystem = translateSystemMessageText(normalized, t, systemActorName)
    return translatedSystem ?? message
  }

  function getConversationPreview(conversation: Conversation) {
    const normalizedLastMessage = conversation.lastMessage.trim().replace(/\s+/g, ' ')
    const systemActorName =
      conversation.lastMessageType === 'system' || conversation.lastMessageType == null
        ? conversation.lastMessageSenderName
        : undefined
    const translatedSystem = translateSystemMessageText(normalizedLastMessage, t, systemActorName)
    if (translatedSystem && (conversation.lastMessageType === 'system' || conversation.lastMessageType == null)) {
      return translatedSystem
    }

    const translatedLastMessage = translateConversationPreviewText(conversation.lastMessage)

    if (!conversation.lastMessageByMe) {
      return translatedLastMessage
    }

    return `${t('youSent')} ${translatedLastMessage}`
  }

  function renderStripAvatar(conversation: Conversation) {
    const unreadSenders = conversation.unreadSenders ?? []

    if ((activeFilter === 'unread' || conversation.type === 'group') && unreadSenders.length > 0) {
      return (
        <span className="friend-avatar-stack">
          {unreadSenders.slice(0, 3).map((sender) => (
            <AvatarFallback
              className="friend-stack-avatar"
              key={sender.id}
              name={sender.fullName}
              src={sender.avatarUrl}
            />
          ))}
          {unreadSenders.length > 3 ? <span>+{unreadSenders.length - 3}</span> : null}
        </span>
      )
    }

    return (
      <>
        <AvatarFallback name={getResolvedConversationName(conversation)} src={conversation.avatar} />
        <span className={`friend-presence-dot ${conversation.presence}`} />
        <OnlineDurationBadge
          compact
          lastSeenAt={conversation.lastSeenAt}
          onlineSince={conversation.onlineSince}
          status={conversation.status}
          presence={conversation.presence}
        />
      </>
    )
  }

  return (
    <section className={`inbox-panel ${isCollapsed ? 'is-collapsed' : ''}`} aria-label={t('inboxLabel')}>
      <header className="panel-header">
        <div>
          <span className="section-kicker" >
            <MessageSquare size={14} />
            Inbox
          </span>
          <h1 className="panel-title inbox-brand-title">
            TDuyyMessage
          </h1>
        </div>
        <div className="panel-header-actions">
          {onOpenQrScanner ? (
            <button
              className="icon-button"
              onClick={onOpenQrScanner}
              title={t('scanQrTitle', { defaultValue: 'Quét mã QR tìm người dùng' })}
              type="button"
            >
              <ScanLine size={19} />
            </button>
          ) : null}
          <button
            className="icon-button"
            onClick={() => {
              setIsCreateGroupClosing(false)
              setIsCreateGroupOpen(true)
            }}
            title={t('createGroupTitle')}
            type="button"
          >
            <Plus size={20} />
          </button>
          {onClosePanel ? (
            <button className="icon-button inbox-close-btn" onClick={onClosePanel} title={t('closeList')} type="button">
              <X size={18} />
            </button>
          ) : null}
        </div>
      </header>

      <label className="search-field" data-tour="inbox-search-filter" ref={searchFieldRef}>
        <Search size={18} />
        <input
          ref={searchInputRef}
          aria-controls="global-search-panel"
          aria-expanded={isGlobalSearchOpen}
          aria-label={t('searchConvLabel')}
          onChange={handleQueryChange}
          onFocus={() => {
            if (query.trim().length >= 2) {
              setIsGlobalSearchOpen(true)
            }
          }}
          onKeyDown={(e) => {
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
          }}
          placeholder={t('searchPlaceholder')}
          type="search"
          value={query}
        />
      </label>

      <StoryFeed 
        onCreateClick={() => setShowStoryCreator(true)}
        onStoryClick={(group, allGroups) => {
          setViewingStoryGroup(group)
          setAllStoryGroups(allGroups)
        }}
        pushToast={pushToast}
      />

      {isGlobalSearchOpen ? (
        <section
          aria-label={t('globalSearchTitle')}
          aria-live="polite"
          className="global-search-panel"
          id="global-search-panel"
          ref={globalSearchPanelRef}
        >
          <header>
            <strong>{t('globalSearchHeader')}</strong>
            <button
              aria-label={t('closeBtn')}
              onClick={() => setIsGlobalSearchOpen(false)}
              title={t('closeBtn')}
              type="button"
            >
              <X size={16} />
            </button>
          </header>

          {isSearchingGlobally ? <div className="global-search-state">{t('searchingTxt')}</div> : null}
          {globalSearchError ? (
            <div className="global-search-state is-error">{globalSearchError}</div>
          ) : null}
          {!isSearchingGlobally && !globalSearchError && !hasGlobalResults ? (
            <div className="global-search-state">
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                <SearchX size={24} strokeWidth={1.5} style={{ opacity: 0.5 }} />
                <span>{t('noResults')}</span>
              </div>
            </div>
          ) : null}

          {globalResults?.conversations.length ? (
            <div className="global-search-section">
              <span>{t('tabConversations')}</span>
              {globalResults.conversations.map((conversation, idx) => (
                <button
                  className={activeSearchIndex === idx ? 'is-kbd-active' : ''}
                  key={conversation.id}
                  onClick={() => openConversationFromSearch(conversation.id)}
                  type="button"
                >
                  <AvatarFallback name={getResolvedConversationName(conversation)} src={conversation.avatar} />
                  <span>
                    <strong>
                      <HighlightText query={query} text={getResolvedConversationName(conversation)} />
                    </strong>
                    <small>
                      {conversation.lastMessage ? (
                        <HighlightText query={query} text={translateConversationPreviewText(conversation.lastMessage)} />
                      ) : (
                        conversation.time
                      )}
                    </small>
                  </span>
                  <MessageSquare size={16} />
                </button>
              ))}
            </div>
          ) : null}

          {globalResults?.messages.length ? (
            <div className="global-search-section">
              <span>{t('tabMessages')}</span>
              {globalResults.messages.map((message, idx) => {
                const flatIndex = (globalResults.conversations.length || 0) + idx
                return (
                  <button
                    className={activeSearchIndex === flatIndex ? 'is-kbd-active' : ''}
                    key={message.id}
                    onClick={() => openMessageFromSearch(message.conversationId, message.id)}
                    type="button"
                  >
                    <MessageSquare size={18} />
                    <span>
                      <strong>
                        {message.text ? (
                          <HighlightText query={query} text={message.text} />
                        ) : (
                          t('attachmentMsg')
                        )}
                      </strong>
                      <small>
                        {message.conversationName} - {message.senderName}
                        {message.time ? ` - ${message.time}` : ''}
                      </small>
                    </span>
                  </button>
                )
              })}
            </div>
          ) : null}

          {globalResults?.users.length ? (
            <div className="global-search-section">
              <span>{t('tabUsers')}</span>
              {globalResults.users.map((user, idx) => {
                const flatIndex =
                  (globalResults.conversations.length || 0) +
                  (globalResults.messages.length || 0) +
                  idx
                const subtitle = user.handle ? `@${user.handle}` : user.email || ''
                return (
                  <button
                    className={activeSearchIndex === flatIndex ? 'is-kbd-active' : ''}
                    disabled={user.friendshipStatus === 'blocked'}
                    key={user.id}
                    onClick={() => {
                      void openUserFromSearch(user)
                    }}
                    type="button"
                  >
                    <AvatarFallback name={user.fullName} src={user.avatarUrl} />
                    <span>
                      <strong>
                        <HighlightText query={query} text={user.fullName} />
                      </strong>
                      {subtitle ? (
                        <small>
                          <HighlightText query={query} text={subtitle} />
                        </small>
                      ) : null}
                    </span>
                    <UserRound size={16} />
                  </button>
                )
              })}
            </div>
          ) : null}

          {!isSearchingGlobally && !globalSearchError ? (
            <div className="global-search-e2ee-note">
              {t('globalSearchE2eeHint', {
                defaultValue: 'Tin nhắn mã hóa đầu cuối (E2EE) không được lập chỉ mục tìm kiếm trên máy chủ.',
              })}
            </div>
          ) : null}
        </section>
      ) : null}

      {stripConversations.length > 0 ? (
        <div className="friend-status-strip" aria-label={t('friendStatusLabel')}>
          {stripConversations.map((conversation) => (
            <button
              className={
                conversation.id === activeConversation?.id
                  ? `friend-status-card is-active${conversation.unread ? ' is-unread' : ''}`
                  : `friend-status-card${conversation.unread ? ' is-unread' : ''}`
              }
              key={conversation.id}
              onClick={() =>
                activeFilter === 'archived'
                  ? onRestoreConversation(conversation.id)
                  : onSelectConversation(conversation.id)
              }
              type="button"
            >
              <span className="friend-avatar-frame">
                {renderStripAvatar(conversation)}
              </span>
              <span>{getStripLabel(conversation)}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="quick-filters-wrap" ref={quickFiltersRef}>
        <div className="quick-filters" aria-label={t('quickFiltersLabel')}>
          <button
            className={activeFilter === 'all' ? 'is-active' : ''}
            onClick={() => {
              setIsMoreFiltersOpen(false)
              onFilterChange('all')
            }}
            type="button"
            title={t('filterAll')}
            aria-label={t('filterAll')}
          >
            <Inbox size={18} />
          </button>
          <button
            className={activeFilter === 'unread' ? 'is-active' : ''}
            onClick={() => {
              setIsMoreFiltersOpen(false)
              onFilterChange('unread')
            }}
            type="button"
            title={t('filterUnread')}
            aria-label={t('filterUnread')}
          >
            <MessageCircle size={18} />
            {filterBadgeCounts.unread > 0 ? (
              <span className="quick-filter-badge">{filterBadgeCounts.unread > 99 ? '99+' : filterBadgeCounts.unread}</span>
            ) : null}
          </button>
          <button
            className={activeFilter === 'group' ? 'is-active' : ''}
            onClick={() => {
              setIsMoreFiltersOpen(false)
              onFilterChange('group')
            }}
            type="button"
            title={t('filterGroup')}
            aria-label={t('filterGroup')}
          >
            <Users size={18} />
          </button>
          <button
            aria-expanded={isMoreFiltersOpen}
            aria-haspopup="menu"
            className={
              activeFilter === 'requests' || activeFilter === 'secret' || activeFilter === 'archived' || isMoreFiltersOpen
                ? 'is-active'
                : ''
            }
            onClick={() => setIsMoreFiltersOpen((prev) => !prev)}
            type="button"
            title={
              activeFilter === 'requests'
                ? t('filterWait')
                : activeFilter === 'secret'
                  ? t('filterSecret', { defaultValue: 'Hội thoại bí mật' })
                  : activeFilter === 'archived'
                    ? t('filterArchived')
                    : t('moreFilters', { defaultValue: 'Bộ lọc khác' })
            }
            aria-label={t('moreFilters', { defaultValue: 'Bộ lọc khác' })}
          >
            {activeFilter === 'requests' ? (
              <MessageSquare size={18} />
            ) : activeFilter === 'secret' ? (
              <Lock size={18} />
            ) : activeFilter === 'archived' ? (
              <Archive size={18} />
            ) : (
              <MoreHorizontal size={18} />
            )}
            {filterBadgeCounts.requests > 0 ? (
              <span className="quick-filter-badge">{filterBadgeCounts.requests > 99 ? '99+' : filterBadgeCounts.requests}</span>
            ) : null}
          </button>
        </div>

        {isMoreFiltersOpen ? (
          <div className="quick-filters-menu" role="menu">
            <button
              className={`quick-filters-menu-item${activeFilter === 'requests' ? ' is-active' : ''}`}
              onClick={() => {
                setIsMoreFiltersOpen(false)
                onFilterChange('requests')
              }}
              role="menuitem"
              type="button"
            >
              <MessageSquare size={15} />
              <span className="quick-filters-menu-label">{t('filterWait')}</span>
              {filterBadgeCounts.requests > 0 ? (
                <span className="quick-filters-menu-badge">
                  {filterBadgeCounts.requests > 99 ? '99+' : filterBadgeCounts.requests}
                </span>
              ) : activeFilter === 'requests' ? (
                <Check size={14} className="quick-filters-menu-check" />
              ) : null}
            </button>
            <button
              className={`quick-filters-menu-item${activeFilter === 'secret' ? ' is-active' : ''}`}
              onClick={() => {
                setIsMoreFiltersOpen(false)
                onFilterChange('secret')
              }}
              role="menuitem"
              type="button"
            >
              <Lock size={15} />
              <span className="quick-filters-menu-label">{t('filterSecret', { defaultValue: 'Hội thoại bí mật' })}</span>
              {activeFilter === 'secret' ? <Check size={14} className="quick-filters-menu-check" /> : null}
            </button>
            <button
              className={`quick-filters-menu-item${activeFilter === 'archived' ? ' is-active' : ''}`}
              onClick={() => {
                setIsMoreFiltersOpen(false)
                onFilterChange('archived')
              }}
              role="menuitem"
              type="button"
            >
              <Archive size={15} />
              <span className="quick-filters-menu-label">{t('filterArchived')}</span>
              {activeFilter === 'archived' ? <Check size={14} className="quick-filters-menu-check" /> : null}
            </button>
          </div>
        ) : null}
      </div>

      <div className="conversation-list" data-tour="inbox-conversation-list" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {conversations.length > 0 ? (
          <Virtuoso
            style={{ height: '100%', width: '100%' }}
            data={conversations}
            computeItemKey={(_index, conversation) => conversation.id}
            itemContent={(_index, conversation) => (
              <div style={{ paddingBottom: '10px' }}>
                <button
                  className={
                    conversation.id === activeConversation?.id
                      ? `conversation-row is-active${conversation.unread ? ' is-unread' : ''}`
                      : `conversation-row${conversation.unread ? ' is-unread' : ''}`
                  }
                  key={conversation.id}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    openConversationMenu(conversation.id, event.clientX, event.clientY)
                  }}
                  onClick={() =>
                    activeFilter === 'archived'
                      ? onRestoreConversation(conversation.id)
                      : onSelectConversation(conversation.id)
                  }
                  onMouseDown={(event) => {
                    if (event.button !== 0) {
                      return
                    }

                    startConversationLongPress(conversation.id, event.clientX, event.clientY)
                  }}
                  onMouseLeave={clearLongPressTimer}
                  onMouseUp={clearLongPressTimer}
                  onTouchCancel={clearLongPressTimer}
                  onTouchEnd={clearLongPressTimer}
                  onTouchStart={(event) => {
                    const touch = event.touches[0]

                    if (touch) {
                      startConversationLongPress(conversation.id, touch.clientX, touch.clientY)
                    }
                  }}
                  style={{ '--conversation-accent': conversation.themeColor || conversation.accent } as CSSProperties}
                  type="button"
                >
                  <span className="avatar-wrap">
                    <AvatarFallback name={getResolvedConversationName(conversation)} src={conversation.avatar} />
                    <span className={`presence-dot ${conversation.presence}`} />
                    <OnlineDurationBadge
                      compact
                      lastSeenAt={conversation.lastSeenAt}
                      onlineSince={conversation.onlineSince}
                      status={conversation.status}
                      presence={conversation.presence}
                    />
                  </span>
                  <span className="conversation-copy">
                    <span className="conversation-topline">
                      <span style={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0, flex: '1 1 auto', fontSize: 'inherit', color: 'inherit' }}>
                        {conversation.type === 'secret' ? (
                          <Lock
                            size={13}
                            aria-label={t('secretChatBadge', { defaultValue: 'Hội thoại bí mật' })}
                            className="conversation-secret-icon"
                            style={{ flexShrink: 0 }}
                          />
                        ) : null}
                        <strong>{getResolvedConversationName(conversation)}</strong>
                        {conversation.muted ? <BellOff size={14} aria-label={t('mutedAria')} className="conversation-muted-icon" style={{ flexShrink: 0 }} /> : null}
                      </span>
                    </span>
                    <span className="conversation-preview">{getConversationPreview(conversation)}</span>
                  </span>
                  <span className="conversation-meta">
                    {activeFilter !== 'archived' ? (
                      <span className="conversation-time">
                        {formatConversationLastTime(
                          conversation,
                          (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en') ? 'en-US' : 'vi-VN',
                        )}
                      </span>
                    ) : null}
                    {activeFilter === 'archived' ? (
                      <span className="restore-chip">
                        <ArchiveRestore size={14} />
                        <span>{t('restoreBtn')}</span>
                      </span>
                    ) : null}
                    {conversation.pinned ? <Pin size={14} aria-label={t('pinnedAria')} /> : null}
                    {conversation.unread > 0 && activeFilter !== 'archived' ? (
                      <span className="conversation-unread-badge">
                        {conversation.unread > 99 ? '99+' : conversation.unread}
                      </span>
                    ) : null}
                    {conversation.lastMessageByMe && conversation.lastMessageType !== 'system' ? (
                      messagesByConversation?.[conversation.id]?.at(-1)?.state === 'seen' ? (
                        <AvatarFallback
                          className="conversation-seen-avatar"
                          name={getResolvedConversationName(conversation)}
                          src={conversation.avatar}
                        />
                      ) : (
                        <Check size={14} className="conversation-sent-icon" />
                      )
                    ) : null}
                  </span>
                </button>
              </div>
            )}
          />
        ) : (
          <div key={activeFilter} className="empty-state ui-tab-pane-enter">
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
              <MessageSquareOff size={32} strokeWidth={1.5} />
              <span>{t('noMatchingConv')}</span>
            </div>
          </div>
        )}
      </div>

      {conversationMenu ? (() => {
        const targetConversation = conversations.find(c => c.id === conversationMenu.conversationId)
        return (
          <div
            className="conversation-context-menu"
            onClick={(event) => event.stopPropagation()}
            style={{ left: conversationMenu.x, top: conversationMenu.y }}
          >
            {activeFilter !== 'archived' ? (
              <>
                <button
                  onClick={() => {
                    if (targetConversation) {
                      onTogglePinConversation(targetConversation.id, !targetConversation.pinned)
                      setConversationMenu(null)
                    }
                  }}
                  type="button"
                >
                  <Pin size={16} />
                  <span>{targetConversation?.pinned ? t('unpinBtn') : t('pinBtn')}</span>
                </button>
                {onToggleMuteConversation && targetConversation ? (
                  <button
                    onClick={() => {
                      onToggleMuteConversation(targetConversation.id)
                      setConversationMenu(null)
                    }}
                    type="button"
                  >
                    {targetConversation.muted ? <Bell size={16} /> : <BellOff size={16} />}
                    <span>{targetConversation.muted ? t('unmuteBtn') : t('muteBtn')}</span>
                  </button>
                ) : null}
                {onToggleMarkUnread && targetConversation ? (
                  <button
                    onClick={() => {
                      onToggleMarkUnread(targetConversation.id)
                      setConversationMenu(null)
                    }}
                    type="button"
                  >
                    {targetConversation.unread > 0 ? <MailOpen size={16} /> : <Mail size={16} />}
                    <span>
                      {targetConversation.unread > 0
                        ? t('markAsReadBtn', { defaultValue: 'Đánh dấu đã đọc' })
                        : t('markAsUnreadBtn', { defaultValue: 'Đánh dấu chưa đọc' })}
                    </span>
                  </button>
                ) : null}
                {onArchiveConversation && targetConversation ? (
                  <button
                    onClick={() => {
                      onArchiveConversation(targetConversation.id)
                      setConversationMenu(null)
                    }}
                    type="button"
                  >
                    <Archive size={16} />
                    <span>{t('archiveBtn')}</span>
                  </button>
                ) : null}
              </>
            ) : (
              <button
                onClick={() => {
                  onRestoreConversation(conversationMenu.conversationId)
                  setConversationMenu(null)
                }}
                type="button"
              >
                <ArchiveRestore size={16} />
                <span>{t('restoreBtn')}</span>
              </button>
            )}
            <button
              className="is-danger"
              onClick={() => handleDeleteConversation(conversationMenu.conversationId)}
              type="button"
            >
              <Trash2 size={16} />
              <span>{t('deleteBtn')}</span>
            </button>
          </div>
        )
      })() : null}

      <CreateGroupModal
        friends={friends}
        isClosing={isCreateGroupClosing}
        isCreating={Boolean(isCreatingGroup)}
        isOpen={isCreateGroupOpen}
        onClose={closeCreateGroup}
        onSubmit={async (payload) => {
          await onCreateGroup(payload)
          closeCreateGroup()
        }}
      />

      {onResizeStart && !isCompact && (
        <div 
          className="inbox-resizer" 
          onMouseDown={onResizeStart}
        />
      )}
      {showStoryCreator && (
        <Suspense fallback={null}>
          <StoryCreatorModal 
            onClose={handleCloseStoryCreator}
            onSuccess={handleCloseStoryCreator}
            pushToast={pushToast || (() => {}) } isClosing={isStoryCreatorClosing}
          />
        </Suspense>
      )}

      {viewingStoryGroup && (
        <Suspense fallback={null}>
          <StoryViewerOverlay
            initialGroup={viewingStoryGroup}
            allGroups={allStoryGroups}
            onClose={handleCloseStoryViewer}
            isClosing={isStoryViewerClosing}
            pushToast={pushToast}
            onStoryDeleted={(deletedStoryId) => {
              setAllStoryGroups(prev =>
                prev.map(g => ({
                  ...g,
                  items: g.items.filter(it => it.id !== deletedStoryId),
                })).filter(g => g.items.length > 0)
              )
            }}
          />
        </Suspense>
      )}
    </section>
  )
}
