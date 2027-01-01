import '../../styles/core/new-pages-redesign.css'
import '../../styles/core/subscriptions-redesign.css'
import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  CalendarClock,
  CreditCard,
  Crown,
  FileDown,
  Info,
  Loader2,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AuthUser } from '../../services/api/authApi'
import { formatPlanPriceVnd, getLocalizedPlanName } from '../../utils/subscriptionPlans'
import {
  cancelSubscriptionApi,
  downloadTransactionInvoicePdfApi,
  openBillingPortalApi,
  requestTransactionRefundApi,
  resumeSubscriptionApi,
  scheduleSubscriptionPlanChangeApi,
  updateBillingProfileApi,
  type SubscriptionTransaction,
} from '../../services/api/subscriptionApi'
import { useSubscription } from '../providers/SubscriptionProvider'
import {
  CancelSurveyModal,
  RefundRequestModal,
  VatBillingProfileCard,
} from '../settings/BillingExtrasSection'
import { PlanBadge } from '../ui/PlanBadge'
import { ApiRequestError } from '../../services/api/apiClient'
import { localizeServerMessage } from '../../utils/localizeServerMessage'

type BillingHistoryPageProps = {
  currentUser?: AuthUser | null
  pushToast: (text: string, tone?: 'info' | 'error') => void
  onBackToSettings: () => void
}

function formatDateDdMmYyyy(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

export function BillingHistoryPage({
  pushToast,
  onBackToSettings,
}: BillingHistoryPageProps) {
  const { t, i18n } = useTranslation('common')
  const {
    summary,
    plans,
    isLoading,
    effectiveTier,
    isRoleBypass,
    refreshSubscription,
    openUpgradeModal,
    applySubscriptionSummary,
  } = useSubscription()

  const [isMutatingRenewal, setIsMutatingRenewal] = useState(false)
  const [downloadingTxId, setDownloadingTxId] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isCancelSurveyOpen, setIsCancelSurveyOpen] = useState(false)
  const [refundTargetTx, setRefundTargetTx] = useState<SubscriptionTransaction | null>(null)
  const [isSubmittingRefund, setIsSubmittingRefund] = useState(false)
  const [isOpeningPortal, setIsOpeningPortal] = useState(false)
  const [isCancelingSchedule, setIsCancelingSchedule] = useState(false)

  const reloadBilling = async (silent = false) => {
    setLoadError(null)
    const res = await refreshSubscription({ silent })
    if (!res && !summary) {
      setLoadError(
        t('billingPage.loadError', {
          defaultValue: 'Không thể tải thông tin gói đăng ký và lịch sử giao dịch. Vui lòng thử lại.',
        }),
      )
    }
  }

  useEffect(() => {
    void reloadBilling(Boolean(summary))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSubscription])

  const activeSub = summary?.subscription ?? null
  const transactions = summary?.transactions ?? []
  const pendingIntents = summary?.pendingIntents ?? []
  const refundRequests = summary?.refundRequests ?? []
  const configuredProviders = (summary?.providers ?? []).filter((p) => p.configured)
  const hasStripeProvider = configuredProviders.some((p) => p.id === 'stripe')
  const isSandboxOnly = configuredProviders.length === 0 || !configuredProviders.some((p) => p.id !== 'sandbox')
  const currentPlan = plans.find((p) => p.id === effectiveTier)

  const handleDownloadInvoicePdf = async (tx: SubscriptionTransaction) => {
    if (downloadingTxId) return
    setDownloadingTxId(tx.id)
    try {
      const { blob, filename } = await downloadTransactionInvoicePdfApi(tx.id)
      const blobUrl = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = blobUrl
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500)
      pushToast(
        t('billingPage.downloadPdfSuccess', { defaultValue: 'Đã tải xuống hóa đơn PDF' }),
        'info',
      )
    } catch {
      pushToast(
        t('billingPage.downloadPdfError', { defaultValue: 'Không thể tải hóa đơn PDF. Vui lòng thử lại.' }),
        'error',
      )
    } finally {
      setDownloadingTxId(null)
    }
  }

  const handleToggleRenewal = async (
    action: 'cancel' | 'resume',
    cancelSurvey?: { reason?: string; feedback?: string },
  ) => {
    if (isMutatingRenewal) return
    setIsMutatingRenewal(true)
    try {
      const response =
        action === 'cancel' ? await cancelSubscriptionApi(cancelSurvey) : await resumeSubscriptionApi()
      applySubscriptionSummary(response.subscription)
      pushToast(localizeServerMessage(response.message, i18n.language), 'info')
    } catch (error) {
      pushToast(
        error instanceof ApiRequestError
          ? localizeServerMessage(error.message, i18n.language)
          : t('subscription.errors.renewalUpdateFailed', { defaultValue: 'Không thể cập nhật trạng thái gia hạn' }),
        'error',
      )
    } finally {
      setIsMutatingRenewal(false)
    }
  }

  const handleSaveVatProfile = async (payload: {
    companyName?: string
    taxId?: string
    billingAddress?: string
    billingEmail?: string
  }) => {
    try {
      const res = await updateBillingProfileApi(payload)
      applySubscriptionSummary(res.subscription)
      pushToast(localizeServerMessage(res.message, i18n.language), 'info')
    } catch (error) {
      pushToast(
        error instanceof ApiRequestError
          ? localizeServerMessage(error.message, i18n.language)
          : t('billingPage.vatSaveError', { defaultValue: 'Không thể lưu thông tin hóa đơn VAT' }),
        'error',
      )
    }
  }

  const handleCancelScheduledChange = async () => {
    if (isCancelingSchedule) return
    setIsCancelingSchedule(true)
    try {
      const res = await scheduleSubscriptionPlanChangeApi({ planTier: null })
      applySubscriptionSummary(res.subscription)
      pushToast(localizeServerMessage(res.message, i18n.language), 'info')
    } catch (error) {
      pushToast(
        error instanceof ApiRequestError
          ? localizeServerMessage(error.message, i18n.language)
          : t('subscription.errors.scheduleChangeFailed', { defaultValue: 'Không thể hủy lịch chuyển đổi gói' }),
        'error',
      )
    } finally {
      setIsCancelingSchedule(false)
    }
  }

  const handleSubmitRefundRequest = async (transactionId: string, reason: string) => {
    setIsSubmittingRefund(true)
    try {
      const res = await requestTransactionRefundApi(transactionId, reason)
      applySubscriptionSummary(res.subscription)
      setRefundTargetTx(null)
      pushToast(localizeServerMessage(res.message, i18n.language), 'info')
    } catch (error) {
      pushToast(
        error instanceof ApiRequestError
          ? localizeServerMessage(error.message, i18n.language)
          : t('billingPage.refundRequestError', { defaultValue: 'Không thể gửi yêu cầu hoàn tiền' }),
        'error',
      )
    } finally {
      setIsSubmittingRefund(false)
    }
  }

  const handleOpenBillingPortal = async () => {
    if (isOpeningPortal) return
    setIsOpeningPortal(true)
    try {
      const res = await openBillingPortalApi()
      if (res.url) {
        window.location.assign(res.url)
      }
    } catch (error) {
      pushToast(
        error instanceof ApiRequestError
          ? localizeServerMessage(error.message, i18n.language)
          : t('billingPage.portalError', { defaultValue: 'Không thể mở cổng quản lý phương thức thanh toán' }),
        'error',
      )
    } finally {
      setIsOpeningPortal(false)
    }
  }

  return (
    <section className="billing-page-viewport ui-view-enter" aria-label={t('billingPage.title', { defaultValue: 'Hóa đơn & Gói đăng ký' })}>
      <div className="billing-page-shell">
        <header className="feed-page-header">
          <div className="feed-page-header__title">
            <span className="feed-page-header__icon" aria-hidden="true">
              <Receipt size={22} />
            </span>
            <div>
              <h1>{t('billingPage.title', { defaultValue: 'Hóa đơn & Giao dịch' })}</h1>
              <p>
                {t('billingPage.subtitle', {
                  defaultValue: 'Theo dõi gói đăng ký hiện tại, trạng thái gia hạn và tải biên lai giao dịch.',
                })}
              </p>
            </div>
          </div>
          <div className="billing-header-actions">
            <button type="button" className="feed-refresh-btn" onClick={onBackToSettings}>
              <ArrowLeft size={15} />
              <span>{t('billingPage.backSettings', { defaultValue: 'Cài đặt' })}</span>
            </button>
            <button
              type="button"
              className="feed-refresh-btn"
              disabled={isLoading}
              onClick={() => void refreshSubscription()}
            >
              <RefreshCw size={15} className={isLoading ? 'animate-spin' : undefined} />
              <span>{t('feed.refreshShort', { defaultValue: 'Làm mới' })}</span>
            </button>
          </div>
        </header>

        {isSandboxOnly ? (
          <div className="billing-sandbox-notice" role="note">
            <Info size={16} aria-hidden="true" />
            <span>
              {t('billingPage.sandboxNotice', {
                defaultValue: 'Hệ thống đang chạy thanh toán chế độ Sandbox (thử nghiệm). Giao dịch được kích hoạt tức thời để phục vụ kiểm thử.',
              })}
            </span>
          </div>
        ) : null}

        <section className="billing-plan-hero">
          <div className="billing-plan-hero__left">
            <div className="billing-plan-hero__label">
              <Crown size={15} aria-hidden="true" />
              <span>{t('billingPage.currentPlan', { defaultValue: 'Gói hiện tại' })}</span>
              <PlanBadge tier={effectiveTier} size="sm" />
            </div>
            <h2>
              {currentPlan ? getLocalizedPlanName(currentPlan, t, i18n.language) : effectiveTier.toUpperCase()}
            </h2>
            <p>
              {activeSub && activeSub.planTier !== 'free'
                ? activeSub.cancelAtPeriodEnd
                  ? t('billingPage.cancelingAt', {
                      date: formatDateDdMmYyyy(activeSub.currentPeriodEnd),
                      defaultValue: `Đã tắt tự động gia hạn · hết hạn ngày ${formatDateDdMmYyyy(activeSub.currentPeriodEnd)}`,
                    })
                  : activeSub.currentPeriodEnd
                    ? t('billingPage.renewsAt', {
                        date: formatDateDdMmYyyy(activeSub.currentPeriodEnd),
                        defaultValue: `Hiệu lực đến ngày ${formatDateDdMmYyyy(activeSub.currentPeriodEnd)}`,
                      })
                    : t('billingPage.activeLifetime', { defaultValue: 'Đang hoạt động' })
                : isRoleBypass
                  ? t('billingPage.roleBypassNote', {
                      defaultValue: 'Tài khoản quản trị được mở toàn bộ quyền lợi gói Pro.',
                    })
                  : t('billingPage.freeTierNote', { defaultValue: 'Bạn đang dùng gói Miễn phí.' })}
            </p>
          </div>

          <div className="billing-plan-hero__actions">
            {!isRoleBypass ? (
              <button
                type="button"
                className="profile-btn profile-btn--primary"
                onClick={() => openUpgradeModal({ requiredTier: effectiveTier === 'free' ? 'plus' : 'pro', currentTier: effectiveTier })}
              >
                <Sparkles size={15} />
                <span>{t('billingPage.managePlanBtn', { defaultValue: 'Nâng cấp / Đổi gói' })}</span>
              </button>
            ) : null}
            {hasStripeProvider ? (
              <button
                type="button"
                className="feed-refresh-btn"
                disabled={isOpeningPortal}
                onClick={() => void handleOpenBillingPortal()}
              >
                {isOpeningPortal ? <Loader2 size={15} className="animate-spin" /> : <CreditCard size={15} />}
                <span>{t('billingPage.managePaymentMethodsBtn', { defaultValue: 'Quản lý phương thức thanh toán' })}</span>
              </button>
            ) : null}
            {activeSub && activeSub.planTier !== 'free' && activeSub.billingCycle !== 'lifetime' ? (
              <button
                type="button"
                className={`feed-refresh-btn${activeSub.cancelAtPeriodEnd ? '' : ' is-danger'}`}
                disabled={isMutatingRenewal}
                onClick={() => {
                  if (activeSub.cancelAtPeriodEnd) {
                    void handleToggleRenewal('resume')
                  } else {
                    setIsCancelSurveyOpen(true)
                  }
                }}
              >
                {isMutatingRenewal ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : activeSub.cancelAtPeriodEnd ? (
                  <ShieldCheck size={15} />
                ) : (
                  <XCircle size={15} />
                )}
                <span>
                  {activeSub.cancelAtPeriodEnd
                    ? t('billingPage.resumeRenewal', { defaultValue: 'Khôi phục gia hạn' })
                    : t('billingPage.cancelRenewal', { defaultValue: 'Hủy gia hạn' })}
                </span>
              </button>
            ) : null}
          </div>
        </section>

        {activeSub?.scheduledPlanTier ? (
          <div className="billing-sandbox-notice" role="status" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <CalendarClock size={16} aria-hidden="true" />
              <span>
                {t('billingPage.scheduledChangeBanner', {
                  plan: activeSub.scheduledPlanTier.toUpperCase(),
                  cycle:
                    activeSub.scheduledBillingCycle === 'yearly'
                      ? t('billingPage.cycleYearly', { defaultValue: 'Năm' })
                      : t('billingPage.cycleMonthly', { defaultValue: 'Tháng' }),
                  date: formatDateDdMmYyyy(activeSub.currentPeriodEnd),
                  defaultValue: `Đã lên lịch chuyển sang gói ${activeSub.scheduledPlanTier.toUpperCase()} (${activeSub.scheduledBillingCycle === 'yearly' ? 'Năm' : 'Tháng'}) vào ngày ${formatDateDdMmYyyy(activeSub.currentPeriodEnd)}.`,
                })}
              </span>
            </div>
            <button
              type="button"
              className="feed-refresh-btn"
              disabled={isCancelingSchedule}
              onClick={() => void handleCancelScheduledChange()}
            >
              {isCancelingSchedule ? <Loader2 size={14} className="animate-spin" /> : <XCircle size={14} />}
              <span>{t('billingPage.cancelScheduleBtn', { defaultValue: 'Hủy lịch chuyển' })}</span>
            </button>
          </div>
        ) : null}

        {pendingIntents.length > 0 ? (
          <section className="billing-tx-card" aria-label={t('billingPage.pendingPaymentsTitle', { defaultValue: 'Giao dịch đang chờ thanh toán' })}>
            <div className="billing-tx-card__header">
              <h2>{t('billingPage.pendingPaymentsTitle', { defaultValue: 'Giao dịch đang chờ thanh toán' })}</h2>
              <span className="billing-tx-card__count">{pendingIntents.length}</span>
            </div>
            <div className="billing-tx-table-wrap">
              <table className="billing-tx-table">
                <tbody>
                  {pendingIntents.map((intent) => (
                    <tr key={intent.id}>
                      <td>{formatDateDdMmYyyy(intent.createdAt)}</td>
                      <td><PlanBadge tier={intent.planTier} size="xs" /></td>
                      <td>{intent.provider.toUpperCase()}</td>
                      <td><strong>{formatPlanPriceVnd(intent.amount, i18n.language)}</strong></td>
                      <td>
                        <span className="billing-status-pill is-pending">
                          {t('billingPage.statusPending', { defaultValue: 'Đang xử lý' })}
                        </span>
                      </td>
                      <td>
                        {intent.checkoutUrl ? (
                          <a className="feed-refresh-btn billing-dl-btn" href={intent.checkoutUrl} rel="noopener noreferrer">
                            <span>{t('billingPage.continuePayment', { defaultValue: 'Tiếp tục thanh toán' })}</span>
                          </a>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <section className="billing-tx-card">
          <div className="billing-tx-card__header">
            <h2>{t('billingPage.txHistoryTitle', { defaultValue: 'Lịch sử giao dịch & hóa đơn' })}</h2>
            <span className="billing-tx-card__count">{transactions.length}</span>
          </div>

          {isLoading && transactions.length === 0 ? (
            <div
              className="billing-skeleton-table"
              role="status"
              aria-busy="true"
              aria-label={t('billingPage.loading', { defaultValue: 'Đang tải lịch sử giao dịch' })}
            >
              {Array.from({ length: 4 }).map((_, idx) => (
                <div className="billing-skeleton-row" key={idx}>
                  <span className="skeleton-loader billing-skeleton-cell" />
                  <span className="skeleton-loader billing-skeleton-cell is-pill" />
                  <span className="skeleton-loader billing-skeleton-cell" />
                  <span className="skeleton-loader billing-skeleton-cell" />
                  <span className="skeleton-loader billing-skeleton-cell is-pill" />
                  <span className="skeleton-loader billing-skeleton-cell" />
                </div>
              ))}
            </div>
          ) : loadError && transactions.length === 0 ? (
            <div className="feed-state-card" role="alert">
              <Info size={28} strokeWidth={1.5} />
              <h2>{t('billingPage.loadErrorTitle', { defaultValue: 'Không thể tải dữ liệu giao dịch' })}</h2>
              <p>{loadError}</p>
              <button
                type="button"
                className="profile-btn profile-btn--primary"
                onClick={() => void reloadBilling(false)}
              >
                <RefreshCw size={15} />
                <span>{t('retry', { defaultValue: 'Thử lại' })}</span>
              </button>
            </div>
          ) : transactions.length === 0 ? (
            <div className="feed-state-card">
              <Receipt size={28} strokeWidth={1.5} />
              <h2>{t('billingPage.emptyTitle', { defaultValue: 'Chưa có giao dịch nào' })}</h2>
              <p>{t('billingPage.emptyDesc', { defaultValue: 'Mọi giao dịch nâng cấp hoặc gia hạn gói sẽ xuất hiện tại đây.' })}</p>
            </div>
          ) : (
            <div className="billing-tx-table-wrap">
              <table className="billing-tx-table">
                <thead>
                  <tr>
                    <th>{t('billingPage.colDate', { defaultValue: 'Ngày' })}</th>
                    <th>{t('billingPage.colPlan', { defaultValue: 'Gói' })}</th>
                    <th>{t('billingPage.colCycle', { defaultValue: 'Chu kỳ' })}</th>
                    <th>{t('billingPage.colAmount', { defaultValue: 'Số tiền' })}</th>
                    <th>{t('billingPage.colStatus', { defaultValue: 'Trạng thái' })}</th>
                    <th>{t('billingPage.colReceipt', { defaultValue: 'Biên lai' })}</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((tx) => {
                    const statusLabel =
                      tx.status === 'succeeded'
                        ? t('billingPage.statusSucceeded', { defaultValue: 'Thành công' })
                        : tx.status === 'failed'
                          ? t('billingPage.statusFailed', { defaultValue: 'Thất bại' })
                          : tx.status === 'refunded'
                            ? t('billingPage.statusRefunded', { defaultValue: 'Đã hoàn tiền' })
                            : t('billingPage.statusPending', { defaultValue: 'Đang xử lý' })
                    return (
                    <tr key={tx.id}>
                      <td data-label={t('billingPage.colDate', { defaultValue: 'Ngày' })}>{formatDateDdMmYyyy(tx.createdAt)}</td>
                      <td data-label={t('billingPage.colPlan', { defaultValue: 'Gói' })}>
                        <PlanBadge tier={tx.planTier} size="xs" />
                      </td>
                      <td data-label={t('billingPage.colCycle', { defaultValue: 'Chu kỳ' })}>
                        {tx.billingCycle === 'yearly'
                          ? t('billingPage.cycleYearly', { defaultValue: 'Năm' })
                          : tx.billingCycle === 'lifetime'
                            ? t('billingPage.cycleLifetime', { defaultValue: 'Trọn đời' })
                            : t('billingPage.cycleMonthly', { defaultValue: 'Tháng' })}
                      </td>
                      <td data-label={t('billingPage.colAmount', { defaultValue: 'Số tiền' })}>
                        <strong>{formatPlanPriceVnd(tx.amount, i18n.language)}</strong>
                        {tx.discountAmount && tx.discountAmount > 0 ? (
                          <small className="billing-tx-discount">
                            -{formatPlanPriceVnd(tx.discountAmount, i18n.language)}
                          </small>
                        ) : null}
                        {tx.couponCode ? (
                          <small className="billing-tx-discount">{tx.couponCode}</small>
                        ) : null}
                        {tx.prorationCredit && tx.prorationCredit > 0 ? (
                          <small className="billing-tx-discount">
                            {t('billingPage.prorationCreditBadge', {
                              amount: formatPlanPriceVnd(tx.prorationCredit, i18n.language),
                              defaultValue: `Khấu trừ: -${formatPlanPriceVnd(tx.prorationCredit, i18n.language)}`,
                            })}
                          </small>
                        ) : null}
                      </td>
                      <td data-label={t('billingPage.colStatus', { defaultValue: 'Trạng thái' })}>
                        <span className={`billing-status-pill is-${tx.status}`}>
                          {statusLabel}
                        </span>
                      </td>
                      <td data-label={t('billingPage.colReceipt', { defaultValue: 'Biên lai' })}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="feed-refresh-btn billing-dl-btn"
                            disabled={Boolean(downloadingTxId)}
                            aria-label={t('billingPage.downloadPdfAria', {
                              id: tx.id,
                              defaultValue: `Tải hóa đơn PDF cho giao dịch ${tx.id}`,
                            })}
                            onClick={() => void handleDownloadInvoicePdf(tx)}
                          >
                            {downloadingTxId === tx.id ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <FileDown size={14} />
                            )}
                            <span>
                              {downloadingTxId === tx.id
                                ? t('billingPage.downloadingPdf', { defaultValue: 'Đang tạo' })
                                : t('billingPage.downloadPdf', { defaultValue: 'PDF' })}
                            </span>
                          </button>
                          {tx.status === 'succeeded' && tx.amount > 0 ? (() => {
                            const existingReq = refundRequests.find((r) => r.transactionId === tx.id && r.status === 'pending')
                            if (existingReq) {
                              return (
                                <span className="billing-status-pill is-pending" style={{ fontSize: 11.5 }}>
                                  {t('billingPage.refundRequestedBadge', { defaultValue: 'Đã gửi hoàn tiền' })}
                                </span>
                              )
                            }
                            return (
                              <button
                                type="button"
                                className="feed-refresh-btn billing-dl-btn"
                                onClick={() => setRefundTargetTx(tx)}
                              >
                                <RotateCcw size={13} />
                                <span>{t('billingPage.requestRefundBtn', { defaultValue: 'Hoàn tiền' })}</span>
                              </button>
                            )
                          })() : null}
                        </div>
                      </td>
                    </tr>
                  )})}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <VatBillingProfileCard
          profile={summary?.billingProfile}
          onSave={handleSaveVatProfile}
        />
      </div>

      <CancelSurveyModal
        isOpen={isCancelSurveyOpen}
        periodEndLabel={formatDateDdMmYyyy(activeSub?.currentPeriodEnd)}
        isSubmitting={isMutatingRenewal}
        onClose={() => setIsCancelSurveyOpen(false)}
        onSwitchPlanInstead={() =>
          openUpgradeModal({ requiredTier: effectiveTier === 'pro' ? 'plus' : 'pro', currentTier: effectiveTier })
        }
        onConfirmCancel={async (survey) => {
          await handleToggleRenewal('cancel', survey)
          setIsCancelSurveyOpen(false)
        }}
      />

      <RefundRequestModal
        transaction={refundTargetTx}
        isSubmitting={isSubmittingRefund}
        onClose={() => setRefundTargetTx(null)}
        onSubmit={handleSubmitRefundRequest}
      />
    </section>
  )
}
