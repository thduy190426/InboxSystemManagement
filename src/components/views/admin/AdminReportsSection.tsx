import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Flag,
  Loader2,
  Lock,
  MessageSquareOff,
  MessageSquareWarning,
  Paperclip,
  RefreshCw,
  Search,
  UserCheck,
  UserX,
  XCircle,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  formatMessageReportReason,
  formatUserReportReason,
} from '../../../utils/messageReportValidation'
import {
  fetchMessageReports,
  fetchUserReports,
  updateMessageReportStatus,
  updateUserReportStatus,
  type AdminUsersPagination,
  type MessageReport,
  type MessageReportAction,
  type MessageReportStatus,
  type UserReport,
  type UserReportAction,
} from '../../../services/api/adminApi'
import { exportToCSV } from '../../../utils/exportUtils'
import { toSafeUrl } from '../../../utils/urlExtract'
import { ConfirmDialog, type ConfirmDialogState } from '../../ui/ConfirmDialog'
import { AdminSelect } from './AdminSelect'
import { formatReportTime, getErrorMessage, getReportStatusLabel } from './AdminUtils'

type ReportSubTab = 'messages' | 'users'

const REPORT_PAGE_SIZE = 10

type Props = {
  reportStatus: MessageReportStatus | 'all'
  onChangeReportStatus: (status: MessageReportStatus | 'all') => void
  pendingMessageReports?: number
  pendingUserReports?: number
  currentUserId?: string
  onStatsRefresh: () => void
  onOpenUserById: (publicId: string) => void
  onUserLocked?: (publicId: string) => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

export function AdminReportsSection({
  reportStatus,
  onChangeReportStatus,
  pendingMessageReports = 0,
  pendingUserReports = 0,
  currentUserId,
  onStatsRefresh,
  onOpenUserById,
  onUserLocked,
  pushToast,
}: Props) {
  const { t } = useTranslation('admin')
  const [subTab, setSubTab] = useState<ReportSubTab>('messages')
  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  const [msgReports, setMsgReports] = useState<MessageReport[]>([])
  const [msgPage, setMsgPage] = useState(1)
  const [msgPagination, setMsgPagination] = useState<AdminUsersPagination>({
    page: 1,
    limit: REPORT_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  })
  const [isMsgLoading, setIsMsgLoading] = useState(true)

  const [usrReports, setUsrReports] = useState<UserReport[]>([])
  const [usrPage, setUsrPage] = useState(1)
  const [usrPagination, setUsrPagination] = useState<AdminUsersPagination>({
    page: 1,
    limit: REPORT_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  })
  const [isUsrLoading, setIsUsrLoading] = useState(true)

  const [busyReportKey, setBusyReportKey] = useState<string | null>(null)
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({})
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [isConfirmWorking, setIsConfirmWorking] = useState(false)
  const msgSeqRef = useRef(0)
  const usrSeqRef = useRef(0)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
      setMsgPage(1)
      setUsrPage(1)
    }, 350)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  const loadMessageReports = useCallback(async () => {
    const seq = ++msgSeqRef.current
    setIsMsgLoading(true)
    try {
      const response = await fetchMessageReports({
        page: msgPage,
        limit: REPORT_PAGE_SIZE,
        status: reportStatus,
        search: debouncedSearch,
      })
      if (msgSeqRef.current !== seq) return
      setMsgReports(response.reports)
      setMsgPagination(response.pagination)
    } catch (error) {
      if (msgSeqRef.current !== seq) return
      setMsgReports([])
      pushToast?.(getErrorMessage(error, t('reportsLoadErr')), 'error')
    } finally {
      if (msgSeqRef.current === seq) {
        setIsMsgLoading(false)
      }
    }
  }, [debouncedSearch, msgPage, pushToast, reportStatus, t])

  const loadUserReports = useCallback(async () => {
    const seq = ++usrSeqRef.current
    setIsUsrLoading(true)
    try {
      const response = await fetchUserReports({
        page: usrPage,
        limit: REPORT_PAGE_SIZE,
        status: reportStatus,
        search: debouncedSearch,
      })
      if (usrSeqRef.current !== seq) return
      setUsrReports(response.reports)
      setUsrPagination(response.pagination)
    } catch (error) {
      if (usrSeqRef.current !== seq) return
      setUsrReports([])
      pushToast?.(getErrorMessage(error, t('userReportsLoadErr', { defaultValue: 'Không thể tải danh sách báo cáo người dùng!' })), 'error')
    } finally {
      if (usrSeqRef.current === seq) {
        setIsUsrLoading(false)
      }
    }
  }, [debouncedSearch, pushToast, reportStatus, t, usrPage])

  useEffect(() => {
    if (subTab === 'messages') {
      void loadMessageReports()
    } else {
      void loadUserReports()
    }
  }, [loadMessageReports, loadUserReports, subTab])

  const handleMessageReportAction = async (
    report: MessageReport,
    status: Exclude<MessageReportStatus, 'pending'>,
    action: MessageReportAction = 'none',
  ) => {
    const noteKey = `msg:${report.id}`
    const note = resolutionNotes[noteKey]?.trim() || undefined
    setBusyReportKey(noteKey)
    try {
      const response = await updateMessageReportStatus(report.id, status, {
        resolutionNote: note,
        action,
      })
      setMsgReports((current) =>
        current.map((item) => {
          if (item.id === response.report.id) return response.report
          if (action === 'lock_user' && item.reportedUser.id === report.reportedUser.id) {
            return { ...item, reportedUser: { ...item.reportedUser, isActive: false } }
          }
          return item
        }),
      )
      setResolutionNotes((prev) => {
        const next = { ...prev }
        delete next[noteKey]
        return next
      })
      if (action === 'lock_user') {
        setUsrReports((current) =>
          current.map((item) =>
            item.reportedUser.id === report.reportedUser.id
              ? { ...item, reportedUser: { ...item.reportedUser, isActive: false } }
              : item,
          ),
        )
        onUserLocked?.(report.reportedUser.id)
      }
      pushToast?.(
        status === 'reviewed' ? t('reportReviewedSuccess') : t('reportDismissedSuccess'),
        'info',
      )
      onStatsRefresh()
    } catch (error) {
      pushToast?.(getErrorMessage(error, t('reportUpdateErr')), 'error')
    } finally {
      setBusyReportKey(null)
    }
  }

  const handleUserReportAction = async (
    report: UserReport,
    status: Exclude<MessageReportStatus, 'pending'>,
    action: UserReportAction = 'none',
  ) => {
    const noteKey = `usr:${report.id}`
    const note = resolutionNotes[noteKey]?.trim() || undefined
    setBusyReportKey(noteKey)
    try {
      const response = await updateUserReportStatus(report.id, status, {
        resolutionNote: note,
        action,
      })
      setUsrReports((current) =>
        current.map((item) => {
          if (item.id === response.report.id) return response.report
          if (action === 'lock_user' && item.reportedUser.id === report.reportedUser.id) {
            return { ...item, reportedUser: { ...item.reportedUser, isActive: false } }
          }
          return item
        }),
      )
      setResolutionNotes((prev) => {
        const next = { ...prev }
        delete next[noteKey]
        return next
      })
      if (action === 'lock_user') {
        setMsgReports((current) =>
          current.map((item) =>
            item.reportedUser.id === report.reportedUser.id
              ? { ...item, reportedUser: { ...item.reportedUser, isActive: false } }
              : item,
          ),
        )
        onUserLocked?.(report.reportedUser.id)
      }
      pushToast?.(
        status === 'reviewed' ? t('reportReviewedSuccess') : t('reportDismissedSuccess'),
        'info',
      )
      onStatsRefresh()
    } catch (error) {
      pushToast?.(getErrorMessage(error, t('reportUpdateErr')), 'error')
    } finally {
      setBusyReportKey(null)
    }
  }

  const confirmDestructiveMessageAction = (
    report: MessageReport,
    action: 'delete_message' | 'lock_user',
  ) => {
    const isDeleteMsg = action === 'delete_message'
    setConfirmDialog({
      title: isDeleteMsg
        ? t('confirmDeleteReportedMsgTitle', { defaultValue: 'Xóa tin nhắn vi phạm' })
        : t('confirmLockReportedUserTitle', { defaultValue: 'Khóa tài khoản vi phạm' }),
      description: isDeleteMsg
        ? t('confirmDeleteReportedMsgDesc', {
            defaultValue: 'Tin nhắn của {{name}} sẽ bị xóa khỏi hội thoại và báo cáo sẽ được đánh dấu đã xử lý.',
            name: report.reportedUser.name,
          })
        : t('confirmLockReportedUserDesc', {
            defaultValue: 'Tài khoản {{name}} sẽ bị khóa, đăng xuất khỏi mọi thiết bị và báo cáo sẽ được đánh dấu đã xử lý.',
            name: report.reportedUser.name,
          }),
      confirmLabel: isDeleteMsg ? t('deleteBtn') : t('lockBtn'),
      cancelLabel: t('cancelBtn'),
      tone: 'danger',
      onConfirm: async () => {
        await handleMessageReportAction(report, 'reviewed', action)
      },
    })
  }

  const confirmLockFromUserReport = (report: UserReport) => {
    setConfirmDialog({
      title: t('confirmLockReportedUserTitle', { defaultValue: 'Khóa tài khoản vi phạm' }),
      description: t('confirmLockReportedUserDesc', {
        defaultValue: 'Tài khoản {{name}} sẽ bị khóa, đăng xuất khỏi mọi thiết bị và báo cáo sẽ được đánh dấu đã xử lý.',
        name: report.reportedUser.name,
      }),
      confirmLabel: t('lockBtn'),
      cancelLabel: t('cancelBtn'),
      tone: 'danger',
      onConfirm: async () => {
        await handleUserReportAction(report, 'reviewed', 'lock_user')
      },
    })
  }

  const handleConfirm = async () => {
    if (!confirmDialog) return
    setIsConfirmWorking(true)
    try {
      await confirmDialog.onConfirm()
      setConfirmDialog(null)
    } finally {
      setIsConfirmWorking(false)
    }
  }

  const handleExportCSV = () => {
    if (subTab === 'messages') {
      const headers = [
        'ID',
        t('reportedUserCol', { defaultValue: 'Người bị báo cáo' }),
        t('reporterCol'),
        t('contentPreviewCol'),
        t('reasonCol'),
        t('colAccount'),
        t('actionTakenCol', { defaultValue: 'Chế tài' }),
        t('reportedAtCol'),
      ]
      const data = msgReports.map((r) => [
        r.id,
        `${r.reportedUser.name} (${r.reportedUser.email})`,
        `${r.reporter.name} (${r.reporter.email})`,
        r.messageText.substring(0, 100),
        formatMessageReportReason(r.reason, t),
        r.status,
        r.actionTaken || '',
        r.createdAt,
      ])
      exportToCSV('message_reports_export.csv', headers, data)
    } else {
      const headers = [
        'ID',
        t('reportedUserCol', { defaultValue: 'Người bị báo cáo' }),
        t('reporterCol'),
        t('reasonCol'),
        t('colDetails'),
        t('colAccount'),
        t('actionTakenCol', { defaultValue: 'Chế tài' }),
        t('reportedAtCol'),
      ]
      const data = usrReports.map((r) => [
        r.id,
        `${r.reportedUser.name} (${r.reportedUser.email})`,
        `${r.reporter.name} (${r.reporter.email})`,
        formatUserReportReason(r.reason, t),
        r.notes || '',
        r.status,
        r.actionTaken || '',
        r.createdAt,
      ])
      exportToCSV('user_reports_export.csv', headers, data)
    }
    pushToast?.(t('exportReportsSuccess'), 'info')
  }

  const renderActionTakenLabel = (actionTaken?: string | null) => {
    if (!actionTaken || actionTaken === 'none') return null
    if (actionTaken === 'delete_message') {
      return (
        <span className="report-action-pill is-danger">
          <MessageSquareOff size={12} />
          {t('actionDeletedMessage', { defaultValue: 'Đã xóa tin nhắn' })}
        </span>
      )
    }
    if (actionTaken === 'lock_user') {
      return (
        <span className="report-action-pill is-danger">
          <Lock size={12} />
          {t('actionLockedUser', { defaultValue: 'Đã khóa tài khoản' })}
        </span>
      )
    }
    return null
  }

  const isLoadingCurrent = subTab === 'messages' ? isMsgLoading : isUsrLoading
  const currentPagination = subTab === 'messages' ? msgPagination : usrPagination
  const currentPage = subTab === 'messages' ? msgPage : usrPage
  const setCurrentPage = subTab === 'messages' ? setMsgPage : setUsrPage

  return (
    <div className="admin-content-section message-report-section" style={{ marginTop: '24px' }}>
      <div className="section-header" style={{ flexWrap: 'wrap', gap: '14px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h2>
            <Flag size={18} />
            {t('reportsManagementTitle', { defaultValue: 'Quản lý Báo cáo vi phạm' })}
          </h2>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`admin-subtab-btn ${subTab === 'messages' ? 'active' : ''}`}
              onClick={() => setSubTab('messages')}
            >
              <MessageSquareWarning size={15} aria-hidden="true" />
              <span>{t('messageReportsSection')}</span>
              {pendingMessageReports > 0 ? (
                <span className="admin-tab-alert-badge">{pendingMessageReports}</span>
              ) : null}
            </button>
            <button
              type="button"
              className={`admin-subtab-btn ${subTab === 'users' ? 'active' : ''}`}
              onClick={() => setSubTab('users')}
            >
              <UserX size={15} aria-hidden="true" />
              <span>{t('userReportsSection', { defaultValue: 'Báo cáo người dùng' })}</span>
              {pendingUserReports > 0 ? (
                <span className="admin-tab-alert-badge">{pendingUserReports}</span>
              ) : null}
            </button>
          </div>
        </div>

        <div className="report-toolbar">
          <div className="audit-search-wrap" style={{ minWidth: '210px' }}>
            <Search size={15} className="search-icon" />
            <input
              type="text"
              placeholder={t('searchReportsPlaceholder', { defaultValue: 'Tìm theo tên, email, lý do...' })}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <AdminSelect
            value={reportStatus}
            ariaLabel={t('reportStatusFilterAria', { defaultValue: 'Lọc trạng thái báo cáo' })}
            className="report-status-filter-picker"
            onChange={(nextStatus) => {
              setMsgPage(1)
              setUsrPage(1)
              onChangeReportStatus(nextStatus as MessageReportStatus | 'all')
            }}
            options={[
              { value: 'pending', label: t('filterPending') },
              { value: 'reviewed', label: t('filterReviewed') },
              { value: 'dismissed', label: t('filterDismissed') },
              { value: 'all', label: t('filterAll') },
            ]}
          />
          <button
            className="btn-secondary"
            disabled={isLoadingCurrent}
            onClick={handleExportCSV}
            type="button"
          >
            <Download size={15} />
            {t('exportCSVBtn')}
          </button>
          <button
            disabled={isLoadingCurrent}
            onClick={() => void (subTab === 'messages' ? loadMessageReports() : loadUserReports())}
            type="button"
          >
            {isLoadingCurrent ? <Loader2 size={15} /> : <RefreshCw size={15} />}
            {t('refreshBtn')}
          </button>
        </div>
      </div>

      <div className="message-report-list">
        {isLoadingCurrent ? (
          Array.from({ length: 3 }).map((_, i) => (
            <article className="message-report-row" key={`skeleton-${i}`}>
              <div className="message-report-main">
                <div className="message-report-topline">
                  <div className="skeleton skeleton-text" style={{ width: '80px', height: '20px', borderRadius: '10px' }} />
                  <div className="skeleton skeleton-text" style={{ width: '100px', height: '12px' }} />
                </div>
                <div className="skeleton skeleton-text" style={{ width: '160px', height: '16px', margin: '8px 0' }} />
                <div className="skeleton skeleton-text" style={{ width: '100%', height: '16px', marginBottom: '8px' }} />
                <div className="skeleton skeleton-text" style={{ width: '75%', height: '16px' }} />
              </div>
              <div className="message-report-actions">
                <div className="skeleton skeleton-text" style={{ width: '84px', height: '34px', borderRadius: '6px' }} />
                <div className="skeleton skeleton-text" style={{ width: '84px', height: '34px', borderRadius: '6px' }} />
              </div>
            </article>
          ))
        ) : subTab === 'messages' ? (
          msgReports.length === 0 ? (
            <div className="admin-empty-row">
              {reportStatus === 'pending' ? t('noPendingReports') : t('noMatchingReports')}
            </div>
          ) : (
            msgReports.map((report) => {
              const noteKey = `msg:${report.id}`
              const isBusy = busyReportKey === noteKey
              const isSelfReported = currentUserId && report.reportedUser.id === currentUserId
              const isAlreadyLocked = report.reportedUser.isActive === false

              return (
                <article className="message-report-row" key={report.id}>
                  <div className="message-report-main">
                    <div className="message-report-topline" style={{ flexWrap: 'wrap' }}>
                      <span className={`report-status-badge status-${report.status}`}>
                        {getReportStatusLabel(report.status, t)}
                      </span>
                      {report.reason ? (
                        <span className="report-reason-pill">
                          {t('reasonCol')}: {formatMessageReportReason(report.reason, t)}
                        </span>
                      ) : null}
                      {report.messageDeleted ? (
                        <span className="report-action-pill is-muted">
                          {t('reportedMsgDeletedTag', { defaultValue: 'Tin nhắn đã xóa' })}
                        </span>
                      ) : null}
                      {renderActionTakenLabel(report.actionTaken)}
                      <small>{formatReportTime(report.createdAt, t)}</small>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                      <button
                        type="button"
                        className="report-user-link"
                        onClick={() => onOpenUserById(report.reportedUser.id)}
                        title={t('drawerTitle')}
                      >
                        <strong>{report.reportedUser.name}</strong>
                        <ExternalLink size={12} />
                      </button>
                      <small>({report.reportedUser.email})</small>
                      {isAlreadyLocked ? (
                        <span className="status-badge status-suspended" style={{ fontSize: '12px' }}>
                          <Lock size={11} /> {t('statusSuspended')}
                        </span>
                      ) : null}
                    </div>

                    <p>{report.messageText || `[${report.messageType}]`}</p>

                    {report.attachment ? (() => {
                      const safeAttachmentUrl = toSafeUrl(report.attachment.url, { allowRelativeUploads: true })
                      return (
                      <div className="report-attachment-preview">
                        {report.attachment.viewOnce ? (
                          <span className="report-action-pill is-muted">
                            <Paperclip size={12} />
                            {t('viewOnceHiddenPreview', { defaultValue: 'Tệp xem một lần (ẩn xem trước)' })}
                          </span>
                        ) : safeAttachmentUrl && report.attachment.mimeType.startsWith('image/') ? (
                          <a href={safeAttachmentUrl} target="_blank" rel="noopener noreferrer" className="report-attachment-thumb">
                            <img src={safeAttachmentUrl} alt={report.attachment.fileName} loading="lazy" decoding="async" />
                            <span>{report.attachment.fileName}</span>
                          </a>
                        ) : safeAttachmentUrl ? (
                          <a href={safeAttachmentUrl} target="_blank" rel="noopener noreferrer" className="report-attachment-link">
                            <Paperclip size={13} />
                            <span>{report.attachment.fileName}</span>
                            <ExternalLink size={12} />
                          </a>
                        ) : null}
                      </div>
                      )
                    })() : null}

                    <small>
                      {t('reportedBy', { reporter: report.reporter.name, conversation: report.conversationName })}
                    </small>

                    {report.reviewedBy ? (
                      <small style={{ marginTop: '4px', color: 'var(--primary)' }}>
                        {t('reviewedByLabel', {
                          defaultValue: 'Xử lý bởi {{name}} lúc {{time}}',
                          name: report.reviewedBy.name,
                          time: report.reviewedAt ? formatReportTime(report.reviewedAt, t) : '—',
                        })}
                        {report.resolutionNote ? ` — "${report.resolutionNote}"` : ''}
                      </small>
                    ) : null}

                    {report.status === 'pending' ? (
                      <input
                        type="text"
                        className="report-note-input"
                        placeholder={t('resolutionNotePlaceholder', { defaultValue: 'Ghi chú xử lý (tùy chọn)...' })}
                        value={resolutionNotes[noteKey] || ''}
                        onChange={(e) => setResolutionNotes((prev) => ({ ...prev, [noteKey]: e.target.value }))}
                      />
                    ) : null}
                  </div>

                  <div className="message-report-actions" style={{ flexWrap: 'wrap', alignSelf: 'flex-start' }}>
                    <button
                      disabled={isBusy || report.status === 'reviewed'}
                      onClick={() => void handleMessageReportAction(report, 'reviewed', 'none')}
                      type="button"
                    >
                      {isBusy ? <Loader2 size={15} /> : <CheckCircle2 size={15} />}
                      {t('actionReview')}
                    </button>
                    <button
                      className="text-danger"
                      disabled={isBusy || report.messageDeleted}
                      onClick={() => confirmDestructiveMessageAction(report, 'delete_message')}
                      type="button"
                      title={t('deleteReportedMsgBtn', { defaultValue: 'Xóa tin nhắn' })}
                    >
                      <MessageSquareOff size={15} />
                      {t('deleteReportedMsgBtn', { defaultValue: 'Xóa tin' })}
                    </button>
                    <button
                      className="text-warning"
                      disabled={isBusy || isAlreadyLocked || Boolean(isSelfReported)}
                      onClick={() => confirmDestructiveMessageAction(report, 'lock_user')}
                      type="button"
                      title={t('lockBtn')}
                    >
                      <Lock size={15} />
                      {t('lockSelectedBtn')}
                    </button>
                    <button
                      disabled={isBusy || report.status === 'dismissed'}
                      onClick={() => void handleMessageReportAction(report, 'dismissed', 'none')}
                      type="button"
                    >
                      <XCircle size={15} />
                      {t('actionDismiss')}
                    </button>
                  </div>
                </article>
              )
            })
          )
        ) : usrReports.length === 0 ? (
          <div className="admin-empty-row">
            {reportStatus === 'pending' ? t('noPendingReports') : t('noMatchingReports')}
          </div>
        ) : (
          usrReports.map((report) => {
            const noteKey = `usr:${report.id}`
            const isBusy = busyReportKey === noteKey
            const isSelfReported = currentUserId && report.reportedUser.id === currentUserId
            const isAlreadyLocked = report.reportedUser.isActive === false

            return (
              <article className="message-report-row" key={report.id}>
                <div className="message-report-main">
                  <div className="message-report-topline" style={{ flexWrap: 'wrap' }}>
                    <span className={`report-status-badge status-${report.status}`}>
                      {getReportStatusLabel(report.status, t)}
                    </span>
                    <span className="report-reason-pill">
                      {t('reasonCol')}: {formatUserReportReason(report.reason, t)}
                    </span>
                    {renderActionTakenLabel(report.actionTaken)}
                    <small>{formatReportTime(report.createdAt, t)}</small>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                    <button
                      type="button"
                      className="report-user-link"
                      onClick={() => onOpenUserById(report.reportedUser.id)}
                      title={t('drawerTitle')}
                    >
                      <strong>{report.reportedUser.name}</strong>
                      <ExternalLink size={12} />
                    </button>
                    <small>({report.reportedUser.email})</small>
                    {isAlreadyLocked ? (
                      <span className="status-badge status-suspended" style={{ fontSize: '12px' }}>
                        <Lock size={11} /> {t('statusSuspended')}
                      </span>
                    ) : null}
                  </div>

                  {report.notes ? <p>{report.notes}</p> : null}

                  <small>
                    {t('userReportedBy', {
                      defaultValue: 'Người báo cáo: {{reporter}} ({{email}})',
                      reporter: report.reporter.name,
                      email: report.reporter.email,
                    })}
                  </small>

                  {report.reviewedBy ? (
                    <small style={{ marginTop: '4px', color: 'var(--primary)' }}>
                      {t('reviewedByLabel', {
                        defaultValue: 'Xử lý bởi {{name}} lúc {{time}}',
                        name: report.reviewedBy.name,
                        time: report.reviewedAt ? formatReportTime(report.reviewedAt, t) : '—',
                      })}
                      {report.resolutionNote ? ` — "${report.resolutionNote}"` : ''}
                    </small>
                  ) : null}

                  {report.status === 'pending' ? (
                    <input
                      type="text"
                      className="report-note-input"
                      placeholder={t('resolutionNotePlaceholder', { defaultValue: 'Ghi chú xử lý (tùy chọn)...' })}
                      value={resolutionNotes[noteKey] || ''}
                      onChange={(e) => setResolutionNotes((prev) => ({ ...prev, [noteKey]: e.target.value }))}
                    />
                  ) : null}
                </div>

                <div className="message-report-actions" style={{ flexWrap: 'wrap', alignSelf: 'flex-start' }}>
                  <button
                    type="button"
                    onClick={() => onOpenUserById(report.reportedUser.id)}
                  >
                    <UserCheck size={15} />
                    {t('viewProfileBtn', { defaultValue: 'Hồ sơ' })}
                  </button>
                  <button
                    disabled={isBusy || report.status === 'reviewed'}
                    onClick={() => void handleUserReportAction(report, 'reviewed', 'none')}
                    type="button"
                  >
                    {isBusy ? <Loader2 size={15} /> : <CheckCircle2 size={15} />}
                    {t('actionReview')}
                  </button>
                  <button
                    className="text-warning"
                    disabled={isBusy || isAlreadyLocked || Boolean(isSelfReported)}
                    onClick={() => confirmLockFromUserReport(report)}
                    type="button"
                  >
                    <UserX size={15} />
                    {t('lockSelectedBtn')}
                  </button>
                  <button
                    disabled={isBusy || report.status === 'dismissed'}
                    onClick={() => void handleUserReportAction(report, 'dismissed', 'none')}
                    type="button"
                  >
                    <XCircle size={15} />
                    {t('actionDismiss')}
                  </button>
                </div>
              </article>
            )
          })
        )}
      </div>

      <div className="admin-pagination">
        <span>
          {isLoadingCurrent
            ? t('loadingTxt')
            : t('reportsTotalCount', {
                defaultValue: '{{count}} báo cáo',
                count: currentPagination.total,
              })}
        </span>
        <div>
          <button
            disabled={isLoadingCurrent || currentPage <= 1}
            type="button"
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft size={15} strokeWidth={2.2} aria-hidden="true" />
            <span>{t('prevBtn')}</span>
          </button>
          <span>
            {t('pageIndicator', { page: currentPagination.page, totalPages: currentPagination.totalPages })}
          </span>
          <button
            disabled={isLoadingCurrent || currentPage >= currentPagination.totalPages}
            type="button"
            onClick={() => setCurrentPage((p) => p + 1)}
          >
            <span>{t('nextBtn')}</span>
            <ChevronRight size={15} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      </div>

      <ConfirmDialog
        dialog={confirmDialog}
        isWorking={isConfirmWorking}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={() => void handleConfirm()}
      />
    </div>
  )
}
