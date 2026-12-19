import {
  Bell,
  Cake,
  Camera,
  Compass,
  Crown,
  Eye,
  IdCard,
  KeyRound,
  Laptop,
  PauseCircle,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import type { SavedAccount } from '../../services/storage/authStorage'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { useTheme } from '../providers/ThemeProvider'
import { useAutoTour } from '../../features/tutorial'
import type { AppView } from '../../types'
import { resolveClientEffectiveTier } from '../../utils/subscriptionPlans'
import { useSettingsPageController } from '../../hooks/views/useSettingsPageController'
import { SubscriptionSettingsSection } from '../settings/SubscriptionSettingsSection'
import { PrivacySettingsSection } from '../settings/PrivacySettingsSection'
import { NotificationsSettingsSection } from '../settings/NotificationsSettingsSection'
import { MilestoneSettingsSection } from '../settings/MilestoneSettingsSection'
import { SecuritySettingsSection } from '../settings/SecuritySettingsSection'
import { SessionsSettingsSection } from '../settings/SessionsSettingsSection'
import { DangerZoneSection } from '../settings/DangerZoneSection'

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
    showStatusMessage,
    showTypingIndicator,
    t,
  } = useSettingsPageController(props)

  useAutoTour('settings', true, props.currentUser?.id)

  const { currentUser, onUserChange, pushToast } = props
  const isAdminAccount = currentUser?.role === 'admin' || currentUser?.role === 'owner'
  const effectivePlanTier =
    currentUser?.effectivePlanTier || resolveClientEffectiveTier(currentUser?.planTier, currentUser?.role)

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
          <SubscriptionSettingsSection
            highlightedSection={highlightedSection}
            pushToast={pushToast}
          />

          <PrivacySettingsSection
            highlightedSection={highlightedSection}
            showActivityStatus={showActivityStatus}
            showTypingIndicator={showTypingIndicator}
            showReadReceipts={showReadReceipts}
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
            t={t}
          />

          <NotificationsSettingsSection
            highlightedSection={highlightedSection}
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
            preferences={milestonePrefs}
            isLoading={isLoadingMilestonePrefs}
            isSaving={isSavingMilestonePrefs}
            showBirthDate={showBirthDate}
            onUpdatePreferences={handleUpdateMilestonePreferences}
            t={t}
          />

          <SecuritySettingsSection
            highlightedSection={highlightedSection}
            currentUser={currentUser}
            isChangingPassword={isChangingPassword}
            passwordForm={passwordForm}
            passwordErrors={passwordErrors}
            handlePasswordFieldChange={handlePasswordFieldChange}
            handlePasswordSubmit={handlePasswordSubmit}
            onUserChange={onUserChange}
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
              lng={i18n.language}
              t={t}
            />
          )}
          </div>
          </div>
        </main>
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
