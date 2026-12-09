import { useCallback, useEffect, useRef, useState, lazy, Suspense } from 'react'
import { GlobalLoader } from './components/ui/AppSkeleton'

const ChatApp = lazy(() => import('./components/views/ChatApp').then(m => ({ default: m.ChatApp })))
const LoginPage = lazy(() => import('./pages/auth/LoginPage').then(m => ({ default: m.LoginPage })))
const NotFoundPage = lazy(() => import('./pages/errors/NotFoundPage').then(m => ({ default: m.NotFoundPage })))
const MaintenancePage = lazy(() => import('./pages/errors/MaintenancePage').then(m => ({ default: m.MaintenancePage })))
const OfflineFallbackPage = lazy(() => import('./pages/errors/OfflineFallbackPage').then(m => ({ default: m.OfflineFallbackPage })))
const HelpSupportPage = lazy(() => import('./pages/legal/HelpSupportPage').then(m => ({ default: m.HelpSupportPage })))
const PrivacyPolicyPage = lazy(() => import('./pages/legal/PrivacyPolicyPage').then(m => ({ default: m.PrivacyPolicyPage })))
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage').then(m => ({ default: m.RegisterPage })))
const TermsPage = lazy(() => import('./pages/legal/TermsPage').then(m => ({ default: m.TermsPage })))
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage').then(m => ({ default: m.ForgotPasswordPage })))
const GroupJoinLandingPage = lazy(() => import('./pages/auth/GroupJoinLandingPage').then(m => ({ default: m.GroupJoinLandingPage })))
const VerifyAccountPage = lazy(() => import('./pages/auth/VerifyAccountPage').then(m => ({ default: m.VerifyAccountPage })))
import type { RegisterErrors } from './pages/auth/RegisterPage'

import {
  ApiError,
  fetchAuthConfig,
  login,
  loginWithGoogle,
  loginWithFacebook,
  login2FA,
  logout,
  register,
  type AuthConfig,
  type AuthUser,
  verifyAccountSession,
} from './services/api/authApi'
import { API_BASE_URL, onMaintenanceMode, onSessionExpired } from './services/api/apiClient'
import { fetchPublicSystemStatus, type PublicSystemStatus } from './services/api/adminApi'
import { fetchProfile, hasAuthUserProfileChanged } from './services/api/userApi'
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
  isCurrentSessionRemembered,
  storeAuthSession,
  updateStoredAuthUser,
  switchActiveAccount,
  invalidateSavedAccountToken,
  isSavedAccountSessionActive,
  type SavedAccount,
  type StoredAuthSession,
} from './services/storage/authStorage'
import { unregisterWebPushSubscription } from './services/core/browserNotifications'
import { disconnectRealtimeSocket } from './services/realtime/realtime'
import { clearAllUserCaches } from './services/core/queryClient'
import { keyManager } from './lib/e2ee/KeyManager'
import { stopActiveTour } from './services/tutorial/tourService'
import { useTutorialStore } from './stores/tutorialStore'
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
  const [, setRouteKey] = useState(() => `${window.location.pathname}${window.location.hash}`)
  const [isAuthenticated, setIsAuthenticated] = useState(Boolean(storedAuthSession))

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [authError, setAuthError] = useState<string>('')
  const [registerFieldErrors, setRegisterFieldErrors] = useState<RegisterErrors>({})
  const [prefilledLoginEmail, setPrefilledLoginEmail] = useState<string>('')
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string>('')
  const [pendingVerifyDevCode, setPendingVerifyDevCode] = useState<string | null>(null)
  const [autoSendVerifyOnMount, setAutoSendVerifyOnMount] = useState(false)
  const [twoFactorToken, setTwoFactorToken] = useState<string | null>(null)
  const twoFactorRememberRef = useRef<boolean>(true)
  const [pausedUnrememberedSession, setPausedUnrememberedSession] = useState<StoredAuthSession | null>(null)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(
    storedAuthSession?.user ?? null,
  )
  const currentUserRef = useRef<AuthUser | null>(currentUser)
  currentUserRef.current = currentUser
  const lastHydratedUserIdRef = useRef<string | null>(null)
  const [systemStatus, setSystemStatus] = useState<PublicSystemStatus>({
    maintenanceMode: false,
    allowRegistration: true,
  })
  const [authConfig, setAuthConfig] = useState<AuthConfig | undefined>(undefined)
  const [maintenanceMessage, setMaintenanceMessage] = useState<string>('')

  useEffect(() => {
    fetchPublicSystemStatus()
      .then((res) => {
        if (res?.settings) {
          setSystemStatus(res.settings)
        }
      })
      .catch(() => undefined)

    fetchAuthConfig()
      .then((cfg) => setAuthConfig(cfg))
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
    if (!isAuthenticated || !currentUser?.id) {
      if (!isAuthenticated) {
        lastHydratedUserIdRef.current = null
      }
      return
    }
    if (lastHydratedUserIdRef.current === String(currentUser.id)) {
      return
    }
    const targetUserId = String(currentUser.id)
    lastHydratedUserIdRef.current = targetUserId
    let cancelled = false

    fetchProfile()
      .then(({ user }) => {
        if (cancelled || !user || String(user.id) !== targetUserId) return
        const prev = currentUserRef.current
        if (!prev || String(prev.id) !== targetUserId) return
        if (hasAuthUserProfileChanged(prev, user)) {
          const merged = { ...prev, ...user }
          updateStoredAuthUser(merged)
          setCurrentUser(merged)
        }
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [isAuthenticated, currentUser?.id])

  useEffect(() => {
    function handleLocationChange() {
      setRouteKey(`${window.location.pathname}${window.location.search}${window.location.hash}`)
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
    if (isRouteKnown && !isAuthenticated && isAppRoute() && !extractGroupJoinToken(window.location)) {
      window.history.replaceState(null, '', toAuthPath('login'))
      setIsRouteKnown(true)
      setAuthScreen('login')
    }
  }, [isAuthenticated, isRouteKnown])

  useEffect(() => {
    return onSessionExpired(() => {
      stopActiveTour()
      useTutorialStore.getState().clearUserSession()
      keyManager.resetSession()
      disconnectRealtimeSocket()
      void clearAllUserCaches({ preservePendingQueue: true })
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
    setAuthError('')
    setRegisterFieldErrors({})
    window.history.pushState(null, '', toAuthPath(nextScreen))
    setIsRouteKnown(true)
    setAuthScreen(nextScreen)
  }

  function revokeTokenInBackground(token?: string | null) {
    if (!token) return
    void fetch(`${API_BASE_URL}/auth/logout`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }).catch(() => undefined)
  }

  function handleAuthSuccess(
    response: Awaited<ReturnType<typeof login>>,
    rememberLogin: boolean,
    successMessage: string = t('loginSuccess'),
  ) {
    if (
      pausedUnrememberedSession?.refreshToken &&
      pausedUnrememberedSession.user.id !== response.user.id
    ) {
      revokeTokenInBackground(pausedUnrememberedSession.refreshToken)
    }
    setPausedUnrememberedSession(null)

    storeAuthSession(response, rememberLogin)
    setCurrentUser(response.user)

    let pendingJoinToken: string | null = null
    try {
      pendingJoinToken = sessionStorage.getItem(PENDING_GROUP_JOIN_TOKEN_KEY)
      if (pendingJoinToken) {
        sessionStorage.removeItem(PENDING_GROUP_JOIN_TOKEN_KEY)
      }
    } catch {}

    if (pendingJoinToken) {
      window.history.replaceState(null, '', `/join/${encodeURIComponent(pendingJoinToken)}`)
    } else if (isAppRoute()) {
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
    await unregisterWebPushSubscription({ unsubscribeBrowser: true }).catch(() => undefined)
    await logout().catch(() => undefined)
    setPausedUnrememberedSession(null)
    stopActiveTour()
    useTutorialStore.getState().clearUserSession()
    keyManager.resetSession()
    disconnectRealtimeSocket()
    await clearStoredAuthSession()
    void clearAllUserCaches({ clearPendingForUserId: currentUser?.id })
    window.history.replaceState(null, '', toAuthPath('login'))
    setIsRouteKnown(true)
    setIsAuthenticated(false)
    setCurrentUser(null)
    setAuthScreen('login')
    pushToast(t('logoutSuccess'), 'info')
  }

  function handleAccountDeactivated() {
    void unregisterWebPushSubscription({ unsubscribeBrowser: true }).catch(() => undefined)
    if (currentUser?.id) {
      invalidateSavedAccountToken(currentUser.id)
    }
    setPausedUnrememberedSession(null)
    stopActiveTour()
    useTutorialStore.getState().clearUserSession()
    keyManager.resetSession()
    disconnectRealtimeSocket()
    void clearStoredAuthSession()
    void clearAllUserCaches({ clearPendingForUserId: currentUser?.id })
    window.history.replaceState(null, '', toAuthPath('login'))
    setIsRouteKnown(true)
    setIsAuthenticated(false)
    setCurrentUser(null)
    setAuthScreen('login')
    pushToast(t('toastDeactivateSuccess'), 'info')
  }

  function handleAccountDeleted() {
    void unregisterWebPushSubscription({ unsubscribeBrowser: true }).catch(() => undefined)
    const deletedUserId = currentUser?.id
    if (deletedUserId) {
      invalidateSavedAccountToken(deletedUserId)
    }
    setPausedUnrememberedSession(null)
    stopActiveTour()
    useTutorialStore.getState().clearUserSession(deletedUserId)
    keyManager.resetSession()
    disconnectRealtimeSocket()
    void clearStoredAuthSession()
    void clearAllUserCaches({ clearE2eeForUserId: deletedUserId, clearPendingForUserId: deletedUserId })
    window.history.replaceState(null, '', toAuthPath('login'))
    setIsRouteKnown(true)
    setIsAuthenticated(false)
    setCurrentUser(null)
    setAuthScreen('login')
    pushToast(t('accountDeleted'), 'error')
  }

  function handleSessionRevoked() {
    void unregisterWebPushSubscription({ unsubscribeBrowser: true }).catch(() => undefined)
    if (currentUser?.id) {
      invalidateSavedAccountToken(currentUser.id)
    }
    setPausedUnrememberedSession(null)
    stopActiveTour()
    useTutorialStore.getState().clearUserSession()
    keyManager.resetSession()
    disconnectRealtimeSocket()
    void clearStoredAuthSession()
    void clearAllUserCaches({ clearPendingForUserId: currentUser?.id })
    window.history.replaceState(null, '', toAuthPath('login'))
    setIsRouteKnown(true)
    setIsAuthenticated(false)
    setCurrentUser(null)
    setAuthScreen('login')
  }

  function handleUserChange(user: AuthUser) {
    updateStoredAuthUser(user)
    setCurrentUser(user)
  }

  async function handleSwitchAccount(targetAccount: SavedAccount): Promise<boolean> {
    const previousSession = getStoredAuthSession()
    const wasPreviousRemembered = isCurrentSessionRemembered()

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

    if (previousSession && previousSession.user.id !== verifiedUser.id) {
      await unregisterWebPushSubscription({ unsubscribeBrowser: false }).catch(() => undefined)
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

    if (
      previousSession?.refreshToken &&
      !wasPreviousRemembered &&
      previousSession.user.id !== verifiedUser.id
    ) {
      revokeTokenInBackground(previousSession.refreshToken)
    }

    if (
      pausedUnrememberedSession?.refreshToken &&
      pausedUnrememberedSession.user.id !== verifiedUser.id
    ) {
      revokeTokenInBackground(pausedUnrememberedSession.refreshToken)
    }
    setPausedUnrememberedSession(null)

    stopActiveTour()
    useTutorialStore.getState().clearUserSession()
    keyManager.resetSession()
    disconnectRealtimeSocket()
    await clearAllUserCaches({ preservePendingQueue: true })
    updateStoredAuthUser(verifiedUser)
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

  async function handleAddAccount() {
    const activeSession = getStoredAuthSession()
    await unregisterWebPushSubscription({ unsubscribeBrowser: false }).catch(() => undefined)
    if (activeSession && !isCurrentSessionRemembered()) {
      setPausedUnrememberedSession(activeSession)
    } else {
      setPausedUnrememberedSession(null)
    }
    stopActiveTour()
    useTutorialStore.getState().clearUserSession()
    keyManager.resetSession()
    disconnectRealtimeSocket()
    await clearStoredAuthSession()
    void clearAllUserCaches({ preservePendingQueue: true })
    setIsAuthenticated(false)
    setCurrentUser(null)
    setPrefilledLoginEmail('')
    setAuthError('')
    setAuthScreen('login')
    window.history.pushState(null, '', toAuthPath('login'))
  }

  function handleCancelAddAccount() {
    if (!pausedUnrememberedSession) return
    storeAuthSession(
      {
        message: '',
        user: pausedUnrememberedSession.user,
        session: {
          refreshToken: pausedUnrememberedSession.refreshToken,
          expiresAt: pausedUnrememberedSession.expiresAt,
        },
      },
      false,
    )
    setCurrentUser(pausedUnrememberedSession.user)
    setPausedUnrememberedSession(null)
    setIsAuthenticated(true)
    window.history.replaceState(null, '', toAppPath({ view: 'chat' }))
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
      if (error instanceof ApiError && error.code === 'EMAIL_VERIFICATION_REQUIRED') {
        const emailToVerify = (payload.email || '').trim().toLowerCase()
        setPendingVerifyEmail(emailToVerify)
        setPendingVerifyDevCode(null)
        setAutoSendVerifyOnMount(true)
        navigateAuth('verify-account')
        pushToast(error.message, 'info')
        return
      }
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

  async function handleGoogleLoginAction(token: string, rememberLogin = true) {
    setIsSubmitting(true)
    setAuthError('')

    try {
      const response = await loginWithGoogle(token)
      if (response.requires2FA) {
        twoFactorRememberRef.current = rememberLogin
        setTwoFactorToken(response.tempToken!)
        return
      }
      handleAuthSuccess(response, rememberLogin)
    } catch (error) {
      const message = error instanceof ApiError ? error.message : t('googleLoginErr')
      setAuthError(message)
      pushToast(message, 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleFacebookLoginAction(token: string, rememberLogin = true) {
    setIsSubmitting(true)
    setAuthError('')

    try {
      const response = await loginWithFacebook(token)
      if (response.requires2FA) {
        twoFactorRememberRef.current = rememberLogin
        setTwoFactorToken(response.tempToken!)
        return
      }
      handleAuthSuccess(response, rememberLogin)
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
    setAuthError('')
    setRegisterFieldErrors({})

    try {
      const response = await register({
        fullName: payload.fullName,
        email: payload.email,
        phone: payload.phone,
        gender: payload.gender,
        password: payload.password,
        confirmPassword: payload.confirmPassword,
        ...(payload.recaptchaToken ? { recaptchaToken: payload.recaptchaToken } : {}),
      })

      const registeredEmail = payload.email.trim().toLowerCase()
      pushToast(response.message, 'info')
      if (response.requiresVerification || response.verification?.requiredChannels?.includes('email')) {
        setPendingVerifyEmail(registeredEmail)
        setPendingVerifyDevCode(response.verification?.emailCode ?? null)
        setAutoSendVerifyOnMount(false)
        navigateAuth('verify-account')
      } else {
        setPrefilledLoginEmail(registeredEmail)
        navigateAuth('login')
      }
    } catch (error) {
      if (error instanceof ApiError) {
        setAuthError(error.message)
        if (error.errors) {
          setRegisterFieldErrors(error.errors as RegisterErrors)
        }
        pushToast(error.message, 'error')
      } else {
        pushToast(t('registerErr'), 'error')
      }
    } finally {
      setIsSubmitting(false)
    }
  }


  function navigateSpaPath(path: string) {
    window.history.pushState(null, '', path)
    setRouteKey(`${window.location.pathname}${window.location.hash}`)
    setIsRouteKnown(isKnownRoute())
    if (!isAuthenticated) {
      setAuthScreen(readAuthScreenFromLocation())
    }
  }

  function handleGoHomeFromNotFound() {
    const nextPath = isAuthenticated ? toAppPath({ view: 'chat' }) : toAuthPath('login')

    window.history.pushState(null, '', nextPath)
    setRouteKey(`${window.location.pathname}${window.location.hash}`)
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
        />
      )
    }

    const joinToken = extractGroupJoinToken(window.location)
    if (joinToken) {
      return (
        <GroupJoinLandingPage
          token={joinToken}
          isAuthenticated={isAuthenticated}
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
          recaptchaEnabled={authConfig?.recaptchaEnabled}
          onBackToLogin={(resetEmail) => {
            if (resetEmail) setPrefilledLoginEmail(resetEmail)
            navigateAuth('login')
          }}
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
