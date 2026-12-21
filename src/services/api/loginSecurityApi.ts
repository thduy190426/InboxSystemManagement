import { requestJson } from './apiClient'
import i18n from '../../i18n'

export type LoginActivityOutcome = 'success' | 'failed_password' | 'failed_2fa' | 'blocked'
export type LoginActivitySeverity = 'info' | 'warning' | 'high' | 'critical'
export type LoginActivityResolutionStatus = 'none' | 'pending' | 'confirmed' | 'rejected' | 'acknowledged'
export type LoginActivityFilter = 'all' | 'anomalies' | 'pending'
export type SecurityReauthMethod = 'password' | 'totp' | 'email_otp'

export type LoginActivityReason =
  | 'new_device'
  | 'new_location'
  | 'failed_threshold'
  | 'two_factor_failed'
  | 'success_after_failures'
  | 'high_success_frequency'

export type LoginActivityEvent = {
  id: string
  sessionId: string | null
  sessionRevoked: boolean
  isCurrentSession: boolean
  authMethod: 'password' | 'google' | 'facebook' | '2fa' | 'recovery'
  outcome: LoginActivityOutcome
  isAnomaly: boolean
  severity: LoginActivitySeverity
  reasons: LoginActivityReason[]
  attemptCount: number
  windowStartedAt: string | null
  windowEndedAt: string | null
  deviceName: string | null
  browserName: string | null
  osName: string | null
  ipAddress: string | null
  geoCountry: string | null
  geoRegion: string | null
  geoCity: string | null
  geoSource: string | null
  locationLabel: string | null
  resolutionStatus: LoginActivityResolutionStatus
  resolvedAt: string | null
  rememberDevice: boolean
  createdAt: string
}

export type LoginActivitySummary = {
  pendingCount: number
  trustedDevicesCount: number
  twoFactorEnabled: boolean
  hasPassword: boolean
  emailVerified: boolean
  verificationMethods: SecurityReauthMethod[]
}

export type LoginActivityResponse = {
  events: LoginActivityEvent[]
  hasMore: boolean
  summary: LoginActivitySummary
}

export type TrustedDevice = {
  id: string
  deviceLabel: string
  browserName: string | null
  osName: string | null
  lastIpAddress: string | null
  locationLabel: string | null
  lastSeenAt: string
  confirmedAt: string
}

export type ReauthProof = {
  method: SecurityReauthMethod
  value: string
}

export type LoginActivityActionResponse = {
  message: string
  event: LoginActivityEvent
  twoFactorPreserved?: boolean
  revokedSessionId?: string | null
  revokedCurrentSession?: boolean
  guidance?: {
    keepValidSessions?: boolean
    shouldChangePassword?: boolean
    shouldReviewSessions?: boolean
    shouldEnable2FA?: boolean
    recoveryPath?: string
  }
}

export function fetchLoginActivity(params: { limit?: number; offset?: number; filter?: LoginActivityFilter } = {}) {
  const qs = new URLSearchParams()
  if (params.limit) qs.set('limit', String(params.limit))
  if (params.offset) qs.set('offset', String(params.offset))
  if (params.filter) qs.set('filter', params.filter)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return requestJson<LoginActivityResponse>(
    `/users/me/security/login-activity${suffix}`,
    {},
    i18n.t('api.error', { defaultValue: 'Không thể tải hoạt động đăng nhập!' }),
  )
}

export function fetchTrustedDevices() {
  return requestJson<{ devices: TrustedDevice[] }>(
    '/users/me/security/trusted-devices',
    {},
    i18n.t('api.error', { defaultValue: 'Không thể tải danh sách thiết bị tin cậy!' }),
  )
}

export function revokeTrustedDevice(deviceId: string) {
  return requestJson<{ message: string }>(
    `/users/me/security/trusted-devices/${encodeURIComponent(deviceId)}`,
    { method: 'DELETE' },
    i18n.t('api.error', { defaultValue: 'Không thể bỏ ghi nhớ thiết bị tin cậy!' }),
  )
}

export function requestSecurityReauthOtp() {
  return requestJson<{
    message: string
    devCode?: string | null
    expiresInSeconds: number
    resendCooldownSeconds: number
  }>(
    '/users/me/security/login-activity/reauth-challenge',
    { method: 'POST' },
    i18n.t('api.error', { defaultValue: 'Không thể gửi mã xác minh!' }),
  )
}

export function confirmLoginActivity(
  eventId: string,
  payload: { rememberDevice: boolean; verification: ReauthProof },
) {
  return requestJson<LoginActivityActionResponse>(
    `/users/me/security/login-activity/${encodeURIComponent(eventId)}/confirm`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    i18n.t('api.error', { defaultValue: 'Không thể xác nhận hoạt động đăng nhập!' }),
  )
}

export function rejectLoginActivity(
  eventId: string,
  payload: { verification: ReauthProof },
) {
  return requestJson<LoginActivityActionResponse>(
    `/users/me/security/login-activity/${encodeURIComponent(eventId)}/reject`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    i18n.t('api.error', { defaultValue: 'Không thể thu hồi phiên đăng nhập lạ!' }),
  )
}

export function acknowledgeLoginActivity(eventId: string) {
  return requestJson<LoginActivityActionResponse>(
    `/users/me/security/login-activity/${encodeURIComponent(eventId)}/acknowledge`,
    { method: 'POST' },
    i18n.t('api.error', { defaultValue: 'Không thể đánh dấu đã xem sự kiện!' }),
  )
}
