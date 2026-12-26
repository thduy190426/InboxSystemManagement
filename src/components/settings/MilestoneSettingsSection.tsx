import { BellRing, Cake, CalendarHeart, Clock, Globe, ShieldCheck } from 'lucide-react'
import type { MilestonePreferences } from '../../types'
import { AdminSelect } from '../views/admin/AdminSelect'
import { Card, ToggleRow } from './SettingsPrimitives'

type MilestoneSettingsSectionProps = {
  highlightedSection: string | null
  isExpanded: boolean
  onToggleExpand: () => void
  preferences: MilestonePreferences
  isLoading: boolean
  isSaving: boolean
  showBirthDate: boolean
  onUpdatePreferences: (patch: Partial<MilestonePreferences>) => Promise<void> | void
  t: any
}

const LEAD_DAY_OPTIONS: Array<0 | 1 | 3 | 7> = [0, 1, 3, 7]

const REMINDER_HOURS = Array.from({ length: 24 }, (_, hour) => hour)

const COMMON_TIMEZONES = [
  'Asia/Ho_Chi_Minh',
  'Asia/Bangkok',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Singapore',
  'Europe/London',
  'Europe/Paris',
  'America/New_York',
  'America/Los_Angeles',
  'UTC',
]

function getBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Ho_Chi_Minh'
  } catch {
    return 'Asia/Ho_Chi_Minh'
  }
}

export function MilestoneSettingsSection({
  highlightedSection,
  isExpanded,
  onToggleExpand,
  preferences,
  isLoading,
  isSaving,
  showBirthDate,
  onUpdatePreferences,
  t,
}: MilestoneSettingsSectionProps) {
  const browserTz = getBrowserTimeZone()
  const timezoneOptions = COMMON_TIMEZONES.includes(preferences.timezone)
    ? COMMON_TIMEZONES
    : [preferences.timezone, ...COMMON_TIMEZONES]
  const disabled = isLoading || isSaving

  return (
    <Card
      id="milestone-settings"
      isHighlighted={highlightedSection === 'milestone-settings'}
      icon={<Cake size={16} />}
      title={t('milestoneSettingsTitle', { defaultValue: 'Sự kiện & Cột mốc bạn bè' })}
      description={t('milestoneSettingsDesc', {
        defaultValue:
          'Tự động nhắc sinh nhật, kỷ niệm ngày kết bạn hàng năm và kiểm soát quyền riêng tư chia sẻ với bạn bè.',
      })}
      collapsible
      isExpanded={isExpanded}
      onToggleExpand={onToggleExpand}
      itemCount={8}
      itemCountLabel={t('itemsCountBadge', { count: 8, defaultValue: '8 mục' })}
      expandLabel={t('expandSection', { defaultValue: 'Mở rộng' })}
      collapseLabel={t('collapseSection', { defaultValue: 'Thu gọn' })}
    >
      <div className="sp-toggle-group">
        <ToggleRow
          icon={<Cake size={15} />}
          label={t('milestoneBirthdayToggleLabel', { defaultValue: 'Thông báo sinh nhật bạn bè' })}
          description={t('milestoneBirthdayToggleDesc', {
            defaultValue: 'Nhận thông báo khi bạn bè sắp đến hoặc đúng ngày sinh nhật.',
          })}
          checked={preferences.birthdayNotificationsEnabled}
          disabled={disabled}
          onChange={(v) => void onUpdatePreferences({ birthdayNotificationsEnabled: v })}
        />

        <ToggleRow
          icon={<CalendarHeart size={15} />}
          label={t('milestoneAnniversaryToggleLabel', {
            defaultValue: 'Thông báo kỷ niệm ngày kết bạn',
          })}
          description={t('milestoneAnniversaryToggleDesc', {
            defaultValue: 'Nhắc lại cột mốc hàng năm vào dịp hai bạn trở thành bạn bè.',
          })}
          checked={preferences.anniversaryNotificationsEnabled}
          disabled={disabled}
          onChange={(v) => void onUpdatePreferences({ anniversaryNotificationsEnabled: v })}
        />

        <ToggleRow
          icon={<BellRing size={15} />}
          label={t('milestoneNotifyOnDayLabel', { defaultValue: 'Nhắc vào đúng ngày diễn ra sự kiện' })}
          description={t('milestoneNotifyOnDayDesc', {
            defaultValue: 'Gửi thông báo ngay trong ngày sinh nhật hoặc ngày kỷ niệm.',
          })}
          checked={preferences.notifyOnDay}
          disabled={disabled}
          onChange={(v) => void onUpdatePreferences({ notifyOnDay: v })}
        />

        <div className="sp-toggle-row sp-milestone-select-row">
          <div className="sp-toggle-text">
            <strong>
              <span className="sp-label-icon">
                <Clock size={15} />
              </span>
              <span>{t('milestoneDaysBeforeLabel', { defaultValue: 'Nhắc trước ngày diễn ra' })}</span>
            </strong>
            <small>
              {t('milestoneDaysBeforeDesc', {
                defaultValue: 'Nhận lời nhắc chuẩn bị sớm trước khi sự kiện bắt đầu.',
              })}
            </small>
          </div>
          <AdminSelect
            ariaLabel={t('milestoneDaysBeforeLabel', { defaultValue: 'Nhắc trước ngày diễn ra' })}
            className="sp-milestone-select"
            disabled={disabled}
            value={String(preferences.daysBefore)}
            onChange={(val) =>
              void onUpdatePreferences({
                daysBefore: Number(val) as 0 | 1 | 3 | 7,
              })
            }
            options={LEAD_DAY_OPTIONS.map((days) => ({
              value: String(days),
              label:
                days === 0
                  ? t('milestoneDaysBeforeNone', { defaultValue: 'Không nhắc trước' })
                  : t('milestoneDaysBeforeOption', {
                      count: days,
                      defaultValue: `Trước ${days} ngày`,
                    }),
            }))}
          />
        </div>

        <div className="sp-toggle-row sp-milestone-select-row">
          <div className="sp-toggle-text">
            <strong>
              <span className="sp-label-icon">
                <Clock size={15} />
              </span>
              <span>{t('milestoneReminderHourLabel', { defaultValue: 'Khung giờ nhắc trong ngày' })}</span>
            </strong>
            <small>
              {t('milestoneReminderHourDesc', {
                defaultValue: 'Thời điểm hệ thống bắt đầu gửi thông báo sự kiện mỗi ngày.',
              })}
            </small>
          </div>
          <AdminSelect
            ariaLabel={t('milestoneReminderHourLabel', { defaultValue: 'Khung giờ nhắc trong ngày' })}
            className="sp-milestone-select"
            disabled={disabled}
            value={String(preferences.reminderHour)}
            onChange={(val) => void onUpdatePreferences({ reminderHour: Number(val) })}
            options={REMINDER_HOURS.map((hour) => ({
              value: String(hour),
              label: `${String(hour).padStart(2, '0')}:00`,
            }))}
          />
        </div>

        <div className="sp-toggle-row sp-milestone-select-row">
          <div className="sp-toggle-text">
            <strong>
              <span className="sp-label-icon">
                <Globe size={15} />
              </span>
              <span>{t('milestoneTimezoneLabel', { defaultValue: 'Múi giờ nhắc sự kiện' })}</span>
            </strong>
            <small>
              {t('milestoneTimezoneDesc', {
                defaultValue: 'Đảm bảo lời nhắc đến đúng ngày và đúng giờ địa phương của bạn.',
              })}
            </small>
          </div>
          <div className="sp-milestone-tz-wrap">
            <AdminSelect
              ariaLabel={t('milestoneTimezoneLabel', { defaultValue: 'Múi giờ nhắc sự kiện' })}
              className="sp-milestone-select"
              disabled={disabled}
              value={preferences.timezone}
              onChange={(val) => void onUpdatePreferences({ timezone: val })}
              options={timezoneOptions.map((tz) => ({ value: tz, label: tz }))}
            />
            {browserTz !== preferences.timezone ? (
              <button
                type="button"
                className="sp-btn sp-btn--ghost sp-btn--sm"
                disabled={disabled}
                onClick={() => void onUpdatePreferences({ timezone: browserTz })}
              >
                {t('milestoneUseBrowserTzBtn', { defaultValue: 'Theo thiết bị' })}
              </button>
            ) : null}
          </div>
        </div>

        <ToggleRow
          icon={<ShieldCheck size={15} />}
          label={t('milestoneShareBirthdayLabel', {
            defaultValue: 'Cho phép bạn bè nhận thông báo sinh nhật của tôi',
          })}
          description={
            showBirthDate
              ? t('milestoneShareBirthdayDesc', {
                  defaultValue: 'Bạn bè đã kết nối có thể nhận lời nhắc khi sắp tới sinh nhật bạn.',
                })
              : t('milestoneShareBirthdayProfileHiddenDesc', {
                  defaultValue:
                    'Bạn đang tắt hiển thị ngày sinh trên hồ sơ — thông báo sinh nhật của bạn sẽ tạm ẩn.',
                })
          }
          checked={preferences.shareBirthdayMilestone}
          disabled={disabled}
          onChange={(v) => void onUpdatePreferences({ shareBirthdayMilestone: v })}
        />

        <ToggleRow
          icon={<ShieldCheck size={15} />}
          label={t('milestoneShareAnniversaryLabel', {
            defaultValue: 'Cho phép thông báo kỷ niệm ngày kết bạn',
          })}
          description={t('milestoneShareAnniversaryDesc', {
            defaultValue:
              'Khi tắt, hệ thống sẽ không gửi lời nhắc kỷ niệm kết nối giữa bạn và bạn bè.',
          })}
          checked={preferences.shareFriendshipAnniversary}
          disabled={disabled}
          onChange={(v) => void onUpdatePreferences({ shareFriendshipAnniversary: v })}
        />
      </div>
    </Card>
  )
}
