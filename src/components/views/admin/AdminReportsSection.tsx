import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileText,
  FileWarning,
  Film,
  Flag,
  Image as ImageIcon,
  Loader2,
  Lock,
  MessageSquareOff,
  MessageSquareWarning,
  MessagesSquare,
  Mic,
  Music,
  Paperclip,
  PhoneMissed,
  RefreshCw,
  Search,
  StickyNote,
  UserCheck,
  UserX,
  VolumeX,
  XCircle,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AvatarFallback } from '../../ui/AvatarFallback'
import {
  formatMessageReportReason,
  formatUserReportReason,
} from '../../../utils/messageReportValidation'
import {
  downloadAdminReportsCsv,
  fetchContentReports,
  fetchMessageReports,
  fetchUserReports,
  updateContentReportStatus,
  updateMessageReportStatus,
  updateUserReportStatus,
  type AdminUsersPagination,
  type ContentReport,
  type ContentReportAction,
  type ContentReportStatus,
  type MessageReport,
  type MessageReportAction,
  type MessageReportContextItem,
  type MessageReportStatus,
  type UserReport,
  type UserReportAction,
} from '../../../services/api/adminApi'
import { toSafeUrl } from '../../../utils/urlExtract'
import { ConfirmDialog, type ConfirmDialogState } from '../../ui/ConfirmDialog'
import { AdminSelect } from './AdminSelect'
import { formatReportTime, getErrorMessage, getReportStatusLabel } from './AdminUtils'

type ReportSubTab = 'messages' | 'users' | 'content'

const REPORT_PAGE_SIZE = 5

const PENALTY_DURATION_OPTIONS = [
  { value: '1', shortLabel: '1h', key: 'duration1h', fallback: '1 giờ' },
  { value: '6', shortLabel: '6h', key: 'duration6h', fallback: '6 giờ' },
  { value: '24', shortLabel: '24h', key: 'duration24h', fallback: '24 giờ' },
  { value: '72', shortLabel: '72h', key: 'duration72h', fallback: '72 giờ' },
  { value: '168', shortLabel: '7d', key: 'duration7d', fallback: '7 ngày' },
  { value: '720', shortLabel: '30d', key: 'duration30d', fallback: '30 ngày' },
] as const

function getShortDurationLabel(hours: number): string {
  const match = PENALTY_DURATION_OPTIONS.find((opt) => Number(opt.value) === hours)
  if (match) return match.shortLabel
  return hours >= 24 && hours % 24 === 0 ? `${hours / 24}d` : `${hours}h`
}

function parseContentPreview(
  targetType: string,
  rawText?: string | null,
): { textLines: string[]; musicLabel: string | null } {
  const raw = typeof rawText === 'string' ? rawText.trim() : ''
  if (!raw) return { textLines: [], musicLabel: null }

  if (targetType === 'story' && raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && parsed.version === 2) {
        const textLines: string[] = []
        if (typeof parsed.caption === 'string' && parsed.caption.trim()) {
          textLines.push(parsed.caption.trim())
        }
        if (Array.isArray(parsed.overlays)) {
          const overlays = parsed.overlays
            .map((item: { text?: unknown }) => (typeof item?.text === 'string' ? item.text.trim() : ''))
            .filter(Boolean)
          if (overlays.length) textLines.push(overlays.join(' · '))
        }
        const title = typeof parsed.music?.title === 'string' ? parsed.music.title.trim() : ''
        const artist = typeof parsed.music?.artist === 'string' ? parsed.music.artist.trim() : ''
        const musicLabel = [title, artist].filter(Boolean).join(' — ') || null
        return { textLines, musicLabel }
      }
    } catch {
      // Fall through to plain text formatting
    }
  }

  if (targetType === 'story') {
    const textLines: string[] = []
    let musicLabel: string | null = null
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      if (trimmed.startsWith('♪ ')) {
        musicLabel = trimmed.slice(2).trim() || null
      } else {
        textLines.push(trimmed)
      }
    }
    return { textLines, musicLabel }
  }

  return { textLines: [raw], musicLabel: null }
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|heic)$/i
const VIDEO_EXT_RE = /\.(mp4|webm|mov|mkv|avi)$/i
const AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|aac|opus|flac)$/i
const HASH_FILENAME_RE = /^[0-9a-f_-]{12,}\.[a-z0-9]{2,5}$/i

function formatShortClock(value?: string | null): string {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function formatContextItem(
  ctx: MessageReportContextItem,
  t: (key: string, opts?: Record<string, unknown>) => string,
): { kind: 'text' | 'media' | 'system' | 'placeholder'; label: string; sublabel?: string; mediaKind?: 'image' | 'video' | 'audio' | 'file' } {
  const raw = String(ctx.text || '').trim()

  if (raw === '[Tin nhắn đã thu hồi]') {
    return { kind: 'placeholder', label: t('contextRecalledMessage') }
  }
  if (raw === '[Tin nhắn đã xóa]') {
    return { kind: 'placeholder', label: t('contextDeletedMessage') }
  }
  if (raw === '[Tin nhắn mã hóa đầu cuối]') {
    return { kind: 'placeholder', label: t('contextE2eeMessage') }
  }

  if (ctx.type === 'system' || /^Cuộc gọi\s+(video|thoại)/i.test(raw)) {
    const isVideo = /video/i.test(raw)
    if (/không bắt máy/i.test(raw)) {
      return { kind: 'system', label: isVideo ? t('contextMissedVideoCall') : t('contextMissedAudioCall') }
    }
    if (/đã hủy/i.test(raw)) {
      return { kind: 'system', label: isVideo ? t('contextCancelledVideoCall') : t('contextCancelledAudioCall') }
    }
    if (/từ chối/i.test(raw)) {
      return { kind: 'system', label: isVideo ? t('contextDeclinedVideoCall') : t('contextDeclinedAudioCall') }
    }
    if (/kết thúc/i.test(raw)) {
      return { kind: 'system', label: isVideo ? t('contextEndedVideoCall') : t('contextEndedAudioCall') }
    }
    return { kind: 'system', label: raw || `[${ctx.type}]` }
  }

  if (ctx.type === 'image' || IMAGE_EXT_RE.test(raw)) {
    return {
      kind: 'media',
      mediaKind: 'image',
      label: t('contextImageFile'),
      sublabel: raw && !HASH_FILENAME_RE.test(raw) ? raw : undefined,
    }
  }
  if (ctx.type === 'video' || VIDEO_EXT_RE.test(raw)) {
    return {
      kind: 'media',
      mediaKind: 'video',
      label: t('contextVideoFile'),
      sublabel: raw && !HASH_FILENAME_RE.test(raw) ? raw : undefined,
    }
  }
  if (ctx.type === 'audio' || AUDIO_EXT_RE.test(raw)) {
    return {
      kind: 'media',
      mediaKind: 'audio',
      label: t('contextAudioFile'),
      sublabel: raw && !HASH_FILENAME_RE.test(raw) ? raw : undefined,
    }
  }
  if (ctx.type === 'file' || HASH_FILENAME_RE.test(raw)) {
    return {
      kind: 'media',
      mediaKind: 'file',
      label: t('contextDocumentFile'),
      sublabel: raw && !HASH_FILENAME_RE.test(raw) ? raw : undefined,
    }
  }

  return { kind: 'text', label: raw || `[${ctx.type}]` }
}

type Props = {
  reportStatus: MessageReportStatus | 'all'
  onChangeReportStatus: (status: MessageReportStatus | 'all') => void
  pendingMessageReports?: number
  pendingUserReports?: number
  pendingContentReports?: number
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
  pendingContentReports = 0,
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
  const [expandedContextIds, setExpandedContextIds] = useState<Record<string, boolean>>({})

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

  const [contentReports, setContentReports] = useState<ContentReport[]>([])
  const [contentPage, setContentPage] = useState(1)
  const [contentTargetType, setContentTargetType] = useState<'all' | 'post' | 'comment' | 'story'>('all')
  const [contentPenaltyHours, setContentPenaltyHours] = useState<Record<string, number>>({})
  const [contentPagination, setContentPagination] = useState<AdminUsersPagination>({
    page: 1,
    limit: REPORT_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  })
  const [isContentLoading, setIsContentLoading] = useState(false)

  const [busyReportKey, setBusyReportKey] = useState<string | null>(null)
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({})
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [isConfirmWorking, setIsConfirmWorking] = useState(false)
  const msgSeqRef = useRef(0)
  const usrSeqRef = useRef(0)
  const contentSeqRef = useRef(0)
  const sectionRef = useRef<HTMLElement | null>(null)

  const scrollToSectionTop = useCallback(() => {
    const el = sectionRef.current
    if (!el) return
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'start',
    })
  }, [])

  const toggleContextExpanded = (reportId: string) => {
    setExpandedContextIds((prev) => ({
      ...prev,
      [reportId]: !prev[reportId],
    }))
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
      setMsgPage(1)
      setUsrPage(1)
      setContentPage(1)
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
      const nextTotalPages = Math.max(1, response.pagination?.totalPages || 1)
      if (msgPage > nextTotalPages) {
        setMsgPage(nextTotalPages)
        return
      }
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
      const nextTotalPages = Math.max(1, response.pagination?.totalPages || 1)
      if (usrPage > nextTotalPages) {
        setUsrPage(nextTotalPages)
        return
      }
      setUsrReports(response.reports)
      setUsrPagination(response.pagination)
    } catch (error) {
      if (usrSeqRef.current !== seq) return
      setUsrReports([])
      pushToast?.(getErrorMessage(error, t('userReportsLoadErr')), 'error')
    } finally {
      if (usrSeqRef.current === seq) {
        setIsUsrLoading(false)
      }
    }
  }, [debouncedSearch, pushToast, reportStatus, t, usrPage])

  const loadContentReports = useCallback(async () => {
    const seq = ++contentSeqRef.current
    setIsContentLoading(true)
    try {
      const response = await fetchContentReports({
        page: contentPage,
        limit: REPORT_PAGE_SIZE,
        status: reportStatus,
        targetType: contentTargetType,
        search: debouncedSearch,
      })
      if (contentSeqRef.current !== seq) return
      const nextTotalPages = Math.max(1, response.pagination?.totalPages || 1)
      if (contentPage > nextTotalPages) {
        setContentPage(nextTotalPages)
        return
      }
      setContentReports(response.reports)
      setContentPagination(response.pagination)
    } catch (error) {
      if (contentSeqRef.current !== seq) return
      setContentReports([])
      pushToast?.(getErrorMessage(error, t('reportsLoadErr')), 'error')
    } finally {
      if (contentSeqRef.current === seq) {
        setIsContentLoading(false)
      }
    }
  }, [contentPage, contentTargetType, debouncedSearch, pushToast, reportStatus, t])

  useEffect(() => {
    if (subTab === 'messages') {
      void loadMessageReports()
    } else if (subTab === 'users') {
      void loadUserReports()
    } else {
      void loadContentReports()
    }
  }, [loadContentReports, loadMessageReports, loadUserReports, subTab])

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

  const handleContentReportAction = async (
    report: ContentReport,
    status: Exclude<ContentReportStatus, 'pending'>,
    action: ContentReportAction = 'none',
    durationHours?: number,
  ) => {
    const noteKey = `cnt:${report.id}`
    const note = resolutionNotes[noteKey]?.trim() || undefined
    setBusyReportKey(noteKey)
    try {
      const response = await updateContentReportStatus(report.id, status, {
        resolutionNote: note,
        action,
        durationHours,
      })
      setContentReports((current) =>
        current.map((item) => (item.id === response.report.id ? response.report : item)),
      )
      setResolutionNotes((prev) => {
        const next = { ...prev }
        delete next[noteKey]
        return next
      })
      if (action === 'lock_user' || action === 'temp_ban') {
        onUserLocked?.(report.reportedUser.id)
      }
      pushToast?.(
        status === 'dismissed' ? t('reportDismissedSuccess') : t('reportReviewedSuccess'),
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
        ? t('confirmDeleteReportedMsgTitle')
        : t('confirmLockReportedUserTitle'),
      description: isDeleteMsg
        ? t('confirmDeleteReportedMsgDesc', { name: report.reportedUser.name })
        : t('confirmLockReportedUserDesc', { name: report.reportedUser.name }),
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
      title: t('confirmLockReportedUserTitle'),
      description: t('confirmLockReportedUserDesc', { name: report.reportedUser.name }),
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

  const handleExportCSV = async () => {
    try {
      await downloadAdminReportsCsv(subTab, {
        status: reportStatus,
        search: debouncedSearch,
      })
      pushToast?.(t('exportReportsSuccess'), 'info')
    } catch (error) {
      pushToast?.(getErrorMessage(error, t('reportsLoadErr')), 'error')
    }
  }

  const renderActionTakenLabel = (actionTaken?: string | null) => {
    if (!actionTaken || actionTaken === 'none') return null
    if (actionTaken === 'warn') {
      return (
        <span className="report-action-pill is-warning">
          <AlertTriangle size={12} aria-hidden="true" />
          <span>{t('actionWarnedUser')}</span>
        </span>
      )
    }
    if (actionTaken === 'mute') {
      return (
        <span className="report-action-pill is-warning">
          <VolumeX size={12} aria-hidden="true" />
          <span>{t('actionMutedUser')}</span>
        </span>
      )
    }
    if (actionTaken === 'temp_ban') {
      return (
        <span className="report-action-pill is-danger">
          <Clock size={12} aria-hidden="true" />
          <span>{t('actionTempBannedUser')}</span>
        </span>
      )
    }
    if (actionTaken === 'delete_content') {
      return (
        <span className="report-action-pill is-danger">
          <MessageSquareOff size={12} aria-hidden="true" />
          <span>{t('actionDeletedContent')}</span>
        </span>
      )
    }
    if (actionTaken === 'delete_message') {
      return (
        <span className="report-action-pill is-danger">
          <MessageSquareOff size={12} aria-hidden="true" />
          <span>{t('actionDeletedMessage')}</span>
        </span>
      )
    }
    if (actionTaken === 'lock_user') {
      return (
        <span className="report-action-pill is-danger">
          <Lock size={12} aria-hidden="true" />
          <span>{t('actionLockedUser')}</span>
        </span>
      )
    }
    return null
  }

  const isLoadingCurrent =
    subTab === 'messages' ? isMsgLoading : subTab === 'users' ? isUsrLoading : isContentLoading
  const currentPagination =
    subTab === 'messages' ? msgPagination : subTab === 'users' ? usrPagination : contentPagination
  const currentPage =
    subTab === 'messages' ? msgPage : subTab === 'users' ? usrPage : contentPage
  const setCurrentPage =
    subTab === 'messages' ? setMsgPage : subTab === 'users' ? setUsrPage : setContentPage

  return (
    <section ref={sectionRef} className="admin-content-section message-report-section">
      <div className="section-header report-section-header">
        <div className="report-section-heading">
          <h2>
            <Flag size={18} aria-hidden="true" />
            <span>{t('reportsManagementTitle')}</span>
          </h2>
          <div className="report-subtabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'messages'}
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
              role="tab"
              aria-selected={subTab === 'users'}
              className={`admin-subtab-btn ${subTab === 'users' ? 'active' : ''}`}
              onClick={() => setSubTab('users')}
            >
              <UserX size={15} aria-hidden="true" />
              <span>{t('userReportsSection')}</span>
              {pendingUserReports > 0 ? (
                <span className="admin-tab-alert-badge">{pendingUserReports}</span>
              ) : null}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'content'}
              className={`admin-subtab-btn ${subTab === 'content' ? 'active' : ''}`}
              onClick={() => setSubTab('content')}
            >
              <FileWarning size={15} aria-hidden="true" />
              <span>{t('contentReportsSection')}</span>
              {pendingContentReports > 0 ? (
                <span className="admin-tab-alert-badge">{pendingContentReports}</span>
              ) : null}
            </button>
          </div>
        </div>

        <div className="report-toolbar">
          <div className="audit-search-wrap report-search-wrap">
            <Search size={15} className="search-icon" aria-hidden="true" />
            <input
              type="text"
              placeholder={t('searchReportsPlaceholder')}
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
              setContentPage(1)
              onChangeReportStatus(nextStatus as MessageReportStatus | 'all')
            }}
            options={[
              { value: 'pending', label: t('filterPending') },
              { value: 'reviewed', label: t('filterReviewed') },
              { value: 'dismissed', label: t('filterDismissed') },
              { value: 'all', label: t('filterAll') },
            ]}
          />
          {subTab === 'content' ? (
            <AdminSelect
              value={contentTargetType}
              ariaLabel={t('contentTargetTypeFilterAria', { defaultValue: 'Lọc loại nội dung bị báo cáo' })}
              className="report-status-filter-picker"
              onChange={(nextType) => {
                setContentPage(1)
                setContentTargetType(nextType as 'all' | 'post' | 'comment' | 'story')
              }}
              options={[
                { value: 'all', label: t('contentTypeAll', { defaultValue: 'Tất cả loại' }) },
                { value: 'post', label: t('contentTypePost', { defaultValue: 'Bài viết' }) },
                { value: 'comment', label: t('contentTypeComment', { defaultValue: 'Bình luận' }) },
                { value: 'story', label: t('contentTypeStory', { defaultValue: 'Tin (Story)' }) },
              ]}
            />
          ) : null}
          <button
            className="btn-secondary report-toolbar-btn"
            disabled={isLoadingCurrent}
            onClick={() => void handleExportCSV()}
            type="button"
          >
            <Download size={15} aria-hidden="true" />
            <span>{t('exportCSVBtn')}</span>
          </button>
          <button
            className="report-toolbar-btn"
            disabled={isLoadingCurrent}
            onClick={() =>
              void (
                subTab === 'messages'
                  ? loadMessageReports()
                  : subTab === 'users'
                    ? loadUserReports()
                    : loadContentReports()
              )
            }
            type="button"
          >
            {isLoadingCurrent ? <Loader2 size={15} aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
            <span>{t('refreshBtn')}</span>
          </button>
        </div>
      </div>

      <div className="report-card-list">
        {isLoadingCurrent ? (
          Array.from({ length: 3 }).map((_, i) => (
            <article className="report-card report-card--skeleton" key={`skeleton-${i}`}>
              <div className="report-card__header">
                <div className="report-card__badges">
                  <div className="skeleton" style={{ width: '82px', height: '24px', borderRadius: '999px' }} />
                  <div className="skeleton" style={{ width: '160px', height: '24px', borderRadius: '999px' }} />
                </div>
                <div className="skeleton" style={{ width: '110px', height: '16px', borderRadius: '6px' }} />
              </div>
              <div className="report-card__subject">
                <div className="skeleton" style={{ width: '34px', height: '34px', borderRadius: '999px' }} />
                <div className="skeleton" style={{ width: '220px', height: '18px', borderRadius: '6px' }} />
              </div>
              <div className="skeleton" style={{ width: '100%', height: '64px', borderRadius: '10px' }} />
              <div className="report-card__footer">
                <div className="skeleton" style={{ width: '280px', height: '36px', borderRadius: '9px' }} />
                <div className="report-card__actions">
                  <div className="skeleton" style={{ width: '88px', height: '36px', borderRadius: '9px' }} />
                  <div className="skeleton" style={{ width: '88px', height: '36px', borderRadius: '9px' }} />
                  <div className="skeleton" style={{ width: '88px', height: '36px', borderRadius: '9px' }} />
                </div>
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
              const isSelfReported = Boolean(currentUserId && report.reportedUser.id === currentUserId)
              const isAlreadyLocked = report.reportedUser.isActive === false
              const attachments =
                report.attachments && report.attachments.length > 0
                  ? report.attachments
                  : report.attachment
                    ? [report.attachment]
                    : []
              const contextItems = report.contextMessages || []
              const beforeContext = contextItems.filter((c) => Number(c.id) < Number(report.messageId))
              const afterContext = contextItems.filter((c) => Number(c.id) >= Number(report.messageId))
              const isContextExpanded = Boolean(expandedContextIds[report.id])

              return (
                <article className={`report-card status-${report.status}`} key={report.id}>
                  <header className="report-card__header">
                    <div className="report-card__badges">
                      <span className={`report-status-badge status-${report.status}`}>
                        <span className="report-status-dot" aria-hidden="true" />
                        <span>{getReportStatusLabel(report.status, t)}</span>
                      </span>
                      {report.reason ? (
                        <span className="report-reason-pill">
                          <Flag size={12} aria-hidden="true" />
                          <span>
                            {t('reasonCol')}: {formatMessageReportReason(report.reason, t)}
                          </span>
                        </span>
                      ) : null}
                      {report.messageDeleted ? (
                        <span className="report-action-pill is-muted">
                          <MessageSquareOff size={12} aria-hidden="true" />
                          <span>{t('reportedMsgDeletedTag')}</span>
                        </span>
                      ) : null}
                      {renderActionTakenLabel(report.actionTaken)}
                    </div>
                    <time className="report-card__time" dateTime={report.createdAt}>
                      <Clock size={13} aria-hidden="true" />
                      <span>{formatReportTime(report.createdAt, t)}</span>
                    </time>
                  </header>

                  <div className="report-card__subject">
                    <AvatarFallback
                      className="report-card__avatar"
                      name={report.reportedUser.name}
                      src={report.reportedUser.avatarUrl}
                    />
                    <div className="report-card__subject-info">
                      <div className="report-card__subject-row">
                        <button
                          type="button"
                          className="report-user-link"
                          onClick={() => onOpenUserById(report.reportedUser.id)}
                          title={t('drawerTitle')}
                        >
                          <strong>{report.reportedUser.name}</strong>
                          <ExternalLink size={13} aria-hidden="true" />
                        </button>
                        {isAlreadyLocked ? (
                          <span className="status-badge status-suspended report-card__locked-tag">
                            <Lock size={11} aria-hidden="true" />
                            <span>{t('statusSuspended')}</span>
                          </span>
                        ) : null}
                      </div>
                      <span className="report-card__email">{report.reportedUser.email}</span>
                    </div>
                  </div>

                  <div className="report-card__evidence">
                    <div className="report-card__evidence-label">
                      <MessageSquareWarning size={13} aria-hidden="true" />
                      <span>{t('reportedMessageLabel')}</span>
                    </div>
                    <p className="report-card__evidence-text">
                      {report.messageText || `[${report.messageType}]`}
                    </p>

                    {attachments.length > 0 ? (
                      <div className="report-card__attachments">
                        {attachments.map((att, attIdx) => {
                          const safeAttachmentUrl = toSafeUrl(att.url, { allowRelativeUploads: true })
                          return (
                            <div className="report-attachment-preview" key={`${report.id}-att-${attIdx}`}>
                              {att.viewOnce ? (
                                <span className="report-action-pill is-muted">
                                  <Paperclip size={12} aria-hidden="true" />
                                  <span>{t('viewOnceHiddenPreview')}</span>
                                </span>
                              ) : safeAttachmentUrl && att.mimeType.startsWith('image/') ? (
                                <a
                                  href={safeAttachmentUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="report-attachment-thumb"
                                >
                                  <img src={safeAttachmentUrl} alt={att.fileName} loading="lazy" decoding="async" />
                                  <span>{att.fileName}</span>
                                </a>
                              ) : safeAttachmentUrl ? (
                                <a
                                  href={safeAttachmentUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="report-attachment-link"
                                >
                                  <Paperclip size={13} aria-hidden="true" />
                                  <span>{att.fileName}</span>
                                  <ExternalLink size={12} aria-hidden="true" />
                                </a>
                              ) : null}
                            </div>
                          )
                        })}
                      </div>
                    ) : null}
                  </div>

                  {contextItems.length > 0 ? (
                    <div className={`report-card__context${isContextExpanded ? ' is-open' : ''}`}>
                      <button
                        type="button"
                        className="report-card__context-toggle"
                        aria-expanded={isContextExpanded}
                        onClick={() => toggleContextExpanded(report.id)}
                      >
                        <span className="report-card__context-toggle-left">
                          <MessagesSquare size={14} aria-hidden="true" />
                          <span>{t('contextMessagesLabel')}</span>
                          <span className="report-card__context-count">
                            {t('contextMessagesCount', { count: contextItems.length })}
                          </span>
                        </span>
                        <ChevronDown size={15} className="report-card__context-chevron" aria-hidden="true" />
                      </button>

                      <div className="report-card__context-collapse" aria-hidden={!isContextExpanded}>
                        <div className="report-card__context-inner">
                          <ol className="report-card__timeline">
                            {beforeContext.map((ctx) => {
                              const formatted = formatContextItem(ctx, t)
                              const isReportedAuthor = ctx.senderName === report.reportedUser.name
                              return (
                                <li
                                  key={ctx.id}
                                  className={`report-timeline-item${isReportedAuthor ? ' is-reported-author' : ''}`}
                                >
                                  <div className="report-timeline-head">
                                    <span className="report-timeline-sender">{ctx.senderName}</span>
                                    {ctx.createdAt ? (
                                      <span className="report-timeline-time">{formatShortClock(ctx.createdAt)}</span>
                                    ) : null}
                                  </div>
                                  <div className={`report-timeline-body is-${formatted.kind}`}>
                                    {formatted.kind === 'media' ? (
                                      <span className="report-timeline-chip">
                                        {formatted.mediaKind === 'image' ? (
                                          <ImageIcon size={12} aria-hidden="true" />
                                        ) : formatted.mediaKind === 'video' ? (
                                          <Film size={12} aria-hidden="true" />
                                        ) : formatted.mediaKind === 'audio' ? (
                                          <Mic size={12} aria-hidden="true" />
                                        ) : (
                                          <FileText size={12} aria-hidden="true" />
                                        )}
                                        <span>{formatted.sublabel || formatted.label}</span>
                                      </span>
                                    ) : formatted.kind === 'system' ? (
                                      <span className="report-timeline-system">
                                        <PhoneMissed size={12} aria-hidden="true" />
                                        <span>{formatted.label}</span>
                                      </span>
                                    ) : (
                                      <span>{formatted.label}</span>
                                    )}
                                  </div>
                                </li>
                              )
                            })}

                            <li className="report-timeline-marker" aria-label={t('contextReportedMarker')}>
                              <span className="report-timeline-marker-pill">
                                <Flag size={11} aria-hidden="true" />
                                <span>{t('contextReportedMarker')}</span>
                              </span>
                            </li>

                            {afterContext.map((ctx) => {
                              const formatted = formatContextItem(ctx, t)
                              const isReportedAuthor = ctx.senderName === report.reportedUser.name
                              return (
                                <li
                                  key={ctx.id}
                                  className={`report-timeline-item${isReportedAuthor ? ' is-reported-author' : ''}`}
                                >
                                  <div className="report-timeline-head">
                                    <span className="report-timeline-sender">{ctx.senderName}</span>
                                    {ctx.createdAt ? (
                                      <span className="report-timeline-time">{formatShortClock(ctx.createdAt)}</span>
                                    ) : null}
                                  </div>
                                  <div className={`report-timeline-body is-${formatted.kind}`}>
                                    {formatted.kind === 'media' ? (
                                      <span className="report-timeline-chip">
                                        {formatted.mediaKind === 'image' ? (
                                          <ImageIcon size={12} aria-hidden="true" />
                                        ) : formatted.mediaKind === 'video' ? (
                                          <Film size={12} aria-hidden="true" />
                                        ) : formatted.mediaKind === 'audio' ? (
                                          <Mic size={12} aria-hidden="true" />
                                        ) : (
                                          <FileText size={12} aria-hidden="true" />
                                        )}
                                        <span>{formatted.sublabel || formatted.label}</span>
                                      </span>
                                    ) : formatted.kind === 'system' ? (
                                      <span className="report-timeline-system">
                                        <PhoneMissed size={12} aria-hidden="true" />
                                        <span>{formatted.label}</span>
                                      </span>
                                    ) : (
                                      <span>{formatted.label}</span>
                                    )}
                                  </div>
                                </li>
                              )
                            })}
                          </ol>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <div className="report-card__meta">
                    <span className="report-card__meta-text">
                      {t('reportedBy', {
                        reporter: report.reporter.name,
                        conversation: report.conversationName,
                      })}
                    </span>
                    {report.reviewedBy ? (
                      <span className="report-card__reviewed-meta">
                        <CheckCircle2 size={13} aria-hidden="true" />
                        <span>
                          {t('reviewedByLabel', {
                            name: report.reviewedBy.name,
                            time: report.reviewedAt ? formatReportTime(report.reviewedAt, t) : '—',
                          })}
                          {report.resolutionNote ? ` — "${report.resolutionNote}"` : ''}
                        </span>
                      </span>
                    ) : null}
                  </div>

                  <footer className="report-card__footer">
                    {report.status === 'pending' ? (
                      <label className="report-card__note-wrap">
                        <StickyNote size={14} className="report-card__note-icon" aria-hidden="true" />
                        <input
                          type="text"
                          className="report-card__note-input"
                          placeholder={t('resolutionNotePlaceholder')}
                          value={resolutionNotes[noteKey] || ''}
                          onChange={(e) => setResolutionNotes((prev) => ({ ...prev, [noteKey]: e.target.value }))}
                        />
                      </label>
                    ) : null}

                    <div className="report-card__actions">
                      <button
                        className="report-action-btn is-primary"
                        disabled={isBusy || report.status === 'reviewed'}
                        onClick={() => void handleMessageReportAction(report, 'reviewed', 'none')}
                        type="button"
                      >
                        {isBusy ? <Loader2 size={14} aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
                        <span>{t('actionReview')}</span>
                      </button>
                      <button
                        className="report-action-btn is-warning"
                        disabled={isBusy || isSelfReported}
                        onClick={() => void handleMessageReportAction(report, 'reviewed', 'warn')}
                        type="button"
                      >
                        <AlertTriangle size={14} aria-hidden="true" />
                        <span>{t('warnUserBtn')}</span>
                      </button>
                      <button
                        className="report-action-btn is-warning"
                        disabled={isBusy || isSelfReported}
                        onClick={() => void handleMessageReportAction(report, 'reviewed', 'mute')}
                        type="button"
                      >
                        <VolumeX size={14} aria-hidden="true" />
                        <span>{t('muteUserBtn')}</span>
                      </button>
                      <button
                        className="report-action-btn is-danger"
                        disabled={isBusy || report.messageDeleted}
                        onClick={() => confirmDestructiveMessageAction(report, 'delete_message')}
                        type="button"
                      >
                        <MessageSquareOff size={14} aria-hidden="true" />
                        <span>{t('deleteReportedMsgBtn')}</span>
                      </button>
                      <button
                        className="report-action-btn is-danger"
                        disabled={isBusy || isAlreadyLocked || isSelfReported}
                        onClick={() => confirmDestructiveMessageAction(report, 'lock_user')}
                        type="button"
                      >
                        <Lock size={14} aria-hidden="true" />
                        <span>{t('lockSelectedBtn')}</span>
                      </button>
                      <button
                        className="report-action-btn is-neutral"
                        disabled={isBusy || report.status === 'dismissed'}
                        onClick={() => void handleMessageReportAction(report, 'dismissed', 'none')}
                        type="button"
                      >
                        <XCircle size={14} aria-hidden="true" />
                        <span>{t('actionDismiss')}</span>
                      </button>
                    </div>
                  </footer>
                </article>
              )
            })
          )
        ) : subTab === 'users' ? (
          usrReports.length === 0 ? (
            <div className="admin-empty-row">
              {reportStatus === 'pending' ? t('noPendingReports') : t('noMatchingReports')}
            </div>
          ) : (
            usrReports.map((report) => {
              const noteKey = `usr:${report.id}`
              const isBusy = busyReportKey === noteKey
              const isSelfReported = Boolean(currentUserId && report.reportedUser.id === currentUserId)
              const isAlreadyLocked = report.reportedUser.isActive === false

              return (
                <article className={`report-card status-${report.status}`} key={report.id}>
                  <header className="report-card__header">
                    <div className="report-card__badges">
                      <span className={`report-status-badge status-${report.status}`}>
                        <span className="report-status-dot" aria-hidden="true" />
                        <span>{getReportStatusLabel(report.status, t)}</span>
                      </span>
                      <span className="report-reason-pill">
                        <Flag size={12} aria-hidden="true" />
                        <span>
                          {t('reasonCol')}: {formatUserReportReason(report.reason, t)}
                        </span>
                      </span>
                      {renderActionTakenLabel(report.actionTaken)}
                    </div>
                    <time className="report-card__time" dateTime={report.createdAt}>
                      <Clock size={13} aria-hidden="true" />
                      <span>{formatReportTime(report.createdAt, t)}</span>
                    </time>
                  </header>

                  <div className="report-card__subject">
                    <AvatarFallback
                      className="report-card__avatar"
                      name={report.reportedUser.name}
                      src={report.reportedUser.avatarUrl}
                    />
                    <div className="report-card__subject-info">
                      <div className="report-card__subject-row">
                        <button
                          type="button"
                          className="report-user-link"
                          onClick={() => onOpenUserById(report.reportedUser.id)}
                          title={t('drawerTitle')}
                        >
                          <strong>{report.reportedUser.name}</strong>
                          <ExternalLink size={13} aria-hidden="true" />
                        </button>
                        {isAlreadyLocked ? (
                          <span className="status-badge status-suspended report-card__locked-tag">
                            <Lock size={11} aria-hidden="true" />
                            <span>{t('statusSuspended')}</span>
                          </span>
                        ) : null}
                      </div>
                      <span className="report-card__email">{report.reportedUser.email}</span>
                    </div>
                  </div>

                  {report.notes ? (
                    <div className="report-card__evidence">
                      <p className="report-card__evidence-text">{report.notes}</p>
                    </div>
                  ) : null}

                  <div className="report-card__meta">
                    <span className="report-card__meta-text">
                      {t('userReportedBy', {
                        reporter: report.reporter.name,
                        email: report.reporter.email,
                      })}
                    </span>
                    {report.reviewedBy ? (
                      <span className="report-card__reviewed-meta">
                        <CheckCircle2 size={13} aria-hidden="true" />
                        <span>
                          {t('reviewedByLabel', {
                            name: report.reviewedBy.name,
                            time: report.reviewedAt ? formatReportTime(report.reviewedAt, t) : '—',
                          })}
                          {report.resolutionNote ? ` — "${report.resolutionNote}"` : ''}
                        </span>
                      </span>
                    ) : null}
                  </div>

                  <footer className="report-card__footer">
                    {report.status === 'pending' ? (
                      <label className="report-card__note-wrap">
                        <StickyNote size={14} className="report-card__note-icon" aria-hidden="true" />
                        <input
                          type="text"
                          className="report-card__note-input"
                          placeholder={t('resolutionNotePlaceholder')}
                          value={resolutionNotes[noteKey] || ''}
                          onChange={(e) => setResolutionNotes((prev) => ({ ...prev, [noteKey]: e.target.value }))}
                        />
                      </label>
                    ) : null}

                    <div className="report-card__actions">
                      <button
                        className="report-action-btn is-neutral"
                        type="button"
                        onClick={() => onOpenUserById(report.reportedUser.id)}
                      >
                        <UserCheck size={14} aria-hidden="true" />
                        <span>{t('viewProfileBtn')}</span>
                      </button>
                      <button
                        className="report-action-btn is-primary"
                        disabled={isBusy || report.status === 'reviewed'}
                        onClick={() => void handleUserReportAction(report, 'reviewed', 'none')}
                        type="button"
                      >
                        {isBusy ? <Loader2 size={14} aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
                        <span>{t('actionReview')}</span>
                      </button>
                      <button
                        className="report-action-btn is-warning"
                        disabled={isBusy || isSelfReported}
                        onClick={() => void handleUserReportAction(report, 'reviewed', 'warn')}
                        type="button"
                      >
                        <AlertTriangle size={14} aria-hidden="true" />
                        <span>{t('warnUserBtn')}</span>
                      </button>
                      <button
                        className="report-action-btn is-danger"
                        disabled={isBusy || isAlreadyLocked || isSelfReported}
                        onClick={() => confirmLockFromUserReport(report)}
                        type="button"
                      >
                        <UserX size={14} aria-hidden="true" />
                        <span>{t('lockSelectedBtn')}</span>
                      </button>
                      <button
                        className="report-action-btn is-neutral"
                        disabled={isBusy || report.status === 'dismissed'}
                        onClick={() => void handleUserReportAction(report, 'dismissed', 'none')}
                        type="button"
                      >
                        <XCircle size={14} aria-hidden="true" />
                        <span>{t('actionDismiss')}</span>
                      </button>
                    </div>
                  </footer>
                </article>
              )
            })
          )
        ) : contentReports.length === 0 ? (
          <div className="admin-empty-row">
            {reportStatus === 'pending' ? t('noPendingReports') : t('noMatchingReports')}
          </div>
        ) : (
          contentReports.map((report) => {
            const noteKey = `cnt:${report.id}`
            const isBusy = busyReportKey === noteKey
            const isSelfReported = Boolean(currentUserId && report.reportedUser.id === currentUserId)
            const isAlreadyLocked = report.reportedUser.isActive === false

            return (
              <article className={`report-card status-${report.status}`} key={report.id}>
                <header className="report-card__header">
                  <div className="report-card__badges">
                    <span className={`report-status-badge status-${report.status === 'resolved' ? 'reviewed' : report.status}`}>
                      <span className="report-status-dot" aria-hidden="true" />
                      <span>
                        {report.status === 'resolved'
                          ? t('filterResolved')
                          : getReportStatusLabel(report.status, t)}
                      </span>
                    </span>
                    <span className="report-action-pill is-muted">{report.targetType.toUpperCase()}</span>
                    <span className="report-reason-pill">
                      <Flag size={12} aria-hidden="true" />
                      <span>
                        {t('reasonCol')}: {report.reason}
                      </span>
                    </span>
                    {report.targetDeleted ? (
                      <span className="report-action-pill is-muted">{t('contentDeletedTag')}</span>
                    ) : null}
                    {renderActionTakenLabel(report.actionTaken)}
                  </div>
                  <time className="report-card__time" dateTime={report.createdAt}>
                    <Clock size={13} aria-hidden="true" />
                    <span>{formatReportTime(report.createdAt, t)}</span>
                  </time>
                </header>

                <div className="report-card__subject">
                  <AvatarFallback
                    className="report-card__avatar"
                    name={report.reportedUser.name}
                    src={report.reportedUser.avatarUrl}
                  />
                  <div className="report-card__subject-info">
                    <div className="report-card__subject-row">
                      <button
                        type="button"
                        className="report-user-link"
                        onClick={() => onOpenUserById(report.reportedUser.id)}
                        title={t('drawerTitle')}
                      >
                        <strong>{report.reportedUser.name}</strong>
                        <ExternalLink size={13} aria-hidden="true" />
                      </button>
                      {isAlreadyLocked ? (
                        <span className="status-badge status-suspended report-card__locked-tag">
                          <Lock size={11} aria-hidden="true" />
                          <span>{t('statusSuspended')}</span>
                        </span>
                      ) : null}
                    </div>
                    <span className="report-card__email">{report.reportedUser.email}</span>
                  </div>
                </div>

                {(() => {
                  const parsedPreview = parseContentPreview(report.targetType, report.targetPreview)
                  const hasEvidence =
                    parsedPreview.textLines.length > 0 ||
                    Boolean(parsedPreview.musicLabel) ||
                    Boolean(report.targetMediaUrl)
                  if (!hasEvidence) return null
                  return (
                    <div className="report-card__evidence">
                      <div className="report-card__evidence-label">
                        <FileWarning size={13} aria-hidden="true" />
                        <span>{t('reportedContentLabel')}</span>
                      </div>
                      {parsedPreview.textLines.map((line, idx) => (
                        <p key={idx} className="report-card__evidence-text">{line}</p>
                      ))}
                      {parsedPreview.musicLabel ? (
                        <div className="report-story-music-chip">
                          <Music size={12} aria-hidden="true" />
                          <span>{parsedPreview.musicLabel}</span>
                        </div>
                      ) : null}
                      {report.targetMediaUrl ? (
                        <div className="report-card__evidence-media">
                          {report.targetMediaType === 'video' ? (
                            <video
                              src={report.targetMediaUrl}
                              controls
                              preload="metadata"
                            />
                          ) : (
                            <a href={report.targetMediaUrl} target="_blank" rel="noreferrer">
                              <img
                                src={report.targetMediaUrl}
                                alt={t('reportedContentLabel')}
                                loading="lazy"
                              />
                            </a>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )
                })()}

                <div className="report-card__meta">
                  <span className="report-card__meta-text">
                    {t('userReportedBy', {
                      reporter: report.reporter.name,
                      email: report.reporter.email,
                    })}
                  </span>
                </div>

                <footer className="report-card__footer">
                  {report.status === 'pending' ? (
                    <label className="report-card__note-wrap">
                      <StickyNote size={14} className="report-card__note-icon" aria-hidden="true" />
                      <input
                        type="text"
                        className="report-card__note-input"
                        placeholder={t('resolutionNotePlaceholder')}
                        value={resolutionNotes[noteKey] || ''}
                        onChange={(e) => setResolutionNotes((prev) => ({ ...prev, [noteKey]: e.target.value }))}
                      />
                    </label>
                  ) : null}

                  <div className="report-card__actions">
                    <AdminSelect
                      value={String(contentPenaltyHours[report.id] ?? 24)}
                      icon={<Clock size={13} aria-hidden="true" />}
                      align="right"
                      disabled={isBusy}
                      className="report-duration-picker"
                      ariaLabel={t('penaltyDurationAria', { defaultValue: 'Thời hạn xử phạt' })}
                      onChange={(nextValue) =>
                        setContentPenaltyHours((prev) => ({
                          ...prev,
                          [report.id]: Number(nextValue),
                        }))
                      }
                      options={PENALTY_DURATION_OPTIONS.map((opt) => ({
                        value: opt.value,
                        label: t(opt.key, { defaultValue: opt.fallback }),
                      }))}
                    />
                    <button
                      className="report-action-btn is-warning"
                      disabled={isBusy || isSelfReported}
                      onClick={() => void handleContentReportAction(report, 'resolved', 'warn')}
                      type="button"
                    >
                      <AlertTriangle size={14} aria-hidden="true" />
                      <span>{t('warnUserBtn')}</span>
                    </button>
                    <button
                      className="report-action-btn is-warning"
                      disabled={isBusy || isSelfReported}
                      onClick={() =>
                        void handleContentReportAction(
                          report,
                          'resolved',
                          'mute',
                          contentPenaltyHours[report.id] ?? 24,
                        )
                      }
                      type="button"
                    >
                      <VolumeX size={14} aria-hidden="true" />
                      <span>
                        {t('muteUserDynamicBtn', {
                          duration: getShortDurationLabel(contentPenaltyHours[report.id] ?? 24),
                          defaultValue: `Hạn chế ${getShortDurationLabel(contentPenaltyHours[report.id] ?? 24)}`,
                        })}
                      </span>
                    </button>
                    <button
                      className="report-action-btn is-danger"
                      disabled={isBusy || isAlreadyLocked || isSelfReported}
                      onClick={() =>
                        void handleContentReportAction(
                          report,
                          'resolved',
                          'temp_ban',
                          contentPenaltyHours[report.id] ?? 72,
                        )
                      }
                      type="button"
                    >
                      <Clock size={14} aria-hidden="true" />
                      <span>
                        {t('tempBanDynamicBtn', {
                          duration: getShortDurationLabel(contentPenaltyHours[report.id] ?? 72),
                          defaultValue: `Khóa ${getShortDurationLabel(contentPenaltyHours[report.id] ?? 72)}`,
                        })}
                      </span>
                    </button>
                    <button
                      className="report-action-btn is-danger"
                      disabled={isBusy || Boolean(report.targetDeleted)}
                      onClick={() => void handleContentReportAction(report, 'resolved', 'delete_content')}
                      type="button"
                    >
                      <MessageSquareOff size={14} aria-hidden="true" />
                      <span>{t('deleteContentBtn')}</span>
                    </button>
                    <button
                      className="report-action-btn is-neutral"
                      disabled={isBusy || report.status === 'dismissed'}
                      onClick={() => void handleContentReportAction(report, 'dismissed', 'none')}
                      type="button"
                    >
                      <XCircle size={14} aria-hidden="true" />
                      <span>{t('actionDismiss')}</span>
                    </button>
                  </div>
                </footer>
              </article>
            )
          })
        )}
      </div>

      <div className="admin-pagination">
        <span>
          {isLoadingCurrent
            ? t('loadingTxt')
            : t('reportsTotalCount', { count: currentPagination.total })}
        </span>
        <div>
          <button
            disabled={isLoadingCurrent || currentPage <= 1}
            type="button"
            onClick={() => {
              setCurrentPage((p) => Math.max(1, p - 1))
              scrollToSectionTop()
            }}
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
            onClick={() => {
              setCurrentPage((p) => p + 1)
              scrollToSectionTop()
            }}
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
    </section>
  )
}
