import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Calculator,
  Crown,
  Gauge,
  Loader2,
  RotateCcw,
  Save,
  Shield,
  Sparkles,
  Tag,
  ToggleRight,
  Type,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  adminResetSubscriptionPlan,
  adminUpdateSubscriptionPlan,
  type AdminUpdatePlanConfigPayload,
} from '../../../services/api/subscriptionApi'
import { ApiRequestError } from '../../../services/api/apiClient'
import {
  DEFAULT_PLAN_LABELS,
  formatPlanPriceVnd,
  getLocalizedPlanName,
  type SubscriptionPlanDefinition,
} from '../../../utils/subscriptionPlans'
import { formatAdminDate } from './AdminUtils'

const MODAL_EXIT_DURATION_MS = 180

type PlanFormState = {
  nameVi: string
  nameEn: string
  descVi: string
  descEn: string
  highlighted: boolean
  priceMonthly: string
  priceYearly: string
  yearlyDiscountPercent: string
  pinnedUnlimited: boolean
  maxPinnedConversations: string
  maxAttachmentSizeMB: string
  maxPostMedia: string
  maxPostLength: string
  maxGroupMembers: string
  maxFloatingBubblesDesktop: string
  maxFloatingBubblesMobile: string
  highlightsUnlimited: boolean
  maxStoryHighlights: string
  customChatTheme: boolean
  tierBadge: boolean
  prioritySupport: boolean
}

type AdminEditPlanModalProps = {
  plan: SubscriptionPlanDefinition
  onClose: () => void
  onSaved: (plans: SubscriptionPlanDefinition[], updatedPlan: SubscriptionPlanDefinition, message: string) => void
  onError?: (message: string) => void
}

function formatPlanUpdatedDate(value: string | null | undefined, _locale?: string): string {
  return formatAdminDate(value, '')
}

function buildFormState(plan: SubscriptionPlanDefinition): PlanFormState {
  const defaults = DEFAULT_PLAN_LABELS[plan.id]
  return {
    nameVi: plan.names?.vi?.trim() || defaults.name.vi,
    nameEn: plan.names?.en?.trim() || defaults.name.en,
    descVi: plan.descriptions?.vi?.trim() || defaults.description.vi,
    descEn: plan.descriptions?.en?.trim() || defaults.description.en,
    highlighted: Boolean(plan.highlighted),
    priceMonthly: String(plan.id === 'free' ? 0 : plan.prices.monthly),
    priceYearly: String(plan.id === 'free' ? 0 : plan.prices.yearly),
    yearlyDiscountPercent: String(plan.id === 'free' ? 0 : plan.yearlyDiscountPercent),
    pinnedUnlimited: plan.entitlements.maxPinnedConversations === null,
    maxPinnedConversations:
      plan.entitlements.maxPinnedConversations === null
        ? '10'
        : String(plan.entitlements.maxPinnedConversations),
    maxAttachmentSizeMB: String(plan.entitlements.maxAttachmentSizeMB),
    maxPostMedia: String(plan.entitlements.maxPostMedia),
    maxPostLength: String(plan.entitlements.maxPostLength),
    maxGroupMembers: String(plan.entitlements.maxGroupMembers),
    maxFloatingBubblesDesktop: String(plan.entitlements.maxFloatingBubblesDesktop),
    maxFloatingBubblesMobile: String(plan.entitlements.maxFloatingBubblesMobile),
    highlightsUnlimited: plan.entitlements.maxStoryHighlights === null,
    maxStoryHighlights:
      plan.entitlements.maxStoryHighlights === null
        ? '10'
        : String(plan.entitlements.maxStoryHighlights),
    customChatTheme: Boolean(plan.entitlements.customChatTheme),
    tierBadge: Boolean(plan.entitlements.tierBadge),
    prioritySupport: Boolean(plan.entitlements.prioritySupport),
  }
}

function parseBoundedInt(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  if (!Number.isInteger(value) || value < min || value > max) return null
  return value
}

export function AdminEditPlanModal({
  plan,
  onClose,
  onSaved,
  onError,
}: AdminEditPlanModalProps) {
  const { t, i18n } = useTranslation('common')
  const isFree = plan.id === 'free'
  const defaultLabels = DEFAULT_PLAN_LABELS[plan.id]

  const [initialForm, setInitialForm] = useState<PlanFormState>(() => buildFormState(plan))
  const [form, setForm] = useState<PlanFormState>(() => buildFormState(plan))
  const [isClosing, setIsClosing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isResetting, setIsResetting] = useState(false)
  const [confirmingReset, setConfirmingReset] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const closeTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const next = buildFormState(plan)
    setInitialForm(next)
    setForm(next)
    setConfirmingReset(false)
    setSubmitError(null)
  }, [plan])

  const isBusy = isSaving || isResetting
  const planDisplayName = getLocalizedPlanName(plan, t, i18n.language)

  const triggerClose = useCallback(() => {
    if (closeTimerRef.current !== null || isBusy) return
    setIsClosing(true)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      onClose()
    }, MODAL_EXIT_DURATION_MS)
  }, [isBusy, onClose])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape' && !isBusy) {
        event.preventDefault()
        if (confirmingReset) {
          setConfirmingReset(false)
        } else {
          triggerClose()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isBusy, confirmingReset, triggerClose])

  const fieldErrors = useMemo(() => {
    const errors: Partial<Record<keyof PlanFormState, string>> = {}
    const maxLenErr = (max: number) =>
      t('subscription.admin.fieldMaxLenError', {
        max,
        defaultValue: `Không được vượt quá ${max} ký tự.`,
      })
    const rangeErr = (min: number, max: number) =>
      t('subscription.admin.fieldRangeError', {
        min,
        max,
        defaultValue: `Vui lòng nhập số nguyên từ ${min} đến ${max}.`,
      })

    if (form.nameVi.trim().length > 80) errors.nameVi = maxLenErr(80)
    if (form.nameEn.trim().length > 80) errors.nameEn = maxLenErr(80)
    if (form.descVi.trim().length > 240) errors.descVi = maxLenErr(240)
    if (form.descEn.trim().length > 240) errors.descEn = maxLenErr(240)

    if (!isFree) {
      if (parseBoundedInt(form.priceMonthly, 0, 100000000) === null) {
        errors.priceMonthly = rangeErr(0, 100000000)
      }
      if (parseBoundedInt(form.priceYearly, 0, 1000000000) === null) {
        errors.priceYearly = rangeErr(0, 1000000000)
      }
      if (parseBoundedInt(form.yearlyDiscountPercent, 0, 90) === null) {
        errors.yearlyDiscountPercent = rangeErr(0, 90)
      }
    }

    if (!form.pinnedUnlimited && parseBoundedInt(form.maxPinnedConversations, 0, 1000) === null) {
      errors.maxPinnedConversations = rangeErr(0, 1000)
    }
    if (parseBoundedInt(form.maxAttachmentSizeMB, 1, 50) === null) {
      errors.maxAttachmentSizeMB = rangeErr(1, 50)
    }
    if (parseBoundedInt(form.maxPostMedia, 1, 20) === null) {
      errors.maxPostMedia = rangeErr(1, 20)
    }
    if (parseBoundedInt(form.maxPostLength, 100, 10000) === null) {
      errors.maxPostLength = rangeErr(100, 10000)
    }
    if (parseBoundedInt(form.maxGroupMembers, 2, 5000) === null) {
      errors.maxGroupMembers = rangeErr(2, 5000)
    }
    if (parseBoundedInt(form.maxFloatingBubblesDesktop, 0, 10) === null) {
      errors.maxFloatingBubblesDesktop = rangeErr(0, 10)
    }
    if (parseBoundedInt(form.maxFloatingBubblesMobile, 0, 10) === null) {
      errors.maxFloatingBubblesMobile = rangeErr(0, 10)
    }
    if (!form.highlightsUnlimited && parseBoundedInt(form.maxStoryHighlights, 0, 1000) === null) {
      errors.maxStoryHighlights = rangeErr(0, 1000)
    }

    return errors
  }, [form, isFree, t])

  const hasErrors = Object.keys(fieldErrors).length > 0
  const isDirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(initialForm), [form, initialForm])
  const canSave = isDirty && !hasErrors && !isBusy

  const handleAutoCalcDiscount = () => {
    const monthly = parseBoundedInt(form.priceMonthly, 0, 100000000)
    const yearly = parseBoundedInt(form.priceYearly, 0, 1000000000)
    if (monthly === null || yearly === null || monthly <= 0) return
    const computed = Math.max(0, Math.min(90, Math.round((1 - yearly / (monthly * 12)) * 100)))
    setForm((prev) => ({ ...prev, yearlyDiscountPercent: String(computed) }))
  }

  const updateField = <K extends keyof PlanFormState>(key: K, value: PlanFormState[K]) => {
    setSubmitError(null)
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const handleSave = async () => {
    if (!canSave) return
    setSubmitError(null)
    setIsSaving(true)
    try {
      const normalizeTextOverride = (value: string, fallback: string) => {
        const trimmed = value.trim()
        if (!trimmed || trimmed === fallback) return null
        return trimmed
      }
      const payload: AdminUpdatePlanConfigPayload = {
        names: {
          vi: normalizeTextOverride(form.nameVi, defaultLabels.name.vi),
          en: normalizeTextOverride(form.nameEn, defaultLabels.name.en),
        },
        descriptions: {
          vi: normalizeTextOverride(form.descVi, defaultLabels.description.vi),
          en: normalizeTextOverride(form.descEn, defaultLabels.description.en),
        },
        prices: {
          monthly: isFree ? 0 : Number(form.priceMonthly.trim()),
          yearly: isFree ? 0 : Number(form.priceYearly.trim()),
        },
        yearlyDiscountPercent: isFree ? 0 : Number(form.yearlyDiscountPercent.trim()),
        highlighted: form.highlighted,
        entitlements: {
          maxPinnedConversations: form.pinnedUnlimited
            ? null
            : Number(form.maxPinnedConversations.trim()),
          maxAttachmentSizeMB: Number(form.maxAttachmentSizeMB.trim()),
          maxPostMedia: Number(form.maxPostMedia.trim()),
          maxPostLength: Number(form.maxPostLength.trim()),
          maxGroupMembers: Number(form.maxGroupMembers.trim()),
          maxFloatingBubblesDesktop: Number(form.maxFloatingBubblesDesktop.trim()),
          maxFloatingBubblesMobile: Number(form.maxFloatingBubblesMobile.trim()),
          maxStoryHighlights: form.highlightsUnlimited
            ? null
            : Number(form.maxStoryHighlights.trim()),
          customChatTheme: form.customChatTheme,
          tierBadge: form.tierBadge,
          prioritySupport: form.prioritySupport,
        },
      }
      const response = await adminUpdateSubscriptionPlan(plan.id, payload)
      onSaved(response.plans, response.plan, response.message)
      setIsClosing(true)
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null
        onClose()
      }, MODAL_EXIT_DURATION_MS)
    } catch (error) {
      const msg =
        error instanceof ApiRequestError
          ? error.message
          : t('subscription.errors.adminUpdatePlanFailed', {
              defaultValue: 'Không thể cập nhật cấu hình gói đăng ký',
            })
      setSubmitError(msg)
      onError?.(msg)
    } finally {
      setIsSaving(false)
    }
  }

  const handleReset = async () => {
    if (isBusy) return
    setSubmitError(null)
    setIsResetting(true)
    try {
      const response = await adminResetSubscriptionPlan(plan.id)
      onSaved(response.plans, response.plan, response.message)
      setIsClosing(true)
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null
        onClose()
      }, MODAL_EXIT_DURATION_MS)
    } catch (error) {
      const msg =
        error instanceof ApiRequestError
          ? error.message
          : t('subscription.errors.adminResetPlanFailed', {
              defaultValue: 'Không thể khôi phục cấu hình gói mặc định',
            })
      setSubmitError(msg)
      onError?.(msg)
    } finally {
      setIsResetting(false)
    }
  }

  const TierIcon = plan.id === 'pro' ? Crown : plan.id === 'plus' ? Sparkles : Shield

  return createPortal(
    <div
      className={`sub-modal-backdrop${isClosing ? ' is-exiting' : ''}`}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isBusy) {
          triggerClose()
        }
      }}
    >
      <div
        className="sub-modal admin-plan-edit-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-edit-plan-title"
      >
        <div className="sub-modal__header">
          <div>
            <h2 id="admin-edit-plan-title" className="sub-modal__title sub-modal__title--with-icon">
              <span className={`sub-modal__title-icon admin-plan-icon--${plan.id}`}>
                <TierIcon size={18} />
              </span>
              <span>
                {t('subscription.admin.editPlanModalTitle', {
                  plan: planDisplayName,
                  defaultValue: `Chỉnh sửa gói ${planDisplayName}`,
                })}
              </span>
            </h2>
            <p className="sub-modal__subtitle">
              {t('subscription.admin.editPlanModalSubtitle', {
                defaultValue: 'Thay đổi sẽ được lưu và đồng bộ realtime trên toàn hệ thống',
              })}
            </p>
            <div className="admin-plan-meta-row">
              <span className="admin-plan-badge">{plan.id.toUpperCase()}</span>
              <span
                className={`admin-plan-badge${plan.isCustomized ? ' admin-plan-badge--custom' : ''}`}
              >
                {plan.isCustomized
                  ? t('subscription.admin.customizedBadge', { defaultValue: 'Đã tùy chỉnh' })
                  : t('subscription.admin.defaultBadge', { defaultValue: 'Mặc định' })}
              </span>
              {plan.highlighted ? (
                <span className="admin-plan-badge admin-plan-badge--popular">
                  {t('subscription.admin.popularBadge', { defaultValue: 'Nổi bật' })}
                </span>
              ) : null}
              <span className="admin-plan-meta-price">
                {formatPlanPriceVnd(plan.prices.monthly, i18n.language)}
                {isFree
                  ? ''
                  : `${t('subscription.admin.perMonthShort', { defaultValue: '/tháng' })} · ${formatPlanPriceVnd(plan.prices.yearly, i18n.language)}${t('subscription.admin.perYearShort', { defaultValue: '/năm' })}${plan.yearlyDiscountPercent > 0 ? ` (-${plan.yearlyDiscountPercent}%)` : ''}`}
              </span>
              {plan.updatedAt ? (
                <span className="admin-plan-meta-date">
                  {t('subscription.admin.summaryUpdatedAt', {
                    date: formatPlanUpdatedDate(plan.updatedAt, i18n.language),
                    defaultValue: `Cập nhật: ${formatPlanUpdatedDate(plan.updatedAt, i18n.language)}`,
                  })}
                </span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            className="sub-modal__close"
            disabled={isBusy}
            onClick={triggerClose}
            aria-label={t('actions.close', { defaultValue: 'Đóng' })}
          >
            <X size={18} />
          </button>
        </div>

        <div className="sub-modal__body admin-plan-edit-body">
          {submitError ? (
            <div className="sub-modal-error" role="alert">
              {submitError}
            </div>
          ) : null}

          {confirmingReset ? (
            <div className="admin-plan-reset-confirm" role="alertdialog" aria-modal="true" aria-live="assertive">
              <div className="admin-plan-reset-confirm__text">
                <strong>
                  {t('subscription.admin.resetConfirmTitle', {
                    defaultValue: 'Khôi phục cấu hình mặc định?',
                  })}
                </strong>
                <span>
                  {t('subscription.admin.resetConfirmDesc', {
                    plan: planDisplayName,
                    defaultValue: `Mọi tùy chỉnh của gói ${planDisplayName} sẽ bị xóa và quay về thông số gốc.`,
                  })}
                </span>
              </div>
              <div className="admin-plan-reset-confirm__actions">
                <button
                  type="button"
                  className="sub-btn sub-btn--ghost"
                  data-modal-close="true"
                  disabled={isBusy}
                  onClick={() => setConfirmingReset(false)}
                >
                  {t('actions.cancel', { defaultValue: 'Hủy' })}
                </button>
                <button
                  type="button"
                  className="sub-btn sub-btn--cancel"
                  data-modal-confirm="true"
                  disabled={isBusy}
                  onClick={() => void handleReset()}
                >
                  {isResetting ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
                  <span>
                    {t('subscription.admin.resetConfirmBtn', {
                      defaultValue: 'Xác nhận khôi phục',
                    })}
                  </span>
                </button>
              </div>
            </div>
          ) : null}

          {/* Display info */}
          <section className="admin-plan-section">
            <h3 className="admin-plan-section__title">
              <Type size={15} />
              <span>{t('subscription.admin.sectionDisplay', { defaultValue: 'Thông tin hiển thị' })}</span>
            </h3>
            <div className="admin-plan-form-grid">
              <label className="admin-sub-field">
                <span>{t('subscription.admin.nameVi', { defaultValue: 'Tên gói (Tiếng Việt)' })}</span>
                <input
                  type="text"
                  maxLength={80}
                  value={form.nameVi}
                  disabled={isBusy}
                  aria-invalid={Boolean(fieldErrors.nameVi)}
                  onChange={(e) => updateField('nameVi', e.target.value)}
                  placeholder={defaultLabels.name.vi}
                />
                {fieldErrors.nameVi ? (
                  <small className="admin-sub-field__error">{fieldErrors.nameVi}</small>
                ) : null}
              </label>

              <label className="admin-sub-field">
                <span>{t('subscription.admin.nameEn', { defaultValue: 'Tên gói (English)' })}</span>
                <input
                  type="text"
                  maxLength={80}
                  value={form.nameEn}
                  disabled={isBusy}
                  aria-invalid={Boolean(fieldErrors.nameEn)}
                  onChange={(e) => updateField('nameEn', e.target.value)}
                  placeholder={defaultLabels.name.en}
                />
                {fieldErrors.nameEn ? (
                  <small className="admin-sub-field__error">{fieldErrors.nameEn}</small>
                ) : null}
              </label>

              <label className="admin-sub-field">
                <span>{t('subscription.admin.descVi', { defaultValue: 'Mô tả ngắn (Tiếng Việt)' })}</span>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={form.descVi}
                  disabled={isBusy}
                  aria-invalid={Boolean(fieldErrors.descVi)}
                  onChange={(e) => updateField('descVi', e.target.value)}
                  placeholder={defaultLabels.description.vi}
                />
                {fieldErrors.descVi ? (
                  <small className="admin-sub-field__error">{fieldErrors.descVi}</small>
                ) : null}
              </label>

              <label className="admin-sub-field">
                <span>{t('subscription.admin.descEn', { defaultValue: 'Mô tả ngắn (English)' })}</span>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={form.descEn}
                  disabled={isBusy}
                  aria-invalid={Boolean(fieldErrors.descEn)}
                  onChange={(e) => updateField('descEn', e.target.value)}
                  placeholder={defaultLabels.description.en}
                />
                {fieldErrors.descEn ? (
                  <small className="admin-sub-field__error">{fieldErrors.descEn}</small>
                ) : null}
              </label>
            </div>
          </section>

          {/* Pricing */}
          <section className="admin-plan-section">
            <h3 className="admin-plan-section__title">
              <Tag size={15} />
              <span>{t('subscription.admin.sectionPricing', { defaultValue: 'Giá & ưu đãi' })}</span>
            </h3>
            {isFree ? (
              <p className="admin-plan-section__hint">
                {t('subscription.admin.freeLockedPrice', {
                  defaultValue: 'Gói Free luôn cố định giá 0₫',
                })}
              </p>
            ) : null}
            <div className="admin-plan-form-grid admin-plan-form-grid--3">
              <label className="admin-sub-field">
                <span>{t('subscription.admin.priceMonthly', { defaultValue: 'Giá tháng (VND)' })}</span>
                <input
                  type="number"
                  min={0}
                  max={100000000}
                  step={1000}
                  value={form.priceMonthly}
                  disabled={isBusy || isFree}
                  aria-invalid={Boolean(fieldErrors.priceMonthly)}
                  onChange={(e) => updateField('priceMonthly', e.target.value)}
                />
                {fieldErrors.priceMonthly ? (
                  <small className="admin-sub-field__error">{fieldErrors.priceMonthly}</small>
                ) : null}
              </label>

              <label className="admin-sub-field">
                <span>{t('subscription.admin.priceYearly', { defaultValue: 'Giá năm (VND)' })}</span>
                <input
                  type="number"
                  min={0}
                  max={1000000000}
                  step={1000}
                  value={form.priceYearly}
                  disabled={isBusy || isFree}
                  aria-invalid={Boolean(fieldErrors.priceYearly)}
                  onChange={(e) => updateField('priceYearly', e.target.value)}
                />
                {fieldErrors.priceYearly ? (
                  <small className="admin-sub-field__error">{fieldErrors.priceYearly}</small>
                ) : null}
              </label>

              <div className="admin-sub-field">
                <label htmlFor="plan-yearly-discount" className="admin-sub-field__label">
                  {t('subscription.admin.yearlyDiscount', { defaultValue: 'Giảm giá theo năm (%)' })}
                </label>
                <div
                  className={`admin-plan-input-group${fieldErrors.yearlyDiscountPercent ? ' is-invalid' : ''}${isBusy || isFree ? ' is-disabled' : ''}`}
                >
                  <input
                    id="plan-yearly-discount"
                    type="number"
                    min={0}
                    max={90}
                    value={form.yearlyDiscountPercent}
                    disabled={isBusy || isFree}
                    aria-invalid={Boolean(fieldErrors.yearlyDiscountPercent)}
                    onChange={(e) => updateField('yearlyDiscountPercent', e.target.value)}
                  />
                  {!isFree ? (
                    <button
                      type="button"
                      className="admin-plan-auto-btn"
                      disabled={isBusy}
                      onClick={handleAutoCalcDiscount}
                      title={t('subscription.admin.autoCalcDiscount', { defaultValue: 'Tự tính %' })}
                    >
                      <Calculator size={12} aria-hidden="true" />
                      <span>{t('subscription.admin.autoCalcDiscount', { defaultValue: 'Tự tính %' })}</span>
                    </button>
                  ) : null}
                </div>
                {fieldErrors.yearlyDiscountPercent ? (
                  <small className="admin-sub-field__error">{fieldErrors.yearlyDiscountPercent}</small>
                ) : null}
              </div>
            </div>
          </section>

          {/* Quotas */}
          <section className="admin-plan-section">
            <h3 className="admin-plan-section__title">
              <Gauge size={15} />
              <span>{t('subscription.admin.sectionQuotas', { defaultValue: 'Hạn mức sử dụng' })}</span>
            </h3>
            <div className="admin-plan-form-grid">
              <div className="admin-sub-field">
                <div className="admin-plan-label-row">
                  <label htmlFor="plan-max-pinned">
                    {t('subscription.admin.maxPinnedConversations', {
                      defaultValue: 'Hội thoại ghim tối đa',
                    })}
                  </label>
                  <label className="admin-plan-unlimited-check">
                    <input
                      type="checkbox"
                      checked={form.pinnedUnlimited}
                      disabled={isBusy}
                      onChange={(e) => updateField('pinnedUnlimited', e.target.checked)}
                    />
                    <span>{t('subscription.admin.unlimited', { defaultValue: 'Không giới hạn' })}</span>
                  </label>
                </div>
                <input
                  id="plan-max-pinned"
                  type="number"
                  min={0}
                  max={1000}
                  value={form.pinnedUnlimited ? '' : form.maxPinnedConversations}
                  placeholder={
                    form.pinnedUnlimited
                      ? t('subscription.admin.unlimited', { defaultValue: 'Không giới hạn' })
                      : '3'
                  }
                  disabled={isBusy || form.pinnedUnlimited}
                  aria-invalid={Boolean(fieldErrors.maxPinnedConversations)}
                  onChange={(e) => updateField('maxPinnedConversations', e.target.value)}
                />
                {fieldErrors.maxPinnedConversations ? (
                  <small className="admin-sub-field__error">{fieldErrors.maxPinnedConversations}</small>
                ) : null}
              </div>

              <div className="admin-sub-field">
                <div className="admin-plan-label-row">
                  <label htmlFor="plan-max-highlights">
                    {t('subscription.admin.maxStoryHighlights', {
                      defaultValue: 'Tin nổi bật (Highlights)',
                    })}
                  </label>
                  <label className="admin-plan-unlimited-check">
                    <input
                      type="checkbox"
                      checked={form.highlightsUnlimited}
                      disabled={isBusy}
                      onChange={(e) => updateField('highlightsUnlimited', e.target.checked)}
                    />
                    <span>{t('subscription.admin.unlimited', { defaultValue: 'Không giới hạn' })}</span>
                  </label>
                </div>
                <input
                  id="plan-max-highlights"
                  type="number"
                  min={0}
                  max={1000}
                  value={form.highlightsUnlimited ? '' : form.maxStoryHighlights}
                  placeholder={
                    form.highlightsUnlimited
                      ? t('subscription.admin.unlimited', { defaultValue: 'Không giới hạn' })
                      : '3'
                  }
                  disabled={isBusy || form.highlightsUnlimited}
                  aria-invalid={Boolean(fieldErrors.maxStoryHighlights)}
                  onChange={(e) => updateField('maxStoryHighlights', e.target.value)}
                />
                {fieldErrors.maxStoryHighlights ? (
                  <small className="admin-sub-field__error">{fieldErrors.maxStoryHighlights}</small>
                ) : null}
              </div>

              <label className="admin-sub-field">
                <span>
                  {t('subscription.admin.maxAttachmentSizeMB', {
                    defaultValue: 'Dung lượng tệp tối đa (MB)',
                  })}
                </span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={form.maxAttachmentSizeMB}
                  disabled={isBusy}
                  aria-invalid={Boolean(fieldErrors.maxAttachmentSizeMB)}
                  onChange={(e) => updateField('maxAttachmentSizeMB', e.target.value)}
                />
                {fieldErrors.maxAttachmentSizeMB ? (
                  <small className="admin-sub-field__error">{fieldErrors.maxAttachmentSizeMB}</small>
                ) : null}
              </label>

              <label className="admin-sub-field">
                <span>
                  {t('subscription.admin.maxGroupMembers', {
                    defaultValue: 'Số thành viên nhóm tối đa',
                  })}
                </span>
                <input
                  type="number"
                  min={2}
                  max={5000}
                  value={form.maxGroupMembers}
                  disabled={isBusy}
                  aria-invalid={Boolean(fieldErrors.maxGroupMembers)}
                  onChange={(e) => updateField('maxGroupMembers', e.target.value)}
                />
                {fieldErrors.maxGroupMembers ? (
                  <small className="admin-sub-field__error">{fieldErrors.maxGroupMembers}</small>
                ) : null}
              </label>

              <label className="admin-sub-field">
                <span>
                  {t('subscription.admin.maxPostMedia', {
                    defaultValue: 'Số ảnh/video mỗi bài viết',
                  })}
                </span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={form.maxPostMedia}
                  disabled={isBusy}
                  aria-invalid={Boolean(fieldErrors.maxPostMedia)}
                  onChange={(e) => updateField('maxPostMedia', e.target.value)}
                />
                {fieldErrors.maxPostMedia ? (
                  <small className="admin-sub-field__error">{fieldErrors.maxPostMedia}</small>
                ) : null}
              </label>

              <label className="admin-sub-field">
                <span>
                  {t('subscription.admin.maxPostLength', {
                    defaultValue: 'Số ký tự tối đa mỗi bài',
                  })}
                </span>
                <input
                  type="number"
                  min={100}
                  max={10000}
                  value={form.maxPostLength}
                  disabled={isBusy}
                  aria-invalid={Boolean(fieldErrors.maxPostLength)}
                  onChange={(e) => updateField('maxPostLength', e.target.value)}
                />
                {fieldErrors.maxPostLength ? (
                  <small className="admin-sub-field__error">{fieldErrors.maxPostLength}</small>
                ) : null}
              </label>

              <label className="admin-sub-field">
                <span>
                  {t('subscription.admin.maxFloatingBubblesDesktop', {
                    defaultValue: 'Chat heads Desktop',
                  })}
                </span>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={form.maxFloatingBubblesDesktop}
                  disabled={isBusy}
                  aria-invalid={Boolean(fieldErrors.maxFloatingBubblesDesktop)}
                  onChange={(e) => updateField('maxFloatingBubblesDesktop', e.target.value)}
                />
                {fieldErrors.maxFloatingBubblesDesktop ? (
                  <small className="admin-sub-field__error">
                    {fieldErrors.maxFloatingBubblesDesktop}
                  </small>
                ) : null}
              </label>

              <label className="admin-sub-field">
                <span>
                  {t('subscription.admin.maxFloatingBubblesMobile', {
                    defaultValue: 'Chat heads Mobile',
                  })}
                </span>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={form.maxFloatingBubblesMobile}
                  disabled={isBusy}
                  aria-invalid={Boolean(fieldErrors.maxFloatingBubblesMobile)}
                  onChange={(e) => updateField('maxFloatingBubblesMobile', e.target.value)}
                />
                {fieldErrors.maxFloatingBubblesMobile ? (
                  <small className="admin-sub-field__error">
                    {fieldErrors.maxFloatingBubblesMobile}
                  </small>
                ) : null}
              </label>
            </div>
          </section>

          {/* Feature flags */}
          <section className="admin-plan-section">
            <h3 className="admin-plan-section__title">
              <ToggleRight size={15} />
              <span>{t('subscription.admin.sectionFlags', { defaultValue: 'Tính năng & quyền lợi' })}</span>
            </h3>
            <div className="admin-plan-toggles-grid">
              <label className="admin-plan-toggle-card admin-plan-toggle-card--switch">
                <span className="admin-plan-toggle-card__label">
                  {t('subscription.admin.highlightedLabel', {
                    defaultValue: 'Đánh dấu gói nổi bật (Khuyên dùng)',
                  })}
                </span>
                <div className="sp-toggle-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={form.highlighted}
                    disabled={isBusy}
                    onChange={(e) => updateField('highlighted', e.target.checked)}
                  />
                  <div className="sp-toggle-track">
                    <div className="sp-toggle-thumb" />
                  </div>
                </div>
              </label>

              <label className="admin-plan-toggle-card admin-plan-toggle-card--switch">
                <span className="admin-plan-toggle-card__label">
                  {t('subscription.admin.customChatTheme', {
                    defaultValue: 'Tùy chỉnh màu chủ đề chat',
                  })}
                </span>
                <div className="sp-toggle-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={form.customChatTheme}
                    disabled={isBusy}
                    onChange={(e) => updateField('customChatTheme', e.target.checked)}
                  />
                  <div className="sp-toggle-track">
                    <div className="sp-toggle-thumb" />
                  </div>
                </div>
              </label>

              <label className="admin-plan-toggle-card admin-plan-toggle-card--switch">
                <span className="admin-plan-toggle-card__label">
                  {t('subscription.admin.tierBadge', {
                    defaultValue: 'Huy hiệu hạng gói (Plus/Pro)',
                  })}
                </span>
                <div className="sp-toggle-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={form.tierBadge}
                    disabled={isBusy}
                    onChange={(e) => updateField('tierBadge', e.target.checked)}
                  />
                  <div className="sp-toggle-track">
                    <div className="sp-toggle-thumb" />
                  </div>
                </div>
              </label>

              <label className="admin-plan-toggle-card admin-plan-toggle-card--switch">
                <span className="admin-plan-toggle-card__label">
                  {t('subscription.admin.prioritySupport', {
                    defaultValue: 'Hỗ trợ ưu tiên',
                  })}
                </span>
                <div className="sp-toggle-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={form.prioritySupport}
                    disabled={isBusy}
                    onChange={(e) => updateField('prioritySupport', e.target.checked)}
                  />
                  <div className="sp-toggle-track">
                    <div className="sp-toggle-thumb" />
                  </div>
                </div>
              </label>
            </div>
          </section>
        </div>

        <div className="sub-modal__footer admin-plan-modal-footer">
          <div className="admin-plan-modal-footer__left">
            {plan.isCustomized && !confirmingReset ? (
              <button
                type="button"
                className="sub-btn sub-btn--ghost"
                disabled={isBusy}
                onClick={() => setConfirmingReset(true)}
              >
                <RotateCcw size={15} />
                <span>
                  {t('subscription.admin.resetDefaultBtn', {
                    defaultValue: 'Khôi phục mặc định',
                  })}
                </span>
              </button>
            ) : null}
          </div>
          <div className="admin-plan-modal-footer__right">
            <button
              type="button"
              className="sub-btn sub-btn--cancel"
              disabled={isBusy}
              onClick={triggerClose}
            >
              <X size={15} />
              <span>{t('actions.cancel', { defaultValue: 'Hủy' })}</span>
            </button>
            <button
              type="button"
              className={`sub-btn sub-btn--primary sub-btn--save${canSave ? ' is-ready' : ''}`}
              data-modal-confirm="true"
              disabled={!canSave}
              onClick={() => void handleSave()}
            >
              {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              <span>
                {t('subscription.admin.savePlanBtn', {
                  defaultValue: 'Lưu cấu hình',
                })}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
