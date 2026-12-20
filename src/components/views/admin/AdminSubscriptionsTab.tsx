import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Filter,
  History,
  Loader2,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  adminUpdateUserSubscription,
  fetchAdminSubscriptions,
  type AdminSubscriptionSubscriber,
  type AdminSubscriptionsOverview,
} from '../../../services/api/subscriptionApi'
import {
  formatPlanPriceVnd,
  type AdminBillingCycle,
  type PlanTier,
} from '../../../utils/subscriptionPlans'
import { AvatarFallback } from '../../ui/AvatarFallback'
import { PlanBadge } from '../../ui/PlanBadge'
import { VerifiedBadge } from '../../ui/VerifiedBadge'
import { ApiRequestError } from '../../../services/api/apiClient'
import { useResizableColumns, type ResizableColumnConfig } from '../../../hooks/ui/useResizableColumns'
import { AdminColGroup, AdminColResizer } from './AdminResizableTableParts'
import { formatNumber } from './AdminUtils'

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
  { key: 'user', defaultWidth: 230, minWidth: 160, maxWidth: 380 },
  { key: 'plan', defaultWidth: 110, minWidth: 90, maxWidth: 200 },
  { key: 'cycle', defaultWidth: 120, minWidth: 95, maxWidth: 200 },
  { key: 'amount', defaultWidth: 135, minWidth: 105, maxWidth: 240 },
  { key: 'status', defaultWidth: 135, minWidth: 105, maxWidth: 240 },
]

const SUB_PAGE_SIZE_OPTIONS = [10, 20, 50] as const
const TX_PAGE_SIZE_OPTIONS = [5, 10, 20] as const
const MODAL_EXIT_DURATION_MS = 180

type AssignFormSnapshot = {
  planTier: PlanTier
  billingCycle: AdminBillingCycle
  durationDays: string
  note: string
}

type AdminSubscriptionsTabProps = {
  pushToast?: (text: string, tone?: 'info' | 'error') => void
  onOpenUserById?: (publicId: string) => void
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

export function AdminSubscriptionsTab({ pushToast, onOpenUserById }: AdminSubscriptionsTabProps) {
  const { t, i18n } = useTranslation('common')
  const { t: tAdmin } = useTranslation('admin')

  const [data, setData] = useState<AdminSubscriptionsOverview | null>(null)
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

  const loadData = useCallback(async () => {
    setIsLoading(true)
    try {
      const response = await fetchAdminSubscriptions({
        page,
        limit: pageSize,
        tier: tierFilter,
        search,
      })
      setData(response)
      setTxPage(1)
    } catch (error) {
      pushToast?.(
        error instanceof ApiRequestError
          ? error.message
          : t('subscription.errors.loadAdminFailed', {
              defaultValue: 'Không thể tải danh sách gói người dùng!',
            }),
        'error',
      )
    } finally {
      setIsLoading(false)
    }
  }, [page, pageSize, tierFilter, search, pushToast, t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData()
    }, 180)
    return () => window.clearTimeout(timer)
  }, [loadData])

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
              defaultValue: 'Không thể cập nhật gói đăng ký!',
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

  const tierPills: ReadonlyArray<{ id: 'all' | PlanTier; label: string; count: number }> = [
    { id: 'all', label: t('subscription.admin.allTiers', { defaultValue: 'Tất cả gói' }), count: totalAllUsers },
    { id: 'free', label: t('subscription.tiers.free.name', { defaultValue: 'Thường (Free)' }), count: counts.free },
    { id: 'plus', label: t('subscription.tiers.plus.name', { defaultValue: 'Plus' }), count: counts.plus },
    { id: 'pro', label: t('subscription.tiers.pro.name', { defaultValue: 'Pro' }), count: counts.pro },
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
                  defaultValue: 'Tìm theo tên hoặc email...',
                })}
              />
            </div>

            <div className="audit-filter-wrap">
              <Filter size={15} />
              <select
                value={tierFilter}
                onChange={(event) => {
                  setTierFilter(event.target.value as 'all' | PlanTier)
                  setPage(1)
                }}
                aria-label={t('subscription.admin.filterTier', { defaultValue: 'Lọc theo gói' })}
              >
                <option value="all">{t('subscription.admin.allTiers', { defaultValue: 'Tất cả gói' })}</option>
                <option value="free">{t('subscription.tiers.free.name', { defaultValue: 'Thường (Free)' })}</option>
                <option value="plus">{t('subscription.tiers.plus.name', { defaultValue: 'Plus' })}</option>
                <option value="pro">{t('subscription.tiers.pro.name', { defaultValue: 'Pro' })}</option>
              </select>
            </div>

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
            <AdminColGroup columns={SUBSCRIBERS_TABLE_COLUMNS} columnWidths={subColumns.columnWidths} />
            <thead>
              <tr>
                <th className="admin-th-resizable">
                  <span>{t('subscription.admin.colUser', { defaultValue: 'Người dùng' })}</span>
                  <AdminColResizer columnKey="user" isResizing={subColumns.resizingKey === 'user'} onStartResize={subColumns.startResize} onResetWidth={subColumns.resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('subscription.table.plan', { defaultValue: 'Gói' })}</span>
                  <AdminColResizer columnKey="plan" isResizing={subColumns.resizingKey === 'plan'} onStartResize={subColumns.startResize} onResetWidth={subColumns.resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}</span>
                  <AdminColResizer columnKey="cycle" isResizing={subColumns.resizingKey === 'cycle'} onStartResize={subColumns.startResize} onResetWidth={subColumns.resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('subscription.table.expires', { defaultValue: 'Hết hạn' })}</span>
                  <AdminColResizer columnKey="expires" isResizing={subColumns.resizingKey === 'expires'} onStartResize={subColumns.startResize} onResetWidth={subColumns.resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('subscription.table.status', { defaultValue: 'Trạng thái' })}</span>
                  <AdminColResizer columnKey="status" isResizing={subColumns.resizingKey === 'status'} onStartResize={subColumns.startResize} onResetWidth={subColumns.resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('subscription.admin.colAction', { defaultValue: 'Thao tác' })}</span>
                  <AdminColResizer columnKey="action" isResizing={subColumns.resizingKey === 'action'} onStartResize={subColumns.startResize} onResetWidth={subColumns.resetColumnWidth} />
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading && subscribers.length === 0 ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="skeleton-row">
                    <td data-label={t('subscription.admin.colUser', { defaultValue: 'Người dùng' })}>
                      <div className="user-cell">
                        <div className="skeleton skeleton-avatar" />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div className="skeleton skeleton-text" style={{ width: 120, height: 14 }} />
                          <div className="skeleton skeleton-text" style={{ width: 150, height: 12 }} />
                        </div>
                      </div>
                    </td>
                    <td data-label={t('subscription.table.plan', { defaultValue: 'Gói' })}><div className="skeleton skeleton-text" style={{ width: 70, height: 22 }} /></td>
                    <td data-label={t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}><div className="skeleton skeleton-text" style={{ width: 65, height: 16 }} /></td>
                    <td data-label={t('subscription.table.expires', { defaultValue: 'Hết hạn' })}><div className="skeleton skeleton-text" style={{ width: 85, height: 16 }} /></td>
                    <td data-label={t('subscription.table.status', { defaultValue: 'Trạng thái' })}><div className="skeleton skeleton-text" style={{ width: 80, height: 22 }} /></td>
                    <td data-label={t('subscription.admin.colAction', { defaultValue: 'Thao tác' })}><div className="skeleton skeleton-text" style={{ width: 100, height: 30 }} /></td>
                  </tr>
                ))
              ) : subscribers.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className="admin-empty-row">
                      <Crown size={34} />
                      <p>{t('subscription.admin.empty', { defaultValue: 'Không có người dùng phù hợp.' })}</p>
                    </div>
                  </td>
                </tr>
              ) : (
                subscribers.map((sub) => (
                  <tr key={sub.userId}>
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
                    <td data-label={t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}>
                      {sub.subscription?.billingCycle
                        ? t(`subscription.billing.${sub.subscription.billingCycle}`, {
                            defaultValue: sub.subscription.billingCycle,
                          })
                        : '—'}
                    </td>
                    <td className="text-muted" data-label={t('subscription.table.expires', { defaultValue: 'Hết hạn' })}>
                      {sub.subscription?.billingCycle === 'lifetime'
                        ? t('subscription.billing.lifetime', { defaultValue: 'Vĩnh viễn' })
                        : formatDate(sub.subscription?.currentPeriodEnd, i18n.language)}
                    </td>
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
                    <td data-label={t('subscription.admin.colAction', { defaultValue: 'Thao tác' })}>
                      <button
                        type="button"
                        className="btn-secondary admin-sub-adjust-btn"
                        onClick={() => openAssignModal(sub)}
                      >
                        <Crown size={13} />
                        <span>{t('subscription.admin.assignBtn', { defaultValue: 'Điều chỉnh gói' })}</span>
                      </button>
                    </td>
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
                ? tAdmin('loadingTxt', { defaultValue: 'Đang tải...' })
                : t('subscription.admin.subscribersCount', {
                    count: pagination.total,
                    defaultValue: `${formatNumber(pagination.total)} người dùng`,
                  })}
            </span>
            <label className="admin-sub-page-size">
              <span>{t('subscription.admin.rowsPerPage', { defaultValue: 'Hiển thị' })}</span>
              <select
                value={pageSize}
                disabled={isLoading}
                onChange={(event) => {
                  setPageSize(Number(event.target.value))
                  setPage(1)
                }}
              >
                {SUB_PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>{size}</option>
                ))}
              </select>
            </label>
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
          <span className="admin-tab-count-badge">{formatNumber(txTotal)}</span>
        </div>

        <div className="admin-table-wrapper">
          <table className="admin-table admin-table--resizable">
            <AdminColGroup columns={TRANSACTIONS_TABLE_COLUMNS} columnWidths={txColumns.columnWidths} />
            <thead>
              <tr>
                <th className="admin-th-resizable">
                  <span>{t('subscription.table.date', { defaultValue: 'Ngày' })}</span>
                  <AdminColResizer columnKey="date" isResizing={txColumns.resizingKey === 'date'} onStartResize={txColumns.startResize} onResetWidth={txColumns.resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('subscription.admin.colUser', { defaultValue: 'Người dùng' })}</span>
                  <AdminColResizer columnKey="user" isResizing={txColumns.resizingKey === 'user'} onStartResize={txColumns.startResize} onResetWidth={txColumns.resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('subscription.table.plan', { defaultValue: 'Gói' })}</span>
                  <AdminColResizer columnKey="plan" isResizing={txColumns.resizingKey === 'plan'} onStartResize={txColumns.startResize} onResetWidth={txColumns.resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}</span>
                  <AdminColResizer columnKey="cycle" isResizing={txColumns.resizingKey === 'cycle'} onStartResize={txColumns.startResize} onResetWidth={txColumns.resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('subscription.table.amount', { defaultValue: 'Số tiền' })}</span>
                  <AdminColResizer columnKey="amount" isResizing={txColumns.resizingKey === 'amount'} onStartResize={txColumns.startResize} onResetWidth={txColumns.resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('subscription.table.status', { defaultValue: 'Trạng thái' })}</span>
                  <AdminColResizer columnKey="status" isResizing={txColumns.resizingKey === 'status'} onStartResize={txColumns.startResize} onResetWidth={txColumns.resetColumnWidth} />
                </th>
              </tr>
            </thead>
            <tbody>
              {paginatedTransactions.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className="admin-empty-row">
                      <History size={34} />
                      <p>{t('subscription.settings.historyEmpty', { defaultValue: 'Chưa có giao dịch nâng cấp nào.' })}</p>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedTransactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="text-muted" data-label={t('subscription.table.date', { defaultValue: 'Ngày' })}>
                      {formatDate(tx.createdAt, i18n.language)}
                    </td>
                    <td data-label={t('subscription.admin.colUser', { defaultValue: 'Người dùng' })}>
                      {tx.userName || tx.userEmail || '—'}
                    </td>
                    <td data-label={t('subscription.table.plan', { defaultValue: 'Gói' })}>
                      <PlanBadge tier={tx.planTier} showFree size="xs" />
                    </td>
                    <td data-label={t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}>
                      {t(`subscription.billing.${tx.billingCycle}`, { defaultValue: tx.billingCycle })}
                    </td>
                    <td data-label={t('subscription.table.amount', { defaultValue: 'Số tiền' })}>
                      <strong>{formatPlanPriceVnd(tx.amount, i18n.language)}</strong>
                    </td>
                    <td data-label={t('subscription.table.status', { defaultValue: 'Trạng thái' })}>
                      <span className={`sub-status-pill is-${tx.status}`}>
                        {t(`subscription.txStatus.${tx.status}`, { defaultValue: tx.status })}
                      </span>
                    </td>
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
            <label className="admin-sub-page-size">
              <span>{t('subscription.admin.rowsPerPage', { defaultValue: 'Hiển thị' })}</span>
              <select
                value={txPageSize}
                onChange={(event) => {
                  setTxPageSize(Number(event.target.value))
                  setTxPage(1)
                }}
              >
                {TX_PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>{size}</option>
                ))}
              </select>
            </label>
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
          <div className="sub-modal" style={{ maxWidth: 460 }} role="dialog" aria-modal="true">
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
                disabled={isSaving}
                onClick={closeAssignModal}
                aria-label={t('actions.close', { defaultValue: 'Đóng' })}
              >
                <X size={18} />
              </button>
            </div>

            <div className="sub-modal__body">
              <div className="admin-sub-form">
                <label className="admin-sub-field">
                  <span>{t('subscription.table.plan', { defaultValue: 'Gói' })}</span>
                  <select
                    value={formTier}
                    onChange={(event) => setFormTier(event.target.value as PlanTier)}
                  >
                    <option value="free">{t('subscription.tiers.free.name', { defaultValue: 'Thường (Free)' })}</option>
                    <option value="plus">{t('subscription.tiers.plus.name', { defaultValue: 'Plus' })}</option>
                    <option value="pro">{t('subscription.tiers.pro.name', { defaultValue: 'Pro' })}</option>
                  </select>
                </label>

                <label className="admin-sub-field">
                  <span>{t('subscription.table.cycle', { defaultValue: 'Chu kỳ' })}</span>
                  <select
                    value={formCycle}
                    disabled={formTier === 'free'}
                    onChange={(event) => setFormCycle(event.target.value as AdminBillingCycle)}
                  >
                    <option value="monthly">{t('subscription.billing.monthly', { defaultValue: 'Hàng tháng' })}</option>
                    <option value="yearly">{t('subscription.billing.yearly', { defaultValue: 'Hàng năm' })}</option>
                    <option value="lifetime">{t('subscription.billing.lifetime', { defaultValue: 'Vĩnh viễn' })}</option>
                  </select>
                </label>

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
                      defaultValue: 'Lý do cấp hoặc thu hồi gói...',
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
    </div>
  )
}
