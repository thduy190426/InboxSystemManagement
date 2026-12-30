import { Cake, CalendarHeart, Check, Heart, PhoneMissed, ShieldAlert, Sparkles, Tag, Trash2, UserCheck, X } from 'lucide-react'
import type { TFunction } from 'i18next'
import type { AppNotification, ContactUser } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { SwipeableNotificationRow } from './SwipeableNotificationRow'
import {
  formatNotificationDisplay,
  formatNotificationTimestamp,
} from '../../utils/notificationFormatters'

type NotificationRowItemProps = {
  notification: AppNotification
  language: string
  matchingFriendReq: ContactUser | null
  busyRequestId: string | null
  deletingId: string | null
  canInlineFriendAction: boolean
  hasDeleteHandler: boolean
  onNotificationClick: (notification: AppNotification) => void
  onInlineFriendAction: (
    action: 'accept' | 'decline',
    contactId: string | null | undefined,
    itemKey: string,
  ) => Promise<void>
  onMarkSingleAsRead?: (notificationId: string) => Promise<void> | void
  onDeleteItem: (notificationId: string) => Promise<void>
  t: TFunction<'notifications'>
}

export function NotificationRowItem({
  notification,
  language,
  matchingFriendReq,
  busyRequestId,
  deletingId,
  canInlineFriendAction,
  hasDeleteHandler,
  onNotificationClick,
  onInlineFriendAction,
  onMarkSingleAsRead,
  onDeleteItem,
  t,
}: NotificationRowItemProps) {
  const display = formatNotificationDisplay(notification, t)
  const timeText = formatNotificationTimestamp(notification.createdAt, notification.time, language)
  const isBusyReq = busyRequestId === notification.id

  return (
    <SwipeableNotificationRow
      deleteLabel={t('deleteShort', { defaultValue: 'Xóa' })}
      disabled={deletingId === notification.id || !hasDeleteHandler}
      onDelete={hasDeleteHandler ? () => onDeleteItem(notification.id) : undefined}
    >
      <div className={`np-row np-row--wrap${!notification.readAt ? ' np-row--unread' : ''}`}>
        <button
          className="np-row-main-btn"
          onClick={() => onNotificationClick(notification)}
          type="button"
        >
          <div className="np-row-avatar">
            {notification.type === 'login_alert' ? (
              <div
                aria-hidden="true"
                className="avatar-fallback"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'rgba(239, 68, 68, 0.14)',
                  color: '#ef4444',
                }}
              >
                <ShieldAlert size={20} />
              </div>
            ) : (
              <AvatarFallback
                name={display.actorName}
                src={notification.actor?.avatarUrl || notification.conversationAvatar}
              />
            )}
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
                  void onInlineFriendAction('accept', matchingFriendReq?.contactId, notification.id)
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
                  void onInlineFriendAction('decline', matchingFriendReq?.contactId, notification.id)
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
            <span className="np-call-badge" title={t('reactionBadgeTitle', { defaultValue: 'Cảm xúc' })}>
              <Heart size={16} />
            </span>
          )}
          {notification.type === 'story_reply' && (
            <span className="np-call-badge" title={t('storyReplyBadgeTitle', { defaultValue: 'Phản hồi tin' })}>
              <Sparkles size={16} />
            </span>
          )}
          {(notification.type === 'post_tag' || notification.type === 'post_tag_review') && (
            <span className="np-call-badge" title={t('postTagBadgeTitle', { defaultValue: 'Gắn thẻ bài viết' })}>
              <Tag size={16} />
            </span>
          )}
          {notification.type === 'birthday' && (
            <span className="np-call-badge is-milestone" title={t('birthdayBadgeTitle', { defaultValue: 'Sinh nhật' })}>
              <Cake size={16} />
            </span>
          )}
          {notification.type === 'friendship_anniversary' && (
            <span className="np-call-badge is-milestone" title={t('anniversaryBadgeTitle', { defaultValue: 'Kỷ niệm kết bạn' })}>
              <CalendarHeart size={16} />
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

          <button
            className="np-row-action-btn np-row-delete-btn"
            disabled={deletingId === notification.id}
            onClick={() => void onDeleteItem(notification.id)}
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
