import { useTranslation } from 'react-i18next'
import type { FormEvent } from 'react'
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import {
  Ban,
  BookUser,
  Check,
  Clock,
  EyeOff,
  Ghost,
  IdCard,
  Inbox,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Phone,
  QrCode,
  ScanLine,
  Search,
  SearchX,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  User,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react'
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
import type { CallType, ContactUser } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import type { AuthUser } from '../../services/api/authApi'
import type { UserQrModalMode } from '../modals/UserQrModal'
const UserQrModal = lazy(() => import('../modals/UserQrModal').then((m) => ({ default: m.UserQrModal })))
import { ConfirmDialog, type ConfirmDialogState } from '../ui/ConfirmDialog'
import { MutualFriendsBadge } from '../ui/MutualFriendsBadge'
import { MutualFriendsModal, clearMutualFriendsCache } from '../ui/MutualFriendsModal'

type ContactsTab = 'friends' | 'requests' | 'sent' | 'suggestions' | 'blocked'

type ContactsPanelProps = {
  currentUser?: AuthUser | null
  contactToOpen?: ContactUser | null
  restrictedUsers?: ContactUser[]
  onAccepted: (conversationId: string) => void
  onCallContact?: (user: ContactUser, type: CallType) => Promise<void> | void
  onMessage: (user: ContactUser) => Promise<boolean | void> | void
  onStartSecretChat?: (user: ContactUser) => Promise<boolean | void> | void
  onProfileOpened?: () => void
  onToggleRestricted?: (targetId: string) => Promise<void> | void
  onViewFullProfile?: (user: ContactUser) => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
}

function getActionLabel(user: ContactUser, t: any) {
  if (user.friendshipStatus === 'accepted') return t('statusFriend')
  if (user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing') return t('statusCancelReq')
  if (user.friendshipStatus === 'pending' && user.requestDirection === 'incoming') return t('statusAcceptReq')
  return t('statusAddFriend')
}

function getGenderLabel(gender: string | null | undefined, t: any) {
  if (gender === 'male') return t('genderM', { defaultValue: 'Nam' })
  if (gender === 'female') return t('genderF')
  if (gender === 'other') return t('genderO')
  if (gender === 'prefer_not_to_say') return t('genderHidden')
  return t('genderUnset')
}

function formatProfileDate(value?: string | null, locale = 'vi-VN') {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

function getPrimaryContactName(user: Pick<ContactUser, 'displayName' | 'fullName'>) {
  return user.displayName || user.fullName
}

function getContactDisplayTitle(user: Pick<ContactUser, 'nickname' | 'displayName' | 'fullName'>) {
  return user.nickname || user.displayName || user.fullName
}

function readContactsQuery() {
  return new URLSearchParams(window.location.search).get('q')?.trim() ?? ''
}

function updateContactsQuery(query: string) {
  if (window.location.pathname !== '/contacts') return
  const trimmedQuery = query.trim()
  const nextUrl = trimmedQuery ? `/contacts?q=${encodeURIComponent(trimmedQuery)}` : '/contacts'
  if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
    window.history.replaceState(null, '', nextUrl)
  }
}

type ContactProfileProps = {
  user: ContactUser
  isClosing: boolean
  onClose: () => void
  onCallContact?: (user: ContactUser, type: CallType) => Promise<void> | void
  onOpenMutualModal?: (targetUserId: string, targetName: string) => void
  onViewFullProfile?: (user: ContactUser) => void
}

export function ContactProfile({
  user,
  isClosing,
  onClose,
  onCallContact,
  onOpenMutualModal,
  onViewFullProfile,
}: ContactProfileProps) {
  const { t, i18n } = useTranslation('panels')
  const locale = i18n.language?.startsWith('en') ? 'en-US' : 'vi-VN'
  const safePresence = ['online', 'away', 'busy'].includes(user.presence) ? user.presence : 'offline'
  const primaryName = getPrimaryContactName(user)
  const heroTitle = getContactDisplayTitle(user)
  const presenceLabel =
    safePresence === 'online'
      ? t('presenceOnline')
      : safePresence === 'away'
      ? t('presenceAway')
      : safePresence === 'busy'
      ? t('presenceBusy')
      : t('presenceOffline')
  const presenceClass = `cp-presence--${safePresence}`

  const safeStatusMessage = user.showStatusMessage !== false ? user.statusMessage?.trim() : ''
  const safePhone = user.showPhone !== false ? user.phone?.trim() : ''
  const safeBio = user.showBio !== false ? user.bio?.trim() : ''
  const friendSinceDate =
    user.friendshipStatus === 'accepted' ? formatProfileDate(user.contactCreatedAt, locale) : null
  const joinedDate = formatProfileDate(user.createdAt, locale)
  const hasMutualFriends = Boolean(user.mutualCount && user.mutualCount > 0)
  const hasInfoCards = Boolean(
    safeStatusMessage || safePhone || friendSinceDate || joinedDate || hasMutualFriends,
  )

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return (
    <div
      className={`cp-backdrop${isClosing ? ' cp-backdrop--exiting' : ''}`}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <section
        aria-labelledby="cp-dialog-title"
        aria-modal="true"
        className="cp-dialog"
        role="dialog"
      >
        <div className="cp-hero">
          <button
            aria-label={t('closeBtn', { defaultValue: 'Đóng' })}
            className="cp-close-btn"
            onClick={onClose}
            title={t('closeBtn', { defaultValue: 'Đóng' })}
            type="button"
          >
            <X size={16} />
          </button>
          <div className="cp-avatar-wrap">
            <AvatarFallback className="cp-avatar" name={heroTitle} src={user.avatarUrl} />
            <span className={`cp-presence-dot ${presenceClass}`} />
          </div>
          <div className="cp-hero-text">
            <strong id="cp-dialog-title">{heroTitle}</strong>
            {user.nickname ? (
              <span className="cp-full-name">{primaryName}</span>
            ) : user.displayName && user.displayName !== user.fullName ? (
              <span className="cp-full-name">{user.fullName}</span>
            ) : null}
            {user.handle && <span className="cp-handle">@{user.handle}</span>}
            <span className={`cp-presence-label ${presenceClass}`}>{presenceLabel}</span>
          </div>
        </div>

        {hasInfoCards && (
          <div className="cp-info-list">
            {safeStatusMessage && (
              <div className="cp-info-row">
                <span className="cp-info-icon"><User size={14} /></span>
                <div className="cp-info-text">
                  <small>{t('statusMsgLabel')}</small>
                  <span>{safeStatusMessage}</span>
                </div>
              </div>
            )}
            {safePhone && (
              <div className="cp-info-row">
                <span className="cp-info-icon"><Phone size={14} /></span>
                <div className="cp-info-text">
                  <small>{t('phoneLabel')}</small>
                  <span>{safePhone}</span>
                </div>
              </div>
            )}
            {friendSinceDate ? (
              <div className="cp-info-row">
                <span className="cp-info-icon"><Clock size={14} /></span>
                <div className="cp-info-text">
                  <small>{t('friendSinceLabel')}</small>
                  <span>{friendSinceDate}</span>
                </div>
              </div>
            ) : joinedDate ? (
              <div className="cp-info-row">
                <span className="cp-info-icon"><Clock size={14} /></span>
                <div className="cp-info-text">
                  <small>{t('joinedLabel', { defaultValue: 'Tham gia' })}</small>
                  <span>{joinedDate}</span>
                </div>
              </div>
            ) : null}
            {hasMutualFriends && (
              <div className="cp-info-row">
                <span className="cp-info-icon"><Users size={14} /></span>
                <div className="cp-info-text">
                  <small>{t('mutualFriends', { defaultValue: 'Bạn chung' })}</small>
                  <MutualFriendsBadge
                    mutualCount={user.mutualCount}
                    mutualPreviews={user.mutualPreviews}
                    targetUserId={user.id}
                    targetName={primaryName}
                    onOpenModal={onOpenMutualModal}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {safeBio && (
          <div className="cp-bio">
            <small>{t('bioLabel')}</small>
            <p>{safeBio}</p>
          </div>
        )}

        {(onViewFullProfile || onCallContact) && (
          <div className="cp-actions">
            {onCallContact && user.friendshipStatus === 'accepted' && (
              <div className="cp-call-actions">
                <button
                  className="cp-btn cp-btn--ghost cp-action-btn"
                  onClick={() => {
                    onClose()
                    void onCallContact(user, 'audio')
                  }}
                  type="button"
                >
                  <Phone size={15} />
                  <span>{t('callAudioBtn')}</span>
                </button>
                <button
                  className="cp-btn cp-btn--ghost cp-action-btn"
                  onClick={() => {
                    onClose()
                    void onCallContact(user, 'video')
                  }}
                  type="button"
                >
                  <Video size={15} />
                  <span>{t('callVideoBtn')}</span>
                </button>
              </div>
            )}
            {onViewFullProfile && (
              <button
                className="cp-btn cp-btn--primary cp-profile-btn"
                onClick={() => onViewFullProfile(user)}
                type="button"
              >
                <User size={15} />
                <span>{t('viewFullProfile', { defaultValue: 'Xem trang cá nhân đầy đủ' })}</span>
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  )
}

type ContactCardProps = {
  user: ContactUser
  busyId: string
  onProfile: (user: ContactUser) => void
  onMessage: (user: ContactUser) => void
  onStartSecretChat?: (user: ContactUser) => void
  onCallContact?: (user: ContactUser, type: CallType) => void
  onUnfriend?: (user: ContactUser) => void
  action?: React.ReactNode
  onOpenMutualModal?: (targetUserId: string, targetName: string) => void
}

function ContactCard({
  user,
  busyId,
  onProfile,
  onMessage,
  onStartSecretChat,
  onCallContact,
  onUnfriend,
  action,
  onOpenMutualModal,
}: ContactCardProps) {
  const { t } = useTranslation('panels')
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const safePresence = ['online', 'away', 'busy'].includes(user.presence) ? user.presence : 'offline'
  const isFriend = user.friendshipStatus === 'accepted'
  const isBlocked = user.friendshipStatus === 'blocked'
  const primaryName = getPrimaryContactName(user)
  const displayTitle = getContactDisplayTitle(user)

  const hasOverflowActions = Boolean(
    (onStartSecretChat && !isBlocked) ||
    (onCallContact && isFriend && !isBlocked) ||
    onUnfriend,
  )

  useEffect(() => {
    if (!isMenuOpen) return
    function handleOutsideClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false)
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setIsMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    window.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [isMenuOpen])

  return (
    <article className={`cp-card${isMenuOpen ? ' is-menu-open' : ''}`}>
      <div className="cp-card-main">
        <div
          aria-label={`${t('profileBtn')}: ${displayTitle}`}
          className="cp-card-avatar-wrap"
          onClick={() => onProfile(user)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onProfile(user)
            }
          }}
          role="button"
          tabIndex={0}
          title={t('profileBtn')}
        >
          <AvatarFallback name={displayTitle} src={user.avatarUrl} />
          <span className={`cp-presence-dot cp-presence--${safePresence}`} />
        </div>
        <div className="cp-card-info">
          <div className="cp-card-title-row">
            <strong
              className="cp-card-name"
              onClick={() => onProfile(user)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onProfile(user)
                }
              }}
              role="button"
              tabIndex={0}
              title={displayTitle}
            >
              {displayTitle}
            </strong>
            <span className="cp-card-badge">{getGenderLabel(user.gender, t)}</span>
          </div>

          {safePresence === 'online' && (
            <div className="cp-card-status-text cp-card-status-text--online">
              <span className="cp-status-dot cp-status-dot--online" />
              <span>{t('filterOnline', { defaultValue: 'Đang online' })}</span>
            </div>
          )}

          <MutualFriendsBadge
            mutualCount={user.mutualCount}
            mutualPreviews={user.mutualPreviews}
            targetUserId={user.id}
            targetName={primaryName}
            onOpenModal={onOpenMutualModal}
          />

          <small className="cp-card-bio" title={user.address || user.bio || t('addressEmptyCompact')}>
            {user.address ? (
              <>
                <MapPin size={12} className="cp-card-bio-icon" />
                <span>{user.address}</span>
              </>
            ) : (
              <span>{user.bio || t('addressEmptyCompact')}</span>
            )}
          </small>
        </div>
      </div>

      <div className="cp-card-actions">
        {!action && (
          <button
            className="cp-btn cp-btn--ghost cp-btn--sm"
            onClick={() => onProfile(user)}
            title={t('profileBtn')}
            type="button"
          >
            <IdCard size={14} />
            <span>{t('profileBtn')}</span>
          </button>
        )}

        <button
          className={`cp-btn cp-btn--sm ${isFriend ? 'cp-btn--primary' : 'cp-btn--ghost'}`}
          disabled={busyId === `message:${user.id}` || isBlocked}
          onClick={() => onMessage(user)}
          title={t('messageBtn')}
          type="button"
        >
          <MessageCircle size={14} />
          <span>{busyId === `message:${user.id}` ? t('messageBusy') : t('messageBtn')}</span>
        </button>

        {action}

        {hasOverflowActions && (
          <div className="cp-more-wrap" ref={menuRef}>
            <button
              aria-expanded={isMenuOpen}
              aria-haspopup="menu"
              aria-label={`${t('moreActionsBtn', { defaultValue: 'Tùy chọn khác' })}: ${displayTitle}`}
              className={`cp-btn cp-btn--ghost cp-btn--sm cp-btn--icon${isMenuOpen ? ' is-open' : ''}`}
              onClick={() => setIsMenuOpen((open) => !open)}
              title={t('moreActionsBtn', { defaultValue: 'Tùy chọn khác' })}
              type="button"
            >
              <MoreHorizontal size={17} />
            </button>

            {isMenuOpen && (
              <div className="cp-more-menu" role="menu">
                {Boolean(action) && (
                  <button
                    className="cp-more-item"
                    onClick={() => {
                      setIsMenuOpen(false)
                      onProfile(user)
                    }}
                    role="menuitem"
                    type="button"
                  >
                    <IdCard size={14} />
                    <span>{t('profileBtn')}</span>
                  </button>
                )}

                {onStartSecretChat && !isBlocked && (
                  <button
                    className="cp-more-item"
                    disabled={busyId === `secret:${user.id}`}
                    onClick={() => {
                      setIsMenuOpen(false)
                      onStartSecretChat(user)
                    }}
                    role="menuitem"
                    type="button"
                  >
                    <Lock size={14} />
                    <span>{t('secretChatStartBtn', { defaultValue: 'Trò chuyện bí mật (E2EE)' })}</span>
                  </button>
                )}

                {onCallContact && isFriend && !isBlocked && (
                  <>
                    <button
                      className="cp-more-item"
                      onClick={() => {
                        setIsMenuOpen(false)
                        onCallContact(user, 'audio')
                      }}
                      role="menuitem"
                      type="button"
                    >
                      <Phone size={14} />
                      <span>{t('callAudioBtn')}</span>
                    </button>
                    <button
                      className="cp-more-item"
                      onClick={() => {
                        setIsMenuOpen(false)
                        onCallContact(user, 'video')
                      }}
                      role="menuitem"
                      type="button"
                    >
                      <Video size={14} />
                      <span>{t('callVideoBtn')}</span>
                    </button>
                  </>
                )}

                {onUnfriend && (
                  <button
                    className="cp-more-item cp-more-item--danger"
                    disabled={busyId === user.id}
                    onClick={() => {
                      setIsMenuOpen(false)
                      onUnfriend(user)
                    }}
                    role="menuitem"
                    type="button"
                  >
                    <UserMinus size={14} />
                    <span>{busyId === user.id ? t('processingBtn') : t('unfriendAction')}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

type SectionProps = {
  icon: React.ReactNode
  title: string
  count: number
  isLoading?: boolean
  loadingText?: string
  emptyIcon: React.ReactNode
  emptyText: string
  children: React.ReactNode
}

function ContactSection({
  icon,
  title,
  count,
  isLoading = false,
  loadingText,
  emptyIcon,
  emptyText,
  children,
}: SectionProps) {
  return (
    <section className="cp-section">
      <div className="cp-section-header">
        <span className="cp-section-icon">{icon}</span>
        <h2>{title}</h2>
        <span className="cp-section-count">{count}</span>
      </div>
      <div className="cp-section-body">
        {isLoading && count === 0 ? (
          <div className="cp-empty">
            <Loader2 size={24} className="mf-spinner" />
            <span>{loadingText || '...'}</span>
          </div>
        ) : count > 0 ? (
          children
        ) : (
          <div className="cp-empty">
            <span className="cp-empty-icon">{emptyIcon}</span>
            <span>{emptyText}</span>
          </div>
        )}
      </div>
    </section>
  )
}

export function ContactsPanel({
  currentUser = null,
  contactToOpen = null,
  restrictedUsers = [],
  onAccepted,
  onCallContact,
  onMessage,
  onStartSecretChat,
  onProfileOpened,
  onToggleRestricted,
  onViewFullProfile,
  pushToast,
}: ContactsPanelProps) {
  const { t, i18n } = useTranslation('panels')
  const [activeTab, setActiveTab] = useState<ContactsTab>('friends')
  const [qrModalMode, setQrModalMode] = useState<UserQrModalMode | null>(null)
  const [hasOpenedQrModal, setHasOpenedQrModal] = useState(false)
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'recent'>('all')
  const [sortOrder, setSortOrder] = useState<'default' | 'az' | 'za'>('default')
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

  const onlineCount = useMemo(() => {
    return friends.filter((f) => f.presence === 'online').length
  }, [friends])

  const recentCount = useMemo(() => {
    return friends.filter((f) => ['online', 'away', 'busy'].includes(f.presence)).length
  }, [friends])

  const matchesQuery = (user: ContactUser, q: string) =>
    (user.nickname?.toLowerCase().includes(q)) ||
    (user.displayName?.toLowerCase().includes(q)) ||
    (user.fullName?.toLowerCase().includes(q)) ||
    (user.handle?.toLowerCase().includes(q)) ||
    (user.email?.toLowerCase().includes(q)) ||
    (user.phone?.toLowerCase().includes(q))

  const filteredFriends = useMemo(() => {
    let list = friends.slice()
    const q = deferredQuery.trim().toLowerCase()
    if (q) {
      list = list.filter((friend) => matchesQuery(friend, q))
    }

    if (statusFilter === 'online') {
      list = list.filter((f) => f.presence === 'online')
    } else if (statusFilter === 'recent') {
      list = list.filter((f) => ['online', 'away', 'busy'].includes(f.presence))
    }

    if (sortOrder === 'az') {
      list.sort((a, b) =>
        getContactDisplayTitle(a).localeCompare(getContactDisplayTitle(b), sortLocale, {
          sensitivity: 'base',
        }),
      )
    } else if (sortOrder === 'za') {
      list.sort((a, b) =>
        getContactDisplayTitle(b).localeCompare(getContactDisplayTitle(a), sortLocale, {
          sensitivity: 'base',
        }),
      )
    }

    return list
  }, [friends, deferredQuery, statusFilter, sortOrder, sortLocale])

  const filteredSuggestions = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    if (!q) return suggestions
    return suggestions.filter((user) => matchesQuery(user, q))
  }, [suggestions, deferredQuery])

  const filteredRequests = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    if (!q) return requests
    return requests.filter((req) => matchesQuery(req, q))
  }, [requests, deferredQuery])

  const filteredSentRequests = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    if (!q) return sentRequests
    return sentRequests.filter((req) => matchesQuery(req, q))
  }, [sentRequests, deferredQuery])

  const filteredBlockedUsers = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    if (!q) return blockedUsers
    return blockedUsers.filter((user) => matchesQuery(user, q))
  }, [blockedUsers, deferredQuery])

  const filteredRestrictedUsers = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    if (!q) return restrictedUsers
    return restrictedUsers.filter((user) => matchesQuery(user, q))
  }, [restrictedUsers, deferredQuery])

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

  const totalBlockedCount = blockedUsers.length + restrictedUsers.length

  return (
    <section className="cp-page" aria-labelledby="contacts-title">
      <header className="cp-page-header cp-page-header-row">
        <div>
          <div className="cp-page-kicker">
            <BookUser size={12} />
            {t('contactsTitle')}
          </div>
          <h1 id="contacts-title">{t('contactsHeader')}</h1>
        </div>
        <div className="cp-qr-actions">
          <button
            className="cp-btn cp-btn--secondary cp-btn--sm"
            onClick={() => setQrModalMode('scan')}
            type="button"
          >
            <ScanLine size={15} />
            <span>{t('qrScanBtn', { defaultValue: 'Quét mã QR' })}</span>
          </button>
          <button
            className="cp-btn cp-btn--ghost cp-btn--sm"
            onClick={() => setQrModalMode('my-qr')}
            type="button"
          >
            <QrCode size={15} />
            <span>{t('qrMyBtn', { defaultValue: 'QR của tôi' })}</span>
          </button>
        </div>
      </header>

      <div className="cp-tabs-bar" role="tablist">
        <button
          aria-controls="cp-tabpanel"
          aria-selected={activeTab === 'friends'}
          className={`cp-tab-btn ${activeTab === 'friends' ? 'is-active' : ''}`}
          id="cp-tab-friends"
          onClick={() => setActiveTab('friends')}
          onKeyDown={(e) => handleTabKeyDown(e, 'friends')}
          role="tab"
          tabIndex={activeTab === 'friends' ? 0 : -1}
          type="button"
        >
          <Users size={16} />
          <span>{t('tabFriends', { defaultValue: 'Tất cả bạn bè' })}</span>
          <span className="cp-tab-badge">{friends.length}</span>
        </button>

        <button
          aria-controls="cp-tabpanel"
          aria-selected={activeTab === 'requests'}
          className={`cp-tab-btn ${activeTab === 'requests' ? 'is-active' : ''}`}
          id="cp-tab-requests"
          onClick={() => setActiveTab('requests')}
          onKeyDown={(e) => handleTabKeyDown(e, 'requests')}
          role="tab"
          tabIndex={activeTab === 'requests' ? 0 : -1}
          type="button"
        >
          <Inbox size={16} />
          <span>{t('tabRequests', { defaultValue: 'Lời mời kết bạn' })}</span>
          {requests.length > 0 && (
            <span className="cp-tab-badge cp-tab-badge--highlight">{requests.length}</span>
          )}
        </button>

        <button
          aria-controls="cp-tabpanel"
          aria-selected={activeTab === 'sent'}
          className={`cp-tab-btn ${activeTab === 'sent' ? 'is-active' : ''}`}
          id="cp-tab-sent"
          onClick={() => setActiveTab('sent')}
          onKeyDown={(e) => handleTabKeyDown(e, 'sent')}
          role="tab"
          tabIndex={activeTab === 'sent' ? 0 : -1}
          type="button"
        >
          <Send size={16} />
          <span>{t('tabSentRequests', { defaultValue: 'Đã gửi' })}</span>
          {sentRequests.length > 0 && (
            <span className="cp-tab-badge">{sentRequests.length}</span>
          )}
        </button>

        <button
          aria-controls="cp-tabpanel"
          aria-selected={activeTab === 'suggestions'}
          className={`cp-tab-btn ${activeTab === 'suggestions' ? 'is-active' : ''}`}
          id="cp-tab-suggestions"
          onClick={() => setActiveTab('suggestions')}
          onKeyDown={(e) => handleTabKeyDown(e, 'suggestions')}
          role="tab"
          tabIndex={activeTab === 'suggestions' ? 0 : -1}
          type="button"
        >
          <UserPlus size={16} />
          <span>{t('tabSuggestions', { defaultValue: 'Gợi ý' })}</span>
          <span className="cp-tab-badge">{suggestions.length}</span>
        </button>

        <button
          aria-controls="cp-tabpanel"
          aria-selected={activeTab === 'blocked'}
          className={`cp-tab-btn ${activeTab === 'blocked' ? 'is-active' : ''}`}
          id="cp-tab-blocked"
          onClick={() => setActiveTab('blocked')}
          onKeyDown={(e) => handleTabKeyDown(e, 'blocked')}
          role="tab"
          tabIndex={activeTab === 'blocked' ? 0 : -1}
          type="button"
        >
          <Ban size={16} />
          <span>{t('tabBlocked', { defaultValue: 'Đã chặn' })}</span>
          {totalBlockedCount > 0 && (
            <span className="cp-tab-badge">{totalBlockedCount}</span>
          )}
        </button>
      </div>

      <div className="cp-toolbar">
        <form className="cp-search" onSubmit={handleSearch}>
          <span className="cp-search-icon"><Search size={16} /></span>
          <input
            aria-label={t('searchAriaLabel', { defaultValue: 'Tìm kiếm danh bạ' })}
            className="cp-search-input"
            onChange={(e) => handleQueryChange(e.target.value)}
            placeholder={
              activeTab === 'friends'
                ? t('searchPlaceholderFriends', { defaultValue: 'Tìm nhanh trong bạn bè hoặc tìm toàn hệ thống...' })
                : activeTab === 'requests'
                ? t('searchPlaceholderRequests', { defaultValue: 'Tìm trong danh sách lời mời...' })
                : activeTab === 'sent'
                ? t('searchPlaceholderSent', { defaultValue: 'Tìm trong lời mời đã gửi...' })
                : activeTab === 'blocked'
                ? t('searchPlaceholderBlocked', { defaultValue: 'Tìm trong danh sách đã chặn...' })
                : activeTab === 'suggestions'
                ? t('searchPlaceholderSuggestions', { defaultValue: 'Tìm trong danh sách gợi ý...' })
                : t('searchPlaceholderContact', { defaultValue: 'Tìm theo tên hoặc số điện thoại...' })
            }
            value={query}
          />
          {query.trim().length > 0 && (
            <button
              aria-label={t('clearSearchBtn', { defaultValue: 'Xóa tìm kiếm' })}
              className="cp-btn cp-btn--ghost cp-btn--sm"
              onClick={() => handleQueryChange('')}
              title={t('clearSearchBtn', { defaultValue: 'Xóa tìm kiếm' })}
              type="button"
            >
              <X size={14} />
            </button>
          )}
          <button
            aria-label={t('searchGlobalBtn', { defaultValue: 'Tìm kiếm toàn hệ thống' })}
            className="cp-btn cp-btn--primary cp-btn--sm"
            disabled={isLoading || query.trim().length < 2}
            title={t('searchGlobalBtn', { defaultValue: 'Tìm kiếm toàn hệ thống' })}
            type="submit"
          >
            {isLoading ? t('searchingBtn') : t('searchGlobalBtn', { defaultValue: 'Tìm kiếm toàn hệ thống' })}
          </button>
        </form>

        {message && <p className="cp-search-hint">{message}</p>}

        {activeTab === 'friends' && (
          <div className="cp-toolbar-actions">
            <div className="cp-filter-chips">
              <button
                className={`cp-filter-chip ${statusFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setStatusFilter('all')}
                type="button"
              >
                {t('filterAll', { defaultValue: 'Tất cả' })} ({friends.length})
              </button>
              <button
                className={`cp-filter-chip ${statusFilter === 'online' ? 'is-active' : ''}`}
                onClick={() => setStatusFilter('online')}
                type="button"
              >
                <span className="cp-status-dot cp-status-dot--online" />
                {t('filterOnline', { defaultValue: 'Đang online' })} ({onlineCount})
              </button>
              <button
                className={`cp-filter-chip ${statusFilter === 'recent' ? 'is-active' : ''}`}
                onClick={() => setStatusFilter('recent')}
                type="button"
              >
                <span className="cp-status-dot cp-status-dot--recent" />
                {t('filterRecent', { defaultValue: 'Hoạt động gần đây' })} ({recentCount})
              </button>
            </div>

            <div className="cp-sort-container">
              <SlidersHorizontal size={14} className="cp-sort-icon" />
              <label htmlFor="cp-sort-select" className="cp-sort-label">{t('sortLabel', { defaultValue: 'Sắp xếp:' })}</label>
              <select
                id="cp-sort-select"
                className="cp-sort-select"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as 'default' | 'az' | 'za')}
              >
                <option value="default">{t('sortDefault', { defaultValue: 'Mặc định' })}</option>
                <option value="az">{t('sortAZ', { defaultValue: 'Tên A → Z' })}</option>
                <option value="za">{t('sortZA', { defaultValue: 'Tên Z → A' })}</option>
              </select>
            </div>
          </div>
        )}
      </div>

      <div
        key={activeTab}
        aria-labelledby={`cp-tab-${activeTab}`}
        className="cp-tab-pane ui-tab-pane-enter"
        id="cp-tabpanel"
        role="tabpanel"
      >
        {results.length > 0 && (
          <ContactSection
            icon={<Search size={15} />}
            title={t('searchResultsSection')}
            count={results.length}
            emptyIcon={<SearchX size={28} strokeWidth={1.5} />}
            emptyText={t('noSearchResults')}
          >
            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 16px 8px' }}>
              <button
                className="cp-btn cp-btn--ghost cp-btn--sm"
                onClick={() => handleQueryChange('')}
                type="button"
              >
                <X size={14} />
                {t('clearSearchBtn', { defaultValue: 'Xóa kết quả tìm kiếm' })}
              </button>
            </div>
            <div className="cp-cards-grid">
              {results.map((user) => (
                <ContactCard
                  key={user.id}
                  user={user}
                  busyId={busyId}
                  onProfile={openContactProfile}
                  onMessage={handleMessageUser}
                  onStartSecretChat={onStartSecretChat ? handleStartSecretChatUser : undefined}
                  onOpenMutualModal={openMutualModal}
                  action={
                    <button
                      className={`cp-btn cp-btn--sm ${user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing' ? 'cp-btn--danger' : 'cp-btn--primary'}`}
                      disabled={busyId === user.id || user.friendshipStatus === 'accepted'}
                      onClick={() => handleSendRequest(user)}
                      title={getActionLabel(user, t)}
                      type="button"
                    >
                      {user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing' ? <X size={14} /> : <UserPlus size={14} />}
                      <span>{busyId === user.id ? t('processingBtn') : getActionLabel(user, t)}</span>
                    </button>
                  }
                />
              ))}
            </div>
          </ContactSection>
        )}

        {activeTab === 'friends' && (
          <ContactSection
            icon={<Users size={15} />}
            title={t('friendsSection')}
            count={filteredFriends.length}
            isLoading={isDirectoryLoading}
            loadingText={t('loadingDirectory', { defaultValue: 'Đang tải danh bạ...' })}
            emptyIcon={<Users size={28} strokeWidth={1.5} />}
            emptyText={
              query || statusFilter !== 'all'
                ? t('noFilteredFriends', { defaultValue: 'Không tìm thấy bạn bè phù hợp!' })
                : t('noFriends')
            }
          >
            <div className="cp-cards-grid">
              {filteredFriends.map((friend) => (
                <ContactCard
                  key={friend.id}
                  user={friend}
                  busyId={busyId}
                  onProfile={openContactProfile}
                  onMessage={handleMessageUser}
                  onStartSecretChat={onStartSecretChat ? handleStartSecretChatUser : undefined}
                  onCallContact={onCallContact ? (u, type) => void onCallContact(u, type) : undefined}
                  onUnfriend={confirmUnfriend}
                  onOpenMutualModal={openMutualModal}
                />
              ))}
            </div>
          </ContactSection>
        )}

        {activeTab === 'requests' && (
          <ContactSection
            icon={<Inbox size={15} />}
            title={t('friendRequestsSection')}
            count={filteredRequests.length}
            isLoading={isDirectoryLoading}
            loadingText={t('loadingDirectory', { defaultValue: 'Đang tải danh bạ...' })}
            emptyIcon={<Ghost size={28} strokeWidth={1.5} />}
            emptyText={t('noFriendRequests')}
          >
            <div className="cp-cards-grid">
              {filteredRequests.map((request) => {
                const requestDisplayName = getPrimaryContactName(request)
                return (
                <article className="cp-card" key={request.id}>
                  <div className="cp-card-main">
                    <div
                      aria-label={`${t('profileBtn')}: ${requestDisplayName}`}
                      className="cp-card-avatar-wrap"
                      onClick={() => openContactProfile(request)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          openContactProfile(request)
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      title={t('profileBtn')}
                    >
                      <AvatarFallback name={requestDisplayName} src={request.avatarUrl} />
                    </div>
                    <div className="cp-card-info">
                      <div className="cp-card-title-row">
                        <strong
                          className="cp-card-name"
                          onClick={() => openContactProfile(request)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              openContactProfile(request)
                            }
                          }}
                          role="button"
                          tabIndex={0}
                          title={requestDisplayName}
                        >
                          {requestDisplayName}
                        </strong>
                        <span className="cp-card-badge">{getGenderLabel(request.gender, t)}</span>
                      </div>
                      <MutualFriendsBadge
                        mutualCount={request.mutualCount}
                        mutualPreviews={request.mutualPreviews}
                        targetUserId={request.id}
                        targetName={requestDisplayName}
                        onOpenModal={openMutualModal}
                      />
                      <small className="cp-card-bio" title={request.address || t('addressEmptyCompact')}>
                        {request.address ? (
                          <>
                            <MapPin size={12} className="cp-card-bio-icon" />
                            <span>{request.address}</span>
                          </>
                        ) : (
                          <span>{t('addressEmptyCompact')}</span>
                        )}
                      </small>
                    </div>
                  </div>
                  <div className="cp-card-actions">
                    <button className="cp-btn cp-btn--ghost cp-btn--sm" onClick={() => openContactProfile(request)} type="button">
                      <IdCard size={14} />
                      <span>{t('profileBtn')}</span>
                    </button>
                    <button className="cp-btn cp-btn--primary cp-btn--sm" disabled={busyId === request.id} onClick={() => handleAcceptRequest(request)} type="button">
                      <Check size={14} />
                      <span>{busyId === request.id ? t('processingBtn') : t('statusAcceptReq')}</span>
                    </button>
                    <button className="cp-btn cp-btn--danger cp-btn--sm" disabled={busyId === request.id} onClick={() => handleDeclineRequest(request)} type="button">
                      <X size={14} />
                      <span>{t('rejectBtn')}</span>
                    </button>
                  </div>
                </article>
                )
              })}
            </div>
          </ContactSection>
        )}

        {activeTab === 'sent' && (
          <ContactSection
            icon={<Send size={15} />}
            title={t('sentRequestsSection', { defaultValue: 'Lời mời đã gửi' })}
            count={filteredSentRequests.length}
            isLoading={isDirectoryLoading}
            loadingText={t('loadingDirectory', { defaultValue: 'Đang tải danh bạ...' })}
            emptyIcon={<Send size={28} strokeWidth={1.5} />}
            emptyText={t('noSentRequests', { defaultValue: 'Bạn chưa gửi lời mời kết bạn nào đang chờ.' })}
          >
            <div className="cp-cards-grid">
              {filteredSentRequests.map((reqUser) => (
                <ContactCard
                  key={reqUser.id}
                  user={reqUser}
                  busyId={busyId}
                  onProfile={openContactProfile}
                  onMessage={handleMessageUser}
                  onOpenMutualModal={openMutualModal}
                  action={
                    <button
                      className="cp-btn cp-btn--danger cp-btn--sm"
                      disabled={busyId === reqUser.id}
                      onClick={() => handleCancelOutgoingRequest(reqUser)}
                      title={t('statusCancelReq')}
                      type="button"
                    >
                      <X size={14} />
                      <span>{busyId === reqUser.id ? t('processingBtn') : t('statusCancelReq')}</span>
                    </button>
                  }
                />
              ))}
            </div>
          </ContactSection>
        )}

        {activeTab === 'suggestions' && (
          <ContactSection
            icon={<UserPlus size={15} />}
            title={t('suggestionsSection')}
            count={filteredSuggestions.length}
            isLoading={isDirectoryLoading}
            loadingText={t('loadingDirectory', { defaultValue: 'Đang tải danh bạ...' })}
            emptyIcon={<UserPlus size={28} strokeWidth={1.5} />}
            emptyText={t('noSuggestions')}
          >
            <div className="cp-cards-grid">
              {filteredSuggestions.map((user) => (
                <ContactCard
                  key={user.id}
                  user={user}
                  busyId={busyId}
                  onProfile={openContactProfile}
                  onMessage={handleMessageUser}
                  onOpenMutualModal={openMutualModal}
                  action={
                    <button
                      className={`cp-btn cp-btn--sm ${user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing' ? 'cp-btn--danger' : 'cp-btn--primary'}`}
                      disabled={busyId === user.id || user.friendshipStatus === 'accepted'}
                      onClick={() => handleSendRequest(user)}
                      title={getActionLabel(user, t)}
                      type="button"
                    >
                      {user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing' ? <X size={14} /> : <UserPlus size={14} />}
                      <span>{busyId === user.id ? t('processingBtn') : getActionLabel(user, t)}</span>
                    </button>
                  }
                />
              ))}
            </div>
          </ContactSection>
        )}

        {activeTab === 'blocked' && (
          <div className="cp-blocked-stack">
            <ContactSection
              icon={<Ban size={15} />}
              title={t('blockedSection', { defaultValue: 'Người dùng đã chặn' })}
              count={filteredBlockedUsers.length}
              isLoading={isDirectoryLoading}
              loadingText={t('loadingDirectory', { defaultValue: 'Đang tải danh bạ...' })}
              emptyIcon={<ShieldCheck size={28} strokeWidth={1.5} />}
              emptyText={t('noBlockedUsers', { defaultValue: 'Bạn chưa chặn người dùng nào.' })}
            >
              <div className="cp-cards-grid">
                {filteredBlockedUsers.map((blocked) => {
                  const blockedName = getPrimaryContactName(blocked)
                  return (
                  <article className="cp-card" key={blocked.id}>
                    <div className="cp-card-main">
                      <div className="cp-card-avatar-wrap">
                        <AvatarFallback name={blockedName} src={blocked.avatarUrl} />
                      </div>
                      <div className="cp-card-info">
                        <div className="cp-card-title-row">
                          <strong className="cp-card-name">{blockedName}</strong>
                        </div>
                        {blocked.handle && <small className="cp-card-bio">@{blocked.handle}</small>}
                      </div>
                    </div>
                    <div className="cp-card-actions">
                      <button
                        className="cp-btn cp-btn--primary cp-btn--sm"
                        disabled={busyId === blocked.id}
                        onClick={() => confirmUnblockUser(blocked)}
                        type="button"
                      >
                        <UserCheck size={14} />
                        <span>{busyId === blocked.id ? t('processingBtn') : t('unblockBtn', { defaultValue: 'Bỏ chặn' })}</span>
                      </button>
                    </div>
                  </article>
                  )
                })}
              </div>
            </ContactSection>

            {restrictedUsers.length > 0 && onToggleRestricted && (
              <ContactSection
                icon={<EyeOff size={15} />}
                title={t('restrictedAccTitle', { defaultValue: 'Tài khoản đã hạn chế' })}
                count={filteredRestrictedUsers.length}
                emptyIcon={<ShieldCheck size={28} strokeWidth={1.5} />}
                emptyText={t('noRestrictedAcc', { defaultValue: 'Không có tài khoản bị hạn chế.' })}
              >
                <div className="cp-cards-grid">
                  {filteredRestrictedUsers.map((restricted) => {
                    const restrictedName = getContactDisplayTitle(restricted)
                    return (
                    <article className="cp-card" key={restricted.id}>
                      <div className="cp-card-main">
                        <div className="cp-card-avatar-wrap">
                          <AvatarFallback name={restrictedName} src={restricted.avatarUrl} />
                        </div>
                        <div className="cp-card-info">
                          <div className="cp-card-title-row">
                            <strong className="cp-card-name">{restrictedName}</strong>
                          </div>
                          {restricted.handle && <small className="cp-card-bio">@{restricted.handle}</small>}
                        </div>
                      </div>
                      <div className="cp-card-actions">
                        <button
                          className="cp-btn cp-btn--ghost cp-btn--sm"
                          onClick={() => {
                            void onToggleRestricted(restricted.contactId || restricted.id)
                          }}
                          type="button"
                        >
                          <ShieldCheck size={14} />
                          <span>{t('unrestrictBtn', { defaultValue: 'Bỏ hạn chế' })}</span>
                        </button>
                      </div>
                    </article>
                    )
                  })}
                </div>
              </ContactSection>
            )}
          </div>
        )}
      </div>

      {selectedUser && (
        <ContactProfile
          user={selectedUser}
          isClosing={isProfileClosing}
          onClose={closeContactProfile}
          onCallContact={onCallContact}
          onOpenMutualModal={openMutualModal}
          onViewFullProfile={handleViewFullProfile}
        />
      )}

      {mutualModalUser && (
        <MutualFriendsModal
          targetUserId={mutualModalUser.id}
          targetName={mutualModalUser.name}
          isOpen={Boolean(mutualModalUser)}
          onClose={() => setMutualModalUser(null)}
          onMessage={handleMessageUser}
          onProfile={openContactProfile}
        />
      )}

      <ConfirmDialog
        dialog={confirmDialog}
        isWorking={isConfirming}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={() => void handleConfirmDialog()}
      />

      {(qrModalMode || hasOpenedQrModal) && (
        <Suspense fallback={null}>
          <UserQrModal
            currentUser={currentUser}
            initialMode={qrModalMode || 'scan'}
            isOpen={Boolean(qrModalMode)}
            onClose={() => setQrModalMode(null)}
            onFriendUpdated={() => void loadDirectory()}
            onOpenProfile={(user) => handleViewFullProfile(user as ContactUser)}
            onSendMessage={(user) => void handleMessageUser(user as ContactUser)}
            pushToast={pushToast}
            targetUser={currentUser}
          />
        </Suspense>
      )}
    </section>
  )
}
