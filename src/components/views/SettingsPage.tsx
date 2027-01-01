import '../../styles/core/settings-redesign.css'
import { lazy, Suspense } from 'react'
import {
  Ban,
  Bell,
  Cake,
  Camera,
  Compass,
  Crown,
  Eye,
  IdCard,
  KeyRound,
  Laptop,
  Link2,
  Mail,
  PauseCircle,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import type { SavedAccount } from '../../services/storage/authStorage'
import { useTheme } from '../providers/ThemeProvider'
import { useAutoTour } from '../../features/tutorial'
import type { AppView } from '../../types'
import { resolveClientEffectiveTier } from '../../utils/subscriptionPlans'
import { useSettingsPageController } from '../../hooks/views/useSettingsPageController'
import { SettingsSearchBar, type SettingsSearchItem } from '../settings/SettingsSearchBar'

const ConfirmDialog = lazy(() => import('../ui/ConfirmDialog').then((m) => ({ default: m.ConfirmDialog })))
const SubscriptionSettingsSection = lazy(() => import('../settings/SubscriptionSettingsSection').then((m) => ({ default: m.SubscriptionSettingsSection })))
const PrivacySettingsSection = lazy(() => import('../settings/PrivacySettingsSection').then((m) => ({ default: m.PrivacySettingsSection })))
const NotificationsSettingsSection = lazy(() => import('../settings/NotificationsSettingsSection').then((m) => ({ default: m.NotificationsSettingsSection })))
const MilestoneSettingsSection = lazy(() => import('../settings/MilestoneSettingsSection').then((m) => ({ default: m.MilestoneSettingsSection })))
const SecuritySettingsSection = lazy(() => import('../settings/SecuritySettingsSection').then((m) => ({ default: m.SecuritySettingsSection })))
const SessionsSettingsSection = lazy(() => import('../settings/SessionsSettingsSection').then((m) => ({ default: m.SessionsSettingsSection })))
const DangerZoneSection = lazy(() => import('../settings/DangerZoneSection').then((m) => ({ default: m.DangerZoneSection })))

export type SettingsPageProps = {
  currentUser: AuthUser | null
  onAccountDeleted: (deletionScheduledAt?: string | null) => void
  onAccountDeactivated?: () => void
  onLogout?: () => void
  onSessionRevoked?: () => void
  onUserChange: (user: AuthUser) => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
  onChangeView?: (view: AppView) => void
  onSwitchAccount?: (account: SavedAccount) => Promise<boolean> | void
  onAddAccount?: () => void
}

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
    expandedSections,
    toggleSectionExpanded,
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
    handleToggleAutoChatHeads,
    handleToggleDnd,
    handleToggleHidePreview,
    handleToggleSound,
    handleToggleWebPush,
    handleUpdateMilestonePreferences,
    hiddenSessionCount,
    highlightedSection,
    i18n,
    isChangingPassword,
    isDeactivatingAccount,
    isDeletingAccount,
    isLoadingMilestonePrefs,
    isLoadingSessions,
    isRevokingOtherSessions,
    isSavingMilestonePrefs,
    isSavingPrivacy,
    isUpdatingPushPref,
    loadSessions,
    milestonePrefs,
    navRef,
    notificationPrefs,
    pageRef,
    passwordErrors,
    passwordForm,
    refreshCooldown,
    renderExpandedSessions,
    revokingSessionId,
    scrollToSection,
    setActiveSection,
    sessionItems,
    sessionSummaryParts,
    sessions,
    setConfirmDialog,
    setDeactivateErrors,
    setDeactivateForm,
    setDeleteErrors,
    setDeleteForm,
    selectedDangerAction,
    setSelectedDangerAction,
    showActivityStatus,
    showAddress,
    showAllSessions,
    showBio,
    showBirthDate,
    showGender,
    showPhone,
    showReadReceipts,
    allowPostTagging,
    reviewTaggedPosts,
    showStatusMessage,
    showTypingIndicator,
    t,
  } = useSettingsPageController(props)

  useAutoTour('settings', true, props.currentUser?.id)

  const { currentUser, onUserChange, pushToast } = props
  const isAdminAccount = currentUser?.role === 'admin' || currentUser?.role === 'owner'
  const effectivePlanTier =
    currentUser?.effectivePlanTier || resolveClientEffectiveTier(currentUser?.planTier, currentUser?.role)

  const settingsSearchItems: SettingsSearchItem[] = [
    {
      id: 'subscription',
      label: t('navSubscription'),
      description: t('searchMeta.subscriptionDesc'),
      keywords: ['subscription', 'plan', 'free', 'plus', 'pro', 'goi dang ky', 'nang cap', 'thanh toan', 'han muc', 'quota', 'billing', 'history', 'upgrade'],
      icon: <Crown size={15} />,
    },
    {
      id: 'privacy-activity',
      label: t('navPrivacy'),
      description: t('privacyActivityDesc'),
      keywords: ['privacy', 'quyen rieng tu', 'online', 'dang nhap', 'da xem', 'read receipts', 'typing', 'activity'],
      icon: <Eye size={15} />,
    },
    {
      id: 'sub:show-online',
      sectionId: 'privacy-activity',
      parentLabel: t('navPrivacy'),
      label: t('showOnline'),
      description: t('showOnlineDesc'),
      keywords: ['online', 'active status', 'trang thai hoat dong', 'presence', 'privacy'],
      icon: <Eye size={14} />,
    },
    {
      id: 'sub:show-typing',
      sectionId: 'privacy-activity',
      parentLabel: t('navPrivacy'),
      label: t('showTyping'),
      description: t('showTypingDesc'),
      keywords: ['typing', 'dang nhap', 'soan tin', 'indicator', 'privacy'],
      icon: <Eye size={14} />,
    },
    {
      id: 'sub:show-read',
      sectionId: 'privacy-activity',
      parentLabel: t('navPrivacy'),
      label: t('showRead'),
      description: t('showReadDesc'),
      keywords: ['read receipt', 'seen', 'da xem', 'da doc', 'privacy'],
      icon: <Eye size={14} />,
    },
    {
      id: 'post-tagging',
      label: t('postTaggingTitle', { defaultValue: 'Gắn thẻ & Bài viết' }),
      description: t('postTaggingDesc', {
        defaultValue: 'Kiểm soát ai có thể gắn thẻ bạn và xét duyệt thẻ trước khi hiển thị trên trang cá nhân.',
      }),
      keywords: ['tag', 'gan the', 'review', 'xet duyet', 'post', 'bai viet', 'privacy'],
      icon: <Eye size={15} />,
    },
    {
      id: 'device-settings',
      label: t('navDevice'),
      description: t('deviceDesc'),
      keywords: ['device', 'camera', 'microphone', 'mic', 'thiet bi', 'cuoc goi', 'video'],
      icon: <Camera size={15} />,
    },
    {
      id: 'sub:allow-camera',
      sectionId: 'device-settings',
      parentLabel: t('navDevice'),
      label: t('allowCamera'),
      description: t('allowCameraDesc'),
      keywords: ['camera', 'webcam', 'video call', 'may anh', 'thiet bi'],
      icon: <Camera size={14} />,
    },
    {
      id: 'sub:allow-microphone',
      sectionId: 'device-settings',
      parentLabel: t('navDevice'),
      label: t('allowMicrophone'),
      description: t('allowMicrophoneDesc'),
      keywords: ['microphone', 'mic', 'audio call', 'thu am', 'giong noi', 'thiet bi'],
      icon: <Camera size={14} />,
    },
    {
      id: 'app-settings',
      label: t('appTitle'),
      description: t('appDesc'),
      keywords: ['theme', 'dark', 'light', 'color', 'accent', 'mau', 'chu de', 'language', 'ngon ngu', 'giao dien', 'app'],
      icon: <Settings size={15} />,
    },
    {
      id: 'sub:dark-mode',
      sectionId: 'app-settings',
      parentLabel: t('appTitle'),
      label: t('darkMode'),
      description: t('appDesc'),
      keywords: ['dark mode', 'light mode', 'che do toi', 'che do sang', 'theme', 'appearance', 'giao dien'],
      icon: <Settings size={14} />,
    },
    {
      id: 'sub:language',
      sectionId: 'app-settings',
      parentLabel: t('appTitle'),
      label: t('language'),
      description: t('languageDesc'),
      keywords: ['language', 'english', 'vietnamese', 'ngon ngu', 'tieng viet', 'tieng anh', 'i18n'],
      icon: <Settings size={14} />,
    },
    {
      id: 'notification-settings',
      label: t('notificationSettingsNav'),
      description: t('notificationSettingsDesc'),
      keywords: ['notifications', 'thong bao', 'am thanh', 'sound', 'dnd', 'web push'],
      icon: <Bell size={15} />,
    },
    {
      id: 'sub:web-push',
      sectionId: 'notification-settings',
      parentLabel: t('notificationSettingsNav'),
      label: t('webPushLabel'),
      description: t('webPushDesc'),
      keywords: ['web push', 'browser notification', 'thong bao day', 'trinh duyet', 'push'],
      icon: <Bell size={14} />,
    },
    {
      id: 'sub:sound-alerts',
      sectionId: 'notification-settings',
      parentLabel: t('notificationSettingsNav'),
      label: t('soundAlertsLabel'),
      description: t('soundAlertsDesc'),
      keywords: ['sound', 'audio', 'am thanh', 'chuong bao', 'notification'],
      icon: <Bell size={14} />,
    },
    {
      id: 'sub:hide-preview',
      sectionId: 'notification-settings',
      parentLabel: t('notificationSettingsNav'),
      label: t('hidePreviewLabel'),
      description: t('hidePreviewDesc'),
      keywords: ['preview', 'lock screen', 'an noi dung', 'xem truoc', 'rieng tu'],
      icon: <Bell size={14} />,
    },
    {
      id: 'sub:dnd',
      sectionId: 'notification-settings',
      parentLabel: t('notificationSettingsNav'),
      label: t('dndLabel'),
      description: t('dndDesc'),
      keywords: ['dnd', 'do not disturb', 'khong lam phien', 'mute', 'tat thong bao'],
      icon: <Bell size={14} />,
    },
    {
      id: 'sub:auto-chat-heads',
      sectionId: 'notification-settings',
      parentLabel: t('notificationSettingsNav'),
      label: t('autoChatHeadsLabel'),
      description: t('autoChatHeadsDesc'),
      keywords: ['chat heads', 'bubble', 'bong bóng chat', 'bong bong', 'popup'],
      icon: <Bell size={14} />,
    },
    {
      id: 'milestone-settings',
      label: t('milestoneSettingsNav'),
      description: t('milestoneSettingsDesc'),
      keywords: ['milestone', 'birthday', 'sinh nhat', 'su kien', 'cot moc', 'mui gio', 'timezone'],
      icon: <Cake size={15} />,
    },
    {
      id: 'sub:birthday-alerts',
      sectionId: 'milestone-settings',
      parentLabel: t('milestoneSettingsNav'),
      label: t('milestoneBirthdayToggleLabel'),
      description: t('milestoneBirthdayToggleDesc'),
      keywords: ['birthday', 'sinh nhat', 'nhac sinh nhat', 'milestone'],
      icon: <Cake size={14} />,
    },
    {
      id: 'sub:anniversary-alerts',
      sectionId: 'milestone-settings',
      parentLabel: t('milestoneSettingsNav'),
      label: t('milestoneAnniversaryToggleLabel'),
      description: t('milestoneAnniversaryToggleDesc'),
      keywords: ['anniversary', 'ky niem', 'ngay ket ban', 'milestone'],
      icon: <Cake size={14} />,
    },
    {
      id: 'sub:notify-on-day',
      sectionId: 'milestone-settings',
      parentLabel: t('milestoneSettingsNav'),
      label: t('milestoneNotifyOnDayLabel'),
      description: t('milestoneNotifyOnDayDesc'),
      keywords: ['event day', 'dung ngay', 'nhac ngay', 'milestone'],
      icon: <Cake size={14} />,
    },
    {
      id: 'sub:days-before',
      sectionId: 'milestone-settings',
      parentLabel: t('milestoneSettingsNav'),
      label: t('milestoneDaysBeforeLabel'),
      description: t('milestoneSettingsDesc'),
      keywords: ['advance', 'reminder', 'nhac truoc', 'gio nhac', 'timezone', 'mui gio'],
      icon: <Cake size={14} />,
    },
    {
      id: 'privacy-profile',
      label: t('navProfile'),
      description: t('profileDisplayDesc'),
      keywords: ['profile', 'ho so', 'so dien thoai', 'phone', 'dia chi', 'address', 'bio', 'gioi tinh', 'ngay sinh'],
      icon: <IdCard size={15} />,
    },
    {
      id: 'blocked-users',
      label: t('blockedUsersTitle', { defaultValue: 'Danh sách đã chặn' }),
      description: t('blockedUsersDesc', { defaultValue: 'Quản lý các tài khoản bạn đã chặn nhắn tin và xem hồ sơ.' }),
      keywords: ['block', 'blocked', 'chan', 'da chan', 'bo chan', 'unblock', 'privacy'],
      icon: <Ban size={15} />,
    },
    {
      id: 'sub:profile-phone',
      sectionId: 'privacy-profile',
      parentLabel: t('navProfile'),
      label: t('phone'),
      description: t('phoneDesc'),
      keywords: ['phone', 'so dien thoai', 'sdt', 'profile'],
      icon: <IdCard size={14} />,
    },
    {
      id: 'sub:profile-status',
      sectionId: 'privacy-profile',
      parentLabel: t('navProfile'),
      label: t('statusMsg'),
      description: t('statusMsgDesc'),
      keywords: ['status message', 'ghi chu', 'dong trang thai', 'profile'],
      icon: <IdCard size={14} />,
    },
    {
      id: 'sub:profile-address',
      sectionId: 'privacy-profile',
      parentLabel: t('navProfile'),
      label: t('address'),
      description: t('addressDesc'),
      keywords: ['address', 'dia chi', 'location', 'profile'],
      icon: <IdCard size={14} />,
    },
    {
      id: 'sub:profile-gender',
      sectionId: 'privacy-profile',
      parentLabel: t('navProfile'),
      label: t('gender'),
      description: t('profileDisplayDesc'),
      keywords: ['gender', 'gioi tinh', 'profile'],
      icon: <IdCard size={14} />,
    },
    {
      id: 'sub:profile-birthdate',
      sectionId: 'privacy-profile',
      parentLabel: t('navProfile'),
      label: t('birthDate'),
      description: t('profileDisplayDesc'),
      keywords: ['birthday', 'birth date', 'ngay sinh', 'profile'],
      icon: <IdCard size={14} />,
    },
    {
      id: 'sub:profile-bio',
      sectionId: 'privacy-profile',
      parentLabel: t('navProfile'),
      label: t('bio'),
      description: t('bioDesc'),
      keywords: ['bio', 'tieu su', 'gioi thieu', 'profile'],
      icon: <IdCard size={14} />,
    },
    {
      id: 'password',
      label: t('navPassword'),
      description: t('searchMeta.passwordDesc'),
      keywords: ['password', 'mat khau', 'doi mat khau', 'security', 'bao mat'],
      icon: <KeyRound size={15} />,
    },
    {
      id: 'email-change',
      label: t('emailChange.title', { defaultValue: 'Đổi địa chỉ Email (xác minh OTP)' }),
      description: t('emailChange.description', { defaultValue: 'Cập nhật email đăng nhập với xác minh OTP.' }),
      keywords: ['email', 'doi email', 'change email', 'otp', 'xac minh', 'security', 'bao mat'],
      icon: <Mail size={15} />,
    },
    {
      id: 'oauth-accounts',
      label: t('oauthAccounts.title', { defaultValue: 'Tài khoản liên kết (OAuth)' }),
      description: t('oauthAccounts.description', { defaultValue: 'Quản lý liên kết Google và Facebook.' }),
      keywords: ['oauth', 'google', 'facebook', 'lien ket', 'huy lien ket', 'unlink', 'security'],
      icon: <Link2 size={15} />,
    },
    {
      id: 'two-factor',
      label: t('navTwoFactor'),
      description: t('searchMeta.twoFactorDesc'),
      keywords: ['2fa', 'two factor', 'xac thuc 2 lop', 'bao mat', 'otp', 'authenticator'],
      icon: <ShieldCheck size={15} />,
    },
    {
      id: 'login-activity',
      label: t('navLoginActivity'),
      description: t('searchMeta.loginActivityDesc'),
      keywords: ['login activity', 'hoat dong dang nhap', 'canh bao', 'thiet bi la', 'vi tri moi', 'trusted device', 'security alert'],
      icon: <ShieldAlert size={15} />,
    },
    {
      id: 'sessions',
      label: t('navSessions'),
      description: t('searchMeta.sessionsDesc'),
      keywords: ['sessions', 'phien dang nhap', 'thiet bi', 'dang xuat', 'logout'],
      icon: <Laptop size={15} />,
    },
    {
      id: 'switch-accounts',
      label: t('accountSwitcher.title'),
      description: t('accountSwitcher.subtitle'),
      keywords: ['switch account', 'chuyen tai khoan', 'tai khoan da luu', 'saved accounts'],
      icon: <Users size={15} />,
    },
    {
      id: 'tutorial-settings',
      label: t('navTutorial'),
      description: t('searchMeta.tutorialDesc'),
      keywords: ['tutorial', 'guide', 'help', 'huong dan', 'tro giup', 'tour'],
      icon: <Compass size={15} />,
    },
    ...(!isAdminAccount
      ? [
          {
            id: 'deactivate-account',
            label: t('navDeactivate'),
            description: t('searchMeta.deactivateDesc'),
            keywords: ['deactivate', 'vo hieu hoa', 'tam khoa', 'tam an'],
            icon: <PauseCircle size={15} />,
          },
          {
            id: 'delete-account',
            label: t('navDelete'),
            description: t('searchMeta.deleteDesc'),
            keywords: ['delete', 'xoa tai khoan', 'xoa vinh vien'],
            icon: <Trash2 size={15} />,
          },
        ]
      : []),
  ]

  return (
    <section ref={pageRef} className="sp-page" aria-labelledby="settings-title">
      <div className="sp-page-shell">
        <div className="sp-page-head">
          <header className="sp-page-header">
            <div className="sp-hero-copy">
              <div className="sp-page-kicker">
                <Settings size={12} />
                {t('pageKicker')}
              </div>
              <h1 id="settings-title">{t('pageTitle')}</h1>
              <p className="sp-page-subtitle">{t('heroSubtitle')}</p>
            </div>
            <div className="sp-header-aside">
              <button
                className={`sp-status-chip ${effectivePlanTier !== 'free' ? 'is-protected' : 'is-neutral'}`}
                onClick={() => scrollToSection('subscription')}
                type="button"
              >
                <Crown size={14} />
                <span>{effectivePlanTier.toUpperCase()}</span>
              </button>
              <button
                className={`sp-status-chip ${currentUser?.twoFactorEnabled ? 'is-protected' : 'is-warning'}`}
                onClick={() => scrollToSection('two-factor')}
                type="button"
              >
                <ShieldCheck size={14} />
                <span>{currentUser?.twoFactorEnabled ? t('twoFactorChipOn') : t('twoFactorChipOff')}</span>
              </button>
              <button
                className="sp-status-chip is-neutral"
                onClick={() => scrollToSection('sessions')}
                type="button"
              >
                <Laptop size={14} />
                <span>{activeSessions.length + 1}</span>
              </button>
            </div>
          </header>
          <SettingsSearchBar items={settingsSearchItems} onSelect={scrollToSection} />
        </div>

        <main className="sp-page-body">
          <div className="sp-layout">
        <nav ref={navRef} className="sp-nav" data-tour="settings-nav" aria-label={t('navSettings')}>
          <button
            data-section-id="subscription"
            aria-current={activeSection === 'subscription' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'subscription' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('subscription')}
          >
            <Crown size={16} /> <span>{t('navSubscription', { defaultValue: 'Gói đăng ký' })}</span>
          </button>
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
            data-section-id="milestone-settings"
            aria-current={activeSection === 'milestone-settings' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'milestone-settings' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('milestone-settings')}
          >
            <Cake size={16} /> <span>{t('milestoneSettingsNav', { defaultValue: 'Sự kiện & Cột mốc' })}</span>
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
            data-section-id="blocked-users"
            aria-current={activeSection === 'blocked-users' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'blocked-users' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('blocked-users')}
          >
            <Ban size={16} /> <span>{t('navBlockedUsers', { defaultValue: 'Danh sách đã chặn' })}</span>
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
            data-section-id="email-change"
            aria-current={activeSection === 'email-change' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'email-change' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('email-change')}
          >
            <Mail size={16} /> <span>{t('navEmailChange', { defaultValue: 'Đổi địa chỉ Email' })}</span>
          </button>
          <button
            data-section-id="oauth-accounts"
            aria-current={activeSection === 'oauth-accounts' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'oauth-accounts' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('oauth-accounts')}
          >
            <Link2 size={16} /> <span>{t('navOauthAccounts', { defaultValue: 'Tài khoản liên kết' })}</span>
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
            data-section-id="login-activity"
            aria-current={activeSection === 'login-activity' ? 'location' : undefined}
            className={`sp-nav-item${activeSection === 'login-activity' ? ' sp-nav-item--active' : ''}`}
            type="button"
            onClick={() => scrollToSection('login-activity')}
          >
            <ShieldAlert size={16} /> <span>{t('navLoginActivity', { defaultValue: 'Hoạt động đăng nhập' })}</span>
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
          <Suspense fallback={null}>
            <SubscriptionSettingsSection
            highlightedSection={highlightedSection}
            isExpanded={Boolean(expandedSections.subscription)}
            onToggleExpand={() => toggleSectionExpanded('subscription')}
            expandLabel={t('expandSection', { defaultValue: 'Mở rộng' })}
            collapseLabel={t('collapseSection', { defaultValue: 'Thu gọn' })}
            onOpenBilling={() => props.onChangeView?.('billing')}
            pushToast={pushToast}
          />

          <PrivacySettingsSection
            highlightedSection={highlightedSection}
            expandedSections={expandedSections}
            onToggleSection={toggleSectionExpanded}
            showActivityStatus={showActivityStatus}
            showTypingIndicator={showTypingIndicator}
            showReadReceipts={showReadReceipts}
            allowPostTagging={allowPostTagging}
            reviewTaggedPosts={reviewTaggedPosts}
            isSavingPrivacy={isSavingPrivacy}
            handlePrivacyChange={handlePrivacyChange}
            allowCamera={allowCamera}
            allowMicrophone={allowMicrophone}
            handleAllowCameraChange={handleAllowCameraChange}
            handleAllowMicrophoneChange={handleAllowMicrophoneChange}
            theme={theme}
            toggleTheme={toggleTheme}
            i18n={i18n}
            showPhone={showPhone}
            showStatusMessage={showStatusMessage}
            showAddress={showAddress}
            showGender={showGender}
            showBirthDate={showBirthDate}
            showBio={showBio}
            currentUserId={currentUser?.id}
            pushToast={pushToast}
            t={t}
          />

          <NotificationsSettingsSection
            highlightedSection={highlightedSection}
            isExpanded={Boolean(expandedSections['notification-settings'])}
            onToggleExpand={() => toggleSectionExpanded('notification-settings')}
            notificationPrefs={notificationPrefs}
            browserPushPermission={browserPushPermission}
            isUpdatingPushPref={isUpdatingPushPref}
            handleToggleWebPush={handleToggleWebPush}
            handleToggleSound={handleToggleSound}
            handleToggleHidePreview={handleToggleHidePreview}
            handleToggleDnd={handleToggleDnd}
            handleToggleAutoChatHeads={handleToggleAutoChatHeads}
            t={t}
          />

          <MilestoneSettingsSection
            highlightedSection={highlightedSection}
            isExpanded={Boolean(expandedSections['milestone-settings'])}
            onToggleExpand={() => toggleSectionExpanded('milestone-settings')}
            preferences={milestonePrefs}
            isLoading={isLoadingMilestonePrefs}
            isSaving={isSavingMilestonePrefs}
            showBirthDate={showBirthDate}
            onUpdatePreferences={handleUpdateMilestonePreferences}
            t={t}
          />

          <SecuritySettingsSection
            highlightedSection={highlightedSection}
            isPasswordExpanded={Boolean(expandedSections.password)}
            onTogglePasswordExpand={() => toggleSectionExpanded('password')}
            currentUser={currentUser}
            isChangingPassword={isChangingPassword}
            passwordForm={passwordForm}
            passwordErrors={passwordErrors}
            handlePasswordFieldChange={handlePasswordFieldChange}
            handlePasswordSubmit={handlePasswordSubmit}
            onUserChange={onUserChange}
            onJumpToSection={scrollToSection}
            onSessionRevoked={props.onSessionRevoked}
            onOpenRecovery={props.onLogout}
            lng={i18n.language}
            pushToast={pushToast}
            t={t}
          />

          <SessionsSettingsSection
            highlightedSection={highlightedSection}
            sessions={sessions}
            sessionItems={sessionItems}
            expandedSessionItems={expandedSessionItems}
            activeSessions={activeSessions}
            hiddenSessionCount={hiddenSessionCount}
            isLoadingSessions={isLoadingSessions}
            isRevokingOtherSessions={isRevokingOtherSessions}
            refreshCooldown={refreshCooldown}
            showAllSessions={showAllSessions}
            renderExpandedSessions={renderExpandedSessions}
            expandedSessionHeight={expandedSessionHeight}
            expandedSessionsRef={expandedSessionsRef}
            revokingSessionId={revokingSessionId}
            sessionSummaryParts={sessionSummaryParts}
            loadSessions={loadSessions}
            confirmRevokeOtherSessions={confirmRevokeOtherSessions}
            confirmRevokeSession={confirmRevokeSession}
            handleToggleSessionHistory={handleToggleSessionHistory}
            i18n={i18n}
            currentUser={currentUser}
            isSwitchAccountsExpanded={Boolean(expandedSections['switch-accounts'])}
            onToggleSwitchAccounts={() => toggleSectionExpanded('switch-accounts')}
            onSwitchAccount={props.onSwitchAccount}
            onAddAccount={props.onAddAccount}
            setConfirmDialog={setConfirmDialog}
            onChangeView={props.onChangeView}
            pushToast={pushToast}
            t={t}
          />

          {!isAdminAccount && (
            <DangerZoneSection
              highlightedSection={highlightedSection}
              currentUser={currentUser}
              selectedAction={selectedDangerAction}
              onSelectAction={(action) => {
                setSelectedDangerAction(action)
                setDeactivateErrors({})
                setDeleteErrors({})
                if (action === 'deactivate') {
                  setActiveSection('deactivate-account')
                } else if (action === 'delete') {
                  setActiveSection('delete-account')
                }
              }}
              onCancelAction={() => {
                setSelectedDangerAction(null)
                setDeactivateErrors({})
                setDeleteErrors({})
                setDeactivateForm({ password: '', reason: '' })
                setDeleteForm({ password: '', confirmationText: '' })
              }}
              deactivateForm={deactivateForm}
              deactivateErrors={deactivateErrors}
              isDeactivatingAccount={isDeactivatingAccount}
              handleDeactivateFieldChange={handleDeactivateFieldChange}
              handleDeactivateAccountSubmit={handleDeactivateAccountSubmit}
              deleteForm={deleteForm}
              deleteErrors={deleteErrors}
              isDeletingAccount={isDeletingAccount}
              handleDeleteFieldChange={handleDeleteFieldChange}
              handleDeleteAccountSubmit={handleDeleteAccountSubmit}
              pushToast={pushToast}
              lng={i18n.language}
              t={t}
            />
          )}
          </Suspense>
          </div>
          </div>
        </main>
      </div>

      {confirmDialog && (
        <Suspense fallback={null}>
          <ConfirmDialog
            dialog={confirmDialog}
            isWorking={isDeletingAccount || isDeactivatingAccount || isRevokingOtherSessions || Boolean(revokingSessionId)}
            onCancel={() => setConfirmDialog(null)}
            onConfirm={() => void handleConfirmDialog()}
          />
        </Suspense>
      )}
    </section>
  )
}
