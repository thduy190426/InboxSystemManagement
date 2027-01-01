import '../../styles/core/subscriptions-redesign.css'
import { useEffect, useState } from 'react'
import {
  Check,
  Crown,
  Gift,
  History,
  Loader2,
  Pin,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Star,
  X,
  XCircle,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  PLAN_RANK,
  formatPlanPriceVnd,
  getActivePlanPromotion,
  getLocalizedPlanDescription,
  getLocalizedPlanName,
  getLocalizedPromotionName,
  getPlanPriceFromCatalog,
  type BillingCycle,
  type PlanTier,
} from '../../utils/subscriptionPlans'
import { cancelSubscriptionApi, resumeSubscriptionApi } from '../../services/api/subscriptionApi'
import { useSubscription } from '../providers/SubscriptionProvider'
import { PlanBadge } from '../ui/PlanBadge'
import { Card } from './SettingsPrimitives'
import { ApiRequestError } from '../../services/api/apiClient'
import { localizeServerMessage } from '../../utils/localizeServerMessage'

type SubscriptionSettingsSectionProps = {
  highlightedSection: string | null
  isExpanded?: boolean
  onToggleExpand?: () => void
  expandLabel?: string
  collapseLabel?: string
  pushToast: (text: string, tone?: 'info' | 'error') => void
  onOpenBilling?: () => void
}

function formatDate(value: string | null | undefined, locale?: string): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(String(locale || '').startsWith('en') ? 'en-US' : 'vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

function computePercent(used: number, max: number | null): number {
  if (max === null) return Math.min(100, used > 0 ? 22 : 6)
  if (max <= 0) return used > 0 ? 100 : 0
  return Math.min(100, Math.round((used / max) * 100))
}

export function SubscriptionSettingsSection({
  highlightedSection,
  isExpanded = false,
  onToggleExpand,
  expandLabel,
  collapseLabel,
  pushToast,
  onOpenBilling,
}: SubscriptionSettingsSectionProps) {
  const { t, i18n } = useTranslation('common')
  const {
    summary,
    plans,
    isLoading,
    effectiveTier,
    isRoleBypass,
    entitlements,
    refreshSubscription,
    openUpgradeModal,
    applySubscriptionSummary,
  } = useSubscription()

  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly')
  const [isMutatingRenewal, setIsMutatingRenewal] = useState(false)

  const activeSub = summary?.subscription ?? null
  const usage = summary?.usage ?? { pinnedConversations: 0, storyHighlights: 0 }
  const transactions = summary?.transactions ?? []

  useEffect(() => {
    void refreshSubscription({ silent: Boolean(summary) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSubscription])

  async function handleToggleRenewal(action: 'cancel' | 'resume') {
    if (isMutatingRenewal) return
    setIsMutatingRenewal(true)
    try {
      const response =
        action === 'cancel' ? await cancelSubscriptionApi() : await resumeSubscriptionApi()
      applySubscriptionSummary(response.subscription)
      pushToast(localizeServerMessage(response.message, i18n.language), 'info')
    } catch (error) {
      pushToast(
        error instanceof ApiRequestError
          ? localizeServerMessage(error.message, i18n.language)
          : t('subscription.errors.renewalUpdateFailed', {
              defaultValue: 'Không thể cập nhật trạng thái gia hạn',
            }),
        'error',
      )
    } finally {
      setIsMutatingRenewal(false)
    }
  }

  return (
    <Card
      id="subscription"
      title={t('subscription.settings.title', { defaultValue: 'Gói đăng ký & Quyền lợi' })}
      description={t('subscription.settings.description', {
        defaultValue: 'Quản lý gói hiện tại, theo dõi giới hạn sử dụng và xem lịch sử giao dịch.',
      })}
      isHighlighted={highlightedSection === 'subscription'}
      icon={<Crown size={18} />}
      collapsible
      isExpanded={isExpanded}
      onToggleExpand={onToggleExpand}
      itemCountLabel={t(`subscription.tiers.${effectiveTier}.name`, {
        defaultValue: effectiveTier.toUpperCase(),
      })}
      expandLabel={expandLabel}
      collapseLabel={collapseLabel}
    >
      <div className="sub-settings">
        <div className="sub-current-hero">
          <div className="sub-current-hero__left">
            <div className="sub-current-hero__label-row">
              <span className="sub-current-hero__kicker">
                {t('subscription.settings.currentPlan', { defaultValue: 'Gói hiện tại' })}
              </span>
              <PlanBadge tier={effectiveTier} showFree size="sm" />
              {isRoleBypass ? (
                <span className="sub-role-pill">
                  <ShieldCheck size={12} />
                  {t('subscription.settings.adminBypassTag', { defaultValue: 'Quyền Quản trị' })}
                </span>
              ) : null}
            </div>
            <h3 className="sub-current-hero__name">
              {t(`subscription.tiers.${effectiveTier}.name`, {
                defaultValue: effectiveTier.toUpperCase(),
              })}
            </h3>
            <p className="sub-current-hero__meta">
              {activeSub && activeSub.planTier !== 'free'
                ? activeSub.billingCycle === 'lifetime'
                  ? t('subscription.settings.lifetimeActive', { defaultValue: 'Hiệu lực vĩnh viễn' })
                  : activeSub.cancelAtPeriodEnd
                    ? t('subscription.settings.canceledUntil', {
                        date: formatDate(activeSub.currentPeriodEnd, i18n.language),
                        defaultValue: `Đã tắt tự gia hạn · Dùng đến ${formatDate(activeSub.currentPeriodEnd, i18n.language)}`,
                      })
                    : t('subscription.settings.activeUntil', {
                        date: formatDate(activeSub.currentPeriodEnd, i18n.language),
                        defaultValue: `Hiệu lực đến ${formatDate(activeSub.currentPeriodEnd, i18n.language)}`,
                      })
                : isRoleBypass
                  ? t('subscription.settings.adminBypassMeta', {
                      defaultValue: 'Toàn bộ quyền lợi gói Pro được mở khóa tự động cho tài khoản Quản trị viên.',
                    })
                  : t('subscription.settings.freeMeta', {
                      defaultValue: 'Gói mặc định không giới hạn thời gian.',
                    })}
            </p>
          </div>

          <div className="sub-current-hero__actions">
            {onOpenBilling ? (
              <button
                type="button"
                className="sub-btn sub-btn--ghost"
                onClick={onOpenBilling}
              >
                <Receipt size={14} />
                <span>{t('billingPage.openInvoicesBtn', { defaultValue: 'Hóa đơn' })}</span>
              </button>
            ) : null}
            <button
              type="button"
              className="sub-btn sub-btn--icon"
              disabled={isLoading}
              onClick={() => void refreshSubscription()}
              title={t('actions.refresh', { defaultValue: 'Làm mới' })}
              aria-label={t('actions.refresh', { defaultValue: 'Làm mới' })}
            >
              <RefreshCw size={15} className={isLoading ? 'spin' : ''} />
            </button>
            {activeSub && activeSub.planTier !== 'free' && activeSub.billingCycle !== 'lifetime' ? (
              activeSub.cancelAtPeriodEnd ? (
                <button
                  type="button"
                  className="sub-btn sub-btn--ghost"
                  disabled={isMutatingRenewal}
                  onClick={() => void handleToggleRenewal('resume')}
                >
                  {isMutatingRenewal ? <Loader2 size={14} className="spin" /> : null}
                  {t('subscription.settings.resumeRenewal', { defaultValue: 'Bật lại gia hạn' })}
                </button>
              ) : (
                <button
                  type="button"
                  className="sub-btn sub-btn--ghost"
                  disabled={isMutatingRenewal}
                  onClick={() => void handleToggleRenewal('cancel')}
                >
                  {isMutatingRenewal ? <Loader2 size={14} className="spin" /> : <XCircle size={14} />}
                  {t('subscription.settings.cancelRenewal', { defaultValue: 'Hủy tự gia hạn' })}
                </button>
              )
            ) : null}
            {effectiveTier !== 'pro' ? (
              <button
                type="button"
                className="sub-btn sub-btn--primary"
                onClick={() =>
                  openUpgradeModal({ requiredTier: effectiveTier === 'plus' ? 'pro' : 'plus' })
                }
              >
                <Sparkles size={15} />
                {t('subscription.settings.upgradeCta', { defaultValue: 'Nâng cấp gói' })}
              </button>
            ) : null}
          </div>
        </div>

        <div className="sub-usage-grid">
          {(() => {
            const isPinnedOverLimit =
              entitlements.maxPinnedConversations !== null &&
              usage.pinnedConversations > entitlements.maxPinnedConversations
            const isHighlightsOverLimit =
              entitlements.maxStoryHighlights !== null &&
              usage.storyHighlights > entitlements.maxStoryHighlights
            return (
              <>
                <div className={`sub-usage-card${isPinnedOverLimit ? ' is-over-limit' : ''}`}>
                  <div className="sub-usage-card__head">
                    <span className="sub-usage-card__label">
                      <Pin size={14} />
                      {t('subscription.usage.pinned', { defaultValue: 'Hội thoại đang ghim' })}
                    </span>
                    <strong className={isPinnedOverLimit ? 'is-over-limit' : undefined}>
                      {usage.pinnedConversations} /{' '}
                      {entitlements.maxPinnedConversations === null
                        ? '∞'
                        : entitlements.maxPinnedConversations}
                    </strong>
                  </div>
                  <div
                    className={`sub-usage-bar${isPinnedOverLimit ? ' is-over-limit' : ''}`}
                    role="progressbar"
                    aria-valuenow={usage.pinnedConversations}
                    aria-valuemin={0}
                    aria-valuemax={entitlements.maxPinnedConversations ?? Math.max(10, usage.pinnedConversations)}
                  >
                    <div
                      className={`sub-usage-bar__fill${isPinnedOverLimit ? ' is-over-limit' : ''}`}
                      style={{
                        width: `${computePercent(usage.pinnedConversations, entitlements.maxPinnedConversations)}%`,
                      }}
                    />
                  </div>
                </div>

                <div className={`sub-usage-card${isHighlightsOverLimit ? ' is-over-limit' : ''}`}>
                  <div className="sub-usage-card__head">
                    <span className="sub-usage-card__label">
                      <Star size={14} />
                      {t('subscription.usage.highlights', { defaultValue: 'Tin nổi bật (Highlights)' })}
                    </span>
                    <strong className={isHighlightsOverLimit ? 'is-over-limit' : undefined}>
                      {entitlements.maxStoryHighlights === 0 && !isHighlightsOverLimit
                        ? t('subscription.usage.locked', { defaultValue: 'Chưa mở khóa' })
                        : `${usage.storyHighlights} / ${entitlements.maxStoryHighlights === null ? '∞' : entitlements.maxStoryHighlights}`}
                    </strong>
                  </div>
                  <div
                    className={`sub-usage-bar${isHighlightsOverLimit ? ' is-over-limit' : ''}`}
                    role="progressbar"
                    aria-valuenow={usage.storyHighlights}
                    aria-valuemin={0}
                    aria-valuemax={
                      entitlements.maxStoryHighlights === null
                        ? Math.max(10, usage.storyHighlights)
                        : Math.max(1, entitlements.maxStoryHighlights)
                    }
                  >
                    <div
                      className={`sub-usage-bar__fill${
                        entitlements.maxStoryHighlights === 0
                          ? ' is-locked'
                          : isHighlightsOverLimit
                            ? ' is-over-limit'
                            : ''
                      }`}
                      style={{
                        width: `${computePercent(usage.storyHighlights, entitlements.maxStoryHighlights)}%`,
                      }}
                    />
                  </div>
                </div>
              </>
            )
          })()}
        </div>

        <div className="sub-plans-head">
          <h4>{t('subscription.settings.compareTitle', { defaultValue: 'So sánh các gói' })}</h4>
          <div className="sub-billing-switch" role="group" aria-label={t('subscription.billing.label', { defaultValue: 'Chu kỳ thanh toán' })}>
            <button
              type="button"
              className={`sub-billing-switch__btn ${billingCycle === 'monthly' ? 'is-active' : ''}`}
              onClick={() => setBillingCycle('monthly')}
            >
              {t('subscription.billing.monthly', { defaultValue: 'Hàng tháng' })}
            </button>
            <button
              type="button"
              className={`sub-billing-switch__btn ${billingCycle === 'yearly' ? 'is-active' : ''}`}
              onClick={() => setBillingCycle('yearly')}
            >
              {t('subscription.billing.yearly', { defaultValue: 'Hàng năm' })}
              <span className="sub-billing-switch__save">
                -{plans.find((p) => p.id === 'plus')?.yearlyDiscountPercent ?? 17}%
              </span>
            </button>
          </div>
        </div>

        {(() => {
          const activeBannerPromo = plans
            .map((p) => getActivePlanPromotion(p, billingCycle))
            .filter((item): item is NonNullable<typeof item> => Boolean(item))
            .sort((a, b) => b.discountPercent - a.discountPercent)[0]
          if (!activeBannerPromo) return null
          return (
            <div className="sub-promo-banner" role="status">
              <span className="sub-promo-banner__icon" aria-hidden="true">
                <Gift size={18} />
              </span>
              <div className="sub-promo-banner__content">
                <div className="sub-promo-banner__title-row">
                  <strong>{getLocalizedPromotionName(activeBannerPromo, i18n.language)}</strong>
                  {activeBannerPromo.occasion ? (
                    <span className="sub-promo-banner__occasion">{activeBannerPromo.occasion}</span>
                  ) : null}
                  <span className="admin-promo-pill-inline">
                    -{activeBannerPromo.discountPercent}%
                  </span>
                </div>
                {activeBannerPromo.endsAt ? (
                  <span className="sub-promo-banner__meta">
                    {t('subscription.promo.endsAt', {
                      date: formatDate(activeBannerPromo.endsAt, i18n.language),
                      defaultValue: `Áp dụng đến ${formatDate(activeBannerPromo.endsAt, i18n.language)}`,
                    })}
                  </span>
                ) : null}
              </div>
            </div>
          )
        })()}

        <div className="sub-tier-grid">
          {plans.map((plan) => {
            const tierId = plan.id as PlanTier
            const isCurrent = effectiveTier === tierId
            const isLower = PLAN_RANK[tierId] < PLAN_RANK[effectiveTier]
            const isAdminUnlockedCurrent = isRoleBypass && isCurrent && !(activeSub && activeSub.planTier === tierId)
            const basePrice = getPlanPriceFromCatalog(plan, billingCycle)
            const activePromo = getActivePlanPromotion(plan, billingCycle)
            const price = activePromo ? activePromo.finalAmount : basePrice
            const planName = getLocalizedPlanName(plan, t, i18n.language)
            const planDesc = getLocalizedPlanDescription(plan, i18n.language)
            const Icon = tierId === 'pro' ? Crown : tierId === 'plus' ? Sparkles : ShieldCheck

            return (
              <div
                key={tierId}
                className={`sub-tier-card sub-tier-card--${tierId} ${isCurrent ? 'is-current' : ''} ${plan.highlighted ? 'is-highlighted' : ''}`}
              >
                <div className="sub-tier-card__top">
                  <div className="sub-tier-card__title">
                    <span className={`sub-tier-card__icon sub-tier-card__icon--${tierId}`}>
                      <Icon size={15} />
                    </span>
                    <strong>{planName}</strong>
                  </div>
                  {isCurrent ? (
                    <span className="sub-tier-card__pill is-current">
                      {t('subscription.current', { defaultValue: 'Hiện tại' })}
                    </span>
                  ) : plan.highlighted && !isLower ? (
                    <span className="sub-tier-card__pill">
                      {t('subscription.popular', { defaultValue: 'Phổ biến' })}
                    </span>
                  ) : null}
                </div>

                {planDesc ? <p className="sub-tier-card__desc">{planDesc}</p> : null}

                <div className="sub-tier-card__price">
                  <strong>{formatPlanPriceVnd(price, i18n.language)}</strong>
                  {basePrice > 0 ? (
                    <span>
                      /
                      {billingCycle === 'yearly'
                        ? t('subscription.billing.perYear', { defaultValue: 'năm' })
                        : t('subscription.billing.perMonth', { defaultValue: 'tháng' })}
                    </span>
                  ) : null}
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

                <ul className="sub-tier-card__list">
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

                <div className="sub-tier-card__cta">
                  {tierId === 'free' ? (
                    <button type="button" className="sub-btn sub-btn--ghost sub-btn--full" disabled>
                      {isCurrent
                        ? t('subscription.current', { defaultValue: 'Đang sử dụng' })
                        : t('subscription.includedInHigher', { defaultValue: 'Đã bao gồm' })}
                    </button>
                  ) : isLower ? (
                    <button type="button" className="sub-btn sub-btn--ghost sub-btn--full" disabled>
                      {t('subscription.includedInHigher', { defaultValue: 'Đã bao gồm' })}
                    </button>
                  ) : isAdminUnlockedCurrent ? (
                    <button type="button" className="sub-btn sub-btn--ghost sub-btn--full" disabled>
                      <ShieldCheck size={14} />
                      <span>{t('subscription.settings.adminUnlockedBtn', { defaultValue: 'Đang mở khóa (Quản trị)' })}</span>
                    </button>
                  ) : activeSub && activeSub.status === 'active' && activeSub.planTier === tierId ? (
                    <button type="button" className="sub-btn sub-btn--ghost sub-btn--full" disabled>
                      <Check size={14} />
                      <span>
                        {!activeSub.currentPeriodEnd
                          ? t('subscription.settings.activeLifetimeBtn', {
                              defaultValue: 'Đang dùng (Vĩnh viễn)',
                            })
                          : activeSub.cancelAtPeriodEnd
                            ? t('subscription.settings.canceledUntilBtn', {
                                date: formatDate(activeSub.currentPeriodEnd, i18n.language),
                                defaultValue: `Đã hủy · dùng đến ${formatDate(activeSub.currentPeriodEnd, i18n.language)}`,
                              })
                            : t('subscription.settings.activeUntilBtn', {
                                date: formatDate(activeSub.currentPeriodEnd, i18n.language),
                                defaultValue: `Đang dùng đến ${formatDate(activeSub.currentPeriodEnd, i18n.language)}`,
                              })}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="sub-btn sub-btn--primary sub-btn--full"
                      onClick={() => openUpgradeModal({ requiredTier: tierId })}
                    >
                      {t('subscription.settings.choosePlan', {
                        tier: t(`subscription.tiers.${tierId}.name`),
                        defaultValue: `Chọn gói ${tierId.toUpperCase()}`,
                      })}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        <div className="sub-history">
          <div className="sub-history__head">
            <History size={15} />
            <h4>{t('subscription.settings.historyTitle', { defaultValue: 'Lịch sử giao dịch gần đây' })}</h4>
          </div>
          {transactions.length === 0 ? (
            <p className="sub-history__empty">
              {t('subscription.settings.historyEmpty', { defaultValue: 'Chưa có giao dịch nâng cấp nào.' })}
            </p>
          ) : (
            <div className="sub-table-wrap">
              <table className="sub-table">
                <thead>
                  <tr>
                    <th>{t('subscription.table.date', { defaultValue: 'Ngày' })}</th>
                    <th>{t('subscription.table.plan', { defaultValue: 'Gói' })}</th>
                    <th>{t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}</th>
                    <th>{t('subscription.table.amount', { defaultValue: 'Số tiền' })}</th>
                    <th>{t('subscription.table.status', { defaultValue: 'Trạng thái' })}</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td>{formatDate(tx.createdAt, i18n.language)}</td>
                      <td>
                        <PlanBadge tier={tx.planTier} showFree size="xs" />
                      </td>
                      <td>
                        {t(`subscription.billing.${tx.billingCycle}`, {
                          defaultValue: tx.billingCycle,
                        })}
                      </td>
                      <td>
                        <div className="sub-tx-amount-cell">
                          <span>{formatPlanPriceVnd(tx.amount, i18n.language)}</span>
                          {tx.discountAmount && tx.discountAmount > 0 && tx.originalAmount ? (
                            <div className="sub-tx-promo-meta">
                              <span className="admin-promo-price-old">
                                {formatPlanPriceVnd(tx.originalAmount, i18n.language)}
                              </span>
                              {tx.promotionName ? (
                                <span className="admin-promo-pill-inline">{tx.promotionName}</span>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </td>
                      <td>
                        <span className={`sub-status-pill is-${tx.status}`}>
                          {tx.status === 'succeeded' && (
                            <Check
                              size={12}
                              strokeWidth={2.75}
                              className="sub-status-pill__icon"
                              aria-hidden="true"
                            />
                          )}
                          {tx.status === 'failed' && (
                            <X
                              size={12}
                              strokeWidth={2.75}
                              className="sub-status-pill__icon"
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            {t(`subscription.txStatus.${tx.status}`, { defaultValue: tx.status })}
                          </span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}
