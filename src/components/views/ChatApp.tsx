import { lazy, Suspense, useEffect, useState } from 'react'
import { FilterX, Lock, MessageSquare, RotateCcw, ShieldAlert, Users } from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import { fetchPublicProfile } from '../../services/api/userApi'
import type { ContactUser } from '../../types'
import { useChatAppController } from '../../hooks/chat/useChatAppController'
import { MutualFriendsModal } from '../ui/MutualFriendsModal'
const AdminPage = lazy(() => import('./AdminPage').then(m => ({ default: m.AdminPage })))
const CallOverlay = lazy(() => import('../media/CallOverlay').then(m => ({ default: m.CallOverlay })))
import { ChatPanel } from '../panels/ChatPanel'
const ConfirmDialog = lazy(() => import('../ui/ConfirmDialog').then(m => ({ default: m.ConfirmDialog })))
import { ContactsPanel, ContactProfile } from '../panels/ContactsPanel'
import { DetailPanel } from '../panels/DetailPanel'
import { InboxPanel } from '../panels/InboxPanel'
import { InboxSkeleton, ChatSkeleton } from '../ui/AppSkeleton'
import { NavRail } from '../layout/NavRail'
import { NotificationsPanel } from '../panels/NotificationsPanel'
const ProfilePage = lazy(() => import('./ProfilePage').then(m => ({ default: m.ProfilePage })))
const SettingsPage = lazy(() => import('./SettingsPage').then(m => ({ default: m.SettingsPage })))

import { useAutoTour } from '../../hooks/tutorial/useAutoTour'

import type { SavedAccount } from '../../services/storage/authStorage'

type ChatAppProps = {
  currentUser: AuthUser | null
  onAccountDeactivated?: () => void
  onAccountDeleted: () => void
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
  useAutoTour(
    'chat',
    ctrl.activeView === 'chat' && !ctrl.isLoading && Boolean(ctrl.activeConversation),
    props.currentUser?.id,
  )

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

      if (String(profileParam) === String(props.currentUser?.id)) {
        setFullProfileUser(null)
        ctrl.handleChangeView('profile')
        return
      }

      fetchPublicProfile(profileParam)
        .then(({ user }) => {
          setFullProfileUser(user)
          ctrl.handleChangeView('profile')
        })
        .catch((err) => {
          ctrl.pushToast(
            err instanceof Error ? err.message : ctrl.t('profileLoadErr', { defaultValue: 'Cannot load profile!' }),
            'error',
          )
        })
    }

    checkProfileQueryParam()
    window.addEventListener('popstate', checkProfileQueryParam)
    return () => window.removeEventListener('popstate', checkProfileQueryParam)
  }, [props.currentUser?.id])
  
  function renderNavRail() {
    return (
      <NavRail
        activeView={ctrl.activeView}
        currentUser={props.currentUser}
        isOpen={ctrl.isSidebarOpen}
        notificationCount={ctrl.notificationBadgeCount}
        onChangeView={ctrl.handleChangeView}
        onLogout={ctrl.handleLogout}
        onToggleOpen={() => ctrl.setIsSidebarOpen((current) => !current)}
        onUserChange={props.onUserChange}
        onSwitchAccount={props.onSwitchAccount}
        onAddAccount={props.onAddAccount}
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

  const shellClassName = [
    'app-shell',
    ctrl.isSidebarOpen ? 'is-sidebar-open' : '',
    ctrl.isDetailOpen && ctrl.activeView === 'chat' ? 'is-detail-open' : '',
    ctrl.activeView === 'chat' ? 'has-inbox-drawer' : '',
    ctrl.activeView === 'chat' && ctrl.isInboxOpen ? 'is-inbox-open' : '',
    ctrl.isResizing ? 'is-resizing' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const shellStyle = {
    '--inbox-width': ctrl.inboxWidth === 100 ? '100px' : `clamp(320px, ${ctrl.inboxWidth}px, 45vw)`
  } as React.CSSProperties

  function renderMainShell() {
    if (ctrl.activeView === 'contacts') {
      return (
        <main className={`${shellClassName} contacts-shell`} style={shellStyle}>
          {renderNavRail()}
          <ContactsPanel
            onAccepted={ctrl.handleAcceptedFriend}
            onCallContact={ctrl.handleStartDirectCall}
            onMessage={ctrl.handleStartDirectMessage}
            onStartSecretChat={ctrl.handleStartSecretChat}
            onToggleRestricted={(targetId) => ctrl.handleToggleRestricted(targetId)}
            onViewFullProfile={(user) => {
              ctrl.setProfileContactToOpen(null)
              setFullProfileUser(user)
              ctrl.handleChangeView('profile')
            }}
            pushToast={ctrl.pushToast}
            restrictedUsers={ctrl.restrictedContacts}
          />
        </main>
      )
    }

    if (ctrl.activeView === 'profile') {
      return (
        <main className={`${shellClassName} profile-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<div className="skeleton-loader" style={{ flex: 1, margin: '16px', borderRadius: '16px' }} />}>
            <ProfilePage
              currentUser={props.currentUser}
              onBackToMyProfile={() => setFullProfileUser(null)}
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
                setFullProfileUser(user as ContactUser)
              }}
              pushToast={ctrl.pushToast}
              targetUser={fullProfileUser}
            />
          </Suspense>
        </main>
      )
    }

    if (ctrl.activeView === 'settings') {
      return (
        <main className={`${shellClassName} profile-shell settings-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<div className="skeleton-loader" style={{ flex: 1, margin: '16px', borderRadius: '16px' }} />}>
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
      const canAccessAdmin = props.currentUser?.role === 'admin' || props.currentUser?.role === 'owner'
      if (!canAccessAdmin) {
        return (
          <main className={`${shellClassName} empty-chat-shell`} style={shellStyle}>
            {renderNavRail()}
            <section className="loading-panel">
              <div className="empty-chat-card">
                <div className="empty-chat-icon" aria-hidden="true">
                  <ShieldAlert size={24} />
                </div>
                <p className="empty-chat-desc">{ctrl.t('adminAccessDenied')}</p>
                <div className="empty-chat-actions">
                  <button type="button" className="primary-btn" onClick={() => ctrl.handleChangeView('chat')}>
                    {ctrl.t('backToConversations')}
                  </button>
                </div>
              </div>
            </section>
          </main>
        )
      }

      return (
        <main className={`${shellClassName} admin-shell`} style={shellStyle}>
          {renderNavRail()}
          <Suspense fallback={<div className="skeleton-loader" style={{ flex: 1, margin: '16px', borderRadius: '16px' }} />}>
            <AdminPage
              currentUser={props.currentUser}
              pushToast={ctrl.pushToast}
            />
          </Suspense>
        </main>
      )
    }

    if (ctrl.activeView === 'notifications') {
      return (
        <main className={`${shellClassName} notifications-shell`} style={shellStyle}>
          {renderNavRail()}
          <NotificationsPanel
            browserNotificationPermission={ctrl.browserNotificationPermission}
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

      return (
        <main className={`${shellClassName} empty-chat-shell`} style={shellStyle}>
          {renderNavRail()}
          {renderInboxPanel()}
          <section className="loading-panel ui-view-enter">
            <div
              key={`${ctrl.conversationFilter}-${ctrl.conversations.length}-${Boolean(ctrl.pageErrorMessage)}`}
              className="empty-chat-card ui-tab-pane-enter"
            >
              <div className="empty-chat-icon" aria-hidden="true">
                {ctrl.pageErrorMessage ? (
                  <ShieldAlert size={24} />
                ) : isEmptyFiltered && ctrl.conversationFilter === 'secret' ? (
                  <Lock size={24} />
                ) : isEmptyFiltered ? (
                  <FilterX size={24} />
                ) : (
                  <MessageSquare size={24} />
                )}
              </div>

              {ctrl.pageErrorMessage ? (
                <p className="empty-chat-desc">{ctrl.pageErrorMessage}</p>
              ) : isEmptyFiltered ? (
                <>
                  <h2 className="empty-chat-title">{ctrl.t('noFilteredConversationsTitle')}</h2>
                  <p className="empty-chat-desc">{ctrl.t('noFilteredConversationsDesc')}</p>
                </>
              ) : isAccountEmpty ? (
                <>
                  <h2 className="empty-chat-title">{ctrl.t('noConversationsTitle')}</h2>
                  <p className="empty-chat-desc">{ctrl.t('noConversations')}</p>
                </>
              ) : (
                <p className="empty-chat-desc">{ctrl.t('selectConversationPrompt')}</p>
              )}

              <div className="empty-chat-actions">
                {ctrl.pageErrorMessage ? (
                  <button type="button" className="primary-btn" onClick={() => window.location.reload()}>
                    <RotateCcw size={16} />
                    <span>{ctrl.t('retryAction')}</span>
                  </button>
                ) : null}

                {isEmptyFiltered && ctrl.conversations.length > 0 ? (
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => {
                      ctrl.setConversationFilter('all')
                      ctrl.setQuery('')
                    }}
                  >
                    <FilterX size={16} />
                    <span>{ctrl.t('showAllConversations')}</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  className={ctrl.pageErrorMessage || (isEmptyFiltered && ctrl.conversations.length > 0) ? 'secondary-btn' : 'primary-btn'}
                  onClick={() => ctrl.handleChangeView('contacts')}
                >
                  <Users size={16} />
                  <span>{ctrl.t('openContacts')}</span>
                </button>

                {isEmptyFiltered && ctrl.conversations.length === 0 ? (
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      ctrl.setConversationFilter('all')
                      ctrl.setQuery('')
                    }}
                  >
                    <FilterX size={16} />
                    <span>{ctrl.t('showAllConversations')}</span>
                  </button>
                ) : null}
              </div>
            </div>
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
          activeConversation={ctrl.activeConversation}
          draft={ctrl.draft}
          busyMessageId={ctrl.busyMessageId}
          focusedMessageId={ctrl.focusedMessageId}
          isBlocked={ctrl.activeConversation.blocked}
          isDetailOpen={ctrl.isDetailOpen}
          isSending={ctrl.isSending}
          shouldAutoScrollToLatest={ctrl.shouldAutoScrollToLatest}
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
          onAutoScrollComplete={() => ctrl.setShouldAutoScrollToLatest(false)}
          onToggleReaction={ctrl.handleToggleMessageReaction}
          onUploadAttachment={ctrl.handleUploadAttachment}
          onSearchMessages={ctrl.handleSearchMessages}
          onJumpToMessage={ctrl.handleJumpToMessage}
          onToggleDetails={() => ctrl.setIsDetailOpen((current) => !current)}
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
          onResetE2eeSession={ctrl.handleResetE2eeSession}
        />
        {ctrl.isDetailOpen ? (
          <button
            aria-label={ctrl.t('closeChatInfo')}
            className="detail-backdrop"
            onClick={() => ctrl.setIsDetailOpen(false)}
            type="button"
          />
        ) : null}
        <DetailPanel
          activeConversation={ctrl.activeConversation}
          busyAction={ctrl.busyConversationAction}
          callHistory={ctrl.activeCallHistory}
          hasActiveCall={Boolean(ctrl.activeCall)}
          onStartCall={ctrl.handleStartCall}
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
        {ctrl.profileContactToOpen && (
          <ContactProfile
            isClosing={ctrl.isProfileClosing}
            onClose={ctrl.closeContactProfile}
            onCallContact={ctrl.handleStartDirectCall}
            onOpenMutualModal={(targetId, targetName) => {
              setChatMutualModalUser({ id: targetId, name: targetName })
            }}
            onViewFullProfile={(user) => {
              ctrl.setProfileContactToOpen(null)
              setFullProfileUser(user)
              ctrl.handleChangeView('profile')
            }}
            user={ctrl.profileContactToOpen}
          />
        )}
        {chatMutualModalUser && (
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
        )}
      </main>
    )
  }

  return (
    <>
      {renderMainShell()}
      {renderCallOverlay()}
      {renderConfirmDialog()}
    </>
  )
}
