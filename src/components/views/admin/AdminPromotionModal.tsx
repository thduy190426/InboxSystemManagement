import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  CalendarClock,
  Gift,
  Layers,
  Loader2,
  Percent,
  Save,
  Sparkles,
  Tag,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  adminCreatePromotion,
  adminUpdatePromotion,
  type AdminPromotionPayload,
} from '../../../services/api/subscriptionApi'
import { ApiRequestError } from '../../../services/api/apiClient'
import {
  PROMOTION_OCCASION_PRESETS,
  computePromoDiscountPreview,
  formatPlanPriceVnd,
  getLocalizedPlanName,
  getPlanPriceFromCatalog,
  type BillingCycle,
  type PlanTier,
  type PromotionDiscountType,
  type SubscriptionPlanDefinition,
  type SubscriptionPromotion,
} from '../../../utils/subscriptionPlans'

const MODAL_EXIT_DURATION_MS = 180

type PaidTier = Exclude<PlanTier, 'free'>

type PromoFormState = {
  nameVi: string
  nameEn: string
  occasion: string
  discountType: PromotionDiscountType
  discountValue: string
  targetPlans: PaidTier[]
  targetCycles: BillingCycle[]
  startsAt: string
  endsAt: string
  isActive: boolean
}

type AdminPromotionModalProps = {
  promotion: SubscriptionPromotion | null
  plans: readonly SubscriptionPlanDefinition[]
  onClose: () => void
  onSaved: (
    promotions: SubscriptionPromotion[],
    plans: SubscriptionPlanDefinition[],
    message: string,
  ) => void
  onError?: (message: string) => void
}

function toDatetimeLocalValue(isoOrDate: string | Date | null | undefined): string {
  if (!isoOrDate) return ''
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function buildInitialForm(promotion: SubscriptionPromotion | null): PromoFormState {
  if (promotion) {
    return {
      nameVi: promotion.nameVi,
      nameEn: promotion.nameEn || '',
      occasion: promotion.occasion || '',
      discountType: promotion.discountType,
      discountValue: String(promotion.discountValue),
      targetPlans: [...promotion.targetPlans],
      targetCycles: [...promotion.targetCycles],
      startsAt: toDatetimeLocalValue(promotion.startsAt),
      endsAt: toDatetimeLocalValue(promotion.endsAt),
      isActive: Boolean(promotion.isActive),
    }
  }
  const now = new Date()
  now.setSeconds(0, 0)
  const end = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
  return {
    nameVi: '',
    nameEn: '',
    occasion: '',
    discountType: 'percent',
    discountValue: '20',
    targetPlans: ['plus', 'pro'],
    targetCycles: ['monthly', 'yearly'],
    startsAt: toDatetimeLocalValue(now),
    endsAt: toDatetimeLocalValue(end),
    isActive: true,
  }
}

export function AdminPromotionModal({
  promotion,
  plans,
  onClose,
  onSaved,
  onError,
}: AdminPromotionModalProps) {
  const { t, i18n } = useTranslation('common')
  const isEditing = Boolean(promotion)
  const [initialForm, setInitialForm] = useState<PromoFormState>(() => buildInitialForm(promotion))
  const [form, setForm] = useState<PromoFormState>(() => buildInitialForm(promotion))
  const [isClosing, setIsClosing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [touchedFields, setTouchedFields] = useState<Partial<Record<keyof PromoFormState, boolean>>>({})
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false)
  const closeTimerRef = useRef<number | null>(null)

  const markTouched = useCallback((...keys: Array<keyof PromoFormState>) => {
    setTouchedFields((prev) => {
      let changed = false
      const next = { ...prev }
      for (const key of keys) {
        if (!next[key]) {
          next[key] = true
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [])

  useEffect(() => {
    const next = buildInitialForm(promotion)
    setInitialForm(next)
    setForm(next)
    setTouchedFields({})
    setHasAttemptedSubmit(false)
    setSubmitError(null)
  }, [promotion])

  const triggerClose = useCallback(() => {
    if (closeTimerRef.current !== null || isSaving) return
    setIsClosing(true)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      onClose()
    }, MODAL_EXIT_DURATION_MS)
  }, [isSaving, onClose])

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
      if (event.key === 'Escape' && !isSaving) {
        triggerClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isSaving, triggerClose])

  const fieldErrors = useMemo(() => {
    const errors: Partial<Record<keyof PromoFormState, string>> = {}
    const trimmedNameVi = form.nameVi.trim()
    if (!trimmedNameVi) {
      errors.nameVi = t('subscription.admin.promoNameRequired', {
        defaultValue: 'Vui lòng nhập tên chương trình khuyến mãi.',
      })
    } else if (trimmedNameVi.length > 120) {
      errors.nameVi = t('subscription.admin.fieldMaxLenError', {
        max: 120,
        defaultValue: 'Không được vượt quá 120 ký tự.',
      })
    }
    if (form.nameEn.trim().length > 120) {
      errors.nameEn = t('subscription.admin.fieldMaxLenError', {
        max: 120,
        defaultValue: 'Không được vượt quá 120 ký tự.',
      })
    }
    if (form.occasion.trim().length > 80) {
      errors.occasion = t('subscription.admin.fieldMaxLenError', {
        max: 80,
        defaultValue: 'Không được vượt quá 80 ký tự.',
      })
    }

    const rawVal = form.discountValue.trim()
    if (!/^\d+$/.test(rawVal)) {
      errors.discountValue = t('subscription.admin.promoValueInvalid', {
        defaultValue: 'Vui lòng nhập số nguyên hợp lệ.',
      })
    } else {
      const val = Number(rawVal)
      if (form.discountType === 'percent' && (val < 1 || val > 90)) {
        errors.discountValue = t('subscription.admin.promoPercentRangeError', {
          defaultValue: 'Phần trăm giảm giá phải từ 1% đến 90%.',
        })
      }
      if (form.discountType === 'fixed' && (val < 1000 || val > 100000000)) {
        errors.discountValue = t('subscription.admin.promoFixedRangeError', {
          defaultValue: 'Số tiền giảm phải từ 1.000₫ đến 100.000.000₫.',
        })
      }
    }

    if (form.targetPlans.length === 0) {
      errors.targetPlans = t('subscription.admin.promoSelectPlanError', {
        defaultValue: 'Chọn ít nhất 1 gói áp dụng.',
      })
    }
    if (form.targetCycles.length === 0) {
      errors.targetCycles = t('subscription.admin.promoSelectCycleError', {
        defaultValue: 'Chọn ít nhất 1 chu kỳ áp dụng.',
      })
    }

    const startDate = form.startsAt ? new Date(form.startsAt) : null
    const endDate = form.endsAt ? new Date(form.endsAt) : null
    if (!startDate || Number.isNaN(startDate.getTime())) {
      errors.startsAt = t('subscription.admin.promoDateRequired', {
        defaultValue: 'Vui lòng chọn thời gian hợp lệ.',
      })
    }
    if (!endDate || Number.isNaN(endDate.getTime())) {
      errors.endsAt = t('subscription.admin.promoDateRequired', {
        defaultValue: 'Vui lòng chọn thời gian hợp lệ.',
      })
    } else if (startDate && !Number.isNaN(startDate.getTime()) && endDate <= startDate) {
      errors.endsAt = t('subscription.admin.promoEndAfterStartError', {
        defaultValue: 'Thời gian kết thúc phải sau thời gian bắt đầu.',
      })
    }

    return errors
  }, [form, t])

  const visibleFieldErrors = useMemo(() => {
    const visible: Partial<Record<keyof PromoFormState, string>> = {}
    ;(Object.keys(fieldErrors) as Array<keyof PromoFormState>).forEach((key) => {
      const isRelatedDateError = key === 'endsAt' && Boolean(touchedFields.startsAt)
      if (hasAttemptedSubmit || touchedFields[key] || isRelatedDateError) {
        visible[key] = fieldErrors[key]
      }
    })
    return visible
  }, [fieldErrors, hasAttemptedSubmit, touchedFields])

  const hasErrors = Object.keys(fieldErrors).length > 0
  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(initialForm),
    [form, initialForm],
  )
  const canSave = (!isEditing || isDirty) && !hasErrors && !isSaving

  const numericDiscount = /^\d+$/.test(form.discountValue.trim())
    ? Number(form.discountValue.trim())
    : 0

  const previewItems = useMemo(() => {
    const items: Array<{
      key: string
      planName: string
      cycleLabel: string
      originalAmount: number
      finalAmount: number
      discountAmount: number
      discountPercent: number
    }> = []
    for (const tier of form.targetPlans) {
      const plan = plans.find((p) => p.id === tier)
      if (!plan) continue
      const planName = getLocalizedPlanName(plan, t, i18n.language)
      for (const cycle of form.targetCycles) {
        const base = getPlanPriceFromCatalog(plan, cycle)
        const calc = computePromoDiscountPreview(base, form.discountType, numericDiscount)
        items.push({
          key: `${tier}-${cycle}`,
          planName,
          cycleLabel:
            cycle === 'yearly'
              ? t('subscription.billing.yearly', { defaultValue: 'Hàng năm' })
              : t('subscription.billing.monthly', { defaultValue: 'Hàng tháng' }),
          originalAmount: calc.originalAmount,
          finalAmount: calc.finalAmount,
          discountAmount: calc.discountAmount,
          discountPercent: calc.discountPercent,
        })
      }
    }
    return items
  }, [form.targetPlans, form.targetCycles, form.discountType, numericDiscount, plans, t, i18n.language])

  const togglePlan = (tier: PaidTier) => {
    setSubmitError(null)
    markTouched('targetPlans')
    setForm((prev) => ({
      ...prev,
      targetPlans: prev.targetPlans.includes(tier)
        ? prev.targetPlans.filter((item) => item !== tier)
        : [...prev.targetPlans, tier],
    }))
  }

  const toggleCycle = (cycle: BillingCycle) => {
    setSubmitError(null)
    markTouched('targetCycles')
    setForm((prev) => ({
      ...prev,
      targetCycles: prev.targetCycles.includes(cycle)
        ? prev.targetCycles.filter((item) => item !== cycle)
        : [...prev.targetCycles, cycle],
    }))
  }

  const applyPreset = (preset: (typeof PROMOTION_OCCASION_PRESETS)[number]) => {
    setSubmitError(null)
    markTouched('occasion', 'nameVi', 'nameEn', 'discountType', 'discountValue')
    setForm((prev) => ({
      ...prev,
      occasion: preset.occasion,
      nameVi: preset.nameVi,
      nameEn: preset.nameEn,
      discountType: 'percent',
      discountValue: String(preset.suggestedPercent),
    }))
  }

  const handleSave = async () => {
    setHasAttemptedSubmit(true)
    if (!canSave) return
    setSubmitError(null)
    setIsSaving(true)
    try {
      const payload: AdminPromotionPayload = {
        nameVi: form.nameVi.trim(),
        nameEn: form.nameEn.trim() || null,
        occasion: form.occasion.trim() || null,
        discountType: form.discountType,
        discountValue: Number(form.discountValue.trim()),
        targetPlans: form.targetPlans,
        targetCycles: form.targetCycles,
        startsAt: new Date(form.startsAt).toISOString(),
        endsAt: new Date(form.endsAt).toISOString(),
        isActive: form.isActive,
      }
      const response = promotion
        ? await adminUpdatePromotion(promotion.id, payload)
        : await adminCreatePromotion(payload)
      onSaved(response.promotions, response.plans, response.message)
      setIsClosing(true)
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null
        onClose()
      }, MODAL_EXIT_DURATION_MS)
    } catch (error) {
      const msg =
        error instanceof ApiRequestError
          ? error.message
          : t(
              promotion
                ? 'subscription.errors.updatePromotionFailed'
                : 'subscription.errors.createPromotionFailed',
              {
                defaultValue: promotion
                  ? 'Không thể cập nhật chương trình khuyến mãi'
                  : 'Không thể tạo chương trình khuyến mãi',
              },
            )
      setSubmitError(msg)
      onError?.(msg)
    } finally {
      setIsSaving(false)
    }
  }

  return createPortal(
    <div
      className={`sub-modal-backdrop${isClosing ? ' is-exiting' : ''}`}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) {
          triggerClose()
        }
      }}
    >
      <div
        className="sub-modal admin-plan-edit-modal admin-promo-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-promo-modal-title"
      >
        <div className="sub-modal__header">
          <div>
            <h2 id="admin-promo-modal-title" className="sub-modal__title sub-modal__title--with-icon">
              <span className="sub-modal__title-icon admin-promo-icon-badge">
                <Gift size={18} />
              </span>
              <span>
                {isEditing
                  ? t('subscription.admin.promoModalEditTitle', {
                      defaultValue: 'Chỉnh sửa khuyến mãi',
                    })
                  : t('subscription.admin.promoModalCreateTitle', {
                      defaultValue: 'Tạo khuyến mãi mới',
                    })}
              </span>
            </h2>
            <p className="sub-modal__subtitle">
              {t('subscription.admin.promoModalSubtitle', {
                defaultValue: 'Áp dụng giảm giá tự động theo dịp lễ hoặc sự kiện đặc biệt và đồng bộ realtime',
              })}
            </p>
          </div>
          <button
            type="button"
            className="sub-modal__close"
            disabled={isSaving}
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

          {!isEditing ? (
            <section className="admin-plan-section admin-promo-presets-section">
              <h3 className="admin-plan-section__title">
                <Sparkles size={15} />
                <span>{t('subscription.admin.promoPresetsTitle', { defaultValue: 'Mẫu dịp lễ nhanh' })}</span>
              </h3>
              <div className="admin-promo-presets">
                {PROMOTION_OCCASION_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="admin-promo-preset-chip"
                    disabled={isSaving}
                    onClick={() => applyPreset(preset)}
                  >
                    <span>{preset.occasion}</span>
                    <strong>-{preset.suggestedPercent}%</strong>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          <section className="admin-plan-section">
            <h3 className="admin-plan-section__title">
              <Tag size={15} />
              <span>{t('subscription.admin.promoInfoSection', { defaultValue: 'Thông tin chương trình' })}</span>
            </h3>
            <div className="admin-plan-form-grid">
              <label className="admin-sub-field">
                <span>
                  {t('subscription.admin.promoNameVi', { defaultValue: 'Tên khuyến mãi (Tiếng Việt) *' })}
                </span>
                <input
                  type="text"
                  maxLength={120}
                  value={form.nameVi}
                  disabled={isSaving}
                  aria-invalid={Boolean(visibleFieldErrors.nameVi)}
                  onChange={(e) => {
                    setSubmitError(null)
                    markTouched('nameVi')
                    setForm((prev) => ({ ...prev, nameVi: e.target.value }))
                  }}
                  placeholder={t('subscription.admin.promoNameViPlaceholder', {
                    defaultValue: 'VD: Ưu đãi Tết Nguyên Đán 2027',
                  })}
                />
                {visibleFieldErrors.nameVi ? (
                  <small className="admin-sub-field__error" role="alert">{visibleFieldErrors.nameVi}</small>
                ) : null}
              </label>

              <label className="admin-sub-field">
                <span>
                  {t('subscription.admin.promoNameEn', { defaultValue: 'Tên khuyến mãi (English)' })}
                </span>
                <input
                  type="text"
                  maxLength={120}
                  value={form.nameEn}
                  disabled={isSaving}
                  aria-invalid={Boolean(visibleFieldErrors.nameEn)}
                  onChange={(e) => {
                    setSubmitError(null)
                    markTouched('nameEn')
                    setForm((prev) => ({ ...prev, nameEn: e.target.value }))
                  }}
                  placeholder={t('subscription.admin.promoNameEnPlaceholder', {
                    defaultValue: 'e.g. Lunar New Year Sale 2027',
                  })}
                />
                {visibleFieldErrors.nameEn ? (
                  <small className="admin-sub-field__error" role="alert">{visibleFieldErrors.nameEn}</small>
                ) : null}
              </label>

              <label className="admin-sub-field admin-promo-full-span">
                <span>
                  {t('subscription.admin.promoOccasion', { defaultValue: 'Dịp lễ / Ngày đặc biệt' })}
                </span>
                <input
                  type="text"
                  maxLength={80}
                  value={form.occasion}
                  disabled={isSaving}
                  aria-invalid={Boolean(visibleFieldErrors.occasion)}
                  onChange={(e) => {
                    setSubmitError(null)
                    markTouched('occasion')
                    setForm((prev) => ({ ...prev, occasion: e.target.value }))
                  }}
                  placeholder={t('subscription.admin.promoOccasionPlaceholder', {
                    defaultValue: 'VD: Tết Nguyên Đán, Black Friday, Giáng sinh',
                  })}
                />
                {visibleFieldErrors.occasion ? (
                  <small className="admin-sub-field__error" role="alert">{visibleFieldErrors.occasion}</small>
                ) : null}
              </label>
            </div>
          </section>

          <section className="admin-plan-section">
            <h3 className="admin-plan-section__title">
              <Percent size={15} />
              <span>{t('subscription.admin.promoDiscountSection', { defaultValue: 'Mức giảm giá' })}</span>
            </h3>
            <div className="admin-plan-form-grid">
              <div className="admin-sub-field">
                <span>{t('subscription.admin.promoDiscountType', { defaultValue: 'Hình thức giảm' })}</span>
                <div className="admin-promo-segmented" role="group">
                  <button
                    type="button"
                    disabled={isSaving}
                    className={`admin-promo-segmented__btn${form.discountType === 'percent' ? ' is-active' : ''}`}
                    onClick={() => {
                      setSubmitError(null)
                      markTouched('discountType', 'discountValue')
                      setForm((prev) => ({
                        ...prev,
                        discountType: 'percent',
                        discountValue:
                          prev.discountType === 'fixed' ? '20' : prev.discountValue,
                      }))
                    }}
                  >
                    {t('subscription.admin.promoTypePercent', { defaultValue: 'Theo %' })}
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    className={`admin-promo-segmented__btn${form.discountType === 'fixed' ? ' is-active' : ''}`}
                    onClick={() => {
                      setSubmitError(null)
                      markTouched('discountType', 'discountValue')
                      setForm((prev) => ({
                        ...prev,
                        discountType: 'fixed',
                        discountValue:
                          prev.discountType === 'percent' ? '15000' : prev.discountValue,
                      }))
                    }}
                  >
                    {t('subscription.admin.promoTypeFixed', { defaultValue: 'Số tiền cố định (VND)' })}
                  </button>
                </div>
              </div>

              <label className="admin-sub-field">
                <span>
                  {form.discountType === 'percent'
                    ? t('subscription.admin.promoValuePercent', { defaultValue: 'Phần trăm giảm (1–90%)' })
                    : t('subscription.admin.promoValueFixed', { defaultValue: 'Số tiền giảm (VND)' })}
                </span>
                <input
                  type="number"
                  min={form.discountType === 'percent' ? 1 : 1000}
                  max={form.discountType === 'percent' ? 90 : 100000000}
                  step={form.discountType === 'percent' ? 1 : 1000}
                  value={form.discountValue}
                  disabled={isSaving}
                  aria-invalid={Boolean(visibleFieldErrors.discountValue)}
                  onChange={(e) => {
                    setSubmitError(null)
                    markTouched('discountValue')
                    setForm((prev) => ({ ...prev, discountValue: e.target.value }))
                  }}
                />
                {visibleFieldErrors.discountValue ? (
                  <small className="admin-sub-field__error" role="alert">{visibleFieldErrors.discountValue}</small>
                ) : null}
              </label>
            </div>
          </section>

          <section className="admin-plan-section">
            <h3 className="admin-plan-section__title">
              <Layers size={15} />
              <span>{t('subscription.admin.promoScopeSection', { defaultValue: 'Phạm vi áp dụng' })}</span>
            </h3>
            <div className="admin-plan-form-grid">
              <div className="admin-sub-field">
                <span>{t('subscription.admin.promoTargetPlans', { defaultValue: 'Gói áp dụng (không gồm Free)' })}</span>
                <div className="admin-plan-toggles-grid">
                  {(['plus', 'pro'] as const).map((tier) => {
                    const planObj = plans.find((p) => p.id === tier)
                    const label = planObj
                      ? getLocalizedPlanName(planObj, t, i18n.language)
                      : tier.toUpperCase()
                    return (
                      <label key={tier} className="admin-plan-toggle-card">
                        <input
                          type="checkbox"
                          checked={form.targetPlans.includes(tier)}
                          disabled={isSaving}
                          onChange={() => togglePlan(tier)}
                        />
                        <span>{label}</span>
                      </label>
                    )
                  })}
                </div>
                {visibleFieldErrors.targetPlans ? (
                  <small className="admin-sub-field__error" role="alert">{visibleFieldErrors.targetPlans}</small>
                ) : null}
              </div>

              <div className="admin-sub-field">
                <span>{t('subscription.admin.promoTargetCycles', { defaultValue: 'Chu kỳ thanh toán' })}</span>
                <div className="admin-plan-toggles-grid">
                  {(['monthly', 'yearly'] as const).map((cycle) => (
                    <label key={cycle} className="admin-plan-toggle-card">
                      <input
                        type="checkbox"
                        checked={form.targetCycles.includes(cycle)}
                        disabled={isSaving}
                        onChange={() => toggleCycle(cycle)}
                      />
                      <span>
                        {cycle === 'yearly'
                          ? t('subscription.billing.yearly', { defaultValue: 'Hàng năm' })
                          : t('subscription.billing.monthly', { defaultValue: 'Hàng tháng' })}
                      </span>
                    </label>
                  ))}
                </div>
                {visibleFieldErrors.targetCycles ? (
                  <small className="admin-sub-field__error" role="alert">{visibleFieldErrors.targetCycles}</small>
                ) : null}
              </div>
            </div>
          </section>

          <section className="admin-plan-section">
            <h3 className="admin-plan-section__title">
              <CalendarClock size={15} />
              <span>{t('subscription.admin.promoScheduleSection', { defaultValue: 'Thời gian & trạng thái' })}</span>
            </h3>
            <div className="admin-plan-form-grid">
              <label className="admin-sub-field">
                <span>{t('subscription.admin.promoStartsAt', { defaultValue: 'Bắt đầu lúc *' })}</span>
                <input
                  type="datetime-local"
                  value={form.startsAt}
                  disabled={isSaving}
                  aria-invalid={Boolean(visibleFieldErrors.startsAt)}
                  onChange={(e) => {
                    setSubmitError(null)
                    markTouched('startsAt')
                    setForm((prev) => ({ ...prev, startsAt: e.target.value }))
                  }}
                />
                {visibleFieldErrors.startsAt ? (
                  <small className="admin-sub-field__error" role="alert">{visibleFieldErrors.startsAt}</small>
                ) : null}
              </label>

              <label className="admin-sub-field">
                <span>{t('subscription.admin.promoEndsAt', { defaultValue: 'Kết thúc lúc *' })}</span>
                <input
                  type="datetime-local"
                  value={form.endsAt}
                  disabled={isSaving}
                  aria-invalid={Boolean(visibleFieldErrors.endsAt)}
                  onChange={(e) => {
                    setSubmitError(null)
                    markTouched('endsAt')
                    setForm((prev) => ({ ...prev, endsAt: e.target.value }))
                  }}
                />
                {visibleFieldErrors.endsAt ? (
                  <small className="admin-sub-field__error" role="alert">{visibleFieldErrors.endsAt}</small>
                ) : null}
              </label>
            </div>

            <label className="admin-plan-toggle-card admin-promo-active-toggle">
              <input
                type="checkbox"
                checked={form.isActive}
                disabled={isSaving}
                onChange={(e) => {
                  setSubmitError(null)
                  setForm((prev) => ({ ...prev, isActive: e.target.checked }))
                }}
              />
              <span>
                {t('subscription.admin.promoActiveToggle', {
                  defaultValue: 'Kích hoạt chương trình khuyến mãi (tự động áp dụng khi đến thời gian bắt đầu)',
                })}
              </span>
            </label>
          </section>

          {previewItems.length > 0 && !fieldErrors.discountValue ? (
            <section className="admin-plan-section admin-promo-preview-section">
              <h3 className="admin-plan-section__title">
                <Sparkles size={15} />
                <span>{t('subscription.admin.promoPreviewTitle', { defaultValue: 'Xem trước giá sau giảm' })}</span>
              </h3>
              <div className="admin-promo-preview-grid">
                {previewItems.map((item) => (
                  <div key={item.key} className="admin-promo-preview-item">
                    <div className="admin-promo-preview-item__head">
                      <strong>{item.planName}</strong>
                      <span>{item.cycleLabel}</span>
                    </div>
                    <div className="admin-promo-preview-item__prices">
                      <span className="admin-promo-price-old">
                        {formatPlanPriceVnd(item.originalAmount, i18n.language)}
                      </span>
                      <strong className="admin-promo-price-new">
                        {formatPlanPriceVnd(item.finalAmount, i18n.language)}
                      </strong>
                      {item.discountPercent > 0 ? (
                        <span className="admin-plan-discount-pill">-{item.discountPercent}%</span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <div className="sub-modal__footer">
          <button
            type="button"
            className="sub-btn sub-btn--danger"
            disabled={isSaving}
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
              {isEditing
                ? t('actions.save', { defaultValue: 'Lưu thay đổi' })
                : t('subscription.admin.promoCreateSubmit', { defaultValue: 'Tạo khuyến mãi' })}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
