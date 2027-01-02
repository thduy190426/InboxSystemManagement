import '../../styles/core/subscriptions-redesign.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useFocusTrap } from '../../hooks/ui/useFocusTrap'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Crown,
  FlaskConical,
  Gift,
  Info,
  Loader2,
  Receipt,
  ShieldCheck,
  Sparkles,
  Tag,
  TicketPercent,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  PLAN_RANK,
  SUBSCRIPTION_PLANS,
  createIdempotencyKey,
  formatPlanPriceVnd,
  getActivePlanPromotion,
  getLocalizedPlanDescription,
  getLocalizedPlanName,
  getLocalizedPromotionName,
  getPlanPriceFromCatalog,
  normalizePlanTier,
  type BillingCycle,
  type PlanTier,
  type SubscriptionPlanDefinition,
  type SubscriptionUpgradeDetail,
} from '../../utils/subscriptionPlans'
import {
  checkoutSubscriptionApi,
  quoteSubscriptionCheckoutApi,
  scheduleSubscriptionPlanChangeApi,
  type CheckoutQuoteResponse,
  type PaymentProviderId,
  type SubscriptionRecord,
  type SubscriptionSummary,
} from '../../services/api/subscriptionApi'
import { ApiRequestError } from '../../services/api/apiClient'
import { localizeServerMessage } from '../../utils/localizeServerMessage'

type SubscriptionUpgradeModalProps = {
  isOpen: boolean
  onClose: () => void
  currentTier: PlanTier
  activeSubscription?: SubscriptionRecord | null
  isRoleBypass?: boolean
  plans?: readonly SubscriptionPlanDefinition[]
  initialDetail?: SubscriptionUpgradeDetail | null
  onUpgraded: (summary: SubscriptionSummary) => void
  pushToast?: (message: string, tone?: 'info' | 'error') => void
}

function formatDateDdMmYyyy(value?: string | null): string | null {
  if (!value) return null
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return null
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

function getActivePaidTier(sub?: SubscriptionRecord | null): Exclude<PlanTier, 'free'> | null {
  if (!sub || sub.status !== 'active') return null
  const tier = normalizePlanTier(sub.planTier)
  if (tier === 'free') return null
  if (sub.currentPeriodEnd && new Date(sub.currentPeriodEnd).getTime() <= Date.now()) {
    return null
  }
  return tier
}

const MODAL_EXIT_MS = 180

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export function SubscriptionUpgradeModal({
  isOpen,
  onClose,
  currentTier,
  activeSubscription = null,
  isRoleBypass = false,
  plans = SUBSCRIPTION_PLANS,
  initialDetail,
  onUpgraded,
  pushToast,
}: SubscriptionUpgradeModalProps) {
  const { t, i18n } = useTranslation('common')
  const [isMounted, setIsMounted] = useState(isOpen)
  const [isExiting, setIsExiting] = useState(false)
  const [step, setStep] = useState<'select' | 'confirm'>('select')
  const [stepDirection, setStepDirection] = useState<'forward' | 'backward'>('forward')
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly')
  const [selectedTier, setSelectedTier] = useState<Exclude<PlanTier, 'free'>>('plus')
  const [selectedProvider, setSelectedProvider] = useState<PaymentProviderId>('sandbox')
  const [couponInput, setCouponInput] = useState('')
  const [appliedCouponCode, setAppliedCouponCode] = useState('')
  const [quote, setQuote] = useState<CheckoutQuoteResponse | null>(null)
  const [isQuoting, setIsQuoting] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const idempotencyKeyRef = useRef<string>('')
  const dialogRef = useRef<HTMLDivElement>(null)
  useFocusTrap(dialogRef, isMounted && !isExiting, {
    onEscape: () => {
      if (!isSubmitting) {
        onClose()
      }
    },
  })

  const normalizedCurrent = normalizePlanTier(currentTier)
  const activePaidTier = getActivePaidTier(activeSubscription)
  const effectiveDefaultTier = useMemo<Exclude<PlanTier, 'free'>>(() => {
    const requested = initialDetail?.requiredTier
    if (requested === 'pro') return 'pro'
    if (requested === 'plus' && PLAN_RANK[activePaidTier ?? normalizedCurrent] <= PLAN_RANK.plus) return 'plus'
    if ((activePaidTier ?? normalizedCurrent) === 'plus') return 'pro'
    if (activePaidTier === 'pro') return 'pro'
    return 'plus'
  }, [initialDetail?.requiredTier, normalizedCurrent, activePaidTier])

  useEffect(() => {
    if (isOpen) {
      setIsMounted(true)
      setIsExiting(false)
      setStep('select')
      setStepDirection('forward')
      setSelectedTier(effectiveDefaultTier)
      setCouponInput('')
      setAppliedCouponCode('')
      setQuote(null)
      setSelectedProvider('sandbox')
      setErrorMessage(null)
      setIsSubmitting(false)
      idempotencyKeyRef.current = createIdempotencyKey('sub')
      return
    }
    if (!isMounted) return
    if (prefersReducedMotion()) {
      setIsMounted(false)
      setIsExiting(false)
      return
    }
    setIsExiting(true)
    const timer = window.setTimeout(() => {
      setIsMounted(false)
      setIsExiting(false)
    }, MODAL_EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [isOpen, isMounted, effectiveDefaultTier])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isSubmitting, onClose])

  useEffect(() => {
    if (!isOpen || step !== 'confirm') return
    let cancelled = false
    setIsQuoting(true)
    void quoteSubscriptionCheckoutApi({
      planTier: selectedTier,
      billingCycle,
      ...(appliedCouponCode ? { couponCode: appliedCouponCode } : {}),
    })
      .then((res) => {
        if (cancelled) return
        setQuote(res)
        if (res.providers.length > 0 && !res.providers.some((p) => p.id === selectedProvider)) {
          setSelectedProvider(res.providers[0].id)
        }
      })
      .catch(() => {
        if (!cancelled) setQuote(null)
      })
      .finally(() => {
        if (!cancelled) setIsQuoting(false)
      })
    return () => {
      cancelled = true
    }
  }, [isOpen, step, selectedTier, billingCycle, appliedCouponCode, selectedProvider])

  if (!isMounted || typeof document === 'undefined') return null

  const selectedPlan = plans.find((plan) => plan.id === selectedTier) ?? plans[1] ?? SUBSCRIPTION_PLANS[1]
  const selectedBasePrice = getPlanPriceFromCatalog(selectedPlan, billingCycle)
  const selectedPromo = getActivePlanPromotion(selectedPlan, billingCycle)
  const fallbackPrice = selectedPromo ? selectedPromo.finalAmount : selectedBasePrice
  const selectedPrice = quote ? quote.finalAmount : fallbackPrice
  const availableProviders = quote?.providers?.length ? quote.providers : [{ id: 'sandbox' as PaymentProviderId, label: 'Sandbox', mode: 'instant' as const, configured: true }]
  const isLifetimeActive = Boolean(activePaidTier && (!activeSubscription?.currentPeriodEnd || activeSubscription?.billingCycle === 'lifetime'))
  const currentActiveCycle = activeSubscription?.billingCycle
  const isDowngrade = activePaidTier
    ? PLAN_RANK[selectedTier] < PLAN_RANK[activePaidTier]
    : !isRoleBypass && PLAN_RANK[selectedTier] < PLAN_RANK[normalizedCurrent]
  const isSameTierDifferentCycle = Boolean(
    activePaidTier &&
      !isLifetimeActive &&
      activePaidTier === selectedTier &&
      currentActiveCycle !== billingCycle,
  )
  const isCurrentActiveSame = Boolean(
    activePaidTier === selectedTier && (isLifetimeActive || currentActiveCycle === billingCycle),
  )
  const isScheduledChange = Boolean(
    activePaidTier && !isLifetimeActive && (isDowngrade || isSameTierDifferentCycle),
  )
  const isSelectionBlocked = isCurrentActiveSame || (isDowngrade && isLifetimeActive)
  const activePeriodEndLabel = formatDateDdMmYyyy(activeSubscription?.currentPeriodEnd)

  const featureLabel = initialDetail?.feature
    ? t(`subscription.features.${initialDetail.feature}`, { defaultValue: '' })
    : ''

  async function handleConfirmCheckout() {
    if (isSubmitting || isSelectionBlocked) return
    setIsSubmitting(true)
    setErrorMessage(null)
    try {
      if (isScheduledChange) {
        const res = await scheduleSubscriptionPlanChangeApi({
          planTier: selectedTier,
          billingCycle,
        })
        onUpgraded(res.subscription)
        pushToast?.(localizeServerMessage(res.message, i18n.language), 'info')
        onClose()
        return
      }
      const response = await checkoutSubscriptionApi({
        planTier: selectedTier,
        billingCycle,
        provider: selectedProvider,
        ...(quote?.couponCode ? { couponCode: quote.couponCode } : {}),
        idempotencyKey: idempotencyKeyRef.current || createIdempotencyKey('sub'),
      })
      onUpgraded(response.subscription)
      if (response.pending && response.checkoutUrl) {
        pushToast?.(localizeServerMessage(response.message, i18n.language), 'info')
        window.location.assign(response.checkoutUrl)
        return
      }
      pushToast?.(
        localizeServerMessage(response.message, i18n.language) ||
          t('subscription.toast.upgraded', {
            tier: t(`subscription.tiers.${selectedTier}.name`),
            defaultValue: `Đã kích hoạt gói ${selectedTier.toUpperCase()} thành công`,
          }),
        'info',
      )
      onClose()
    } catch (error) {
      const message =
        error instanceof ApiRequestError
          ? localizeServerMessage(error.message, i18n.language)
          : t('subscription.errors.checkoutFailed', { defaultValue: 'Không thể nâng cấp gói đăng ký' })
      setErrorMessage(message)
      pushToast?.(message, 'error')
      if (error instanceof ApiRequestError && error.status >= 400 && error.status < 500) {
        idempotencyKeyRef.current = createIdempotencyKey('sub')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return createPortal(
    <div
      className={`sub-modal-backdrop${isExiting ? ' is-exiting' : ''}`}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
          onClose()
        }
      }}
    >
      <div
        ref={dialogRef}
        className="sub-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sub-modal-title"
      >
        <div className="sub-modal__header">
          <div>
            <h2 id="sub-modal-title" className="sub-modal__title sub-modal__title--with-icon">
              <span className="sub-modal__title-icon" aria-hidden="true">
                {step === 'select' ? <Crown size={18} /> : <CreditCard size={18} />}
              </span>
              <span>
                {step === 'select'
                  ? t('subscription.modal.title', { defaultValue: 'Nâng cấp gói đăng ký' })
                  : t('subscription.modal.confirmTitle', { defaultValue: 'Xác nhận thanh toán' })}
              </span>
            </h2>
            <p className="sub-modal__subtitle">
              {initialDetail?.message ||
                (featureLabel
                  ? t('subscription.modal.featurePrompt', {
                      feature: featureLabel,
                      defaultValue: `Mở khóa thêm giới hạn cho tính năng ${featureLabel}.`,
                    })
                  : t('subscription.modal.subtitle', {
                      defaultValue: 'Mở rộng giới hạn tin nhắn, bài đăng, nhóm và tùy biến giao diện.',
                    }))}
            </p>
          </div>
          <button
            type="button"
            className="sub-modal__close"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label={t('actions.close', { defaultValue: 'Đóng' })}
          >
            <X size={18} />
          </button>
        </div>

        <div className="sub-modal__body">
          <div key={step} className={`sub-modal-step is-${stepDirection}`}>
          {step === 'select' ? (
            <>
              <div className="sub-billing-switch" role="group" aria-label={t('subscription.billing.label', { defaultValue: 'Chu kỳ thanh toán' })}>
                <button
                  type="button"
                  className={`sub-billing-switch__btn ${billingCycle === 'monthly' ? 'is-active' : ''}`}
                  onClick={() => {
                    if (billingCycle !== 'monthly') {
                      setBillingCycle('monthly')
                      idempotencyKeyRef.current = createIdempotencyKey('sub')
                    }
                  }}
                >
                  {t('subscription.billing.monthly', { defaultValue: 'Hàng tháng' })}
                </button>
                <button
                  type="button"
                  className={`sub-billing-switch__btn ${billingCycle === 'yearly' ? 'is-active' : ''}`}
                  onClick={() => {
                    if (billingCycle !== 'yearly') {
                      setBillingCycle('yearly')
                      idempotencyKeyRef.current = createIdempotencyKey('sub')
                    }
                  }}
                >
                  {t('subscription.billing.yearly', { defaultValue: 'Hàng năm' })}
                  <span className="sub-billing-switch__save">
                    -{plans.find((p) => p.id === selectedTier)?.yearlyDiscountPercent ?? 17}%
                  </span>
                </button>
              </div>

              <div className="sub-modal-grid">
                {(['plus', 'pro'] as const).map((tierId) => {
                  const plan = plans.find((item) => item.id === tierId) ?? SUBSCRIPTION_PLANS.find((item) => item.id === tierId)!
                  const basePrice = getPlanPriceFromCatalog(plan, billingCycle)
                  const activePromo = getActivePlanPromotion(plan, billingCycle)
                  const price = activePromo ? activePromo.finalAmount : basePrice
                  const planName = getLocalizedPlanName(plan, t, i18n.language)
                  const planDesc = getLocalizedPlanDescription(plan, i18n.language)
                  const isSelected = selectedTier === tierId
                  const isCardSameExact = Boolean(
                    activePaidTier === tierId && (isLifetimeActive || currentActiveCycle === billingCycle),
                  )
                  const isCardDowngrade = activePaidTier
                    ? PLAN_RANK[tierId] < PLAN_RANK[activePaidTier]
                    : !isRoleBypass && PLAN_RANK[tierId] < PLAN_RANK[normalizedCurrent]
                  const isCardCycleSwitch = Boolean(
                    activePaidTier === tierId && !isLifetimeActive && currentActiveCycle !== billingCycle,
                  )
                  const disabled = isCardSameExact || (isCardDowngrade && isLifetimeActive)
                  const Icon = tierId === 'pro' ? Crown : Sparkles

                  return (
                    <button
                      key={tierId}
                      type="button"
                      disabled={disabled}
                      className={`sub-modal-plan ${isSelected ? 'is-selected' : ''} ${disabled ? 'is-disabled' : ''} ${isCardSameExact ? 'is-active-current' : ''}`}
                      onClick={() => {
                        setSelectedTier(tierId)
                        idempotencyKeyRef.current = createIdempotencyKey('sub')
                      }}
                    >
                      <div className="sub-modal-plan__top">
                        <span className={`sub-modal-plan__icon sub-modal-plan__icon--${tierId}`}>
                          <Icon size={16} />
                        </span>
                        <span className="sub-modal-plan__name">
                          {planName}
                        </span>
                        {isCardSameExact ? (
                          <span className="sub-modal-plan__tag is-current">
                            {t('subscription.current', { defaultValue: 'Hiện tại' })}
                          </span>
                        ) : isCardCycleSwitch ? (
                          <span className="sub-modal-plan__tag">
                            {t('subscription.modal.switchCycleTag', { defaultValue: 'Đổi chu kỳ' })}
                          </span>
                        ) : isCardDowngrade && !isLifetimeActive ? (
                          <span className="sub-modal-plan__tag">
                            {t('subscription.modal.downgradeTag', { defaultValue: 'Hạ gói cuối kỳ' })}
                          </span>
                        ) : plan.highlighted ? (
                          <span className="sub-modal-plan__tag">
                            {t('subscription.popular', { defaultValue: 'Phổ biến' })}
                          </span>
                        ) : null}
                      </div>
                      {planDesc ? <p className="sub-modal-plan__desc">{planDesc}</p> : null}
                      <div className="sub-modal-plan__price">
                        <strong>{formatPlanPriceVnd(price, i18n.language)}</strong>
                        <span>
                          /
                          {billingCycle === 'yearly'
                            ? t('subscription.billing.perYear', { defaultValue: 'năm' })
                            : t('subscription.billing.perMonth', { defaultValue: 'tháng' })}
                        </span>
                        {activePromo ? (
                          <span className="sub-promo-price-meta">
                            <span className="admin-promo-price-old">
                              {formatPlanPriceVnd(activePromo.originalAmount, i18n.language)}
                            </span>
                            <span className="admin-promo-pill-inline">
                              -{activePromo.discountPercent}%
                            </span>
                          </span>
                        ) : null}
                      </div>
                      {activePromo ? (
                        <div className="sub-modal-plan__promo-tag">
                          <Gift size={12} />
                          <span>{getLocalizedPromotionName(activePromo, i18n.language)}</span>
                        </div>
                      ) : null}
                      <ul className="sub-modal-plan__features">
                        <li>
                          <Check size={14} className="sub-feature-icon is-included" aria-hidden="true" />
                          <span>
                            {plan.entitlements.maxPinnedConversations === null
                              ? t('subscription.bullets.pinnedUnlimited', { defaultValue: 'Ghim hội thoại không giới hạn' })
                              : t('subscription.bullets.pinned', {
                                  count: plan.entitlements.maxPinnedConversations,
                                  defaultValue: `Tối đa ${plan.entitlements.maxPinnedConversations} hội thoại ghim`,
                                })}
                          </span>
                        </li>
                        <li>
                          <Check size={14} className="sub-feature-icon is-included" aria-hidden="true" />
                          <span>
                            {t('subscription.bullets.upload', {
                              size: plan.entitlements.maxAttachmentSizeMB,
                              defaultValue: `Tải tệp tới ${plan.entitlements.maxAttachmentSizeMB}MB`,
                            })}
                          </span>
                        </li>
                        <li>
                          <Check size={14} className="sub-feature-icon is-included" aria-hidden="true" />
                          <span>
                            {t('subscription.bullets.post', {
                              media: plan.entitlements.maxPostMedia,
                              chars: plan.entitlements.maxPostLength,
                              defaultValue: `Bài đăng ${plan.entitlements.maxPostMedia} ảnh/video · ${plan.entitlements.maxPostLength} ký tự`,
                            })}
                          </span>
                        </li>
                        <li>
                          <Check size={14} className="sub-feature-icon is-included" aria-hidden="true" />
                          <span>
                            {t('subscription.bullets.group', {
                              count: plan.entitlements.maxGroupMembers,
                              defaultValue: `Nhóm tối đa ${plan.entitlements.maxGroupMembers} thành viên`,
                            })}
                          </span>
                        </li>
                        <li>
                          <Check size={14} className="sub-feature-icon is-included" aria-hidden="true" />
                          <span>
                            {plan.entitlements.maxFloatingBubblesMobile <= 0
                              ? t('subscription.bullets.bubblesDesktopOnly', {
                                  desktop: plan.entitlements.maxFloatingBubblesDesktop,
                                  defaultValue: `Bong bóng chat: ${plan.entitlements.maxFloatingBubblesDesktop} (PC) · Không hỗ trợ Mobile`,
                                })
                              : t('subscription.bullets.bubbles', {
                                  desktop: plan.entitlements.maxFloatingBubblesDesktop,
                                  mobile: plan.entitlements.maxFloatingBubblesMobile,
                                  defaultValue: `Bong bóng chat: ${plan.entitlements.maxFloatingBubblesDesktop} (PC) / ${plan.entitlements.maxFloatingBubblesMobile} (Mobile)`,
                                })}
                          </span>
                        </li>
                        <li className={plan.entitlements.maxStoryHighlights === 0 ? 'is-excluded' : ''}>
                          {plan.entitlements.maxStoryHighlights === 0 ? (
                            <X size={14} className="sub-feature-icon is-excluded" aria-hidden="true" />
                          ) : (
                            <Check size={14} className="sub-feature-icon is-included" aria-hidden="true" />
                          )}
                          <span>
                            {plan.entitlements.maxStoryHighlights === 0
                              ? t('subscription.bullets.highlightsLocked', { defaultValue: 'Tin nổi bật (Highlights)' })
                              : plan.entitlements.maxStoryHighlights === null
                                ? t('subscription.bullets.highlightsUnlimited', { defaultValue: 'Tin nổi bật không giới hạn' })
                                : t('subscription.bullets.highlights', {
                                    count: plan.entitlements.maxStoryHighlights,
                                    defaultValue: `Tối đa ${plan.entitlements.maxStoryHighlights} Tin nổi bật`,
                                  })}
                          </span>
                        </li>
                        <li className={plan.entitlements.customChatTheme ? '' : 'is-excluded'}>
                          {plan.entitlements.customChatTheme ? (
                            <Check size={14} className="sub-feature-icon is-included" aria-hidden="true" />
                          ) : (
                            <X size={14} className="sub-feature-icon is-excluded" aria-hidden="true" />
                          )}
                          <span>{t('subscription.bullets.theme', { defaultValue: 'Tùy chỉnh màu nền chat riêng' })}</span>
                        </li>
                        <li className={plan.entitlements.tierBadge ? '' : 'is-excluded'}>
                          {plan.entitlements.tierBadge ? (
                            <Check size={14} className="sub-feature-icon is-included" aria-hidden="true" />
                          ) : (
                            <X size={14} className="sub-feature-icon is-excluded" aria-hidden="true" />
                          )}
                          <span>{t('subscription.bullets.badge', { defaultValue: 'Huy hiệu thành viên nổi bật' })}</span>
                        </li>
                        <li className={plan.entitlements.prioritySupport ? '' : 'is-excluded'}>
                          {plan.entitlements.prioritySupport ? (
                            <Check size={14} className="sub-feature-icon is-included" aria-hidden="true" />
                          ) : (
                            <X size={14} className="sub-feature-icon is-excluded" aria-hidden="true" />
                          )}
                          <span>{t('subscription.bullets.priority', { defaultValue: 'Hỗ trợ ưu tiên (Priority)' })}</span>
                        </li>
                      </ul>
                    </button>
                  )
                })}
              </div>

              {isCurrentActiveSame && activePaidTier ? (
                <div className="sub-modal-notice">
                  <ShieldCheck size={16} />
                  <span>
                    {!activePeriodEndLabel
                      ? t('subscription.modal.alreadyActiveLifetimeNotice', {
                          tier: getLocalizedPlanName(selectedPlan, t, i18n.language),
                          defaultValue: `Gói ${activePaidTier.toUpperCase()} của bạn đang có hiệu lực vĩnh viễn.`,
                        })
                      : activeSubscription?.cancelAtPeriodEnd
                        ? t('subscription.modal.alreadyActiveCanceledNotice', {
                            tier: getLocalizedPlanName(selectedPlan, t, i18n.language),
                            date: activePeriodEndLabel,
                            defaultValue: `Gói ${activePaidTier.toUpperCase()} đã tắt tự gia hạn và vẫn giữ quyền lợi đến ${activePeriodEndLabel}. Hãy khôi phục gia hạn hoặc chờ hết hạn để đăng ký lại.`,
                          })
                        : t('subscription.modal.alreadyActiveNotice', {
                            tier: getLocalizedPlanName(selectedPlan, t, i18n.language),
                            date: activePeriodEndLabel,
                            defaultValue: `Gói ${activePaidTier.toUpperCase()} đang có hiệu lực đến ${activePeriodEndLabel}. Không thể đăng ký trùng khi chưa hết chu kỳ; bạn có thể hủy tự gia hạn trong Cài đặt / Hóa đơn và quyền lợi vẫn giữ đến hết hạn.`,
                          })}
                  </span>
                </div>
              ) : isRoleBypass ? (
                <div className="sub-modal-notice">
                  <ShieldCheck size={16} />
                  <span>
                    {t('subscription.roleBypassNotice', {
                      defaultValue: 'Tài khoản Quản trị viên đang được mở khóa sẵn toàn bộ quyền lợi Pro.',
                    })}
                  </span>
                </div>
              ) : null}
            </>
          ) : (
            <div className="sub-confirm-card">
              {(() => {
                const activeProvider =
                  availableProviders.find((p) => p.id === selectedProvider) ?? availableProviders[0]
                const isSandboxProvider = !activeProvider || activeProvider.id === 'sandbox'
                const computedOriginalAmount =
                  quote && quote.originalAmount > 0
                    ? quote.originalAmount
                    : selectedPromo
                      ? selectedPromo.originalAmount
                      : selectedBasePrice
                const hasAnyDiscount = Boolean(
                  selectedPromo ||
                    (quote && (quote.couponDiscount > 0 || quote.prorationCredit > 0)),
                )
                const PlanIcon = selectedTier === 'pro' ? Crown : Sparkles

                return (
                  <>
                    <div className="sub-confirm-card__head">
                      <span className="sub-confirm-card__head-title">
                        <Receipt size={14} aria-hidden="true" />
                        <span>{t('subscription.modal.orderSummary', { defaultValue: 'Tóm tắt đơn hàng' })}</span>
                      </span>
                      <span
                        className={`sub-confirm-mode-badge${
                          isScheduledChange
                            ? ' is-scheduled'
                            : isSandboxProvider
                              ? ' is-sandbox'
                              : ' is-live'
                        }`}
                      >
                        {isScheduledChange
                          ? t('subscription.modal.badgeScheduled', { defaultValue: 'Đổi cuối kỳ' })
                          : isSandboxProvider
                            ? t('subscription.modal.badgeSandbox', { defaultValue: 'Chế độ thử nghiệm' })
                            : t('subscription.modal.badgeInstant', { defaultValue: 'Thanh toán ngay' })}
                      </span>
                    </div>

                    <div className="sub-confirm-card__rows">
                      <div className="sub-confirm-card__row">
                        <span className="sub-confirm-card__label">
                          <PlanIcon size={14} aria-hidden="true" />
                          <span>{t('subscription.modal.selectedPlan', { defaultValue: 'Gói đã chọn' })}</span>
                        </span>
                        <strong className="sub-confirm-card__value">
                          <span className={`sub-confirm-plan-pill is-${selectedTier}`}>
                            {getLocalizedPlanName(selectedPlan, t, i18n.language)}
                          </span>
                        </strong>
                      </div>

                      <div className="sub-confirm-card__row">
                        <span className="sub-confirm-card__label">
                          <CalendarDays size={14} aria-hidden="true" />
                          <span>{t('subscription.billing.label', { defaultValue: 'Chu kỳ thanh toán' })}</span>
                        </span>
                        <strong className="sub-confirm-card__value">
                          {billingCycle === 'yearly'
                            ? t('subscription.billing.yearly', { defaultValue: 'Hàng năm' })
                            : t('subscription.billing.monthly', { defaultValue: 'Hàng tháng' })}
                        </strong>
                      </div>

                      <div className="sub-confirm-card__row">
                        <span className="sub-confirm-card__label">
                          {isSandboxProvider ? (
                            <FlaskConical size={14} aria-hidden="true" />
                          ) : (
                            <CreditCard size={14} aria-hidden="true" />
                          )}
                          <span>{t('subscription.modal.method', { defaultValue: 'Phương thức' })}</span>
                        </span>
                        <strong className="sub-confirm-card__value">
                          {isSandboxProvider
                            ? t('subscription.modal.sandboxMethod', {
                                defaultValue: 'Thanh toán thử nghiệm (Sandbox)',
                              })
                            : activeProvider.label}
                        </strong>
                      </div>

                      {hasAnyDiscount && !isScheduledChange ? (
                        <>
                          <div className="sub-confirm-card__row-sep" />
                          <div className="sub-confirm-card__row">
                            <span className="sub-confirm-card__label">
                              <Tag size={14} aria-hidden="true" />
                              <span>{t('subscription.promo.originalPrice', { defaultValue: 'Giá gốc' })}</span>
                            </span>
                            <span className="sub-confirm-card__value admin-promo-price-old">
                              {formatPlanPriceVnd(computedOriginalAmount, i18n.language)}
                            </span>
                          </div>
                        </>
                      ) : null}

                      {selectedPromo && !isScheduledChange ? (
                        <div className="sub-confirm-card__row sub-confirm-card__row--discount">
                          <span className="sub-confirm-card__label sub-confirm-promo-label">
                            <Gift size={14} aria-hidden="true" />
                            <span>{getLocalizedPromotionName(selectedPromo, i18n.language)}</span>
                          </span>
                          <strong className="sub-confirm-card__value sub-confirm-promo-value">
                            -{formatPlanPriceVnd(selectedPromo.discountAmount, i18n.language)}
                          </strong>
                        </div>
                      ) : null}

                      {quote && quote.couponDiscount > 0 && quote.couponCode && !isScheduledChange ? (
                        <div className="sub-confirm-card__row sub-confirm-card__row--discount">
                          <span className="sub-confirm-card__label sub-confirm-promo-label">
                            <TicketPercent size={14} aria-hidden="true" />
                            <span>
                              {t('subscription.coupon.appliedLabel', {
                                code: quote.couponCode,
                                defaultValue: `Mã giảm giá: ${quote.couponCode}`,
                              })}
                            </span>
                          </span>
                          <strong className="sub-confirm-card__value sub-confirm-promo-value">
                            -{formatPlanPriceVnd(quote.couponDiscount, i18n.language)}
                          </strong>
                        </div>
                      ) : null}

                      {quote && quote.prorationCredit > 0 && !isScheduledChange ? (
                        <div className="sub-confirm-card__row sub-confirm-card__row--discount">
                          <span className="sub-confirm-card__label">
                            <Clock size={14} aria-hidden="true" />
                            <span>
                              {t('subscription.proration.creditLabel', {
                                days: quote.prorationRemainingDays,
                                defaultValue: `Khấu trừ ${quote.prorationRemainingDays} ngày chưa dùng`,
                              })}
                            </span>
                          </span>
                          <strong className="sub-confirm-card__value sub-confirm-promo-value">
                            -{formatPlanPriceVnd(quote.prorationCredit, i18n.language)}
                          </strong>
                        </div>
                      ) : null}
                    </div>

                    {!isScheduledChange ? (
                      <div className="sub-confirm-field">
                        <div className="sub-confirm-field__header">
                          <label className="sub-confirm-field-label" htmlFor="sub-coupon-input">
                            <TicketPercent size={13} aria-hidden="true" />
                            <span>{t('subscription.coupon.fieldLabel', { defaultValue: 'Mã giảm giá' })}</span>
                            <small className="sub-confirm-field-optional">
                              ({t('subscription.modal.optionalLabel', { defaultValue: 'tùy chọn' })})
                            </small>
                          </label>
                          {appliedCouponCode ? (
                            <button
                              type="button"
                              className="sub-confirm-clear-btn"
                              disabled={isQuoting}
                              onClick={() => {
                                setCouponInput('')
                                setAppliedCouponCode('')
                              }}
                            >
                              {t('subscription.coupon.removeBtn', { defaultValue: 'Xóa mã' })}
                            </button>
                          ) : null}
                        </div>

                        <div className="sub-confirm-coupon-row">
                          <input
                            id="sub-coupon-input"
                            type="text"
                            className="sub-confirm-coupon-input"
                            data-modal-enter="ignore"
                            value={couponInput}
                            onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !isQuoting) {
                                e.preventDefault()
                                setAppliedCouponCode(couponInput.trim().toUpperCase())
                              }
                            }}
                            placeholder={t('subscription.coupon.placeholder', {
                              defaultValue: 'Nhập mã giảm giá (nếu có)',
                            })}
                          />
                          <button
                            type="button"
                            className="sub-btn sub-btn--ghost sub-confirm-coupon-btn"
                            disabled={isQuoting}
                            onClick={() => setAppliedCouponCode(couponInput.trim().toUpperCase())}
                          >
                            {isQuoting ? (
                              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                            ) : null}
                            <span>
                              {isQuoting
                                ? t('subscription.coupon.checkingBtn', { defaultValue: 'Đang kiểm tra' })
                                : t('subscription.coupon.applyBtn', { defaultValue: 'Áp dụng' })}
                            </span>
                          </button>
                        </div>

                        {quote?.couponError ? (
                          <p className="sub-confirm-coupon-msg is-error" role="alert">
                            <AlertCircle size={13} aria-hidden="true" />
                            <span>{quote.couponError}</span>
                          </p>
                        ) : quote && quote.couponDiscount > 0 && quote.couponCode ? (
                          <p className="sub-confirm-coupon-msg is-success" role="status">
                            <CheckCircle2 size={13} aria-hidden="true" />
                            <span>
                              {t('subscription.coupon.appliedSuccessHint', {
                                code: quote.couponCode,
                                defaultValue: `Đã áp dụng mã ${quote.couponCode} thành công`,
                              })}
                            </span>
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {availableProviders.length > 1 && !isScheduledChange ? (
                      <div className="sub-confirm-field">
                        <span className="sub-confirm-field-label">
                          <CreditCard size={13} aria-hidden="true" />
                          <span>
                            {t('subscription.modal.chooseProviderLabel', {
                              defaultValue: 'Chọn kênh thanh toán',
                            })}
                          </span>
                        </span>
                        <div className="sub-confirm-provider-grid">
                          {availableProviders.map((prov) => (
                            <button
                              key={prov.id}
                              type="button"
                              className={`sub-btn sub-confirm-provider-btn ${
                                selectedProvider === prov.id ? 'sub-btn--primary' : 'sub-btn--ghost'
                              }`}
                              onClick={() => setSelectedProvider(prov.id)}
                            >
                              {selectedProvider === prov.id ? (
                                <Check size={13} aria-hidden="true" />
                              ) : null}
                              <span>{prov.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {isScheduledChange ? (
                      <div className="sub-modal-notice">
                        <ShieldCheck size={16} aria-hidden="true" />
                        <span>
                          {t('subscription.modal.scheduledChangeNotice', {
                            plan: getLocalizedPlanName(selectedPlan, t, i18n.language),
                            date: activePeriodEndLabel || '—',
                            defaultValue: `Thay đổi sang gói ${getLocalizedPlanName(selectedPlan, t, i18n.language)} sẽ có hiệu lực sau ngày ${activePeriodEndLabel || '—'}. Không thu phí ngay lập tức và quyền lợi hiện tại vẫn được giữ nguyên.`,
                          })}
                        </span>
                      </div>
                    ) : null}

                    <div className="sub-confirm-card__divider" />

                    <div className="sub-confirm-card__row sub-confirm-card__row--total">
                      <div className="sub-confirm-total-label">
                        <span>
                          {isScheduledChange
                            ? t('subscription.modal.dueToday', { defaultValue: 'Thanh toán hôm nay' })
                            : t('subscription.modal.total', { defaultValue: 'Tổng thanh toán' })}
                        </span>
                        <small>
                          {isScheduledChange
                            ? t('subscription.modal.noChargeTodaySub', {
                                defaultValue: 'Không phát sinh chi phí ngay bây giờ',
                              })
                            : hasAnyDiscount
                              ? t('subscription.modal.afterDiscountsSub', {
                                  defaultValue: 'Đã bao gồm ưu đãi & khấu trừ',
                                })
                              : t('subscription.modal.taxIncludedSub', {
                                  defaultValue: 'Đã bao gồm hóa đơn điện tử PDF A4',
                                })}
                        </small>
                      </div>
                      <strong className="sub-confirm-total-amount">
                        {formatPlanPriceVnd(isScheduledChange ? 0 : selectedPrice, i18n.language)}
                      </strong>
                    </div>

                    <div className="sub-confirm-hint-box" role="note">
                      <Info size={14} aria-hidden="true" />
                      <span>
                        {isScheduledChange
                          ? t('subscription.modal.scheduledChangeHint', {
                              defaultValue:
                                'Bạn có thể hủy lịch chuyển đổi này bất cứ lúc nào trên trang Hóa đơn & Giao dịch.',
                            })
                          : isSandboxProvider
                            ? t('subscription.modal.sandboxHint', {
                                defaultValue:
                                  'Môi trường Sandbox sẽ kích hoạt gói ngay lập tức và ghi vào lịch sử giao dịch.',
                              })
                            : t('subscription.modal.gatewayHint', {
                                provider: selectedProvider.toUpperCase(),
                                defaultValue: `Bạn sẽ được chuyển sang cổng thanh toán ${selectedProvider.toUpperCase()} để hoàn tất giao dịch an toàn.`,
                              })}
                      </span>
                    </div>
                  </>
                )
              })()}
            </div>
          )}
          </div>

          {errorMessage ? (
            <div className="sub-modal-error" role="alert">
              {errorMessage}
            </div>
          ) : null}
        </div>

        <div className="sub-modal__footer">
          {step === 'select' ? (
            <>
              <button
                type="button"
                className="sub-btn sub-btn--cancel"
                onClick={onClose}
              >
                <X size={15} aria-hidden="true" />
                <span>{t('actions.cancel', { defaultValue: 'Hủy' })}</span>
              </button>
              <button
                type="button"
                className="sub-btn sub-btn--primary"
                data-modal-confirm="true"
                disabled={isSelectionBlocked}
                onClick={() => {
                  setStepDirection('forward')
                  setStep('confirm')
                }}
              >
                <span>
                  {isCurrentActiveSame
                    ? t('subscription.modal.alreadyActiveBtn', { defaultValue: 'Đang có hiệu lực' })
                    : t('subscription.modal.continue', { defaultValue: 'Tiếp tục' })}
                </span>
                {isCurrentActiveSame ? null : <ArrowRight size={15} aria-hidden="true" />}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="sub-btn sub-btn--ghost"
                disabled={isSubmitting}
                onClick={() => {
                  setStepDirection('backward')
                  setStep('select')
                }}
              >
                <ArrowLeft size={15} aria-hidden="true" />
                <span>{t('actions.back', { defaultValue: 'Quay lại' })}</span>
              </button>
              <button
                type="button"
                className="sub-btn sub-btn--primary"
                data-modal-confirm="true"
                disabled={isSubmitting || isSelectionBlocked}
                onClick={() => void handleConfirmCheckout()}
              >
                {isSubmitting ? (
                  <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={15} aria-hidden="true" />
                )}
                <span>
                  {isSubmitting
                    ? t('subscription.modal.processing', { defaultValue: 'Đang xử lý' })
                    : isScheduledChange
                      ? t('subscription.modal.confirmScheduleBtn', { defaultValue: 'Xác nhận lên lịch chuyển gói' })
                      : t('subscription.modal.confirmPay', {
                          price: formatPlanPriceVnd(selectedPrice, i18n.language),
                          defaultValue: `Xác nhận ${formatPlanPriceVnd(selectedPrice, i18n.language)}`,
                        })}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
