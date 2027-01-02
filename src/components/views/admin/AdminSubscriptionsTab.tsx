import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import {
  CalendarClock,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crown,
  Filter,
  Gift,
  History,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  adminDeletePromotion,
  adminRefundTransaction,
  adminTogglePromotion,
  adminUpdateUserSubscription,
  fetchAdminSubscriptions,
  type AdminSubscriptionSubscriber,
  type AdminSubscriptionsOverview,
} from '../../../services/api/subscriptionApi'
import {
  SUBSCRIPTION_PLANS,
  formatPlanPriceVnd,
  formatPromotionDiscountLabel,
  getActivePlanPromotion,
  getLocalizedPlanDescription,
  getLocalizedPlanName,
  getLocalizedPromotionName,
  type AdminBillingCycle,
  type PlanTier,
  type SubscriptionPlanDefinition,
  type SubscriptionPromotion,
} from '../../../utils/subscriptionPlans'
import { useSubscription } from '../../providers/SubscriptionProvider'
import { AdminEditPlanModal } from './AdminEditPlanModal'
import { AdminPromotionModal } from './AdminPromotionModal'
import { AdminCouponsSection } from './AdminCouponsSection'
import { AdminSelect } from './AdminSelect'
import { AdminColumnVisibilityMenu } from './AdminColumnVisibilityMenu'
import { useVisibleColumns } from '../../../hooks/ui/useVisibleColumns'
import { AvatarFallback } from '../../ui/AvatarFallback'
import { PlanBadge } from '../../ui/PlanBadge'
import { VerifiedBadge } from '../../ui/VerifiedBadge'
import { ApiRequestError } from '../../../services/api/apiClient'
import { useResizableColumns, type ResizableColumnConfig } from '../../../hooks/ui/useResizableColumns'
import { AdminColGroup, AdminColResizer } from './AdminResizableTableParts'
import { formatAdminDate, formatAdminDateTime, formatNumber } from './AdminUtils'

const SUBSCRIBERS_TABLE_COLUMNS: readonly ResizableColumnConfig[] = [
  { key: 'user', defaultWidth: 260, minWidth: 180, maxWidth: 460 },
  { key: 'plan', defaultWidth: 155, minWidth: 110, maxWidth: 280 },
  { key: 'cycle', defaultWidth: 120, minWidth: 95, maxWidth: 220 },
  { key: 'expires', defaultWidth: 135, minWidth: 105, maxWidth: 240 },
  { key: 'status', defaultWidth: 140, minWidth: 105, maxWidth: 240 },
  { key: 'action', defaultWidth: 155, minWidth: 125, maxWidth: 260 },
]

const TRANSACTIONS_TABLE_COLUMNS: readonly ResizableColumnConfig[] = [
  { key: 'date', defaultWidth: 135, minWidth: 105, maxWidth: 220 },
  { key: 'user', defaultWidth: 260, minWidth: 180, maxWidth: 400 },
  { key: 'plan', defaultWidth: 110, minWidth: 90, maxWidth: 200 },
  { key: 'cycle', defaultWidth: 120, minWidth: 95, maxWidth: 200 },
  { key: 'amount', defaultWidth: 135, minWidth: 105, maxWidth: 240 },
  { key: 'status', defaultWidth: 210, minWidth: 165, maxWidth: 320 },
]

const SUBSCRIBERS_LOCKED_COLUMNS = ['user', 'action'] as const
const TRANSACTIONS_LOCKED_COLUMNS = ['user'] as const

const SUB_PAGE_SIZE_OPTIONS = [5, 10, 20] as const
const TX_PAGE_SIZE_OPTIONS = [5, 10, 20] as const
const MODAL_EXIT_DURATION_MS = 180

type AssignFormSnapshot = {
  planTier: PlanTier
  billingCycle: AdminBillingCycle
  durationDays: string
  note: string
}

type AdminSubscriptionsTabProps = {
  currentUserRole?: string
  pushToast?: (text: string, tone?: 'info' | 'error') => void
  onOpenUserById?: (publicId: string) => void
}

function formatDate(value: string | null | undefined, _locale?: string): string {
  return formatAdminDate(value)
}

function formatDateTime(value: string | null | undefined, _locale?: string): string {
  return formatAdminDateTime(value)
}

export function AdminSubscriptionsTab({ currentUserRole, pushToast, onOpenUserById }: AdminSubscriptionsTabProps) {
  const isOwner = currentUserRole === 'owner'
  const { t, i18n } = useTranslation('common')
  const { t: tAdmin } = useTranslation('admin')
  const { plans: livePlans, applyPlansCatalog } = useSubscription()

  const [data, setData] = useState<AdminSubscriptionsOverview | null>(null)
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlanDefinition | null>(null)
  const [promoModalOpen, setPromoModalOpen] = useState(false)
  const [editingPromotion, setEditingPromotion] = useState<SubscriptionPromotion | null>(null)
  const [togglingPromoId, setTogglingPromoId] = useState<string | null>(null)
  const [deletingPromoId, setDeletingPromoId] = useState<string | null>(null)
  const [confirmDeletePromoId, setConfirmDeletePromoId] = useState<string | null>(null)
  const [refundingTxId, setRefundingTxId] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [tierFilter, setTierFilter] = useState<'all' | PlanTier>('all')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(20)

  const [txPage, setTxPage] = useState(1)
  const [txPageSize, setTxPageSize] = useState<number>(10)

  const [editingUser, setEditingUser] = useState<AdminSubscriptionSubscriber | null>(null)
  const [isModalClosing, setIsModalClosing] = useState(false)
  const [initialForm, setInitialForm] = useState<AssignFormSnapshot>({
    planTier: 'plus',
    billingCycle: 'monthly',
    durationDays: '',
    note: '',
  })
  const [formTier, setFormTier] = useState<PlanTier>('plus')
  const [formCycle, setFormCycle] = useState<AdminBillingCycle>('monthly')
  const [formDurationDays, setFormDurationDays] = useState('')
  const [formNote, setFormNote] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const closeModalTimerRef = useRef<number | null>(null)

  const closeAssignModal = useCallback(() => {
    if (closeModalTimerRef.current !== null) return
    setIsModalClosing(true)
    closeModalTimerRef.current = window.setTimeout(() => {
      closeModalTimerRef.current = null
      setEditingUser(null)
      setIsModalClosing(false)
    }, MODAL_EXIT_DURATION_MS)
  }, [])

  useEffect(() => {
    return () => {
      if (closeModalTimerRef.current !== null) {
        window.clearTimeout(closeModalTimerRef.current)
        closeModalTimerRef.current = null
      }
    }
  }, [])

  const subColumns = useResizableColumns('admin-subscriptions', SUBSCRIBERS_TABLE_COLUMNS)
  const txColumns = useResizableColumns('admin-subscription-transactions', TRANSACTIONS_TABLE_COLUMNS)
  const subColVis = useVisibleColumns('admin-subscriptions', SUBSCRIBERS_TABLE_COLUMNS, SUBSCRIBERS_LOCKED_COLUMNS)
  const txColVis = useVisibleColumns('admin-subscription-transactions', TRANSACTIONS_TABLE_COLUMNS, TRANSACTIONS_LOCKED_COLUMNS)
  const subColumnDefs = useMemo(
    () => [
      { key: 'user', label: t('subscription.admin.colUser', { defaultValue: 'Người dùng' }), locked: true },
      { key: 'plan', label: t('subscription.table.plan', { defaultValue: 'Gói' }) },
      { key: 'cycle', label: t('subscription.table.cycle', { defaultValue: 'Chu kỳ' }) },
      { key: 'expires', label: t('subscription.table.expires', { defaultValue: 'Hết hạn' }) },
      { key: 'status', label: t('subscription.table.status', { defaultValue: 'Trạng thái' }) },
      { key: 'action', label: t('subscription.admin.colAction', { defaultValue: 'Thao tác' }), locked: true },
    ],
    [t],
  )
  const txColumnDefs = useMemo(
    () => [
      { key: 'date', label: t('subscription.table.date', { defaultValue: 'Ngày' }) },
      { key: 'user', label: t('subscription.admin.colUser', { defaultValue: 'Người dùng' }), locked: true },
      { key: 'plan', label: t('subscription.table.plan', { defaultValue: 'Gói' }) },
      { key: 'cycle', label: t('subscription.table.cycle', { defaultValue: 'Chu kỳ' }) },
      { key: 'amount', label: t('subscription.table.amount', { defaultValue: 'Số tiền' }) },
      { key: 'status', label: t('subscription.table.status', { defaultValue: 'Trạng thái' }) },
    ],
    [t],
  )
  const loadSeqRef = useRef(0)

  const loadData = useCallback(async () => {
    const seq = ++loadSeqRef.current
    setIsLoading(true)
    try {
      const response = await fetchAdminSubscriptions({
        page,
        limit: pageSize,
        tier: tierFilter,
        search,
      })
      if (loadSeqRef.current !== seq) return
      setData(response)
      setTxPage(1)
    } catch (error) {
      if (loadSeqRef.current !== seq) return
      pushToast?.(
        error instanceof ApiRequestError
          ? error.message
          : t('subscription.errors.loadAdminFailed', {
              defaultValue: 'Không thể tải danh sách gói người dùng',
            }),
        'error',
      )
    } finally {
      if (loadSeqRef.current === seq) {
        setIsLoading(false)
      }
    }
  }, [page, pageSize, tierFilter, search, pushToast, t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData()
    }, 180)
    return () => window.clearTimeout(timer)
  }, [loadData])

  useEffect(() => {
    const handlePlansUpdated = () => {
      void loadData()
    }
    window.addEventListener('subscription:plans_updated', handlePlansUpdated)
    return () => window.removeEventListener('subscription:plans_updated', handlePlansUpdated)
  }, [loadData])

  const handleTogglePromotion = async (promo: SubscriptionPromotion) => {
    if (togglingPromoId) return
    setTogglingPromoId(promo.id)
    try {
      const response = await adminTogglePromotion(promo.id, !promo.isActive)
      setData((prev) =>
        prev ? { ...prev, promotions: response.promotions, plans: response.plans } : prev,
      )
      applyPlansCatalog(response.plans)
      pushToast?.(response.message, 'info')
    } catch (error) {
      pushToast?.(
        error instanceof ApiRequestError
          ? error.message
          : t('subscription.errors.togglePromotionFailed', {
              defaultValue: 'Không thể thay đổi trạng thái khuyến mãi',
            }),
        'error',
      )
    } finally {
      setTogglingPromoId(null)
    }
  }

  const handleDeletePromotion = async (promoId: string) => {
    if (deletingPromoId) return
    setDeletingPromoId(promoId)
    try {
      const response = await adminDeletePromotion(promoId)
      setData((prev) =>
        prev ? { ...prev, promotions: response.promotions, plans: response.plans } : prev,
      )
      applyPlansCatalog(response.plans)
      setConfirmDeletePromoId(null)
      pushToast?.(response.message, 'info')
    } catch (error) {
      pushToast?.(
        error instanceof ApiRequestError
          ? error.message
          : t('subscription.errors.deletePromotionFailed', {
              defaultValue: 'Không thể xóa chương trình khuyến mãi',
            }),
        'error',
      )
    } finally {
      setDeletingPromoId(null)
    }
  }

  useEffect(() => {
    if (!editingUser) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) {
        closeAssignModal()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [editingUser, isSaving, closeAssignModal])

  function openAssignModal(subscriber: AdminSubscriptionSubscriber) {
    if (closeModalTimerRef.current !== null) {
      window.clearTimeout(closeModalTimerRef.current)
      closeModalTimerRef.current = null
    }
    const nextSnapshot: AssignFormSnapshot = {
      planTier: subscriber.planTier,
      billingCycle: subscriber.subscription?.billingCycle || 'monthly',
      durationDays: '',
      note: '',
    }
    setIsModalClosing(false)
    setInitialForm(nextSnapshot)
    setEditingUser(subscriber)
    setFormTier(nextSnapshot.planTier)
    setFormCycle(nextSnapshot.billingCycle)
    setFormDurationDays(nextSnapshot.durationDays)
    setFormNote(nextSnapshot.note)
  }

  const trimmedDuration = formDurationDays.trim()
  const showDurationField = formTier !== 'free' && formCycle !== 'lifetime'
  const isDurationValid =
    !showDurationField ||
    trimmedDuration === '' ||
    (/^\d+$/.test(trimmedDuration) && Number(trimmedDuration) >= 1 && Number(trimmedDuration) <= 3650)

  const hasFormChanges =
    formTier !== initialForm.planTier ||
    (formTier !== 'free' && formCycle !== initialForm.billingCycle) ||
    (showDurationField && trimmedDuration !== initialForm.durationDays) ||
    formNote.trim() !== initialForm.note

  const canSaveAssignment = Boolean(editingUser) && hasFormChanges && isDurationValid && !isSaving

  async function handleSaveAssignment() {
    if (!editingUser || !canSaveAssignment) return
    setIsSaving(true)
    try {
      const parsedDays = showDurationField && trimmedDuration ? Number.parseInt(trimmedDuration, 10) : null
      const response = await adminUpdateUserSubscription(editingUser.userId, {
        planTier: formTier,
        billingCycle: formCycle,
        durationDays: parsedDays && parsedDays > 0 ? parsedDays : null,
        note: formNote.trim() || null,
      })
      pushToast?.(response.message, 'info')
      closeAssignModal()
      await loadData()
    } catch (error) {
      pushToast?.(
        error instanceof ApiRequestError
          ? error.message
          : t('subscription.errors.adminUpdateFailed', {
              defaultValue: 'Không thể cập nhật gói đăng ký',
            }),
        'error',
      )
    } finally {
      setIsSaving(false)
    }
  }

  const counts = data?.stats?.counts ?? { free: 0, plus: 0, pro: 0 }
  const totalAllUsers = counts.free + counts.plus + counts.pro
  const activePaid = data?.stats?.activePaidSubscriptions ?? 0
  const totalRevenue = data?.stats?.totalRevenue ?? 0
  const revenue30d = data?.stats?.revenue30d ?? 0
  const subscribers = data?.subscribers ?? []
  const transactions = data?.recentTransactions ?? []
  const pagination = data?.pagination ?? { page: 1, limit: pageSize, total: 0, totalPages: 1 }

  const txTotal = transactions.length
  const txTotalPages = Math.max(1, Math.ceil(txTotal / txPageSize))
  const safeTxPage = Math.min(txPage, txTotalPages)
  const paginatedTransactions = useMemo(() => {
    const start = (safeTxPage - 1) * txPageSize
    return transactions.slice(start, start + txPageSize)
  }, [transactions, safeTxPage, txPageSize])

  const catalogPlans = data?.plans?.length ? data.plans : livePlans.length ? livePlans : SUBSCRIPTION_PLANS
  const promotions = data?.promotions ?? []
  const activePromoCount = useMemo(
    () => promotions.filter((p) => p.status === 'active').length,
    [promotions],
  )
  const planNameMap = useMemo(() => {
    const entries = catalogPlans.map((plan) => [
      plan.id,
      getLocalizedPlanName(plan, t, i18n.language),
    ])
    return Object.fromEntries(entries) as Record<PlanTier, string>
  }, [catalogPlans, t, i18n.language])

  const tierPills: ReadonlyArray<{ id: 'all' | PlanTier; label: string; count: number }> = [
    { id: 'all', label: t('subscription.admin.allTiers', { defaultValue: 'Tất cả gói' }), count: totalAllUsers },
    { id: 'free', label: planNameMap.free || t('subscription.tiers.free.name', { defaultValue: 'Thường (Free)' }), count: counts.free },
    { id: 'plus', label: planNameMap.plus || t('subscription.tiers.plus.name', { defaultValue: 'Plus' }), count: counts.plus },
    { id: 'pro', label: planNameMap.pro || t('subscription.tiers.pro.name', { defaultValue: 'Pro' }), count: counts.pro },
  ]

  return (
    <div className="admin-tab-pane admin-tab-subscriptions admin-sub-page">
      <div className="admin-dashboard-cards admin-sub-kpi-cards">
        <div className="stat-card">
          <div className="stat-icon users-icon"><Crown size={22} /></div>
          <div className="stat-info">
            <h3>{t('subscription.admin.kpiActivePaid', { defaultValue: 'Thuê bao trả phí' })}</h3>
            <div className="stat-value">
              {isLoading && !data ? (
                <span className="skeleton skeleton-text" style={{ display: 'block', width: '64px', height: '28px', marginTop: '4px' }} />
              ) : (
                formatNumber(activePaid)
              )}
            </div>
            <span className="stat-trend positive">
              {t('subscription.admin.kpiActivePaidHint', { defaultValue: 'Đang hoạt động' })}
            </span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon online-icon"><Users size={22} /></div>
          <div className="stat-info">
            <h3>{t('subscription.admin.kpiBreakdown', { defaultValue: 'Free / Plus / Pro' })}</h3>
            <div className="stat-value">
              {isLoading && !data ? (
                <span className="skeleton skeleton-text" style={{ display: 'block', width: '100px', height: '28px', marginTop: '4px' }} />
              ) : (
                `${formatNumber(counts.free)} / ${formatNumber(counts.plus)} / ${formatNumber(counts.pro)}`
              )}
            </div>
            <span className="stat-trend">
              {t('subscription.admin.kpiTotalUsers', {
                count: totalAllUsers,
                defaultValue: `${formatNumber(totalAllUsers)} tài khoản`,
              })}
            </span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon active-icon"><TrendingUp size={22} /></div>
          <div className="stat-info">
            <h3>{t('subscription.admin.kpiRevenue30d', { defaultValue: 'Doanh thu 30 ngày' })}</h3>
            <div className="stat-value">
              {isLoading && !data ? (
                <span className="skeleton skeleton-text" style={{ display: 'block', width: '110px', height: '28px', marginTop: '4px' }} />
              ) : (
                formatPlanPriceVnd(revenue30d, i18n.language)
              )}
            </div>
            <span className="stat-trend positive">
              {t('subscription.admin.kpiLast30dHint', { defaultValue: '30 ngày gần nhất' })}
            </span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon alert-icon"><Wallet size={22} /></div>
          <div className="stat-info">
            <h3>{t('subscription.admin.kpiRevenueTotal', { defaultValue: 'Tổng doanh thu' })}</h3>
            <div className="stat-value">
              {isLoading && !data ? (
                <span className="skeleton skeleton-text" style={{ display: 'block', width: '110px', height: '28px', marginTop: '4px' }} />
              ) : (
                formatPlanPriceVnd(totalRevenue, i18n.language)
              )}
            </div>
            <span className="stat-trend">
              {t('subscription.admin.kpiTotalTx', {
                count: data?.stats?.totalTransactions ?? txTotal,
                defaultValue: `${formatNumber(data?.stats?.totalTransactions ?? txTotal)} giao dịch`,
              })}
            </span>
          </div>
        </div>
      </div>

      <div className={`admin-content-section admin-plan-catalog-section${!isOwner ? ' is-readonly' : ''}`}>
        <div className="section-header">
          <div>
            <h2>
              <SlidersHorizontal size={20} />
              {t('subscription.admin.catalogTitle', { defaultValue: 'Cấu hình gói đăng ký' })}
            </h2>
            <p className="section-subtitle">
              {t('subscription.admin.catalogSubtitle', {
                defaultValue: 'Chỉnh sửa tên, giá, mô tả, hạn mức và quyền lợi của từng gói trực tiếp trên hệ thống',
              })}
            </p>
          </div>
          {!isOwner ? (
            <span className="admin-owner-only-pill">
              <Lock size={13} aria-hidden="true" />
              <span>{tAdmin('ownerOnlyBadge', { defaultValue: 'Chỉ Owner' })}</span>
            </span>
          ) : null}
        </div>

        {!isOwner ? (
          <div className="admin-owner-only-banner" role="note">
            <Lock size={15} aria-hidden="true" />
            <span>
              {t('subscription.admin.ownerOnlyCatalogBanner', {
                defaultValue:
                  'Chế độ chỉ xem — Chỉ Chủ sở hữu (Owner) mới có quyền chỉnh sửa tên, giá, hạn mức và quyền lợi các gói đăng ký.',
              })}
            </span>
          </div>
        ) : null}

        <div
          className={`admin-plan-catalog-grid${!isOwner ? ' is-readonly' : ''}`}
          aria-disabled={!isOwner || undefined}
        >
          {catalogPlans.map((plan) => {
            const TierIcon = plan.id === 'pro' ? Crown : plan.id === 'plus' ? Sparkles : Shield
            const displayName = getLocalizedPlanName(plan, t, i18n.language)
            const displayDesc = getLocalizedPlanDescription(plan, i18n.language)
            const unlimitedLabel = t('subscription.admin.unlimited', { defaultValue: 'Không giới hạn' })
            const pinnedText =
              plan.entitlements.maxPinnedConversations === null
                ? unlimitedLabel
                : String(plan.entitlements.maxPinnedConversations)

            return (
              <article
                key={plan.id}
                className={`admin-plan-card admin-plan-card--${plan.id}${plan.highlighted ? ' is-highlighted' : ''}`}
              >
                <div className="admin-plan-card__top">
                  <div className="admin-plan-card__identity">
                    <span className={`admin-plan-card__icon admin-plan-icon--${plan.id}`}>
                      <TierIcon size={18} />
                    </span>
                    <div className="admin-plan-card__titles">
                      <h3>{displayName}</h3>
                      <span className="admin-plan-card__tier-code">{plan.id.toUpperCase()}</span>
                    </div>
                  </div>
                  <div className="admin-plan-card__badges">
                    {plan.highlighted ? (
                      <span className="admin-plan-badge admin-plan-badge--popular">
                        {t('subscription.admin.popularBadge', { defaultValue: 'Nổi bật' })}
                      </span>
                    ) : null}
                    <span
                      className={`admin-plan-badge${plan.isCustomized ? ' admin-plan-badge--custom' : ''}`}
                    >
                      {plan.isCustomized
                        ? t('subscription.admin.customizedBadge', { defaultValue: 'Đã tùy chỉnh' })
                        : t('subscription.admin.defaultBadge', { defaultValue: 'Mặc định' })}
                    </span>
                  </div>
                </div>

                {displayDesc ? <p className="admin-plan-card__desc">{displayDesc}</p> : null}

                <div className="admin-plan-card__pricing">
                  {(() => {
                    const monthlyPromo = getActivePlanPromotion(plan, 'monthly')
                    const yearlyPromo = getActivePlanPromotion(plan, 'yearly')
                    return (
                      <>
                        <div className="admin-plan-card__price-main">
                          <strong>
                            {formatPlanPriceVnd(
                              monthlyPromo ? monthlyPromo.finalAmount : plan.prices.monthly,
                              i18n.language,
                            )}
                          </strong>
                          <span>{t('subscription.admin.perMonthShort', { defaultValue: '/tháng' })}</span>
                          {monthlyPromo ? (
                            <>
                              <span className="admin-promo-price-old">
                                {formatPlanPriceVnd(monthlyPromo.originalAmount, i18n.language)}
                              </span>
                              <span className="admin-promo-pill-inline">
                                -{monthlyPromo.discountPercent}%
                              </span>
                            </>
                          ) : null}
                        </div>
                        {plan.id !== 'free' ? (
                          <div className="admin-plan-card__price-sub">
                            <span>
                              {formatPlanPriceVnd(
                                yearlyPromo ? yearlyPromo.finalAmount : plan.prices.yearly,
                                i18n.language,
                              )}
                              {t('subscription.admin.perYearShort', { defaultValue: '/năm' })}
                            </span>
                            {yearlyPromo ? (
                              <>
                                <span className="admin-promo-price-old">
                                  {formatPlanPriceVnd(yearlyPromo.originalAmount, i18n.language)}
                                </span>
                                <span className="admin-promo-pill-inline">
                                  -{yearlyPromo.discountPercent}%
                                </span>
                              </>
                            ) : plan.yearlyDiscountPercent > 0 ? (
                              <span className="admin-plan-discount-pill">-{plan.yearlyDiscountPercent}%</span>
                            ) : null}
                          </div>
                        ) : null}
                      </>
                    )
                  })()}
                </div>

                <div className="admin-plan-card__specs">
                  <span>
                    {t('subscription.admin.summaryPinned', {
                      value: pinnedText,
                      defaultValue: `Ghim: ${pinnedText}`,
                    })}
                  </span>
                  <span>
                    {t('subscription.admin.summaryUpload', {
                      value: plan.entitlements.maxAttachmentSizeMB,
                      defaultValue: `Tệp: ${plan.entitlements.maxAttachmentSizeMB}MB`,
                    })}
                  </span>
                  <span>
                    {t('subscription.admin.summaryGroup', {
                      value: plan.entitlements.maxGroupMembers,
                      defaultValue: `Nhóm: ${plan.entitlements.maxGroupMembers}`,
                    })}
                  </span>
                  <span>
                    {t('subscription.admin.summaryPost', {
                      media: plan.entitlements.maxPostMedia,
                      chars: plan.entitlements.maxPostLength,
                      defaultValue: `Bài: ${plan.entitlements.maxPostMedia} media · ${plan.entitlements.maxPostLength} ký tự`,
                    })}
                  </span>
                </div>

                <div className="admin-plan-card__footer">
                  <span className="admin-plan-card__updated">
                    {plan.updatedAt
                      ? t('subscription.admin.summaryUpdatedAt', {
                          date: formatDate(plan.updatedAt, i18n.language),
                          defaultValue: `Cập nhật: ${formatDate(plan.updatedAt, i18n.language)}`,
                        })
                      : ''}
                  </span>
                  <button
                    type="button"
                    className="btn-secondary admin-plan-edit-btn"
                    disabled={!isOwner}
                    title={!isOwner ? tAdmin('ownerOnlyActionTooltip', { defaultValue: 'Chỉ Chủ sở hữu (Owner) mới có quyền thực hiện thao tác này.' }) : undefined}
                    onClick={() => {
                      if (!isOwner) return
                      setEditingPlan(plan)
                    }}
                  >
                    {!isOwner ? (
                      <>
                        <Lock size={13} aria-hidden="true" />
                        <span>{tAdmin('ownerOnlyBadge', { defaultValue: 'Chỉ Owner' })}</span>
                      </>
                    ) : (
                      <>
                        <Pencil size={14} />
                        <span>{t('subscription.admin.editPlanBtn', { defaultValue: 'Chỉnh sửa gói' })}</span>
                      </>
                    )}
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      </div>

      <div className="admin-content-section admin-promo-section">
        <div className="section-header">
          <div>
            <h2>
              <Gift size={20} />
              <span>{t('subscription.admin.promotionsTitle', { defaultValue: 'Khuyến mãi dịp lễ & sự kiện' })}</span>
              {activePromoCount > 0 ? (
                <span className="admin-promo-active-counter">
                  {t('subscription.admin.promotionsActiveCount', {
                    count: activePromoCount,
                    defaultValue: `${activePromoCount} đang chạy`,
                  })}
                </span>
              ) : null}
            </h2>
            <p className="section-subtitle">
              {t('subscription.admin.promotionsSubtitle', {
                defaultValue: 'Tạo và lên lịch giảm giá gói Plus/Pro cho Tết, Black Friday, ngày lễ hoặc sự kiện đặc biệt',
              })}
            </p>
          </div>
          <div className="audit-toolbar">
            <button
              type="button"
              className="sub-btn sub-btn--primary admin-promo-create-btn"
              disabled={!isOwner}
              title={!isOwner ? tAdmin('ownerOnlyActionTooltip', { defaultValue: 'Chỉ Chủ sở hữu (Owner) mới có quyền thực hiện thao tác này.' }) : undefined}
              onClick={() => {
                if (!isOwner) return
                setEditingPromotion(null)
                setPromoModalOpen(true)
              }}
            >
              {!isOwner ? <Lock size={14} aria-hidden="true" /> : <Plus size={16} />}
              <span>
                {!isOwner
                  ? tAdmin('ownerOnlyBadge', { defaultValue: 'Chỉ Owner' })
                  : t('subscription.admin.promoCreateBtn', { defaultValue: 'Tạo khuyến mãi' })}
              </span>
            </button>
          </div>
        </div>

        {promotions.length === 0 ? (
          <div className="admin-empty-row admin-promo-empty">
            <Tag size={32} />
            <p>
              {t('subscription.admin.promoEmpty', {
                defaultValue: 'Chưa có chương trình khuyến mãi nào. Nhấn "Tạo khuyến mãi" để thêm ưu đãi dịp lễ.',
              })}
            </p>
          </div>
        ) : (
          <div className="admin-promo-grid">
            {promotions.map((promo) => {
              const displayName = getLocalizedPromotionName(promo, i18n.language)
              const statusLabel =
                promo.status === 'active'
                  ? t('subscription.admin.promoStatusActive', { defaultValue: 'Đang diễn ra' })
                  : promo.status === 'scheduled'
                    ? t('subscription.admin.promoStatusScheduled', { defaultValue: 'Sắp diễn ra' })
                    : promo.status === 'expired'
                      ? t('subscription.admin.promoStatusExpired', { defaultValue: 'Đã kết thúc' })
                      : t('subscription.admin.promoStatusDisabled', { defaultValue: 'Đã tạm tắt' })
              const isConfirmingDelete = confirmDeletePromoId === promo.id
              const isToggling = togglingPromoId === promo.id
              const isDeleting = deletingPromoId === promo.id

              return (
                <article
                  key={promo.id}
                  className={`admin-promo-card is-${promo.status}`}
                >
                  <div className="admin-promo-card__head">
                    <div className="admin-promo-card__title-wrap">
                      <span className="admin-promo-card__discount">
                        {formatPromotionDiscountLabel(promo, i18n.language)}
                      </span>
                      <div className="admin-promo-card__titles">
                        <h3>{displayName}</h3>
                        {promo.occasion ? (
                          <span className="admin-promo-card__occasion">{promo.occasion}</span>
                        ) : null}
                      </div>
                    </div>
                    <span className={`admin-promo-status-pill is-${promo.status}`}>
                      {statusLabel}
                    </span>
                  </div>

                  <div className="admin-promo-card__meta">
                    <div className="admin-promo-card__chips">
                      {promo.targetPlans.map((tier) => (
                        <span key={tier} className="admin-promo-meta-chip">
                          {planNameMap[tier] || tier.toUpperCase()}
                        </span>
                      ))}
                      {promo.targetCycles.map((cycle) => (
                        <span key={cycle} className="admin-promo-meta-chip is-cycle">
                          {cycle === 'yearly'
                            ? t('subscription.billing.yearly', { defaultValue: 'Hàng năm' })
                            : t('subscription.billing.monthly', { defaultValue: 'Hàng tháng' })}
                        </span>
                      ))}
                    </div>
                    <div className="admin-promo-card__window">
                      <CalendarClock size={13} />
                      <span>
                        {formatDateTime(promo.startsAt, i18n.language)} →{' '}
                        {formatDateTime(promo.endsAt, i18n.language)}
                      </span>
                    </div>
                  </div>

                  {isConfirmingDelete ? (
                    <div className="admin-promo-card__confirm-delete">
                      <span>
                        {t('subscription.admin.promoDeleteConfirm', {
                          defaultValue: 'Xóa khuyến mãi này?',
                        })}
                      </span>
                      <div className="admin-promo-card__confirm-actions">
                        <button
                          type="button"
                          className="sub-btn sub-btn--ghost admin-promo-btn-sm"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeletePromoId(null)}
                        >
                          {t('actions.cancel', { defaultValue: 'Hủy' })}
                        </button>
                        <button
                          type="button"
                          className="sub-btn sub-btn--cancel admin-promo-btn-sm"
                          disabled={!isOwner || isDeleting}
                          onClick={() => {
                            if (!isOwner) return
                            void handleDeletePromotion(promo.id)
                          }}
                        >
                          {isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                          <span>{t('subscription.admin.promoDeleteBtn', { defaultValue: 'Xóa' })}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="admin-promo-card__actions">
                      <button
                        type="button"
                        className={`btn-secondary admin-promo-action-btn${promo.isActive ? ' is-on' : ''}`}
                        disabled={!isOwner || isToggling}
                        title={!isOwner ? tAdmin('ownerOnlyActionTooltip', { defaultValue: 'Chỉ Chủ sở hữu (Owner) mới có quyền thực hiện thao tác này.' }) : undefined}
                        onClick={() => {
                          if (!isOwner) return
                          void handleTogglePromotion(promo)
                        }}
                      >
                        {isToggling ? <Loader2 size={13} className="animate-spin" /> : <Power size={13} />}
                        <span>
                          {promo.isActive
                            ? t('subscription.admin.promoDisableBtn', { defaultValue: 'Tạm tắt' })
                            : t('subscription.admin.promoEnableBtn', { defaultValue: 'Bật lại' })}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="btn-secondary admin-promo-action-btn"
                        disabled={!isOwner}
                        title={!isOwner ? tAdmin('ownerOnlyActionTooltip', { defaultValue: 'Chỉ Chủ sở hữu (Owner) mới có quyền thực hiện thao tác này.' }) : undefined}
                        onClick={() => {
                          if (!isOwner) return
                          setEditingPromotion(promo)
                          setPromoModalOpen(true)
                        }}
                      >
                        <Pencil size={13} />
                        <span>{t('subscription.admin.promoEditBtn', { defaultValue: 'Sửa' })}</span>
                      </button>
                      <button
                        type="button"
                        className="btn-secondary admin-promo-action-btn is-danger"
                        disabled={!isOwner}
                        title={!isOwner ? tAdmin('ownerOnlyActionTooltip', { defaultValue: 'Chỉ Chủ sở hữu (Owner) mới có quyền thực hiện thao tác này.' }) : undefined}
                        onClick={() => {
                          if (!isOwner) return
                          setConfirmDeletePromoId(promo.id)
                        }}
                        aria-label={t('subscription.admin.promoDeleteBtn', { defaultValue: 'Xóa' })}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </div>

      <AdminCouponsSection isOwner={isOwner} pushToast={pushToast} />

      <div className="admin-content-section">
        <div className="section-header">
          <div>
            <h2>
              <Crown size={20} />
              {t('subscription.admin.subscribersTitle', { defaultValue: 'Quản lý gói đăng ký người dùng' })}
            </h2>
            <p className="section-subtitle">
              {t('subscription.admin.subscribersSubtitle', {
                defaultValue: 'Theo dõi hạng gói hiện tại, thời hạn và cấp/điều chỉnh quyền lợi tài khoản',
              })}
            </p>
          </div>

          <div className="audit-toolbar">
            <div className="audit-search-wrap">
              <Search size={16} className="search-icon" />
              <input
                type="search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setPage(1)
                }}
                placeholder={t('subscription.admin.searchPlaceholder', {
                  defaultValue: 'Tìm theo tên hoặc email',
                })}
              />
            </div>

            <AdminSelect
              value={tierFilter}
              icon={<Filter size={15} />}
              align="right"
              ariaLabel={t('subscription.admin.filterTier', { defaultValue: 'Lọc theo gói' })}
              onChange={(nextTier) => {
                setTierFilter(nextTier as 'all' | PlanTier)
                setPage(1)
              }}
              options={[
                { value: 'all', label: t('subscription.admin.allTiers', { defaultValue: 'Tất cả gói' }) },
                { value: 'free', label: planNameMap.free || t('subscription.tiers.free.name', { defaultValue: 'Thường (Free)' }) },
                { value: 'plus', label: planNameMap.plus || t('subscription.tiers.plus.name', { defaultValue: 'Plus' }) },
                { value: 'pro', label: planNameMap.pro || t('subscription.tiers.pro.name', { defaultValue: 'Pro' }) },
              ]}
            />

            <AdminColumnVisibilityMenu
              columns={subColumnDefs}
              isVisible={subColVis.isVisible}
              onToggle={subColVis.toggleColumn}
              onShowAll={subColVis.showAllColumns}
              visibleCount={subColVis.visibleCount}
              totalCount={subColVis.totalCount}
              hasHiddenColumns={subColVis.hasHiddenColumns}
            />

            <button
              type="button"
              className="btn-secondary audit-btn"
              disabled={isLoading}
              onClick={() => void loadData()}
            >
              {isLoading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
              {tAdmin('refreshBtn', { defaultValue: 'Làm mới' })}
            </button>
          </div>
        </div>

        <div
          className="admin-support-status-pills"
          role="tablist"
          aria-label={t('subscription.admin.filterTier', { defaultValue: 'Lọc theo gói' })}
        >
          {tierPills.map((pill) => (
            <button
              key={pill.id}
              type="button"
              role="tab"
              aria-selected={tierFilter === pill.id}
              className={`admin-support-status-pill ${tierFilter === pill.id ? 'active' : ''}`}
              onClick={() => {
                setTierFilter(pill.id)
                setPage(1)
              }}
            >
              <span>{pill.label}</span>
              <span className="admin-support-pill-count">{formatNumber(pill.count)}</span>
            </button>
          ))}
        </div>

        <div className="admin-table-wrapper">
          <table className="admin-table admin-table--resizable">
            <AdminColGroup columns={subColVis.visibleColumns} columnWidths={subColumns.columnWidths} />
            <thead>
              <tr>
                {subColVis.isVisible('user') ? (
                  <th className="admin-th-resizable">
                    <span>{t('subscription.admin.colUser', { defaultValue: 'Người dùng' })}</span>
                    <AdminColResizer columnKey="user" isResizing={subColumns.resizingKey === 'user'} onStartResize={subColumns.startResize} onResetWidth={subColumns.resetColumnWidth} />
                  </th>
                ) : null}
                {subColVis.isVisible('plan') ? (
                  <th className="admin-th-resizable">
                    <span>{t('subscription.table.plan', { defaultValue: 'Gói' })}</span>
                    <AdminColResizer columnKey="plan" isResizing={subColumns.resizingKey === 'plan'} onStartResize={subColumns.startResize} onResetWidth={subColumns.resetColumnWidth} />
                  </th>
                ) : null}
                {subColVis.isVisible('cycle') ? (
                  <th className="admin-th-resizable">
                    <span>{t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}</span>
                    <AdminColResizer columnKey="cycle" isResizing={subColumns.resizingKey === 'cycle'} onStartResize={subColumns.startResize} onResetWidth={subColumns.resetColumnWidth} />
                  </th>
                ) : null}
                {subColVis.isVisible('expires') ? (
                  <th className="admin-th-resizable">
                    <span>{t('subscription.table.expires', { defaultValue: 'Hết hạn' })}</span>
                    <AdminColResizer columnKey="expires" isResizing={subColumns.resizingKey === 'expires'} onStartResize={subColumns.startResize} onResetWidth={subColumns.resetColumnWidth} />
                  </th>
                ) : null}
                {subColVis.isVisible('status') ? (
                  <th className="admin-th-resizable">
                    <span>{t('subscription.table.status', { defaultValue: 'Trạng thái' })}</span>
                    <AdminColResizer columnKey="status" isResizing={subColumns.resizingKey === 'status'} onStartResize={subColumns.startResize} onResetWidth={subColumns.resetColumnWidth} />
                  </th>
                ) : null}
                {subColVis.isVisible('action') ? (
                  <th className="admin-th-resizable">
                    <span>{t('subscription.admin.colAction', { defaultValue: 'Thao tác' })}</span>
                    <AdminColResizer columnKey="action" isResizing={subColumns.resizingKey === 'action'} onStartResize={subColumns.startResize} onResetWidth={subColumns.resetColumnWidth} />
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {isLoading && subscribers.length === 0 ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="skeleton-row">
                    {subColVis.isVisible('user') ? (
                      <td data-label={t('subscription.admin.colUser', { defaultValue: 'Người dùng' })}>
                        <div className="user-cell">
                          <div className="skeleton skeleton-avatar" />
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <div className="skeleton skeleton-text" style={{ width: 120, height: 14 }} />
                            <div className="skeleton skeleton-text" style={{ width: 150, height: 12 }} />
                          </div>
                        </div>
                      </td>
                    ) : null}
                    {subColVis.isVisible('plan') ? (
                      <td data-label={t('subscription.table.plan', { defaultValue: 'Gói' })}><div className="skeleton skeleton-text" style={{ width: 70, height: 22 }} /></td>
                    ) : null}
                    {subColVis.isVisible('cycle') ? (
                      <td data-label={t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}><div className="skeleton skeleton-text" style={{ width: 65, height: 16 }} /></td>
                    ) : null}
                    {subColVis.isVisible('expires') ? (
                      <td data-label={t('subscription.table.expires', { defaultValue: 'Hết hạn' })}><div className="skeleton skeleton-text" style={{ width: 85, height: 16 }} /></td>
                    ) : null}
                    {subColVis.isVisible('status') ? (
                      <td data-label={t('subscription.table.status', { defaultValue: 'Trạng thái' })}><div className="skeleton skeleton-text" style={{ width: 80, height: 22 }} /></td>
                    ) : null}
                    {subColVis.isVisible('action') ? (
                      <td data-label={t('subscription.admin.colAction', { defaultValue: 'Thao tác' })}><div className="skeleton skeleton-text" style={{ width: 100, height: 30 }} /></td>
                    ) : null}
                  </tr>
                ))
              ) : subscribers.length === 0 ? (
                <tr>
                  <td colSpan={subColVis.visibleCount}>
                    <div className="admin-empty-row">
                      <Crown size={34} />
                      <p>{t('subscription.admin.empty', { defaultValue: 'Không có người dùng phù hợp.' })}</p>
                    </div>
                  </td>
                </tr>
              ) : (
                subscribers.map((sub) => (
                  <tr key={sub.userId}>
                    {subColVis.isVisible('user') ? (
                      <td data-label={t('subscription.admin.colUser', { defaultValue: 'Người dùng' })}>
                        <button
                          type="button"
                          className="user-cell admin-sub-user-btn"
                          onClick={() => onOpenUserById?.(sub.userId)}
                        >
                          <AvatarFallback className="user-avatar" name={sub.name} src={sub.avatarUrl} />
                          <div className="admin-sub-user-meta">
                            <strong className="user-cell-name-row">
                              <span className="user-cell-name-text" title={sub.name}>{sub.name}</span>
                              <VerifiedBadge verified={sub.isVerifiedBadge} role={sub.role} size="xs" />
                            </strong>
                            <span title={sub.email}>{sub.email}</span>
                          </div>
                        </button>
                      </td>
                    ) : null}
                    {subColVis.isVisible('plan') ? (
                      <td data-label={t('subscription.table.plan', { defaultValue: 'Gói' })}>
                        <div className="admin-sub-plan-cell">
                          <PlanBadge tier={sub.effectiveTier || sub.planTier} showFree size="xs" />
                          {sub.role === 'admin' || sub.role === 'owner' ? (
                            <span className="sub-role-pill">
                              <ShieldCheck size={11} />
                              {sub.role.toUpperCase()}
                            </span>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                    {subColVis.isVisible('cycle') ? (
                      <td data-label={t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}>
                        {sub.subscription?.billingCycle
                          ? t(`subscription.billing.${sub.subscription.billingCycle}`, {
                              defaultValue: sub.subscription.billingCycle,
                            })
                          : '—'}
                      </td>
                    ) : null}
                    {subColVis.isVisible('expires') ? (
                      <td className="text-muted" data-label={t('subscription.table.expires', { defaultValue: 'Hết hạn' })}>
                        {sub.subscription?.billingCycle === 'lifetime'
                          ? t('subscription.billing.lifetime', { defaultValue: 'Vĩnh viễn' })
                          : formatDate(sub.subscription?.currentPeriodEnd, i18n.language)}
                      </td>
                    ) : null}
                    {subColVis.isVisible('status') ? (
                      <td data-label={t('subscription.table.status', { defaultValue: 'Trạng thái' })}>
                        {!sub.subscription ? (
                          sub.role === 'admin' || sub.role === 'owner' ? (
                            <span className="sub-status-pill is-active">
                              {t('subscription.admin.adminAccessStatus', { defaultValue: 'Quyền Quản trị' })}
                            </span>
                          ) : (
                            <span className="sub-status-pill is-free">
                              {t('subscription.txStatus.free', { defaultValue: 'Gói Free' })}
                            </span>
                          )
                        ) : (
                          <span
                            className={`sub-status-pill is-${sub.subscription.cancelAtPeriodEnd ? 'canceled' : sub.subscription.status}`}
                          >
                            {sub.subscription.cancelAtPeriodEnd
                              ? t('subscription.admin.canceling', { defaultValue: 'Hủy cuối kỳ' })
                              : t(`subscription.txStatus.${sub.subscription.status}`, {
                                  defaultValue: sub.subscription.status,
                                })}
                          </span>
                        )}
                      </td>
                    ) : null}
                    {subColVis.isVisible('action') ? (
                      <td data-label={t('subscription.admin.colAction', { defaultValue: 'Thao tác' })}>
                        <button
                          type="button"
                          className="btn-secondary admin-sub-adjust-btn"
                          disabled={!isOwner}
                          title={!isOwner ? tAdmin('ownerOnlyActionTooltip', { defaultValue: 'Chỉ Chủ sở hữu (Owner) mới có quyền thực hiện thao tác này.' }) : undefined}
                          onClick={() => {
                            if (!isOwner) return
                            openAssignModal(sub)
                          }}
                        >
                          {!isOwner ? <Lock size={13} aria-hidden="true" /> : <Crown size={13} />}
                          <span>
                            {!isOwner
                              ? tAdmin('ownerOnlyBadge', { defaultValue: 'Chỉ Owner' })
                              : t('subscription.admin.assignBtn', { defaultValue: 'Điều chỉnh gói' })}
                          </span>
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="admin-pagination">
          <div className="admin-pagination-info">
            <span>
              {isLoading && !data
                ? tAdmin('loadingTxt', { defaultValue: 'Đang tải' })
                : t('subscription.admin.subscribersCount', {
                    count: pagination.total,
                    defaultValue: `${formatNumber(pagination.total)} gói đăng ký`,
                  })}
            </span>
            <div className="admin-sub-page-size">
              <span>{t('subscription.admin.rowsPerPage', { defaultValue: 'Hiển thị' })}</span>
              <AdminSelect
                value={String(pageSize)}
                ariaLabel={t('subscription.admin.rowsPerPage', { defaultValue: 'Hiển thị' })}
                disabled={isLoading}
                className="admin-sub-pagesize-picker"
                onChange={(nextValue) => {
                  setPageSize(Number(nextValue))
                  setPage(1)
                }}
                options={SUB_PAGE_SIZE_OPTIONS.map((size) => ({
                  value: String(size),
                  label: String(size),
                }))}
              />
            </div>
          </div>
          <div className="admin-pagination-actions">
            <button
              type="button"
              disabled={isLoading || page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              <ChevronLeft size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>{tAdmin('prevBtn', { defaultValue: 'Trước' })}</span>
            </button>
            <span className="admin-page-indicator">
              {pagination.page} / {pagination.totalPages}
            </span>
            <button
              type="button"
              disabled={isLoading || page >= pagination.totalPages}
              onClick={() => setPage((current) => Math.min(pagination.totalPages, current + 1))}
            >
              <span>{tAdmin('nextBtn', { defaultValue: 'Sau' })}</span>
              <ChevronRight size={15} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div className="admin-content-section">
        <div className="section-header">
          <div>
            <h2>
              <History size={20} />
              {t('subscription.admin.transactionsTitle', { defaultValue: 'Giao dịch gần đây' })}
            </h2>
            <p className="section-subtitle">
              {t('subscription.admin.transactionsSubtitle', {
                defaultValue: 'Lịch sử nâng cấp gói và điều chỉnh thủ công từ Quản trị viên',
              })}
            </p>
          </div>
          <div className="admin-sub-tx-header-actions">
            <AdminColumnVisibilityMenu
              columns={txColumnDefs}
              isVisible={txColVis.isVisible}
              onToggle={txColVis.toggleColumn}
              onShowAll={txColVis.showAllColumns}
              visibleCount={txColVis.visibleCount}
              totalCount={txColVis.totalCount}
              hasHiddenColumns={txColVis.hasHiddenColumns}
            />
            <span className="admin-tab-count-badge">{formatNumber(txTotal)}</span>
          </div>
        </div>

        <div className="admin-table-wrapper">
          <table className="admin-table admin-table--resizable">
            <AdminColGroup columns={txColVis.visibleColumns} columnWidths={txColumns.columnWidths} />
            <thead>
              <tr>
                {txColVis.isVisible('date') ? (
                  <th className="admin-th-resizable">
                    <span>{t('subscription.table.date', { defaultValue: 'Ngày' })}</span>
                    <AdminColResizer columnKey="date" isResizing={txColumns.resizingKey === 'date'} onStartResize={txColumns.startResize} onResetWidth={txColumns.resetColumnWidth} />
                  </th>
                ) : null}
                {txColVis.isVisible('user') ? (
                  <th className="admin-th-resizable">
                    <span>{t('subscription.admin.colUser', { defaultValue: 'Người dùng' })}</span>
                    <AdminColResizer columnKey="user" isResizing={txColumns.resizingKey === 'user'} onStartResize={txColumns.startResize} onResetWidth={txColumns.resetColumnWidth} />
                  </th>
                ) : null}
                {txColVis.isVisible('plan') ? (
                  <th className="admin-th-resizable">
                    <span>{t('subscription.table.plan', { defaultValue: 'Gói' })}</span>
                    <AdminColResizer columnKey="plan" isResizing={txColumns.resizingKey === 'plan'} onStartResize={txColumns.startResize} onResetWidth={txColumns.resetColumnWidth} />
                  </th>
                ) : null}
                {txColVis.isVisible('cycle') ? (
                  <th className="admin-th-resizable">
                    <span>{t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}</span>
                    <AdminColResizer columnKey="cycle" isResizing={txColumns.resizingKey === 'cycle'} onStartResize={txColumns.startResize} onResetWidth={txColumns.resetColumnWidth} />
                  </th>
                ) : null}
                {txColVis.isVisible('amount') ? (
                  <th className="admin-th-resizable">
                    <span>{t('subscription.table.amount', { defaultValue: 'Số tiền' })}</span>
                    <AdminColResizer columnKey="amount" isResizing={txColumns.resizingKey === 'amount'} onStartResize={txColumns.startResize} onResetWidth={txColumns.resetColumnWidth} />
                  </th>
                ) : null}
                {txColVis.isVisible('status') ? (
                  <th className="admin-th-resizable">
                    <span>{t('subscription.table.status', { defaultValue: 'Trạng thái' })}</span>
                    <AdminColResizer columnKey="status" isResizing={txColumns.resizingKey === 'status'} onStartResize={txColumns.startResize} onResetWidth={txColumns.resetColumnWidth} />
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {paginatedTransactions.length === 0 ? (
                <tr>
                  <td colSpan={txColVis.visibleCount}>
                    <div className="admin-empty-row">
                      <History size={34} />
                      <p>{t('subscription.settings.historyEmpty', { defaultValue: 'Chưa có giao dịch nâng cấp nào.' })}</p>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedTransactions.map((tx) => (
                  <tr key={tx.id}>
                    {txColVis.isVisible('date') ? (
                      <td className="text-muted" data-label={t('subscription.table.date', { defaultValue: 'Ngày' })}>
                        {formatDate(tx.createdAt, i18n.language)}
                      </td>
                    ) : null}
                    {txColVis.isVisible('user') ? (
                      <td data-label={t('subscription.admin.colUser', { defaultValue: 'Người dùng' })}>
                        {(() => {
                          const displayName = tx.userName || tx.userEmail || '—'
                          const avatarLabel = tx.userName || tx.userEmail || ''
                          const userContent = (
                            <>
                              <AvatarFallback className="user-avatar" name={avatarLabel} src={tx.userAvatarUrl} />
                              <div className="admin-sub-user-meta">
                                <strong className="user-cell-name-row">
                                  <span className="user-cell-name-text" title={displayName}>{displayName}</span>
                                </strong>
                                {tx.userName && tx.userEmail ? (
                                  <span title={tx.userEmail}>{tx.userEmail}</span>
                                ) : null}
                              </div>
                            </>
                          )
                          return tx.userId && onOpenUserById ? (
                            <button
                              type="button"
                              className="user-cell admin-sub-user-btn"
                              onClick={() => onOpenUserById(tx.userId!)}
                            >
                              {userContent}
                            </button>
                          ) : (
                            <div className="user-cell admin-sub-user-static">{userContent}</div>
                          )
                        })()}
                      </td>
                    ) : null}
                    {txColVis.isVisible('plan') ? (
                      <td data-label={t('subscription.table.plan', { defaultValue: 'Gói' })}>
                        <PlanBadge tier={tx.planTier} showFree size="xs" />
                      </td>
                    ) : null}
                    {txColVis.isVisible('cycle') ? (
                      <td data-label={t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}>
                        {t(`subscription.billing.${tx.billingCycle}`, { defaultValue: tx.billingCycle })}
                      </td>
                    ) : null}
                    {txColVis.isVisible('amount') ? (
                      <td data-label={t('subscription.table.amount', { defaultValue: 'Số tiền' })}>
                        <div className="sub-tx-amount-cell">
                          <strong>{formatPlanPriceVnd(tx.amount, i18n.language)}</strong>
                          {tx.discountAmount && tx.discountAmount > 0 && tx.originalAmount ? (
                            <div className="sub-tx-promo-meta">
                              <span className="admin-promo-price-old">
                                {formatPlanPriceVnd(tx.originalAmount, i18n.language)}
                              </span>
                              {tx.promotionName ? (
                                <span className="admin-promo-pill-inline">{tx.promotionName}</span>
                              ) : null}
                              {tx.couponCode ? (
                                <span className="admin-promo-pill-inline">{tx.couponCode}</span>
                              ) : null}
                            </div>
                          ) : null}
                          {tx.prorationCredit && tx.prorationCredit > 0 ? (
                            <small className="text-muted">
                              -{formatPlanPriceVnd(tx.prorationCredit, i18n.language)} proration
                            </small>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                    {txColVis.isVisible('status') ? (
                      <td data-label={t('subscription.table.status', { defaultValue: 'Trạng thái' })}>
                        <div className="sub-tx-status-cell">
                          <span className={`sub-status-pill is-${tx.status}`}>
                            {t(`subscription.txStatus.${tx.status}`, { defaultValue: tx.status })}
                          </span>
                          {tx.status === 'succeeded' ? (
                            <button
                              type="button"
                              className="admin-sub-refund-btn"
                              disabled={!isOwner || refundingTxId === tx.id}
                              title={!isOwner ? tAdmin('ownerOnlyActionTooltip', { defaultValue: 'Chỉ Chủ sở hữu (Owner) mới có quyền thực hiện thao tác này.' }) : undefined}
                              aria-label={t('subscription.admin.refundBtn', { defaultValue: 'Hoàn tiền' })}
                              onClick={async () => {
                                if (!isOwner) return
                                if (!window.confirm(t('subscription.admin.refundConfirm', { defaultValue: 'Xác nhận hoàn tiền và hạ gói người dùng này về Miễn phí?' }))) {
                                  return
                                }
                                setRefundingTxId(tx.id)
                                try {
                                  await adminRefundTransaction(tx.id, { downgradeToFree: true, reason: 'Admin refund' })
                                  pushToast?.(t('subscription.admin.refundSuccess', { defaultValue: 'Đã hoàn tiền giao dịch thành công' }), 'info')
                                  await loadData()
                                } catch (err) {
                                  pushToast?.(err instanceof Error ? err.message : t('subscription.errors.refundFailed', { defaultValue: 'Không thể hoàn tiền giao dịch' }), 'error')
                                } finally {
                                  setRefundingTxId(null)
                                }
                              }}
                            >
                              {refundingTxId === tx.id ? (
                                <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                              ) : (
                                <RotateCcw size={12} strokeWidth={2.2} aria-hidden="true" />
                              )}
                              <span>
                                {refundingTxId === tx.id
                                  ? t('subscription.admin.refundingBtn', { defaultValue: 'Đang hoàn tiền' })
                                  : t('subscription.admin.refundBtn', { defaultValue: 'Hoàn tiền' })}
                              </span>
                            </button>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="admin-pagination">
          <div className="admin-pagination-info">
            <span>
              {t('subscription.admin.transactionsCount', {
                count: txTotal,
                defaultValue: `${formatNumber(txTotal)} giao dịch`,
              })}
            </span>
            <div className="admin-sub-page-size">
              <span>{t('subscription.admin.rowsPerPage', { defaultValue: 'Hiển thị' })}</span>
              <AdminSelect
                value={String(txPageSize)}
                ariaLabel={t('subscription.admin.rowsPerPage', { defaultValue: 'Hiển thị' })}
                className="admin-sub-pagesize-picker"
                onChange={(nextValue) => {
                  setTxPageSize(Number(nextValue))
                  setTxPage(1)
                }}
                options={TX_PAGE_SIZE_OPTIONS.map((size) => ({
                  value: String(size),
                  label: String(size),
                }))}
              />
            </div>
          </div>
          <div className="admin-pagination-actions">
            <button
              type="button"
              disabled={safeTxPage <= 1}
              onClick={() => setTxPage((current) => Math.max(1, current - 1))}
            >
              <ChevronLeft size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>{tAdmin('prevBtn', { defaultValue: 'Trước' })}</span>
            </button>
            <span className="admin-page-indicator">
              {safeTxPage} / {txTotalPages}
            </span>
            <button
              type="button"
              disabled={safeTxPage >= txTotalPages}
              onClick={() => setTxPage((current) => Math.min(txTotalPages, current + 1))}
            >
              <span>{tAdmin('nextBtn', { defaultValue: 'Sau' })}</span>
              <ChevronRight size={15} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {editingUser ? (
        <div
          className={`sub-modal-backdrop${isModalClosing ? ' is-exiting' : ''}`}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isSaving) {
              closeAssignModal()
            }
          }}
        >
          <div className="sub-modal admin-sub-assign-modal" style={{ maxWidth: 460 }} role="dialog" aria-modal="true">
            <div className="sub-modal__header">
              <div>
                <h2 className="sub-modal__title">
                  {t('subscription.admin.modalTitle', { defaultValue: 'Cấp / điều chỉnh gói' })}
                </h2>
                <p className="sub-modal__subtitle">
                  {editingUser.name} · {editingUser.email}
                </p>
              </div>
              <button
                type="button"
                className="sub-modal__close"
                data-modal-close="true"
                disabled={isSaving}
                onClick={closeAssignModal}
                aria-label={t('actions.close', { defaultValue: 'Đóng' })}
              >
                <X size={18} />
              </button>
            </div>

            <div className="sub-modal__body admin-sub-assign-modal__body">
              <div className="admin-sub-form">
                <div className="admin-sub-field">
                  <span>{t('subscription.table.plan', { defaultValue: 'Gói' })}</span>
                  <SubscriptionModalSelect
                    value={formTier}
                    ariaLabel={t('subscription.table.plan', { defaultValue: 'Gói' })}
                    onChange={(nextTier) => setFormTier(nextTier as PlanTier)}
                    options={[
                      { value: 'free', label: planNameMap.free || t('subscription.tiers.free.name', { defaultValue: 'Thường (Free)' }) },
                      { value: 'plus', label: planNameMap.plus || t('subscription.tiers.plus.name', { defaultValue: 'Plus' }) },
                      { value: 'pro', label: planNameMap.pro || t('subscription.tiers.pro.name', { defaultValue: 'Pro' }) },
                    ]}
                  />
                </div>

                <div className="admin-sub-field">
                  <span>{t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}</span>
                  <SubscriptionModalSelect
                    value={formCycle}
                    disabled={formTier === 'free'}
                    ariaLabel={t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}
                    onChange={(nextCycle) => setFormCycle(nextCycle as AdminBillingCycle)}
                    options={[
                      { value: 'monthly', label: t('subscription.billing.monthly', { defaultValue: 'Hàng tháng' }) },
                      { value: 'yearly', label: t('subscription.billing.yearly', { defaultValue: 'Hàng năm' }) },
                      { value: 'lifetime', label: t('subscription.billing.lifetime', { defaultValue: 'Vĩnh viễn' }) },
                    ]}
                  />
                </div>

                {showDurationField ? (
                  <label className="admin-sub-field">
                    <span>
                      {t('subscription.admin.durationOverride', {
                        defaultValue: 'Số ngày tùy chỉnh (tùy chọn)',
                      })}
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={formDurationDays}
                      aria-invalid={!isDurationValid}
                      onChange={(event) => setFormDurationDays(event.target.value)}
                      placeholder={formCycle === 'yearly' ? '365' : '30'}
                    />
                    {!isDurationValid ? (
                      <small className="admin-sub-field__error">
                        {t('subscription.admin.invalidDurationDays', {
                          defaultValue: 'Vui lòng nhập số nguyên từ 1 đến 3650 ngày.',
                        })}
                      </small>
                    ) : null}
                  </label>
                ) : null}

                <label className="admin-sub-field">
                  <span>{t('subscription.admin.noteLabel', { defaultValue: 'Ghi chú (Audit)' })}</span>
                  <textarea
                    rows={3}
                    value={formNote}
                    onChange={(event) => setFormNote(event.target.value)}
                    placeholder={t('subscription.admin.notePlaceholder', {
                      defaultValue: 'Lý do cấp hoặc thu hồi gói',
                    })}
                  />
                </label>
              </div>
            </div>

            <div className="sub-modal__footer">
              <button
                type="button"
                className="sub-btn sub-btn--danger"
                disabled={isSaving}
                onClick={closeAssignModal}
              >
                <X size={15} />
                <span>{t('actions.cancel', { defaultValue: 'Hủy' })}</span>
              </button>
              <button
                type="button"
                className={`sub-btn sub-btn--primary sub-btn--save${canSaveAssignment ? ' is-ready' : ''}`}
                data-modal-confirm="true"
                disabled={!canSaveAssignment}
                onClick={() => void handleSaveAssignment()}
              >
                {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                <span>{t('actions.save', { defaultValue: 'Lưu thay đổi' })}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {editingPlan ? (
        <AdminEditPlanModal
          plan={editingPlan}
          onClose={() => setEditingPlan(null)}
          onSaved={(nextPlans, _updatedPlan, message) => {
            setData((prev) => (prev ? { ...prev, plans: nextPlans } : prev))
            applyPlansCatalog(nextPlans)
            pushToast?.(message, 'info')
          }}
          onError={(message) => pushToast?.(message, 'error')}
        />
      ) : null}

      {promoModalOpen ? (
        <AdminPromotionModal
          promotion={editingPromotion}
          plans={catalogPlans}
          onClose={() => {
            setPromoModalOpen(false)
            setEditingPromotion(null)
          }}
          onSaved={(nextPromotions, nextPlans, message) => {
            setData((prev) =>
              prev ? { ...prev, promotions: nextPromotions, plans: nextPlans } : prev,
            )
            applyPlansCatalog(nextPlans)
            pushToast?.(message, 'info')
          }}
          onError={(message) => pushToast?.(message, 'error')}
        />
      ) : null}
    </div>
  )
}

function SubscriptionModalSelect({
  value,
  onChange,
  options,
  ariaLabel,
  disabled = false,
}: {
  value: string
  onChange: (value: string) => void
  options: Array<{ value: string; label: string }>
  ariaLabel: string
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const currentIndex = Math.max(
    0,
    options.findIndex((item) => item.value === value),
  )
  const selected = options[currentIndex] ?? options[0]

  useEffect(() => {
    if (!open) return undefined
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex = (currentIndex + delta + options.length) % options.length
      onChange(options[nextIndex].value)
    }
  }

  return (
    <div className="composer-privacy-picker admin-edit-select-picker" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className={`composer-privacy-select composer-privacy-trigger admin-sub-select-trigger${open ? ' is-open' : ''}`}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev)
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="admin-edit-select-value">{selected?.label}</span>
        <ChevronDown
          size={15}
          aria-hidden="true"
          className={`composer-privacy-chevron${open ? ' is-rotated' : ''}`}
        />
      </button>

      {open ? (
        <div aria-label={ariaLabel} className="composer-privacy-menu admin-edit-select-menu" role="listbox">
          {options.map((option) => {
            const isSelected = option.value === selected?.value
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`composer-privacy-option${isSelected ? ' is-selected' : ''}`}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                  triggerRef.current?.focus()
                }}
              >
                <span className="composer-privacy-option-label">{option.label}</span>
                {isSelected ? <Check size={14} className="composer-privacy-check" aria-hidden="true" /> : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
