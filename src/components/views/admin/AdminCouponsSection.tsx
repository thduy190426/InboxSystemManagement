import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  CalendarClock,
  Check,
  Layers,
  Loader2,
  Lock,
  Pencil,
  Percent,
  Plus,
  Power,
  RefreshCw,
  Save,
  Tag,
  Trash2,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  adminCreateCoupon,
  adminDeleteCoupon,
  adminToggleCoupon,
  adminUpdateCoupon,
  fetchAdminCoupons,
  type AdminCouponPayload,
  type SubscriptionCoupon,
} from '../../../services/api/subscriptionApi'
import {
  formatPlanPriceVnd,
  type BillingCycle,
  type PlanTier,
} from '../../../utils/subscriptionPlans'
import {
  COUPON_LIMITS,
  normalizeCouponCodeInput,
  validateCouponForm,
  type CouponFieldErrorCode,
  type CouponFieldKey,
  type CouponFormValues,
} from '../../../utils/couponValidation'

const MODAL_EXIT_DURATION_MS = 180

type AdminCouponsSectionProps = {
  isOwner: boolean
  pushToast?: (message: string, tone?: 'info' | 'error') => void
}

function toDatetimeLocalValue(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatDateShort(iso?: string | null) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

function buildInitialCouponForm(coupon: SubscriptionCoupon | null): CouponFormValues {
  if (coupon) {
    return {
      code: coupon.code,
      descriptionVi: coupon.descriptionVi || '',
      descriptionEn: coupon.descriptionEn || '',
      discountType: coupon.discountType === 'fixed' ? 'fixed' : 'percent',
      discountValue: String(coupon.discountValue),
      maxDiscountAmount: coupon.maxDiscountAmount != null ? String(coupon.maxDiscountAmount) : '',
      minOrderAmount: String(coupon.minOrderAmount || 0),
      targetPlans: coupon.targetPlans.length ? [...coupon.targetPlans] : ['plus', 'pro'],
      targetCycles: coupon.targetCycles.length ? [...coupon.targetCycles] : ['monthly', 'yearly'],
      stackable: Boolean(coupon.stackable),
      maxUses: coupon.maxUses != null ? String(coupon.maxUses) : '',
      perUserLimit: String(coupon.perUserLimit || 1),
      startsAt: toDatetimeLocalValue(coupon.startsAt),
      endsAt: toDatetimeLocalValue(coupon.endsAt),
      isActive: Boolean(coupon.isActive),
    }
  }
  return {
    code: '',
    descriptionVi: '',
    descriptionEn: '',
    discountType: 'percent',
    discountValue: '10',
    maxDiscountAmount: '',
    minOrderAmount: '0',
    targetPlans: ['plus', 'pro'],
    targetCycles: ['monthly', 'yearly'],
    stackable: false,
    maxUses: '',
    perUserLimit: '1',
    startsAt: '',
    endsAt: '',
    isActive: true,
  }
}

export function AdminCouponsSection({ isOwner, pushToast }: AdminCouponsSectionProps) {
  const { t, i18n } = useTranslation('common')
  const { t: tAdmin } = useTranslation('admin')

  const [coupons, setCoupons] = useState<SubscriptionCoupon[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isClosing, setIsClosing] = useState(false)
  const [editingCoupon, setEditingCoupon] = useState<SubscriptionCoupon | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const closeTimerRef = useRef<number | null>(null)

  const [initialForm, setInitialForm] = useState<CouponFormValues>(() => buildInitialCouponForm(null))
  const [form, setForm] = useState<CouponFormValues>(() => buildInitialCouponForm(null))
  const [touched, setTouched] = useState<Partial<Record<CouponFieldKey, boolean>>>({})
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false)
  const [formError, setFormError] = useState('')

  const markTouched = useCallback((...keys: CouponFieldKey[]) => {
    setTouched((prev) => {
      let changed = false
      const next = { ...prev }
      for (const k of keys) {
        if (!next[k]) {
          next[k] = true
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [])

  const closeModal = useCallback(() => {
    if (closeTimerRef.current !== null || isSaving) return
    setIsClosing(true)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setIsClosing(false)
      setIsModalOpen(false)
    }, MODAL_EXIT_DURATION_MS)
  }, [isSaving])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (!isModalOpen) return undefined
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) {
        closeModal()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [closeModal, isModalOpen, isSaving])

  const loadCoupons = useCallback(async () => {
    setIsLoading(true)
    setLoadError('')
    try {
      const res = await fetchAdminCoupons()
      setCoupons(Array.isArray(res.coupons) ? res.coupons : [])
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : t('subscription.errors.loadCouponsFailed', { defaultValue: 'Không thể tải danh sách mã giảm giá' }),
      )
    } finally {
      setIsLoading(false)
    }
  }, [t])

  useEffect(() => {
    void loadCoupons()
  }, [loadCoupons])

  const existingCodes = useMemo(
    () => coupons.filter((c) => c.id !== editingCoupon?.id).map((c) => c.code),
    [coupons, editingCoupon],
  )

  const validation = useMemo(
    () =>
      validateCouponForm(form, {
        existingCodes,
        initialForm,
        isEditing: Boolean(editingCoupon),
      }),
    [editingCoupon, existingCodes, form, initialForm],
  )

  const canSave = validation.canSave && !isSaving && isOwner

  const getFieldErrorText = (code?: CouponFieldErrorCode) => {
    switch (code) {
      case 'codeRequired':
        return t('subscription.admin.couponCodeRequired', { defaultValue: 'Vui lòng nhập mã giảm giá' })
      case 'codeInvalid':
        return t('subscription.admin.couponCodeInvalid', {
          defaultValue: 'Mã giảm giá dài 3–32 ký tự, chỉ gồm chữ in hoa, số, dấu gạch ngang hoặc gạch dưới',
        })
      case 'codeDuplicate':
        return t('subscription.admin.couponCodeDuplicate', { defaultValue: 'Mã giảm giá này đã tồn tại' })
      case 'descTooLong':
        return t('subscription.admin.fieldMaxLenError', {
          max: COUPON_LIMITS.descMax,
          defaultValue: `Không được vượt quá ${COUPON_LIMITS.descMax} ký tự`,
        })
      case 'discountInvalid':
        return t('subscription.admin.promoValueInvalid', { defaultValue: 'Vui lòng nhập số nguyên hợp lệ' })
      case 'percentRange':
        return t('subscription.admin.couponPercentRangeError', {
          defaultValue: 'Phần trăm giảm giá phải từ 1% đến 100%',
        })
      case 'fixedRange':
        return t('subscription.admin.promoFixedRangeError', {
          defaultValue: 'Số tiền giảm phải từ 1.000₫ đến 100.000.000₫',
        })
      case 'maxDiscountInvalid':
        return t('subscription.admin.couponMaxDiscountInvalid', {
          defaultValue: 'Mức giảm tối đa phải là số nguyên lớn hơn 0 (hoặc để trống)',
        })
      case 'minOrderInvalid':
        return t('subscription.admin.couponMinOrderInvalid', {
          defaultValue: 'Đơn tối thiểu phải là số nguyên không âm',
        })
      case 'targetPlansRequired':
        return t('subscription.admin.promoSelectPlanError', { defaultValue: 'Chọn ít nhất 1 gói áp dụng' })
      case 'targetCyclesRequired':
        return t('subscription.admin.promoSelectCycleError', { defaultValue: 'Chọn ít nhất 1 chu kỳ áp dụng' })
      case 'maxUsesInvalid':
        return t('subscription.admin.couponMaxUsesInvalid', {
          defaultValue: 'Tổng lượt dùng tối đa phải là số nguyên từ 1 trở lên',
        })
      case 'perUserRange':
        return t('subscription.admin.couponPerUserRangeError', {
          defaultValue: 'Giới hạn / người dùng phải từ 1 đến 100',
        })
      case 'perUserExceedsMax':
        return t('subscription.admin.couponPerUserExceedsMax', {
          defaultValue: 'Giới hạn / người dùng không được lớn hơn tổng lượt dùng tối đa',
        })
      case 'dateInvalid':
        return t('subscription.admin.promoDateRequired', { defaultValue: 'Vui lòng chọn thời gian hợp lệ' })
      case 'endAfterStart':
        return t('subscription.admin.promoEndAfterStartError', {
          defaultValue: 'Thời gian kết thúc phải sau thời gian bắt đầu',
        })
      default:
        return ''
    }
  }

  const visibleError = (key: CouponFieldKey) => {
    const code = validation.errors[key]
    if (!code) return ''
    const isRelated =
      (key === 'endsAt' && Boolean(touched.startsAt)) ||
      (key === 'perUserLimit' && Boolean(touched.maxUses))
    if (hasAttemptedSubmit || touched[key] || isRelated) {
      return getFieldErrorText(code)
    }
    return ''
  }

  const openModalFor = (coupon: SubscriptionCoupon | null) => {
    if (!isOwner) return
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    const next = buildInitialCouponForm(coupon)
    setIsClosing(false)
    setEditingCoupon(coupon)
    setInitialForm(next)
    setForm(next)
    setTouched({})
    setHasAttemptedSubmit(false)
    setFormError('')
    setIsModalOpen(true)
  }

  const togglePlan = (tier: Exclude<PlanTier, 'free'>) => {
    setFormError('')
    markTouched('targetPlans')
    setForm((prev) => ({
      ...prev,
      targetPlans: prev.targetPlans.includes(tier)
        ? prev.targetPlans.filter((item) => item !== tier)
        : [...prev.targetPlans, tier],
    }))
  }

  const toggleCycle = (cycle: BillingCycle) => {
    setFormError('')
    markTouched('targetCycles')
    setForm((prev) => ({
      ...prev,
      targetCycles: prev.targetCycles.includes(cycle)
        ? prev.targetCycles.filter((item) => item !== cycle)
        : [...prev.targetCycles, cycle],
    }))
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setHasAttemptedSubmit(true)
    if (!canSave) return
    setFormError('')

    const startDate = form.startsAt ? new Date(form.startsAt) : null
    const endDate = form.endsAt ? new Date(form.endsAt) : null

    const payload: AdminCouponPayload = {
      code: validation.normalizedCode,
      descriptionVi: form.descriptionVi.trim() || null,
      descriptionEn: form.descriptionEn.trim() || null,
      discountType: form.discountType,
      discountValue: Number(form.discountValue.trim()),
      maxDiscountAmount: form.maxDiscountAmount.trim() ? Number(form.maxDiscountAmount.trim()) : null,
      minOrderAmount: form.minOrderAmount.trim() ? Number(form.minOrderAmount.trim()) : 0,
      targetPlans: form.targetPlans,
      targetCycles: form.targetCycles,
      stackable: form.stackable,
      maxUses: form.maxUses.trim() ? Number(form.maxUses.trim()) : null,
      perUserLimit: Number(form.perUserLimit.trim()),
      startsAt: startDate ? startDate.toISOString() : null,
      endsAt: endDate ? endDate.toISOString() : null,
      isActive: form.isActive,
    }

    setIsSaving(true)
    try {
      const res = editingCoupon
        ? await adminUpdateCoupon(editingCoupon.id, payload)
        : await adminCreateCoupon(payload)
      setCoupons(Array.isArray(res.coupons) ? res.coupons : coupons)
      setIsClosing(true)
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null
        setIsClosing(false)
        setIsModalOpen(false)
      }, MODAL_EXIT_DURATION_MS)
      pushToast?.(
        res.message ||
          (editingCoupon
            ? t('subscription.admin.couponUpdated', { defaultValue: 'Đã cập nhật mã giảm giá' })
            : t('subscription.admin.couponCreated', { defaultValue: 'Đã tạo mã giảm giá mới' })),
        'info',
      )
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t('subscription.errors.createCouponFailed', { defaultValue: 'Không thể lưu mã giảm giá' })
      setFormError(msg)
      pushToast?.(msg, 'error')
    } finally {
      setIsSaving(false)
    }
  }

  const handleToggle = async (coupon: SubscriptionCoupon) => {
    if (!isOwner || togglingId) return
    setTogglingId(coupon.id)
    try {
      const res = await adminToggleCoupon(coupon.id, !coupon.isActive)
      setCoupons(Array.isArray(res.coupons) ? res.coupons : coupons)
      pushToast?.(res.message || t('subscription.admin.couponToggled', { defaultValue: 'Đã đổi trạng thái mã giảm giá' }), 'info')
    } catch (err) {
      pushToast?.(
        err instanceof Error
          ? err.message
          : t('subscription.errors.toggleCouponFailed', { defaultValue: 'Không thể đổi trạng thái mã giảm giá' }),
        'error',
      )
    } finally {
      setTogglingId(null)
    }
  }

  const handleDelete = async (couponId: string) => {
    if (!isOwner || deletingId) return
    setDeletingId(couponId)
    try {
      const res = await adminDeleteCoupon(couponId)
      setCoupons(Array.isArray(res.coupons) ? res.coupons : coupons.filter((c) => c.id !== couponId))
      setConfirmDeleteId(null)
      pushToast?.(res.message || t('subscription.admin.couponDeleted', { defaultValue: 'Đã xóa mã giảm giá' }), 'info')
    } catch (err) {
      pushToast?.(
        err instanceof Error
          ? err.message
          : t('subscription.errors.deleteCouponFailed', { defaultValue: 'Không thể xóa mã giảm giá' }),
        'error',
      )
    } finally {
      setDeletingId(null)
    }
  }

  const getRuntimeStatusLabel = (status: string) => {
    switch (status) {
      case 'active':
        return t('subscription.admin.promoStatusActive', { defaultValue: 'Đang chạy' })
      case 'scheduled':
        return t('subscription.admin.promoStatusScheduled', { defaultValue: 'Sắp diễn ra' })
      case 'expired':
        return t('subscription.admin.promoStatusExpired', { defaultValue: 'Đã hết hạn' })
      case 'exhausted':
        return t('subscription.admin.couponStatusExhausted', { defaultValue: 'Hết lượt' })
      default:
        return t('subscription.admin.promoStatusDisabled', { defaultValue: 'Đã tắt' })
    }
  }

  const activeCount = coupons.filter((c) => c.runtimeStatus === 'active').length
  const ownerTooltip = !isOwner
    ? tAdmin('ownerOnlyActionTooltip', { defaultValue: 'Chỉ Chủ sở hữu (Owner) mới có quyền thực hiện thao tác này.' })
    : undefined

  const renderErr = (key: CouponFieldKey) => {
    const msg = visibleError(key)
    if (!msg) return null
    return (
      <small className="admin-sub-field__error" role="alert" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <AlertCircle size={12} aria-hidden="true" style={{ flexShrink: 0 }} />
        <span>{msg}</span>
      </small>
    )
  }

  return (
    <div className={`admin-content-section${!isOwner ? ' admin-plan-catalog-section is-readonly' : ''}`}>
      <div className="section-header">
        <div>
          <h2>
            <Tag size={20} aria-hidden="true" />
            <span>{t('subscription.admin.couponsTitle', { defaultValue: 'Mã giảm giá (Coupons)' })}</span>
            {activeCount > 0 ? (
              <span className="admin-promo-count-badge">
                {t('subscription.admin.couponsActiveCount', {
                  count: activeCount,
                  defaultValue: `${activeCount} đang hoạt động`,
                })}
              </span>
            ) : null}
          </h2>
          <p className="section-subtitle">
            {t('subscription.admin.couponsSubtitle', {
              defaultValue: 'Tạo và kiểm soát mã giảm giá nhập tại bước thanh toán nâng cấp gói',
            })}
          </p>
        </div>

        <div className="admin-coupon-header-actions">
          <button
            type="button"
            className="btn-secondary admin-coupon-refresh-btn"
            disabled={isLoading}
            onClick={() => void loadCoupons()}
            aria-label={t('actions.refresh', { defaultValue: 'Làm mới' })}
            title={t('actions.refresh', { defaultValue: 'Làm mới' })}
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : undefined} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn-primary admin-promo-create-btn"
            disabled={!isOwner}
            title={ownerTooltip}
            onClick={() => openModalFor(null)}
          >
            {!isOwner ? <Lock size={14} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
            <span>
              {!isOwner
                ? tAdmin('ownerOnlyLockedBadge', { defaultValue: 'Chỉ Owner' })
                : t('subscription.admin.createCouponBtn', { defaultValue: 'Tạo mã giảm giá' })}
            </span>
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="admin-empty-row admin-promo-empty" role="status">
          <Loader2 size={24} className="animate-spin" aria-hidden="true" />
          <p>{t('loading', { defaultValue: 'Đang tải danh sách mã giảm giá' })}</p>
        </div>
      ) : loadError ? (
        <div className="admin-empty-row admin-promo-empty" role="alert">
          <AlertCircle size={28} aria-hidden="true" />
          <p>{loadError}</p>
          <button type="button" className="btn-secondary" onClick={() => void loadCoupons()}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>{tAdmin('retryBtn', { defaultValue: 'Thử lại' })}</span>
          </button>
        </div>
      ) : coupons.length === 0 ? (
        <div className="admin-empty-row admin-promo-empty">
          <Tag size={32} aria-hidden="true" />
          <p>{t('subscription.admin.couponsEmpty', { defaultValue: 'Chưa có mã giảm giá nào.' })}</p>
        </div>
      ) : (
        <div className="admin-table-wrapper">
          <table className="admin-table">
            <thead>
              <tr>
                <th>{t('subscription.admin.couponColCode', { defaultValue: 'Mã' })}</th>
                <th>{t('subscription.admin.couponColDiscount', { defaultValue: 'Mức giảm' })}</th>
                <th>{t('subscription.admin.couponColScope', { defaultValue: 'Áp dụng' })}</th>
                <th>{t('subscription.admin.couponColUsage', { defaultValue: 'Lượt dùng' })}</th>
                <th>{t('subscription.admin.couponColPeriod', { defaultValue: 'Hiệu lực' })}</th>
                <th>{t('subscription.admin.couponColStatus', { defaultValue: 'Trạng thái' })}</th>
                <th>{t('subscription.admin.couponColActions', { defaultValue: 'Thao tác' })}</th>
              </tr>
            </thead>
            <tbody>
              {coupons.map((coupon) => {
                const isConfirmingDel = confirmDeleteId === coupon.id
                const isDeleting = deletingId === coupon.id
                const isToggling = togglingId === coupon.id
                return (
                  <tr key={coupon.id}>
                    <td>
                      <code className="admin-coupon-code-pill">{coupon.code}</code>
                      {coupon.descriptionVi || coupon.descriptionEn ? (
                        <div style={{ fontSize: 12, opacity: 0.72, marginTop: 4 }}>
                          {i18n.language.startsWith('en')
                            ? coupon.descriptionEn || coupon.descriptionVi
                            : coupon.descriptionVi || coupon.descriptionEn}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <strong>
                        {coupon.discountType === 'percent'
                          ? `-${coupon.discountValue}%`
                          : `-${formatPlanPriceVnd(coupon.discountValue, i18n.language)}`}
                      </strong>
                      {coupon.maxDiscountAmount ? (
                        <div style={{ fontSize: 11.5, opacity: 0.72 }}>
                          {t('subscription.admin.couponMaxCap', {
                            amount: formatPlanPriceVnd(coupon.maxDiscountAmount, i18n.language),
                            defaultValue: `Tối đa ${formatPlanPriceVnd(coupon.maxDiscountAmount, i18n.language)}`,
                          })}
                        </div>
                      ) : null}
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      {coupon.targetPlans.map((p) => p.toUpperCase()).join(', ')} ·{' '}
                      {coupon.targetCycles
                        .map((c) =>
                          c === 'yearly'
                            ? t('subscription.billing.yearly', { defaultValue: 'Hàng năm' })
                            : t('subscription.billing.monthly', { defaultValue: 'Hàng tháng' }),
                        )
                        .join(', ')}
                    </td>
                    <td style={{ fontSize: 12.5, fontVariantNumeric: 'tabular-nums' }}>
                      {coupon.maxUses != null ? `${coupon.usesCount} / ${coupon.maxUses}` : `${coupon.usesCount} / ∞`}
                    </td>
                    <td style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
                      {coupon.startsAt || coupon.endsAt
                        ? `${formatDateShort(coupon.startsAt)} → ${formatDateShort(coupon.endsAt)}`
                        : t('subscription.admin.couponNoExpiry', { defaultValue: 'Không giới hạn' })}
                    </td>
                    <td>
                      <span
                        className={`status-pill ${
                          coupon.runtimeStatus === 'active'
                            ? 'status-succeeded'
                            : coupon.runtimeStatus === 'scheduled'
                              ? 'status-pending'
                              : 'status-failed'
                        }`}
                      >
                        {getRuntimeStatusLabel(coupon.runtimeStatus)}
                      </span>
                    </td>
                    <td>
                      {isConfirmingDel ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn-secondary admin-promo-action-btn is-danger"
                            disabled={!isOwner || isDeleting}
                            title={t('actions.confirm', { defaultValue: 'Xác nhận xóa' })}
                            onClick={() => void handleDelete(coupon.id)}
                          >
                            {isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                          </button>
                          <button
                            type="button"
                            className="btn-secondary admin-promo-action-btn"
                            disabled={isDeleting}
                            title={t('actions.cancel', { defaultValue: 'Hủy' })}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className={`btn-secondary admin-promo-action-btn${coupon.isActive ? ' is-on' : ''}`}
                            disabled={!isOwner || isToggling}
                            title={
                              ownerTooltip ||
                              (coupon.isActive
                                ? t('subscription.admin.couponDisableBtn', { defaultValue: 'Tắt mã' })
                                : t('subscription.admin.couponEnableBtn', { defaultValue: 'Bật mã' }))
                            }
                            onClick={() => void handleToggle(coupon)}
                          >
                            {isToggling ? <Loader2 size={13} className="animate-spin" /> : <Power size={13} />}
                          </button>
                          <button
                            type="button"
                            className="btn-secondary admin-promo-action-btn"
                            disabled={!isOwner}
                            title={ownerTooltip || t('actions.edit', { defaultValue: 'Chỉnh sửa' })}
                            onClick={() => openModalFor(coupon)}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn-secondary admin-promo-action-btn is-danger"
                            disabled={!isOwner}
                            title={ownerTooltip || t('actions.delete', { defaultValue: 'Xóa' })}
                            onClick={() => setConfirmDeleteId(coupon.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {isModalOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              className={`sub-modal-backdrop${isClosing ? ' is-exiting' : ''}`}
              role="presentation"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget && !isSaving) {
                  closeModal()
                }
              }}
            >
              <div
                className="sub-modal admin-plan-edit-modal admin-promo-modal admin-coupon-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="admin-coupon-modal-title"
              >
                <div className="sub-modal__header">
                  <div>
                    <h2 id="admin-coupon-modal-title" className="sub-modal__title sub-modal__title--with-icon">
                      <span className="sub-modal__title-icon admin-promo-icon-badge">
                        <Tag size={18} aria-hidden="true" />
                      </span>
                      <span>
                        {editingCoupon
                          ? t('subscription.admin.editCouponTitle', { defaultValue: 'Chỉnh sửa mã giảm giá' })
                          : t('subscription.admin.createCouponTitle', { defaultValue: 'Tạo mã giảm giá mới' })}
                      </span>
                    </h2>
                    <p className="sub-modal__subtitle">
                      {t('subscription.admin.couponsSubtitle', {
                        defaultValue: 'Tạo và kiểm soát mã giảm giá nhập tại bước thanh toán nâng cấp gói',
                      })}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="sub-modal__close"
                    data-modal-close="true"
                    disabled={isSaving}
                    onClick={closeModal}
                    aria-label={t('actions.close', { defaultValue: 'Đóng' })}
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </div>

                <form onSubmit={handleSubmit} noValidate>
                  <div className="sub-modal__body admin-plan-edit-body">
                    {formError ? (
                      <div className="sub-modal-error" role="alert">
                        <AlertCircle size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
                        <span>{formError}</span>
                      </div>
                    ) : null}

                    <section className="admin-plan-section">
                      <h3 className="admin-plan-section__title">
                        <Tag size={15} aria-hidden="true" />
                        <span>{t('subscription.admin.couponInfoSection', { defaultValue: 'Thông tin mã giảm giá' })}</span>
                      </h3>
                      <div className="admin-plan-form-grid">
                        <label className="admin-sub-field">
                          <span>{t('subscription.admin.couponColCode', { defaultValue: 'Mã giảm giá' })} *</span>
                          <input
                            type="text"
                            maxLength={COUPON_LIMITS.codeMax}
                            value={form.code}
                            disabled={isSaving}
                            aria-invalid={Boolean(visibleError('code'))}
                            onChange={(e) => {
                              setFormError('')
                              markTouched('code')
                              setForm((prev) => ({ ...prev, code: normalizeCouponCodeInput(e.target.value) }))
                            }}
                            onBlur={() => markTouched('code')}
                            placeholder="WELCOME20"
                          />
                          {renderErr('code')}
                        </label>
                        <div className="admin-sub-field">
                          <span>{t('subscription.admin.couponDiscountType', { defaultValue: 'Loại giảm giá' })}</span>
                          <div className="admin-promo-segmented" role="group">
                            <button
                              type="button"
                              disabled={isSaving}
                              className={`admin-promo-segmented__btn${form.discountType === 'percent' ? ' is-active' : ''}`}
                              onClick={() => {
                                setFormError('')
                                markTouched('discountType', 'discountValue')
                                setForm((prev) => ({
                                  ...prev,
                                  discountType: 'percent',
                                  discountValue: prev.discountType === 'fixed' ? '10' : prev.discountValue,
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
                                setFormError('')
                                markTouched('discountType', 'discountValue')
                                setForm((prev) => ({
                                  ...prev,
                                  discountType: 'fixed',
                                  discountValue: prev.discountType === 'percent' ? '15000' : prev.discountValue,
                                }))
                              }}
                            >
                              {t('subscription.admin.promoTypeFixed', { defaultValue: 'Số tiền cố định (VND)' })}
                            </button>
                          </div>
                        </div>
                        <label className="admin-sub-field">
                          <span>{t('subscription.admin.couponDescVi', { defaultValue: 'Mô tả (Tiếng Việt)' })}</span>
                          <input
                            type="text"
                            maxLength={COUPON_LIMITS.descMax}
                            value={form.descriptionVi}
                            disabled={isSaving}
                            aria-invalid={Boolean(visibleError('descriptionVi'))}
                            onChange={(e) => {
                              setFormError('')
                              markTouched('descriptionVi')
                              setForm((prev) => ({ ...prev, descriptionVi: e.target.value }))
                            }}
                            onBlur={() => markTouched('descriptionVi')}
                            placeholder="Ưu đãi chào mừng"
                          />
                          {renderErr('descriptionVi')}
                        </label>
                        <label className="admin-sub-field">
                          <span>{t('subscription.admin.couponDescEn', { defaultValue: 'Mô tả (Tiếng Anh)' })}</span>
                          <input
                            type="text"
                            maxLength={COUPON_LIMITS.descMax}
                            value={form.descriptionEn}
                            disabled={isSaving}
                            aria-invalid={Boolean(visibleError('descriptionEn'))}
                            onChange={(e) => {
                              setFormError('')
                              markTouched('descriptionEn')
                              setForm((prev) => ({ ...prev, descriptionEn: e.target.value }))
                            }}
                            onBlur={() => markTouched('descriptionEn')}
                            placeholder="Welcome discount"
                          />
                          {renderErr('descriptionEn')}
                        </label>
                      </div>
                    </section>

                    <section className="admin-plan-section">
                      <h3 className="admin-plan-section__title">
                        <Percent size={15} aria-hidden="true" />
                        <span>{t('subscription.admin.promoDiscountSection', { defaultValue: 'Mức giảm giá' })}</span>
                      </h3>
                      <div className="admin-plan-form-grid--3">
                        <label className="admin-sub-field">
                          <span>
                            {form.discountType === 'percent'
                              ? t('subscription.admin.couponValuePercent', { defaultValue: 'Phần trăm giảm (1–100%)' })
                              : t('subscription.admin.promoValueFixed', { defaultValue: 'Số tiền giảm (VND)' })} *
                          </span>
                          <input
                            type="number"
                            min={form.discountType === 'percent' ? COUPON_LIMITS.percentMin : COUPON_LIMITS.fixedMin}
                            max={form.discountType === 'percent' ? COUPON_LIMITS.percentMax : COUPON_LIMITS.fixedMax}
                            step={form.discountType === 'percent' ? 1 : 1000}
                            value={form.discountValue}
                            disabled={isSaving}
                            aria-invalid={Boolean(visibleError('discountValue'))}
                            onChange={(e) => {
                              setFormError('')
                              markTouched('discountValue')
                              setForm((prev) => ({ ...prev, discountValue: e.target.value }))
                            }}
                            onBlur={() => markTouched('discountValue')}
                          />
                          {renderErr('discountValue')}
                        </label>
                        <label className="admin-sub-field">
                          <span>{t('subscription.admin.couponMaxDiscount', { defaultValue: 'Giảm tối đa (VND)' })}</span>
                          <input
                            type="number"
                            min={1}
                            max={COUPON_LIMITS.fixedMax}
                            value={form.maxDiscountAmount}
                            disabled={isSaving}
                            aria-invalid={Boolean(visibleError('maxDiscountAmount'))}
                            onChange={(e) => {
                              setFormError('')
                              markTouched('maxDiscountAmount')
                              setForm((prev) => ({ ...prev, maxDiscountAmount: e.target.value }))
                            }}
                            onBlur={() => markTouched('maxDiscountAmount')}
                            placeholder={t('subscription.admin.couponNoExpiry', { defaultValue: 'Không giới hạn' })}
                          />
                          {renderErr('maxDiscountAmount')}
                        </label>
                        <label className="admin-sub-field">
                          <span>{t('subscription.admin.couponMinOrder', { defaultValue: 'Đơn tối thiểu (VND)' })}</span>
                          <input
                            type="number"
                            min={0}
                            max={COUPON_LIMITS.fixedMax}
                            value={form.minOrderAmount}
                            disabled={isSaving}
                            aria-invalid={Boolean(visibleError('minOrderAmount'))}
                            onChange={(e) => {
                              setFormError('')
                              markTouched('minOrderAmount')
                              setForm((prev) => ({ ...prev, minOrderAmount: e.target.value }))
                            }}
                            onBlur={() => markTouched('minOrderAmount')}
                          />
                          {renderErr('minOrderAmount')}
                        </label>
                      </div>
                    </section>

                    <section className="admin-plan-section">
                      <h3 className="admin-plan-section__title">
                        <Layers size={15} aria-hidden="true" />
                        <span>{t('subscription.admin.promoScopeSection', { defaultValue: 'Phạm vi áp dụng' })}</span>
                      </h3>
                      <div className="admin-plan-form-grid">
                        <div className="admin-sub-field">
                          <span>{t('subscription.admin.couponTargetPlans', { defaultValue: 'Gói áp dụng' })}</span>
                          <div className="admin-plan-toggles-grid">
                            {(['plus', 'pro'] as const).map((tier) => (
                              <label key={tier} className="admin-plan-toggle-card">
                                <input
                                  type="checkbox"
                                  checked={form.targetPlans.includes(tier)}
                                  disabled={isSaving}
                                  onChange={() => togglePlan(tier)}
                                />
                                <span>{tier.toUpperCase()}</span>
                              </label>
                            ))}
                          </div>
                          {renderErr('targetPlans')}
                        </div>
                        <div className="admin-sub-field">
                          <span>{t('subscription.admin.couponTargetCycles', { defaultValue: 'Chu kỳ áp dụng' })}</span>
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
                          {renderErr('targetCycles')}
                        </div>
                      </div>
                    </section>

                    <section className="admin-plan-section">
                      <h3 className="admin-plan-section__title">
                        <CalendarClock size={15} aria-hidden="true" />
                        <span>{t('subscription.admin.promoScheduleSection', { defaultValue: 'Thời gian & giới hạn' })}</span>
                      </h3>
                      <div className="admin-plan-form-grid">
                        <label className="admin-sub-field">
                          <span>{t('subscription.admin.couponMaxUses', { defaultValue: 'Tổng lượt dùng tối đa' })}</span>
                          <input
                            type="number"
                            min={1}
                            value={form.maxUses}
                            disabled={isSaving}
                            aria-invalid={Boolean(visibleError('maxUses'))}
                            onChange={(e) => {
                              setFormError('')
                              markTouched('maxUses')
                              setForm((prev) => ({ ...prev, maxUses: e.target.value }))
                            }}
                            onBlur={() => markTouched('maxUses')}
                            placeholder={t('subscription.admin.couponNoExpiry', { defaultValue: 'Không giới hạn' })}
                          />
                          {renderErr('maxUses')}
                        </label>
                        <label className="admin-sub-field">
                          <span>{t('subscription.admin.couponPerUserLimit', { defaultValue: 'Giới hạn / người dùng' })} *</span>
                          <input
                            type="number"
                            min={COUPON_LIMITS.perUserMin}
                            max={COUPON_LIMITS.perUserMax}
                            value={form.perUserLimit}
                            disabled={isSaving}
                            aria-invalid={Boolean(visibleError('perUserLimit'))}
                            onChange={(e) => {
                              setFormError('')
                              markTouched('perUserLimit')
                              setForm((prev) => ({ ...prev, perUserLimit: e.target.value }))
                            }}
                            onBlur={() => markTouched('perUserLimit')}
                          />
                          {renderErr('perUserLimit')}
                        </label>
                        <label className="admin-sub-field">
                          <span>{t('subscription.admin.couponStartsAt', { defaultValue: 'Bắt đầu từ' })}</span>
                          <input
                            type="datetime-local"
                            value={form.startsAt}
                            disabled={isSaving}
                            aria-invalid={Boolean(visibleError('startsAt'))}
                            onChange={(e) => {
                              setFormError('')
                              markTouched('startsAt')
                              setForm((prev) => ({ ...prev, startsAt: e.target.value }))
                            }}
                            onBlur={() => markTouched('startsAt')}
                          />
                          {renderErr('startsAt')}
                        </label>
                        <label className="admin-sub-field">
                          <span>{t('subscription.admin.couponEndsAt', { defaultValue: 'Kết thúc lúc' })}</span>
                          <input
                            type="datetime-local"
                            value={form.endsAt}
                            disabled={isSaving}
                            aria-invalid={Boolean(visibleError('endsAt'))}
                            onChange={(e) => {
                              setFormError('')
                              markTouched('endsAt')
                              setForm((prev) => ({ ...prev, endsAt: e.target.value }))
                            }}
                            onBlur={() => markTouched('endsAt')}
                          />
                          {renderErr('endsAt')}
                        </label>
                      </div>

                      <div className="admin-coupon-toggles-row">
                        <label className="admin-plan-toggle-card">
                          <input
                            type="checkbox"
                            checked={form.stackable}
                            disabled={isSaving}
                            onChange={(e) => setForm((prev) => ({ ...prev, stackable: e.target.checked }))}
                          />
                          <span>{t('subscription.admin.couponStackable', { defaultValue: 'Cho phép cộng dồn khuyến mãi lễ' })}</span>
                        </label>
                        <label className="admin-plan-toggle-card">
                          <input
                            type="checkbox"
                            checked={form.isActive}
                            disabled={isSaving}
                            onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                          />
                          <span>{t('subscription.admin.couponActiveNow', { defaultValue: 'Kích hoạt ngay' })}</span>
                        </label>
                      </div>
                    </section>
                  </div>

                  <div className="sub-modal__footer">
                    <button
                      type="button"
                      className="sub-btn sub-btn--danger"
                      disabled={isSaving}
                      onClick={closeModal}
                    >
                      <X size={15} aria-hidden="true" />
                      <span>{t('actions.cancel', { defaultValue: 'Hủy' })}</span>
                    </button>
                    <button
                      type="submit"
                      className={`sub-btn sub-btn--primary sub-btn--save${canSave ? ' is-ready' : ''}`}
                      data-modal-confirm="true"
                      disabled={!canSave}
                    >
                      {isSaving ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
                      <span>
                        {isSaving
                          ? t('saving', { defaultValue: 'Đang lưu' })
                          : editingCoupon
                            ? t('actions.save', { defaultValue: 'Lưu thay đổi' })
                            : t('subscription.admin.createCouponBtn', { defaultValue: 'Tạo mã giảm giá' })}
                      </span>
                    </button>
                  </div>
                </form>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
