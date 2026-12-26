import { useEffect, useState, type MouseEvent } from 'react'
import type { i18n as I18nInstance } from 'i18next'
import { switchAppLanguage, type SupportedLanguage } from '../../services/core/languageTransition'
import {
  Activity,
  AlignLeft,
  Ban,
  Calendar,
  Camera,
  CheckCheck,
  Eye,
  EyeOff,
  Globe,
  IdCard,
  Loader2,
  MapPin,
  MessageCircle,
  MessageSquareDot,
  Mic,
  Moon,
  Phone,
  Settings,
  ShieldOff,
  Sun,
  UserCheck,
} from 'lucide-react'
import { fetchBlockedUsers } from '../../services/api/contactApi'
import { unblockUserById } from '../../services/api/userApi'
import { localizeServerMessage } from '../../utils/localizeServerMessage'
import type { ContactUser } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { Card, ToggleRow } from './SettingsPrimitives'

type PrivacyField =
  | 'showActivityStatus'
  | 'showTypingIndicator'
  | 'showReadReceipts'
  | 'showPhone'
  | 'showStatusMessage'
  | 'showAddress'
  | 'showGender'
  | 'showBirthDate'
  | 'showBio'

type PrivacySettingsSectionProps = {
  highlightedSection: string | null
  expandedSections: Record<string, boolean>
  onToggleSection: (id: string) => void
  showActivityStatus: boolean
  showTypingIndicator: boolean
  showReadReceipts: boolean
  isSavingPrivacy: boolean
  handlePrivacyChange: (field: PrivacyField, value: boolean) => void
  allowCamera: boolean
  allowMicrophone: boolean
  handleAllowCameraChange: (value: boolean) => void
  handleAllowMicrophoneChange: (value: boolean) => void
  theme: string
  toggleTheme: () => void
  i18n: I18nInstance
  showPhone: boolean
  showStatusMessage: boolean
  showAddress: boolean
  showGender: boolean
  showBirthDate: boolean
  showBio: boolean
  pushToast?: (text: string, tone?: 'info' | 'error') => void
  t: any
}

export function PrivacySettingsSection({
  highlightedSection,
  expandedSections,
  onToggleSection,
  showActivityStatus,
  showTypingIndicator,
  showReadReceipts,
  isSavingPrivacy,
  handlePrivacyChange,
  allowCamera,
  allowMicrophone,
  handleAllowCameraChange,
  handleAllowMicrophoneChange,
  theme,
  toggleTheme,
  i18n,
  showPhone,
  showStatusMessage,
  showAddress,
  showGender,
  showBirthDate,
  showBio,
  pushToast,
  t,
}: PrivacySettingsSectionProps) {
  const [blockedUsers, setBlockedUsers] = useState<ContactUser[]>([])
  const [isLoadingBlocked, setIsLoadingBlocked] = useState(false)
  const [unblockingId, setUnblockingId] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setIsLoadingBlocked(true)
    fetchBlockedUsers()
      .then((list) => {
        if (active) setBlockedUsers(Array.isArray(list) ? list : [])
      })
      .catch(() => {
        if (active) setBlockedUsers([])
      })
      .finally(() => {
        if (active) setIsLoadingBlocked(false)
      })
    return () => {
      active = false
    }
  }, [])

  async function handleUnblock(user: ContactUser) {
    if (unblockingId) return
    setUnblockingId(user.id)
    try {
      await unblockUserById(user.id)
      setBlockedUsers((prev) => prev.filter((item) => item.id !== user.id))
      pushToast?.(
        t('unblockedUserSuccess', {
          name: user.fullName,
          defaultValue: `Đã bỏ chặn ${user.fullName}!`,
        }),
        'info',
      )
    } catch (err) {
      pushToast?.(
        err instanceof Error && err.message
          ? localizeServerMessage(err.message, i18n.language)
          : t('unblockUserErr', { defaultValue: 'Không thể bỏ chặn người dùng!' }),
        'error',
      )
    } finally {
      setUnblockingId(null)
    }
  }
  return (
    <>
      <Card
        id="privacy-activity"
        isHighlighted={highlightedSection === 'privacy-activity'}
        icon={showActivityStatus ? <Eye size={16} /> : <EyeOff size={16} />}
        title={t('privacyActivity')}
        description={t('privacyActivityDesc')}
        collapsible
        isExpanded={Boolean(expandedSections['privacy-activity'])}
        onToggleExpand={() => onToggleSection('privacy-activity')}
        itemCount={3}
        itemCountLabel={t('itemsCountBadge', { count: 3, defaultValue: '3 mục' })}
        expandLabel={t('expandSection', { defaultValue: 'Mở rộng' })}
        collapseLabel={t('collapseSection', { defaultValue: 'Thu gọn' })}
      >
        <div className="sp-toggle-group">
          <ToggleRow
            icon={<Activity size={15} />}
            label={t('showOnline')}
            description={showActivityStatus ? t('showOnlineDesc') : t('showOnlineDescOff')}
            checked={showActivityStatus}
            disabled={isSavingPrivacy}
            onChange={(v) => handlePrivacyChange('showActivityStatus', v)}
          />
          <ToggleRow
            icon={<MessageSquareDot size={15} />}
            label={t('showTyping')}
            description={showTypingIndicator ? t('showTypingDesc') : t('showTypingDescOff')}
            checked={showTypingIndicator}
            disabled={isSavingPrivacy}
            onChange={(v) => handlePrivacyChange('showTypingIndicator', v)}
          />
          <ToggleRow
            icon={<CheckCheck size={15} />}
            label={t('showRead')}
            description={showReadReceipts ? t('showReadDesc') : t('showReadDescOff')}
            checked={showReadReceipts}
            disabled={isSavingPrivacy}
            onChange={(v) => handlePrivacyChange('showReadReceipts', v)}
          />
        </div>
      </Card>

      <Card
        id="device-settings"
        isHighlighted={highlightedSection === 'device-settings'}
        icon={<Camera size={16} />}
        title={t('deviceTitle')}
        description={t('deviceDesc')}
        collapsible
        isExpanded={Boolean(expandedSections['device-settings'])}
        onToggleExpand={() => onToggleSection('device-settings')}
        itemCount={2}
        itemCountLabel={t('itemsCountBadge', { count: 2, defaultValue: '2 mục' })}
        expandLabel={t('expandSection', { defaultValue: 'Mở rộng' })}
        collapseLabel={t('collapseSection', { defaultValue: 'Thu gọn' })}
      >
        <div className="sp-toggle-group">
          <ToggleRow
            icon={<Camera size={15} />}
            label={t('allowCamera')}
            description={allowCamera ? t('allowCameraDesc') : t('allowCameraDescOff')}
            checked={allowCamera}
            onChange={handleAllowCameraChange}
          />
          <ToggleRow
            icon={<Mic size={15} />}
            label={t('allowMicrophone')}
            description={allowMicrophone ? t('allowMicrophoneDesc') : t('allowMicrophoneDescOff')}
            checked={allowMicrophone}
            onChange={handleAllowMicrophoneChange}
          />
        </div>
      </Card>

      <Card
        id="app-settings"
        isHighlighted={highlightedSection === 'app-settings'}
        dataTour="settings-theme"
        icon={<Settings size={16} />}
        title={t('appTitle')}
        description={t('appDesc')}
        collapsible
        isExpanded={Boolean(expandedSections['app-settings'])}
        onToggleExpand={() => onToggleSection('app-settings')}
        itemCount={2}
        itemCountLabel={t('itemsCountBadge', { count: 2, defaultValue: '2 mục' })}
        expandLabel={t('expandSection', { defaultValue: 'Mở rộng' })}
        collapseLabel={t('collapseSection', { defaultValue: 'Thu gọn' })}
      >
        <div className="sp-toggle-group">
          <ToggleRow
            icon={theme === 'dark' ? <Moon size={15} /> : <Sun size={15} />}
            label={t('darkMode', { defaultValue: 'Chế độ tối' })}
            description={
              theme === 'dark'
                ? t('darkModeOnDesc', { defaultValue: 'Đang sử dụng giao diện tối giúp dịu mắt.' })
                : t('darkModeOffDesc', { defaultValue: 'Đang sử dụng giao diện sáng rõ nét.' })
            }
            checked={theme === 'dark'}
            onChange={() => toggleTheme()}
          />
          <div className="sp-toggle-row sp-toggle-row--language">
            <div className="sp-toggle-text">
              <strong>
                <span className="sp-label-icon">
                  <Globe size={15} className="sp-label-globe" />
                </span>
                <span>{t('language')}</span>
              </strong>
              <small>{t('languageDesc')}</small>
            </div>
            <div
              aria-label={t('language')}
              className="sp-lang-segmented"
              data-lang={i18n.language?.startsWith('vi') ? 'vi' : 'en'}
              role="radiogroup"
            >
              <span className="sp-lang-thumb" aria-hidden="true" />
              {(['vi', 'en'] as SupportedLanguage[]).map((langOption) => {
                const isSelected = (i18n.language?.startsWith('vi') ? 'vi' : 'en') === langOption
                const optionLabel = langOption === 'vi' ? 'Tiếng Việt' : 'English'
                return (
                  <button
                    key={langOption}
                    aria-checked={isSelected}
                    className={`sp-lang-option${isSelected ? ' is-active' : ''}`}
                    onClick={(event: MouseEvent<HTMLButtonElement>) => {
                      if (!isSelected) {
                        void switchAppLanguage(langOption, {
                          clientX: event.clientX,
                          clientY: event.clientY,
                          originEl: event.currentTarget,
                        })
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                        event.preventDefault()
                        const nextLang: SupportedLanguage = langOption === 'vi' ? 'en' : 'vi'
                        void switchAppLanguage(nextLang, { originEl: event.currentTarget })
                      }
                    }}
                    role="radio"
                    type="button"
                  >
                    <span className="sp-lang-code">{langOption.toUpperCase()}</span>
                    <span>{optionLabel}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </Card>

      <Card
        id="privacy-profile"
        isHighlighted={highlightedSection === 'privacy-profile'}
        icon={<IdCard size={16} />}
        iconVariant="neutral"
        title={t('profileDisplay')}
        description={t('profileDisplayDesc')}
        collapsible
        isExpanded={Boolean(expandedSections['privacy-profile'])}
        onToggleExpand={() => onToggleSection('privacy-profile')}
        itemCount={6}
        itemCountLabel={t('itemsCountBadge', { count: 6, defaultValue: '6 mục' })}
        expandLabel={t('expandSection', { defaultValue: 'Mở rộng' })}
        collapseLabel={t('collapseSection', { defaultValue: 'Thu gọn' })}
      >
        <div className="sp-toggle-group">
          <ToggleRow icon={<Phone size={15} />} label={t('phone')} description={showPhone ? t('phoneDesc') : t('phoneDescOff')} checked={showPhone} disabled={isSavingPrivacy} onChange={(v) => handlePrivacyChange('showPhone', v)} />
          <ToggleRow icon={<MessageCircle size={15} />} label={t('statusMsg')} description={showStatusMessage ? t('statusMsgDesc') : t('statusMsgDescOff')} checked={showStatusMessage} disabled={isSavingPrivacy} onChange={(v) => handlePrivacyChange('showStatusMessage', v)} />
          <ToggleRow icon={<MapPin size={15} />} label={t('address')} description={showAddress ? t('addressDesc') : t('addressDescOff')} checked={showAddress} disabled={isSavingPrivacy} onChange={(v) => handlePrivacyChange('showAddress', v)} />
          <ToggleRow icon={<UserCheck size={15} />} label={t('gender')} checked={showGender} disabled={isSavingPrivacy} onChange={(v) => handlePrivacyChange('showGender', v)} />
          <ToggleRow icon={<Calendar size={15} />} label={t('birthDate')} checked={showBirthDate} disabled={isSavingPrivacy} onChange={(v) => handlePrivacyChange('showBirthDate', v)} />
          <ToggleRow icon={<AlignLeft size={15} />} label={t('bio')} description={showBio ? t('bioDesc') : t('bioDescOff')} checked={showBio} disabled={isSavingPrivacy} onChange={(v) => handlePrivacyChange('showBio', v)} />
        </div>
      </Card>

      <Card
        id="blocked-users"
        isHighlighted={highlightedSection === 'blocked-users'}
        icon={<Ban size={16} />}
        iconVariant="neutral"
        title={t('blockedUsersTitle', { defaultValue: 'Danh sách đã chặn' })}
        description={t('blockedUsersDesc', {
          defaultValue: 'Quản lý các tài khoản bạn đã chặn nhắn tin và xem hồ sơ.',
        })}
      >
        {isLoadingBlocked ? (
          <div
            className="sp-blocked-skeleton-list"
            role="status"
            aria-busy="true"
            aria-label={t('loadingTxt', { defaultValue: 'Đang tải...' })}
          >
            {Array.from({ length: 2 }).map((_, idx) => (
              <div className="sp-blocked-skeleton-row" key={idx}>
                <span className="skeleton-loader sp-blocked-skeleton-avatar" />
                <div className="sp-blocked-skeleton-copy">
                  <span className="skeleton-loader sp-blocked-skeleton-line" />
                  <span className="skeleton-loader sp-blocked-skeleton-line is-short" />
                </div>
                <span className="skeleton-loader sp-blocked-skeleton-btn" />
              </div>
            ))}
          </div>
        ) : blockedUsers.length === 0 ? (
          <div className="sp-blocked-empty">
            <ShieldOff size={18} style={{ opacity: 0.5 }} />
            <span>{t('blockedUsersEmpty', { defaultValue: 'Bạn chưa chặn tài khoản nào.' })}</span>
          </div>
        ) : (
          <div className="sp-blocked-list">
            {blockedUsers.map((user) => (
              <div className="sp-blocked-row" key={user.id}>
                <AvatarFallback className="sp-blocked-avatar" name={user.fullName} src={user.avatarUrl} />
                <div className="sp-blocked-meta">
                  <strong>{user.fullName}</strong>
                  {user.email ? <small>{user.email}</small> : null}
                </div>
                <button
                  type="button"
                  className="sp-btn sp-btn--secondary sp-btn--sm"
                  disabled={unblockingId === user.id}
                  onClick={() => void handleUnblock(user)}
                >
                  {unblockingId === user.id ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <span>{t('unblockBtn', { defaultValue: 'Bỏ chặn' })}</span>
                  )}
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  )
}
