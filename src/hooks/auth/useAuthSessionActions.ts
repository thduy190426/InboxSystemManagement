import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { TFunction } from 'i18next'
import type { RegisterErrors } from '../../pages/auth/RegisterPage'
import {
  ApiError,
  login,
  login2FA,
  loginWithFacebook,
  loginWithGoogle,
  logout,
  register,
  verifyAccountSession,
  type AuthUser,
} from '../../services/api/authApi'
import { API_BASE_URL } from '../../services/api/apiClient'
import { localizeServerMessage } from '../../utils/localizeServerMessage'
import {
  isAppRoute,
  PENDING_GROUP_JOIN_TOKEN_KEY,
  readAppRouteFromLocation,
  toAppPath,
  toAuthPath,
} from '../../services/core/appRoutes'
import {
  clearStoredAuthSession,
  getStoredAuthSession,
  invalidateSavedAccountToken,
  isCurrentSessionRemembered,
  isSavedAccountSessionActive,
  storeAuthSession,
  switchActiveAccount,
  updateStoredAuthUser,
  type SavedAccount,
  type StoredAuthSession,
} from '../../services/storage/authStorage'
import { unregisterWebPushSubscription } from '../../services/core/browserNotifications'
import { clearAllUserCaches, queryClient } from '../../services/core/queryClient'
import { stopActiveTour, useTutorialStore } from '../../features/tutorial'
import type { AuthScreen } from '../../types'
import {
  DEFAULT_OTP_EXPIRES_SECONDS,
  DEFAULT_OTP_RESEND_COOLDOWN_SECONDS,
  readPendingVerifyEmail,
  VERIFY_COOLDOWN_STORAGE_KEY,
  VERIFY_EXPIRES_STORAGE_KEY,
  writeCooldownSecondsToStorage,
  writePendingVerifyEmail,
} from '../../utils/otpUtils'
import { vault } from '../../lib/e2ee/vault'
import { keyManager } from '../../lib/e2ee/KeyManager'
import { disconnectRealtimeSocket } from '../../services/realtime/realtime'
import {
  bindVaultSession,
  invalidateVaultSessionBoundary,
  withVaultAccountTransition,
} from '../../lib/e2ee/vaultSession'

/** Security teardown is synchronous and precedes credential replacement. */
export function resetClientSessionResources(clearedUserId?: string, invalidateSharedSession = true) {
  stopActiveTour()
  useTutorialStore.getState().clearUserSession(clearedUserId)
  if (invalidateSharedSession) invalidateVaultSessionBoundary()
  else vault.setAccount(null)
  queryClient.clear()
  keyManager.resetSession()
  disconnectRealtimeSocket()
}

type UseAuthSessionActionsParams = {
  currentUser: AuthUser | null
  pushToast: (text: string, tone?: 'info' | 'error', id?: string) => void
  setAuthScreen: Dispatch<SetStateAction<AuthScreen>>
  setCurrentUser: Dispatch<SetStateAction<AuthUser | null>>
  setIsAuthenticated: Dispatch<SetStateAction<boolean>>
  setIsRouteKnown: Dispatch<SetStateAction<boolean>>
  t: TFunction
}

export function useAuthSessionActions({
  currentUser,
  pushToast,
  setAuthScreen,
  setCurrentUser,
  setIsAuthenticated,
  setIsRouteKnown,
  t,
}: UseAuthSessionActionsParams) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [authError, setAuthError] = useState<string>('')
  const [registerFieldErrors, setRegisterFieldErrors] = useState<RegisterErrors>({})
  const [prefilledLoginEmail, setPrefilledLoginEmail] = useState<string>('')
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string>(() => readPendingVerifyEmail())
  const [pendingVerifyDevCode, setPendingVerifyDevCode] = useState<string | null>(null)
  const [autoSendVerifyOnMount, setAutoSendVerifyOnMount] = useState(false)
  const [twoFactorToken, setTwoFactorToken] = useState<string | null>(null)
  const twoFactorRememberRef = useRef<boolean>(true)
  const [pausedUnrememberedSession, setPausedUnrememberedSession] = useState<StoredAuthSession | null>(null)

  useEffect(() => {
    writePendingVerifyEmail(pendingVerifyEmail)
  }, [pendingVerifyEmail])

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

  async function handleAuthSuccess(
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

    await withVaultAccountTransition(() => {
      resetClientSessionResources()
      storeAuthSession(response, rememberLogin)
    })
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
    vault.lock('logout')
    if (currentUser?.id) {
      invalidateSavedAccountToken(currentUser.id)
    }
    await unregisterWebPushSubscription({ unsubscribeBrowser: true }).catch(() => undefined)
    await logout().catch(() => undefined)
    setPausedUnrememberedSession(null)
    resetClientSessionResources()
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
    resetClientSessionResources()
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
    resetClientSessionResources(deletedUserId)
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
    resetClientSessionResources()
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
    const switched = await withVaultAccountTransition(() => {
      resetClientSessionResources()
      return switchActiveAccount(targetAccount.user.id)
    })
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

    await clearAllUserCaches({ preservePendingQueue: true })
    updateStoredAuthUser(verifiedUser)
    bindVaultSession(String(verifiedUser.id))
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
    resetClientSessionResources()
    await clearStoredAuthSession()
    void clearAllUserCaches({ preservePendingQueue: true })
    setIsAuthenticated(false)
    setCurrentUser(null)
    setPrefilledLoginEmail('')
    setAuthError('')
    setAuthScreen('login')
    window.history.pushState(null, '', toAuthPath('login'))
  }

  async function handleCancelAddAccount() {
    if (!pausedUnrememberedSession) return
    await withVaultAccountTransition(() => storeAuthSession(
      {
        message: '',
        user: pausedUnrememberedSession.user,
        session: {
          refreshToken: pausedUnrememberedSession.refreshToken,
          expiresAt: pausedUnrememberedSession.expiresAt,
        },
      },
      false,
    ))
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

      await handleAuthSuccess(response, payload.rememberLogin === 'true')
    } catch (error) {
      if (error instanceof ApiError && error.code === 'EMAIL_VERIFICATION_REQUIRED') {
        const emailToVerify = (error.email || payload.email || '').trim().toLowerCase()
        const cooldown = Math.max(0, Number(error.cooldownSecondsRemaining || 0))
        setPendingVerifyEmail(emailToVerify)
        setPendingVerifyDevCode(null)
        if (cooldown > 0) {
          writeCooldownSecondsToStorage(VERIFY_COOLDOWN_STORAGE_KEY, emailToVerify, cooldown)
          setAutoSendVerifyOnMount(false)
        } else {
          setAutoSendVerifyOnMount(true)
        }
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
      await handleAuthSuccess(response, twoFactorRememberRef.current)
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.code === 'OTP_ATTEMPTS_EXHAUSTED')) {
        setTwoFactorToken(null)
      }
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
      await handleAuthSuccess(response, rememberLogin)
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
      await handleAuthSuccess(response, rememberLogin)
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
      pushToast(localizeServerMessage(response.message) || t('registerSuccess'), 'info')
      if (response.requiresVerification || response.verification?.requiredChannels?.includes('email')) {
        setPendingVerifyEmail(registeredEmail)
        setPendingVerifyDevCode(response.verification?.emailCode ?? null)
        const deliveryFailed = Boolean(response.verification?.emailDeliveryFailed)
        const initialCooldown = deliveryFailed
          ? 0
          : (response.verification?.resendCooldownSeconds ?? DEFAULT_OTP_RESEND_COOLDOWN_SECONDS)
        const initialExpires = deliveryFailed
          ? 0
          : (response.verification?.expiresInSeconds ?? DEFAULT_OTP_EXPIRES_SECONDS)
        writeCooldownSecondsToStorage(VERIFY_COOLDOWN_STORAGE_KEY, registeredEmail, initialCooldown)
        writeCooldownSecondsToStorage(VERIFY_EXPIRES_STORAGE_KEY, registeredEmail, initialExpires)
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

  return {
    isSubmitting,
    setIsSubmitting,
    authError,
    setAuthError,
    registerFieldErrors,
    setRegisterFieldErrors,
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
    handleGoogleLoginAction,
    handleFacebookLoginAction,
    handleRegister,
  }
}
