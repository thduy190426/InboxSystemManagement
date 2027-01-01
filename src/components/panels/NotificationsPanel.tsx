import '../../styles/core/notifications-redesign.css'
import '../../styles/core/rich-announcements.css'
import {
  AlertCircle,
  AtSign,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  HelpCircle,
  Inbox,
  Loader2,
  MessageCircle,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { fetchUpcomingMilestones } from '../../services/api/notificationApi'
import {
  isIosNonStandaloneBrowser,
  showBrowserNotification,
  type BrowserNotificationPermission,
} from '../../services/core/browserNotifications'
import type { AppNotification, ContactUser, Conversation } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { ConfirmDialog, type ConfirmDialogState } from '../ui/ConfirmDialog'
import {
  formatConversationLastTime,
  getConversationPreview,
  getResolvedConversationName,
} from '../../utils/inboxFormatters'
import { NotificationSection } from '../notifications/NotificationSection'
import { NotificationRowItem } from '../notifications/NotificationRowItem'
import { NotificationGuideModal } from '../notifications/NotificationGuideModal'
import { AnnouncementPreviewModal } from '../notifications/AnnouncementPreviewModal'
import { MilestoneHighlightsCard } from '../notifications/MilestoneHighlightsCard'
import { useAutoTour } from '../../features/tutorial'

export type NotificationTab = 'all' | 'unread' | 'messages' | 'requests'

type EnableBrowserResult = {
  granted: boolean
  pushEnabled: boolean
  reason?: string
}

type NotificationsPanelProps = {
  browserNotificationPermission: BrowserNotificationPermission
  currentUserId?: string | number | null
  conversations: Conversation[]
  friendRequests: ContactUser[]
  notifications: AppNotification[]
  hasMore?: boolean
  isLoading?: boolean
  isError?: boolean
  isLoadingMore?: boolean
  onRetry?: () => Promise<unknown> | void
  onLoadMore?: () => Promise<void> | void
  onEnableBrowserNotifications: () => Promise<EnableBrowserResult | void> | EnableBrowserResult | void
  onOpenContacts: () => void
  onOpenConversation: (conversationId: string) => void
  onOpenNotification: (notification: AppNotification) => void
  onMarkSingleAsRead?: (notificationId: string) => Promise<void> | void
  onMarkAllAsRead?: () => Promise<void> | void
  onDeleteNotification?: (notificationId: string) => Promise<void> | void
  onClearAllNotifications?: () => Promise<void> | void
  onAcceptFriendRequest?: (contactId: string) => Promise<void> | void
  onDeclineFriendRequest?: (contactId: string) => Promise<void> | void
}

export function NotificationsPanel({
  browserNotificationPermission,
  currentUserId,
  conversations,
  friendRequests,
  notifications,
  hasMore = false,
  isLoading = false,
  isError = false,
  isLoadingMore = false,
  onRetry,
  onLoadMore,
  onEnableBrowserNotifications,
  onOpenContacts,
  onOpenConversation,
  onOpenNotification,
  onMarkSingleAsRead,
  onMarkAllAsRead,
  onDeleteNotification,
  onClearAllNotifications,
  onAcceptFriendRequest,
  onDeclineFriendRequest,
}: NotificationsPanelProps) {
  const { t, i18n } = useTranslation('notifications')
  const { t: tPanels } = useTranslation('panels')
  const localeLanguage = i18n.resolvedLanguage || i18n.language || 'vi'
  const dateLocale = localeLanguage.startsWith('en') ? 'en-US' : 'vi-VN'

  const { data: upcomingMilestones = [] } = useQuery({
    queryKey: ['upcomingMilestones'],
    queryFn: () => fetchUpcomingMilestones(30),
    staleTime: 60_000,
  })

  const [activeTab, setActiveTab] = useState<NotificationTab>('all')
  const [isSyncing, setIsSyncing] = useState(false)
  const [isMarkingAll, setIsMarkingAll] = useState(false)
  useAutoTour('notifications', !isLoading, currentUserId)
  const [isClearing, setIsClearing] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null)
  const [showGuideModal, setShowGuideModal] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [previewAnnouncement, setPreviewAnnouncement] = useState<AppNotification | null>(null)
  const syncTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!showGuideModal) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowGuideModal(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showGuideModal])

  const unreadConversations = useMemo(
    () => conversations.filter((c) => c.unread > 0),
    [conversations],
  )
  const totalUnreadMessages = useMemo(
    () => unreadConversations.reduce((total, c) => total + c.unread, 0),
    [unreadConversations],
  )

  const {
    mentionNotifications,
    contactRequestNotifications,
    otherNotifications,
    unreadNotifications,
    unreadMentionNotifications,
    unreadContactRequestNotifications,
    unreadOtherNotifications,
  } = useMemo(() => {
    const mentions: typeof notifications = []
    const contactRequests: typeof notifications = []
    const others: typeof notifications = []
    const unreadAll: typeof notifications = []
    const unreadMentions: typeof notifications = []
    const unreadContactRequests: typeof notifications = []
    const unreadOthers: typeof notifications = []

    for (let i = 0; i < notifications.length; i += 1) {
      const n = notifications[i]
      const isUnread = !n.readAt
      if (isUnread) unreadAll.push(n)

      if (n.type === 'mention') {
        mentions.push(n)
        if (isUnread) unreadMentions.push(n)
      } else if (n.type === 'contact_request') {
        contactRequests.push(n)
        if (isUnread) unreadContactRequests.push(n)
      } else {
        others.push(n)
        if (isUnread) unreadOthers.push(n)
      }
    }

    return {
      mentionNotifications: mentions,
      contactRequestNotifications: contactRequests,
      otherNotifications: others,
      unreadNotifications: unreadAll,
      unreadMentionNotifications: unreadMentions,
      unreadContactRequestNotifications: unreadContactRequests,
      unreadOtherNotifications: unreadOthers,
    }
  }, [notifications])

  // Deduplicate live incoming friend requests against persistent contact_request notifications
  const uniquePendingFriendRequests = useMemo(() => {
    const actorIdsInNotifs = new Set(
      contactRequestNotifications.map((n) => n.actor?.id).filter(Boolean),
    )
    return friendRequests.filter((req) => !actorIdsInNotifs.has(req.id))
  }, [friendRequests, contactRequestNotifications])

  const totalUnreadNotificationsOnly = unreadNotifications.length
  const totalUnreadCount = totalUnreadMessages + unreadNotifications.length + uniquePendingFriendRequests.length
  const totalNotifications = totalUnreadMessages + uniquePendingFriendRequests.length + notifications.length

  const tabCounts = {
    all: totalNotifications,
    unread: totalUnreadCount,
    messages: totalUnreadMessages + mentionNotifications.length,
    requests: uniquePendingFriendRequests.length + contactRequestNotifications.length,
  }

  async function handleResync() {
    if (isSyncing) return
    setIsSyncing(true)
    try {
      const result = await onEnableBrowserNotifications()
      if (result && !result.granted) {
        toast.error(t('resyncError'))
      } else if (result && !result.pushEnabled && result.reason === 'register-failed') {
        toast.error(t('resyncError'))
      } else {
        if (!result) {
          showBrowserNotification(t('testNotificationTitle'), {
            body: t('testNotificationBody'),
            hiddenBody: t('hiddenPreviewBody'),
            tag: 'test-notification-' + Date.now(),
          })
        }
        toast.success(t('resyncSuccess'))
      }
    } catch {
      toast.error(t('resyncError'))
    } finally {
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current)
      }
      syncTimerRef.current = window.setTimeout(() => setIsSyncing(false), 600)
    }
  }

  async function handleMarkAll() {
    if (!onMarkAllAsRead || totalUnreadNotificationsOnly === 0 || isMarkingAll) return
    setIsMarkingAll(true)
    try {
      await onMarkAllAsRead()
    } finally {
      setIsMarkingAll(false)
    }
  }

  function handleOpenClearConfirm() {
    if (!onClearAllNotifications || notifications.length === 0) return
    setConfirmDialog({
      title: t('clearAllConfirmTitle'),
      description: t('clearAllConfirmDesc'),
      confirmLabel: t('clearAllConfirmBtn'),
      cancelLabel: t('cancel'),
      tone: 'danger',
      onConfirm: async () => {
        setIsClearing(true)
        try {
          await onClearAllNotifications()
        } finally {
          setIsClearing(false)
          setConfirmDialog(null)
        }
      },
    })
  }

  async function handleDeleteItem(notificationId: string) {
    if (!onDeleteNotification || deletingId) return
    setDeletingId(notificationId)
    try {
      await onDeleteNotification(notificationId)
    } finally {
      setDeletingId(null)
    }
  }

  async function handleInlineFriendAction(
    action: 'accept' | 'decline',
    contactId: string | null | undefined,
    itemKey: string,
  ) {
    if (!contactId || busyRequestId) {
      onOpenContacts()
      return
    }
    setBusyRequestId(itemKey)
    try {
      if (action === 'accept' && onAcceptFriendRequest) {
        await onAcceptFriendRequest(contactId)
      } else if (action === 'decline' && onDeclineFriendRequest) {
        await onDeclineFriendRequest(contactId)
      }
    } finally {
      setBusyRequestId(null)
    }
  }

  const displayedMentions = useMemo(
    () => (activeTab === 'unread' ? unreadMentionNotifications : mentionNotifications),
    [activeTab, unreadMentionNotifications, mentionNotifications],
  )

  const displayedContactRequests = useMemo(
    () => (activeTab === 'unread' ? unreadContactRequestNotifications : contactRequestNotifications),
    [activeTab, unreadContactRequestNotifications, contactRequestNotifications],
  )

  const displayedOtherNotifications = useMemo(
    () => (activeTab === 'unread' ? unreadOtherNotifications : otherNotifications),
    [activeTab, unreadOtherNotifications, otherNotifications],
  )

  const showUnreadConversationsSection =
    (activeTab === 'all' || activeTab === 'unread' || activeTab === 'messages') &&
    unreadConversations.length > 0

  const showMentionsSection =
    (activeTab === 'all' || activeTab === 'unread' || activeTab === 'messages') &&
    displayedMentions.length > 0

  const showRequestsSection =
    (activeTab === 'all' || activeTab === 'unread' || activeTab === 'requests') &&
    (uniquePendingFriendRequests.length > 0 || displayedContactRequests.length > 0)

  const showOtherSection =
    (activeTab === 'all' || activeTab === 'unread') &&
    displayedOtherNotifications.length > 0

  const showUpcomingMilestonesSection = activeTab === 'all' && upcomingMilestones.length > 0

  const isCurrentTabEmpty =
    (activeTab === 'unread' && totalUnreadCount === 0) ||
    (activeTab === 'all' && totalNotifications === 0 && upcomingMilestones.length === 0) ||
    (activeTab === 'messages' && unreadConversations.length === 0 && mentionNotifications.length === 0) ||
    (activeTab === 'requests' && uniquePendingFriendRequests.length === 0 && contactRequestNotifications.length === 0)

  const friendRequestByActorId = useMemo(
    () => new Map(friendRequests.map((f) => [f.id, f])),
    [friendRequests],
  )

  function handleNotificationClick(notification: AppNotification) {
    const isSupportTicketNotif =
      notification.type === 'system' &&
      !notification.actor?.id &&
      /SUP-[A-Z0-9]+|phiếu hỗ trợ|support ticket/i.test(
        `${notification.title || ''} ${notification.body || ''}`,
      )
    const isSystemAnnouncement =
      notification.type === 'system' &&
      !notification.actor?.id &&
      !notification.conversationId &&
      !notification.postId &&
      !notification.storyId &&
      !isSupportTicketNotif

    if (isSystemAnnouncement) {
      setPreviewAnnouncement(notification)
      if (!notification.readAt && onMarkSingleAsRead) {
        void onMarkSingleAsRead(notification.id)
      }
      return
    }

    onOpenNotification(notification)
  }

  function renderNotificationRow(notification: AppNotification) {
    const matchingFriendReq =
      notification.type === 'contact_request' && notification.actor?.id
        ? friendRequestByActorId.get(notification.actor.id) ?? null
        : null
    const canInlineFriendAction = Boolean(
      matchingFriendReq?.contactId && onAcceptFriendRequest && onDeclineFriendRequest,
    )

    return (
      <NotificationRowItem
        key={notification.id}
        notification={notification}
        language={localeLanguage}
        matchingFriendReq={matchingFriendReq}
        busyRequestId={busyRequestId}
        deletingId={deletingId}
        canInlineFriendAction={canInlineFriendAction}
        hasDeleteHandler={Boolean(onDeleteNotification)}
        onNotificationClick={handleNotificationClick}
        onInlineFriendAction={handleInlineFriendAction}
        onMarkSingleAsRead={onMarkSingleAsRead}
        onDeleteItem={handleDeleteItem}
        t={t}
      />
    )
  }

  const tabsOrder: NotificationTab[] = ['all', 'unread', 'messages', 'requests']

  function handleTabKeyDown(e: React.KeyboardEvent, tab: NotificationTab) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const idx = tabsOrder.indexOf(tab)
    const nextIdx =
      e.key === 'ArrowRight'
        ? (idx + 1) % tabsOrder.length
        : (idx - 1 + tabsOrder.length) % tabsOrder.length
    const nextTab = tabsOrder[nextIdx]
    setActiveTab(nextTab)
    document.getElementById(`np-tab-${nextTab}`)?.focus()
  }

  const iosNeedsInstall =
    browserNotificationPermission === 'unsupported' && isIosNonStandaloneBrowser()

  const pageRef = useRef<HTMLElement | null>(null)

  return (
    <section ref={pageRef} className="np-page" aria-labelledby="notifications-title">
      <div className="np-page-shell">
        <div className="np-page-head">
          <header className="np-page-header">
            <div className="np-hero-copy">
              <div className="np-page-kicker">
                <Bell size={12} />
                {t('kicker')}
              </div>
              <h1 id="notifications-title">{t('title')}</h1>
              <p className="np-page-subtitle">
                {totalUnreadCount > 0
                  ? t('summarySubtitle', { unread: totalUnreadCount, total: totalNotifications })
                  : t('summaryAllCaughtUp')}
              </p>
            </div>
            <div className="np-header-aside" data-tour="notifications-push-status">
          {browserNotificationPermission === 'granted' ? (
            <div className="np-push-badge-card is-granted" role="region" aria-label={t('browserGranted')}>
              <div className="np-push-status-wrap">
                <BellRing size={14} className="np-push-icon-active" />
                <span className="np-push-status-label">{t('browserGranted')}</span>
              </div>
              <div className="np-push-actions">
                <button
                  className="np-push-action-btn np-push-resync-btn"
                  disabled={isSyncing}
                  onClick={() => void handleResync()}
                  title={t('resyncTitle')}
                  type="button"
                >
                  <RefreshCw size={12} className={isSyncing ? 'np-spin' : ''} />
                  <span>{isSyncing ? t('resyncing') : t('resyncBtn')}</span>
                </button>
                <button
                  aria-label={t('troubleshootTitle')}
                  className="np-push-action-btn np-push-help-btn"
                  onClick={() => setShowGuideModal(true)}
                  title={t('troubleshootTitle')}
                  type="button"
                >
                  <HelpCircle size={13} />
                </button>
              </div>
            </div>
          ) : browserNotificationPermission === 'denied' ? (
            <div className="np-push-badge-card is-denied" role="region" aria-label={t('browserDenied')}>
              <div className="np-push-status-wrap">
                <BellOff size={15} className="np-push-icon-denied" />
                <span className="np-push-status-label">{t('browserDenied')}</span>
              </div>
              <button
                className="np-push-action-btn np-push-unblock-btn"
                onClick={() => setShowGuideModal(true)}
                title={t('troubleshootTitle')}
                type="button"
              >
                <ShieldAlert size={13} />
                <span>{t('unblockBtn')}</span>
              </button>
            </div>
          ) : browserNotificationPermission === 'unsupported' ? (
            <div className="np-push-badge-card is-unsupported">
              <BellOff size={15} />
              <span>
                {iosNeedsInstall
                  ? t('iosInstallRequired', {
                      defaultValue: 'Trên iOS, hãy thêm vào Màn hình chính để bật thông báo đẩy.',
                    })
                  : t('browserUnsupported')}
              </span>
            </div>
          ) : (
            <button
              className="np-push-cta-btn"
              onClick={() => void onEnableBrowserNotifications()}
              type="button"
            >
              <Bell size={15} className="np-bell-shake" />
              <span>{t('browserEnable')}</span>
            </button>
          )}

          {totalNotifications > 0 && (
            <span className="np-total-badge">{totalNotifications}</span>
          )}
        </div>
      </header>

      <div className="np-toolbar">
        <div className="np-tabs" data-tour="notifications-tabs" role="tablist" aria-label={t('kicker')}>
          <button
            aria-controls="np-tabpanel"
            aria-selected={activeTab === 'all'}
            className={`np-tab-btn ${activeTab === 'all' ? 'is-active' : ''}`}
            id="np-tab-all"
            onClick={() => setActiveTab('all')}
            onKeyDown={(e) => handleTabKeyDown(e, 'all')}
            role="tab"
            tabIndex={activeTab === 'all' ? 0 : -1}
            type="button"
          >
            <Inbox size={14} />
            <span>{t('tabAll')}</span>
            {tabCounts.all > 0 && <span className="np-tab-badge">{tabCounts.all}</span>}
          </button>
          <button
            aria-controls="np-tabpanel"
            aria-selected={activeTab === 'unread'}
            className={`np-tab-btn ${activeTab === 'unread' ? 'is-active' : ''}`}
            id="np-tab-unread"
            onClick={() => setActiveTab('unread')}
            onKeyDown={(e) => handleTabKeyDown(e, 'unread')}
            role="tab"
            tabIndex={activeTab === 'unread' ? 0 : -1}
            type="button"
          >
            <BellRing size={14} />
            <span>{t('tabUnread')}</span>
            {tabCounts.unread > 0 && (
              <span className="np-tab-badge np-tab-badge--accent">{tabCounts.unread}</span>
            )}
          </button>
          <button
            aria-controls="np-tabpanel"
            aria-selected={activeTab === 'messages'}
            className={`np-tab-btn ${activeTab === 'messages' ? 'is-active' : ''}`}
            id="np-tab-messages"
            onClick={() => setActiveTab('messages')}
            onKeyDown={(e) => handleTabKeyDown(e, 'messages')}
            role="tab"
            tabIndex={activeTab === 'messages' ? 0 : -1}
            type="button"
          >
            <MessageCircle size={14} />
            <span>{t('tabMessages')}</span>
            {tabCounts.messages > 0 && <span className="np-tab-badge">{tabCounts.messages}</span>}
          </button>
          <button
            aria-controls="np-tabpanel"
            aria-selected={activeTab === 'requests'}
            className={`np-tab-btn ${activeTab === 'requests' ? 'is-active' : ''}`}
            id="np-tab-requests"
            onClick={() => setActiveTab('requests')}
            onKeyDown={(e) => handleTabKeyDown(e, 'requests')}
            role="tab"
            tabIndex={activeTab === 'requests' ? 0 : -1}
            type="button"
          >
            <UserPlus size={14} />
            <span>{t('tabRequests')}</span>
            {tabCounts.requests > 0 && <span className="np-tab-badge">{tabCounts.requests}</span>}
          </button>
        </div>

        <div className="np-toolbar-actions" data-tour="notifications-toolbar-actions">
          <button
            className="np-toolbar-btn np-toolbar-btn--primary"
            disabled={totalUnreadNotificationsOnly === 0 || isMarkingAll}
            onClick={() => void handleMarkAll()}
            title={t('markAllAsRead')}
            type="button"
          >
            <CheckCheck size={15} className={isMarkingAll ? 'np-spin' : ''} />
            <span>{t('markAllAsRead')}</span>
          </button>

          <button
            className="np-toolbar-btn np-toolbar-btn--danger"
            disabled={notifications.length === 0 || isClearing}
            onClick={handleOpenClearConfirm}
            title={t('clearAll')}
            type="button"
          >
            <Trash2 size={15} className={isClearing ? 'np-spin' : ''} />
            <span>{t('clearAll')}</span>
          </button>
        </div>
      </div>
    </div>

      <main className="np-page-body">
        <div
          key={activeTab}
          aria-labelledby={`np-tab-${activeTab}`}
          className="ui-tab-pane-enter"
          data-tour="notifications-feed"
          id="np-tabpanel"
          role="tabpanel"
        >
        {isLoading && notifications.length === 0 ? (
          <div className="np-empty-card">
            <div className="np-empty-card-icon">
              <Loader2 size={32} className="np-spin" />
            </div>
            <h3>{t('loading', { defaultValue: 'Đang tải thông báo' })}</h3>
          </div>
        ) : isError && notifications.length === 0 ? (
          <div className="np-empty-card" role="alert">
            <div className="np-empty-card-icon">
              <AlertCircle size={32} />
            </div>
            <h3>{t('loadError', { defaultValue: 'Không thể tải danh sách thông báo' })}</h3>
            {onRetry && (
              <button
                className="np-toolbar-btn np-toolbar-btn--primary np-retry-btn"
                onClick={() => void onRetry()}
                type="button"
              >
                <RotateCw size={14} />
                <span>{t('retryBtn', { defaultValue: 'Thử lại' })}</span>
              </button>
            )}
          </div>
        ) : isCurrentTabEmpty ? (
          <div className="np-empty-card">
            <div className="np-empty-card-icon">
              {activeTab === 'unread' ? (
                <CheckCheck size={36} strokeWidth={1.5} />
              ) : activeTab === 'requests' ? (
                <UserPlus size={36} strokeWidth={1.5} />
              ) : activeTab === 'messages' ? (
                <MessageCircle size={36} strokeWidth={1.5} />
              ) : (
                <Inbox size={36} strokeWidth={1.5} />
              )}
            </div>
            <h3>
              {activeTab === 'unread'
                ? t('unreadEmpty')
                : activeTab === 'requests'
                ? t('friendRequestsEmpty')
                : activeTab === 'messages'
                ? t('unreadMessagesEmpty')
                : t('allEmpty')}
            </h3>
          </div>
        ) : (
          <>
            <div className="np-grid">
              {showUpcomingMilestonesSection && (
                <MilestoneHighlightsCard
                  milestones={upcomingMilestones}
                  onOpenConversation={onOpenConversation}
                  onOpenContacts={onOpenContacts}
                />
              )}
              {showUnreadConversationsSection && (
                <NotificationSection
                  icon={<MessageCircle size={15} />}
                  title={t('unreadMessagesTitle')}
                  count={totalUnreadMessages}
                  emptyText={t('unreadMessagesEmpty')}
                >
                  {unreadConversations.map((conversation) => (
                    <button
                      className="np-row"
                      key={conversation.id}
                      onClick={() => onOpenConversation(conversation.id)}
                      type="button"
                    >
                      <div className="np-row-avatar">
                        <AvatarFallback name={getResolvedConversationName(conversation, tPanels)} src={conversation.avatar} />
                      </div>
                      <div className="np-row-content">
                        <strong>{getResolvedConversationName(conversation, tPanels)}</strong>
                        <span>{getConversationPreview(conversation, tPanels, localeLanguage)}</span>
                        <small>{formatConversationLastTime(conversation, dateLocale)}</small>
                      </div>
                      <span className="np-badge">{conversation.unread}</span>
                    </button>
                  ))}
                </NotificationSection>
              )}

              {showMentionsSection && (
                <NotificationSection
                  icon={<AtSign size={15} />}
                  title={t('mentionsTitle')}
                  count={displayedMentions.length}
                  emptyText={t('mentionsEmpty')}
                >
                  {displayedMentions.map((notification) => renderNotificationRow(notification))}
                </NotificationSection>
              )}

              {showRequestsSection && (
                <NotificationSection
                  icon={<UserPlus size={15} />}
                  title={t('friendRequestsTitle')}
                  count={uniquePendingFriendRequests.length + displayedContactRequests.length}
                  emptyText={t('friendRequestsEmpty')}
                >
                  {uniquePendingFriendRequests.map((request) => {
                    const isBusyReq = busyRequestId === request.id
                    return (
                      <div className="np-row np-row--wrap" key={request.id}>
                        <button
                          className="np-row-main-btn"
                          onClick={onOpenContacts}
                          type="button"
                        >
                          <div className="np-row-avatar">
                            <AvatarFallback name={request.displayName || request.fullName} src={request.avatarUrl} />
                          </div>
                          <div className="np-row-content">
                            <strong>{request.displayName || request.fullName}</strong>
                            <span>{t('wantsToConnect')}</span>
                            <small>{t('contactRequestNotificationLabel')}</small>
                          </div>
                        </button>
                        <div className="np-row-actions">
                          {request.contactId && onAcceptFriendRequest && onDeclineFriendRequest && (
                            <div className="np-inline-req-actions">
                              <button
                                aria-label={t('acceptReqBtn', { defaultValue: 'Chấp nhận' })}
                                className="np-inline-req-btn np-inline-req-btn--accept"
                                disabled={isBusyReq}
                                onClick={() =>
                                  void handleInlineFriendAction('accept', request.contactId, request.id)
                                }
                                  title={t('acceptReqBtn', { defaultValue: 'Chấp nhận' })}
                                  type="button"
                                >
                                  <UserCheck size={17} />
                                </button>
                                <button
                                  aria-label={t('declineReqBtn', { defaultValue: 'Từ chối' })}
                                  className="np-inline-req-btn np-inline-req-btn--decline"
                                  disabled={isBusyReq}
                                  onClick={() =>
                                    void handleInlineFriendAction('decline', request.contactId, request.id)
                                  }
                                  title={t('declineReqBtn', { defaultValue: 'Từ chối' })}
                                  type="button"
                                >
                                  <X size={17} />
                              </button>
                            </div>
                          )}
                          <span className="np-badge">1</span>
                        </div>
                      </div>
                    )
                  })}
                  {displayedContactRequests.map((notification) => renderNotificationRow(notification))}
                </NotificationSection>
              )}

              {showOtherSection && (
                <NotificationSection
                  icon={<Bell size={15} />}
                  title={t('systemNotificationsTitle')}
                  count={displayedOtherNotifications.length}
                  emptyText={t('allEmpty')}
                >
                  {displayedOtherNotifications.map((notification) => renderNotificationRow(notification))}
                </NotificationSection>
              )}
            </div>
          </>
        )}
        </div>
      </main>

      {hasMore && onLoadMore ? (
        <div className="np-footer-actions" style={{ display: 'flex', justifyContent: 'center', marginTop: '4px' }}>
          <button
            className="np-toolbar-btn np-footer-load-more"
            disabled={isLoadingMore}
            onClick={() => void onLoadMore()}
            type="button"
          >
            {isLoadingMore ? (
              <>
                <Loader2 size={14} className="np-spin" />
                <span>{t('loading', { defaultValue: 'Đang tải' })}</span>
              </>
            ) : (
              <span>{t('loadMore', { defaultValue: 'Xem thêm thông báo' })}</span>
            )}
          </button>
        </div>
      ) : null}
      </div>

      <NotificationGuideModal
        isOpen={showGuideModal}
        isSyncing={isSyncing}
        onClose={() => setShowGuideModal(false)}
        onResync={handleResync}
        t={t}
      />

      <AnnouncementPreviewModal
        notification={previewAnnouncement}
        language={localeLanguage}
        onClose={() => setPreviewAnnouncement(null)}
      />

      {confirmDialog && (
        <ConfirmDialog
          dialog={confirmDialog}
          isWorking={isClearing}
          onCancel={() => setConfirmDialog(null)}
          onConfirm={async () => {
            if (confirmDialog.onConfirm) {
              await confirmDialog.onConfirm()
            }
          }}
        />
      )}
    </section>
  )
}
