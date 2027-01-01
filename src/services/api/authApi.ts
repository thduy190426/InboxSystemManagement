import { apiFetch, ApiRequestError, requestJson, API_BASE_URL, type ApiErrorMeta } from './apiClient'
import { getDeviceHeaders } from '../storage/deviceId'

export type AuthUser = {
  id: string
  userId?: number
  fullName: string
  displayName: string | null
  handle: string | null
  email: string
  phone: string | null
  gender: string | null
  address: string | null
  birthDate: string | null
  avatarUrl: string | null
  coverUrl?: string | null
  bio: string | null
  statusMessage: string | null
  statusEmoji?: string | null
  statusDuration?: string | null
  statusExpiresAt?: string | null
  role: string
  isVerifiedBadge?: boolean
  planTier?: 'free' | 'plus' | 'pro'
  effectivePlanTier?: 'free' | 'plus' | 'pro'
  presence: string
  isEmailVerified: boolean
  twoFactorEnabled?: boolean
  hasPassword?: boolean
  backupCodesRemaining?: number
  lastSeenAt: string | null
  onlineSince?: string | null
  showActivityStatus: boolean
  showTypingIndicator?: boolean
  showReadReceipts?: boolean
  allowPostTagging?: boolean
  reviewTaggedPosts?: boolean
  showPhone?: boolean
  showAddress?: boolean
  showGender?: boolean
  showBirthDate?: boolean
  showBio?: boolean
  showStatusMessage?: boolean
  createdAt: string
  updatedAt: string
}

export type AuthConfig = {
  googleEnabled: boolean
  facebookEnabled: boolean
  recaptchaEnabled: boolean
  recaptchaMisconfigured?: boolean
}

export type PendingAccountRecovery = {
  mode: 'reactivate' | 'cancel_deletion'
  recoveryToken: string
  expiresInSeconds?: number
  deletionScheduledAt?: string | null
  deletionRequestedAt?: string | null
  rememberLogin: boolean
  account: {
    id: string
    fullName: string
    displayName: string
    email: string
    avatarUrl: string | null
  }
}

export type AuthResponse = {
  message: string
  user: AuthUser
  wasReactivated?: boolean
  recoveryMode?: 'reactivate' | 'cancel_deletion' | null
  requires2FA?: boolean
  requiresVerification?: boolean
  tempToken?: string
  session?: {
    accessToken?: string
    accessTokenExpiresAt?: string
    refreshToken?: string
    expiresAt: string
  }
  verification?: VerificationState
}

export type VerificationChannel = 'email'

export type VerificationState = {
  requiredChannels: VerificationChannel[]
  emailCode?: string | null
  expiresInSeconds?: number
  resendCooldownSeconds?: number
  cooldownSecondsRemaining?: number
  emailDeliveryFailed?: boolean
}

export type LoginPayload = {
  email: string
  password: string
  rememberLogin?: boolean
  recaptchaToken?: string
}

export type RegisterPayload = {
  fullName: string
  email: string
  phone?: string
  gender?: string
  password: string
  confirmPassword: string
  recaptchaToken?: string
}

export type ForgotPasswordPayload = {
  email: string
  recaptchaToken?: string
}

export type ForgotPasswordResponse = {
  message: string
  resetCode?: string | null
  expiresInSeconds?: number
  resendCooldownSeconds?: number
}

export type ResetPasswordPayload = {
  email: string
  token: string
  password: string
  confirmPassword: string
}

export type ResetPasswordResponse = {
  message: string
}

export type VerifyAccountPayload = {
  email: string
  channel: VerificationChannel
  code: string
}

export type VerifyAccountResponse = {
  message: string
  user: AuthUser
  verification: Pick<VerificationState, 'requiredChannels'>
}

export type ResendVerificationPayload = {
  email: string
  channel: VerificationChannel
}

export type ResendVerificationResponse = {
  message: string
  verificationCode?: string | null
  expiresInSeconds?: number
  resendCooldownSeconds?: number
}

export class ApiError extends ApiRequestError {
  constructor(
    message: string,
    status: number,
    errors?: Record<string, string>,
    retryAfterSeconds?: number,
    code?: string,
    email?: string,
    remainingAttempts?: number,
    cooldownSecondsRemaining?: number,
    meta?: ApiErrorMeta,
  ) {
    super(message, status, errors, retryAfterSeconds, code, {
      ...meta,
      email: email ?? meta?.email,
      remainingAttempts: remainingAttempts ?? meta?.remainingAttempts,
      cooldownSecondsRemaining: cooldownSecondsRemaining ?? meta?.cooldownSecondsRemaining,
    })
  }
}

function toAuthApiError(error: ApiRequestError) {
  return new ApiError(
    error.message,
    error.status,
    error.errors,
    error.retryAfterSeconds,
    error.code,
    error.email,
    error.remainingAttempts,
    error.cooldownSecondsRemaining,
    {
      recoveryMode: error.recoveryMode,
      recoveryToken: error.recoveryToken,
      expiresInSeconds: error.expiresInSeconds,
      deletionScheduledAt: error.deletionScheduledAt,
      deletionRequestedAt: error.deletionRequestedAt,
      account: error.account,
    },
  )
}

async function requestAuth(path: string, payload: LoginPayload | RegisterPayload) {
  try {
    return await requestJson<AuthResponse>(
      path,
      {
        auth: false,
        method: 'POST',
        headers: getDeviceHeaders(),
        body: JSON.stringify(payload),
      }
    )
  } catch (error) {
    if (error instanceof ApiRequestError) {
      throw toAuthApiError(error)
    }

    throw error
  }
}

async function requestAuthJson<T>(
  path: string,
  payload:
    | ForgotPasswordPayload
    | ResetPasswordPayload
    | VerifyAccountPayload
    | ResendVerificationPayload,
) {
  try {
    return await requestJson<T>(
      path,
      {
        auth: false,
        method: 'POST',
        headers: getDeviceHeaders(),
        body: JSON.stringify(payload),
      }
    )
  } catch (error) {
    if (error instanceof ApiRequestError) {
      throw toAuthApiError(error)
    }

    throw error
  }
}

export function fetchAuthConfig() {
  return requestJson<AuthConfig>('/auth/config', { auth: false })
}

export function login(payload: LoginPayload) {
  return requestAuth('/auth/login', payload)
}

export function register(payload: RegisterPayload) {
  return requestAuth('/auth/register', payload)
}

export function forgotPassword(payload: ForgotPasswordPayload) {
  return requestAuthJson<ForgotPasswordResponse>('/auth/forgot-password', payload)
}

export function resetPassword(payload: ResetPasswordPayload) {
  return requestAuthJson<ResetPasswordResponse>('/auth/reset-password', payload)
}

export function verifyAccount(payload: VerifyAccountPayload) {
  return requestAuthJson<VerifyAccountResponse>('/auth/verify', payload)
}

export function resendVerification(payload: ResendVerificationPayload) {
  return requestAuthJson<ResendVerificationResponse>('/auth/resend-verification', payload)
}

async function requestAuthenticated(path: string, options: RequestInit = {}) {
  await apiFetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })
}

export function logout() {
  return apiFetch('/auth/logout', {
    auth: false,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Auth-Refresh': '1',
    },
  })
}

export function touchPresence() {
  return requestAuthenticated('/auth/presence', {
    method: 'POST',
  })
}

export function loginWithGoogle(token: string) {
  return requestAuthJson<AuthResponse>('/auth/google', { token } as any)
}

export function loginWithFacebook(token: string) {
  return requestAuthJson<AuthResponse>('/auth/facebook', { token } as any)
}

export function login2FA(payload: { tempToken: string, token: string, rememberLogin?: boolean }) {
  return requestAuthJson<AuthResponse>('/auth/login-2fa', payload as any)
}

export function recoverAccount(payload: { recoveryToken: string }) {
  return requestAuthJson<AuthResponse>('/auth/account/recover', payload as any)
}

export function cancelAccountRecovery(payload: { recoveryToken: string }) {
  return requestAuthJson<{ message: string }>('/auth/account/recovery-cancel', payload as any)
}

export function setup2FA() {
  return requestJson<{success: boolean, secret: string, qrCodeUrl: string}>('/auth/2fa/setup', { auth: true, method: 'POST' })
}

export function verifySetup2FA(payload: { secret?: string, token: string }) {
  return requestJson<{success: boolean, message: string, backupCodes: string[], backupCodesRemaining?: number}>('/auth/2fa/verify-setup', { auth: true, method: 'POST', body: JSON.stringify(payload) })
}

export function disable2FA(payload: { token: string, password?: string }) {
  return requestJson<{success: boolean, message: string}>('/auth/2fa/disable', { auth: true, method: 'POST', body: JSON.stringify(payload) })
}

export function regenerateBackupCodes(payload: { token: string, password?: string }) {
  return requestJson<{success: boolean, message: string, backupCodes: string[], backupCodesRemaining: number}>('/auth/2fa/backup-codes/regenerate', { auth: true, method: 'POST', body: JSON.stringify(payload) })
}

export async function verifyAccountSession(token: string): Promise<AuthUser | null> {
  if (!token) return null
  try {
    const response = await fetch(`${API_BASE_URL}/users/me`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
    if (!response.ok) {
      return null
    }
    const data = await response.json()
    return data.user || null
  } catch {
    return null
  }
}
