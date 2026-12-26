import { Bell, BellOff, Lock, MessageCircle, Volume2 } from 'lucide-react'
import type { BrowserNotificationPermission } from '../../services/core/browserNotifications'
import type { NotificationPreferences } from '../../services/storage/notificationPrefs'
import { Card, ToggleRow } from './SettingsPrimitives'

type NotificationsSettingsSectionProps = {
  highlightedSection: string | null
  isExpanded: boolean
  onToggleExpand: () => void
  notificationPrefs: NotificationPreferences
  browserPushPermission: BrowserNotificationPermission
  isUpdatingPushPref: boolean
  handleToggleWebPush: (value: boolean) => Promise<void> | void
  handleToggleSound: (value: boolean) => void
  handleToggleHidePreview: (value: boolean) => void
  handleToggleDnd: (value: boolean) => void
  handleToggleAutoChatHeads?: (value: boolean) => void
  t: any
}

export function NotificationsSettingsSection({
  highlightedSection,
  isExpanded,
  onToggleExpand,
  notificationPrefs,
  browserPushPermission,
  isUpdatingPushPref,
  handleToggleWebPush,
  handleToggleSound,
  handleToggleHidePreview,
  handleToggleDnd,
  handleToggleAutoChatHeads,
  t,
}: NotificationsSettingsSectionProps) {
  const itemCount = handleToggleAutoChatHeads ? 5 : 4
  return (
    <Card
      id="notification-settings"
      isHighlighted={highlightedSection === 'notification-settings'}
      icon={notificationPrefs.doNotDisturb ? <BellOff size={16} /> : <Bell size={16} />}
      title={t('notificationSettingsTitle', { defaultValue: 'Thông báo & Âm thanh' })}
      description={t('notificationSettingsDesc', { defaultValue: 'Kiểm soát thông báo đẩy trình duyệt, âm thanh và quyền riêng tư trên màn hình khóa.' })}
      collapsible
      isExpanded={isExpanded}
      onToggleExpand={onToggleExpand}
      itemCount={itemCount}
      itemCountLabel={t('itemsCountBadge', { count: itemCount, defaultValue: `${itemCount} mục` })}
      expandLabel={t('expandSection', { defaultValue: 'Mở rộng' })}
      collapseLabel={t('collapseSection', { defaultValue: 'Thu gọn' })}
    >
      <div className="sp-toggle-group">
        <ToggleRow
          icon={<Bell size={15} />}
          label={t('webPushLabel', { defaultValue: 'Thông báo đẩy Web Push' })}
          description={
            browserPushPermission === 'unsupported'
              ? t('webPushUnsupportedDesc', { defaultValue: 'Trình duyệt hiện tại không hỗ trợ thông báo đẩy.' })
              : browserPushPermission === 'denied'
                ? t('webPushDeniedDesc', { defaultValue: 'Quyền thông báo đang bị trình duyệt chặn. Hãy bật lại trong cài đặt trang web.' })
                : t('webPushDesc', { defaultValue: 'Nhận thông báo tin nhắn, cuộc gọi và kết bạn ngay cả khi đóng tab.' })
          }
          checked={notificationPrefs.webPushEnabled && browserPushPermission === 'granted'}
          disabled={isUpdatingPushPref || browserPushPermission === 'unsupported'}
          onChange={(v) => void handleToggleWebPush(v)}
        />
        <ToggleRow
          icon={<Volume2 size={15} />}
          label={t('soundAlertsLabel', { defaultValue: 'Âm thanh thông báo & cuộc gọi' })}
          description={t('soundAlertsDesc', { defaultValue: 'Phát âm báo nhẹ khi có tin nhắn mới hoặc thông báo quan trọng.' })}
          checked={notificationPrefs.soundEnabled}
          onChange={handleToggleSound}
        />
        <ToggleRow
          icon={<Lock size={15} />}
          label={t('hidePreviewLabel', { defaultValue: 'Ẩn nội dung tin nhắn trên thông báo' })}
          description={t('hidePreviewDesc', { defaultValue: 'Chỉ hiển thị người gửi thay vì nội dung chi tiết trên popup trình duyệt.' })}
          checked={notificationPrefs.hidePreviewOnLockScreen}
          onChange={handleToggleHidePreview}
        />
        <ToggleRow
          icon={<BellOff size={15} />}
          label={t('dndLabel', { defaultValue: 'Không làm phiền (DND)' })}
          description={t('dndDesc', { defaultValue: 'Tạm tắt âm thanh và popup thông báo trình duyệt trên thiết bị này.' })}
          checked={notificationPrefs.doNotDisturb}
          onChange={handleToggleDnd}
        />
        {handleToggleAutoChatHeads ? (
          <ToggleRow
            icon={<MessageCircle size={15} />}
            label={t('autoChatHeadsLabel', { defaultValue: 'Tự bật bong bóng chat khi có tin mới' })}
            description={t('autoChatHeadsDesc', { defaultValue: 'Tự động nổi bong bóng hội thoại khi nhận tin nhắn từ cuộc trò chuyện bạn chưa mở.' })}
            checked={notificationPrefs.autoOpenChatHeads}
            onChange={handleToggleAutoChatHeads}
          />
        ) : null}
      </div>
    </Card>
  )
}
