import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CreditCard,
  Crown,
  Gift,
  Loader2,
  ShieldCheck,
  Sparkles,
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
import { checkoutSubscriptionApi, type SubscriptionSummary } from '../../services/api/subscriptionApi'
import { ApiRequestError } from '../../services/api/apiClient'

type SubscriptionUpgradeModalProps = {
  isOpen: boolean
  onClose: () => void
  currentTier: PlanTier
  isRoleBypass?: boolean
  plans?: readonly SubscriptionPlanDefinition[]
  initialDetail?: SubscriptionUpgradeDetail | null
  onUpgraded: (summary: SubscriptionSummary) => void
  pushToast?: (message: string, tone?: 'info' | 'error') => void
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
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const idempotencyKeyRef = useRef<string>('')
  const dialogRef = useRef<HTMLDivElement>(null)

  const normalizedCurrent = normalizePlanTier(currentTier)
  const effectiveDefaultTier = useMemo<Exclude<PlanTier, 'free'>>(() => {
    const requested = initialDetail?.requiredTier
    if (requested === 'pro') return 'pro'
    if (requested === 'plus' && PLAN_RANK[normalizedCurrent] <= PLAN_RANK.plus) return 'plus'
    if (normalizedCurrent === 'plus') return 'pro'
    return 'plus'
  }, [initialDetail?.requiredTier, normalizedCurrent])

  useEffect(() => {
    if (isOpen) {
      setIsMounted(true)
      setIsExiting(false)
      setStep('select')
      setStepDirection('forward')
      setSelectedTier(effectiveDefaultTier)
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

  if (!isMounted || typeof document === 'undefined') return null

  const selectedPlan = plans.find((plan) => plan.id === selectedTier) ?? plans[1] ?? SUBSCRIPTION_PLANS[1]
  const selectedBasePrice = getPlanPriceFromCatalog(selectedPlan, billingCycle)
  const selectedPromo = getActivePlanPromotion(selectedPlan, billingCycle)
  const selectedPrice = selectedPromo ? selectedPromo.finalAmount : selectedBasePrice
  const isDowngrade = !isRoleBypass && PLAN_RANK[selectedTier] < PLAN_RANK[normalizedCurrent]
  const isCurrentPaidSame = !isRoleBypass && selectedTier === normalizedCurrent

  const featureLabel = initialDetail?.feature
    ? t(`subscription.features.${initialDetail.feature}`, { defaultValue: '' })
    : ''

  async function handleConfirmCheckout() {
    if (isSubmitting || isDowngrade) return
    setIsSubmitting(true)
    setErrorMessage(null)
    try {
      const response = await checkoutSubscriptionApi({
        planTier: selectedTier,
        billingCycle,
        idempotencyKey: idempotencyKeyRef.current || createIdempotencyKey('sub'),
      })
      onUpgraded(response.subscription)
      pushToast?.(
        response.message ||
          t('subscription.toast.upgraded', {
            tier: t(`subscription.tiers.${selectedTier}.name`),
            defaultValue: `Đã kích hoạt gói ${selectedTier.toUpperCase()} thành công!`,
          }),
        'info',
      )
      onClose()
    } catch (error) {
      const message =
        error instanceof ApiRequestError
          ? error.message
          : t('subscription.errors.checkoutFailed', { defaultValue: 'Không thể nâng cấp gói đăng ký!' })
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
                  const disabled = !isRoleBypass && PLAN_RANK[tierId] < PLAN_RANK[normalizedCurrent]
                  const Icon = tierId === 'pro' ? Crown : Sparkles

                  return (
                    <button
                      key={tierId}
                      type="button"
                      disabled={disabled}
                      className={`sub-modal-plan ${isSelected ? 'is-selected' : ''} ${disabled ? 'is-disabled' : ''}`}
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
                        {plan.highlighted ? (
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

              {isRoleBypass ? (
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
              <div className="sub-confirm-card__row">
                <span>{t('subscription.modal.selectedPlan', { defaultValue: 'Gói đã chọn' })}</span>
                <strong>{getLocalizedPlanName(selectedPlan, t, i18n.language)}</strong>
              </div>
              <div className="sub-confirm-card__row">
                <span>{t('subscription.billing.label', { defaultValue: 'Chu kỳ thanh toán' })}</span>
                <strong>
                  {billingCycle === 'yearly'
                    ? t('subscription.billing.yearly', { defaultValue: 'Hàng năm' })
                    : t('subscription.billing.monthly', { defaultValue: 'Hàng tháng' })}
                </strong>
              </div>
              <div className="sub-confirm-card__row">
                <span>{t('subscription.modal.method', { defaultValue: 'Phương thức' })}</span>
                <strong>{t('subscription.modal.sandboxMethod', { defaultValue: 'Thanh toán thử nghiệm (Sandbox)' })}</strong>
              </div>
              {selectedPromo ? (
                <>
                  <div className="sub-confirm-card__row">
                    <span>{t('subscription.promo.originalPrice', { defaultValue: 'Giá gốc' })}</span>
                    <span className="admin-promo-price-old">
                      {formatPlanPriceVnd(selectedPromo.originalAmount, i18n.language)}
                    </span>
                  </div>
                  <div className="sub-confirm-card__row sub-confirm-card__row--discount">
                    <span className="sub-confirm-promo-label">
                      <Gift size={13} />
                      <span>{getLocalizedPromotionName(selectedPromo, i18n.language)}</span>
                    </span>
                    <strong className="sub-confirm-promo-value">
                      -{formatPlanPriceVnd(selectedPromo.discountAmount, i18n.language)}
                    </strong>
                  </div>
                </>
              ) : null}
              <div className="sub-confirm-card__divider" />
              <div className="sub-confirm-card__row sub-confirm-card__row--total">
                <span>{t('subscription.modal.total', { defaultValue: 'Tổng thanh toán' })}</span>
                <strong>{formatPlanPriceVnd(selectedPrice, i18n.language)}</strong>
              </div>
              <p className="sub-confirm-card__hint">
                {isCurrentPaidSame
                  ? t('subscription.modal.renewHint', {
                      defaultValue: 'Thời hạn mới sẽ được cộng dồn vào cuối chu kỳ hiện tại.',
                    })
                  : t('subscription.modal.sandboxHint', {
                      defaultValue: 'Môi trường Sandbox sẽ kích hoạt gói ngay lập tức và ghi vào lịch sử giao dịch.',
                    })}
              </p>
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
                disabled={isDowngrade}
                onClick={() => {
                  setStepDirection('forward')
                  setStep('confirm')
                }}
              >
                <span>
                  {isCurrentPaidSame
                    ? t('subscription.modal.continueRenew', { defaultValue: 'Tiếp tục gia hạn' })
                    : t('subscription.modal.continue', { defaultValue: 'Tiếp tục' })}
                </span>
                <ArrowRight size={15} aria-hidden="true" />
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
                disabled={isSubmitting || isDowngrade}
                onClick={() => void handleConfirmCheckout()}
              >
                {isSubmitting ? (
                  <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={15} aria-hidden="true" />
                )}
                <span>
                  {isSubmitting
                    ? t('subscription.modal.processing', { defaultValue: 'Đang xử lý...' })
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
