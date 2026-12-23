import { useEffect, useMemo, useState } from 'react'
import {
  Link2,
  Loader2,
  RotateCcw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AdminPlatformSystemSettings } from '../../../services/api/adminApi'

export const DEFAULT_ADMIN_SYSTEM_SETTINGS: AdminPlatformSystemSettings = {
  maintenanceMode: false,
  maintenanceMessage: '',
  allowRegistration: true,
  autoModeration: true,
  linkPreviewEnabled: true,
  linkPreviewTimeoutMs: 5000,
  linkPreviewCacheTtlHours: 24,
  accountDeletionGraceDays: 30,
  loginAlertFailedThreshold: 5,
  loginAlertFailedWindowMinutes: 10,
  loginAlertFailedCoalesceMinutes: 15,
  loginAlertTwoFactorCoalesceMinutes: 15,
  loginAlertSuccessAfterFailureWindowMinutes: 10,
  loginAlertSuccessThreshold: 5,
  loginAlertSuccessWindowMinutes: 10,
  loginAlertDeliveryMaxAttempts: 3,
}

type NumericFieldKey =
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

type FormValues = {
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

type NumericFieldSpec = {
  key: NumericFieldKey
  labelKey: string
  defaultLabel: string
  min: number
  max: number
  step?: number
}

const PLATFORM_NUMERIC_FIELDS: readonly NumericFieldSpec[] = [
  {
    key: 'linkPreviewTimeoutMs',
    labelKey: 'linkPreviewTimeoutLabel',
    defaultLabel: 'Timeout tải preview (ms)',
    min: 1000,
    max: 15000,
    step: 500,
  },
  {
    key: 'linkPreviewCacheTtlHours',
    labelKey: 'linkPreviewCacheLabel',
    defaultLabel: 'Thời gian cache preview (giờ)',
    min: 1,
    max: 168,
  },
  {
    key: 'accountDeletionGraceDays',
    labelKey: 'accountDeletionGraceLabel',
    defaultLabel: 'Thời gian chờ xóa tài khoản (ngày)',
    min: 1,
    max: 90,
  },
]

const SECURITY_NUMERIC_FIELDS: readonly NumericFieldSpec[] = [
  {
    key: 'loginAlertFailedThreshold',
    labelKey: 'loginAlertFailedThresholdLabel',
    defaultLabel: 'Ngưỡng đăng nhập sai (lần)',
    min: 1,
    max: 100,
  },
  {
    key: 'loginAlertFailedWindowMinutes',
    labelKey: 'loginAlertFailedWindowLabel',
    defaultLabel: 'Cửa sổ đếm sai (phút)',
    min: 1,
    max: 1440,
  },
  {
    key: 'loginAlertFailedCoalesceMinutes',
    labelKey: 'loginAlertFailedCoalesceLabel',
    defaultLabel: 'Gộp cảnh báo sai (phút)',
    min: 1,
    max: 1440,
  },
  {
    key: 'loginAlertTwoFactorCoalesceMinutes',
    labelKey: 'loginAlertTwoFactorCoalesceLabel',
    defaultLabel: 'Gộp cảnh báo lỗi 2FA (phút)',
    min: 1,
    max: 1440,
  },
  {
    key: 'loginAlertSuccessAfterFailureWindowMinutes',
    labelKey: 'loginAlertSuccessAfterFailLabel',
    defaultLabel: 'Cửa sổ thành công sau sai (phút)',
    min: 1,
    max: 1440,
  },
  {
    key: 'loginAlertSuccessThreshold',
    labelKey: 'loginAlertSuccessThresholdLabel',
    defaultLabel: 'Ngưỡng đăng nhập thành công (lần)',
    min: 1,
    max: 100,
  },
  {
    key: 'loginAlertSuccessWindowMinutes',
    labelKey: 'loginAlertSuccessWindowLabel',
    defaultLabel: 'Cửa sổ đếm thành công (phút)',
    min: 1,
    max: 1440,
  },
  {
    key: 'loginAlertDeliveryMaxAttempts',
    labelKey: 'loginAlertDeliveryRetriesLabel',
    defaultLabel: 'Số lần thử gửi cảnh báo tối đa',
    min: 1,
    max: 10,
  },
]

function toFormValues(settings: AdminPlatformSystemSettings): FormValues {
  return {
    maintenanceMessage: settings.maintenanceMessage || '',
    linkPreviewEnabled: Boolean(settings.linkPreviewEnabled),
    linkPreviewTimeoutMs: String(settings.linkPreviewTimeoutMs),
    linkPreviewCacheTtlHours: String(settings.linkPreviewCacheTtlHours),
    accountDeletionGraceDays: String(settings.accountDeletionGraceDays),
    loginAlertFailedThreshold: String(settings.loginAlertFailedThreshold),
    loginAlertFailedWindowMinutes: String(settings.loginAlertFailedWindowMinutes),
    loginAlertFailedCoalesceMinutes: String(settings.loginAlertFailedCoalesceMinutes),
    loginAlertTwoFactorCoalesceMinutes: String(settings.loginAlertTwoFactorCoalesceMinutes),
    loginAlertSuccessAfterFailureWindowMinutes: String(settings.loginAlertSuccessAfterFailureWindowMinutes),
    loginAlertSuccessThreshold: String(settings.loginAlertSuccessThreshold),
    loginAlertSuccessWindowMinutes: String(settings.loginAlertSuccessWindowMinutes),
    loginAlertDeliveryMaxAttempts: String(settings.loginAlertDeliveryMaxAttempts),
  }
}

function parseIntInRange(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const num = Number(trimmed)
  if (!Number.isInteger(num) || num < min || num > max) return null
  return num
}

type AdminSystemConfigPanelProps = {
  settings: AdminPlatformSystemSettings
  isSaving: boolean
  onSave: (partial: Partial<AdminPlatformSystemSettings>) => Promise<void>
  onNotify?: (text: string, tone?: 'info' | 'error') => void
}

export function AdminSystemConfigPanel({
  settings,
  isSaving,
  onSave,
  onNotify,
}: AdminSystemConfigPanelProps) {
  const { t } = useTranslation('admin')
  const [form, setForm] = useState<FormValues>(() => toFormValues(settings))
  const [initialForm, setInitialForm] = useState<FormValues>(() => toFormValues(settings))

  useEffect(() => {
    const next = toFormValues(settings)
    setForm(next)
    setInitialForm(next)
  }, [settings])

  const fieldErrors = useMemo(() => {
    const errors: Partial<Record<keyof FormValues, string>> = {}
    if (form.maintenanceMessage.trim().length > 240) {
      errors.maintenanceMessage = t('settingsMaxLenError', {
        max: 240,
        defaultValue: 'Không được vượt quá 240 ký tự.',
      })
    }
    for (const spec of [...PLATFORM_NUMERIC_FIELDS, ...SECURITY_NUMERIC_FIELDS]) {
      if (parseIntInRange(form[spec.key], spec.min, spec.max) === null) {
        errors[spec.key] = t('settingsRangeError', {
          min: spec.min,
          max: spec.max,
          defaultValue: `Vui lòng nhập số nguyên từ ${spec.min} đến ${spec.max}.`,
        })
      }
    }
    return errors
  }, [form, t])

  const hasErrors = Object.keys(fieldErrors).length > 0
  const isDirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(initialForm), [form, initialForm])
  const canSave = isDirty && !hasErrors && !isSaving

  const defaultValuesForm = useMemo(() => toFormValues(DEFAULT_ADMIN_SYSTEM_SETTINGS), [])
  const isAlreadyDefault = useMemo(
    () => JSON.stringify(form) === JSON.stringify(defaultValuesForm),
    [form, defaultValuesForm],
  )

  const handleLoadDefaults = () => {
    setForm(defaultValuesForm)
    onNotify?.(
      t('settingsDefaultsLoaded', {
        defaultValue: 'Đã nạp giá trị mặc định vào biểu mẫu. Nhấn Lưu cấu hình để áp dụng.',
      }),
      'info',
    )
  }

  const handleRevert = () => {
    setForm(initialForm)
  }

  const handleSubmit = async () => {
    if (!canSave) return
    await onSave({
      maintenanceMessage: form.maintenanceMessage.trim(),
      linkPreviewEnabled: form.linkPreviewEnabled,
      linkPreviewTimeoutMs: Number(form.linkPreviewTimeoutMs.trim()),
      linkPreviewCacheTtlHours: Number(form.linkPreviewCacheTtlHours.trim()),
      accountDeletionGraceDays: Number(form.accountDeletionGraceDays.trim()),
      loginAlertFailedThreshold: Number(form.loginAlertFailedThreshold.trim()),
      loginAlertFailedWindowMinutes: Number(form.loginAlertFailedWindowMinutes.trim()),
      loginAlertFailedCoalesceMinutes: Number(form.loginAlertFailedCoalesceMinutes.trim()),
      loginAlertTwoFactorCoalesceMinutes: Number(form.loginAlertTwoFactorCoalesceMinutes.trim()),
      loginAlertSuccessAfterFailureWindowMinutes: Number(
        form.loginAlertSuccessAfterFailureWindowMinutes.trim(),
      ),
      loginAlertSuccessThreshold: Number(form.loginAlertSuccessThreshold.trim()),
      loginAlertSuccessWindowMinutes: Number(form.loginAlertSuccessWindowMinutes.trim()),
      loginAlertDeliveryMaxAttempts: Number(form.loginAlertDeliveryMaxAttempts.trim()),
    })
  }

  const renderNumericField = (spec: NumericFieldSpec) => {
    const error = fieldErrors[spec.key]
    return (
      <label key={spec.key} className="admin-config-field">
        <span className="admin-config-field__label">
          <span>{t(spec.labelKey, { defaultValue: spec.defaultLabel })}</span>
          <small className="admin-config-field__hint">
            {t('settingsRangeHint', {
              min: spec.min,
              max: spec.max,
              defaultValue: `Phạm vi: ${spec.min} – ${spec.max}`,
            })}
          </small>
        </span>
        <input
          type="number"
          min={spec.min}
          max={spec.max}
          step={spec.step ?? 1}
          value={form[spec.key]}
          disabled={isSaving}
          aria-invalid={Boolean(error)}
          onChange={(event) => setForm((prev) => ({ ...prev, [spec.key]: event.target.value }))}
        />
        {error ? <small className="admin-config-field__error">{error}</small> : null}
      </label>
    )
  }

  return (
    <div className="admin-advanced-settings">
      <div className="admin-advanced-settings__header">
        <div>
          <h3>
            <SlidersHorizontal size={16} />
            <span>
              {t('advancedSettingsTitle', {
                defaultValue: 'Thông số & cấu hình mặc định hệ thống',
              })}
            </span>
          </h3>
          <p>
            {t('advancedSettingsSubtitle', {
              defaultValue:
                'Điều chỉnh thông báo bảo trì, xem trước liên kết, vòng đời tài khoản và ngưỡng cảnh báo bảo mật',
            })}
          </p>
        </div>
      </div>

      <div className="admin-config-groups">
        <section className="admin-config-group">
          <h4 className="admin-config-group__title">
            <Link2 size={15} />
            <span>{t('settingsGroupPlatform', { defaultValue: 'Bảo trì & tiện ích' })}</span>
          </h4>

          <label className="admin-config-field admin-config-field--full">
            <span className="admin-config-field__label">
              <span>{t('maintenanceMessageLabel', { defaultValue: 'Thông báo bảo trì' })}</span>
              <small className="admin-config-field__hint">
                {form.maintenanceMessage.trim().length} / 240
              </small>
            </span>
            <textarea
              rows={2}
              maxLength={240}
              value={form.maintenanceMessage}
              disabled={isSaving}
              aria-invalid={Boolean(fieldErrors.maintenanceMessage)}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, maintenanceMessage: event.target.value }))
              }
              placeholder={t('maintenanceMessagePlaceholder', {
                defaultValue: 'Hệ thống đang bảo trì. Vui lòng quay lại sau! (tối đa 240 ký tự)',
              })}
            />
            {fieldErrors.maintenanceMessage ? (
              <small className="admin-config-field__error">{fieldErrors.maintenanceMessage}</small>
            ) : null}
          </label>

          <label className="admin-config-toggle-row">
            <div className="setting-info">
              <h4>
                {t('linkPreviewEnabledLabel', {
                  defaultValue: 'Bật xem trước liên kết (Link Preview)',
                })}
              </h4>
              <p>
                {t('linkPreviewEnabledDesc', {
                  defaultValue: 'Tự động tải metadata Open Graph / oEmbed cho URL trong chat',
                })}
              </p>
            </div>
            <div className="sp-toggle-switch">
              <input
                type="checkbox"
                checked={form.linkPreviewEnabled}
                disabled={isSaving}
                aria-label={t('linkPreviewEnabledLabel', {
                  defaultValue: 'Bật xem trước liên kết (Link Preview)',
                })}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, linkPreviewEnabled: event.target.checked }))
                }
              />
              <div className="sp-toggle-track">
                <div className="sp-toggle-thumb" />
              </div>
            </div>
          </label>

          <div className="admin-config-grid">
            {PLATFORM_NUMERIC_FIELDS.map(renderNumericField)}
          </div>
        </section>

        <section className="admin-config-group">
          <h4 className="admin-config-group__title">
            <ShieldAlert size={15} />
            <span>
              {t('settingsGroupSecurity', { defaultValue: 'Cảnh báo đăng nhập bất thường' })}
            </span>
          </h4>
          <div className="admin-config-grid admin-config-grid--2">
            {SECURITY_NUMERIC_FIELDS.map(renderNumericField)}
          </div>
        </section>
      </div>

      <div className="admin-config-actions">
        <div className="admin-config-actions__left">
          <button
            type="button"
            className="sub-btn sub-btn--ghost"
            disabled={isSaving || isAlreadyDefault}
            onClick={handleLoadDefaults}
          >
            <RotateCcw size={14} />
            <span>{t('settingsLoadDefaultsBtn', { defaultValue: 'Đặt về mặc định' })}</span>
          </button>
        </div>
        <div className="admin-config-actions__right">
          {isDirty ? (
            <button
              type="button"
              className="sub-btn sub-btn--cancel"
              disabled={isSaving}
              onClick={handleRevert}
            >
              <X size={14} />
              <span>{t('settingsRevertBtn', { defaultValue: 'Hủy thay đổi' })}</span>
            </button>
          ) : null}
          <button
            type="button"
            className={`sub-btn sub-btn--primary sub-btn--save${canSave ? ' is-ready' : ''}`}
            disabled={!canSave}
            onClick={() => void handleSubmit()}
          >
            {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            <span>{t('settingsSaveBtn', { defaultValue: 'Lưu cấu hình' })}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
