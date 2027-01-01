import '../../styles/core/shell-and-inbox.css'
import '../../styles/core/contacts-notifications-chat.css'
import '../../styles/core/calls-detail-responsive.css'
import '../../styles/core/mobile-sheet-and-admin-base.css'
import '../../styles/core/settings-contacts-notifications-v2.css'
import '../../styles/core/chat-polls-e2ee-themes.css'
import '../../styles/core/accounts-and-profile.css'
import '../../styles/core/sidebar-redesign.css'
import '../../styles/core/inbox-redesign.css'
import '../../styles/core/composer-redesign.css'
import '../../styles/core/chat-header-redesign.css'
import '../../styles/core/chat-messages-redesign.css'
import '../../styles/core/text-file-preview.css'
import '../../styles/story.css'
import { lazy, Suspense, useEffect, useState } from 'react'
import {
  getSystemThemeStorageKey,
  normalizeThemeHexColor,
  readSystemThemeColor,
  SYSTEM_THEME_COLOR_EVENT,
} from '../../utils/systemThemeColor'
import {
  ArrowUpRight,
  FilterX,
  Lock,
  Menu,
  MessageSquare,
  QrCode,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import type { ContactUser } from '../../types'
import { useChatAppController } from '../../hooks/chat/useChatAppController'
import { buildProfileSlug, matchesProfileSlug } from '../../utils/profileSlug'
import { isPrivilegedAdminRole } from '../../services/core/appRoutes'
import { createLazyLoader, registerAppViewPreloader } from '../../services/core/lazyRouteLoader'
const MutualFriendsModal = lazy(() => import('../ui/MutualFriendsModal').then(m => ({ default: m.MutualFriendsModal })))
import {
  AdminSkeleton,
  CallsSkeleton,
  ContactsSkeleton,
  NotificationsSkeleton,
  ProfileSkeleton,
  SearchSkeleton,
  SettingsSkeleton,
} from '../ui/PageSkeletons'
const adminPageLoader = createLazyLoader(() => import('./AdminPage').then(m => ({ default: m.AdminPage })))
const AdminPage = adminPageLoader.Component
const CallOverlay = lazy(() => import('../media/CallOverlay').then(m => ({ default: m.CallOverlay })))
import { ChatPanel } from '../panels/ChatPanel'
const FloatingChatHeads = lazy(() => import('../chat/FloatingChatHeads').then(m => ({ default: m.FloatingChatHeads })))
const MessageCommentsPanel = lazy(() => import('../chat/MessageCommentsPanel').then(m => ({ default: m.MessageCommentsPanel })))
const ConfirmDialog = lazy(() => import('../ui/ConfirmDialog').then(m => ({ default: m.ConfirmDialog })))
const UserQrModal = lazy(() => import('../modals/UserQrModal').then(m => ({ default: m.UserQrModal })))
const ForbiddenPage = lazy(() => import('../../pages/errors/ForbiddenPage').then(m => ({ default: m.ForbiddenPage })))
const contactsPanelLoader = createLazyLoader(() => import('../panels/ContactsPanel').then(m => ({ default: m.ContactsPanel })))
const ContactsPanel = contactsPanelLoader.Component
const ContactProfile = lazy(() => import('../contacts/ContactProfile').then(m => ({ default: m.ContactProfile })))
const DetailPanel = lazy(() => import('../panels/DetailPanel').then(m => ({ default: m.DetailPanel })))
import { InboxPanel } from '../panels/InboxPanel'
import { InboxSkeleton, ChatSkeleton } from '../ui/AppSkeleton'
import { NavRail } from '../layout/NavRail'
const notificationsPanelLoader = createLazyLoader(() => import('../panels/NotificationsPanel').then(m => ({ default: m.NotificationsPanel })))
const NotificationsPanel = notificationsPanelLoader.Component
const profilePageLoader = createLazyLoader(() => import('./ProfilePage').then(m => ({ default: m.ProfilePage })))
const ProfilePage = profilePageLoader.Component
const searchPageLoader = createLazyLoader(() => import('./SearchPage').then(m => ({ default: m.SearchPage })))
const SearchPage = searchPageLoader.Component
const settingsPageLoader = createLazyLoader(() => import('./SettingsPage').then(m => ({ default: m.SettingsPage })))
const SettingsPage = settingsPageLoader.Component
const feedPageLoader = createLazyLoader(() => import('./FeedPage').then(m => ({ default: m.FeedPage })))
const FeedPage = feedPageLoader.Component
const callsHistoryPageLoader = createLazyLoader(() => import('./CallsHistoryPage').then(m => ({ default: m.CallsHistoryPage })))
const CallsHistoryPage = callsHistoryPageLoader.Component
const conversationMediaPageLoader = createLazyLoader(() => import('./ConversationMediaPage').then(m => ({ default: m.ConversationMediaPage })))
const ConversationMediaPage = conversationMediaPageLoader.Component
const postDetailPageLoader = createLazyLoader(() => import('./PostDetailPage').then(m => ({ default: m.PostDetailPage })))
const PostDetailPage = postDetailPageLoader.Component
const billingHistoryPageLoader = createLazyLoader(() => import('./BillingHistoryPage').then(m => ({ default: m.BillingHistoryPage })))
const BillingHistoryPage = billingHistoryPageLoader.Component
const VaultPanel = lazy(() => import('../vault/VaultPanel').then(m => ({ default: m.VaultPanel })))

registerAppViewPreloader('feed', feedPageLoader.preload)
registerAppViewPreloader('calls', callsHistoryPageLoader.preload)
registerAppViewPreloader('post', postDetailPageLoader.preload)
registerAppViewPreloader('billing', billingHistoryPageLoader.preload)
registerAppViewPreloader('contacts', contactsPanelLoader.preload)
registerAppViewPreloader('notifications', notificationsPanelLoader.preload)
registerAppViewPreloader('profile', profilePageLoader.preload)
registerAppViewPreloader('search', searchPageLoader.preload)
registerAppViewPreloader('settings', settingsPageLoader.preload)
registerAppViewPreloader('admin', adminPageLoader.preload)

import { useAutoTour } from '../../features/tutorial'
import { SubscriptionProvider } from '../providers/SubscriptionProvider'

import type { SavedAccount } from '../../services/storage/authStorage'

type ChatAppProps = {
  currentUser: AuthUser | null
  onAccountDeactivated?: () => void
  onAccountDeleted: (deletionScheduledAt?: string | null) => void
  onLogout: () => void
  onSessionRevoked?: () => void
  onUserChange: (user: AuthUser) => void
  onSwitchAccount?: (account: SavedAccount) => Promise<boolean> | void
  onAddAccount?: () => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

export function ChatApp(props: ChatAppProps) {
  const ctrl = useChatAppController(props)
  const [fullProfileUser, setFullProfileUser] = useState<ContactUser | AuthUser | null>(null)
  const [chatMutualModalUser, setChatMutualModalUser] = useState<{ id: string; name: string } | null>(null)
  const [isInboxQrOpen, setIsInboxQrOpen] = useState(false)
  const [activeCommentMessageId, setActiveCommentMessageId] = useState('')
  const [hasOpenedDetail, setHasOpenedDetail] = useState(false)
  const [hasOpenedComments, setHasOpenedComments] = useState(false)
  const [hasOpenedFloatingHeads, setHasOpenedFloatingHeads] = useState(false)

  useEffect(() => {
    if (ctrl.isDetailOpen && !hasOpenedDetail) setHasOpenedDetail(true)
  }, [ctrl.isDetailOpen, hasOpenedDetail])

  useEffect(() => {
    if (activeCommentMessageId && !hasOpenedComments) setHasOpenedComments(true)
  }, [activeCommentMessageId, hasOpenedComments])

  useEffect(() => {
    if (ctrl.floatingChatHeads.bubbleIds.length > 0 && !hasOpenedFloatingHeads) {
      setHasOpenedFloatingHeads(true)
    }
  }, [ctrl.floatingChatHeads.bubbleIds.length, hasOpenedFloatingHeads])

  // Clear open message comments panel when switching conversations
  useEffect(() => {
    setActiveCommentMessageId('')
  }, [ctrl.activeConversation?.id])

  const activeCommentMessage = activeCommentMessageId
    ? ctrl.messages.find((m) => m.id === activeCommentMessageId) ?? null
    : null
  useAutoTour(
    'chat',
    ctrl.activeView === 'chat' && !ctrl.isLoading && Boolean(ctrl.activeConversation),
    props.currentUser?.id,
  )

  function openFullUserProfile(user: ContactUser | AuthUser) {
    ctrl.setProfileContactToOpen(null)
    if (props.currentUser && String(user.id) === String(props.currentUser.id)) {
      setFullProfileUser(null)
      ctrl.handleOpenProfile(null)
      return
    }
    setFullProfileUser(user)
    ctrl.handleOpenProfile(buildProfileSlug(user))
  }

  useEffect(() => {
    if (!props.currentUser) return

    function checkProfileQueryParam() {
      const params = new URLSearchParams(window.location.search)
      const profileParam = params.get('profile')?.trim()
      if (!profileParam) return

      params.delete('profile')
      const nextSearch = params.toString()
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
      window.history.replaceState({}, '', nextUrl)

      if (matchesProfileSlug(props.currentUser, profileParam)) {
        setFullProfileUser(null)
        ctrl.handleOpenProfile(null)
        return
      }

      setFullProfileUser(null)
      ctrl.handleOpenProfile(profileParam)
    }

    checkProfileQueryParam()
    window.addEventListener('popstate', checkProfileQueryParam)
    return () => window.removeEventListener('popstate', checkProfileQueryParam)
  }, [props.currentUser?.id])
  
  function openSearchPersonProfile(user: {
    id: string
    fullName: string
    displayName?: string | null
    handle?: string | null
    avatarUrl?: string | null
  }) {
    ctrl.setProfileContactToOpen(null)
    if (props.currentUser && String(user.id) === String(props.currentUser.id)) {
      setFullProfileUser(null)
      ctrl.handleOpenProfile(null)
      return
    }
    setFullProfileUser(null)
    ctrl.handleOpenProfile(buildProfileSlug(user))
  }

  function renderNavRail() {
    return (
      <NavRail
        activeView={ctrl.activeView}
        currentUser={props.currentUser}
        isOpen={ctrl.isSidebarOpen}
        notificationCount={ctrl.notificationBadgeCount}
        badgeCounts={ctrl.navBadgeCounts}
        onChangeView={ctrl.handleChangeView}
        onLogout={ctrl.handleLogout}
        onToggleOpen={() => ctrl.setIsSidebarOpen((current) => !current)}
        onUserChange={props.onUserChange}
        onSwitchAccount={props.onSwitchAccount}
        onAddAccount={props.onAddAccount}
        routeSearchQuery={ctrl.routeSearchQuery}
        onOpenSearch={(q) => ctrl.handleOpenSearch(q, 'all')}
        onOpenUserProfile={openSearchPersonProfile}
      />
    )
  }

  function renderInboxPanel() {
    return (
      <>
        <button
          aria-label={ctrl.t('closeChatList')}
          className={`inbox-backdrop ${ctrl.isInboxOpen ? 'is-active' : ''}`}
          onClick={() => ctrl.setIsInboxOpen(false)}
          type="button"
        />
        <InboxPanel
          activeConversation={ctrl.activeConversation}
          activeFilter={ctrl.conversationFilter}
          conversations={ctrl.filteredConversations}
          allConversations={ctrl.conversations}
          messagesByConversation={ctrl.messagesByConversation}
          friends={ctrl.friends}
          isCollapsed={ctrl.inboxWidth === 100}
          onResizeStart={ctrl.handleResizerMouseDown}
          isCreatingGroup={ctrl.isCreatingGroup}
          onClosePanel={() => ctrl.setIsInboxOpen(false)}
          onCreateGroup={ctrl.handleCreateGroup}
          onFilterChange={ctrl.setConversationFilter}
          onQueryChange={ctrl.setQuery}
          onDeleteConversation={ctrl.handleDeleteConversation}
          onArchiveConversation={ctrl.handleArchiveConversationById}
          onRestoreConversation={ctrl.handleRestoreConversation}
          onToggleMuteConversation={(id) => ctrl.handleToggleMuted(id)}
          onToggleMarkUnread={ctrl.handleToggleMarkUnread}
          onSelectConversation={ctrl.handleSelectConversation}
          onSelectMessageFromSearch={ctrl.handleSelectConversationMessage}
          onStartDirectMessage={ctrl.handleStartDirectMessage}
          onTogglePinConversation={ctrl.handleTogglePinConversation}
          bubbleIds={ctrl.floatingChatHeads.bubbleIds}
          onToggleChatBubble={(conversationId) => {
            if (ctrl.floatingChatHeads.bubbleIds.includes(conversationId)) {
              ctrl.floatingChatHeads.closeChatBubble(conversationId)
            } else {
              ctrl.floatingChatHeads.openChatBubble(conversationId, { openPopup: true })
            }
          }}
          onOpenQrScanner={() => setIsInboxQrOpen(true)}
          query={ctrl.query}
          pushToast={ctrl.pushToast}
        />
      </>
    )
  }

  function renderConfirmDialog() {
    return (
      <Suspense fallback={null}>
        <ConfirmDialog
          dialog={ctrl.confirmDialog}
          isWorking={ctrl.isConfirming}
          onCancel={() => ctrl.setConfirmDialog(null)}
          onConfirm={ctrl.handleConfirmDialog}
        />
      </Suspense>
    )
  }

  function renderCallOverlay() {
    return ctrl.activeCall && props.currentUser ? (
      <Suspense fallback={null}>
        <CallOverlay
          key={ctrl.activeCall.callId}
          call={ctrl.activeCall}
          currentUserId={props.currentUser.id}
          onClear={() => ctrl.setActiveCall(null)}
          onError={(message) => ctrl.pushToast(message)}
        />
      </Suspense>
    ) : null
  }

  const [systemThemeColor, setSystemThemeColor] = useState<string | null>(() =>
    readSystemThemeColor(props.currentUser?.id),
  )

  useEffect(() => {
    const userId = props.currentUser?.id
    setSystemThemeColor(readSystemThemeColor(userId))
    if (typeof window === 'undefined') return

    const storageKey = getSystemThemeStorageKey(userId)
    const handleThemeEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string | null; color?: string | null }>).detail
      if (!detail) return
      if (detail.userId && userId !== undefined && userId !== null && String(detail.userId) !== String(userId)) {
        return
      }
      setSystemThemeColor(normalizeThemeHexColor(detail.color))
    }
    const handleStorage = (event: StorageEvent) => {
      if (storageKey && event.key === storageKey) {
        setSystemThemeColor(normalizeThemeHexColor(event.newValue))
      }
    }

    window.addEventListener(SYSTEM_THEME_COLOR_EVENT, handleThemeEvent)
    window.addEventListener('storage', handleStorage)
    return () => {
      window.removeEventListener(SYSTEM_THEME_COLOR_EVENT, handleThemeEvent)
      window.removeEventListener('storage', handleStorage)
    }
  }, [props.currentUser?.id])

  const activeThemeColor = systemThemeColor

  useEffect(() => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    if (activeThemeColor) {
      root.classList.add('has-custom-theme')
      root.style.setProperty('--chat-theme-color', activeThemeColor)
    } else {
      root.classList.remove('has-custom-theme')
      root.style.removeProperty('--chat-theme-color')
    }
    return () => {
      root.classList.remove('has-custom-theme')
      root.style.removeProperty('--chat-theme-color')
    }
  }, [activeThemeColor])

  const shellClassName = [
    'app-shell',
    ctrl.isSidebarOpen ? 'is-sidebar-open' : '',
    ctrl.isDetailOpen && ctrl.activeView === 'chat' ? 'is-detail-open' : '',
    ctrl.activeView === 'chat' ? 'has-inbox-drawer' : '',
    ctrl.activeView === 'chat' && ctrl.isInboxOpen ? 'is-inbox-open' : '',
    ctrl.isResizing ? 'is-resizing' : '',
    activeThemeColor ? 'has-custom-theme' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const shellStyle = {
    '--inbox-width': ctrl.inboxWidth === 100 ? '100px' : `clamp(320px, ${ctrl.inboxWidth}px, 45vw)`,
    ...(activeThemeColor ? { '--chat-theme-color': activeThemeColor } : {}),
  } as React.CSSProperties

  function renderMainShell() {
    if (ctrl.activeView === 'feed') {
      return (
        <main className={`${shellClassName} profile-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<ProfileSkeleton />}>
            <FeedPage
              currentUser={props.currentUser}
              onOpenPostDetail={(postId) => ctrl.handleOpenPostDetail(postId)}
              onOpenProfile={(slug) => ctrl.handleOpenProfile(slug)}
              pushToast={ctrl.pushToast}
            />
          </Suspense>
        </main>
      )
    }

    if (ctrl.activeView === 'conversation-media' && ctrl.activeId) {
      const targetConv = ctrl.conversations.find((c) => c.id === ctrl.activeId)
      return (
        <main className={`${shellClassName} profile-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<CallsSkeleton />}>
            <ConversationMediaPage
              conversationId={ctrl.activeId}
              conversationName={targetConv?.name}
              initialTab={ctrl.routeMediaTab}
              onBack={() => ctrl.handleSelectConversation(ctrl.activeId)}
              onTabChange={(tab) => ctrl.handleChangeConversationMediaTab(tab)}
              pushToast={ctrl.pushToast}
            />
          </Suspense>
        </main>
      )
    }

    if (ctrl.activeView === 'calls') {
      return (
        <main className={`${shellClassName} profile-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<CallsSkeleton />}>
            <CallsHistoryPage
              onOpenConversation={(conversationId) => ctrl.handleSelectConversation(conversationId)}
              onStartCall={(conversationId, type) => {
                ctrl.handleSelectConversation(conversationId)
                void ctrl.handleStartCall(type, conversationId)
              }}
              pushToast={ctrl.pushToast}
            />
          </Suspense>
        </main>
      )
    }

    if (ctrl.activeView === 'post' && ctrl.routePostId) {
      return (
        <main className={`${shellClassName} profile-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<ProfileSkeleton />}>
            <PostDetailPage
              currentUser={props.currentUser}
              onBack={() => ctrl.handleChangeView('feed')}
              onOpenProfile={(slug) => ctrl.handleOpenProfile(slug)}
              postId={ctrl.routePostId}
              pushToast={ctrl.pushToast}
            />
          </Suspense>
        </main>
      )
    }

    if (ctrl.activeView === 'billing') {
      return (
        <main className={`${shellClassName} profile-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<SettingsSkeleton />}>
            <BillingHistoryPage
              currentUser={props.currentUser}
              onBackToSettings={() => ctrl.handleChangeView('settings')}
              pushToast={ctrl.pushToast}
            />
          </Suspense>
        </main>
      )
    }

    if (ctrl.activeView === 'contacts') {
      return (
        <main className={`${shellClassName} contacts-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<ContactsSkeleton />}>
            <ContactsPanel
              currentUser={props.currentUser}
              onAccepted={ctrl.handleAcceptedFriend}
              onCallContact={ctrl.handleStartDirectCall}
              onMessage={ctrl.handleStartDirectMessage}
              onStartSecretChat={ctrl.handleStartSecretChat}
              onToggleRestricted={(targetId) => ctrl.handleToggleRestricted(targetId)}
              onViewFullProfile={(user) => {
                openFullUserProfile(user)
              }}
              pushToast={ctrl.pushToast}
              restrictedUsers={ctrl.restrictedContacts}
            />
          </Suspense>
        </main>
      )
    }

    if (ctrl.activeView === 'profile') {
      const resolvedTargetUser =
        ctrl.routeProfileId && fullProfileUser && matchesProfileSlug(fullProfileUser, ctrl.routeProfileId)
          ? fullProfileUser
          : !ctrl.routeProfileId
            ? fullProfileUser
            : null

      return (
        <main className={`${shellClassName} profile-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<ProfileSkeleton />}>
            <ProfilePage
              currentUser={props.currentUser}
              onBackToChat={() => ctrl.handleChangeView('chat')}
              onBackToMyProfile={() => {
                setFullProfileUser(null)
                ctrl.handleOpenProfile(null)
              }}
              onSendMessage={(user) => {
                void ctrl.handleStartDirectMessage({
                  id: user.id,
                  fullName: user.fullName,
                  friendshipStatus: 'friendshipStatus' in user ? user.friendshipStatus : 'none',
                  contactId: 'contactId' in user ? user.contactId : null,
                })
              }}
              onUserChange={props.onUserChange}
              onViewUserProfile={(user) => {
                openFullUserProfile(user)
              }}
              pushToast={ctrl.pushToast}
              routeProfileId={ctrl.routeProfileId}
              targetUser={resolvedTargetUser}
            />
          </Suspense>
        </main>
      )
    }

    if (ctrl.activeView === 'settings') {
      return (
        <main className={`${shellClassName} profile-shell settings-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<SettingsSkeleton />}>
            <SettingsPage
              currentUser={props.currentUser}
              onAccountDeactivated={props.onAccountDeactivated}
              onAccountDeleted={props.onAccountDeleted}
              onLogout={ctrl.handleLogout}
              onSessionRevoked={props.onSessionRevoked}
              onUserChange={props.onUserChange}
              pushToast={ctrl.pushToast}
              onChangeView={ctrl.handleChangeView}
              onSwitchAccount={props.onSwitchAccount}
              onAddAccount={props.onAddAccount}
            />
          </Suspense>
        </main>
      )
    }

    if (ctrl.activeView === 'admin') {
      const canAccessAdmin = isPrivilegedAdminRole(props.currentUser?.role)
      if (!canAccessAdmin) {
        return (
          <main className={`${shellClassName} admin-shell`} style={shellStyle}>
            {renderNavRail()}
            <Suspense fallback={null}>
              <ForbiddenPage
                message={ctrl.t('adminAccessDenied')}
                onBackToChat={() => ctrl.handleChangeView('chat')}
                onNavigateHelp={() => {
                  window.history.pushState(null, '', '/help')
                  window.dispatchEvent(new PopStateEvent('popstate'))
                }}
              />
            </Suspense>
          </main>
        )
      }

      return (
        <main className={`${shellClassName} admin-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<AdminSkeleton />}>
            <AdminPage
              currentUser={props.currentUser}
              pushToast={ctrl.pushToast}
            />
          </Suspense>
        </main>
      )
    }

    if (ctrl.activeView === 'search') {
      return (
        <main className={`${shellClassName} profile-shell search-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<SearchSkeleton />}>
            <SearchPage
              currentUser={props.currentUser}
              onChangeTab={(nextTab) => ctrl.handleOpenSearch(ctrl.routeSearchQuery, nextTab)}
              onOpenPost={(slug, postId) => ctrl.handleOpenPostFromSearch(slug, postId)}
              onOpenConversation={(conversationId) => ctrl.handleSelectConversation(conversationId)}
              onOpenMessage={(conversationId, messageId) => {
                void ctrl.handleSelectConversationMessage(conversationId, messageId)
              }}
              onOpenUserProfile={openSearchPersonProfile}
              onSubmitSearch={(nextQuery) => ctrl.handleOpenSearch(nextQuery, 'all')}
              pushToast={ctrl.pushToast}
              query={ctrl.routeSearchQuery}
              tab={ctrl.routeSearchTab}
            />
          </Suspense>
        </main>
      )
    }

    if (ctrl.activeView === 'notifications') {
      return (
        <main className={`${shellClassName} notifications-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<NotificationsSkeleton />}>
            <NotificationsPanel
              browserNotificationPermission={ctrl.browserNotificationPermission}
              currentUserId={props.currentUser?.id}
            conversations={ctrl.conversations}
            friendRequests={ctrl.friendRequests}
            hasMore={ctrl.notificationsHasMore}
            isError={ctrl.isNotificationsError}
            isLoading={ctrl.isNotificationsLoading}
            isLoadingMore={ctrl.isLoadingMoreNotifications}
            notifications={ctrl.notifications}
            onAcceptFriendRequest={ctrl.handleAcceptFriendRequestFromNotification}
            onClearAllNotifications={ctrl.handleClearAllNotifications}
            onDeclineFriendRequest={ctrl.handleDeclineFriendRequestFromNotification}
            onDeleteNotification={ctrl.handleDeleteNotification}
            onEnableBrowserNotifications={ctrl.handleEnableBrowserNotifications}
            onLoadMore={ctrl.handleLoadMoreNotifications}
            onMarkAllAsRead={ctrl.handleMarkAllNotificationsRead}
            onMarkSingleAsRead={ctrl.handleMarkSingleNotificationRead}
            onOpenContacts={ctrl.handleOpenContacts}
            onOpenConversation={ctrl.handleSelectConversation}
              onOpenNotification={ctrl.handleOpenNotification}
              onRetry={ctrl.refetchNotifications}
            />
          </Suspense>
        </main>
      )
    }

    if (ctrl.isLoading) {
      return (
        <main className={shellClassName} style={shellStyle}>
          {renderNavRail()}
          <InboxSkeleton />
          <ChatSkeleton />
        </main>
      )
    }

    if (!ctrl.activeConversation) {
      const hasFilterOrQuery = ctrl.conversationFilter !== 'all' || ctrl.query.trim().length > 0
      const isEmptyFiltered =
        !ctrl.pageErrorMessage &&
        ctrl.filteredConversations.length === 0 &&
        (ctrl.conversations.length > 0 || hasFilterOrQuery)
      const isAccountEmpty = !ctrl.pageErrorMessage && !isEmptyFiltered && ctrl.conversations.length === 0
      const showQuickStart = isAccountEmpty || (!ctrl.pageErrorMessage && !isEmptyFiltered)

      const kickerLabel = ctrl.pageErrorMessage
        ? ctrl.t('emptyChatErrorKicker')
        : isEmptyFiltered
          ? ctrl.t('emptyChatFilterKicker')
          : ctrl.t('emptyChatKicker')

      return (
        <main className={`${shellClassName} empty-chat-shell`} style={shellStyle}>
          {renderNavRail()}
          {renderInboxPanel()}
          <section className="loading-panel empty-chat-panel ui-view-enter">
            <header className="empty-chat-topbar">
              <div className="empty-chat-topbar-left">
                <button
                  type="button"
                  className="empty-chat-menu-btn"
                  onClick={() => ctrl.setIsInboxOpen(true)}
                  aria-label={ctrl.t('emptyChatOpenList')}
                >
                  <Menu size={18} strokeWidth={2} aria-hidden="true" />
                  <span>{ctrl.t('emptyChatOpenList')}</span>
                </button>
                <span className="empty-chat-topbar-label">TDuyyMessage</span>
              </div>

              <span className="empty-chat-status-chip">
                {ctrl.pageErrorMessage ? (
                  <ShieldAlert size={14} strokeWidth={2} aria-hidden="true" />
                ) : (
                  <ShieldCheck size={14} strokeWidth={2} aria-hidden="true" />
                )}
                <span>
                  {ctrl.t('emptyChatCountLabel', { count: ctrl.conversations.length })}
                </span>
              </span>
            </header>

            <div className="empty-chat-canvas">
              <div
                key={`${ctrl.conversationFilter}-${ctrl.conversations.length}-${Boolean(ctrl.pageErrorMessage)}`}
                className="empty-chat-inner ui-tab-pane-enter"
              >
                <div className="empty-chat-hero">
                  <div className="empty-chat-icon" aria-hidden="true">
                    {ctrl.pageErrorMessage ? (
                      <ShieldAlert size={28} strokeWidth={1.9} />
                    ) : isEmptyFiltered && ctrl.conversationFilter === 'secret' ? (
                      <Lock size={28} strokeWidth={1.9} />
                    ) : isEmptyFiltered ? (
                      <FilterX size={28} strokeWidth={1.9} />
                    ) : (
                      <MessageSquare size={28} strokeWidth={1.9} />
                    )}
                  </div>

                  <span className={`empty-chat-kicker${ctrl.pageErrorMessage ? ' is-error' : ''}`}>
                    {kickerLabel}
                  </span>

                  {ctrl.pageErrorMessage ? (
                    <>
                      <h2 className="empty-chat-title">{ctrl.t('emptyChatErrorKicker')}</h2>
                      <p className="empty-chat-desc">{ctrl.pageErrorMessage}</p>
                    </>
                  ) : isEmptyFiltered ? (
                    <>
                      <h2 className="empty-chat-title">{ctrl.t('noFilteredConversationsTitle')}</h2>
                      <p className="empty-chat-desc">{ctrl.t('noFilteredConversationsDesc')}</p>
                    </>
                  ) : isAccountEmpty ? (
                    <>
                      <h2 className="empty-chat-title">{ctrl.t('noConversationsTitle')}</h2>
                      <p className="empty-chat-desc">{ctrl.t('emptyChatEmptyHint')}</p>
                    </>
                  ) : (
                    <>
                      <h2 className="empty-chat-title">{ctrl.t('emptyChatKicker')}</h2>
                      <p className="empty-chat-desc">{ctrl.t('selectConversationPrompt')}</p>
                    </>
                  )}

                  <div className="empty-chat-actions">
                    {ctrl.pageErrorMessage ? (
                      <button
                        type="button"
                        className="empty-chat-btn is-primary"
                        onClick={() => window.location.reload()}
                      >
                        <RotateCcw size={18} strokeWidth={2} aria-hidden="true" />
                        <span>{ctrl.t('retryAction')}</span>
                      </button>
                    ) : null}

                    {isEmptyFiltered && ctrl.conversations.length > 0 ? (
                      <button
                        type="button"
                        className="empty-chat-btn is-primary"
                        onClick={() => {
                          ctrl.setConversationFilter('all')
                          ctrl.setQuery('')
                        }}
                      >
                        <FilterX size={18} strokeWidth={2} aria-hidden="true" />
                        <span>{ctrl.t('showAllConversations')}</span>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      className={`empty-chat-btn ${ctrl.pageErrorMessage || (isEmptyFiltered && ctrl.conversations.length > 0) ? 'is-secondary' : 'is-primary'}`}
                      onClick={() => ctrl.handleChangeView('contacts')}
                    >
                      <Users size={18} strokeWidth={2} aria-hidden="true" />
                      <span>{ctrl.t('openContacts')}</span>
                    </button>

                    {isAccountEmpty ? (
                      <button
                        type="button"
                        className="empty-chat-btn is-secondary"
                        onClick={() => ctrl.handleOpenSearch('', 'people')}
                      >
                        <Search size={18} strokeWidth={2} aria-hidden="true" />
                        <span>{ctrl.t('emptyChatSearchAction')}</span>
                      </button>
                    ) : null}

                    {isEmptyFiltered && ctrl.conversations.length === 0 ? (
                      <button
                        type="button"
                        className="empty-chat-btn is-secondary"
                        onClick={() => {
                          ctrl.setConversationFilter('all')
                          ctrl.setQuery('')
                        }}
                      >
                        <FilterX size={18} strokeWidth={2} aria-hidden="true" />
                        <span>{ctrl.t('showAllConversations')}</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                {showQuickStart ? (
                  <div className="empty-chat-quick-section" aria-label={ctrl.t('emptyChatQuickActionsLabel')}>
                    <span className="empty-chat-quick-heading">
                      {ctrl.t('emptyChatQuickActionsLabel')}
                    </span>
                    <div className="empty-chat-quick-grid">
                      <button
                        type="button"
                        className="empty-chat-quick-item"
                        onClick={() => ctrl.handleChangeView('contacts')}
                      >
                        <span className="empty-chat-quick-icon" aria-hidden="true">
                          <Users size={18} strokeWidth={1.9} />
                        </span>
                        <span className="empty-chat-quick-copy">
                          <strong>{ctrl.t('emptyChatQuickContactsTitle')}</strong>
                          <span>{ctrl.t('emptyChatQuickContactsDesc')}</span>
                        </span>
                        <ArrowUpRight size={16} strokeWidth={1.9} className="empty-chat-quick-arrow" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        className="empty-chat-quick-item"
                        onClick={() => ctrl.handleOpenSearch('', 'all')}
                      >
                        <span className="empty-chat-quick-icon" aria-hidden="true">
                          <Search size={18} strokeWidth={1.9} />
                        </span>
                        <span className="empty-chat-quick-copy">
                          <strong>{ctrl.t('emptyChatQuickSearchTitle')}</strong>
                          <span>{ctrl.t('emptyChatQuickSearchDesc')}</span>
                        </span>
                        <ArrowUpRight size={16} strokeWidth={1.9} className="empty-chat-quick-arrow" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        className="empty-chat-quick-item"
                        onClick={() => setIsInboxQrOpen(true)}
                      >
                        <span className="empty-chat-quick-icon" aria-hidden="true">
                          <QrCode size={18} strokeWidth={1.9} />
                        </span>
                        <span className="empty-chat-quick-copy">
                          <strong>{ctrl.t('emptyChatQuickQrTitle')}</strong>
                          <span>{ctrl.t('emptyChatQuickQrDesc')}</span>
                        </span>
                        <ArrowUpRight size={16} strokeWidth={1.9} className="empty-chat-quick-arrow" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            <footer className="empty-chat-footer">
              <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" />
              <span>{ctrl.t('emptyChatSecurityNote')}</span>
            </footer>
          </section>
        </main>
      )
    }

    return (
      <main className={shellClassName} style={shellStyle}>
        {renderNavRail()}
        {renderInboxPanel()}
        <ChatPanel
          showReadReceipts={props.currentUser?.showReadReceipts ?? true}
          currentUserId={props.currentUser?.id}
          hasCustomTheme={Boolean(activeThemeColor)}
          activeConversation={ctrl.activeConversation}
          draft={ctrl.draft}
          busyMessageId={ctrl.busyMessageId}
          focusedMessageId={ctrl.focusedMessageId}
          isBlocked={ctrl.activeConversation.blocked}
          isDetailOpen={ctrl.isDetailOpen}
          isSending={ctrl.isSending}
          autoScrollRequest={ctrl.autoScrollRequest}
          hasOlderMessages={ctrl.hasOlderMessages}
          isTyping={Boolean(ctrl.typingByConversation[ctrl.activeConversation.id])}
          typingUsers={ctrl.typingUsersByConversation[ctrl.activeConversation.id] || []}
          socketStatus={ctrl.socketStatus}
          unreadAnchorMessageId={ctrl.unreadAnchorMessageId}
          canManageGroup={ctrl.canManageActiveGroup}
          isLoadingOlderMessages={ctrl.isLoadingOlderMessages}
          isUploadingAttachment={ctrl.isUploadingAttachment}
          members={ctrl.activeMembers}
          messages={ctrl.messages}
          pinnedMessages={ctrl.pinnedMessages}
          conversations={ctrl.conversations}
          replyingTo={ctrl.replyingTo}
          onCancelReply={() => ctrl.setReplyingTo(null)}
          onDeleteMessage={ctrl.handleDeleteMessage}
          onRecallMessage={ctrl.handleRecallMessage}
          onDraftChange={ctrl.handleDraftChange}
          onEditMessage={ctrl.handleEditMessage}
          onForwardMessage={ctrl.handleForwardMessage}
          onReportMessage={ctrl.handleReportMessage}
          onSendGif={ctrl.handleSendGif}
          onToggleMessagePin={ctrl.handleToggleMessagePin}
          onReplyMessage={ctrl.setReplyingTo}
          onRemoveReaction={ctrl.handleRemoveMessageReaction}
          onRetryMessage={ctrl.handleRetryMessage}
          onDiscardFailedMessage={ctrl.handleDiscardFailedMessage}
          onLoadOlderMessages={ctrl.handleLoadOlderMessages}
          onSendQuickMessage={ctrl.handleSendQuickMessage}
          onSendPoll={ctrl.handleSendPoll}
          onVotePoll={ctrl.handleVotePoll}
          onClosePoll={ctrl.handleClosePoll}
          onMarkAttachmentViewedOnce={ctrl.handleMarkAttachmentViewedOnce}
          onAcceptMessageRequest={ctrl.handleAcceptMessageRequest}
          onDeclineMessageRequest={ctrl.handleDeclineMessageRequest}
          onAtBottomChange={(atBottom) => {
            ctrl.isChatAtBottomRef.current = atBottom
          }}
          onAutoScrollComplete={ctrl.clearAutoScrollRequest}
          onToggleReaction={ctrl.handleToggleMessageReaction}
          onUploadAttachment={ctrl.handleUploadAttachment}
          onSearchMessages={ctrl.handleSearchMessages}
          onJumpToMessage={ctrl.handleJumpToMessage}
          onToggleDetails={() => {
            setActiveCommentMessageId('')
            ctrl.setIsDetailOpen((current) => !current)
          }}
          activeCommentMessageId={activeCommentMessage ? activeCommentMessage.id : ''}
          onOpenComments={(message) => {
            ctrl.setIsDetailOpen(false)
            setActiveCommentMessageId(message.id)
          }}
          onOpenContactProfile={ctrl.handleOpenActiveContactProfile}
          onOpenMemberProfile={(mention) => {
            const matchedFriend = ctrl.friends.find((f) => f.id === mention.id)
            if (matchedFriend) {
              ctrl.setProfileContactToOpen(matchedFriend)
              ctrl.setIsProfileClosing(false)
              return
            }
            const matchedMember = ctrl.activeMembers.find((m) => m.id === mention.id)
            ctrl.setProfileContactToOpen({
              id: mention.id,
              userId: matchedMember?.userId || 0,
              fullName: mention.fullName,
              handle: mention.handle || matchedMember?.handle || null,
              email: matchedMember?.email || '',
              phone: null,
              avatarUrl: mention.avatarUrl ?? matchedMember?.avatarUrl ?? null,
              bio: null,
              statusMessage: null,
              presence: matchedMember?.presence || 'offline',
              friendshipStatus: 'none',
              requestDirection: null,
              contactId: null,
            })
            ctrl.setIsProfileClosing(false)
          }}
          onOpenConversationList={() => ctrl.setIsInboxOpen(true)}
          onStartCall={ctrl.handleStartCall}
          hasActiveCall={Boolean(ctrl.activeCall)}
          activeConversationCall={ctrl.activeConversationCall}
          onJoinActiveCall={() => void ctrl.handleJoinActiveCall()}
          onSubmit={ctrl.handleSubmit}
          onSendSticker={ctrl.handleSendSticker}
          composerLinkPreview={ctrl.composerLinkPreview}
          onResetE2eeSession={ctrl.handleResetE2eeSession}
          onOpenChatBubble={(conversationId) => {
            ctrl.floatingChatHeads.openChatBubble(conversationId, { openPopup: true })
          }}
        />
        <button
          aria-hidden={!ctrl.isDetailOpen}
          aria-label={ctrl.t('closeChatInfo')}
          className={`detail-backdrop ${ctrl.isDetailOpen ? 'is-open' : ''}`}
          onClick={() => ctrl.setIsDetailOpen(false)}
          tabIndex={ctrl.isDetailOpen ? 0 : -1}
          type="button"
        />
        {(hasOpenedDetail || ctrl.isDetailOpen) && (
          <Suspense fallback={null}>
            <DetailPanel
              activeConversation={ctrl.activeConversation}
              busyAction={ctrl.busyConversationAction}
              callHistory={ctrl.activeCallHistory}
              hasActiveCall={Boolean(ctrl.activeCall)}
              onStartCall={ctrl.handleStartCall}
              onOpenAllCalls={() => ctrl.handleChangeView('calls')}
              onOpenAllMedia={(tab) => ctrl.handleOpenConversationMedia(ctrl.activeConversation?.id, tab)}
              currentUserId={props.currentUser?.id}
              friends={ctrl.friends}
              groupInviteToken={ctrl.activeGroupInviteToken}
              joinRequests={ctrl.activeGroupJoinRequests}
              isOpen={ctrl.isDetailOpen}
              members={ctrl.activeMembers}
              pinnedMessages={ctrl.pinnedMessages}
              restrictedContacts={ctrl.restrictedContacts}
              onAddMember={ctrl.handleAddMember}
              onArchive={ctrl.handleArchiveConversation}
              onCopyGroupInviteLink={ctrl.handleCopyGroupInviteLink}
              onDisbandGroup={ctrl.handleDisbandGroup}
              onLeaveGroup={ctrl.handleLeaveGroup}
              onRemoveMember={ctrl.handleRemoveMember}
              onOpenPinnedMessage={ctrl.handleOpenPinnedMessage}
              onResetGroupInviteLink={ctrl.handleResetGroupInviteLink}
              onSyncGroupInviteToken={ctrl.handleSyncGroupInviteToken}
              onReviewGroupJoinRequest={ctrl.handleReviewGroupJoinRequest}
              onToggleBlocked={ctrl.handleToggleBlocked}
              onToggleRestricted={(convId) => ctrl.handleToggleRestricted(convId)}
              onToggleMuted={(mutedUntil) => ctrl.handleToggleMuted(undefined, mutedUntil)}
              onTogglePinned={ctrl.handleTogglePinned}
              onTransferOwner={ctrl.handleTransferOwner}
              onUpdateContactNickname={ctrl.handleUpdateContactNickname}
              onUpdateGroup={ctrl.handleUpdateGroup}
              onUpdateBackground={ctrl.handleUpdateBackground}
              onUpdateThemeColor={ctrl.handleUpdateThemeColor}
              onUpdateGroupSettings={ctrl.handleUpdateGroupSettings}
              onUpdateMemberNickname={ctrl.handleUpdateMemberNickname}
              onUpdateMemberRole={ctrl.handleUpdateMemberRole}
              onUpdateQuickEmoji={ctrl.handleUpdateQuickEmoji}
              onStartSecretChat={ctrl.handleStartSecretChat}
              onResetE2eeSession={ctrl.handleResetE2eeSession}
              pushToast={ctrl.pushToast}
              onClose={() => ctrl.setIsDetailOpen(false)}
            />
          </Suspense>
        )}
        {(hasOpenedComments || Boolean(activeCommentMessage)) && (
          <Suspense fallback={null}>
            <MessageCommentsPanel
              isOpen={Boolean(activeCommentMessage)}
              conversation={ctrl.activeConversation}
              message={activeCommentMessage}
              currentUserId={props.currentUser?.id}
              currentUserName={props.currentUser?.displayName || props.currentUser?.fullName}
              currentUserAvatar={props.currentUser?.avatarUrl}
              isBlocked={Boolean(ctrl.activeConversation.blocked)}
              onClose={() => setActiveCommentMessageId('')}
              onCommentCountChange={(messageId, totalCount) => {
                if (!ctrl.activeConversation) return
                ctrl.handleUpdateMessageCommentCount(ctrl.activeConversation.id, messageId, totalCount)
              }}
            />
          </Suspense>
        )}
        {ctrl.profileContactToOpen && (
          <Suspense fallback={null}>
            <ContactProfile
              isClosing={ctrl.isProfileClosing}
              onClose={ctrl.closeContactProfile}
              onCallContact={ctrl.handleStartDirectCall}
              onOpenMutualModal={(targetId, targetName) => {
                setChatMutualModalUser({ id: targetId, name: targetName })
              }}
              onViewFullProfile={(user) => {
                openFullUserProfile(user)
              }}
              user={ctrl.profileContactToOpen}
            />
          </Suspense>
        )}
        {chatMutualModalUser && (
          <Suspense fallback={null}>
            <MutualFriendsModal
              isOpen={Boolean(chatMutualModalUser)}
              onClose={() => setChatMutualModalUser(null)}
              onMessage={(user) => {
                void ctrl.handleStartDirectMessage(user)
              }}
              onProfile={(user) => {
                const resolved =
                  ctrl.friends.find((f) => f.id === user.id || f.userId === user.userId) || user
                ctrl.setProfileContactToOpen(resolved)
              }}
              targetName={chatMutualModalUser.name}
              targetUserId={chatMutualModalUser.id}
            />
          </Suspense>
        )}
      </main>
    )
  }

  return (
    <SubscriptionProvider
      currentUser={props.currentUser}
      onUserChange={props.onUserChange}
      pushToast={ctrl.pushToast}
    >
      {renderMainShell()}
      {props.currentUser?.id && ((ctrl.activeView === 'chat' && ctrl.activeConversation?.type === 'secret') || ctrl.activeView === 'settings') && (
        <Suspense fallback={null}>
          <VaultPanel
            key={`vault-${props.currentUser.id}`}
            userId={String(props.currentUser.id)}
            placement={ctrl.activeView === 'chat' ? 'chat' : 'settings'}
          />
        </Suspense>
      )}
      {renderCallOverlay()}
      {renderConfirmDialog()}
      {(hasOpenedFloatingHeads || ctrl.floatingChatHeads.bubbleIds.length > 0) && (
        <Suspense fallback={null}>
          <FloatingChatHeads
            conversations={ctrl.conversations}
            currentUserId={props.currentUser?.id}
            currentUserName={props.currentUser?.displayName || props.currentUser?.fullName}
            currentUserAvatar={props.currentUser?.avatarUrl}
            bubbleIds={ctrl.floatingChatHeads.bubbleIds}
            activeBubbleId={ctrl.floatingChatHeads.activeBubbleId}
            dockPosition={ctrl.floatingChatHeads.dockPosition}
            messagesByConversation={ctrl.messagesByConversation}
            membersByConversation={ctrl.membersByConversation}
            typingUsersByConversation={ctrl.typingUsersByConversation}
            isVaultUnlocked={ctrl.isVaultUnlocked}
            isSending={ctrl.isSending}
            hasActiveCall={Boolean(ctrl.activeCall)}
            onToggleBubble={ctrl.floatingChatHeads.toggleChatBubble}
            onCloseBubble={ctrl.floatingChatHeads.closeChatBubble}
            onCloseAllBubbles={ctrl.floatingChatHeads.closeAllChatBubbles}
            onMinimizePopup={ctrl.floatingChatHeads.collapseActiveBubblePopup}
            onSetDockPosition={ctrl.floatingChatHeads.setDockPosition}
            onSendMessage={ctrl.handleSendBubbleMessage}
            onExpandConversation={(conversationId) => {
              ctrl.floatingChatHeads.collapseActiveBubblePopup()
              ctrl.handleSelectConversation(conversationId)
            }}
            onMarkRead={(conversationId) => {
              void ctrl.markConversationReadDeduped(conversationId)
            }}
          />
        </Suspense>
      )}
      {isInboxQrOpen && (
        <Suspense fallback={null}>
          <UserQrModal
            currentUser={props.currentUser}
            initialMode="scan"
            isOpen={isInboxQrOpen}
            onClose={() => setIsInboxQrOpen(false)}
            onOpenProfile={(user) => openFullUserProfile(user)}
            onSendMessage={(user) => {
              void ctrl.handleStartDirectMessage({
                id: String(user.id),
                fullName: user.fullName,
                friendshipStatus: 'friendshipStatus' in user ? user.friendshipStatus : 'none',
                contactId: 'contactId' in user ? user.contactId : null,
              })
            }}
            pushToast={ctrl.pushToast}
            targetUser={props.currentUser}
          />
        </Suspense>
      )}
    </SubscriptionProvider>
  )
}
