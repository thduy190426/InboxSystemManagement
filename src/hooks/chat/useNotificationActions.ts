import { useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { TFunction } from 'i18next'
import { toAppPath } from '../../services/core/appRoutes'
import {
  registerWebPushSubscription,
  requestBrowserNotificationPermission,
  showBrowserNotification,
  type BrowserNotificationPermission,
} from '../../services/core/browserNotifications'
import { updateNotificationPrefs } from '../../services/storage/notificationPrefs'
import { acceptFriendRequest, declineFriendRequest, fetchFriends } from '../../services/api/contactApi'
import {
  clearAllNotifications,
  deleteNotification,
  fetchNotifications,
  fetchNotificationsPage,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../services/api/notificationApi'
import type { AppNotification, ContactUser } from '../../types'
import { getErrorMessage } from '../../utils/errorMessage'

type UseNotificationActionsParams = {
  notifications: AppNotification[]
  notificationsHasMore: boolean
  hasSyncedWebPushRef: MutableRefObject<boolean>
  pushToast: (text: string, tone?: 'info' | 'error', id?: string) => void
  setBrowserNotificationPermission: Dispatch<SetStateAction<BrowserNotificationPermission>>
  setFriendRequests: Dispatch<SetStateAction<ContactUser[]>>
  setFriends: Dispatch<SetStateAction<ContactUser[]>>
  setNotifications: Dispatch<SetStateAction<AppNotification[]>>
  setNotificationsHasMore: (hasMore: boolean) => void
  handleAcceptedFriend: (conversationId: string) => Promise<void>
  handleOpenContacts: () => void
  handleOpenProfile: (profileUserId?: string | null) => void
  handleSelectConversation: (conversationId: string) => void
  handleSelectConversationMessage: (conversationId: string, messageId: string) => void
  t: TFunction
}

export function useNotificationActions({
  notifications,
  notificationsHasMore,
  hasSyncedWebPushRef,
  pushToast,
  setBrowserNotificationPermission,
  setFriendRequests,
  setFriends,
  setNotifications,
  setNotificationsHasMore,
  handleAcceptedFriend,
  handleOpenContacts,
  handleOpenProfile,
  handleSelectConversation,
  handleSelectConversationMessage,
  t,
}: UseNotificationActionsParams) {
  const [isLoadingMoreNotifications, setIsLoadingMoreNotifications] = useState(false)

  async function handleEnableBrowserNotifications() {
    const permission = await requestBrowserNotificationPermission()

    setBrowserNotificationPermission(permission)

    if (permission === 'granted') {
      updateNotificationPrefs({ webPushEnabled: true })
      const pushResult = await registerWebPushSubscription().catch(() => ({
        enabled: false,
        reason: 'register-failed' as const,
      }))
      hasSyncedWebPushRef.current = pushResult.enabled

      showBrowserNotification(t('browserNotificationTitle'), {
        body: t('browserNotificationBody'),
        hiddenBody: t('notifications:hiddenPreviewBody'),
        tag: 'browser-notifications-enabled',
        url: toAppPath({ view: 'notifications' }),
      })

      if (!pushResult.enabled && pushResult.reason === 'missing-vapid') {
        pushToast(t('pushMissingVapid'))
      } else if (!pushResult.enabled && pushResult.reason === 'ios-install-required') {
        pushToast(
          t('notifications:iosInstallRequired', {
            defaultValue: 'Trên iPhone/iPad, hãy thêm ứng dụng vào Màn hình chính để bật thông báo đẩy',
          }),
        )
      } else if (!pushResult.enabled && pushResult.reason === 'register-failed') {
        pushToast(t('pushRegisterFailed'))
      }

      return { granted: true, pushEnabled: pushResult.enabled, reason: pushResult.reason }
    }

    if (permission === 'denied') {
      pushToast(t('browserNotificationDenied'))
    }
    return { granted: false, pushEnabled: false, reason: permission }
  }

  function handleOpenNotification(notification: AppNotification) {
    if (!notification.readAt) {
      const readAt = new Date().toISOString()
      setNotifications((current: AppNotification[] = []) =>
        current.map((item) =>
          item.id === notification.id
            ? { ...item, readAt: item.readAt || readAt }
            : item,
        ),
      )
      markNotificationRead(notification.id).catch(() => undefined)
    }

    if (notification.type === 'login_alert') {
      // Opening a security alert only marks it read and takes the user to Login Activity to review & step-up verify.
      window.history.pushState(null, '', '/settings?section=login-activity')
      window.dispatchEvent(new PopStateEvent('popstate'))
      return
    }

    if (notification.postId) {
      const commentQuery = notification.commentId
        ? `?comment=${encodeURIComponent(notification.commentId)}`
        : ''
      window.history.pushState(null, '', `/post/${encodeURIComponent(notification.postId)}${commentQuery}`)
      window.dispatchEvent(new PopStateEvent('popstate'))
      return
    }

    if (notification.storyId) {
      window.history.pushState(null, '', `/?story=${encodeURIComponent(notification.storyId)}`)
      window.dispatchEvent(new PopStateEvent('popstate'))
      window.dispatchEvent(new CustomEvent('story:open', { detail: { storyId: notification.storyId } }))
      return
    }

    if (notification.conversationId && notification.messageId) {
      handleSelectConversationMessage(notification.conversationId, notification.messageId)
      return
    }

    if (notification.conversationId) {
      handleSelectConversation(notification.conversationId)
      return
    }

    if (notification.type === 'contact_request') {
      handleOpenContacts()
      return
    }

    if (notification.type === 'system' && !notification.actor?.id) {
      const combinedText = `${notification.title || ''} ${notification.body || ''}`
      if (/SUP-[A-Z0-9]+|phiếu hỗ trợ|support ticket/i.test(combinedText)) {
        window.history.pushState(null, '', '/support/tickets')
        window.dispatchEvent(new PopStateEvent('popstate'))
        return
      }
    }

    if (
      notification.actor?.id &&
      (notification.type === 'contact_accepted' ||
        notification.type === 'reaction' ||
        notification.type === 'post_reaction' ||
        notification.type === 'post_tag' ||
        notification.type === 'post_tag_review' ||
        notification.type === 'post_comment' ||
        notification.type === 'post_comment_reply' ||
        notification.type === 'follow' ||
        notification.type === 'note_reply' ||
        notification.type === 'story_reaction' ||
        notification.type === 'birthday' ||
        notification.type === 'friendship_anniversary' ||
        notification.type === 'system')
    ) {
      handleOpenProfile(String(notification.actor.id))
    }
  }

  async function handleMarkSingleNotificationRead(notificationId: string) {
    try {
      const readAt = new Date().toISOString()
      setNotifications((current: AppNotification[] = []) =>
        current.map((item) =>
          item.id === notificationId
            ? { ...item, readAt: item.readAt || readAt }
            : item,
        ),
      )
      await markNotificationRead(notificationId)
    } catch {
      fetchNotifications().then(setNotifications).catch(() => undefined)
    }
  }

  async function handleLoadMoreNotifications() {
    if (isLoadingMoreNotifications || !notificationsHasMore) return
    try {
      setIsLoadingMoreNotifications(true)
      const nextPage = await fetchNotificationsPage(50, notifications.length)
      setNotifications((current: AppNotification[] = []) => {
        const existingIds = new Set(current.map((item) => item.id))
        const fresh = nextPage.notifications.filter((item) => !existingIds.has(item.id))
        return [...current, ...fresh]
      })
      setNotificationsHasMore(Boolean(nextPage.hasMore))
    } catch {
      pushToast(t('notifications:loadError', { defaultValue: 'Không thể tải thêm thông báo' }), 'error')
    } finally {
      setIsLoadingMoreNotifications(false)
    }
  }

  async function handleAcceptFriendRequestFromNotification(contactId: string) {
    try {
      const res = await acceptFriendRequest(contactId)
      await handleAcceptedFriend(res.conversationId)
      const [nextFriends, nextNotifs] = await Promise.all([
        fetchFriends(),
        fetchNotifications(),
      ])
      setFriends(nextFriends)
      setNotifications(nextNotifs)
      setFriendRequests((current: ContactUser[] = []) =>
        current.filter((item) => String(item.contactId) !== String(contactId)),
      )
      pushToast(t('notifications:friendRequestAccepted', { defaultValue: 'Đã chấp nhận lời mời kết bạn' }), 'info')
    } catch (error) {
      pushToast(getErrorMessage(error, t('notifications:friendActionErr', { defaultValue: 'Không thể xử lý lời mời kết bạn' })), 'error')
    }
  }

  async function handleDeclineFriendRequestFromNotification(contactId: string) {
    try {
      await declineFriendRequest(contactId)
      setFriendRequests((current: ContactUser[] = []) =>
        current.filter((item) => String(item.contactId) !== String(contactId)),
      )
      const nextNotifs = await fetchNotifications()
      setNotifications(nextNotifs)
      pushToast(t('notifications:friendRequestDeclined', { defaultValue: 'Đã từ chối lời mời kết bạn.' }), 'info')
    } catch (error) {
      pushToast(getErrorMessage(error, t('notifications:friendActionErr', { defaultValue: 'Không thể xử lý lời mời kết bạn' })), 'error')
    }
  }

  async function handleMarkAllNotificationsRead() {
    try {
      const readAt = new Date().toISOString()
      setNotifications((current: AppNotification[] = []) =>
        current.map((notification) => ({
          ...notification,
          readAt: notification.readAt || readAt,
        })),
      )
      await markAllNotificationsRead()
      const refreshed = await fetchNotifications()
      setNotifications(refreshed)
      pushToast(t('notifications:markedAllAsReadSuccess'), 'info')
    } catch {
      pushToast(t('notifications:markedAllAsReadError'), 'error')
    }
  }

  async function handleDeleteNotification(notificationId: string) {
    try {
      setNotifications((current: AppNotification[] = []) =>
        current.filter((item) => item.id !== notificationId),
      )
      await deleteNotification(notificationId)
      pushToast(t('notifications:deleteSuccess'), 'info')
    } catch {
      pushToast(t('notifications:deleteError'), 'error')
      fetchNotifications().then(setNotifications).catch(() => undefined)
    }
  }

  async function handleClearAllNotifications() {
    try {
      setNotifications([])
      await clearAllNotifications()
      pushToast(t('notifications:clearAllSuccess'), 'info')
    } catch {
      pushToast(t('notifications:clearAllError'), 'error')
      fetchNotifications().then(setNotifications).catch(() => undefined)
    }
  }

  return {
    isLoadingMoreNotifications,
    handleEnableBrowserNotifications,
    handleOpenNotification,
    handleMarkSingleNotificationRead,
    handleLoadMoreNotifications,
    handleAcceptFriendRequestFromNotification,
    handleDeclineFriendRequestFromNotification,
    handleMarkAllNotificationsRead,
    handleDeleteNotification,
    handleClearAllNotifications,
  }
}
