import { lazy, Suspense } from 'react'
import { GlobalLoader } from '../ui/AppSkeleton'
import { ErrorBoundary } from '../ui/ErrorBoundary'
import type { AuthConfig, AuthUser, PendingAccountRecovery } from '../../services/api/authApi'
import type { PublicSystemStatus } from '../../services/api/adminApi'
import type { SavedAccount } from '../../services/storage/authStorage'
import {
  extractGroupJoinToken,
  PENDING_GROUP_JOIN_TOKEN_KEY,
  toAppPath,
} from '../../services/core/appRoutes'
import type { AuthScreen } from '../../types'
import type { RegisterErrors } from '../../pages/auth/RegisterPage'

const ChatApp = lazy(() => import('./ChatApp').then((m) => ({ default: m.ChatApp })))
const LoginPage = lazy(() => import('../../pages/auth/LoginPage').then((m) => ({ default: m.LoginPage })))
const NotFoundPage = lazy(() => import('../../pages/errors/NotFoundPage').then((m) => ({ default: m.NotFoundPage })))
const ForbiddenPage = lazy(() => import('../../pages/errors/ForbiddenPage').then((m) => ({ default: m.ForbiddenPage })))
const MaintenancePage = lazy(() => import('../../pages/errors/MaintenancePage').then((m) => ({ default: m.MaintenancePage })))
const OfflineFallbackPage = lazy(() => import('../../pages/errors/OfflineFallbackPage').then((m) => ({ default: m.OfflineFallbackPage })))
const HelpSupportPage = lazy(() => import('../../pages/legal/HelpSupportPage').then((m) => ({ default: m.HelpSupportPage })))
const SupportTicketsPage = lazy(() => import('../../pages/legal/SupportTicketsPage').then((m) => ({ default: m.SupportTicketsPage })))
const PrivacyPolicyPage = lazy(() => import('../../pages/legal/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage })))
const RegisterPage = lazy(() => import('../../pages/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })))
const TermsPage = lazy(() => import('../../pages/legal/TermsPage').then((m) => ({ default: m.TermsPage })))
const CookiePolicyPage = lazy(() => import('../../pages/legal/CookiePolicyPage').then((m) => ({ default: m.CookiePolicyPage })))
const CommunityGuidelinesPage = lazy(() => import('../../pages/legal/CommunityGuidelinesPage').then((m) => ({ default: m.CommunityGuidelinesPage })))
const BanAppealPage = lazy(() => import('../../pages/legal/BanAppealPage').then((m) => ({ default: m.BanAppealPage })))
const LandingPage = lazy(() => import('../../pages/public/LandingPage').then((m) => ({ default: m.LandingPage })))
const PricingPage = lazy(() => import('../../pages/public/PricingPage').then((m) => ({ default: m.PricingPage })))
const StatusPage = lazy(() => import('../../pages/public/StatusPage').then((m) => ({ default: m.StatusPage })))
const ForgotPasswordPage = lazy(() => import('../../pages/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })))
const GroupJoinLandingPage = lazy(() => import('../../pages/auth/GroupJoinLandingPage').then((m) => ({ default: m.GroupJoinLandingPage })))
const VerifyAccountPage = lazy(() => import('../../pages/auth/VerifyAccountPage').then((m) => ({ default: m.VerifyAccountPage })))

interface AppRouterProps {
  isRouteKnown: boolean
  isAuthenticated: boolean
  currentUser: AuthUser | null
  systemStatus: PublicSystemStatus
  maintenanceMessage?: string
  authScreen: AuthScreen
  authConfig?: AuthConfig
  authError: string
  registerFieldErrors: RegisterErrors
  isSubmitting: boolean
  prefilledLoginEmail: string
  pendingVerifyEmail: string
  pendingVerifyDevCode: string | null
  autoSendVerifyOnMount: boolean
  pausedUnrememberedSession: { user: AuthUser; refreshToken?: string; accessToken?: string; expiresAt?: string } | null
  twoFactorToken: string | null
  pendingRecovery: PendingAccountRecovery | null
  accountNotice: { tone: 'info' | 'warning' | 'danger'; message: string } | null
  onDismissAccountNotice: () => void
  setPrefilledLoginEmail: (value: string) => void
  setPendingVerifyEmail: (value: string) => void
  setPendingVerifyDevCode: (value: string | null) => void
  setAutoSendVerifyOnMount: (value: boolean) => void
  setTwoFactorToken: (value: string | null) => void
  setAuthError: (value: string) => void
  navigateAuth: (screen: AuthScreen) => void
  navigateSpaPath: (path: string) => void
  handleGoBackFromNotFound: () => void
  handleGoHomeFromNotFound: () => void
  handleLogout: () => Promise<void>
  handleAccountDeactivated: () => void
  handleAccountDeleted: (deletionScheduledAt?: string | null) => void
  handleSessionRevoked: () => void
  handleUserChange: (user: AuthUser) => void
  handleSwitchAccount: (target: SavedAccount) => Promise<boolean>
  handleAddAccount: () => Promise<void>
  handleCancelAddAccount: () => Promise<void>
  handleLogin: (payload: Record<string, string>) => Promise<void>
  handleLogin2FA: (code: string) => Promise<void>
  handleConfirmAccountRecovery: () => Promise<void>
  handleCancelAccountRecovery: () => Promise<void>
  handleGoogleLoginAction: (token: string, rememberLogin?: boolean) => Promise<void>
  handleFacebookLoginAction: (token: string, rememberLogin?: boolean) => Promise<void>
  handleRegister: (payload: Record<string, string>) => Promise<void>
  pushToast: (message: string, tone?: 'info' | 'error') => void
}

export function AppRouter(props: AppRouterProps) {
  const {
    isRouteKnown,
    isAuthenticated,
    currentUser,
    systemStatus,
    maintenanceMessage,
    authScreen,
    authConfig,
    authError,
    registerFieldErrors,
    isSubmitting,
    prefilledLoginEmail,
    pendingVerifyEmail,
    pendingVerifyDevCode,
    autoSendVerifyOnMount,
    pausedUnrememberedSession,
    twoFactorToken,
    pendingRecovery,
    accountNotice,
    onDismissAccountNotice,
    setPrefilledLoginEmail,
    setPendingVerifyEmail,
    setPendingVerifyDevCode,
    setAutoSendVerifyOnMount,
    setTwoFactorToken,
    setAuthError,
    navigateAuth,
    navigateSpaPath,
    handleGoBackFromNotFound,
    handleGoHomeFromNotFound,
    handleLogout,
    handleAccountDeactivated,
    handleAccountDeleted,
    handleSessionRevoked,
    handleUserChange,
    handleSwitchAccount,
    handleAddAccount,
    handleCancelAddAccount,
    handleLogin,
    handleLogin2FA,
    handleConfirmAccountRecovery,
    handleCancelAccountRecovery,
    handleGoogleLoginAction,
    handleFacebookLoginAction,
    handleRegister,
    pushToast,
  } = props

  const content = (() => {
    if (!isRouteKnown) {
      return (
        <NotFoundPage
          isAuthenticated={isAuthenticated}
          onGoBack={handleGoBackFromNotFound}
          onGoHome={handleGoHomeFromNotFound}
          onNavigate={navigateSpaPath}
        />
      )
    }

    const legacyHash = window.location.hash.replace(/^#\/?/, '').trim()
    if (window.location.pathname === '/terms' || legacyHash === 'terms') {
      return <TermsPage isAuthenticated={isAuthenticated} onNavigate={navigateSpaPath} />
    }

    if (window.location.pathname === '/privacy' || legacyHash === 'privacy') {
      return <PrivacyPolicyPage isAuthenticated={isAuthenticated} onNavigate={navigateSpaPath} />
    }

    if (window.location.pathname === '/cookies' || legacyHash === 'cookies') {
      return <CookiePolicyPage isAuthenticated={isAuthenticated} onNavigate={navigateSpaPath} />
    }

    if (window.location.pathname === '/guidelines' || legacyHash === 'guidelines') {
      return <CommunityGuidelinesPage isAuthenticated={isAuthenticated} onNavigate={navigateSpaPath} />
    }

    const canViewSystemStatus =
      currentUser?.role === 'admin' || currentUser?.role === 'owner'

    if (window.location.pathname === '/pricing' || legacyHash === 'pricing') {
      return (
        <PricingPage
          isAuthenticated={isAuthenticated}
          canViewSystemStatus={canViewSystemStatus}
          onNavigate={navigateSpaPath}
        />
      )
    }

    if (window.location.pathname === '/status' || legacyHash === 'status') {
      if (!canViewSystemStatus) {
        return (
          <ForbiddenPage
            onBackToChat={() => navigateSpaPath(isAuthenticated ? toAppPath({ view: 'chat' }) : '/')}
            onNavigateHelp={() => navigateSpaPath('/help')}
          />
        )
      }
      return <StatusPage isAuthenticated={isAuthenticated} onNavigate={navigateSpaPath} />
    }

    if (window.location.pathname === '/appeal' || legacyHash === 'appeal') {
      return (
        <BanAppealPage
          isAuthenticated={isAuthenticated}
          currentUser={currentUser}
          initialEmail={prefilledLoginEmail}
          onNavigate={navigateSpaPath}
        />
      )
    }

    if (window.location.pathname === '/welcome' || legacyHash === 'welcome') {
      return (
        <LandingPage
          isAuthenticated={isAuthenticated}
          allowRegistration={systemStatus.allowRegistration}
          canViewSystemStatus={canViewSystemStatus}
          onNavigate={navigateSpaPath}
        />
      )
    }

    if (window.location.pathname === '/support/tickets' || legacyHash === 'support/tickets') {
      return (
        <SupportTicketsPage
          isAuthenticated={isAuthenticated}
          currentUser={currentUser}
          onNavigate={navigateSpaPath}
        />
      )
    }

    if (
      window.location.pathname === '/help' ||
      window.location.pathname === '/support' ||
      legacyHash === 'help' ||
      legacyHash === 'support'
    ) {
      return (
        <HelpSupportPage
          isAuthenticated={isAuthenticated}
          currentUser={currentUser}
          onNavigate={navigateSpaPath}
        />
      )
    }

    if (window.location.pathname === '/offline' || legacyHash === 'offline') {
      return (
        <OfflineFallbackPage
          isAuthenticated={isAuthenticated}
          onGoBack={handleGoBackFromNotFound}
          onRetry={() => window.location.reload()}
        />
      )
    }

    const joinToken = extractGroupJoinToken(window.location)
    if (joinToken) {
      const isPrivilegedAdmin = currentUser?.role === 'admin' || currentUser?.role === 'owner'
      if (systemStatus.maintenanceMode && !isPrivilegedAdmin) {
        return (
          <MaintenancePage
            message={maintenanceMessage}
            onLogoutToSwitchAccount={() => (isAuthenticated ? void handleLogout() : navigateAuth('login'))}
            onNavigateHelp={() => navigateSpaPath('/help')}
          />
        )
      }
      return (
        <GroupJoinLandingPage
          token={joinToken}
          isAuthenticated={isAuthenticated}
          allowRegistration={systemStatus.allowRegistration}
          onRequireLogin={(tokenToSave) => {
            try {
              sessionStorage.setItem(PENDING_GROUP_JOIN_TOKEN_KEY, tokenToSave)
            } catch {}
            navigateAuth('login')
          }}
          onRequireRegister={(tokenToSave) => {
            try {
              sessionStorage.setItem(PENDING_GROUP_JOIN_TOKEN_KEY, tokenToSave)
            } catch {}
            navigateAuth('register')
          }}
          onOpenConversation={(conversationId) => {
            navigateSpaPath(toAppPath({ view: 'chat', conversationId }))
          }}
          onBackToApp={() => {
            if (isAuthenticated) {
              navigateSpaPath(toAppPath({ view: 'chat' }))
            } else {
              navigateAuth('login')
            }
          }}
          pushToast={pushToast}
        />
      )
    }

    if (isAuthenticated) {
      const isPrivilegedAdmin = currentUser?.role === 'admin' || currentUser?.role === 'owner'
      if (systemStatus.maintenanceMode && !isPrivilegedAdmin) {
        return (
          <MaintenancePage
            message={maintenanceMessage}
            onLogoutToSwitchAccount={() => void handleLogout()}
            onNavigateHelp={() => navigateSpaPath('/help')}
          />
        )
      }

      return (
        <ErrorBoundary sectionName="ChatApp">
          <ChatApp
            key={currentUser?.id}
            currentUser={currentUser}
            onAccountDeactivated={handleAccountDeactivated}
            onAccountDeleted={handleAccountDeleted}
            onLogout={handleLogout}
            onSessionRevoked={handleSessionRevoked}
            onUserChange={handleUserChange}
            onSwitchAccount={handleSwitchAccount}
            onAddAccount={handleAddAccount}
          />
        </ErrorBoundary>
      )
    }

    if (authScreen === 'register') {
      return (
        <RegisterPage
          allowRegistration={systemStatus.allowRegistration}
          authConfig={authConfig}
          recaptchaEnabled={authConfig?.recaptchaEnabled}
          errorMessage={authError}
          serverErrors={registerFieldErrors}
          isSubmitting={isSubmitting}
          onSubmit={handleRegister}
          onSwitchMode={() => navigateAuth('login')}
          pushToast={pushToast}
        />
      )
    }

    if (authScreen === 'verify-account') {
      return (
        <VerifyAccountPage
          initialEmail={pendingVerifyEmail}
          initialDevCode={pendingVerifyDevCode}
          autoSendOnMount={autoSendVerifyOnMount}
          onVerified={(verifiedEmail) => {
            setPrefilledLoginEmail(verifiedEmail)
            setPendingVerifyEmail('')
            setPendingVerifyDevCode(null)
            setAutoSendVerifyOnMount(false)
            navigateAuth('login')
          }}
          onBackToLogin={(backEmail) => {
            if (backEmail) setPrefilledLoginEmail(backEmail)
            setAutoSendVerifyOnMount(false)
            navigateAuth('login')
          }}
        />
      )
    }

    if (authScreen === 'forgot-password' || authScreen === 'reset-password') {
      return (
        <ForgotPasswordPage
          initialEmail={prefilledLoginEmail}
          initialStep={authScreen === 'reset-password' ? 2 : 1}
          authConfig={authConfig}
          recaptchaEnabled={authConfig?.recaptchaEnabled}
          onBackToLogin={(resetEmail) => {
            if (resetEmail) setPrefilledLoginEmail(resetEmail)
            navigateAuth('login')
          }}
        />
      )
    }

    if (
      !isAuthenticated &&
      window.location.pathname === '/' &&
      !legacyHash &&
      authScreen === 'login' &&
      !pausedUnrememberedSession &&
      !twoFactorToken &&
      !pendingRecovery &&
      !accountNotice &&
      !authError
    ) {
      return (
        <LandingPage
          isAuthenticated={false}
          allowRegistration={systemStatus.allowRegistration}
          canViewSystemStatus={false}
          onNavigate={navigateSpaPath}
        />
      )
    }

    return (
      <LoginPage
        allowRegistration={systemStatus.allowRegistration}
        maintenanceMode={systemStatus.maintenanceMode}
        authConfig={authConfig}
        initialPrefilledEmail={prefilledLoginEmail}
        hasPendingReturnSession={Boolean(pausedUnrememberedSession)}
        onCancelAddAccount={handleCancelAddAccount}
        errorMessage={authError}
        isSubmitting={isSubmitting}
        onSubmit={handleLogin}
        onSwitchMode={() => {
          navigateAuth('register')
        }}
        onGoogleLogin={handleGoogleLoginAction}
        onFacebookLogin={handleFacebookLoginAction}
        onForgotPassword={() => {
          navigateAuth('forgot-password')
        }}
        twoFactorToken={twoFactorToken}
        onLogin2FA={handleLogin2FA}
        onCancel2FA={() => {
          setTwoFactorToken(null)
          setAuthError('')
        }}
        pendingRecovery={pendingRecovery}
        onConfirmRecovery={handleConfirmAccountRecovery}
        onCancelRecovery={handleCancelAccountRecovery}
        accountNotice={accountNotice}
        onDismissAccountNotice={onDismissAccountNotice}
        onSelectSavedAccount={handleSwitchAccount}
      />
    )
  })()

  return <Suspense fallback={<GlobalLoader />}>{content}</Suspense>
}
