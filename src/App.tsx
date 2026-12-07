import { useCallback, useEffect, useRef, useState, lazy, Suspense } from 'react'
import { GlobalLoader } from './components/ui/AppSkeleton'

const ChatApp = lazy(() => import('./components/views/ChatApp').then(m => ({ default: m.ChatApp })))
const LoginPage = lazy(() => import('./pages/auth/LoginPage').then(m => ({ default: m.LoginPage })))
const NotFoundPage = lazy(() => import('./pages/errors/NotFoundPage').then(m => ({ default: m.NotFoundPage })))
const PrivacyPolicyPage = lazy(() => import('./pages/legal/PrivacyPolicyPage').then(m => ({ default: m.PrivacyPolicyPage })))
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage').then(m => ({ default: m.RegisterPage })))
const TermsPage = lazy(() => import('./pages/legal/TermsPage').then(m => ({ default: m.TermsPage })))
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage').then(m => ({ default: m.ForgotPasswordPage })))

import {
  ApiError,
  login,
  loginWithGoogle,
  loginWithFacebook,
  login2FA,
  logout,
  register,
  type AuthUser,
  verifyAccountSession,
} from './services/api/authApi'
import { onMaintenanceMode, onSessionExpired } from './services/api/apiClient'
import { fetchPublicSystemStatus, type PublicSystemStatus } from './services/api/adminApi'
import {
  extractGroupJoinToken,
  isAppRoute,
  isAuthRoute,
  isKnownRoute,
  PENDING_GROUP_JOIN_TOKEN_KEY,
  readAuthScreenFromLocation,
  readAppRouteFromLocation,
  toAppPath,
  toAuthPath,
} from './services/core/appRoutes'
import {
  clearStoredAuthSession,
  getStoredAuthSession,
  storeAuthSession,
  updateStoredAuthUser,
  switchActiveAccount,
  invalidateSavedAccountToken,
  isSavedAccountSessionActive,
  type SavedAccount,
} from './services/storage/authStorage'
import { disconnectRealtimeSocket } from './services/realtime/realtime'
import { clearAllUserCaches } from './services/core/queryClient'
import { ErrorBoundary } from './components/ui/ErrorBoundary'
import type { AuthScreen } from './types'

const ROUTE_TRANSITION_EVENT = 'app:route-transition'
const ROUTE_TRANSITION_DURATION = 520

function getInitialAuthScreen(): AuthScreen {
  return readAuthScreenFromLocation()
}

function getInitialRouteKnown() {
  return isKnownRoute()
}

function isChatRoute(pathname: string) {
  return pathname === '/chat' || pathname.startsWith('/chat/')
}

function isLoaderDisabledRoute(pathname: string, hash = '') {
  const legacyHash = hash.replace(/^#\/?/, '').trim()

  return (
    isChatRoute(pathname) ||
    pathname === '/contacts' ||
    pathname === '/notifications' ||
    legacyHash === 'chat' ||
    legacyHash === 'contacts' ||
    legacyHash === 'notifications'
  )
}

function shouldShowRouteTransitionLoader(
  previousPathname: string,
  currentPathname: string,
  currentHash = window.location.hash,
) {
  if (isLoaderDisabledRoute(previousPathname) || isLoaderDisabledRoute(currentPathname, currentHash)) {
    return false
  }

  return false
}

function useRouteTransitionLoading() {
  const [isLoading, setIsLoading] = useState(false)
  const timerRef = useRef<number | null>(null)


  useEffect(() => {
    type RouteTransitionDetail = { previousPathname: string }
    type HistoryStateArgs = [data: unknown, unused: string, url?: string | URL | null]
    const originalPushState = window.history.pushState
    const originalReplaceState = window.history.replaceState

    window.history.pushState = function pushState(...args: HistoryStateArgs) {
      const previousHref = window.location.href
      const previousPathname = window.location.pathname
      const result = originalPushState.apply(window.history, args)

      if (window.location.href !== previousHref) {
        window.dispatchEvent(
          new CustomEvent<RouteTransitionDetail>(ROUTE_TRANSITION_EVENT, {
            detail: { previousPathname },
          }),
        )
      }

      return result
    } as History['pushState']

    window.history.replaceState = function replaceState(...args: HistoryStateArgs) {
      const previousHref = window.location.href
      const previousPathname = window.location.pathname
      const result = originalReplaceState.apply(window.history, args)

      if (window.location.href !== previousHref) {
        window.dispatchEvent(
          new CustomEvent<RouteTransitionDetail>(ROUTE_TRANSITION_EVENT, {
            detail: { previousPathname },
          }),
        )
      }

      return result
    } as History['replaceState']

    function startLoading(event: Event) {
      const previousPathname =
        event instanceof CustomEvent
          ? (event as CustomEvent<RouteTransitionDetail>).detail.previousPathname
          : window.location.pathname

      if (!shouldShowRouteTransitionLoader(previousPathname, window.location.pathname)) {
        if (timerRef.current) {
          window.clearTimeout(timerRef.current)
          timerRef.current = null
        }

        setIsLoading(false)
        return
      }

      if (timerRef.current) {
        window.clearTimeout(timerRef.current)
      }

      setIsLoading(true)
      timerRef.current = window.setTimeout(() => {
        setIsLoading(false)
        timerRef.current = null
      }, ROUTE_TRANSITION_DURATION)
    }

    window.addEventListener(ROUTE_TRANSITION_EVENT, startLoading)
    window.addEventListener('popstate', startLoading)
    window.addEventListener('hashchange', startLoading)

    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current)
      }

      window.history.pushState = originalPushState
      window.history.replaceState = originalReplaceState
      window.removeEventListener(ROUTE_TRANSITION_EVENT, startLoading)
      window.removeEventListener('popstate', startLoading)
      window.removeEventListener('hashchange', startLoading)
    }
  }, [])

  return isLoading
}

function RouteTransitionLoader({ isVisible }: { isVisible: boolean }) {
  const { t } = useTranslation('app')

  return (
    <div
      aria-hidden={!isVisible}
      aria-live="polite"
      className={isVisible ? 'route-loader is-visible' : 'route-loader'}
      role="status"
    >
      <div className="route-loader-panel">
        <div className="route-loader-mark">
          <span />
          <span />
          <span />
        </div>
        <div className="route-loader-copy">
          <strong>{t('loadingTitle')}</strong>
          <span>{t('loadingSubtitle')}</span>
        </div>
      </div>
      <div className="route-loader-bar" />
    </div>
  )
}

import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'

export function App() {
  const { t } = useTranslation('app')
  const storedAuthSession = getStoredAuthSession()
  const isRouteTransitioning = useRouteTransitionLoading()
  const isRouteLoaderDisabled = isLoaderDisabledRoute(window.location.pathname, window.location.hash)
  const [authScreen, setAuthScreen] = useState<AuthScreen>(getInitialAuthScreen)
  const [isRouteKnown, setIsRouteKnown] = useState(getInitialRouteKnown)
  const [isAuthenticated, setIsAuthenticated] = useState(Boolean(storedAuthSession))

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [authError, setAuthError] = useState<string>('')
  const [twoFactorToken, setTwoFactorToken] = useState<string | null>(null)
  const twoFactorRememberRef = useRef<boolean>(true)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(
    storedAuthSession?.user ?? null,
  )
  const [systemStatus, setSystemStatus] = useState<PublicSystemStatus>({
    maintenanceMode: false,
    allowRegistration: true,
  })
  const [maintenanceMessage, setMaintenanceMessage] = useState<string>('')

  useEffect(() => {
    fetchPublicSystemStatus()
      .then((res) => {
        if (res?.settings) {
          setSystemStatus(res.settings)
        }
      })
      .catch(() => undefined)

    const offMaintenance = onMaintenanceMode((detail) => {
      setSystemStatus((prev) => ({ ...prev, maintenanceMode: detail.active }))
      if (detail.message) {
        setMaintenanceMessage(detail.message)
      }
    })

    const handleSystemSettingsEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ settings?: Partial<PublicSystemStatus> }>).detail
      if (detail?.settings) {
        setSystemStatus((prev) => ({
          maintenanceMode:
            detail.settings?.maintenanceMode !== undefined ? Boolean(detail.settings.maintenanceMode) : prev.maintenanceMode,
          allowRegistration:
            detail.settings?.allowRegistration !== undefined ? Boolean(detail.settings.allowRegistration) : prev.allowRegistration,
        }))
      }
    }

    const handleRoleUpdatedEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ role?: string }>).detail
      if (detail?.role) {
        setCurrentUser((prev) => {
          if (!prev) return prev
          const updated = { ...prev, role: detail.role as AuthUser['role'] }
          updateStoredAuthUser(updated)
          return updated
        })
      }
    }

    window.addEventListener('system:settings-updated', handleSystemSettingsEvent)
    window.addEventListener('auth:role-updated', handleRoleUpdatedEvent)

    return () => {
      offMaintenance()
      window.removeEventListener('system:settings-updated', handleSystemSettingsEvent)
      window.removeEventListener('auth:role-updated', handleRoleUpdatedEvent)
    }
  }, [])

  useEffect(() => {
    function handleLocationChange() {
      setIsRouteKnown(isKnownRoute())

      if (!isAuthenticated) {
        setAuthScreen(readAuthScreenFromLocation())
      }
    }

    window.addEventListener('popstate', handleLocationChange)
    window.addEventListener('hashchange', handleLocationChange)

    return () => {
      window.removeEventListener('popstate', handleLocationChange)
      window.removeEventListener('hashchange', handleLocationChange)
    }
  }, [isAuthenticated])

  useEffect(() => {
    if (isRouteKnown && isAuthenticated && isAuthRoute()) {
      window.history.replaceState(null, '', toAppPath({ view: 'chat' }))
    }
  }, [isAuthenticated, isRouteKnown])

  useEffect(() => {
    if (isRouteKnown && !isAuthenticated && isAppRoute()) {
      const joinToken = extractGroupJoinToken(window.location)
      if (joinToken) {
        try {
          sessionStorage.setItem(PENDING_GROUP_JOIN_TOKEN_KEY, joinToken)
        } catch {}
      }
      window.history.replaceState(null, '', toAuthPath('login'))
      setIsRouteKnown(true)
      setAuthScreen('login')
    }
  }, [isAuthenticated, isRouteKnown])

  useEffect(() => {
    return onSessionExpired(() => {
      disconnectRealtimeSocket()
      void clearAllUserCaches()
      window.history.replaceState(null, '', toAuthPath('login'))
      setIsRouteKnown(true)
      setIsAuthenticated(false)
      setCurrentUser(null)
      setAuthScreen('login')
      toast.error(t('sessionExpired'), { id: 'session-expired-toast' })
      setIsSubmitting(false)
    })
  }, [t])

  const pushToast = useCallback(
    (text: string, tone: 'info' | 'error' = 'info', id?: string) => {
      if (tone === 'error') {
        toast.error(text, id ? { id } : undefined)
      } else {
        toast.success(text, id ? { id } : undefined)
      }
    },
    [],
  )

  function navigateAuth(nextScreen: AuthScreen) {
    window.history.pushState(null, '', toAuthPath(nextScreen))
    setIsRouteKnown(true)
    setAuthScreen(nextScreen)
  }

  function handleAuthSuccess(
    response: Awaited<ReturnType<typeof login>>,
    rememberLogin: boolean,
    successMessage: string = t('loginSuccess'),
  ) {
    storeAuthSession(response, rememberLogin)
    setCurrentUser(response.user)

    if (isAppRoute()) {
      window.history.replaceState(null, '', toAppPath(readAppRouteFromLocation()))
    } else {
      window.history.replaceState(null, '', toAppPath({ view: 'chat' }))
    }

    setIsRouteKnown(true)
    setIsAuthenticated(true)
    const toastMessage = response.wasReactivated ? t('accountReactivated') : successMessage
    pushToast(toastMessage, 'info')
  }

  async function handleLogout() {
    if (currentUser?.id) {
      invalidateSavedAccountToken(currentUser.id)
    }
    await logout().catch(() => undefined)
    disconnectRealtimeSocket()
    clearStoredAuthSession()
    void clearAllUserCaches()
    window.history.replaceState(null, '', toAuthPath('login'))
    setIsRouteKnown(true)
    setIsAuthenticated(false)
    setCurrentUser(null)
    setAuthScreen('login')
    pushToast(t('logoutSuccess'), 'info')
  }

  function handleAccountDeactivated() {
    if (currentUser?.id) {
      invalidateSavedAccountToken(currentUser.id)
    }
    disconnectRealtimeSocket()
    clearStoredAuthSession()
    void clearAllUserCaches()
    window.history.replaceState(null, '', toAuthPath('login'))
    setIsRouteKnown(true)
    setIsAuthenticated(false)
    setCurrentUser(null)
    setAuthScreen('login')
    pushToast(t('toastDeactivateSuccess'), 'info')
  }

  function handleAccountDeleted() {
    if (currentUser?.id) {
      invalidateSavedAccountToken(currentUser.id)
    }
    disconnectRealtimeSocket()
    clearStoredAuthSession()
    void clearAllUserCaches()
    window.history.replaceState(null, '', toAuthPath('login'))
    setIsRouteKnown(true)
    setIsAuthenticated(false)
    setCurrentUser(null)
    setAuthScreen('login')
    pushToast(t('accountDeleted'), 'error')
  }

  function handleUserChange(user: AuthUser) {
    updateStoredAuthUser(user)
    setCurrentUser(user)
  }

  async function handleSwitchAccount(targetAccount: SavedAccount): Promise<boolean> {
    if (!isSavedAccountSessionActive(targetAccount) || !targetAccount.refreshToken) {
      invalidateSavedAccountToken(targetAccount.user.id)
      pushToast(
        t('accountSwitcher.switchFailed', {
          defaultValue: 'Phiên đăng nhập của tài khoản này đã hết hạn. Vui lòng đăng nhập lại!',
        }),
        'error',
        'switch-failed',
      )
      return false
    }

    const verifiedUser = await verifyAccountSession(targetAccount.refreshToken)
    if (!verifiedUser) {
      invalidateSavedAccountToken(targetAccount.user.id)
      pushToast(
        t('accountSwitcher.switchFailed', {
          defaultValue: 'Phiên đăng nhập của tài khoản này đã hết hạn. Vui lòng đăng nhập lại!',
        }),
        'error',
        'switch-failed',
      )
      return false
    }

    const switched = switchActiveAccount(targetAccount.user.id)
    if (!switched) {
      pushToast(
        t('accountSwitcher.switchFailed', {
          defaultValue: 'Không thể chuyển tài khoản hoặc phiên đã hết hạn. Vui lòng đăng nhập lại!',
        }),
        'error',
        'switch-failed',
      )
      return false
    }

    disconnectRealtimeSocket()
    await clearAllUserCaches()
    setCurrentUser(verifiedUser)
    setIsAuthenticated(true)
    pushToast(
      t('accountSwitcher.switchedAccountSuccess', {
        name: verifiedUser.displayName || verifiedUser.fullName,
        defaultValue: `Đã chuyển sang tài khoản ${verifiedUser.displayName || verifiedUser.fullName}!`,
      }),
      'info',
      'switch-success',
    )
    return true
  }

  function handleAddAccount() {
    disconnectRealtimeSocket()
    clearStoredAuthSession()
    void clearAllUserCaches()
    setIsAuthenticated(false)
    setCurrentUser(null)
    setAuthScreen('login')
    window.history.pushState(null, '', toAuthPath('login'))
  }

  async function handleLogin(payload: Record<string, string>) {
    setIsSubmitting(true)
    setAuthError('')

    try {
      const response = await login({
        email: payload.email,
        password: payload.password,
        ...(payload.recaptchaToken ? { recaptchaToken: payload.recaptchaToken } : {}),
      })

      if (response.requires2FA) {
        twoFactorRememberRef.current = payload.rememberLogin === 'true'
        setTwoFactorToken(response.tempToken!)
        return
      }

      handleAuthSuccess(response, payload.rememberLogin === 'true')
    } catch (error) {
      const message = error instanceof ApiError ? error.message : t('loginErr')
      setAuthError(message)
      pushToast(message, 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleLogin2FA(code: string) {
    if (!twoFactorToken) return
    setIsSubmitting(true)
    setAuthError('')
    try {
      const response = await login2FA({ tempToken: twoFactorToken, token: code })
      setTwoFactorToken(null)
      handleAuthSuccess(response, twoFactorRememberRef.current)
    } catch (error) {
      const message = error instanceof ApiError ? error.message : t('loginErr')
      setAuthError(message)
      pushToast(message, 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleGoogleLoginAction(token: string) {
    setIsSubmitting(true)
    setAuthError('')

    try {
      const response = await loginWithGoogle(token)
      if (response.requires2FA) {
        twoFactorRememberRef.current = true
        setTwoFactorToken(response.tempToken!)
        return
      }
      handleAuthSuccess(response, true)
    } catch (error) {
      const message = error instanceof ApiError ? error.message : t('googleLoginErr')
      setAuthError(message)
      pushToast(message, 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleFacebookLoginAction(token: string) {
    setIsSubmitting(true)
    setAuthError('')

    try {
      const response = await loginWithFacebook(token)
      if (response.requires2FA) {
        twoFactorRememberRef.current = true
        setTwoFactorToken(response.tempToken!)
        return
      }
      handleAuthSuccess(response, true)
    } catch (error) {
      const message = error instanceof ApiError ? error.message : t('facebookLoginErr')
      setAuthError(message)
      pushToast(message, 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleRegister(payload: Record<string, string>) {
    setIsSubmitting(true)

    try {
      const response = await register({
        fullName: payload.fullName,
        email: payload.email,
        phone: payload.phone,
        gender: payload.gender,
        password: payload.password,
        confirmPassword: payload.confirmPassword,
      })

      window.history.replaceState(null, '', toAuthPath('login'))
      setIsRouteKnown(true)
      setAuthScreen('login')
      setAuthError('')
      pushToast(response.message, 'info')

    } catch (error) {
      pushToast(error instanceof ApiError ? error.message : t('registerErr'), 'error')
    } finally {
      setIsSubmitting(false)
    }
  }


  function handleGoHomeFromNotFound() {
    const nextPath = isAuthenticated ? toAppPath({ view: 'chat' }) : toAuthPath('login')

    window.history.pushState(null, '', nextPath)
    setIsRouteKnown(true)
    setAuthScreen('login')
  }

  function handleGoBackFromNotFound() {
    if (window.history.length > 1) {
      window.history.back()
      return
    }

    handleGoHomeFromNotFound()
  }

  const content = (() => {
    if (!isRouteKnown) {
      return (
        <NotFoundPage
          isAuthenticated={isAuthenticated}
          onGoBack={handleGoBackFromNotFound}
          onGoHome={handleGoHomeFromNotFound}
        />
      )
    }

    const legacyHash = window.location.hash.replace(/^#\/?/, '').trim()
    if (window.location.pathname === '/terms' || legacyHash === 'terms') {
      return <TermsPage />
    }

    if (window.location.pathname === '/privacy' || legacyHash === 'privacy') {
      return <PrivacyPolicyPage />
    }

    if (isAuthenticated) {
      const isPrivilegedAdmin = currentUser?.role === 'admin' || currentUser?.role === 'owner'
      if (systemStatus.maintenanceMode && !isPrivilegedAdmin) {
        return (
          <main className="auth-shell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', padding: '24px' }}>
            <section className="auth-card" style={{ maxWidth: '480px', textAlign: 'center', padding: '32px' }}>
              <span className="section-kicker" style={{ display: 'inline-block', marginBottom: '8px' }}>
                {t('app.maintenanceBadge', { defaultValue: 'BẢO TRÌ HỆ THỐNG' })}
              </span>
              <h1 style={{ margin: '0 0 12px', fontSize: '24px' }}>
                {t('app.maintenanceTitle', { defaultValue: 'Hệ thống đang tạm bảo trì' })}
              </h1>
              <p style={{ color: 'rgba(241, 245, 249, 0.85)', marginBottom: '24px', lineHeight: 1.6 }}>
                {maintenanceMessage || t('app.maintenanceDesc', { defaultValue: 'Chúng tôi đang nâng cấp hệ thống để phục vụ tốt hơn. Chỉ Quản trị viên mới có thể truy cập trong thời gian này.' })}
              </p>
              <button
                type="button"
                className="auth-primary"
                onClick={() => void handleLogout()}
                style={{ width: '100%' }}
              >
                {t('app.logoutToSwitchAccount', { defaultValue: 'Đăng xuất / Đăng nhập tài khoản Quản trị' })}
              </button>
            </section>
          </main>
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
          isSubmitting={isSubmitting}
          onSubmit={handleRegister}
          onSwitchMode={() => navigateAuth('login')}
          pushToast={pushToast}
        />
      )
    }

    if (authScreen === 'forgot-password' || authScreen === 'reset-password') {
      return (
        <ForgotPasswordPage
          onBackToLogin={() => navigateAuth('login')}
        />
      )
    }

    return (
      <LoginPage
        allowRegistration={systemStatus.allowRegistration}
        maintenanceMode={systemStatus.maintenanceMode}
        errorMessage={authError}
        isSubmitting={isSubmitting}
        onSubmit={handleLogin}
        onSwitchMode={() => {
          setAuthError('')
          navigateAuth('register')
        }}
        onGoogleLogin={handleGoogleLoginAction}
        onFacebookLogin={handleFacebookLoginAction}
        onForgotPassword={() => {
          setAuthError('')
          navigateAuth('forgot-password')
        }}
        twoFactorToken={twoFactorToken}
        onLogin2FA={handleLogin2FA}
        onCancel2FA={() => setTwoFactorToken(null)}
        onSelectSavedAccount={handleSwitchAccount}
      />
    )
  })()

  return (
    <>
      <Suspense fallback={<GlobalLoader />}>
        {content}
      </Suspense>
      {isRouteLoaderDisabled ? null : <RouteTransitionLoader isVisible={isRouteTransitioning} />}
    </>
  )
}
