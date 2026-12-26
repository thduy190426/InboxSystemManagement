export type AdminConfigNumericFieldKey =
  | 'linkPreviewTimeoutMs'
  | 'linkPreviewCacheTtlHours'
  | 'accountDeletionGraceDays'
  | 'loginAlertFailedThreshold'
  | 'loginAlertFailedWindowMinutes'
  | 'loginAlertFailedCoalesceMinutes'
  | 'loginAlertTwoFactorCoalesceMinutes'
  | 'loginAlertSuccessAfterFailureWindowMinutes'
  | 'loginAlertSuccessThreshold'
  | 'loginAlertSuccessWindowMinutes'
  | 'loginAlertDeliveryMaxAttempts'

export type AdminConfigGroup = 'platform' | 'security'

export type AdminConfigNumericFieldSpec = {
  key: AdminConfigNumericFieldKey
  group: AdminConfigGroup
  labelKey: string
  defaultLabel: string
  unitKey: string
  defaultUnit: string
  min: number
  max: number
  step?: number
}

export type AdminConfigFormValues = {
  maintenanceMessage: string
  linkPreviewEnabled: boolean
  linkPreviewTimeoutMs: string
  linkPreviewCacheTtlHours: string
  accountDeletionGraceDays: string
  loginAlertFailedThreshold: string
  loginAlertFailedWindowMinutes: string
  loginAlertFailedCoalesceMinutes: string
  loginAlertTwoFactorCoalesceMinutes: string
  loginAlertSuccessAfterFailureWindowMinutes: string
  loginAlertSuccessThreshold: string
  loginAlertSuccessWindowMinutes: string
  loginAlertDeliveryMaxAttempts: string
}

export const MAINTENANCE_MESSAGE_MAX_LENGTH = 240

export const PLATFORM_NUMERIC_FIELDS: readonly AdminConfigNumericFieldSpec[] = [
  {
    key: 'linkPreviewTimeoutMs',
    group: 'platform',
    labelKey: 'linkPreviewTimeoutLabel',
    defaultLabel: 'Timeout tải preview (ms)',
    unitKey: 'settingsUnitMs',
    defaultUnit: 'ms',
    min: 1000,
    max: 15000,
    step: 500,
  },
  {
    key: 'linkPreviewCacheTtlHours',
    group: 'platform',
    labelKey: 'linkPreviewCacheLabel',
    defaultLabel: 'Thời gian cache preview (giờ)',
    unitKey: 'settingsUnitHours',
    defaultUnit: 'giờ',
    min: 1,
    max: 168,
  },
  {
    key: 'accountDeletionGraceDays',
    group: 'platform',
    labelKey: 'accountDeletionGraceLabel',
    defaultLabel: 'Thời gian chờ xóa tài khoản (ngày)',
    unitKey: 'settingsUnitDays',
    defaultUnit: 'ngày',
    min: 1,
    max: 90,
  },
]

export const SECURITY_NUMERIC_FIELDS: readonly AdminConfigNumericFieldSpec[] = [
  {
    key: 'loginAlertFailedThreshold',
    group: 'security',
    labelKey: 'loginAlertFailedThresholdLabel',
    defaultLabel: 'Ngưỡng đăng nhập sai (lần)',
    unitKey: 'settingsUnitAttempts',
    defaultUnit: 'lần',
    min: 1,
    max: 100,
  },
  {
    key: 'loginAlertFailedWindowMinutes',
    group: 'security',
    labelKey: 'loginAlertFailedWindowLabel',
    defaultLabel: 'Cửa sổ đếm sai (phút)',
    unitKey: 'settingsUnitMinutes',
    defaultUnit: 'phút',
    min: 1,
    max: 1440,
  },
  {
    key: 'loginAlertFailedCoalesceMinutes',
    group: 'security',
    labelKey: 'loginAlertFailedCoalesceLabel',
    defaultLabel: 'Gộp cảnh báo sai (phút)',
    unitKey: 'settingsUnitMinutes',
    defaultUnit: 'phút',
    min: 1,
    max: 1440,
  },
  {
    key: 'loginAlertTwoFactorCoalesceMinutes',
    group: 'security',
    labelKey: 'loginAlertTwoFactorCoalesceLabel',
    defaultLabel: 'Gộp cảnh báo lỗi 2FA (phút)',
    unitKey: 'settingsUnitMinutes',
    defaultUnit: 'phút',
    min: 1,
    max: 1440,
  },
  {
    key: 'loginAlertSuccessAfterFailureWindowMinutes',
    group: 'security',
    labelKey: 'loginAlertSuccessAfterFailLabel',
    defaultLabel: 'Cửa sổ thành công sau sai (phút)',
    unitKey: 'settingsUnitMinutes',
    defaultUnit: 'phút',
    min: 1,
    max: 1440,
  },
  {
    key: 'loginAlertSuccessThreshold',
    group: 'security',
    labelKey: 'loginAlertSuccessThresholdLabel',
    defaultLabel: 'Ngưỡng đăng nhập thành công (lần)',
    unitKey: 'settingsUnitAttempts',
    defaultUnit: 'lần',
    min: 1,
    max: 100,
  },
  {
    key: 'loginAlertSuccessWindowMinutes',
    group: 'security',
    labelKey: 'loginAlertSuccessWindowLabel',
    defaultLabel: 'Cửa sổ đếm thành công (phút)',
    unitKey: 'settingsUnitMinutes',
    defaultUnit: 'phút',
    min: 1,
    max: 1440,
  },
  {
    key: 'loginAlertDeliveryMaxAttempts',
    group: 'security',
    labelKey: 'loginAlertDeliveryRetriesLabel',
    defaultLabel: 'Số lần thử gửi cảnh báo tối đa',
    unitKey: 'settingsUnitAttempts',
    defaultUnit: 'lần',
    min: 1,
    max: 10,
  },
]

const CONTROL_CHAR_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

export type AdminConfigFieldError =
  | { code: 'required' }
  | { code: 'not_integer'; min: number; max: number }
  | { code: 'out_of_range'; min: number; max: number }
  | { code: 'max_length'; max: number }
  | { code: 'invalid_chars' }

export function validateAdminConfigNumericValue(
  raw: string,
  min: number,
  max: number,
): AdminConfigFieldError | null {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) {
    return { code: 'required' }
  }
  if (!/^\d+$/.test(trimmed)) {
    return { code: 'not_integer', min, max }
  }
  const num = Number(trimmed)
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    return { code: 'out_of_range', min, max }
  }
  return null
}

export function validateMaintenanceMessage(raw: string): AdminConfigFieldError | null {
  const value = String(raw ?? '')
  if (CONTROL_CHAR_RE.test(value)) {
    return { code: 'invalid_chars' }
  }
  if (value.trim().length > MAINTENANCE_MESSAGE_MAX_LENGTH) {
    return { code: 'max_length', max: MAINTENANCE_MESSAGE_MAX_LENGTH }
  }
  return null
}

export function validateAdminConfigGroup(
  group: AdminConfigGroup,
  form: AdminConfigFormValues,
): Partial<Record<keyof AdminConfigFormValues, AdminConfigFieldError>> {
  const errors: Partial<Record<keyof AdminConfigFormValues, AdminConfigFieldError>> = {}

  if (group === 'platform') {
    const msgError = validateMaintenanceMessage(form.maintenanceMessage)
    if (msgError) {
      errors.maintenanceMessage = msgError
    }
    for (const spec of PLATFORM_NUMERIC_FIELDS) {
      const err = validateAdminConfigNumericValue(form[spec.key], spec.min, spec.max)
      if (err) {
        errors[spec.key] = err
      }
    }
    return errors
  }

  for (const spec of SECURITY_NUMERIC_FIELDS) {
    const err = validateAdminConfigNumericValue(form[spec.key], spec.min, spec.max)
    if (err) {
      errors[spec.key] = err
    }
  }
  return errors
}

export function isAdminConfigGroupDirty(
  group: AdminConfigGroup,
  form: AdminConfigFormValues,
  initial: AdminConfigFormValues,
): boolean {
  if (group === 'platform') {
    if (form.maintenanceMessage !== initial.maintenanceMessage) return true
    if (form.linkPreviewEnabled !== initial.linkPreviewEnabled) return true
    return PLATFORM_NUMERIC_FIELDS.some((spec) => form[spec.key] !== initial[spec.key])
  }
  return SECURITY_NUMERIC_FIELDS.some((spec) => form[spec.key] !== initial[spec.key])
}
