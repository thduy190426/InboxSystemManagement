import {
  AlertCircle,
  AtSign,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  Heart,
  HelpCircle,
  Inbox,
  Loader2,
  MessageCircle,
  PhoneMissed,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  isIosNonStandaloneBrowser,
  showBrowserNotification,
  type BrowserNotificationPermission,
} from '../../services/core/browserNotifications'
import type { AppNotification, ContactUser, Conversation } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { ConfirmDialog, type ConfirmDialogState } from '../ui/ConfirmDialog'

export type NotificationTab = 'all' | 'unread' | 'messages' | 'requests'

type EnableBrowserResult = {
  granted: boolean
  pushEnabled: boolean
  reason?: string
}

type NotificationsPanelProps = {
  browserNotificationPermission: BrowserNotificationPermission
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

type NotificationSectionProps = {
  icon: React.ReactNode
  title: string
  count: number
  emptyText: string
  children: React.ReactNode
}

function NotificationSection({ icon, title, count, emptyText, children }: NotificationSectionProps) {
  return (
    <section className="np-section">
      <div className="np-section-header">
        <span className="np-section-icon">{icon}</span>
        <h2>{title}</h2>
        <span className="np-section-count">{count}</span>
      </div>
      <div className="np-section-body">
        {count > 0 ? children : (
          <div className="np-empty">
            <Bell size={26} strokeWidth={1.5} />
            <span>{emptyText}</span>
          </div>
        )}
      </div>
    </section>
  )
}

const notificationTimeFormatCache = new Map<string, Intl.DateTimeFormat>()
const notificationDateTimeFormatCache = new Map<string, Intl.DateTimeFormat>()

function getCachedTimeFormatter(locale: string) {
  let formatter = notificationTimeFormatCache.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })
    notificationTimeFormatCache.set(locale, formatter)
  }
  return formatter
}

function getCachedDateTimeFormatter(locale: string) {
  let formatter = notificationDateTimeFormatCache.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    notificationDateTimeFormatCache.set(locale, formatter)
  }
  return formatter
}

function formatNotificationTimestamp(createdAt: string | undefined, fallbackTime: string, language: string) {
  if (!createdAt) return fallbackTime || ''
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) return fallbackTime || ''
  const locale = language?.startsWith('en') ? 'en-US' : 'vi-VN'
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (sameDay) {
    return getCachedTimeFormatter(locale).format(date)
  }
  return getCachedDateTimeFormatter(locale).format(date)
}

function formatNotificationDisplay(
  notification: AppNotification,
  t: (key: string, options?: Record<string, unknown>) => string,
) {
  let actorName = notification.actor?.fullName?.trim() || ''
  if (!actorName && notification.title) {
    const match = notification.title.match(
      /^(.*?)(?:\s+(?:đã gửi lời mời kết bạn!|sent you a friend request!|đã chấp nhận lời mời kết bạn!|accepted your friend request!|đã nhắc đến bạn!|mentioned you!|đã thả cảm xúc|reacted to|đã trả lời tin của bạn|replied to your story))/i,
    )
    if (match && match[1]) {
      actorName = match[1].trim()
    }
  }

  const isContactReq = notification.type === 'contact_request'
  const isContactAccepted = notification.type === 'contact_accepted'
  const isMention = notification.type === 'mention'
  const isReaction = notification.type === 'reaction'
  const isStoryReply = notification.type === 'story_reply'
  const isStoryReaction = notification.type === 'story_reaction'
  const isCallNotification = notification.type === 'call'

  let title = notification.title
  if (isContactReq) {
    title = actorName ? t('contactRequestTitle', { name: actorName }) : t('friendRequestsTitle')
  } else if (isContactAccepted) {
    title = actorName
      ? t('contactAcceptedTitle', {
          name: actorName,
          defaultValue: `${actorName} đã chấp nhận lời mời kết bạn!`,
        })
      : t('contactAcceptedGeneric', { defaultValue: 'Lời mời kết bạn đã được chấp nhận!' })
  } else if (isMention) {
    title = actorName ? t('mentionTitle', { name: actorName }) : t('mentionsTitle')
  } else if (isReaction) {
    title = actorName
      ? t('reactionTitle', { name: actorName })
      : notification.title
  } else if (isStoryReply) {
    title = actorName
      ? t('storyReplyTitle', { name: actorName, defaultValue: `${actorName} đã trả lời tin của bạn!` })
      : notification.title
  } else if (isStoryReaction) {
    title = actorName
      ? t('storyReactionTitle', { name: actorName, defaultValue: `${actorName} đã thả cảm xúc vào tin của bạn!` })
      : notification.title
  } else if (isCallNotification) {
    title = actorName
      ? t('missedCallNotifTitle', { name: actorName, defaultValue: `${actorName} — Cuộc gọi nhỡ` })
      : notification.title
  }

  let body = notification.body
  if (isContactReq) {
    body = t('wantsToConnect')
  } else if (isContactAccepted && (!body || body === 'Hai bạn đã trở thành bạn bè.')) {
    body = t('nowFriendsDesc', { defaultValue: 'Hai bạn đã trở thành bạn bè.' })
  } else if (isCallNotification && (!body || body === 'Cuộc gọi nhỡ')) {
    body = t('missedCallBody', { defaultValue: 'Cuộc gọi nhỡ' })
  }

  let category = ''
  if (isContactReq || isContactAccepted) {
    category = t('contactRequestNotificationLabel')
  } else if (isStoryReply || isStoryReaction) {
    category = t('storyCategoryLabel', { defaultValue: 'Tin 24h' })
  } else if (notification.conversationName && notification.conversationName !== 'Hội thoại') {
    category = notification.conversationName
  } else if (notification.conversationId || isMention) {
    category = t('defaultConversation')
  } else {
    category = t('systemNotificationsTitle')
  }

  return {
    actorName: actorName || notification.actor?.fullName || notification.conversationName || '?',
    title,
    body,
    category,
  }
}

const SWIPE_DELETE_THRESHOLD = 88
const SWIPE_START_SLOP = 8

function SwipeableNotificationRow({
  disabled = false,
  deleteLabel,
  onDelete,
  children,
}: {
  disabled?: boolean
  deleteLabel: string
  onDelete?: () => Promise<void> | void
  children: ReactNode
}) {
  const [offsetX, setOffsetX] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const [isRemoving, setIsRemoving] = useState(false)

  const gestureRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    startTime: number
    locked: 'none' | 'horizontal' | 'vertical'
  } | null>(null)
  const didSwipeRef = useRef(false)
  const dismissTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current) {
        window.clearTimeout(dismissTimerRef.current)
      }
    }
  }, [])

  function computeDampedOffset(dx: number): number {
    if (dx >= 0) return 0
    const abs = Math.abs(dx)
    if (abs <= 116) return -abs
    return -(116 + (abs - 116) * 0.32)
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || !onDelete || isRemoving) return
    if (event.pointerType === 'mouse' && event.button !== 0) return

    const targetEl = event.target as HTMLElement | null
    if (targetEl?.closest('.np-row-actions, .np-row-action-btn, .np-row-delete-btn, .np-inline-req-btn')) {
      return
    }

    didSwipeRef.current = false
    gestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startTime: performance.now(),
      locked: 'none',
    }
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId || isRemoving) return

    const dx = event.clientX - gesture.startX
    const dy = event.clientY - gesture.startY

    if (gesture.locked === 'vertical') return

    if (gesture.locked === 'none') {
      if (Math.abs(dy) > SWIPE_START_SLOP && Math.abs(dy) > Math.abs(dx)) {
        gesture.locked = 'vertical'
        gestureRef.current = null
        return
      }
      if (dx < -SWIPE_START_SLOP && Math.abs(dx) >= Math.abs(dy)) {
        gesture.locked = 'horizontal'
        didSwipeRef.current = true
        setIsDragging(true)
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Ignore browsers rejecting synthetic capture
        }
      } else {
        return
      }
    }

    setOffsetX(computeDampedOffset(dx))
  }

  function finishSwipe(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    gestureRef.current = null

    if (gesture.locked !== 'horizontal') {
      setIsDragging(false)
      setOffsetX(0)
      return
    }

    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // Ignore release errors
    }

    const dx = event.clientX - gesture.startX
    const finalOffset = computeDampedOffset(dx)
    const elapsed = Math.max(16, performance.now() - gesture.startTime)
    const velocityX = dx / elapsed
    const shouldDelete =
      finalOffset <= -SWIPE_DELETE_THRESHOLD || (velocityX < -0.55 && finalOffset <= -42)

    setIsDragging(false)

    if (shouldDelete && onDelete) {
      setIsRemoving(true)
      setOffsetX(-420)
      dismissTimerRef.current = window.setTimeout(() => {
        Promise.resolve(onDelete()).catch(() => {
          setIsRemoving(false)
          setOffsetX(0)
        })
      }, 210)
    } else {
      setOffsetX(0)
    }
  }

  const progress = Math.min(1, Math.abs(offsetX) / SWIPE_DELETE_THRESHOLD)
  const isArmed = Math.abs(offsetX) >= SWIPE_DELETE_THRESHOLD || isRemoving
  const showBackdrop = offsetX < -2 || isRemoving

  return (
    <div className={`np-swipe-shell${isRemoving ? ' is-removing' : ''}`}>
      {showBackdrop && (
        <div
          aria-hidden="true"
          className={`np-swipe-backdrop${isArmed ? ' is-armed' : ''}`}
          style={{ opacity: isRemoving ? 1 : Math.max(0.25, progress) }}
        >
          <div
            className="np-swipe-backdrop-content"
            style={{
              transform: `scale(${isArmed ? 1.06 : 0.9 + progress * 0.14})`,
            }}
          >
            <Trash2 size={18} />
            <span>{deleteLabel}</span>
          </div>
        </div>
      )}

      <div
        className={`np-swipe-card${isDragging ? ' is-dragging' : ''}`}
        onClickCapture={(event) => {
          if (didSwipeRef.current) {
            didSwipeRef.current = false
            event.preventDefault()
            event.stopPropagation()
          }
        }}
        onPointerCancel={finishSwipe}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishSwipe}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          opacity: isRemoving ? 0 : 1,
        }}
      >
        {children}
      </div>
    </div>
  )
}

export function NotificationsPanel({
  browserNotificationPermission,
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

  const [activeTab, setActiveTab] = useState<NotificationTab>('all')
  const [isSyncing, setIsSyncing] = useState(false)
  const [isMarkingAll, setIsMarkingAll] = useState(false)
  const [isClearing, setIsClearing] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null)
  const [showGuideModal, setShowGuideModal] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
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

  const mentionNotifications = useMemo(
    () => notifications.filter((n) => n.type === 'mention'),
    [notifications],
  )

  const contactRequestNotifications = useMemo(
    () => notifications.filter((n) => n.type === 'contact_request'),
    [notifications],
  )

  // Deduplicate live incoming friend requests against persistent contact_request notifications
  const uniquePendingFriendRequests = useMemo(() => {
    const actorIdsInNotifs = new Set(
      contactRequestNotifications.map((n) => n.actor?.id).filter(Boolean),
    )
    return friendRequests.filter((req) => !actorIdsInNotifs.has(req.id))
  }, [friendRequests, contactRequestNotifications])

  const otherNotifications = useMemo(
    () =>
      notifications.filter(
        (n) => n.type !== 'mention' && n.type !== 'contact_request',
      ),
    [notifications],
  )

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.readAt),
    [notifications],
  )

  const unreadMentionNotifications = useMemo(
    () => mentionNotifications.filter((n) => !n.readAt),
    [mentionNotifications],
  )

  const unreadContactRequestNotifications = useMemo(
    () => contactRequestNotifications.filter((n) => !n.readAt),
    [contactRequestNotifications],
  )

  const unreadOtherNotifications = useMemo(
    () => otherNotifications.filter((n) => !n.readAt),
    [otherNotifications],
  )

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

  const isCurrentTabEmpty =
    (activeTab === 'unread' && totalUnreadCount === 0) ||
    (activeTab === 'all' && totalNotifications === 0) ||
    (activeTab === 'messages' && unreadConversations.length === 0 && mentionNotifications.length === 0) ||
    (activeTab === 'requests' && uniquePendingFriendRequests.length === 0 && contactRequestNotifications.length === 0)

  const friendRequestByActorId = useMemo(
    () => new Map(friendRequests.map((f) => [f.id, f])),
    [friendRequests],
  )

  function handleNotificationClick(notification: AppNotification) {
    onOpenNotification(notification)
  }

  function renderNotificationRow(notification: AppNotification) {
    const display = formatNotificationDisplay(notification, t)
    const timeText = formatNotificationTimestamp(notification.createdAt, notification.time, i18n.language)
    const matchingFriendReq =
      notification.type === 'contact_request' && notification.actor?.id
        ? friendRequestByActorId.get(notification.actor.id) ?? null
        : null
    const canInlineFriendAction = Boolean(
      matchingFriendReq?.contactId && onAcceptFriendRequest && onDeclineFriendRequest,
    )
    const isBusyReq = busyRequestId === notification.id

    return (
      <SwipeableNotificationRow
        deleteLabel={t('deleteShort', { defaultValue: 'Xóa' })}
        disabled={deletingId === notification.id || !onDeleteNotification}
        key={notification.id}
        onDelete={onDeleteNotification ? () => handleDeleteItem(notification.id) : undefined}
      >
        <div className={`np-row np-row--wrap${!notification.readAt ? ' np-row--unread' : ''}`}>
          <button
            className="np-row-main-btn"
            onClick={() => handleNotificationClick(notification)}
            type="button"
          >
            <div className="np-row-avatar">
              <AvatarFallback
                name={display.actorName}
                src={notification.actor?.avatarUrl || notification.conversationAvatar}
              />
              {!notification.readAt && <span className="np-unread-dot" />}
            </div>
            <div className="np-row-content">
              <strong>{display.title}</strong>
              <span>{display.body}</span>
              <small>
                {display.category}
                {timeText ? ` · ${timeText}` : ''}
              </small>
            </div>
          </button>

          <div className="np-row-actions">
            {canInlineFriendAction && (
              <div className="np-inline-req-actions">
                <button
                  aria-label={t('acceptReqBtn', { defaultValue: 'Chấp nhận' })}
                  className="np-inline-req-btn np-inline-req-btn--accept"
                  disabled={isBusyReq}
                  onClick={() =>
                    void handleInlineFriendAction('accept', matchingFriendReq?.contactId, notification.id)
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
                    void handleInlineFriendAction('decline', matchingFriendReq?.contactId, notification.id)
                  }
                  title={t('declineReqBtn', { defaultValue: 'Từ chối' })}
                  type="button"
                >
                  <X size={17} />
                </button>
              </div>
            )}

            {notification.type === 'call' && (
              <span className="np-call-badge" title={t('missedCallNotifBadge', { defaultValue: 'Cuộc gọi nhỡ' })}>
                <PhoneMissed size={16} />
              </span>
            )}
            {(notification.type === 'reaction' || notification.type === 'story_reaction') && (
              <span className="np-call-badge" aria-hidden="true">
                <Heart size={16} />
              </span>
            )}
            {notification.type === 'story_reply' && (
              <span className="np-call-badge" aria-hidden="true">
                <Sparkles size={16} />
              </span>
            )}

            {!notification.readAt && onMarkSingleAsRead && (
              <button
                aria-label={t('markAsRead')}
                className="np-row-action-btn np-row-read-btn"
                onClick={() => void onMarkSingleAsRead(notification.id)}
                title={t('markAsRead')}
                type="button"
              >
                <Check size={17} />
              </button>
            )}

            {!notification.readAt && (
              <span className="np-badge" title={t('tabUnread')}>
                1
              </span>
            )}

            <button
              className="np-row-action-btn np-row-delete-btn"
              disabled={deletingId === notification.id}
              onClick={() => void handleDeleteItem(notification.id)}
              title={t('deleteNotification')}
              type="button"
              aria-label={t('deleteNotification')}
            >
              <Trash2 size={17} className={deletingId === notification.id ? 'np-spin' : ''} />
            </button>
          </div>
        </div>
      </SwipeableNotificationRow>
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

  return (
    <section className="np-page" aria-labelledby="notifications-title">
      <header className="np-page-header">
        <div>
          <div className="np-page-kicker">
            <Bell size={12} />
            {t('kicker')}
          </div>
          <h1 id="notifications-title">{t('title')}</h1>
        </div>
        <div className="np-header-aside">
          {browserNotificationPermission === 'granted' ? (
            <div className="np-push-badge-card is-granted" role="region" aria-label={t('browserGranted')}>
              <div className="np-push-status-wrap">
                <span className="np-status-dot-wrap" aria-hidden="true">
                  <span className="np-status-dot-ping" />
                  <span className="np-status-dot" />
                </span>
                <BellRing size={15} className="np-push-icon-active" />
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
                  <RefreshCw size={13} className={isSyncing ? 'np-spin' : ''} />
                  <span>{isSyncing ? t('resyncing') : t('resyncBtn')}</span>
                </button>
                <button
                  aria-label={t('troubleshootTitle')}
                  className="np-push-action-btn np-push-help-btn"
                  onClick={() => setShowGuideModal(true)}
                  title={t('troubleshootTitle')}
                  type="button"
                >
                  <HelpCircle size={14} />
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
        <div className="np-tabs" role="tablist" aria-label={t('kicker')}>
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

        <div className="np-toolbar-actions">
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

      <div
        key={activeTab}
        aria-labelledby={`np-tab-${activeTab}`}
        className="ui-tab-pane-enter"
        id="np-tabpanel"
        role="tabpanel"
      >
        {isLoading && notifications.length === 0 ? (
          <div className="np-empty-card">
            <div className="np-empty-card-icon">
              <Loader2 size={32} className="np-spin" />
            </div>
            <h3>{t('loading', { defaultValue: 'Đang tải thông báo...' })}</h3>
          </div>
        ) : isError && notifications.length === 0 ? (
          <div className="np-empty-card" role="alert">
            <div className="np-empty-card-icon">
              <AlertCircle size={32} />
            </div>
            <h3>{t('loadError', { defaultValue: 'Không thể tải danh sách thông báo!' })}</h3>
            {onRetry && (
              <button
                className="np-toolbar-btn np-toolbar-btn--primary"
                onClick={() => void onRetry()}
                style={{ marginTop: '12px' }}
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
                        <AvatarFallback name={conversation.name} src={conversation.avatar} />
                      </div>
                      <div className="np-row-content">
                        <strong>{conversation.name}</strong>
                        <span>{conversation.lastMessage}</span>
                        <small>{conversation.lastTime}</small>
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

            {hasMore && onLoadMore && (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: '18px' }}>
                <button
                  className="np-toolbar-btn"
                  disabled={isLoadingMore}
                  onClick={() => void onLoadMore()}
                  type="button"
                >
                  {isLoadingMore ? (
                    <>
                      <Loader2 size={14} className="np-spin" />
                      <span>{t('loading', { defaultValue: 'Đang tải...' })}</span>
                    </>
                  ) : (
                    <span>{t('loadMore', { defaultValue: 'Xem thêm thông báo' })}</span>
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {showGuideModal && (
        <div className="np-guide-backdrop" role="presentation" onClick={() => setShowGuideModal(false)}>
          <div
            className="np-guide-modal animate-in"
            role="dialog"
            aria-modal="true"
            aria-labelledby="np-guide-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="np-guide-header">
              <div className="np-guide-header-icon">
                <BellRing size={22} />
              </div>
              <div style={{ flex: 1, minWidth: 0, paddingRight: '24px' }}>
                <h3 id="np-guide-title">{t('guideModalTitle')}</h3>
                <p>{t('guideModalDesc')}</p>
              </div>
              <button
                className="np-guide-close-btn"
                onClick={() => setShowGuideModal(false)}
                type="button"
                aria-label={t('closeGuide')}
              >
                <X size={18} />
              </button>
            </div>

            <div className="np-guide-steps">
              <div className="np-guide-step-card">
                <span className="np-step-number">1</span>
                <div className="np-step-text">
                  <strong>{t('guideStep1')}</strong>
                  <small>{t('guideStep1Desc')}</small>
                </div>
              </div>

              <div className="np-guide-step-card">
                <span className="np-step-number">2</span>
                <div className="np-step-text">
                  <strong>{t('guideStep2')}</strong>
                  <small>{t('guideStep2Desc')}</small>
                </div>
              </div>

              <div className="np-guide-step-card">
                <span className="np-step-number">3</span>
                <div className="np-step-text">
                  <strong>{t('guideStep3')}</strong>
                  <small>{t('guideStep3Desc')}</small>
                </div>
              </div>
            </div>

            <div className="np-guide-footer">
              <button
                className="np-guide-btn-test"
                disabled={isSyncing}
                onClick={() => void handleResync()}
                type="button"
              >
                <RefreshCw size={15} className={isSyncing ? 'np-spin' : ''} />
                <span>{isSyncing ? t('resyncing') : t('sendTestBtn')}</span>
              </button>
              <button
                className="np-guide-btn-close"
                onClick={() => setShowGuideModal(false)}
                type="button"
              >
                {t('closeGuide')}
              </button>
            </div>
          </div>
        </div>
      )}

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
