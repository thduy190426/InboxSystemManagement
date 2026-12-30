import type { AuthUser } from './authApi'
import { apiFetch, requestJson } from './apiClient'
import i18n from '../../i18n'
import { localizeServerMessage } from '../../utils/localizeServerMessage'

type AvatarResponse = {
  message: string
  user: AuthUser
}

type ProfileResponse = {
  message?: string
  user: AuthUser
}

export type UserSession = {
  id: string
  deviceName: string | null
  ipAddress: string | null
  userAgent: string | null
  isCurrent: boolean
  expiresAt: string
  revokedAt: string | null
  createdAt: string
  updatedAt: string
}

type SessionsResponse = {
  sessions: UserSession[]
}

export type ProfilePayload = {
  displayName: string
  handle: string
  phone: string
  gender: string
  address: string
  birthDate: string
  bio: string
  statusMessage: string
  statusEmoji?: string
  statusDuration?: string
}

export type ChangePasswordPayload = {
  currentPassword?: string
  newPassword: string
  confirmNewPassword: string
}

export type DeactivateAccountPayload = {
  password?: string
  reason?: string
}

export type DeleteAccountPayload = {
  password?: string
  confirmationText: string
  reason?: string
}

export type DeleteAccountResponse = {
  message: string
  deletionScheduledAt?: string | null
  deletionRequestedAt?: string | null
  graceDays?: number
  alreadyScheduled?: boolean
}

export type PrivacyPayload = {
  showActivityStatus?: boolean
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
}

async function requestProfile(path: string, options: RequestInit = {}) {
  return requestJson<ProfileResponse>(path, options, i18n.t('api.error', { defaultValue: 'Không thể xử lý hồ sơ người dùng' }))
}

export function hasAuthUserProfileChanged(prev: AuthUser | null | undefined, next: AuthUser): boolean {
  if (!prev) return true
  return (
    (prev.coverUrl ?? null) !== (next.coverUrl ?? null) ||
    (prev.avatarUrl ?? null) !== (next.avatarUrl ?? null) ||
    (prev.bio ?? null) !== (next.bio ?? null) ||
    (prev.statusMessage ?? null) !== (next.statusMessage ?? null) ||
    (prev.statusEmoji ?? null) !== (next.statusEmoji ?? null) ||
    (prev.statusExpiresAt ?? null) !== (next.statusExpiresAt ?? null) ||
    (prev.displayName ?? null) !== (next.displayName ?? null) ||
    (prev.planTier ?? 'free') !== (next.planTier ?? 'free') ||
    (prev.effectivePlanTier ?? prev.planTier ?? 'free') !== (next.effectivePlanTier ?? next.planTier ?? 'free') ||
    Boolean(prev.isVerifiedBadge) !== Boolean(next.isVerifiedBadge) ||
    prev.fullName !== next.fullName ||
    prev.updatedAt !== next.updatedAt
  )
}

export function fetchProfile() {
  return requestProfile('/users/me')
}

export function updateProfile(payload: ProfilePayload) {
  return requestProfile('/users/me', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function changePassword(payload: ChangePasswordPayload) {
  return requestJson<{ message: string; user?: AuthUser }>(
    '/users/me/password',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    i18n.t('api.error', { defaultValue: 'Không thể đổi mật khẩu' }),
  )
}

export function updatePrivacy(payload: PrivacyPayload) {
  return requestProfile('/users/me/privacy', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function fetchSessions() {
  return requestJson<SessionsResponse>(
    '/users/me/sessions',
    {},
    i18n.t('api.error', { defaultValue: 'Không thể tải danh sách phiên đăng nhập' }),
  )
}

export function revokeSession(sessionId: string) {
  return requestJson<{ message: string; revokedCurrentSession: boolean }>(
    `/users/me/sessions/${sessionId}`,
    {
      method: 'DELETE',
    },
    i18n.t('api.error', { defaultValue: 'Không thể thu hồi phiên đăng nhập' }),
  )
}

export function revokeOtherSessions() {
  return requestJson<{ message: string; revokedCount: number }>(
    '/users/me/sessions/others',
    {
      method: 'DELETE',
    },
    i18n.t('api.error', { defaultValue: 'Không thể đăng xuất khỏi thiết bị khác' }),
  )
}

export function deactivateAccount(payload: DeactivateAccountPayload) {
  return requestJson<{ message: string }>(
    '/users/me/deactivate',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    i18n.t('api.error', { defaultValue: 'Không thể vô hiệu hoá tài khoản' }),
  )
}

export function deleteAccount(payload: DeleteAccountPayload) {
  return requestJson<DeleteAccountResponse>(
    '/users/me',
    {
      method: 'DELETE',
      body: JSON.stringify(payload),
    },
    i18n.t('api.error', { defaultValue: 'Không thể xoá tài khoản' }),
  )
}

export function fetchPublicProfile(userId: string, options: { signal?: AbortSignal } = {}) {
  return requestJson<{ user: AuthUser & Record<string, any> }>(
    `/users/${encodeURIComponent(userId)}`,
    { signal: options.signal },
    i18n.t('api.error', { defaultValue: 'Không thể tải trang cá nhân' }),
  )
}

export function blockUserById(userId: string) {
  return requestJson<{ message: string; friendshipStatus: string }>(
    `/users/${encodeURIComponent(userId)}/block`,
    { method: 'POST' },
    i18n.t('api.error', { defaultValue: 'Không thể chặn người dùng' }),
  )
}

export function unblockUserById(userId: string) {
  return requestJson<{ message: string; friendshipStatus: string }>(
    `/users/${encodeURIComponent(userId)}/block`,
    { method: 'DELETE' },
    i18n.t('api.error', { defaultValue: 'Không thể bỏ chặn người dùng' }),
  )
}

export function reportUser(userId: string, payload: { reason: string; notes?: string }) {
  return requestJson<{ message: string }>(
    `/users/${encodeURIComponent(userId)}/report`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    i18n.t('api.error', { defaultValue: 'Không thể gửi báo cáo người dùng' }),
  )
}

export async function uploadCover(file: File) {
  const formData = new FormData()
  formData.append('cover', file)

  const response = await apiFetch('/users/me/cover', {
    method: 'PATCH',
    body: formData,
  })

  const body = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(localizeServerMessage(body.message) || i18n.t('api.error', { defaultValue: 'Không thể cập nhật ảnh bìa' }))
  }

  return body as AvatarResponse & { coverUrl: string }
}

export async function uploadAvatar(file: File) {
  const formData = new FormData()
  formData.append('avatar', file)

  const response = await apiFetch('/users/me/avatar', {
    method: 'PATCH',
    body: formData,
  })

  const body = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(localizeServerMessage(body.message) || i18n.t('api.error', { defaultValue: 'Không thể cập nhật ảnh đại diện' }))
  }

  return body as AvatarResponse
}

export async function downloadMyDataExport(): Promise<void> {
  const response = await apiFetch('/users/me/export', { method: 'GET' })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(
      localizeServerMessage(body.message) ||
        i18n.t('settings:exportMyDataError', { defaultValue: 'Không thể xuất dữ liệu tài khoản' }),
    )
  }
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'tduyymessage-data-export.json'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function requestEmailChange(
  email: string,
  stepUp: { currentPassword?: string; totpToken?: string } = {},
) {
  return requestJson<{ message: string; channel: 'email'; expiresAt: string }>(
    '/users/me/email/request-change',
    { method: 'POST', body: JSON.stringify({ email, ...stepUp }) },
    i18n.t('api.error', { defaultValue: 'Không thể gửi mã xác minh email' }),
  )
}

export function confirmEmailChange(code: string) {
  return requestJson<{ message: string; channel: 'email'; value: string }>(
    '/users/me/email/confirm-change',
    { method: 'POST', body: JSON.stringify({ code }) },
    i18n.t('api.error', { defaultValue: 'Không thể xác minh email mới' }),
  )
}

export function requestPhoneChange(phone: string) {
  return requestJson<{ message: string; channel: 'phone'; expiresAt: string }>(
    '/users/me/phone/request-change',
    { method: 'POST', body: JSON.stringify({ phone }) },
    i18n.t('api.error', { defaultValue: 'Không thể gửi mã xác minh số điện thoại' }),
  )
}

export function confirmPhoneChange(code: string) {
  return requestJson<{ message: string; channel: 'phone'; value: string }>(
    '/users/me/phone/confirm-change',
    { method: 'POST', body: JSON.stringify({ code }) },
    i18n.t('api.error', { defaultValue: 'Không thể xác minh số điện thoại mới' }),
  )
}

export function listMyOauthAccounts() {
  return requestJson<{
    hasPassword: boolean
    accounts: Array<{ provider: 'google' | 'facebook'; email: string | null; linkedAt: string }>
  }>('/users/me/oauth-accounts', {}, i18n.t('api.error', { defaultValue: 'Không thể tải tài khoản liên kết' }))
}

export function unlinkMyOauthAccount(provider: 'google' | 'facebook') {
  return requestJson<{ message: string; provider: string }>(
    `/users/me/oauth-accounts/${encodeURIComponent(provider)}`,
    { method: 'DELETE' },
    i18n.t('api.error', { defaultValue: 'Không thể hủy liên kết tài khoản' }),
  )
}
