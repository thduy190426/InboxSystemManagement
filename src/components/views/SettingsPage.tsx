import { useState, useEffect } from 'react'
import {
  Activity,
  AlertTriangle,
  AlignLeft,
  ArrowLeftRight,
  Bell,
  BellOff,
  Calendar,
  Camera,
  CheckCheck,
  ChevronDown,
  Compass,
  Eye,
  EyeOff,
  Globe,
  HelpCircle,
  IdCard,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  MessageSquare,
  MessageSquareDot,
  Mic,
  Moon,
  PauseCircle,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  UserCheck,
  UserRound,
  Users,
  Volume2,
} from 'lucide-react'
import {
  type UserSession,
} from '../../services/api/userApi'
import type { AuthUser } from '../../services/api/authApi'
import {
  getSavedAccounts,
  isSavedAccountSessionActive,
  removeSavedAccount,
  type SavedAccount,
} from '../../services/storage/authStorage'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { TwoFactorSettings } from './TwoFactorSettings'
import { useTheme } from '../providers/ThemeProvider'
import { useAutoTour } from '../../hooks/tutorial/useAutoTour'
import { navigateToTour, stopActiveTour } from '../../services/tutorial/tourService'
import { useTutorialStore } from '../../stores/tutorialStore'
import type { AppView } from '../../types'

export type SettingsPageProps = {
  currentUser: AuthUser | null
  onAccountDeleted: () => void
  onAccountDeactivated?: () => void
  onLogout?: () => void
  onSessionRevoked?: () => void
  onUserChange: (user: AuthUser) => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
  onChangeView?: (view: AppView) => void
  onSwitchAccount?: (account: SavedAccount) => Promise<boolean> | void
  onAddAccount?: () => void
}

type SessionViewModel = UserSession & {
  viewGroup: 'current' | 'active' | 'history'
  isCollapsible?: boolean
}






function formatDateTime(value: string | null, t: any, lng?: string) {
  if (!value) return t('notAvailable')
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const locale = lng?.startsWith('en') ? 'en-US' : 'vi-VN'
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit', minute: '2-digit',
    day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(date)
}

function getSessionTitle(session: UserSession, t: any) {
  if (session.deviceName) return session.deviceName
  if (!session.userAgent) return t('sessionUnknown')
  if (/Mobile|Android|iPhone|iPad/i.test(session.userAgent)) return t('sessionMobile')
  return t('sessionWeb')
}

type ToggleRowProps = {
  icon?: React.ReactNode
  label: string
  description?: string
  checked: boolean
  disabled?: boolean
  onChange: (value: boolean) => void
}

function ToggleRow({ icon, label, description, checked, disabled, onChange }: ToggleRowProps) {
  return (
    <label className="sp-toggle-row">
      <div className="sp-toggle-text">
        <strong>
          {icon && <span className="sp-label-icon">{icon}</span>}
          <span>{label}</span>
        </strong>
        {description && <small>{description}</small>}
      </div>
      <div className="sp-toggle-switch">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <div className="sp-toggle-track">
          <div className="sp-toggle-thumb" />
        </div>
      </div>
    </label>
  )
}

type CardProps = {
  icon: React.ReactNode
  iconVariant?: 'default' | 'neutral' | 'danger' | 'warning'
  title: string
  description: string
  children: React.ReactNode
  footer?: React.ReactNode
  dangerBorder?: boolean
  warningBorder?: boolean
  isHighlighted?: boolean
  id?: string
  dataTour?: string
}

function Card({ id, icon, iconVariant = 'default', title, description, children, footer, dangerBorder, warningBorder, isHighlighted, dataTour }: CardProps) {
  const borderClass = dangerBorder ? ' sp-card--danger' : warningBorder ? ' sp-card--warning' : ''
  const flashClass = isHighlighted ? ' sp-card--flash' : ''
  const headingId = id ? `${id}-title` : undefined
  return (
    <section id={id} aria-labelledby={headingId} data-tour={dataTour} className={`sp-card${borderClass}${flashClass}`}>
      <div className="sp-card-header">
        <div className={`sp-card-icon sp-card-icon--${iconVariant}`}>{icon}</div>
        <div className="sp-card-header-text">
          <h2 id={headingId}>{title}</h2>
          <p>{description}</p>
        </div>
      </div>
      <div className="sp-card-body">{children}</div>
      {footer && <div className="sp-card-footer">{footer}</div>}
    </section>
  )
}

type SessionItemProps = {
  session: SessionViewModel
  isRevoking: boolean
  showAllSessions: boolean
  onRevoke: (session: UserSession) => void
  t: any
  lng?: string
}

function SessionItem({ session, isRevoking, showAllSessions, onRevoke, t, lng }: SessionItemProps) {
  const classNames = [
    'sp-session-item',
    session.revokedAt ? 'sp-session-item--revoked' : '',
    session.isCurrent ? 'sp-session-item--current' : '',
  ].filter(Boolean).join(' ')

  return (
    <article className={classNames}>
      <div className="sp-session-icon">
        <Laptop size={16} />
      </div>
      <div className="sp-session-main">
        <div className="sp-session-title-row">
          <strong>{getSessionTitle(session, t)}</strong>
          {session.isCurrent && <span className="sp-badge sp-badge--current">{t('sessionCurrent')}</span>}
          {session.revokedAt && <span className="sp-badge sp-badge--revoked">{t('sessionRevoked')}</span>}
        </div>
        <div className="sp-session-meta">
          <span>{t('ip')}: {session.ipAddress || t('sessionUnknown')}</span>
          <span>{t('createdAt')}: {formatDateTime(session.createdAt, t, lng)}</span>
          <span>{t('expiresAt')}: {formatDateTime(session.expiresAt, t, lng)}</span>
        </div>
      </div>
      <button
        className="sp-btn sp-btn--danger sp-btn--sm"
        disabled={Boolean(session.revokedAt) || isRevoking}
        onClick={() => onRevoke(session)}
        tabIndex={session.isCollapsible && !showAllSessions ? -1 : undefined}
        type="button"
      >
        <LogOut size={13} />
        {isRevoking ? t('revoking') : t('revokeBtn')}
      </button>
    </article>
  )
}


import { useSettingsPageController } from '../../hooks/views/useSettingsPageController'

export function SettingsPage(props: SettingsPageProps) {
  const { theme, toggleTheme } = useTheme()
  const {
    activeSection,
    activeSessions,
    allowCamera,
    allowMicrophone,
    browserPushPermission,
    confirmDialog,
    confirmRevokeOtherSessions,
    confirmRevokeSession,
    deactivateErrors,
    deactivateForm,
    deleteErrors,
    deleteForm,
    expandedSessionHeight,
    expandedSessionItems,
    expandedSessionsRef,
    handleAllowCameraChange,
    handleAllowMicrophoneChange,
    handleConfirmDialog,
    handleDeactivateAccountSubmit,
    handleDeactivateFieldChange,
    handleDeleteAccountSubmit,
    handleDeleteFieldChange,
    handlePasswordFieldChange,
    handlePasswordSubmit,
    handlePrivacyChange,
    handleToggleSessionHistory,
    handleToggleDnd,
    handleToggleHidePreview,
    handleToggleSound,
    handleToggleWebPush,
    hiddenSessionCount,
    highlightedSection,
    i18n,
    isChangingPassword,
    isDeactivatingAccount,
    isDeletingAccount,
    isLoadingSessions,
    isRevokingOtherSessions,
    isSavingPrivacy,
    isUpdatingPushPref,
    loadSessions,
    navRef,
    notificationPrefs,
    pageRef,
    passwordErrors,
    passwordForm,
    refreshCooldown,
    renderExpandedSessions,
    revokingSessionId,
    scrollToSection,
    sessionItems,
    sessionSummaryParts,
    sessions,
    setConfirmDialog,
    showActivityStatus,
    showAddress,
    showAllSessions,
    showBio,
    showBirthDate,
    showGender,
    showPhone,
    showReadReceipts,
    showStatusMessage,
    showTypingIndicator,
    t
  } = useSettingsPageController(props)

  useAutoTour('settings', true, props.currentUser?.id)

  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>(() => getSavedAccounts())
  const [switchingId, setSwitchingId] = useState<string | number | null>(null)

  useEffect(() => {
    setSavedAccounts(getSavedAccounts())
  }, [props.currentUser])

  const {
    currentUser, onUserChange, pushToast
  } = props
  const isAdminAccount = currentUser?.role === 'admin' || currentUser?.role === 'owner'

  return (
    <section ref={pageRef} className="sp-page" aria-labelledby="settings-title">
      <header className="sp-page-header">
        <div className="sp-page-kicker">
          <Settings size={12} />
          {t('pageKicker')}
        </div>
        <h1 id="settings-title">{t('pageTitle')}</h1>
      </header>

      <div className="sp-layout">
        <nav ref={navRef} className="sp-nav" aria-label={t('navSettings')}>
          <button
            data-section-id="privacy-activity"
            aria-current={activeSection === 'privacy-activity' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'privacy-activity' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('privacy-activity')}
          >
            <Eye size={16} /> <span>{t('navPrivacy')}</span>
          </button>
          <button
            data-section-id="device-settings"
            aria-current={activeSection === 'device-settings' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'device-settings' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('device-settings')}
          >
            <Camera size={16} /> <span>{t('navDevice')}</span>
          </button>
          <button
            data-section-id="app-settings"
            aria-current={activeSection === 'app-settings' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'app-settings' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('app-settings')}
          >
            <Settings size={16} /> <span>{t('appTitle')}</span>
          </button>
          <button
            data-section-id="notification-settings"
            aria-current={activeSection === 'notification-settings' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'notification-settings' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('notification-settings')}
          >
            <Bell size={16} /> <span>{t('notificationSettingsNav', { defaultValue: 'Thông báo' })}</span>
          </button>
          <button
            data-section-id="privacy-profile"
            aria-current={activeSection === 'privacy-profile' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'privacy-profile' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('privacy-profile')}
          >
            <IdCard size={16} /> <span>{t('navProfile')}</span>
          </button>
          <button
            data-section-id="password"
            aria-current={activeSection === 'password' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'password' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('password')}
          >
            <KeyRound size={16} /> <span>{t('navPassword')}</span>
          </button>
          <button
            data-section-id="two-factor"
            aria-current={activeSection === 'two-factor' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'two-factor' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('two-factor')}
          >
            <ShieldCheck size={16} /> <span>{t('navTwoFactor')}</span>
          </button>
          <button
            data-section-id="sessions"
            aria-current={activeSection === 'sessions' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'sessions' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('sessions')}
          >
            <Laptop size={16} /> <span>{t('navSessions')}</span>
          </button>
          <button
            data-section-id="switch-accounts"
            aria-current={activeSection === 'switch-accounts' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'switch-accounts' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('switch-accounts')}
          >
            <Users size={16} /> <span>{t('accountSwitcher.title', { defaultValue: 'Chuyển tài khoản' })}</span>
          </button>
          <button
            data-section-id="tutorial-settings"
            aria-current={activeSection === 'tutorial-settings' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'tutorial-settings' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('tutorial-settings')}
          >
            <Compass size={16} /> <span>{t('navTutorial')}</span>
          </button>
          {!isAdminAccount && (
            <>
              <div className="sp-nav-divider" />
              <button
                data-section-id="deactivate-account"
                aria-current={activeSection === 'deactivate-account' ? 'location' : undefined}
                className={`sp-nav-item sp-nav-item--warning${activeSection === 'deactivate-account' ? ' sp-nav-item--active' : ''}`}
                type="button"
                onClick={() => scrollToSection('deactivate-account')}
              >
                <PauseCircle size={16} /> <span>{t('navDeactivate')}</span>
              </button>
              <button
                data-section-id="delete-account"
                aria-current={activeSection === 'delete-account' ? 'location' : undefined}
                className={`sp-nav-item sp-nav-item--danger${activeSection === 'delete-account' ? ' sp-nav-item--active' : ''}`}
                type="button"
                onClick={() => scrollToSection('delete-account')}
              >
                <Trash2 size={16} /> <span>{t('navDelete')}</span>
              </button>
            </>
          )}
        </nav>

        <div className="sp-main">
          <Card
            id="privacy-activity"
            isHighlighted={highlightedSection === 'privacy-activity'}
            icon={showActivityStatus ? <Eye size={16} /> : <EyeOff size={16} />}
            title={t('privacyActivity')}
            description={t('privacyActivityDesc')}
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
          >
            <div className="sp-toggle-group">
              <ToggleRow
                icon={theme === 'dark' ? <Moon size={15} /> : <Sun size={15} />}
                label={t('darkMode', { defaultValue: 'Chế độ tối' })}
                description={theme === 'dark'
                  ? t('darkModeOnDesc', { defaultValue: 'Đang sử dụng giao diện tối giúp dịu mắt.' })
                  : t('darkModeOffDesc', { defaultValue: 'Đang sử dụng giao diện sáng rõ nét.' })}
                checked={theme === 'dark'}
                onChange={() => toggleTheme()}
              />
              <label className="sp-toggle-row">
                <div className="sp-toggle-text">
                  <strong>
                    <span className="sp-label-icon"><Globe size={15} /></span>
                    <span>{t('language')}</span>
                  </strong>
                  <small>{t('languageDesc')}</small>
                </div>
                <div className="sp-toggle-select">
                  <select
                    className="sp-select"
                    value={i18n.language?.startsWith('vi') ? 'vi' : 'en'}
                    onChange={(e) => {
                      i18n.changeLanguage(e.target.value)
                      localStorage.setItem('language', e.target.value)
                    }}
                  >
                    <option value="en">English (US)</option>
                    <option value="vi">Tiếng Việt (VN)</option>
                  </select>
                </div>
              </label>
            </div>
          </Card>

          <Card
            id="notification-settings"
            isHighlighted={highlightedSection === 'notification-settings'}
            icon={notificationPrefs.doNotDisturb ? <BellOff size={16} /> : <Bell size={16} />}
            title={t('notificationSettingsTitle', { defaultValue: 'Thông báo & Âm thanh' })}
            description={t('notificationSettingsDesc', { defaultValue: 'Kiểm soát thông báo đẩy trình duyệt, âm thanh và quyền riêng tư trên màn hình khóa.' })}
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
            </div>
          </Card>

          <Card
            id="privacy-profile"
            isHighlighted={highlightedSection === 'privacy-profile'}
            icon={<IdCard size={16} />}
            iconVariant="neutral"
            title={t('profileDisplay')}
            description={t('profileDisplayDesc')}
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
            id="password"
            isHighlighted={highlightedSection === 'password'}
            icon={<KeyRound size={16} />}
            title={currentUser?.hasPassword === false ? t('setInitialPwdTitle', { defaultValue: 'Thiết lập mật khẩu đăng nhập' }) : t('changePwd')}
            description={currentUser?.hasPassword === false ? t('setInitialPwdDesc', { defaultValue: 'Tài khoản liên kết OAuth chưa có mật khẩu. Tạo mật khẩu để có thể đăng nhập bằng Email.' }) : t('changePwdDesc')}
            footer={
              <button
                className="sp-btn sp-btn--primary"
                disabled={
                  isChangingPassword ||
                  (currentUser?.hasPassword !== false
                    ? (!passwordForm.currentPassword && !passwordForm.newPassword && !passwordForm.confirmNewPassword)
                    : (!passwordForm.newPassword && !passwordForm.confirmNewPassword))
                }
                form="password-form"
                type="submit"
              >
                <KeyRound size={14} />
                {isChangingPassword ? t('saving') : t('savePwd')}
              </button>
            }
          >
            <form id="password-form" className="sp-field-group" onSubmit={handlePasswordSubmit}>
              {currentUser?.hasPassword !== false ? (
                <div className="sp-field">
                  <label htmlFor="currentPassword">
                    <Lock size={13} />
                    <span>{t('currentPwd')}</span>
                  </label>
                  <input
                    autoComplete="current-password"
                    id="currentPassword"
                    name="currentPassword"
                    onChange={handlePasswordFieldChange}
                    placeholder="••••••••"
                    type="password"
                    value={passwordForm.currentPassword}
                  />
                  {passwordErrors.currentPassword && <span className="sp-field-error">{passwordErrors.currentPassword}</span>}
                </div>
              ) : null}
              <div className="sp-field">
                <label htmlFor="newPassword">
                  <KeyRound size={13} />
                  <span>{t('newPwd')}</span>
                </label>
                <input
                  autoComplete="new-password"
                  id="newPassword"
                  maxLength={72}
                  minLength={8}
                  name="newPassword"
                  onChange={handlePasswordFieldChange}
                  placeholder="••••••••"
                  type="password"
                  value={passwordForm.newPassword}
                />
                {passwordErrors.newPassword && <span className="sp-field-error">{passwordErrors.newPassword}</span>}
              </div>
              <div className="sp-field">
                <label htmlFor="confirmNewPassword">
                  <ShieldCheck size={13} />
                  <span>{t('confirmNewPwd')}</span>
                </label>
                <input
                  autoComplete="new-password"
                  id="confirmNewPassword"
                  maxLength={72}
                  minLength={8}
                  name="confirmNewPassword"
                  onChange={handlePasswordFieldChange}
                  placeholder="••••••••"
                  type="password"
                  value={passwordForm.confirmNewPassword}
                />
                {passwordErrors.confirmNewPassword && <span className="sp-field-error">{passwordErrors.confirmNewPassword}</span>}
              </div>
            </form>
          </Card>

          <Card
            id="two-factor"
            isHighlighted={highlightedSection === 'two-factor'}
            dataTour="settings-security-2fa"
            icon={<ShieldCheck size={16} />}
            title={t('twoFactor.title')}
            description={t('twoFactor.description')}
          >
            <TwoFactorSettings
              isEnabled={!!currentUser?.twoFactorEnabled}
              hasPassword={currentUser?.hasPassword !== false}
              backupCodesRemaining={currentUser?.backupCodesRemaining ?? 0}
              onEnabled={(remaining) => {
                if (currentUser) {
                  onUserChange({
                    ...currentUser,
                    twoFactorEnabled: true,
                    backupCodesRemaining: remaining ?? currentUser.backupCodesRemaining ?? 8,
                  })
                }
              }}
              onDisabled={() => {
                if (currentUser) {
                  onUserChange({ ...currentUser, twoFactorEnabled: false, backupCodesRemaining: 0 })
                }
              }}
              onBackupCodesRegenerated={(remaining) => {
                if (currentUser) {
                  onUserChange({ ...currentUser, backupCodesRemaining: remaining })
                }
              }}
              pushToast={pushToast}
            />
          </Card>

          <section id="sessions" data-tour="settings-sessions" className={`sp-card${highlightedSection === 'sessions' ? ' sp-card--flash' : ''}`} aria-labelledby="sessions-title">
            <div className="sp-card-header">
              <div className="sp-card-icon sp-card-icon--default">
                <ShieldCheck size={16} />
              </div>
              <div className="sp-card-header-text">
                <h2 id="sessions-title">{t('sessionsTitle')}</h2>
                <p>{t('sessionsDesc')}</p>
              </div>
            </div>
            <div className="sp-card-body">
              <div className="sp-session-toolbar">
                <button
                  className="sp-btn sp-btn--ghost"
                  disabled={isLoadingSessions || refreshCooldown > 0}
                  onClick={() => void loadSessions(true)}
                  type="button"
                >
                  <RefreshCw size={13} className={isLoadingSessions ? 'spin' : ''} />
                  {isLoadingSessions ? t('refreshing') : refreshCooldown > 0 ? t('refreshCooldown', { seconds: refreshCooldown }) : t('refresh')}
                </button>
                <button
                  className="sp-btn sp-btn--danger"
                  disabled={isRevokingOtherSessions || activeSessions.length === 0}
                  onClick={confirmRevokeOtherSessions}
                  type="button"
                >
                  <LogOut size={13} />
                  {isRevokingOtherSessions ? t('revoking') : t('revokeOther')}
                </button>
              </div>

              <div className="sp-session-summary">
                <span>{sessionSummaryParts.length ? sessionSummaryParts.join(' · ') : t('noSessions')}</span>
                {hiddenSessionCount > 0 && (
                  <button
                    aria-controls={renderExpandedSessions ? 'session-list-expanded' : undefined}
                    aria-expanded={showAllSessions}
                    className="sp-toggle-link"
                    onClick={handleToggleSessionHistory}
                    type="button"
                  >
                    <ChevronDown size={12} className={showAllSessions ? 'rotate-180' : ''} />
                    {showAllSessions ? t('hideHistory') : t('viewMore', { count: hiddenSessionCount })}
                  </button>
                )}
              </div>

              <div className="sp-session-list">
                {sessions.length === 0 && !isLoadingSessions && (
                  <p className="sp-session-empty">{t('noSessions')}</p>
                )}
                {sessionItems.map((session) => (
                  <SessionItem
                    key={session.id}
                    session={session}
                    isRevoking={revokingSessionId === session.id}
                    showAllSessions={showAllSessions}
                    onRevoke={confirmRevokeSession}
                    t={t}
                    lng={i18n.language}
                  />
                ))}

                {renderExpandedSessions && (
                  <div
                    aria-hidden={!showAllSessions}
                    className={`sp-session-expansion${showAllSessions ? ' sp-session-expansion--open' : ''}`}
                    id="session-list-expanded"
                    style={{ maxHeight: showAllSessions ? expandedSessionHeight : 0 }}
                  >
                    <div className="sp-session-expansion-inner" ref={expandedSessionsRef}>
                      {expandedSessionItems.map((session) => (
                        <SessionItem
                          key={session.id}
                          session={session}
                          isRevoking={revokingSessionId === session.id}
                          showAllSessions={showAllSessions}
                          onRevoke={confirmRevokeSession}
                          t={t}
                          lng={i18n.language}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          <section id="switch-accounts" className={`sp-card${highlightedSection === 'switch-accounts' ? ' sp-card--flash' : ''}`} aria-labelledby="switch-accounts-title">
            <div className="sp-card-header">
              <div className="sp-card-icon sp-card-icon--default">
                <Users size={16} />
              </div>
              <div className="sp-card-header-text">
                <h2 id="switch-accounts-title">{t('accountSwitcher.title', { defaultValue: 'Chuyển tài khoản' })}</h2>
                <p>{t('accountSwitcher.recentAccountsSub', { defaultValue: 'Chuyển đổi nhanh giữa các tài khoản đã đăng nhập trên thiết bị này.' })}</p>
              </div>
            </div>
            <div className="sp-card-body">
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {savedAccounts.length === 0 && (
                  <p style={{ color: 'var(--color-text-muted, #94a3b8)', fontSize: '13px', margin: '4px 0' }}>
                    {t('accountSwitcher.noSavedAccounts', { defaultValue: 'Chưa có tài khoản nào được lưu trên thiết bị này.' })}
                  </p>
                )}
                {savedAccounts.map((account: SavedAccount) => {
                  const isCurrent = String(account.user.id) === String(currentUser?.id) || account.user.email === currentUser?.email
                  const isSessionActive = isSavedAccountSessionActive(account)
                  return (
                    <div
                      key={account.user.id}
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 14px',
                        borderRadius: '12px',
                        background: isCurrent ? 'rgba(20, 184, 166, 0.1)' : 'var(--surface-soft)',
                        border: isCurrent ? '1px solid rgba(20, 184, 166, 0.35)' : '1px solid var(--line)',
                        gap: '12px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                        {account.user.avatarUrl ? (
                          <img
                            src={account.user.avatarUrl}
                            alt=""
                            decoding="async"
                            loading="lazy"
                            style={{ width: '40px', height: '40px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                          />
                        ) : (
                          <div
                            style={{
                              width: '40px',
                              height: '40px',
                              borderRadius: '50%',
                              background: 'linear-gradient(135deg, #14b8a6, #2563eb)',
                              color: '#fff',
                              display: 'grid',
                              placeItems: 'center',
                              fontWeight: 700,
                              fontSize: '16px',
                              flexShrink: 0,
                            }}
                          >
                            {account.user.displayName?.[0] || account.user.fullName?.[0] || 'U'}
                          </div>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: '14px', color: 'var(--text)' }}>
                              {account.user.displayName || account.user.fullName}
                            </strong>
                            {isCurrent ? (
                              <span className="sp-account-active-badge">
                                {t('accountSwitcher.activeNow', { defaultValue: 'Đang hoạt động' })}
                              </span>
                            ) : (
                              <span className={`recent-account-session-badge ${isSessionActive ? 'is-active' : 'is-expired'}`}>
                                {isSessionActive
                                  ? t('accountSwitcher.sessionReady', { defaultValue: 'Phiên sẵn sàng' })
                                  : t('accountSwitcher.sessionExpiredShort', { defaultValue: 'Hết phiên • Cần đăng nhập lại' })}
                              </span>
                            )}
                          </div>
                          <span style={{ fontSize: '12px', color: 'var(--muted)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {account.user.email}
                          </span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                        {!isCurrent && props.onSwitchAccount && (
                          <button
                            type="button"
                            className="sp-btn sp-btn--ghost"
                            disabled={Boolean(switchingId)}
                            onClick={async () => {
                              setSwitchingId(account.user.id)
                              try {
                                await props.onSwitchAccount?.(account)
                              } finally {
                                setSwitchingId(null)
                                setSavedAccounts(getSavedAccounts())
                              }
                            }}
                            style={{
                              fontSize: '12.5px',
                              padding: '6px 12px',
                              minWidth: '68px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '6px',
                            }}
                          >
                            {switchingId === account.user.id ? (
                              <>
                                <RefreshCw size={14} className="animate-spin" />
                                <span>{t('accountSwitcher.switchAccount', { defaultValue: 'Chuyển' })}</span>
                              </>
                            ) : (
                              <>
                                <ArrowLeftRight size={14} />
                                <span>{t('accountSwitcher.switchAccount', { defaultValue: 'Chuyển' })}</span>
                              </>
                            )}
                          </button>
                        )}
                        {!isCurrent && (
                          <button
                            type="button"
                            className="sp-btn sp-btn--danger"
                            onClick={() => {
                              const accountName = account.user.displayName || account.user.fullName || account.user.email
                              setConfirmDialog({
                                title: t('accountSwitcher.removeAccount', { defaultValue: 'Xóa tài khoản khỏi thiết bị' }),
                                description: t('accountSwitcher.removeAccountConfirm', {
                                  name: accountName,
                                  defaultValue: `Bạn có chắc chắn muốn xóa tài khoản ${accountName} khỏi thiết bị này không?`,
                                }),
                                confirmLabel: t('delete', { defaultValue: 'Xóa' }),
                                tone: 'danger',
                                onConfirm: () => {
                                  removeSavedAccount(account.user.id)
                                  setSavedAccounts(getSavedAccounts())
                                },
                              })
                            }}
                            aria-label={t('accountSwitcher.removeAccount', { defaultValue: 'Xóa tài khoản khỏi thiết bị' })}
                            title={t('accountSwitcher.removeAccount', { defaultValue: 'Xóa tài khoản khỏi thiết bị' })}
                            style={{
                              fontSize: '12.5px',
                              padding: '6px 12px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '6px',
                            }}
                          >
                            <Trash2 size={14} />
                            <span>{t('accountSwitcher.removeBtn', { defaultValue: 'Xóa' })}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}

                {props.onAddAccount && (
                  <button
                    type="button"
                    className="sp-btn sp-btn--ghost"
                    onClick={props.onAddAccount}
                    style={{
                      justifyContent: 'center',
                      padding: '10px 14px',
                      borderRadius: '10px',
                      border: '1px dashed rgba(20, 184, 166, 0.4)',
                      marginTop: '4px',
                      fontWeight: 600,
                    }}
                  >
                    <Plus size={15} />
                    <span>{t('accountSwitcher.addAccount', { defaultValue: 'Đăng nhập bằng tài khoản khác' })}</span>
                  </button>
                )}
              </div>
            </div>
          </section>

          <Card
            id="tutorial-settings"
            isHighlighted={highlightedSection === 'tutorial-settings'}
            dataTour="settings-tutorial-replay"
            icon={<Compass size={16} />}
            title={t('tutorial.cardTitle')}
            description={t('tutorial.cardDesc')}
          >
            <div className="tutorial-replay-actions" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                <button
                  type="button"
                  className="sp-btn sp-btn--ghost"
                  style={{ justifyContent: 'flex-start', padding: '10px 14px', borderRadius: '10px' }}
                  onClick={() => {
                    props.pushToast?.(t('tutorial.launchingChat'), 'info')
                    navigateToTour('chat', props.onChangeView)
                  }}
                >
                  <MessageSquare size={16} />
                  <span>{t('tutorial.replayChat')}</span>
                </button>
                <button
                  type="button"
                  className="sp-btn sp-btn--ghost"
                  style={{ justifyContent: 'flex-start', padding: '10px 14px', borderRadius: '10px' }}
                  onClick={() => {
                    props.pushToast?.(t('tutorial.launchingStory'), 'info')
                    navigateToTour('story', props.onChangeView)
                  }}
                >
                  <Sparkles size={16} />
                  <span>{t('tutorial.replayStory')}</span>
                </button>
                <button
                  type="button"
                  className="sp-btn sp-btn--ghost"
                  style={{ justifyContent: 'flex-start', padding: '10px 14px', borderRadius: '10px' }}
                  onClick={() => {
                    props.pushToast?.(t('tutorial.launchingProfile'), 'info')
                    navigateToTour('profile', props.onChangeView)
                  }}
                >
                  <UserRound size={16} />
                  <span>{t('tutorial.replayProfile')}</span>
                </button>
                <button
                  type="button"
                  className="sp-btn sp-btn--ghost"
                  style={{ justifyContent: 'flex-start', padding: '10px 14px', borderRadius: '10px' }}
                  onClick={() => {
                    props.pushToast?.(t('tutorial.launchingSettings'), 'info')
                    navigateToTour('settings', props.onChangeView)
                  }}
                >
                  <Settings size={16} />
                  <span>{t('tutorial.replaySettings')}</span>
                </button>
              </div>

              <div style={{ marginTop: '4px', paddingTop: '12px', borderTop: '1px solid var(--border-color, rgba(255,255,255,0.08))' }}>
                <button
                  type="button"
                  className="sp-btn sp-btn--danger"
                  style={{ padding: '8px 14px', fontSize: '0.85rem' }}
                  onClick={() => {
                    stopActiveTour()
                    useTutorialStore.getState().resetAllTours()
                    props.pushToast?.(t('tutorial.resetSuccess'), 'info')
                  }}
                >
                  <RotateCcw size={14} />
                  <span>{t('tutorial.resetAll')}</span>
                </button>
              </div>
            </div>
          </Card>

          {!isAdminAccount && (
            <>
              <Card
                id="deactivate-account"
                isHighlighted={highlightedSection === 'deactivate-account'}
                icon={<PauseCircle size={16} />}
                iconVariant="warning"
                title={t('deactivateAccount')}
                description={t('deactivateDesc')}
                warningBorder
                footer={
                  <button
                    className="sp-btn sp-btn--warning"
                    disabled={isDeactivatingAccount || (currentUser?.hasPassword !== false && !deactivateForm.password)}
                    form="deactivate-form"
                    type="submit"
                  >
                    <PauseCircle size={14} />
                    {isDeactivatingAccount ? t('deactivatingBtn') : t('deactivateBtn')}
                  </button>
                }
              >
                <form id="deactivate-form" className="sp-field-group" onSubmit={handleDeactivateAccountSubmit}>
                  <div className="sp-field">
                    <label htmlFor="deactivate-reason" className="sp-field-label--warning">
                      <HelpCircle size={13} />
                      <span>{t('deactivateReason')}</span>
                    </label>
                    <select
                      id="deactivate-reason"
                      name="reason"
                      value={deactivateForm.reason || ''}
                      onChange={handleDeactivateFieldChange}
                      className="sp-select"
                    >
                      <option value="">{t('deactivateReasonPlaceholder')}</option>
                      <option value="break">{t('deactivateReasonBreak')}</option>
                      <option value="not_needed">{t('deactivateReasonNotNeeded')}</option>
                      <option value="privacy">{t('deactivateReasonPrivacy')}</option>
                      <option value="other">{t('deactivateReasonOther')}</option>
                    </select>
                  </div>
                  {currentUser?.hasPassword !== false ? (
                    <div className="sp-field">
                      <label htmlFor="deactivate-password" className="sp-field-label--warning">
                        <Lock size={13} />
                        <span>{t('currentPwd')}</span>
                      </label>
                      <input
                        autoComplete="current-password"
                        id="deactivate-password"
                        name="password"
                        onChange={handleDeactivateFieldChange}
                        placeholder={t('pwdPlaceholder')}
                        type="password"
                        value={deactivateForm.password}
                      />
                      {deactivateErrors.password && <span className="sp-field-error">{deactivateErrors.password}</span>}
                    </div>
                  ) : null}
                </form>
              </Card>

              <Card
                id="delete-account"
                isHighlighted={highlightedSection === 'delete-account'}
                icon={<AlertTriangle size={16} />}
                iconVariant="danger"
                title={t('deleteAccount')}
                description={t('deleteDesc')}
                dangerBorder
                footer={
                  <button
                    className="sp-btn sp-btn--danger"
                    disabled={
                      isDeletingAccount ||
                      (currentUser?.hasPassword !== false
                        ? (!deleteForm.password && !deleteForm.confirmationText)
                        : !deleteForm.confirmationText)
                    }
                    form="delete-form"
                    type="submit"
                  >
                    <Trash2 size={14} />
                    {isDeletingAccount ? t('deletingBtn') : t('deleteBtn')}
                  </button>
                }
              >
                <form id="delete-form" className="sp-field-group" onSubmit={handleDeleteAccountSubmit}>
                  {currentUser?.hasPassword !== false ? (
                    <div className="sp-field">
                      <label htmlFor="delete-password" className="sp-field-label--danger">
                        <Lock size={13} />
                        <span>{t('currentPwd')}</span>
                      </label>
                      <input
                        autoComplete="current-password"
                        id="delete-password"
                        name="password"
                        onChange={handleDeleteFieldChange}
                        placeholder={t('pwdPlaceholder')}
                        type="password"
                        value={deleteForm.password}
                      />
                      {deleteErrors.password && <span className="sp-field-error">{deleteErrors.password}</span>}
                    </div>
                  ) : null}
                  <div className="sp-field">
                    <label htmlFor="delete-confirm" className="sp-field-label--danger">
                      <AlertTriangle size={13} />
                      <span>{t('deleteConfirmLabel')}</span>
                    </label>
                    <input
                      autoComplete="off"
                      id="delete-confirm"
                      name="confirmationText"
                      onChange={handleDeleteFieldChange}
                      placeholder={t('deleteConfirmPlaceholder')}
                      value={deleteForm.confirmationText}
                    />
                    {deleteErrors.confirmationText && <span className="sp-field-error">{deleteErrors.confirmationText}</span>}
                  </div>
                </form>
              </Card>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        dialog={confirmDialog}
        isWorking={isDeletingAccount || isDeactivatingAccount || isRevokingOtherSessions || Boolean(revokingSessionId)}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={() => void handleConfirmDialog()}
      />
    </section>
  )
}
