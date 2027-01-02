import '../../styles/core/public-pages.css'
import { useEffect, useState, type MouseEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, Crown, Loader2, ShieldCheck, Sparkles, Zap } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'
import { fetchSubscriptionPlansApi } from '../../services/api/subscriptionApi'
import {
  SUBSCRIPTION_PLANS,
  formatPlanPriceVnd,
  getActivePlanPromotion,
  getLocalizedPlanDescription,
  getLocalizedPlanName,
  getPlanPriceFromCatalog,
  type BillingCycle,
  type SubscriptionPlanDefinition,
} from '../../utils/subscriptionPlans'

type PricingPageProps = {
  isAuthenticated?: boolean
  canViewSystemStatus?: boolean
  onNavigate?: (path: string) => void
}

export function PricingPage({
  isAuthenticated = false,
  canViewSystemStatus = false,
  onNavigate,
}: PricingPageProps) {
  const { t, i18n } = useTranslation('common')
  const [plans, setPlans] = useState<readonly SubscriptionPlanDefinition[]>(SUBSCRIPTION_PLANS)
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly')
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let active = true
    void fetchSubscriptionPlansApi()
      .then((res) => {
        if (active && Array.isArray(res.plans) && res.plans.length > 0) {
          setPlans(res.plans)
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const go = (path: string, event?: MouseEvent<HTMLAnchorElement>) => {
    if (onNavigate) {
      event?.preventDefault()
      onNavigate(path)
    }
  }

  const orderedPlans = (['free', 'plus', 'pro'] as const).map(
    (id) => plans.find((p) => p.id === id) ?? SUBSCRIPTION_PLANS.find((p) => p.id === id)!,
  )

  const ctaPath = isAuthenticated ? '/billing' : '/register'

  return (
    <div className="pub-shell">
      <header className="pub-nav">
        <div className="pub-nav__inner pub-nav__inner--compact">
          <a className="pub-brand" href={isAuthenticated ? '/chat' : '/'} onClick={(e) => go(isAuthenticated ? '/chat' : '/', e)}>
            <span className="pub-brand__logo" aria-hidden="true">
              <img src="/Favicon.png" alt="" width={22} height={22} />
            </span>
            <span>TDuyyMessage</span>
          </a>

          <div className="pub-nav__actions">
            <AuthLanguageSwitcher />
            <a
              className="pub-btn pub-btn--ghost"
              href={isAuthenticated ? '/chat' : '/login'}
              onClick={(e) => go(isAuthenticated ? '/chat' : '/login', e)}
            >
              <ArrowLeft size={14} />
              <span>
                {isAuthenticated
                  ? t('pricing.backToApp', { defaultValue: 'Quay lại ứng dụng' })
                  : t('landing.signInBtn', { defaultValue: 'Đăng nhập' })}
              </span>
            </a>
          </div>
        </div>
      </header>

      <main className="pub-container">
        <section className="pub-hero" style={{ paddingBottom: 28 }}>
          <span className="pub-kicker">
            <Crown size={13} aria-hidden="true" />
            <span>{t('pricing.kicker', { defaultValue: 'Gói cước minh bạch' })}</span>
          </span>
          <h1>{t('pricing.title', { defaultValue: 'Chọn gói phù hợp với nhu cầu kết nối của bạn' })}</h1>
          <p>
            {t('pricing.subtitle', {
              defaultValue:
                'Bắt đầu miễn phí không giới hạn tin nhắn cơ bản, nâng cấp lên Plus hoặc Pro bất cứ lúc nào với khấu trừ ngày chưa dùng minh bạch và hóa đơn PDF A4.',
            })}
          </p>

          <div className="pub-billing-toggle" role="tablist" aria-label={t('subscription.billing.label', { defaultValue: 'Chu kỳ thanh toán' })}>
            <button
              type="button"
              role="tab"
              aria-selected={billingCycle === 'monthly'}
              className={billingCycle === 'monthly' ? 'is-active' : ''}
              onClick={() => setBillingCycle('monthly')}
            >
              {t('subscription.billing.monthly', { defaultValue: 'Hàng tháng' })}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={billingCycle === 'yearly'}
              className={billingCycle === 'yearly' ? 'is-active' : ''}
              onClick={() => setBillingCycle('yearly')}
            >
              <span>{t('subscription.billing.yearly', { defaultValue: 'Hàng năm' })}</span>
              <span style={{ fontSize: '0.75rem', opacity: 0.9 }}>
                -{orderedPlans[1]?.yearlyDiscountPercent ?? 17}%
              </span>
            </button>
          </div>
        </section>

        {isLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 24 }}>
            <Loader2 size={22} className="animate-spin" />
          </div>
        ) : null}

        <section className="pub-section" style={{ paddingTop: 12 }}>
          <div className="pub-pricing-grid">
            {orderedPlans.map((plan) => {
              const basePrice = plan.id === 'free' ? 0 : getPlanPriceFromCatalog(plan, billingCycle)
              const promo = plan.id === 'free' ? null : getActivePlanPromotion(plan, billingCycle)
              const finalPrice = promo ? promo.finalAmount : basePrice
              const Icon = plan.id === 'pro' ? Crown : plan.id === 'plus' ? Sparkles : Zap

              return (
                <article
                  key={plan.id}
                  className={`pub-card pub-plan-card${plan.highlighted ? ' is-highlighted' : ''}`}
                >
                  {plan.highlighted ? (
                    <span className="pub-plan-badge">
                      {t('subscription.popular', { defaultValue: 'Phổ biến' })}
                    </span>
                  ) : null}

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span className="pub-card__icon" style={{ marginBottom: 0 }}>
                      <Icon size={20} />
                    </span>
                    <div>
                      <h3 style={{ margin: 0 }}>{getLocalizedPlanName(plan, t, i18n.language)}</h3>
                      <small style={{ opacity: 0.75 }}>{getLocalizedPlanDescription(plan, i18n.language)}</small>
                    </div>
                  </div>

                  <div className="pub-plan-price">
                    <strong>
                      {plan.id === 'free'
                        ? t('pricing.freeLabel', { defaultValue: 'Miễn phí' })
                        : formatPlanPriceVnd(finalPrice, i18n.language)}
                    </strong>
                    {plan.id !== 'free' ? (
                      <span style={{ opacity: 0.75, fontSize: '0.88rem' }}>
                        /
                        {billingCycle === 'yearly'
                          ? t('subscription.billing.perYear', { defaultValue: 'năm' })
                          : t('subscription.billing.perMonth', { defaultValue: 'tháng' })}
                      </span>
                    ) : null}
                  </div>

                  <ul className="pub-plan-features">
                    <li>
                      <Check size={15} color="#10b981" />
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
                      <Check size={15} color="#10b981" />
                      <span>
                        {t('pricing.maxUpload', {
                          mb: plan.entitlements.maxAttachmentSizeMB,
                          defaultValue: `Tệp đính kèm tối đa ${plan.entitlements.maxAttachmentSizeMB} MB`,
                        })}
                      </span>
                    </li>
                    <li>
                      <Check size={15} color="#10b981" />
                      <span>
                        {t('pricing.maxGroup', {
                          count: plan.entitlements.maxGroupMembers,
                          defaultValue: `Nhóm tối đa ${plan.entitlements.maxGroupMembers} thành viên`,
                        })}
                      </span>
                    </li>
                    <li>
                      <Check size={15} color="#10b981" />
                      <span>
                        {t('pricing.maxPostMedia', {
                          count: plan.entitlements.maxPostMedia,
                          defaultValue: `Tối đa ${plan.entitlements.maxPostMedia} ảnh/video mỗi bài viết`,
                        })}
                      </span>
                    </li>
                    <li>
                      <Check size={15} color="#10b981" />
                      <span>
                        {plan.entitlements.maxStoryHighlights === null
                          ? t('pricing.highlightsUnlimited', { defaultValue: 'Tin nổi bật không giới hạn' })
                          : t('pricing.highlightsLimit', {
                              count: plan.entitlements.maxStoryHighlights,
                              defaultValue: `Tối đa ${plan.entitlements.maxStoryHighlights} bộ Tin nổi bật`,
                            })}
                      </span>
                    </li>
                    <li>
                      <ShieldCheck size={15} color="#10b981" />
                      <span>
                        {plan.entitlements.prioritySupport
                          ? t('pricing.prioritySupport', { defaultValue: 'Hỗ trợ ưu tiên & Hóa đơn VAT A4' })
                          : t('pricing.standardSupport', { defaultValue: 'Hỗ trợ tiêu chuẩn & E2EE đầy đủ' })}
                      </span>
                    </li>
                  </ul>

                  <a
                    href={ctaPath}
                    onClick={(e) => go(ctaPath, e)}
                    className={`pub-btn ${plan.highlighted ? 'pub-btn--primary' : 'pub-btn--ghost'}`}
                    style={{ width: '100%', marginTop: 8 }}
                  >
                    <span>
                      {isAuthenticated
                        ? t('pricing.manageInBilling', { defaultValue: 'Quản lý tại Hóa đơn' })
                        : plan.id === 'free'
                          ? t('pricing.startFree', { defaultValue: 'Bắt đầu miễn phí' })
                          : t('pricing.choosePlan', { defaultValue: 'Chọn gói này' })}
                    </span>
                    <ArrowRight size={15} />
                  </a>
                </article>
              )
            })}
          </div>
        </section>

        <section className="pub-section" aria-labelledby="pricing-matrix-title">
          <div className="pub-section__head">
            <h2 id="pricing-matrix-title">{t('pricing.compareHeading', { defaultValue: 'So sánh chi tiết quyền lợi' })}</h2>
          </div>
          <div className="pub-compare-table-wrap">
            <table className="pub-compare-table">
              <thead>
                <tr>
                  <th>{t('pricing.colFeature', { defaultValue: 'Tính năng' })}</th>
                  {orderedPlans.map((plan) => (
                    <th key={plan.id}>{getLocalizedPlanName(plan, t, i18n.language)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{t('pricing.rowPinned', { defaultValue: 'Hội thoại được ghim' })}</td>
                  {orderedPlans.map((p) => (
                    <td key={p.id}>{p.entitlements.maxPinnedConversations ?? '∞'}</td>
                  ))}
                </tr>
                <tr>
                  <td>{t('pricing.rowUpload', { defaultValue: 'Dung lượng tệp tối đa' })}</td>
                  {orderedPlans.map((p) => (
                    <td key={p.id}>{p.entitlements.maxAttachmentSizeMB} MB</td>
                  ))}
                </tr>
                <tr>
                  <td>{t('pricing.rowGroupMembers', { defaultValue: 'Thành viên tối đa / nhóm' })}</td>
                  {orderedPlans.map((p) => (
                    <td key={p.id}>{p.entitlements.maxGroupMembers}</td>
                  ))}
                </tr>
                <tr>
                  <td>{t('pricing.rowPostMedia', { defaultValue: 'Ảnh/video mỗi bài đăng' })}</td>
                  {orderedPlans.map((p) => (
                    <td key={p.id}>{p.entitlements.maxPostMedia}</td>
                  ))}
                </tr>
                <tr>
                  <td>{t('pricing.rowHighlights', { defaultValue: 'Tin nổi bật (Highlights)' })}</td>
                  {orderedPlans.map((p) => (
                    <td key={p.id}>{p.entitlements.maxStoryHighlights ?? '∞'}</td>
                  ))}
                </tr>
                <tr>
                  <td>{t('pricing.rowPrioritySupport', { defaultValue: 'Hỗ trợ ưu tiên' })}</td>
                  {orderedPlans.map((p) => (
                    <td key={p.id}>{p.entitlements.prioritySupport ? '✓' : '—'}</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <footer className="pub-footer">
        <div className="pub-footer__inner">
          <span>© {new Date().getFullYear()} TDuyyMessage</span>
          <div className="pub-footer__links">
            <a href="/" onClick={(e) => go('/', e)}>{t('landing.navHome', { defaultValue: 'Trang chủ' })}</a>
            {canViewSystemStatus ? (
              <a href="/status" onClick={(e) => go('/status', e)}>{t('landing.navStatus', { defaultValue: 'Trạng thái' })}</a>
            ) : null}
            <a href="/help" onClick={(e) => go('/help', e)}>{t('landing.navHelp', { defaultValue: 'Hỗ trợ' })}</a>
            <a href="/terms" onClick={(e) => go('/terms', e)}>{t('landing.navTerms', { defaultValue: 'Điều khoản' })}</a>
            <a href="/privacy" onClick={(e) => go('/privacy', e)}>{t('landing.navPrivacy', { defaultValue: 'Bảo mật' })}</a>
          </div>
        </div>
      </footer>
    </div>
  )
}
