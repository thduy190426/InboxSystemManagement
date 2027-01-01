import '../../../styles/core/support-tickets.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ExternalLink,
  Filter,
  Inbox,
  Layers,
  LifeBuoy,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  XCircle,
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
import { AdminSelect } from './AdminSelect'
import { AdminColumnVisibilityMenu } from './AdminColumnVisibilityMenu'
import { useVisibleColumns } from '../../../hooks/ui/useVisibleColumns'
import { useResizableColumns, type ResizableColumnConfig } from '../../../hooks/ui/useResizableColumns'
import { AdminColGroup, AdminColResizer } from './AdminResizableTableParts'
import {
  TicketCategoryBadge,
  TicketCodeBadge,
  TicketPriorityPill,
  TicketStatusBadge,
  TicketThreadList,
} from '../../support/SupportTicketParts'
import { TICKET_LIMITS, validateTicketReply } from '../../../utils/supportTicketValidation'

const SUPPORT_TABLE_LOCKED_COLUMNS = ['ticket', 'actions'] as const

const SUPPORT_TABLE_COLUMNS: readonly ResizableColumnConfig[] = [
  { key: 'ticket', defaultWidth: 195, minWidth: 165, maxWidth: 290 },
  { key: 'requester', defaultWidth: 215, minWidth: 160, maxWidth: 360 },
  { key: 'content', defaultWidth: 340, minWidth: 220, maxWidth: 560 },
  { key: 'status', defaultWidth: 150, minWidth: 120, maxWidth: 260 },
  { key: 'time', defaultWidth: 145, minWidth: 115, maxWidth: 240 },
  { key: 'actions', defaultWidth: 168, minWidth: 145, maxWidth: 260 },
]

type AdminSupportTabProps = {
  onStatsRefresh?: () => void
  onOpenUserById?: (publicId: string) => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

const SUPPORT_PAGE_SIZE = 20
const SUPPORT_PAGE_SIZE_OPTIONS = [5, 10, 20] as const

const CATEGORY_OPTIONS: Array<SupportTicketCategory | 'all'> = [
  'all',
  '2fa_recovery',
  'e2ee_verify',
  'account_appeal',
  'bug_report',
  'billing',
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
    closed: 0,
  })
  const [pagination, setPagination] = useState<AdminUsersPagination>({
    page: 1,
    limit: SUPPORT_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  })
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(SUPPORT_PAGE_SIZE)
  const [statusFilter, setStatusFilter] = useState<SupportTicketStatus | 'all'>('all')
  const [categoryFilter, setCategoryFilter] = useState<SupportTicketCategory | 'all'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busyTicketCode, setBusyTicketCode] = useState<string | null>(null)
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({})
  const [replyErrors, setReplyErrors] = useState<Record<string, string>>({})
  const { columnWidths, resizingKey, startResize, resetColumnWidth } = useResizableColumns(
    'admin-support',
    SUPPORT_TABLE_COLUMNS,
  )
  const colVis = useVisibleColumns('admin-support', SUPPORT_TABLE_COLUMNS, SUPPORT_TABLE_LOCKED_COLUMNS)
  const columnDefs = [
    { key: 'ticket', label: t('supportColTicket', { defaultValue: 'Mã phiếu' }), locked: true },
    { key: 'requester', label: t('supportColRequester', { defaultValue: 'Người gửi' }) },
    { key: 'content', label: t('supportColContent', { defaultValue: 'Nội dung yêu cầu' }) },
    { key: 'status', label: t('supportColStatus', { defaultValue: 'Trạng thái' }) },
    { key: 'time', label: t('colTime') },
    { key: 'actions', label: t('colActions'), locked: true },
  ]
  const ticketsSeqRef = useRef(0)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchQuery])

  const loadTickets = useCallback(async () => {
    const seq = ++ticketsSeqRef.current
    setIsLoading(true)
    try {
      const data = await fetchAdminSupportTickets({
        page,
        limit: pageSize,
        status: statusFilter,
        category: categoryFilter,
        search: debouncedSearch,
      })
      if (ticketsSeqRef.current !== seq) return
      setTickets(data.tickets || [])
      if (data.statusCounts) {
        setStatusCounts(data.statusCounts)
      }
      if (data.pagination) {
        setPagination(data.pagination)
      }
      setLoadError(null)
    } catch (error) {
      if (ticketsSeqRef.current !== seq) return
      const errMsg = getErrorMessage(error, t('supportTicketsLoadErr', { defaultValue: 'Không thể tải danh sách phiếu hỗ trợ' }))
      setLoadError(errMsg)
      pushToast?.(errMsg, 'error')
      setTickets([])
    } finally {
      if (ticketsSeqRef.current === seq) {
        setIsLoading(false)
      }
    }
  }, [categoryFilter, debouncedSearch, page, pageSize, pushToast, statusFilter, t])

  useEffect(() => {
    void loadTickets()
  }, [loadTickets])

  const getReplyErrorText = (code?: 'replyRequired' | 'replyTooShort' | 'replyTooLong') => {
    if (code === 'replyTooShort') {
      return t('supportReplyTooShort', {
        defaultValue: 'Phản hồi cần tối thiểu 2 ký tự (hoặc để trống nếu chỉ đổi trạng thái)',
      })
    }
    if (code === 'replyTooLong') {
      return t('supportReplyTooLong', { defaultValue: 'Phản hồi tối đa 2000 ký tự' })
    }
    return ''
  }

  const handleUpdateStatus = async (ticket: AdminSupportTicket, nextStatus: SupportTicketStatus) => {
    const rawDraft = replyDrafts[ticket.ticketCode] ?? ''
    const check = validateTicketReply(rawDraft, { required: false })
    if (!check.isValid) {
      const message = getReplyErrorText(check.error)
      setReplyErrors((prev) => ({ ...prev, [ticket.ticketCode]: message }))
      pushToast?.(message, 'error')
      return
    }

    setBusyTicketCode(ticket.ticketCode)
    setReplyErrors((prev) => {
      if (!(ticket.ticketCode in prev)) return prev
      const next = { ...prev }
      delete next[ticket.ticketCode]
      return next
    })
    const replyToSend = check.trimmed.length > 0 ? check.trimmed : undefined
    try {
      const res = await updateAdminSupportTicketStatus(
        ticket.ticketCode,
        nextStatus,
        replyToSend,
      )
      setTickets((prev) => {
        const next = prev.map((item) =>
          item.ticketCode === res.ticket.ticketCode ? res.ticket : item,
        )
        if (statusFilter !== 'all' && nextStatus !== statusFilter) {
          return next.filter((item) => item.ticketCode !== res.ticket.ticketCode)
        }
        return next
      })
      if (replyDrafts[ticket.ticketCode]) {
        setReplyDrafts((prev) => {
          const next = { ...prev }
          delete next[ticket.ticketCode]
          return next
        })
      }
      if (ticket.status !== nextStatus) {
        setStatusCounts((prev) => ({
          ...prev,
          [ticket.status]: Math.max(0, (prev[ticket.status] || 0) - 1),
          [nextStatus]: (prev[nextStatus] || 0) + 1,
        }))
      }
      pushToast?.(t('supportTicketUpdated', { defaultValue: 'Đã cập nhật trạng thái phiếu hỗ trợ' }), 'info')
      onStatsRefresh?.()
    } catch (error) {
      pushToast?.(
        getErrorMessage(error, t('supportTicketUpdateErr', { defaultValue: 'Không thể cập nhật trạng thái phiếu hỗ trợ' })),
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
      case 'billing':
        return t('supportCategoryBilling', { defaultValue: 'Thanh toán & Gói cước' })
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
      case 'closed':
        return t('supportStatusClosed', { defaultValue: 'Đã đóng' })
    }
  }

  const totalAllTickets =
    (statusCounts.open || 0) +
    (statusCounts.in_progress || 0) +
    (statusCounts.resolved || 0) +
    (statusCounts.closed || 0)

  return (
    <div className="admin-support-container">
      <div className="admin-content-section">
        <div className="section-header">
          <div>
            <h2>
              <LifeBuoy size={20} aria-hidden="true" />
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
              <Search size={16} className="search-icon" aria-hidden="true" />
              <input
                type="text"
                placeholder={t('searchSupportPlaceholder', {
                  defaultValue: 'Tìm phiếu hỗ trợ',
                })}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <AdminSelect
              value={categoryFilter}
              icon={<Filter size={15} aria-hidden="true" />}
              align="right"
              ariaLabel={t('supportCategoryFilterLabel', { defaultValue: 'Lọc phân loại phiếu' })}
              onChange={(nextCategory) => {
                setCategoryFilter(nextCategory as SupportTicketCategory | 'all')
                setPage(1)
              }}
              options={CATEGORY_OPTIONS.map((cat) => ({
                value: cat,
                label:
                  cat === 'all'
                    ? t('supportCategoryAll', { defaultValue: 'Tất cả phân loại' })
                    : getCategoryLabel(cat),
              }))}
            />

            <AdminColumnVisibilityMenu
              columns={columnDefs}
              isVisible={colVis.isVisible}
              onToggle={colVis.toggleColumn}
              onShowAll={colVis.showAllColumns}
              visibleCount={colVis.visibleCount}
              totalCount={colVis.totalCount}
              hasHiddenColumns={colVis.hasHiddenColumns}
            />

            <button
              type="button"
              className="btn-secondary audit-btn"
              onClick={() => void loadTickets()}
              disabled={isLoading}
            >
              {isLoading ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
              {t('refreshBtn')}
            </button>
          </div>
        </div>

        <div className="admin-support-status-pills" role="tablist" aria-label={t('supportStatusFilterLabel', { defaultValue: 'Lọc theo trạng thái' })}>
          {(
            [
              { id: 'all', icon: Layers, label: t('supportStatusAll', { defaultValue: 'Tất cả' }), count: totalAllTickets },
              { id: 'open', icon: Inbox, label: getTicketStatusLabel('open'), count: statusCounts.open || 0 },
              { id: 'in_progress', icon: Clock3, label: getTicketStatusLabel('in_progress'), count: statusCounts.in_progress || 0 },
              { id: 'resolved', icon: CheckCircle2, label: getTicketStatusLabel('resolved'), count: statusCounts.resolved || 0 },
              { id: 'closed', icon: XCircle, label: getTicketStatusLabel('closed'), count: statusCounts.closed || 0 },
            ] as const
          ).map((pill) => {
            const Icon = pill.icon
            return (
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
                <Icon size={14} aria-hidden="true" />
                <span>{pill.label}</span>
                <span className="admin-support-pill-count">{formatNumber(pill.count)}</span>
              </button>
            )
          })}
        </div>

        <div className="admin-table-wrapper admin-support-table-container">
          <table className="admin-table admin-table--resizable">
            <AdminColGroup columns={colVis.visibleColumns} columnWidths={columnWidths} />
            <thead>
              <tr>
                {colVis.isVisible('ticket') ? (
                  <th className="admin-th-resizable">
                    <span>{t('supportColTicket', { defaultValue: 'Mã phiếu' })}</span>
                    <AdminColResizer columnKey="ticket" isResizing={resizingKey === 'ticket'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                  </th>
                ) : null}
                {colVis.isVisible('requester') ? (
                  <th className="admin-th-resizable">
                    <span>{t('supportColRequester', { defaultValue: 'Người gửi' })}</span>
                    <AdminColResizer columnKey="requester" isResizing={resizingKey === 'requester'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                  </th>
                ) : null}
                {colVis.isVisible('content') ? (
                  <th className="admin-th-resizable">
                    <span>{t('supportColContent', { defaultValue: 'Nội dung yêu cầu' })}</span>
                    <AdminColResizer columnKey="content" isResizing={resizingKey === 'content'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                  </th>
                ) : null}
                {colVis.isVisible('status') ? (
                  <th className="admin-th-resizable">
                    <span>{t('supportColStatus', { defaultValue: 'Trạng thái' })}</span>
                    <AdminColResizer columnKey="status" isResizing={resizingKey === 'status'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                  </th>
                ) : null}
                {colVis.isVisible('time') ? (
                  <th className="admin-th-resizable">
                    <span>{t('colTime')}</span>
                    <AdminColResizer columnKey="time" isResizing={resizingKey === 'time'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                  </th>
                ) : null}
                {colVis.isVisible('actions') ? (
                  <th className="admin-th-resizable">
                    <span>{t('colActions')}</span>
                    <AdminColResizer columnKey="actions" isResizing={resizingKey === 'actions'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={colVis.visibleCount}>
                      <div className="skeleton skeleton-text" style={{ height: '38px', margin: '4px 0' }} />
                    </td>
                  </tr>
                ))
              ) : loadError ? (
                <tr>
                  <td colSpan={colVis.visibleCount}>
                    <div className="admin-empty-row" role="alert">
                      <AlertCircle size={32} aria-hidden="true" />
                      <p>{loadError}</p>
                      <button type="button" className="btn-secondary" onClick={() => void loadTickets()}>
                        <RefreshCw size={14} aria-hidden="true" />
                        <span>{t('retryBtn', { defaultValue: 'Thử lại' })}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ) : tickets.length === 0 ? (
                <tr>
                  <td colSpan={colVis.visibleCount}>
                    <div className="admin-empty-row">
                      <LifeBuoy size={36} aria-hidden="true" />
                      <p>{t('noSupportTickets', { defaultValue: 'Không có phiếu hỗ trợ nào phù hợp' })}</p>
                    </div>
                  </td>
                </tr>
              ) : (
                tickets.map((ticket) => {
                  const isBusy = busyTicketCode === ticket.ticketCode
                  const draftValue = replyDrafts[ticket.ticketCode] ?? ''
                  const replyCheck = validateTicketReply(draftValue, { required: false })
                  const replyError = replyErrors[ticket.ticketCode] || ''
                  const replyErrorId = `admin-reply-err-${ticket.ticketCode}`
                  return (
                    <tr key={ticket.ticketCode}>
                      {colVis.isVisible('ticket') ? (
                        <td data-label={t('supportColTicket', { defaultValue: 'Mã phiếu' })}>
                          <div className="support-ticket-code-col">
                            <TicketCodeBadge
                              code={ticket.ticketCode}
                              copyAriaLabel={t('supportCopyCodeAria', {
                                code: ticket.ticketCode,
                                defaultValue: `Sao chép mã phiếu ${ticket.ticketCode}`,
                              })}
                              copiedTitle={t('copied', { defaultValue: 'Đã chép' })}
                              onCopied={(code) =>
                                pushToast?.(
                                  t('supportCopiedCode', {
                                    code,
                                    defaultValue: `Đã sao chép mã phiếu ${code}`,
                                  }),
                                  'info',
                                )
                              }
                            />
                            <TicketCategoryBadge
                              category={ticket.category}
                              label={getCategoryLabel(ticket.category)}
                            />
                          </div>
                        </td>
                      ) : null}

                      {colVis.isVisible('requester') ? (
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
                                <ExternalLink size={12} aria-hidden="true" />
                                <span>{t('supportInspectAccountBtn', { defaultValue: 'Kiểm tra tài khoản' })}</span>
                              </button>
                            ) : null}
                          </div>
                        </td>
                      ) : null}

                      {colVis.isVisible('content') ? (
                        <td className="support-content-cell" data-label={t('supportColContent', { defaultValue: 'Nội dung yêu cầu' })}>
                          <div className="support-message-cell">
                            <strong>{ticket.subject}</strong>
                            {!(Array.isArray(ticket.messages) && ticket.messages.some((m) => m.senderRole === 'user' && m.body.trim() === String(ticket.message || '').trim())) && ticket.message ? (
                              <p>{ticket.message}</p>
                            ) : null}
                            {Array.isArray(ticket.messages) && ticket.messages.length > 0 ? (
                              <TicketThreadList
                                messages={ticket.messages}
                                heading={t('supportThreadHeading', {
                                  count: ticket.messages.length,
                                  defaultValue: `Lịch sử trao đổi (${ticket.messages.length})`,
                                })}
                                adminLabel={t('supportSenderAdmin', { defaultValue: 'Quản trị viên' })}
                                userLabel={t('supportSenderUser', { defaultValue: 'Người dùng' })}
                                formatTime={(iso) => new Date(iso).toLocaleString()}
                              />
                            ) : ticket.adminReply ? (
                              <div className="ticket-admin-reply is-admin">
                                <small>{t('supportAdminReplyLabel', { defaultValue: 'Phản hồi đã gửi:' })}</small>
                                <p>{ticket.adminReply}</p>
                              </div>
                            ) : null}
                            <div className="support-reply-wrap">
                              <textarea
                                className={`support-reply-input${replyError ? ' is-invalid' : ''}`}
                                rows={2}
                                maxLength={TICKET_LIMITS.replyMax}
                                disabled={isBusy}
                                aria-invalid={Boolean(replyError)}
                                aria-describedby={replyError ? replyErrorId : undefined}
                                aria-label={t('supportReplyInputLabel', {
                                  defaultValue: 'Nhập phản hồi cho phiếu hỗ trợ {{code}}',
                                  code: ticket.ticketCode,
                                })}
                                placeholder={t('supportReplyNewPlaceholder', {
                                  defaultValue: 'Nhập phản hồi mới gửi tới người dùng (tùy chọn)',
                                })}
                                value={draftValue}
                                onChange={(e) => {
                                  const nextVal = e.target.value
                                  setReplyDrafts((prev) => ({
                                    ...prev,
                                    [ticket.ticketCode]: nextVal,
                                  }))
                                  if (replyErrors[ticket.ticketCode]) {
                                    const nextCheck = validateTicketReply(nextVal, { required: false })
                                    setReplyErrors((prev) => {
                                      const next = { ...prev }
                                      if (nextCheck.isValid) delete next[ticket.ticketCode]
                                      else next[ticket.ticketCode] = getReplyErrorText(nextCheck.error)
                                      return next
                                    })
                                  }
                                }}
                                onBlur={() => {
                                  if (!draftValue.trim()) return
                                  const blurCheck = validateTicketReply(draftValue, { required: false })
                                  if (!blurCheck.isValid) {
                                    setReplyErrors((prev) => ({
                                      ...prev,
                                      [ticket.ticketCode]: getReplyErrorText(blurCheck.error),
                                    }))
                                  }
                                }}
                              />
                              <div className="support-reply-footer">
                                {replyError ? (
                                  <span id={replyErrorId} className="support-field-error" role="alert">
                                    <AlertCircle size={12} aria-hidden="true" />
                                    <span>{replyError}</span>
                                  </span>
                                ) : <span />}
                                <span
                                  className={`support-char-counter${!replyCheck.isValid && draftValue.trim().length > 0 ? ' is-invalid' : ''}`}
                                >
                                  {draftValue.length}/{TICKET_LIMITS.replyMax}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>
                      ) : null}

                      {colVis.isVisible('status') ? (
                        <td data-label={t('supportColStatus', { defaultValue: 'Trạng thái' })}>
                          <div className="support-status-col">
                            <TicketStatusBadge
                              status={ticket.status}
                              label={getTicketStatusLabel(ticket.status)}
                            />
                            {ticket.priority === 'high' ? (
                              <TicketPriorityPill
                                label={t('supportPriorityHigh', { defaultValue: 'Ưu tiên Pro' })}
                              />
                            ) : null}
                          </div>
                        </td>
                      ) : null}

                      {colVis.isVisible('time') ? (
                        <td className="text-muted" data-label={t('colTime')}>
                          {formatLastLogin(ticket.createdAt, t)}
                        </td>
                      ) : null}

                      {colVis.isVisible('actions') ? (
                        <td data-label={t('colActions')}>
                          <div className="support-row-actions">
                            {ticket.status !== 'in_progress' && ticket.status !== 'resolved' ? (
                              <button
                                type="button"
                                className="support-action-btn progress"
                                disabled={isBusy}
                                onClick={() => void handleUpdateStatus(ticket, 'in_progress')}
                              >
                                {isBusy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Clock3 size={13} aria-hidden="true" />}
                                <span>{t('supportMarkInProgressBtn', { defaultValue: 'Tiếp nhận' })}</span>
                              </button>
                            ) : null}

                            {ticket.status !== 'resolved' && ticket.status !== 'closed' ? (
                              <button
                                type="button"
                                className="support-action-btn resolve"
                                disabled={isBusy}
                                onClick={() => void handleUpdateStatus(ticket, 'resolved')}
                              >
                                {isBusy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <CheckCircle2 size={13} aria-hidden="true" />}
                                <span>{t('supportMarkResolvedBtn', { defaultValue: 'Giải quyết' })}</span>
                              </button>
                            ) : null}

                            {ticket.status !== 'closed' ? (
                              <button
                                type="button"
                                className="support-action-btn close"
                                disabled={isBusy}
                                onClick={() => void handleUpdateStatus(ticket, 'closed')}
                              >
                                {isBusy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <XCircle size={13} aria-hidden="true" />}
                                <span>{t('supportCloseBtn', { defaultValue: 'Đóng' })}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="support-action-btn reopen"
                                disabled={isBusy}
                                onClick={() => void handleUpdateStatus(ticket, 'open')}
                              >
                                {isBusy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <RotateCcw size={13} aria-hidden="true" />}
                                <span>{t('supportReopenBtn', { defaultValue: 'Mở lại' })}</span>
                              </button>
                            )}
                          </div>
                        </td>
                      ) : null}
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
            <div className="admin-sub-page-size">
              <span>{t('rowsPerPage', { defaultValue: 'Hiển thị' })}</span>
              <AdminSelect
                value={String(pageSize)}
                ariaLabel={t('rowsPerPage', { defaultValue: 'Hiển thị' })}
                disabled={isLoading}
                className="admin-sub-pagesize-picker"
                onChange={(nextValue) => {
                  setPageSize(Number(nextValue))
                  setPage(1)
                }}
                options={SUPPORT_PAGE_SIZE_OPTIONS.map((size) => ({
                  value: String(size),
                  label: String(size),
                }))}
              />
            </div>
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
