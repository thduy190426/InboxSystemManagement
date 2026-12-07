import { useTranslation } from 'react-i18next'
import type { FormEvent } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookUser,
  CalendarDays,
  Check,
  Clock,
  Ghost,
  IdCard,
  Inbox,
  MapPin,
  MessageCircle,
  Phone,
  Search,
  SearchX,
  SlidersHorizontal,
  User,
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
  fetchFriends,
  fetchIncomingRequests,
  fetchSuggestions,
  searchUsers,
  sendFriendRequest,
  unfriend,
} from '../../services/api/contactApi'
import { getRealtimeSocket } from '../../services/realtime/realtime'
import type { CallType, ContactUser } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { ConfirmDialog, type ConfirmDialogState } from '../ui/ConfirmDialog'
import { MutualFriendsBadge } from '../ui/MutualFriendsBadge'
import { MutualFriendsModal, clearMutualFriendsCache } from '../ui/MutualFriendsModal'

type ContactsPanelProps = {
  contactToOpen?: ContactUser | null
  onAccepted: (conversationId: string) => void
  onCallContact?: (user: ContactUser, type: CallType) => Promise<void> | void
  onMessage: (user: ContactUser) => Promise<void> | void
  onProfileOpened?: () => void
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

function formatProfileDate(value?: string | null) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date)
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

export function ContactProfile({ user, isClosing, onClose, onCallContact, onOpenMutualModal, onViewFullProfile }: ContactProfileProps) {
  const { t } = useTranslation('panels')
  const safePresence = ['online', 'away', 'busy'].includes(user.presence) ? user.presence : 'offline'
  const presenceLabel =
    safePresence === 'online' ? t('presenceOnline')
    : safePresence === 'away' ? t('presenceAway')
    : safePresence === 'busy' ? t('presenceBusy')
    : t('presenceOffline')
  const presenceClass = `cp-presence--${safePresence}`

  return (
    <div
      className={`cp-backdrop${isClosing ? ' cp-backdrop--exiting' : ''}`}
      role="presentation"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <section aria-modal="true" className="cp-dialog" role="dialog">
        <div className="cp-hero">
          <button className="cp-close-btn" onClick={onClose} title={t("close", { defaultValue: "Đóng" })} type="button">
            <X size={16} />
          </button>
          <div className="cp-avatar-wrap">
            <AvatarFallback className="cp-avatar" name={user.fullName} src={user.avatarUrl} />
            <span className={`cp-presence-dot ${presenceClass}`} />
          </div>
          <div className="cp-hero-text">
            <strong>{user.nickname || user.fullName}</strong>
            {user.nickname && <span className="cp-full-name">{user.fullName}</span>}
            {user.handle && <span className="cp-handle">@{user.handle}</span>}
            <span className={`cp-presence-label ${presenceClass}`}>{presenceLabel}</span>
          </div>
        </div>

        <div className="cp-info-list">
          {user.showPhone !== false && (
            <div className="cp-info-row">
              <span className="cp-info-icon"><Phone size={14} /></span>
              <div className="cp-info-text">
                <small>{t('phoneLabel')}</small>
                <span>{user.phone || t('genderUnset')}</span>
              </div>
            </div>
          )}
          {user.showStatusMessage !== false && (
            <div className="cp-info-row">
              <span className="cp-info-icon"><User size={14} /></span>
              <div className="cp-info-text">
                <small>{t('statusMsgLabel')}</small>
                <span>{user.statusMessage || t('statusMsgUnset')}</span>
              </div>
            </div>
          )}
          {user.showAddress !== false && (
            <div className="cp-info-row">
              <span className="cp-info-icon"><MapPin size={14} /></span>
              <div className="cp-info-text">
                <small>{t('addressLabel')}</small>
                <span>{user.address || t('genderUnset')}</span>
              </div>
            </div>
          )}
          {user.showGender !== false && (
            <div className="cp-info-row">
              <span className="cp-info-icon"><User size={14} /></span>
              <div className="cp-info-text">
                <small>{t('genderLabel')}</small>
                <span>{getGenderLabel(user.gender, t)}</span>
              </div>
            </div>
          )}
          {user.showBirthDate !== false && (
            <div className="cp-info-row">
              <span className="cp-info-icon"><CalendarDays size={14} /></span>
              <div className="cp-info-text">
                <small>{t('birthDateLabel')}</small>
                <span>{formatProfileDate(user.birthDate) || t('genderUnset')}</span>
              </div>
            </div>
          )}
          <div className="cp-info-row">
            <span className="cp-info-icon"><Clock size={14} /></span>
            <div className="cp-info-text">
              <small>Tham gia</small>
              <span>{formatProfileDate(user.createdAt) || '—'}</span>
            </div>
          </div>
          <div className="cp-info-row">
            <span className="cp-info-icon"><Clock size={14} /></span>
            <div className="cp-info-text">
              <small>{t('friendSinceLabel')}</small>
              <span>{formatProfileDate(user.contactCreatedAt) || t('notFriendsYet')}</span>
            </div>
          </div>
          {Boolean(user.mutualCount && user.mutualCount > 0) && (
            <div className="cp-info-row">
              <span className="cp-info-icon"><Users size={14} /></span>
              <div className="cp-info-text">
                <small>{t('mutualFriends', { defaultValue: 'Bạn chung' })}</small>
                <MutualFriendsBadge
                  mutualCount={user.mutualCount}
                  mutualPreviews={user.mutualPreviews}
                  targetUserId={user.id}
                  targetName={user.fullName}
                  onOpenModal={onOpenMutualModal}
                />
              </div>
            </div>
          )}
        </div>

        {user.showBio !== false && (
          <div className="cp-bio">
            <small>{t('bioLabel')}</small>
            <p>{user.bio || t('bioEmpty')}</p>
          </div>
        )}

        {(onViewFullProfile || onCallContact) && (
          <div style={{ padding: '0 20px 20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {onCallContact && user.friendshipStatus !== 'blocked' && (
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  className="cp-btn cp-btn--ghost"
                  onClick={() => {
                    onClose()
                    void onCallContact(user, 'audio')
                  }}
                  style={{ flex: 1, justifyContent: 'center', gap: '6px', padding: '9px 12px', borderRadius: '10px' }}
                  type="button"
                >
                  <Phone size={14} />
                  <span>{t('callAudioBtn')}</span>
                </button>
                <button
                  className="cp-btn cp-btn--ghost"
                  onClick={() => {
                    onClose()
                    void onCallContact(user, 'video')
                  }}
                  style={{ flex: 1, justifyContent: 'center', gap: '6px', padding: '9px 12px', borderRadius: '10px' }}
                  type="button"
                >
                  <Video size={14} />
                  <span>{t('callVideoBtn')}</span>
                </button>
              </div>
            )}
            {onViewFullProfile && (
              <button
                className="cp-btn cp-btn--primary"
                onClick={() => onViewFullProfile(user)}
                style={{ width: '100%', justifyContent: 'center', gap: '8px', padding: '10px 16px', borderRadius: '12px' }}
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
  onCallContact?: (user: ContactUser, type: CallType) => void
  action: React.ReactNode
  onOpenMutualModal?: (targetUserId: string, targetName: string) => void
}

function ContactCard({ user, busyId, onProfile, onMessage, onCallContact, action, onOpenMutualModal }: ContactCardProps) {
  const { t } = useTranslation('panels')
  const safePresence = ['online', 'away', 'busy'].includes(user.presence) ? user.presence : 'offline'
  const isFriend = user.friendshipStatus === 'accepted'

  return (
    <article className="cp-card">
      <div className="cp-card-main">
        <div
          className="cp-card-avatar-wrap"
          onClick={() => onProfile(user)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onProfile(user) }}
          role="button"
          tabIndex={0}
          title={t('profileBtn')}
        >
          <AvatarFallback name={user.fullName} src={user.avatarUrl} />
          <span className={`cp-presence-dot cp-presence--${safePresence}`} />
        </div>
        <div className="cp-card-info">
          <div className="cp-card-title-row">
            <strong
              className="cp-card-name"
              onClick={() => onProfile(user)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onProfile(user) }}
              role="button"
              tabIndex={0}
              title={user.fullName}
            >
              {user.nickname || user.fullName}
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
            targetName={user.fullName}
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
        <button className="cp-btn cp-btn--ghost cp-btn--sm" onClick={() => onProfile(user)} type="button">
          <IdCard size={14} />
          <span>{t('profileBtn')}</span>
        </button>
        <button
          className={`cp-btn cp-btn--sm ${isFriend ? 'cp-btn--primary' : 'cp-btn--ghost'}`}
          disabled={busyId === `message:${user.id}` || user.friendshipStatus === 'blocked'}
          onClick={() => onMessage(user)}
          type="button"
        >
          <MessageCircle size={14} />
          <span>{busyId === `message:${user.id}` ? t('messageBusy') : t('messageBtn')}</span>
        </button>
        {onCallContact && isFriend && user.friendshipStatus !== 'blocked' ? (
          <>
            <button
              className="cp-btn cp-btn--ghost cp-btn--sm"
              onClick={() => onCallContact(user, 'audio')}
              title={t('callAudioBtn')}
              type="button"
            >
              <Phone size={14} />
            </button>
            <button
              className="cp-btn cp-btn--ghost cp-btn--sm"
              onClick={() => onCallContact(user, 'video')}
              title={t('callVideoBtn')}
              type="button"
            >
              <Video size={14} />
            </button>
          </>
        ) : null}
        {action}
      </div>
    </article>
  )
}

type SectionProps = {
  icon: React.ReactNode
  title: string
  count: number
  emptyIcon: React.ReactNode
  emptyText: string
  children: React.ReactNode
}

function ContactSection({ icon, title, count, emptyIcon, emptyText, children }: SectionProps) {
  return (
    <section className="cp-section">
      <div className="cp-section-header">
        <span className="cp-section-icon">{icon}</span>
        <h2>{title}</h2>
        <span className="cp-section-count">{count}</span>
      </div>
      <div className="cp-section-body">
        {count > 0 ? children : (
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
  contactToOpen = null,
  onAccepted,
  onCallContact,
  onMessage,
  onProfileOpened,
  onViewFullProfile,
  pushToast,
}: ContactsPanelProps) {
  const { t } = useTranslation('panels')
  const [activeTab, setActiveTab] = useState<'friends' | 'requests' | 'suggestions'>('friends')
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'recent'>('all')
  const [sortOrder, setSortOrder] = useState<'default' | 'az' | 'za'>('default')
  const [query, setQuery] = useState(readContactsQuery)
  const [results, setResults] = useState<ContactUser[]>([])
  const [friends, setFriends] = useState<ContactUser[]>([])
  const [requests, setRequests] = useState<ContactUser[]>([])
  const [suggestions, setSuggestions] = useState<ContactUser[]>([])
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

  const onlineCount = useMemo(() => {
    return friends.filter((f) => f.presence === 'online').length
  }, [friends])

  const recentCount = useMemo(() => {
    return friends.filter((f) => ['online', 'away', 'busy'].includes(f.presence)).length
  }, [friends])

  const filteredFriends = useMemo(() => {
    let list = friends.slice()
    const q = query.trim().toLowerCase()
    if (q) {
      list = list.filter((friend) =>
        (friend.fullName?.toLowerCase().includes(q)) ||
        (friend.handle?.toLowerCase().includes(q)) ||
        (friend.email?.toLowerCase().includes(q)) ||
        (friend.phone?.toLowerCase().includes(q))
      )
    }

    if (statusFilter === 'online') {
      list = list.filter((f) => f.presence === 'online')
    } else if (statusFilter === 'recent') {
      list = list.filter((f) => ['online', 'away', 'busy'].includes(f.presence))
    }

    if (sortOrder === 'az') {
      list.sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'vi', { sensitivity: 'base' }))
    } else if (sortOrder === 'za') {
      list.sort((a, b) => (b.fullName || '').localeCompare(a.fullName || '', 'vi', { sensitivity: 'base' }))
    }

    return list
  }, [friends, query, statusFilter, sortOrder])

  const filteredSuggestions = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return suggestions
    return suggestions.filter((user) =>
      (user.fullName?.toLowerCase().includes(q)) ||
      (user.handle?.toLowerCase().includes(q)) ||
      (user.email?.toLowerCase().includes(q)) ||
      (user.phone?.toLowerCase().includes(q))
    )
  }, [suggestions, query])

  const filteredRequests = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return requests
    return requests.filter((req) =>
      (req.fullName?.toLowerCase().includes(q)) ||
      (req.handle?.toLowerCase().includes(q)) ||
      (req.email?.toLowerCase().includes(q)) ||
      (req.phone?.toLowerCase().includes(q))
    )
  }, [requests, query])

  function handleViewFullProfile(user: ContactUser) {
    setSelectedUser(null)
    onViewFullProfile?.(user)
  }

  function openMutualModal(userId: string, name: string) {
    setMutualModalUser({ id: userId, name })
  }

  useEffect(() => { queryRef.current = query }, [query])

  async function loadDirectory() {
    const [nextFriends, nextRequests, nextSuggestions] = await Promise.all([
      fetchFriends(), fetchIncomingRequests(), fetchSuggestions(),
    ])
    setFriends(nextFriends)
    setRequests(nextRequests)
    setSuggestions(nextSuggestions)
  }

  async function loadDirectoryAndCurrentSearch() {
    await loadDirectory()
    const keyword = queryRef.current.trim()
    if (keyword.length >= 2) {
      const users = await searchUsers(keyword)
      setResults(users)
    }
  }

  useEffect(() => {
    loadDirectoryAndCurrentSearch().catch((err) => {
      pushToast(err instanceof Error ? err.message : t('contactsLoadErr'), 'error')
    })
  }, [])

  useEffect(() => {
    function handleLocationChange() {
      const nextQuery = readContactsQuery()
      setQuery(nextQuery)
      queryRef.current = nextQuery
      if (nextQuery.length >= 2) {
        setIsLoading(true)
        setMessage('')
        searchUsers(nextQuery)
          .then(setResults)
          .catch((err) => pushToast(err instanceof Error ? err.message : t('searchErr'), 'error'))
          .finally(() => setIsLoading(false))
        return
      }
      setResults([])
      setMessage('')
    }
    window.addEventListener('popstate', handleLocationChange)
    return () => window.removeEventListener('popstate', handleLocationChange)
  }, [pushToast])

  useEffect(() => {
    const socket = getRealtimeSocket()
    if (!socket) return
    function handleRealtimeContactsChanged() {
      clearMutualFriendsCache()
      loadDirectoryAndCurrentSearch().catch(() => undefined)
    }
    socket.on('contacts:changed', handleRealtimeContactsChanged)
    socket.on('presence:changed', handleRealtimeContactsChanged)
    return () => {
      socket.off('contacts:changed', handleRealtimeContactsChanged)
      socket.off('presence:changed', handleRealtimeContactsChanged)
    }
  }, [])

  useEffect(() => {
    if (!contactToOpen) return
    const allKnownUsers = [...friends, ...requests, ...suggestions, ...results]
    const latestUser = allKnownUsers.find((u) => {
      if (contactToOpen.contactId && u.contactId === contactToOpen.contactId) return true
      return u.id === contactToOpen.id || u.userId === contactToOpen.userId
    }) ?? contactToOpen
    openContactProfile(latestUser)
    onProfileOpened?.()
  }, [contactToOpen, friends, onProfileOpened, requests, results, suggestions])

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const keyword = query.trim()
    if (keyword.length < 2) { setResults([]); setMessage(t('minSearchLen')); return }
    try {
      setIsLoading(true)
      setMessage('')
      updateContactsQuery(keyword)
      setResults(await searchUsers(keyword))
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('searchUserErr'), 'error')
    } finally {
      setIsLoading(false)
    }
  }

  function handleQueryChange(value: string) {
    setQuery(value)
    if (!value.trim()) { updateContactsQuery(''); setResults([]); setMessage('') }
  }

  async function handleSendRequest(user: ContactUser) {
    const isCancelling = user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing' && Boolean(user.contactId)
    const isAccepting = user.friendshipStatus === 'pending' && user.requestDirection === 'incoming' && Boolean(user.contactId)
    
    if (user.friendshipStatus === 'pending' && !user.contactId) {
      pushToast(t('syncErr'), 'error')
      await loadDirectoryAndCurrentSearch()
      return
    }

    const actionKey = isCancelling ? `cancel:${user.contactId}` : isAccepting ? `accept:${user.contactId}` : `send:${user.id}`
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

  async function handleAcceptRequest(request: ContactUser) {
    if (!request.contactId) return
    try {
      setBusyId(request.id)
      const res = await acceptFriendRequest(request.contactId)
      await loadDirectoryAndCurrentSearch()
      onAccepted(res.conversationId)
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('reqAcceptErr'), 'error')
    } finally { setBusyId('') }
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
    } finally { setBusyId('') }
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
    } finally { setBusyId('') }
  }

  async function handleMessageUser(user: ContactUser) {
    try {
      setBusyId(`message:${user.id}`)
      await onMessage(user)
      closeContactProfile()
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('openChatErr'), 'error')
    } finally { setBusyId('') }
  }

  async function handleConfirmDialog() {
    if (!confirmDialog || isConfirming) return
    try {
      setIsConfirming(true)
      await confirmDialog.onConfirm()
      setConfirmDialog(null)
    } finally { setIsConfirming(false) }
  }

  function confirmUnfriend(friend: ContactUser) {
    setConfirmDialog({
      title: t('unfriendConfirmTitle'),
      description: t('unfriendConfirmDesc', { defaultValue: `Bạn sẽ hủy kết bạn với {{name}}. Hai bạn cần gửi lại lời mời nếu muốn kết bạn tiếp.`, name: friend.nickname || friend.fullName }),
      confirmLabel: t('unfriendConfirmBtn'),
      tone: 'danger',
      onConfirm: () => handleUnfriend(friend),
    })
  }

  function openContactProfile(user: ContactUser) {
    setIsProfileClosing(false)
    setSelectedUser(user)
  }

  function closeContactProfile() {
    setIsProfileClosing(true)
    window.setTimeout(() => { setSelectedUser(null); setIsProfileClosing(false) }, 140)
  }

  return (
    <section className="cp-page" aria-labelledby="contacts-title">
      <header className="cp-page-header">
        <div className="cp-page-kicker">
          <BookUser size={12} />
          {t('contactsTitle')}
        </div>
        <h1 id="contacts-title">{t('contactsHeader')}</h1>
      </header>

      <div className="cp-tabs-bar" role="tablist">
        <button
          className={`cp-tab-btn ${activeTab === 'friends' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('friends')}
          role="tab"
          aria-selected={activeTab === 'friends'}
          type="button"
        >
          <Users size={16} />
          <span>{t('tabFriends', { defaultValue: 'Tất cả bạn bè' })}</span>
          <span className="cp-tab-badge">{friends.length}</span>
        </button>

        <button
          className={`cp-tab-btn ${activeTab === 'requests' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('requests')}
          role="tab"
          aria-selected={activeTab === 'requests'}
          type="button"
        >
          <Inbox size={16} />
          <span>{t('tabRequests', { defaultValue: 'Lời mời kết bạn' })}</span>
          {requests.length > 0 && (
            <span className="cp-tab-badge cp-tab-badge--highlight">{requests.length}</span>
          )}
        </button>

        <button
          className={`cp-tab-btn ${activeTab === 'suggestions' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('suggestions')}
          role="tab"
          aria-selected={activeTab === 'suggestions'}
          type="button"
        >
          <UserPlus size={16} />
          <span>{t('tabSuggestions', { defaultValue: 'Gợi ý' })}</span>
          <span className="cp-tab-badge">{suggestions.length}</span>
        </button>
      </div>

      <div className="cp-toolbar">
        <form className="cp-search" onSubmit={handleSearch}>
          <span className="cp-search-icon"><Search size={16} /></span>
          <input
            className="cp-search-input"
            onChange={(e) => handleQueryChange(e.target.value)}
            placeholder={
              activeTab === 'friends'
                ? t('searchPlaceholderFriends', { defaultValue: 'Tìm nhanh trong bạn bè hoặc tìm toàn hệ thống...' })
                : activeTab === 'requests'
                ? t('searchPlaceholderRequests', { defaultValue: 'Tìm trong danh sách lời mời...' })
                : activeTab === 'suggestions'
                ? t('searchPlaceholderSuggestions', { defaultValue: 'Tìm trong danh sách gợi ý...' })
                : t('searchPlaceholderContact', { defaultValue: 'Tìm theo tên hoặc số điện thoại...' })
            }
            value={query}
            aria-label={t('searchAriaLabel', { defaultValue: 'Tìm kiếm danh bạ' })}
          />
          {query.trim().length > 0 && (
            <button
              className="cp-btn cp-btn--ghost cp-btn--sm"
              onClick={() => handleQueryChange('')}
              type="button"
              title={t('clearSearchBtn', { defaultValue: 'Xóa tìm kiếm' })}
              aria-label={t('clearSearchBtn', { defaultValue: 'Xóa tìm kiếm' })}
            >
              <X size={14} />
            </button>
          )}
          <button
            className="cp-btn cp-btn--primary cp-btn--sm"
            disabled={isLoading || query.trim().length < 2}
            type="submit"
            title={t('searchGlobalBtn', { defaultValue: 'Tìm kiếm toàn hệ thống' })}
            aria-label={t('searchGlobalBtn', { defaultValue: 'Tìm kiếm toàn hệ thống' })}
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

      <div className="cp-tab-pane">
        {results.length > 0 && (
          <ContactSection
            icon={<Search size={15} />}
            title={`${t('searchResultsSection')} (${results.length})`}
            count={results.length}
            emptyIcon={<SearchX size={28} strokeWidth={1.5} />}
            emptyText={t('noSearchResults')}
          >
            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 16px 8px' }}>
              <button
                className="cp-btn cp-btn--ghost cp-btn--sm"
                onClick={() => { setResults([]); updateContactsQuery(''); }}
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
                  onOpenMutualModal={openMutualModal}
                  action={
                    <button
                      className={`cp-btn cp-btn--sm ${user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing' ? 'cp-btn--ghost' : 'cp-btn--primary'}`}
                      disabled={busyId === user.id || user.friendshipStatus === 'accepted'}
                      onClick={() => handleSendRequest(user)}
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
            emptyIcon={<Users size={28} strokeWidth={1.5} />}
            emptyText={query || statusFilter !== 'all' ? t('noFilteredFriends', { defaultValue: 'Không tìm thấy bạn bè phù hợp!' }) : t('noFriends')}
          >
            <div className="cp-cards-grid">
              {filteredFriends.map((friend) => (
                <ContactCard
                  key={friend.id}
                  user={friend}
                  busyId={busyId}
                  onProfile={openContactProfile}
                  onMessage={handleMessageUser}
                  onCallContact={onCallContact ? (u, type) => void onCallContact(u, type) : undefined}
                  action={
                    <button
                      className="cp-btn cp-btn--danger cp-btn--sm"
                      disabled={busyId === friend.id}
                      onClick={() => confirmUnfriend(friend)}
                      type="button"
                    >
                      <UserMinus size={14} />
                      <span>{busyId === friend.id ? t('processingBtn') : t('unfriendAction')}</span>
                    </button>
                  }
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
            emptyIcon={<Ghost size={28} strokeWidth={1.5} />}
            emptyText={t('noFriendRequests')}
          >
            <div className="cp-cards-grid">
              {filteredRequests.map((request) => (
                <article className="cp-card" key={request.id}>
                  <div className="cp-card-main">
                    <div
                      className="cp-card-avatar-wrap"
                      onClick={() => openContactProfile(request)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') openContactProfile(request) }}
                      role="button"
                      tabIndex={0}
                      title={t('profileBtn')}
                    >
                      <AvatarFallback name={request.fullName} src={request.avatarUrl} />
                    </div>
                    <div className="cp-card-info">
                      <div className="cp-card-title-row">
                        <strong
                          className="cp-card-name"
                          onClick={() => openContactProfile(request)}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') openContactProfile(request) }}
                          role="button"
                          tabIndex={0}
                          title={request.fullName}
                        >
                          {request.fullName}
                        </strong>
                        <span className="cp-card-badge">{getGenderLabel(request.gender, t)}</span>
                      </div>
                      <MutualFriendsBadge
                        mutualCount={request.mutualCount}
                        mutualPreviews={request.mutualPreviews}
                        targetUserId={request.id}
                        targetName={request.fullName}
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
              ))}
            </div>
          </ContactSection>
        )}

        {activeTab === 'suggestions' && (
          <ContactSection
            icon={<UserPlus size={15} />}
            title={t('suggestionsSection')}
            count={filteredSuggestions.length}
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
                      className={`cp-btn cp-btn--sm ${user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing' ? 'cp-btn--ghost' : 'cp-btn--primary'}`}
                      disabled={busyId === user.id || user.friendshipStatus === 'accepted'}
                      onClick={() => handleSendRequest(user)}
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

    </section>
  )
}
