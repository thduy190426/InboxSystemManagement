import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { TFunction } from 'i18next'
import type { RegisterErrors } from '../../pages/auth/RegisterPage'
import { suppressSessionExpired } from '../../services/api/apiClient'
import {
  ApiError,
  cancelAccountRecovery,
  login,
  login2FA,
  loginWithFacebook,
  loginWithGoogle,
  logout,
  recoverAccount,
  register,
  verifyAccountSession,
  type AuthUser,
  type PendingAccountRecovery,
} from '../../services/api/authApi'
import { API_BASE_URL } from '../../services/api/apiClient'
import { localizeServerMessage } from '../../utils/localizeServerMessage'
import {
  isAdminRoute,
  isPrivilegedAdminRole,
  PENDING_GROUP_JOIN_TOKEN_KEY,
  PENDING_RETURN_PATH_KEY,
  resolvePostAuthPath,
  sanitizeReturnPath,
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
import { invokeRealtimeDisconnect } from '../../services/realtime/realtimeDisconnect'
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
  vault.notifySessionReset()
  invokeRealtimeDisconnect()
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
  const [pendingRecovery, setPendingRecovery] = useState<PendingAccountRecovery | null>(null)
  const [accountNotice, setAccountNotice] = useState<{
    tone: 'info' | 'warning' | 'danger'
    message: string
  } | null>(null)
  const twoFactorRememberRef = useRef<boolean>(true)
  const [pausedUnrememberedSession, setPausedUnrememberedSession] = useState<StoredAuthSession | null>(null)

  useEffect(() => {
    writePendingVerifyEmail(pendingVerifyEmail)
  }, [pendingVerifyEmail])

  function navigateAuth(nextScreen: AuthScreen) {
    setAuthError('')
    setRegisterFieldErrors({})
    setPendingRecovery(null)
    window.history.pushState(null, '', toAuthPath(nextScreen))
    setIsRouteKnown(true)
    setAuthScreen(nextScreen)
  }

  function formatDeadlineLocal(isoValue?: string | null) {
    if (!isoValue) return ''
    const parsed = new Date(isoValue)
    if (Number.isNaN(parsed.getTime())) return isoValue
    try {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(parsed)
    } catch {
      return parsed.toLocaleString()
    }
  }

  function tryCapturePendingRecovery(error: unknown, fallbackEmail: string, rememberLogin: boolean): boolean {
    if (!(error instanceof ApiError)) return false
    if (error.code !== 'ACCOUNT_DEACTIVATED' && error.code !== 'ACCOUNT_PENDING_DELETION') {
      return false
    }
    if (!error.recoveryToken) return false
    const mode =
      error.recoveryMode ||
      (error.code === 'ACCOUNT_PENDING_DELETION' ? 'cancel_deletion' : 'reactivate')
    setTwoFactorToken(null)
    setAccountNotice(null)
    setAuthError('')
    setPendingRecovery({
      mode,
      recoveryToken: error.recoveryToken,
      expiresInSeconds: error.expiresInSeconds,
      deletionScheduledAt: error.deletionScheduledAt ?? null,
      deletionRequestedAt: error.deletionRequestedAt ?? null,
      rememberLogin,
      account: error.account || {
        id: '',
        fullName: '',
        displayName: fallbackEmail,
        email: fallbackEmail,
        avatarUrl: null,
      },
    })
    return true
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
    let pendingReturnPath: string | null = null
    try {
      pendingJoinToken = sessionStorage.getItem(PENDING_GROUP_JOIN_TOKEN_KEY)
      if (pendingJoinToken) {
        sessionStorage.removeItem(PENDING_GROUP_JOIN_TOKEN_KEY)
      }
      pendingReturnPath = sanitizeReturnPath(sessionStorage.getItem(PENDING_RETURN_PATH_KEY))
      sessionStorage.removeItem(PENDING_RETURN_PATH_KEY)
    } catch {}

    const nextPostAuthPath = resolvePostAuthPath({
      role: response.user.role,
      pendingJoinToken,
      pendingReturnPath,
      currentLocation: window.location,
    })
    window.history.replaceState(null, '', nextPostAuthPath)

    setIsRouteKnown(true)
    setIsAuthenticated(true)
    setPendingRecovery(null)
    setAccountNotice(null)
    const toastMessage =
      response.recoveryMode === 'cancel_deletion'
        ? t('settings:accountDeletionCanceled', {
            defaultValue: 'Đã hủy yêu cầu xóa và khôi phục tài khoản thành công',
          })
        : response.wasReactivated
          ? t('settings:accountReactivated', {
              defaultValue: 'Chào mừng trở lại. Tài khoản của bạn đã được kích hoạt lại thành công.',
            })
          : successMessage
    pushToast(toastMessage, 'info')
  }

  async function handleLogout() {
    suppressSessionExpired(3500)
    vault.lock('logout')
    if (currentUser?.id) {
      invalidateSavedAccountToken(currentUser.id, { signedOut: true })
    }
    await unregisterWebPushSubscription({ unsubscribeBrowser: true }).catch(() => undefined)
    await logout().catch(() => undefined)
    setPausedUnrememberedSession(null)
    resetClientSessionResources()
    await clearStoredAuthSession()
    void clearAllUserCaches({ clearPendingForUserId: currentUser?.id })
    let nextAuthScreen: AuthScreen = 'login'
    try {
      window.sessionStorage.removeItem(PENDING_RETURN_PATH_KEY)
      if (window.sessionStorage.getItem('post_logout_auth_screen') === 'forgot-password') {
        window.sessionStorage.removeItem('post_logout_auth_screen')
        nextAuthScreen = 'forgot-password'
      }
    } catch {
      // ignore storage errors
    }
    window.history.replaceState(null, '', toAuthPath(nextAuthScreen))
    setIsRouteKnown(true)
    setIsAuthenticated(false)
    setCurrentUser(null)
    setAuthScreen(nextAuthScreen)
    if (nextAuthScreen === 'login') {
      pushToast(t('logoutSuccess'), 'info')
    }
  }

  function handleAccountDeactivated() {
    suppressSessionExpired(3500)
    void unregisterWebPushSubscription({ unsubscribeBrowser: true }).catch(() => undefined)
    if (currentUser?.id) {
      invalidateSavedAccountToken(currentUser.id, { signedOut: true })
    }
    setPausedUnrememberedSession(null)
    setPendingRecovery(null)
    resetClientSessionResources()
    void clearStoredAuthSession()
    void clearAllUserCaches({ clearPendingForUserId: currentUser?.id })
    window.history.replaceState(null, '', toAuthPath('login'))
    setIsRouteKnown(true)
    setIsAuthenticated(false)
    setCurrentUser(null)
    setAuthScreen('login')
    const message = t('toastDeactivateSuccess')
    setAccountNotice({ tone: 'warning', message })
    pushToast(message, 'info')
  }

  function handleAccountDeleted(deletionScheduledAt?: string | null) {
    suppressSessionExpired(3500)
    void unregisterWebPushSubscription({ unsubscribeBrowser: true }).catch(() => undefined)
    const deletedUserId = currentUser?.id
    if (deletedUserId) {
      invalidateSavedAccountToken(deletedUserId, { signedOut: true })
    }
    setPausedUnrememberedSession(null)
    setPendingRecovery(null)
    resetClientSessionResources(deletedUserId)
    void clearStoredAuthSession()
    void clearAllUserCaches({ clearE2eeForUserId: deletedUserId, clearPendingForUserId: deletedUserId })
    window.history.replaceState(null, '', toAuthPath('login'))
    setIsRouteKnown(true)
    setIsAuthenticated(false)
    setCurrentUser(null)
    setAuthScreen('login')
    const formattedDeadline = formatDeadlineLocal(deletionScheduledAt)
    const message = formattedDeadline
      ? t('settings:accountDeletionScheduledNotice', {
          date: formattedDeadline,
          defaultValue: `Tài khoản đã được ẩn và lên lịch xóa vĩnh viễn vào ${formattedDeadline}. Bạn có thể đăng nhập lại trước mốc này để hủy yêu cầu xóa.`,
        })
      : t('accountDeleted')
    setAccountNotice({ tone: 'danger', message })
    pushToast(message, 'info')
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

    if (
      previousSession &&
      String(previousSession.user.id) === String(targetAccount.user.id) &&
      isSavedAccountSessionActive(targetAccount)
    ) {
      return true
    }

    // HttpOnly cookie sessions never persist multi-account raw tokens in localStorage;
    // prompt clean re-authentication with the target account email prefilled.
    if (!targetAccount.refreshToken) {
      suppressSessionExpired(3500)
      try {
        window.sessionStorage.removeItem(PENDING_RETURN_PATH_KEY)
      } catch {
        // ignore storage errors
      }
      setPrefilledLoginEmail(targetAccount.user.email || '')
      if (previousSession) {
        await logout().catch(() => undefined)
        resetClientSessionResources()
        await clearStoredAuthSession()
        void clearAllUserCaches({ preservePendingQueue: true })
        setIsAuthenticated(false)
        setCurrentUser(null)
      }
      navigateAuth('login')
      pushToast(
        t('accountSwitcher.reauthRequired', {
          defaultValue: 'Vui lòng nhập mật khẩu để chuyển sang tài khoản đã chọn',
        }),
        'info',
        'switch-reauth',
      )
      return false
    }

    const wasPreviousRemembered = isCurrentSessionRemembered()
    const verifiedUser = await verifyAccountSession(targetAccount.refreshToken)
    if (!verifiedUser) {
      invalidateSavedAccountToken(targetAccount.user.id)
      pushToast(
        t('accountSwitcher.switchFailed', {
          defaultValue: 'Phiên đăng nhập của tài khoản này đã hết hạn. Vui lòng đăng nhập lại.',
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
          defaultValue: 'Không thể chuyển tài khoản hoặc phiên đã hết hạn. Vui lòng đăng nhập lại.',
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
    try {
      window.sessionStorage.removeItem(PENDING_RETURN_PATH_KEY)
    } catch {
      // ignore storage errors
    }
    if (isAdminRoute() && !isPrivilegedAdminRole(verifiedUser.role)) {
      window.history.replaceState(null, '', toAppPath({ view: 'chat' }))
    }
    updateStoredAuthUser(verifiedUser)
    bindVaultSession(String(verifiedUser.id))
    setCurrentUser(verifiedUser)
    setIsAuthenticated(true)
    pushToast(
      t('accountSwitcher.switchedAccountSuccess', {
        name: verifiedUser.displayName || verifiedUser.fullName,
        defaultValue: `Đã chuyển sang tài khoản ${verifiedUser.displayName || verifiedUser.fullName}`,
      }),
      'info',
      'switch-success',
    )
    return true
  }

  async function handleAddAccount() {
    suppressSessionExpired(3500)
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
    try {
      window.sessionStorage.removeItem(PENDING_RETURN_PATH_KEY)
    } catch {
      // ignore storage errors
    }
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
        rememberLogin: payload.rememberLogin === 'true',
        ...(payload.recaptchaToken ? { recaptchaToken: payload.recaptchaToken } : {}),
      })

      if (response.requires2FA) {
        twoFactorRememberRef.current = payload.rememberLogin === 'true'
        setTwoFactorToken(response.tempToken!)
        return
      }

      await handleAuthSuccess(response, payload.rememberLogin === 'true')
    } catch (error) {
      if (tryCapturePendingRecovery(error, payload.email || '', payload.rememberLogin === 'true')) {
        return
      }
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
      const response = await login2FA({
        tempToken: twoFactorToken,
        token: code,
        rememberLogin: twoFactorRememberRef.current,
      })
      setTwoFactorToken(null)
      await handleAuthSuccess(response, twoFactorRememberRef.current)
    } catch (error) {
      if (tryCapturePendingRecovery(error, prefilledLoginEmail || '', twoFactorRememberRef.current)) {
        return
      }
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
      if (tryCapturePendingRecovery(error, '', rememberLogin)) {
        return
      }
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
      if (tryCapturePendingRecovery(error, '', rememberLogin)) {
        return
      }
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

  async function handleConfirmAccountRecovery() {
    if (!pendingRecovery || isSubmitting) return
    setIsSubmitting(true)
    setAuthError('')
    try {
      const response = await recoverAccount({ recoveryToken: pendingRecovery.recoveryToken })
      await handleAuthSuccess(response, pendingRecovery.rememberLogin)
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.status === 401 || error.code === 'ACCOUNT_RECOVERY_EXPIRED' || error.code === 'ACCOUNT_DELETION_EXPIRED' || error.code === 'ACCOUNT_DELETED')
      ) {
        setPendingRecovery(null)
      }
      const message = error instanceof ApiError ? error.message : t('loginErr')
      setAuthError(message)
      pushToast(message, 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleCancelAccountRecovery() {
    const recovery = pendingRecovery
    setPendingRecovery(null)
    setAuthError('')
    if (recovery?.recoveryToken) {
      await cancelAccountRecovery({ recoveryToken: recovery.recoveryToken }).catch(() => undefined)
    }
    if (recovery?.mode === 'cancel_deletion') {
      const formattedDeadline = formatDeadlineLocal(recovery.deletionScheduledAt)
      const message = formattedDeadline
        ? t('settings:accountDeletionKeptNotice', {
            date: formattedDeadline,
            defaultValue: `Đã giữ lịch xóa tài khoản vào ${formattedDeadline} và đăng xuất.`,
          })
        : t('logoutSuccess')
      setAccountNotice({ tone: 'danger', message })
      pushToast(message, 'info')
    } else {
      const message = t('settings:accountDeactivatedKeptNotice', {
        defaultValue: 'Tài khoản vẫn đang tạm vô hiệu hóa. Bạn đã đăng xuất khỏi phiên khôi phục.',
      })
      setAccountNotice({ tone: 'warning', message })
      pushToast(message, 'info')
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
  }
}
