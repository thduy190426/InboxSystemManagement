import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  ChevronRight,
  Clock,
  Database,
  Gauge,
  Info,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Lock,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  SlidersHorizontal,
  Timer,
  Wrench,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AdminPlatformSystemSettings } from '../../../services/api/adminApi'
import {
  MAINTENANCE_MESSAGE_MAX_LENGTH,
  PLATFORM_NUMERIC_FIELDS,
  SECURITY_NUMERIC_FIELDS,
  isAdminConfigGroupDirty,
  validateAdminConfigGroup,
  type AdminConfigFieldError,
  type AdminConfigFormValues,
  type AdminConfigGroup,
  type AdminConfigNumericFieldKey,
  type AdminConfigNumericFieldSpec,
} from '../../../utils/adminSystemConfigValidation'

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

let cachedSupportsDisplayTransition: boolean | undefined

function canTransitionDisplay(): boolean {
  if (cachedSupportsDisplayTransition !== undefined) return cachedSupportsDisplayTransition
  if (typeof window === 'undefined' || !window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false
  }
  const probe = document.createElement('div')
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;'
  document.body.appendChild(probe)
  void getComputedStyle(probe).display
  probe.style.display = 'none'
  cachedSupportsDisplayTransition = getComputedStyle(probe).display === 'block'
  probe.remove()
  return cachedSupportsDisplayTransition
}

export function supportsTopLayerExit(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.CSS?.supports?.('overlay', 'auto')) &&
    canTransitionDisplay()
  )
}

function toFormValues(settings: AdminPlatformSystemSettings): AdminConfigFormValues {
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
    loginAlertSuccessAfterFailureWindowMinutes: String(
      settings.loginAlertSuccessAfterFailureWindowMinutes,
    ),
    loginAlertSuccessThreshold: String(settings.loginAlertSuccessThreshold),
    loginAlertSuccessWindowMinutes: String(settings.loginAlertSuccessWindowMinutes),
    loginAlertDeliveryMaxAttempts: String(settings.loginAlertDeliveryMaxAttempts),
  }
}

function getFieldIcon(key: AdminConfigNumericFieldKey) {
  switch (key) {
    case 'linkPreviewTimeoutMs':
      return Timer
    case 'linkPreviewCacheTtlHours':
      return Database
    case 'accountDeletionGraceDays':
      return CalendarClock
    case 'loginAlertFailedThreshold':
      return ShieldX
    case 'loginAlertFailedWindowMinutes':
      return Clock
    case 'loginAlertFailedCoalesceMinutes':
      return Layers
    case 'loginAlertTwoFactorCoalesceMinutes':
      return KeyRound
    case 'loginAlertSuccessAfterFailureWindowMinutes':
      return ShieldCheck
    case 'loginAlertSuccessThreshold':
      return Gauge
    case 'loginAlertSuccessWindowMinutes':
      return Activity
    case 'loginAlertDeliveryMaxAttempts':
      return RefreshCw
  }
}

function buildGroupPayload(
  group: AdminConfigGroup,
  form: AdminConfigFormValues,
): Partial<AdminPlatformSystemSettings> {
  if (group === 'platform') {
    return {
      maintenanceMessage: form.maintenanceMessage.trim(),
      linkPreviewEnabled: form.linkPreviewEnabled,
      linkPreviewTimeoutMs: Number(form.linkPreviewTimeoutMs.trim()),
      linkPreviewCacheTtlHours: Number(form.linkPreviewCacheTtlHours.trim()),
      accountDeletionGraceDays: Number(form.accountDeletionGraceDays.trim()),
    }
  }
  return {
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
  }
}

function mergeGroupDefaults(
  group: AdminConfigGroup,
  current: AdminConfigFormValues,
): AdminConfigFormValues {
  const defaults = toFormValues(DEFAULT_ADMIN_SYSTEM_SETTINGS)
  if (group === 'platform') {
    return {
      ...current,
      maintenanceMessage: defaults.maintenanceMessage,
      linkPreviewEnabled: defaults.linkPreviewEnabled,
      linkPreviewTimeoutMs: defaults.linkPreviewTimeoutMs,
      linkPreviewCacheTtlHours: defaults.linkPreviewCacheTtlHours,
      accountDeletionGraceDays: defaults.accountDeletionGraceDays,
    }
  }
  return {
    ...current,
    loginAlertFailedThreshold: defaults.loginAlertFailedThreshold,
    loginAlertFailedWindowMinutes: defaults.loginAlertFailedWindowMinutes,
    loginAlertFailedCoalesceMinutes: defaults.loginAlertFailedCoalesceMinutes,
    loginAlertTwoFactorCoalesceMinutes: defaults.loginAlertTwoFactorCoalesceMinutes,
    loginAlertSuccessAfterFailureWindowMinutes:
      defaults.loginAlertSuccessAfterFailureWindowMinutes,
    loginAlertSuccessThreshold: defaults.loginAlertSuccessThreshold,
    loginAlertSuccessWindowMinutes: defaults.loginAlertSuccessWindowMinutes,
    loginAlertDeliveryMaxAttempts: defaults.loginAlertDeliveryMaxAttempts,
  }
}

export function isOutsideDialog(event: PointerEvent, dialog: HTMLDialogElement): boolean {
  const rect = dialog.getBoundingClientRect()
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
}

type AdminSystemConfigPanelProps = {
  settings: AdminPlatformSystemSettings
  isSaving: boolean
  isOwner?: boolean
  onSave: (partial: Partial<AdminPlatformSystemSettings>) => Promise<boolean | void>
  onNotify?: (text: string, tone?: 'info' | 'error') => void
}

export function AdminSystemConfigPanel({
  settings,
  isSaving,
  isOwner = true,
  onSave,
  onNotify,
}: AdminSystemConfigPanelProps) {
  const { t } = useTranslation('admin')
  const idPrefix = useId()

  const platformDialogRef = useRef<HTMLDialogElement>(null)
  const securityDialogRef = useRef<HTMLDialogElement>(null)
  const platformFirstFieldRef = useRef<HTMLTextAreaElement>(null)
  const securityFirstFieldRef = useRef<HTMLInputElement>(null)
  const keepEditingBtnRef = useRef<HTMLButtonElement>(null)
  const closingGroupRef = useRef<AdminConfigGroup | null>(null)
  const pressedOutsideRef = useRef(false)

  const [activeModal, setActiveModal] = useState<AdminConfigGroup | null>(null)
  const [form, setForm] = useState<AdminConfigFormValues>(() => toFormValues(settings))
  const [initialForm, setInitialForm] = useState<AdminConfigFormValues>(() => toFormValues(settings))
  const [showUnsavedPrompt, setShowUnsavedPrompt] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    if (activeModal) return
    const next = toFormValues(settings)
    setForm(next)
    setInitialForm(next)
  }, [activeModal, settings])

  const formatFieldError = useCallback(
    (err?: AdminConfigFieldError): string | null => {
      if (!err) return null
      switch (err.code) {
        case 'required':
          return t('settingsRequiredError', {
            defaultValue: 'Vui lòng không để trống trường này.',
          })
        case 'invalid_chars':
          return t('settingsInvalidCharsError', {
            defaultValue: 'Chứa ký tự điều khiển không hợp lệ.',
          })
        case 'max_length':
          return t('settingsMaxLenError', {
            max: err.max,
            defaultValue: `Không được vượt quá ${err.max} ký tự.`,
          })
        case 'not_integer':
        case 'out_of_range':
          return t('settingsRangeError', {
            min: err.min,
            max: err.max,
            defaultValue: `Vui lòng nhập số nguyên từ ${err.min} đến ${err.max}.`,
          })
      }
    },
    [t],
  )

  const platformErrors = useMemo(() => validateAdminConfigGroup('platform', form), [form])
  const securityErrors = useMemo(() => validateAdminConfigGroup('security', form), [form])
  const defaultForm = useMemo(() => toFormValues(DEFAULT_ADMIN_SYSTEM_SETTINGS), [])

  const getDialogForGroup = useCallback((group: AdminConfigGroup) => {
    return group === 'platform' ? platformDialogRef.current : securityDialogRef.current
  }, [])

  const closeDialogAnimated = useCallback(
    async (group: AdminConfigGroup) => {
      const dialog = getDialogForGroup(group)
      if (!dialog || !dialog.open || closingGroupRef.current === group) return
      closingGroupRef.current = group

      if (!supportsTopLayerExit()) {
        dialog.setAttribute('data-closing', '')
        const animations =
          typeof dialog.getAnimations === 'function' ? dialog.getAnimations({ subtree: true }) : []
        if (animations.length > 0) {
          await Promise.race([
            Promise.allSettled(animations.map((a) => a.finished)),
            new Promise((resolve) => window.setTimeout(resolve, 450)),
          ])
        }
        if (!dialog.hasAttribute('data-closing')) {
          closingGroupRef.current = null
          return
        }
        dialog.removeAttribute('data-closing')
      }

      if (dialog.open) {
        dialog.close()
      }
      closingGroupRef.current = null
    },
    [getDialogForGroup],
  )

  const openModal = useCallback(
    (group: AdminConfigGroup) => {
      if (!isOwner) return
      const fresh = toFormValues(settings)
      setForm(fresh)
      setInitialForm(fresh)
      setShowUnsavedPrompt(false)
      setSaveError(null)
      setActiveModal(group)

      const dialog = getDialogForGroup(group)
      if (dialog && !dialog.open) {
        dialog.removeAttribute('data-closing')
        dialog.showModal()
        window.requestAnimationFrame(() => {
          if (group === 'platform') {
            platformFirstFieldRef.current?.focus({ preventScroll: true })
          } else {
            securityFirstFieldRef.current?.focus({ preventScroll: true })
          }
        })
      }
    },
    [getDialogForGroup, isOwner, settings],
  )

  const requestCloseGroup = useCallback(
    (group: AdminConfigGroup) => {
      if (isSaving) return
      const isDirty = isAdminConfigGroupDirty(group, form, initialForm)
      if (isDirty) {
        setShowUnsavedPrompt(true)
        window.requestAnimationFrame(() => {
          keepEditingBtnRef.current?.focus({ preventScroll: true })
        })
        return
      }
      setShowUnsavedPrompt(false)
      void closeDialogAnimated(group)
    },
    [closeDialogAnimated, form, initialForm, isSaving],
  )

  const handleDiscardAndClose = useCallback(
    (group: AdminConfigGroup) => {
      setShowUnsavedPrompt(false)
      setSaveError(null)
      setForm(initialForm)
      void closeDialogAnimated(group)
    },
    [closeDialogAnimated, initialForm],
  )

  const handleNativeClose = useCallback((group: AdminConfigGroup) => {
    const dialog = getDialogForGroup(group)
    if (dialog) {
      dialog.returnValue = ''
      dialog.removeAttribute('data-closing')
    }
    setActiveModal((prev) => (prev === group ? null : prev))
    setShowUnsavedPrompt(false)
    setSaveError(null)
  }, [getDialogForGroup])

  const handleNativeCancel = useCallback(
    (event: React.SyntheticEvent<HTMLDialogElement>, group: AdminConfigGroup) => {
      event.preventDefault()
      requestCloseGroup(group)
    },
    [requestCloseGroup],
  )

  const handleDialogPointerDown = useCallback((event: React.PointerEvent<HTMLDialogElement>) => {
    pressedOutsideRef.current = isOutsideDialog(event.nativeEvent, event.currentTarget)
  }, [])

  const handleDialogPointerUp = useCallback(
    (event: React.PointerEvent<HTMLDialogElement>, group: AdminConfigGroup) => {
      if (pressedOutsideRef.current && isOutsideDialog(event.nativeEvent, event.currentTarget)) {
        requestCloseGroup(group)
      }
      pressedOutsideRef.current = false
    },
    [requestCloseGroup],
  )

  const handleLoadGroupDefaults = useCallback(
    (group: AdminConfigGroup) => {
      setForm((prev) => mergeGroupDefaults(group, prev))
      setShowUnsavedPrompt(false)
      setSaveError(null)
      onNotify?.(
        t('settingsDefaultsLoaded', {
          defaultValue: 'Đã nạp giá trị mặc định vào biểu mẫu. Nhấn Lưu cấu hình để áp dụng.',
        }),
        'info',
      )
    },
    [onNotify, t],
  )

  const handleSubmitGroup = useCallback(
    async (event: React.FormEvent<HTMLFormElement>, group: AdminConfigGroup) => {
      event.preventDefault()
      if (isSaving) return
      const errors = group === 'platform' ? platformErrors : securityErrors
      if (Object.keys(errors).length > 0) return
      if (!isAdminConfigGroupDirty(group, form, initialForm)) return

      setSaveError(null)
      try {
        const result = await onSave(buildGroupPayload(group, form))
        if (result === false) {
          setSaveError(
            t('settingsSaveError', {
              defaultValue: 'Không thể lưu nhóm cấu hình này. Vui lòng thử lại.',
            }),
          )
          return
        }
        setInitialForm(form)
        setShowUnsavedPrompt(false)
        await closeDialogAnimated(group)
      } catch {
        setSaveError(
          t('settingsSaveError', {
            defaultValue: 'Không thể lưu nhóm cấu hình này. Vui lòng thử lại.',
          }),
        )
      }
    },
    [closeDialogAnimated, form, initialForm, isSaving, onSave, platformErrors, securityErrors, t],
  )

  const renderNumericField = (
    spec: AdminConfigNumericFieldSpec,
    errors: Partial<Record<keyof AdminConfigFormValues, AdminConfigFieldError>>,
    inputRef?: React.Ref<HTMLInputElement>,
  ) => {
    const errorMsg = formatFieldError(errors[spec.key])
    const fieldId = `${idPrefix}-${spec.key}`
    const errorId = `${fieldId}-err`
    const Icon = getFieldIcon(spec.key)
    const unit = t(spec.unitKey, { defaultValue: spec.defaultUnit })

    return (
      <div key={spec.key} className="admin-config-field">
        <div className="admin-config-field__label">
          <label htmlFor={fieldId} className="admin-config-field__label-main">
            <Icon size={13} aria-hidden="true" />
            <span>{t(spec.labelKey, { defaultValue: spec.defaultLabel })}</span>
          </label>
          <small className="admin-config-field__hint">
            {t('settingsRangeHint', {
              min: spec.min,
              max: spec.max,
              defaultValue: `${spec.min} – ${spec.max}`,
            })}
          </small>
        </div>
        <div className={`admin-config-input-wrap${errorMsg ? ' is-invalid' : ''}`}>
          <input
            ref={inputRef}
            id={fieldId}
            type="number"
            inputMode="numeric"
            min={spec.min}
            max={spec.max}
            step={spec.step ?? 1}
            value={form[spec.key]}
            disabled={isSaving}
            aria-invalid={Boolean(errorMsg)}
            aria-describedby={errorMsg ? errorId : undefined}
            onChange={(event) => {
              const nextVal = event.target.value
              setForm((prev) => ({ ...prev, [spec.key]: nextVal }))
              if (saveError) setSaveError(null)
              if (showUnsavedPrompt) setShowUnsavedPrompt(false)
            }}
          />
          <span className="admin-config-input-unit" aria-hidden="true">
            {unit}
          </span>
        </div>
        {errorMsg ? (
          <small id={errorId} className="admin-config-field__error" role="alert">
            {errorMsg}
          </small>
        ) : null}
      </div>
    )
  }

  const renderModal = (group: AdminConfigGroup) => {
    const isPlatform = group === 'platform'
    const dialogRef = isPlatform ? platformDialogRef : securityDialogRef
    const titleId = `${idPrefix}-${group}-title`
    const descId = `${idPrefix}-${group}-desc`
    const unsavedId = `${idPrefix}-${group}-unsaved`
    const errors = isPlatform ? platformErrors : securityErrors
    const hasErrors = Object.keys(errors).length > 0
    const isDirty = isAdminConfigGroupDirty(group, form, initialForm)
    const isAlreadyDefault = !isAdminConfigGroupDirty(group, form, defaultForm)
    const canSave = isDirty && !hasErrors && !isSaving
    const maintenanceErrorMsg = formatFieldError(platformErrors.maintenanceMessage)
    const maintenanceLength = form.maintenanceMessage.trim().length
    const isModalActive = activeModal === group

    return (
      <dialog
        ref={dialogRef}
        className={`admin-config-dialog admin-config-dialog--${group}`}
        aria-labelledby={titleId}
        aria-describedby={descId}
        onCancel={(event) => handleNativeCancel(event, group)}
        onClose={() => handleNativeClose(group)}
        onPointerDown={handleDialogPointerDown}
        onPointerUp={(event) => handleDialogPointerUp(event, group)}
      >
        <form
          className="admin-config-dialog__shell"
          noValidate
          onSubmit={(event) => void handleSubmitGroup(event, group)}
        >
          <header className="admin-config-dialog__header">
            <div className="admin-config-dialog__title-row">
              <span
                className={`admin-config-launcher__icon admin-config-launcher__icon--${group}`}
                aria-hidden="true"
              >
                {isPlatform ? <Wrench size={18} /> : <ShieldAlert size={18} />}
              </span>
              <div className="admin-config-dialog__heading">
                <div className="admin-config-dialog__heading-line">
                  <h2 id={titleId}>
                    {isPlatform
                      ? t('settingsGroupPlatform', { defaultValue: 'Bảo trì & tiện ích' })
                      : t('settingsGroupSecurity', {
                          defaultValue: 'Cảnh báo đăng nhập bất thường',
                        })}
                  </h2>
                  {isModalActive && isDirty ? (
                    <span
                      className={`admin-config-state-pill${hasErrors ? ' is-error' : ' is-dirty'}`}
                    >
                      {hasErrors
                        ? t('settingsInvalidBadge', { defaultValue: 'Kiểm tra lại' })
                        : t('settingsModifiedBadge', { defaultValue: 'Chưa lưu' })}
                    </span>
                  ) : null}
                </div>
                <p id={descId}>
                  {isPlatform
                    ? t('settingsGroupPlatformDesc', {
                        defaultValue:
                          'Quản lý thông báo bảo trì, xem trước liên kết và thời gian chờ xóa tài khoản.',
                      })
                    : t('settingsGroupSecurityDesc', {
                        defaultValue:
                          'Tinh chỉnh ngưỡng phát hiện, cửa sổ theo dõi, gộp cảnh báo và số lần thử gửi lại.',
                      })}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="admin-config-dialog__close"
              disabled={isSaving}
              aria-label={t('settingsCloseAria', { defaultValue: 'Đóng hộp thoại' })}
              onClick={() => requestCloseGroup(group)}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <div className="admin-config-dialog__body-wrap">
            <div className="admin-config-dialog__body">
            {isModalActive && saveError ? (
              <div className="admin-config-alert admin-config-alert--error" role="alert">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>{saveError}</span>
              </div>
            ) : null}

            {isPlatform ? (
              <>
                <div className="admin-config-field admin-config-field--full">
                  <div className="admin-config-field__label">
                    <label
                      htmlFor={`${idPrefix}-maintenance-msg`}
                      className="admin-config-field__label-main"
                    >
                      <MessageSquareText size={13} aria-hidden="true" />
                      <span>
                        {t('maintenanceMessageLabel', { defaultValue: 'Thông báo bảo trì' })}
                      </span>
                    </label>
                    <small
                      className={`admin-config-field__hint${
                        maintenanceLength > MAINTENANCE_MESSAGE_MAX_LENGTH
                          ? ' is-danger'
                          : maintenanceLength >= 220
                            ? ' is-warn'
                            : ''
                      }`}
                    >
                      {maintenanceLength} / {MAINTENANCE_MESSAGE_MAX_LENGTH}
                    </small>
                  </div>
                  <div
                    className={`admin-config-textarea-wrap${maintenanceErrorMsg ? ' is-invalid' : ''}`}
                  >
                    <textarea
                      ref={platformFirstFieldRef}
                      id={`${idPrefix}-maintenance-msg`}
                      rows={3}
                      maxLength={MAINTENANCE_MESSAGE_MAX_LENGTH}
                      value={form.maintenanceMessage}
                      disabled={isSaving}
                      aria-invalid={Boolean(maintenanceErrorMsg)}
                      aria-describedby={
                        maintenanceErrorMsg ? `${idPrefix}-maintenance-msg-err` : undefined
                      }
                      onChange={(event) => {
                        const nextVal = event.target.value
                        setForm((prev) => ({ ...prev, maintenanceMessage: nextVal }))
                        if (saveError) setSaveError(null)
                        if (showUnsavedPrompt) setShowUnsavedPrompt(false)
                      }}
                      placeholder={t('maintenanceMessagePlaceholder', {
                        defaultValue:
                          'Hệ thống đang bảo trì. Vui lòng quay lại sau (tối đa 240 ký tự)',
                      })}
                    />
                  </div>
                  {maintenanceErrorMsg ? (
                    <small
                      id={`${idPrefix}-maintenance-msg-err`}
                      className="admin-config-field__error"
                      role="alert"
                    >
                      {maintenanceErrorMsg}
                    </small>
                  ) : null}
                </div>

                <label className="admin-config-toggle-row">
                  <div className="admin-config-toggle-row__info">
                    <span className="admin-config-toggle-row__icon" aria-hidden="true">
                      <Link2 size={15} />
                    </span>
                    <div className="setting-info">
                      <h4>
                        {t('linkPreviewEnabledLabel', {
                          defaultValue: 'Bật xem trước liên kết (Link Preview)',
                        })}
                      </h4>
                      <p>
                        {t('linkPreviewEnabledDesc', {
                          defaultValue:
                            'Tự động tải metadata Open Graph / oEmbed cho URL trong chat',
                        })}
                      </p>
                    </div>
                  </div>
                  <div className="sp-toggle-switch">
                    <input
                      type="checkbox"
                      checked={form.linkPreviewEnabled}
                      disabled={isSaving}
                      aria-label={t('linkPreviewEnabledLabel', {
                        defaultValue: 'Bật xem trước liên kết (Link Preview)',
                      })}
                      onChange={(event) => {
                        const checked = event.target.checked
                        setForm((prev) => ({ ...prev, linkPreviewEnabled: checked }))
                        if (saveError) setSaveError(null)
                        if (showUnsavedPrompt) setShowUnsavedPrompt(false)
                      }}
                    />
                    <div className="sp-toggle-track">
                      <div className="sp-toggle-thumb" />
                    </div>
                  </div>
                </label>

                {!form.linkPreviewEnabled ? (
                  <div className="admin-config-alert admin-config-alert--info">
                    <Info size={15} aria-hidden="true" />
                    <span>
                      {t('settingsLinkPreviewPausedNote', {
                        defaultValue:
                          'Xem trước liên kết đang tắt. Giá trị timeout và cache vẫn được lưu cho khi bạn bật lại.',
                      })}
                    </span>
                  </div>
                ) : null}

                <div className="admin-config-grid">
                  {PLATFORM_NUMERIC_FIELDS.map((spec) => renderNumericField(spec, platformErrors))}
                </div>
              </>
            ) : (
              <div className="admin-config-grid admin-config-grid--2">
                {SECURITY_NUMERIC_FIELDS.map((spec, idx) =>
                  renderNumericField(
                    spec,
                    securityErrors,
                    idx === 0 ? securityFirstFieldRef : undefined,
                  ),
                )}
              </div>
            )}
          </div>

          <div
            className={`admin-config-unsaved-bar${isModalActive && showUnsavedPrompt ? ' is-visible' : ''}`}
            aria-hidden={!(isModalActive && showUnsavedPrompt)}
          >
            <div className="admin-config-unsaved-bar__msg" id={unsavedId}>
              <AlertTriangle size={14} aria-hidden="true" />
              <span>
                {t('settingsUnsavedTitle', {
                  defaultValue: 'Bạn có thay đổi chưa lưu. Bạn có muốn hủy trước khi đóng không?',
                })}
              </span>
            </div>
            <div className="admin-config-unsaved-bar__actions">
              <button
                type="button"
                className="sub-btn sub-btn--danger"
                tabIndex={isModalActive && showUnsavedPrompt ? 0 : -1}
                onClick={() => handleDiscardAndClose(group)}
              >
                {t('settingsDiscardAndCloseBtn', { defaultValue: 'Hủy & đóng' })}
              </button>
              <button
                ref={isModalActive ? keepEditingBtnRef : undefined}
                type="button"
                className="sub-btn sub-btn--ghost"
                aria-describedby={unsavedId}
                tabIndex={isModalActive && showUnsavedPrompt ? 0 : -1}
                onClick={() => setShowUnsavedPrompt(false)}
              >
                {t('settingsKeepEditingBtn', { defaultValue: 'Tiếp tục sửa' })}
              </button>
            </div>
          </div>
          </div>

          <footer className="admin-config-dialog__footer">
            <button
              type="button"
              className="sub-btn sub-btn--ghost"
              disabled={isSaving || isAlreadyDefault}
              onClick={() => handleLoadGroupDefaults(group)}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>{t('settingsLoadDefaultsBtn', { defaultValue: 'Đặt về mặc định' })}</span>
            </button>

            <div className="admin-config-dialog__footer-right">
              <button
                type="button"
                className="sub-btn sub-btn--cancel"
                disabled={isSaving}
                onClick={() => requestCloseGroup(group)}
              >
                <X size={14} aria-hidden="true" />
                <span>{t('cancel', { ns: 'common', defaultValue: 'Hủy' })}</span>
              </button>
              <button
                type="submit"
                className={`sub-btn sub-btn--primary sub-btn--save${canSave ? ' is-ready' : ''}`}
                data-modal-confirm="true"
                disabled={!canSave}
              >
                {isSaving ? (
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Save size={14} aria-hidden="true" />
                )}
                <span>{t('settingsSaveBtn', { defaultValue: 'Lưu cấu hình' })}</span>
              </button>
            </div>
          </footer>
        </form>
      </dialog>
    )
  }

  const hasMaintenanceNotice = Boolean(settings.maintenanceMessage?.trim())

  return (
    <div className="admin-advanced-settings">
      <div className="admin-advanced-settings__header">
        <div>
          <h3>
            <SlidersHorizontal size={16} aria-hidden="true" />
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

      <div className="admin-config-launchers">
        <button
          type="button"
          className="admin-config-launcher admin-config-launcher--platform"
          disabled={!isOwner}
          title={!isOwner ? t('ownerOnlyActionTooltip', { defaultValue: 'Chỉ Chủ sở hữu (Owner) mới có quyền thay đổi cấu hình hệ thống' }) : undefined}
          onClick={() => openModal('platform')}
        >
          <div className="admin-config-launcher__top">
            <span
              className="admin-config-launcher__icon admin-config-launcher__icon--platform"
              aria-hidden="true"
            >
              <Wrench size={20} />
            </span>
            <div className="admin-config-launcher__meta">
              <h4>{t('settingsGroupPlatform', { defaultValue: 'Bảo trì & tiện ích' })}</h4>
              <p>
                {t('settingsGroupPlatformDesc', {
                  defaultValue:
                    'Quản lý thông báo bảo trì, xem trước liên kết và thời gian chờ xóa tài khoản.',
                })}
              </p>
            </div>
          </div>

          <div className="admin-config-launcher__chips">
            <span
              className={`admin-config-chip${settings.linkPreviewEnabled ? ' is-success' : ' is-muted'}`}
            >
              <Link2 size={12} aria-hidden="true" />
              <span>
                {settings.linkPreviewEnabled
                  ? t('settingsChipPreviewOn', { defaultValue: 'Preview: Bật' })
                  : t('settingsChipPreviewOff', { defaultValue: 'Preview: Tắt' })}
              </span>
            </span>
            <span className={`admin-config-chip${hasMaintenanceNotice ? ' is-warn' : ''}`}>
              <MessageSquareText size={12} aria-hidden="true" />
              <span>
                {hasMaintenanceNotice
                  ? t('settingsChipNoticeSet', { defaultValue: 'Có thông báo' })
                  : t('settingsChipNoticeEmpty', { defaultValue: 'Chưa có TB' })}
              </span>
            </span>
            <span className="admin-config-chip">
              <Timer size={12} aria-hidden="true" />
              <span>
                {settings.linkPreviewTimeoutMs} {t('settingsUnitMs', { defaultValue: 'ms' })}
              </span>
            </span>
            <span className="admin-config-chip">
              <CalendarClock size={12} aria-hidden="true" />
              <span>
                {settings.accountDeletionGraceDays}{' '}
                {t('settingsUnitDays', { defaultValue: 'ngày' })}
              </span>
            </span>
          </div>

          <div className="admin-config-launcher__bottom">
            <span className="admin-config-launcher__count">
              {t('settingsFieldsCount', { count: 5, defaultValue: '5 thông số' })}
            </span>
            <span className="admin-config-launcher__cta">
              {!isOwner ? (
                <>
                  <Lock size={13} aria-hidden="true" />
                  <span>{t('ownerOnlyBadge', { defaultValue: 'Chỉ Owner' })}</span>
                </>
              ) : (
                <>
                  <span>{t('settingsOpenConfigBtn', { defaultValue: 'Cấu hình' })}</span>
                  <ChevronRight size={15} aria-hidden="true" />
                </>
              )}
            </span>
          </div>
        </button>

        <button
          type="button"
          className="admin-config-launcher admin-config-launcher--security"
          disabled={!isOwner}
          title={!isOwner ? t('ownerOnlyActionTooltip', { defaultValue: 'Chỉ Chủ sở hữu (Owner) mới có quyền thay đổi cấu hình bảo mật' }) : undefined}
          onClick={() => openModal('security')}
        >
          <div className="admin-config-launcher__top">
            <span
              className="admin-config-launcher__icon admin-config-launcher__icon--security"
              aria-hidden="true"
            >
              <ShieldAlert size={20} />
            </span>
            <div className="admin-config-launcher__meta">
              <h4>
                {t('settingsGroupSecurity', { defaultValue: 'Cảnh báo đăng nhập bất thường' })}
              </h4>
              <p>
                {t('settingsGroupSecurityDesc', {
                  defaultValue:
                    'Tinh chỉnh ngưỡng phát hiện, cửa sổ theo dõi, gộp cảnh báo và số lần thử gửi lại.',
                })}
              </p>
            </div>
          </div>

          <div className="admin-config-launcher__chips">
            <span className="admin-config-chip is-accent">
              <ShieldX size={12} aria-hidden="true" />
              <span>
                {t('settingsChipFailedSummary', {
                  count: settings.loginAlertFailedThreshold,
                  window: settings.loginAlertFailedWindowMinutes,
                  defaultValue: `Sai: ${settings.loginAlertFailedThreshold} / ${settings.loginAlertFailedWindowMinutes}p`,
                })}
              </span>
            </span>
            <span className="admin-config-chip">
              <Activity size={12} aria-hidden="true" />
              <span>
                {t('settingsChipActiveSummary', {
                  count: settings.loginAlertSuccessThreshold,
                  window: settings.loginAlertSuccessWindowMinutes,
                  defaultValue: `Thành công: ${settings.loginAlertSuccessThreshold} / ${settings.loginAlertSuccessWindowMinutes}p`,
                })}
              </span>
            </span>
            <span className="admin-config-chip">
              <KeyRound size={12} aria-hidden="true" />
              <span>
                2FA: {settings.loginAlertTwoFactorCoalesceMinutes}
                {t('settingsUnitMinutes', { defaultValue: 'p' })}
              </span>
            </span>
            <span className="admin-config-chip">
              <RefreshCw size={12} aria-hidden="true" />
              <span>
                {t('settingsChipRetriesSummary', {
                  count: settings.loginAlertDeliveryMaxAttempts,
                  defaultValue: `Thử lại: ${settings.loginAlertDeliveryMaxAttempts}`,
                })}
              </span>
            </span>
          </div>

          <div className="admin-config-launcher__bottom">
            <span className="admin-config-launcher__count">
              {t('settingsFieldsCount', { count: 8, defaultValue: '8 thông số' })}
            </span>
            <span className="admin-config-launcher__cta">
              {!isOwner ? (
                <>
                  <Lock size={13} aria-hidden="true" />
                  <span>{t('ownerOnlyBadge', { defaultValue: 'Chỉ Owner' })}</span>
                </>
              ) : (
                <>
                  <span>{t('settingsOpenConfigBtn', { defaultValue: 'Cấu hình' })}</span>
                  <ChevronRight size={15} aria-hidden="true" />
                </>
              )}
            </span>
          </div>
        </button>
      </div>

      {renderModal('platform')}
      {renderModal('security')}
    </div>
  )
}
