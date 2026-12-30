import { useCallback, useEffect, useRef, useState } from 'react'

import {
  fetchAuthConfig,
  type AuthConfig,
  type AuthUser,
} from './services/api/authApi'
import { ensureAccessToken, onMaintenanceMode, onSessionExpired } from './services/api/apiClient'
import { fetchPublicSystemStatus, type PublicSystemStatus } from './services/api/adminApi'
import { fetchProfile, hasAuthUserProfileChanged } from './services/api/userApi'
import {
  extractGroupJoinToken,
  isAppRoute,
  isAuthRoute,
  isKnownRoute,
  isPrivilegedAdminRole,
  PENDING_RETURN_PATH_KEY,
  readAuthScreenFromLocation,
  sanitizeReturnPath,
  toAppPath,
  toAuthPath,
} from './services/core/appRoutes'
import {
  clearStoredAuthSession,
  getAccessToken,
  getStoredAuthSession,
  updateStoredAuthUser,
} from './services/storage/authStorage'
import { GlobalLoader } from './components/ui/AppSkeleton'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { clearAllUserCaches } from './services/core/queryClient'
import { applyDocumentSeo } from './services/core/seoManager'
import { AppRouter } from './components/views/AppRouter'
import { resetClientSessionResources, useAuthSessionActions } from './hooks/auth/useAuthSessionActions'
import { localizeServerMessage } from './utils/localizeServerMessage'
import type { AuthScreen } from './types'
import { vault } from './lib/e2ee/vault'
import { bindVaultSession, initializeVaultSessionBoundary } from './lib/e2ee/vaultSession'
import { installGlobalModalScrollLock } from './utils/modalScrollLock'
import { installGlobalModalFocusTrap } from './hooks/ui/useFocusTrap'

function getInitialAuthScreen(): AuthScreen {
  return readAuthScreenFromLocation()
}

function getInitialRouteKnown() {
  return isKnownRoute()
}

export function App() {
  const { t, i18n } = useTranslation('app')
  const storedAuthSession = getStoredAuthSession()
  const [authScreen, setAuthScreen] = useState<AuthScreen>(getInitialAuthScreen)
  const [isRouteKnown, setIsRouteKnown] = useState(getInitialRouteKnown)
  const [routeKey, setRouteKey] = useState(
    () => `${window.location.pathname}${window.location.search}${window.location.hash}`,
  )
  const [isAuthenticated, setIsAuthenticated] = useState(Boolean(storedAuthSession))
  const [isBootstrappingSession, setIsBootstrappingSession] = useState(
    () => Boolean(storedAuthSession) && !getAccessToken(),
  )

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

  useEffect(() => initializeVaultSessionBoundary(), [])
  useEffect(() => installGlobalModalScrollLock(), [])
  useEffect(() => installGlobalModalFocusTrap(), [])
  useEffect(() => {
    const syncRouteKey = () => {
      setRouteKey(`${window.location.pathname}${window.location.search}${window.location.hash}`)
    }
    window.addEventListener('app:route-changed', syncRouteKey)
    window.addEventListener('popstate', syncRouteKey)
    return () => {
      window.removeEventListener('app:route-changed', syncRouteKey)
      window.removeEventListener('popstate', syncRouteKey)
    }
  }, [])

  useEffect(() => {
    applyDocumentSeo({
      isAuthenticated,
      isRouteKnown,
      authScreen,
      language: i18n.resolvedLanguage || i18n.language,
      canAccessAdmin: isPrivilegedAdminRole(currentUser?.role),
    })
  }, [
    routeKey,
    isAuthenticated,
    isRouteKnown,
    authScreen,
    currentUser?.role,
    i18n.resolvedLanguage,
    i18n.language,
  ])
  useEffect(() => {
    bindVaultSession(currentUser?.id ? String(currentUser.id) : null)
    void vault.inspect().catch(() => undefined)
  }, [currentUser?.id])
  useEffect(() => {
    const syncAccount = (event: StorageEvent) => {
      if (!['refresh_token', 'auth_user', 'refresh_token_expires_at'].includes(event.key ?? '')) return
      // Observing a transition must not create another shared auth epoch.
      resetClientSessionResources(undefined, false)
      const session = getStoredAuthSession()
      bindVaultSession(session ? String(session.user.id) : null)
      setCurrentUser(session?.user ?? null)
      setIsAuthenticated(Boolean(session))
      void clearAllUserCaches({ preservePendingQueue: true })
    }
    window.addEventListener('storage', syncAccount)
    return () => window.removeEventListener('storage', syncAccount)
  }, [])

  useEffect(() => {
    let cancelled = false

    fetchPublicSystemStatus()
      .then((res) => {
        if (!cancelled && res?.settings) {
          setSystemStatus(res.settings)
          if (typeof res.settings.maintenanceMessage === 'string') {
            setMaintenanceMessage(res.settings.maintenanceMessage)
          }
        }
      })
      .catch(() => undefined)

    fetchAuthConfig()
      .then((cfg) => {
        if (!cancelled) {
          setAuthConfig(cfg)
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
          maintenanceMessage:
            typeof detail.settings?.maintenanceMessage === 'string'
              ? detail.settings.maintenanceMessage
              : prev.maintenanceMessage,
          allowRegistration:
            detail.settings?.allowRegistration !== undefined ? Boolean(detail.settings.allowRegistration) : prev.allowRegistration,
          linkPreviewEnabled:
            detail.settings?.linkPreviewEnabled !== undefined
              ? Boolean(detail.settings.linkPreviewEnabled)
              : prev.linkPreviewEnabled,
        }))
        if (typeof detail.settings?.maintenanceMessage === 'string') {
          setMaintenanceMessage(detail.settings.maintenanceMessage)
        }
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

    const handleSubscriptionUpdatedEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ planTier?: 'free' | 'plus' | 'pro'; effectiveTier?: 'free' | 'plus' | 'pro' }>).detail
      if (detail?.planTier) {
        setCurrentUser((prev) => {
          if (!prev) return prev
          const updated = {
            ...prev,
            planTier: detail.planTier,
            effectivePlanTier: detail.effectiveTier ?? detail.planTier,
          }
          updateStoredAuthUser(updated)
          return updated
        })
      }
    }

    window.addEventListener('system:settings-updated', handleSystemSettingsEvent)
    window.addEventListener('auth:role-updated', handleRoleUpdatedEvent)
    window.addEventListener('user:subscription_updated', handleSubscriptionUpdatedEvent)

    return () => {
      cancelled = true
      offMaintenance()
      window.removeEventListener('system:settings-updated', handleSystemSettingsEvent)
      window.removeEventListener('auth:role-updated', handleRoleUpdatedEvent)
      window.removeEventListener('user:subscription_updated', handleSubscriptionUpdatedEvent)
    }
  }, [])

  useEffect(() => {
    if (!isBootstrappingSession) return
    let cancelled = false

    ensureAccessToken()
      .then((token) => {
        if (cancelled) return
        if (!token) {
          void clearStoredAuthSession()
          setIsAuthenticated(false)
          setCurrentUser(null)
        } else {
          const refreshed = getStoredAuthSession()
          if (refreshed?.user) {
            setCurrentUser(refreshed.user)
          }
          setIsAuthenticated(true)
        }
      })
      .catch(() => {
        if (cancelled) return
        void clearStoredAuthSession()
        setIsAuthenticated(false)
        setCurrentUser(null)
      })
      .finally(() => {
        if (!cancelled) {
          setIsBootstrappingSession(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [isBootstrappingSession])

  useEffect(() => {
    if (!isAuthenticated || isBootstrappingSession || !currentUser?.id) {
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
    if (isRouteKnown && !isAuthenticated && !isBootstrappingSession && isAppRoute() && !extractGroupJoinToken(window.location)) {
      let nextScreen: AuthScreen = 'login'
      try {
        if (window.sessionStorage.getItem('post_logout_auth_screen') === 'forgot-password') {
          window.sessionStorage.removeItem('post_logout_auth_screen')
          nextScreen = 'forgot-password'
        } else {
          const returnPath = sanitizeReturnPath(`${window.location.pathname}${window.location.search}`)
          if (returnPath) {
            window.sessionStorage.setItem(PENDING_RETURN_PATH_KEY, returnPath)
          }
        }
      } catch {
        // ignore storage errors
      }
      window.history.replaceState(null, '', toAuthPath(nextScreen))
      setIsRouteKnown(true)
      setAuthScreen(nextScreen)
    }
  }, [isAuthenticated, isBootstrappingSession, isRouteKnown])

  useEffect(() => {
    return onSessionExpired(() => {
      resetClientSessionResources()
      void clearAllUserCaches({ preservePendingQueue: true })
      try {
        window.sessionStorage.removeItem(PENDING_RETURN_PATH_KEY)
      } catch {
        // ignore storage errors
      }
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
      const localized = localizeServerMessage(text)
      if (!localized) return
      if (tone === 'error') {
        toast.error(localized, id ? { id } : undefined)
      } else {
        toast.success(localized, id ? { id } : undefined)
      }
    },
    [],
  )

  const {
    isSubmitting,
    setIsSubmitting,
    authError,
    setAuthError,
    registerFieldErrors,
    prefilledLoginEmail,
    setPrefilledLoginEmail,
    pendingVerifyEmail,
    setPendingVerifyEmail,
    pendingVerifyDevCode,
    setPendingVerifyDevCode,
    autoSendVerifyOnMount,
    setAutoSendVerifyOnMount,
    twoFactorToken,
    setTwoFactorToken,
    pendingRecovery,
    accountNotice,
    setAccountNotice,
    pausedUnrememberedSession,
    navigateAuth,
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
  } = useAuthSessionActions({
    currentUser,
    pushToast,
    setAuthScreen,
    setCurrentUser,
    setIsAuthenticated,
    setIsRouteKnown,
    t,
  })

  function navigateSpaPath(path: string) {
    window.history.pushState(null, '', path)
    setRouteKey(`${window.location.pathname}${window.location.search}${window.location.hash}`)
    setIsRouteKnown(isKnownRoute())
    if (!isAuthenticated) {
      setAuthScreen(readAuthScreenFromLocation())
    }
  }

  function handleGoHomeFromNotFound() {
    const nextPath = isAuthenticated ? toAppPath({ view: 'chat' }) : toAuthPath('login')

    window.history.pushState(null, '', nextPath)
    setRouteKey(`${window.location.pathname}${window.location.search}${window.location.hash}`)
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

  if (isBootstrappingSession) {
    return <GlobalLoader />
  }

  return (
    <AppRouter
      isRouteKnown={isRouteKnown}
      isAuthenticated={isAuthenticated}
      currentUser={currentUser}
      systemStatus={systemStatus}
      maintenanceMessage={maintenanceMessage}
      authScreen={authScreen}
      authConfig={authConfig}
      authError={authError}
      registerFieldErrors={registerFieldErrors}
      isSubmitting={isSubmitting}
      prefilledLoginEmail={prefilledLoginEmail}
      pendingVerifyEmail={pendingVerifyEmail}
      pendingVerifyDevCode={pendingVerifyDevCode}
      autoSendVerifyOnMount={autoSendVerifyOnMount}
      pausedUnrememberedSession={pausedUnrememberedSession}
      twoFactorToken={twoFactorToken}
      pendingRecovery={pendingRecovery}
      accountNotice={accountNotice}
      onDismissAccountNotice={() => setAccountNotice(null)}
      setPrefilledLoginEmail={setPrefilledLoginEmail}
      setPendingVerifyEmail={setPendingVerifyEmail}
      setPendingVerifyDevCode={setPendingVerifyDevCode}
      setAutoSendVerifyOnMount={setAutoSendVerifyOnMount}
      setTwoFactorToken={setTwoFactorToken}
      setAuthError={setAuthError}
      navigateAuth={navigateAuth}
      navigateSpaPath={navigateSpaPath}
      handleGoBackFromNotFound={handleGoBackFromNotFound}
      handleGoHomeFromNotFound={handleGoHomeFromNotFound}
      handleLogout={handleLogout}
      handleAccountDeactivated={handleAccountDeactivated}
      handleAccountDeleted={handleAccountDeleted}
      handleSessionRevoked={handleSessionRevoked}
      handleUserChange={handleUserChange}
      handleSwitchAccount={handleSwitchAccount}
      handleAddAccount={handleAddAccount}
      handleCancelAddAccount={handleCancelAddAccount}
      handleLogin={handleLogin}
      handleLogin2FA={handleLogin2FA}
      handleConfirmAccountRecovery={handleConfirmAccountRecovery}
      handleCancelAccountRecovery={handleCancelAccountRecovery}
      handleGoogleLoginAction={handleGoogleLoginAction}
      handleFacebookLoginAction={handleFacebookLoginAction}
      handleRegister={handleRegister}
      pushToast={pushToast}
    />
  )
}
