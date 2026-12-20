import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ExternalLink,
  Filter,
  LifeBuoy,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  type AdminSupportTicket,
  type AdminUsersPagination,
  type SupportTicketCategory,
  type SupportTicketStatus,
  fetchAdminSupportTickets,
  updateAdminSupportTicketStatus,
} from '../../../services/api/adminApi'
import { formatLastLogin, formatNumber, getErrorMessage } from './AdminUtils'
import { useResizableColumns, type ResizableColumnConfig } from '../../../hooks/ui/useResizableColumns'
import { AdminColGroup, AdminColResizer } from './AdminResizableTableParts'

const SUPPORT_TABLE_COLUMNS: readonly ResizableColumnConfig[] = [
  { key: 'ticket', defaultWidth: 125, minWidth: 95, maxWidth: 240 },
  { key: 'requester', defaultWidth: 220, minWidth: 160, maxWidth: 380 },
  { key: 'content', defaultWidth: 320, minWidth: 200, maxWidth: 560 },
  { key: 'status', defaultWidth: 145, minWidth: 110, maxWidth: 260 },
  { key: 'time', defaultWidth: 160, minWidth: 120, maxWidth: 260 },
  { key: 'actions', defaultWidth: 150, minWidth: 115, maxWidth: 260 },
]

type AdminSupportTabProps = {
  onStatsRefresh?: () => void
  onOpenUserById?: (publicId: string) => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

const SUPPORT_PAGE_SIZE = 20

const CATEGORY_OPTIONS: Array<SupportTicketCategory | 'all'> = [
  'all',
  '2fa_recovery',
  'e2ee_verify',
  'account_appeal',
  'bug_report',
  'other',
]

export function AdminSupportTab({
  onStatsRefresh,
  onOpenUserById,
  pushToast,
}: AdminSupportTabProps) {
  const { t } = useTranslation('admin')
  const [tickets, setTickets] = useState<AdminSupportTicket[]>([])
  const [statusCounts, setStatusCounts] = useState<Record<SupportTicketStatus, number>>({
    open: 0,
    in_progress: 0,
    resolved: 0,
  })
  const [pagination, setPagination] = useState<AdminUsersPagination>({
    page: 1,
    limit: SUPPORT_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  })
  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState<SupportTicketStatus | 'all'>('all')
  const [categoryFilter, setCategoryFilter] = useState<SupportTicketCategory | 'all'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [busyTicketCode, setBusyTicketCode] = useState<string | null>(null)
  const { columnWidths, resizingKey, startResize, resetColumnWidth } = useResizableColumns(
    'admin-support',
    SUPPORT_TABLE_COLUMNS,
  )

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchQuery])

  const loadTickets = useCallback(async () => {
    setIsLoading(true)
    try {
      const data = await fetchAdminSupportTickets({
        page,
        limit: SUPPORT_PAGE_SIZE,
        status: statusFilter,
        category: categoryFilter,
        search: debouncedSearch,
      })
      setTickets(data.tickets || [])
      if (data.statusCounts) {
        setStatusCounts(data.statusCounts)
      }
      if (data.pagination) {
        setPagination(data.pagination)
      }
    } catch (error) {
      pushToast?.(
        getErrorMessage(error, t('supportTicketsLoadErr', { defaultValue: 'Không thể tải danh sách phiếu hỗ trợ!' })),
        'error',
      )
      setTickets([])
    } finally {
      setIsLoading(false)
    }
  }, [categoryFilter, debouncedSearch, page, pushToast, statusFilter, t])

  useEffect(() => {
    void loadTickets()
  }, [loadTickets])

  const handleUpdateStatus = async (ticket: AdminSupportTicket, nextStatus: SupportTicketStatus) => {
    setBusyTicketCode(ticket.ticketCode)
    try {
      const res = await updateAdminSupportTicketStatus(ticket.ticketCode, nextStatus)
      setTickets((prev) => {
        const next = prev.map((item) =>
          item.ticketCode === res.ticket.ticketCode ? res.ticket : item,
        )
        if (statusFilter !== 'all' && nextStatus !== statusFilter) {
          return next.filter((item) => item.ticketCode !== res.ticket.ticketCode)
        }
        return next
      })
      if (ticket.status !== nextStatus) {
        setStatusCounts((prev) => ({
          ...prev,
          [ticket.status]: Math.max(0, (prev[ticket.status] || 0) - 1),
          [nextStatus]: (prev[nextStatus] || 0) + 1,
        }))
      }
      pushToast?.(t('supportTicketUpdated', { defaultValue: 'Đã cập nhật trạng thái phiếu hỗ trợ!' }), 'info')
      onStatsRefresh?.()
    } catch (error) {
      pushToast?.(
        getErrorMessage(error, t('supportTicketUpdateErr', { defaultValue: 'Không thể cập nhật trạng thái phiếu hỗ trợ!' })),
        'error',
      )
    } finally {
      setBusyTicketCode(null)
    }
  }

  const getCategoryLabel = (category: SupportTicketCategory) => {
    switch (category) {
      case '2fa_recovery':
        return t('supportCategory2fa', { defaultValue: 'Khôi phục 2FA' })
      case 'e2ee_verify':
        return t('supportCategoryE2ee', { defaultValue: 'Xác thực E2EE' })
      case 'account_appeal':
        return t('supportCategoryAppeal', { defaultValue: 'Khiếu nại khóa tài khoản' })
      case 'bug_report':
        return t('supportCategoryBug', { defaultValue: 'Báo lỗi hệ thống' })
      default:
        return t('supportCategoryOther', { defaultValue: 'Khác' })
    }
  }

  const getTicketStatusLabel = (status: SupportTicketStatus) => {
    switch (status) {
      case 'open':
        return t('supportStatusOpen', { defaultValue: 'Mới tiếp nhận' })
      case 'in_progress':
        return t('supportStatusInProgress', { defaultValue: 'Đang xử lý' })
      case 'resolved':
        return t('supportStatusResolved', { defaultValue: 'Đã giải quyết' })
    }
  }

  const totalAllTickets =
    (statusCounts.open || 0) + (statusCounts.in_progress || 0) + (statusCounts.resolved || 0)

  return (
    <div className="admin-support-container">
      <div className="admin-content-section">
        <div className="section-header">
          <div>
            <h2>
              <LifeBuoy size={20} />
              {t('supportTicketsTitle', { defaultValue: 'Trung tâm Hỗ trợ & Khôi phục tài khoản' })}
            </h2>
            <p className="section-subtitle">
              {t('supportTicketsSubtitle', {
                defaultValue: 'Theo dõi, phân loại và xử lý yêu cầu khôi phục 2FA, mở khóa và phản hồi người dùng',
              })}
            </p>
          </div>

          <div className="audit-toolbar">
            <div className="audit-search-wrap">
              <Search size={16} className="search-icon" />
              <input
                type="text"
                placeholder={t('searchSupportPlaceholder', {
                  defaultValue: 'Tìm mã phiếu, tên, email, tiêu đề...',
                })}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="audit-filter-wrap">
              <Filter size={15} />
              <select
                aria-label={t('supportCategoryFilterLabel', { defaultValue: 'Lọc phân loại phiếu' })}
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value as SupportTicketCategory | 'all')
                  setPage(1)
                }}
              >
                {CATEGORY_OPTIONS.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat === 'all'
                      ? t('supportCategoryAll', { defaultValue: 'Tất cả phân loại' })
                      : getCategoryLabel(cat)}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className="btn-secondary audit-btn"
              onClick={() => void loadTickets()}
              disabled={isLoading}
            >
              {isLoading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
              {t('refreshBtn')}
            </button>
          </div>
        </div>

        <div className="admin-support-status-pills" role="tablist" aria-label={t('supportStatusFilterLabel', { defaultValue: 'Lọc theo trạng thái' })}>
          {(
            [
              { id: 'all', label: t('supportStatusAll', { defaultValue: 'Tất cả' }), count: totalAllTickets },
              { id: 'open', label: getTicketStatusLabel('open'), count: statusCounts.open || 0 },
              { id: 'in_progress', label: getTicketStatusLabel('in_progress'), count: statusCounts.in_progress || 0 },
              { id: 'resolved', label: getTicketStatusLabel('resolved'), count: statusCounts.resolved || 0 },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === pill.id}
              className={`admin-support-status-pill ${statusFilter === pill.id ? 'active' : ''}`}
              onClick={() => {
                setStatusFilter(pill.id)
                setPage(1)
              }}
            >
              <span>{pill.label}</span>
              <span className="admin-support-pill-count">{formatNumber(pill.count)}</span>
            </button>
          ))}
        </div>

        <div className="admin-table-wrapper admin-support-table-container">
          <table className="admin-table admin-table--resizable">
            <AdminColGroup columns={SUPPORT_TABLE_COLUMNS} columnWidths={columnWidths} />
            <thead>
              <tr>
                <th className="admin-th-resizable">
                  <span>{t('supportColTicket', { defaultValue: 'Mã phiếu' })}</span>
                  <AdminColResizer columnKey="ticket" isResizing={resizingKey === 'ticket'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('supportColRequester', { defaultValue: 'Người gửi' })}</span>
                  <AdminColResizer columnKey="requester" isResizing={resizingKey === 'requester'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('supportColContent', { defaultValue: 'Nội dung yêu cầu' })}</span>
                  <AdminColResizer columnKey="content" isResizing={resizingKey === 'content'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('supportColStatus', { defaultValue: 'Trạng thái' })}</span>
                  <AdminColResizer columnKey="status" isResizing={resizingKey === 'status'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('colTime')}</span>
                  <AdminColResizer columnKey="time" isResizing={resizingKey === 'time'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('colActions')}</span>
                  <AdminColResizer columnKey="actions" isResizing={resizingKey === 'actions'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={6}>
                      <div className="skeleton skeleton-text" style={{ height: '38px', margin: '4px 0' }} />
                    </td>
                  </tr>
                ))
              ) : tickets.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className="admin-empty-row">
                      <LifeBuoy size={36} />
                      <p>{t('noSupportTickets', { defaultValue: 'Không có phiếu hỗ trợ nào phù hợp' })}</p>
                    </div>
                  </td>
                </tr>
              ) : (
                tickets.map((ticket) => {
                  const isBusy = busyTicketCode === ticket.ticketCode
                  return (
                    <tr key={ticket.ticketCode}>
                      <td data-label={t('supportColTicket', { defaultValue: 'Mã phiếu' })}>
                        <div className="support-ticket-code-col">
                          <code className="support-ticket-code">{ticket.ticketCode}</code>
                          <span className={`support-category-badge cat-${ticket.category}`}>
                            {getCategoryLabel(ticket.category)}
                          </span>
                        </div>
                      </td>

                      <td data-label={t('supportColRequester', { defaultValue: 'Người gửi' })}>
                        <div className="support-requester-cell">
                          <strong>{ticket.name}</strong>
                          <span>{ticket.email}</span>
                          {ticket.matchedUser?.publicId ? (
                            <button
                              type="button"
                              className="support-user-link-btn"
                              onClick={() => onOpenUserById?.(ticket.matchedUser!.publicId)}
                              title={t('supportInspectAccountBtn', { defaultValue: 'Mở hồ sơ tài khoản để kiểm tra & khôi phục' })}
                            >
                              <ExternalLink size={12} />
                              <span>{t('supportInspectAccountBtn', { defaultValue: 'Kiểm tra tài khoản' })}</span>
                            </button>
                          ) : null}
                        </div>
                      </td>

                      <td className="support-content-cell" data-label={t('supportColContent', { defaultValue: 'Nội dung yêu cầu' })}>
                        <div className="support-message-cell">
                          <strong>{ticket.subject}</strong>
                          <p>{ticket.message}</p>
                        </div>
                      </td>

                      <td data-label={t('supportColStatus', { defaultValue: 'Trạng thái' })}>
                        <span className={`support-status-badge status-${ticket.status}`}>
                          {getTicketStatusLabel(ticket.status)}
                        </span>
                      </td>

                      <td className="text-muted" data-label={t('colTime')}>
                        {formatLastLogin(ticket.createdAt, t)}
                      </td>

                      <td data-label={t('colActions')}>
                        <div className="support-row-actions">
                          {ticket.status !== 'in_progress' && ticket.status !== 'resolved' ? (
                            <button
                              type="button"
                              className="support-action-btn progress"
                              disabled={isBusy}
                              onClick={() => void handleUpdateStatus(ticket, 'in_progress')}
                            >
                              {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Clock3 size={13} />}
                              <span>{t('supportMarkInProgressBtn', { defaultValue: 'Tiếp nhận' })}</span>
                            </button>
                          ) : null}

                          {ticket.status !== 'resolved' ? (
                            <button
                              type="button"
                              className="support-action-btn resolve"
                              disabled={isBusy}
                              onClick={() => void handleUpdateStatus(ticket, 'resolved')}
                            >
                              {isBusy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                              <span>{t('supportMarkResolvedBtn', { defaultValue: 'Giải quyết' })}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="support-action-btn reopen"
                              disabled={isBusy}
                              onClick={() => void handleUpdateStatus(ticket, 'open')}
                            >
                              {isBusy ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                              <span>{t('supportReopenBtn', { defaultValue: 'Mở lại' })}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="admin-pagination">
          <div className="admin-pagination-info">
            <span>{t('supportTicketsCount', { defaultValue: '{{count}} phiếu hỗ trợ', count: pagination.total })}</span>
          </div>
          {pagination.totalPages > 1 ? (
            <div className="admin-pagination-actions">
              <button
                type="button"
                className="btn-secondary"
                disabled={page <= 1 || isLoading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={15} strokeWidth={2.2} aria-hidden="true" />
                <span>{t('prevBtn')}</span>
              </button>
              <span className="admin-page-indicator">
                {page} / {pagination.totalPages}
              </span>
              <button
                type="button"
                className="btn-secondary"
                disabled={page >= pagination.totalPages || isLoading}
                onClick={() => setPage((p) => p + 1)}
              >
                <span>{t('nextBtn')}</span>
                <ChevronRight size={15} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
