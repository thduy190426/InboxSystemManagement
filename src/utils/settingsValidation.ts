import type {
  ChangePasswordPayload,
  DeactivateAccountPayload,
  DeleteAccountPayload,
  UserSession,
} from '../services/api/userApi'

export type SessionViewModel = UserSession & {
  viewGroup: 'current' | 'active' | 'history'
  isCollapsible?: boolean
}

export const SETTINGS_SECTION_IDS = [
  'subscription',
  'privacy-activity',
  'device-settings',
  'app-settings',
  'notification-settings',
  'milestone-settings',
  'privacy-profile',
  'blocked-users',
  'password',
  'email-change',
  'oauth-accounts',
  'two-factor',
  'login-activity',
  'sessions',
  'switch-accounts',
  'tutorial-settings',
  'deactivate-account',
  'delete-account',
] as const

export const initialPasswordForm: ChangePasswordPayload = {
  currentPassword: '',
  newPassword: '',
  confirmNewPassword: '',
}

export const initialDeactivateForm: DeactivateAccountPayload = {
  password: '',
  reason: '',
}

export const initialDeleteForm: DeleteAccountPayload = {
  password: '',
  confirmationText: '',
}

export function validatePasswordForm(form: ChangePasswordPayload, t: any, requireCurrentPassword = true) {
  const errors: Partial<Record<keyof ChangePasswordPayload, string>> = {}
  const requirements = [
    form.newPassword.length >= 8 || t('reqMin8'),
    form.newPassword.length <= 72 || t('reqMax72'),
    !/\s/.test(form.newPassword) || t('reqNoSpace'),
    /[a-z]/.test(form.newPassword) || t('reqLower'),
    /[A-Z]/.test(form.newPassword) || t('reqUpper'),
    /[0-9]/.test(form.newPassword) || t('reqDigit'),
    /[^A-Za-z0-9]/.test(form.newPassword) || t('reqSpecial'),
  ].filter((r): r is string => typeof r === 'string')

  if (requireCurrentPassword && !form.currentPassword) errors.currentPassword = t('errCurrentPwd')
  if (!form.newPassword) {
    errors.newPassword = t('errNewPwd')
  } else if (requirements.length) {
    errors.newPassword = t('errNewPwdReq', { requirements: requirements.join(', ') })
  } else if (form.currentPassword && form.currentPassword === form.newPassword) {
    errors.newPassword = t('errPwdDiff')
  }
  if (!form.confirmNewPassword) {
    errors.confirmNewPassword = t('errConfirmPwd')
  } else if (form.newPassword && form.confirmNewPassword !== form.newPassword) {
    errors.confirmNewPassword = t('errConfirmMismatch')
  }
  return errors
}

export function validateDeactivateForm(form: DeactivateAccountPayload, t: any, requirePassword = true) {
  const errors: Partial<Record<keyof DeactivateAccountPayload, string>> = {}
  if (requirePassword && !form.password) errors.password = t('errDeactivatePwd')
  return errors
}

export function validateDeleteForm(form: DeleteAccountPayload, t: any, requirePassword = true) {
  const errors: Partial<Record<keyof DeleteAccountPayload, string>> = {}
  if (requirePassword && !form.password) errors.password = t('errDeletePwd')
  const normalized = form.confirmationText.trim().toUpperCase()
  const expected = String(t('deleteConfirmText') || '').trim().toUpperCase()
  if (normalized !== expected && normalized !== 'XOA TAI KHOAN' && normalized !== 'DELETE ACCOUNT')
    errors.confirmationText = t('errDeleteConfirm')
  return errors
}
