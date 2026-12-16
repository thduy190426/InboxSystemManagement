import { apiFetch, ApiRequestError, requestJson, API_BASE_URL } from './apiClient'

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
}

export type AuthResponse = {
  message: string
  user: AuthUser
  wasReactivated?: boolean
  requires2FA?: boolean
  requiresVerification?: boolean
  tempToken?: string
  session?: {
    refreshToken: string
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
  ) {
    super(message, status, errors, retryAfterSeconds, code, {
      email,
      remainingAttempts,
      cooldownSecondsRemaining,
    })
  }
}

async function requestAuth(path: string, payload: LoginPayload | RegisterPayload) {
  try {
    return await requestJson<AuthResponse>(
      path,
      {
        auth: false,
        method: 'POST',
        body: JSON.stringify(payload),
      }
    )
  } catch (error) {
    if (error instanceof ApiRequestError) {
      throw new ApiError(
        error.message,
        error.status,
        error.errors,
        error.retryAfterSeconds,
        error.code,
        error.email,
        error.remainingAttempts,
        error.cooldownSecondsRemaining,
      )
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
        body: JSON.stringify(payload),
      }
    )
  } catch (error) {
    if (error instanceof ApiRequestError) {
      throw new ApiError(
        error.message,
        error.status,
        error.errors,
        error.retryAfterSeconds,
        error.code,
        error.email,
        error.remainingAttempts,
        error.cooldownSecondsRemaining,
      )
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
  return requestAuthenticated('/auth/logout', {
    method: 'POST',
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

export function login2FA(payload: { tempToken: string, token: string }) {
  return requestAuthJson<AuthResponse>('/auth/login-2fa', payload as any)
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
