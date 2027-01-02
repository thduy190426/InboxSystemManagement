import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Lock,
  Megaphone,
  ShieldCheck,
  Trash2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AppNotification } from '../../types'
import { normalizeAnnouncementFormat } from '../../utils/richNotification'
import {
  formatNotificationDisplay,
  formatNotificationTimestamp,
  parseReportNotificationDetails,
  type ReportResolutionActionCode,
} from '../../utils/notificationFormatters'
import { AnnouncementContentRenderer } from './AnnouncementContentRenderer'

function renderResolutionActionIcon(code: ReportResolutionActionCode) {
  switch (code) {
    case 'warn':
      return <AlertTriangle size={16} aria-hidden="true" />
    case 'mute':
      return <VolumeX size={16} aria-hidden="true" />
    case 'temp_ban':
      return <Clock size={16} aria-hidden="true" />
    case 'delete_message':
    case 'delete_content':
      return <Trash2 size={16} aria-hidden="true" />
    case 'lock_user':
      return <Lock size={16} aria-hidden="true" />
    case 'dismissed':
      return <XCircle size={16} aria-hidden="true" />
    case 'unspecified':
      return <Info size={16} aria-hidden="true" />
    default:
      return <ShieldCheck size={16} aria-hidden="true" />
  }
}

type AnnouncementPreviewModalProps = {
  notification: AppNotification | null
  language: string
  onClose: () => void
}

export function AnnouncementPreviewModal({
  notification,
  language,
  onClose,
}: AnnouncementPreviewModalProps) {
  const { t } = useTranslation('notifications')
  const [isClosing, setIsClosing] = useState(false)
  const closeTimerRef = useRef<number | null>(null)

  const handleRequestClose = useCallback(() => {
    if (isClosing) return
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReducedMotion) {
      onClose()
      return
    }
    setIsClosing(true)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setIsClosing(false)
      onClose()
    }, 150)
  }, [isClosing, onClose])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (!notification) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        handleRequestClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleRequestClose, notification])

  if (!notification || typeof document === 'undefined') {
    return null
  }

  const format = normalizeAnnouncementFormat(notification.contentFormat)
  const isRichAnnouncement = format === 'html' || format === 'markdown'
  const formatted = isRichAnnouncement ? null : formatNotificationDisplay(notification, t)
  const reportDetails = isRichAnnouncement ? null : parseReportNotificationDetails(notification, t)
  const displayTitle = formatted ? formatted.title : notification.title
  const fullContent = isRichAnnouncement
    ? notification.richBody || notification.body || ''
    : formatted?.body || notification.richBody || notification.body || ''
  const timeText = formatNotificationTimestamp(notification.createdAt, notification.time, language)

  const reportKindLabel = reportDetails
    ? reportDetails.kind === 'message'
      ? t('reportNotif.modal.kindMessage', { defaultValue: 'Báo cáo tin nhắn' })
      : reportDetails.kind === 'user'
        ? t('reportNotif.modal.kindUser', { defaultValue: 'Báo cáo người dùng' })
        : t('reportNotif.modal.kindContent', { defaultValue: 'Báo cáo nội dung' })
    : ''

  return createPortal(
    <div
      className={`ann-modal-backdrop${isClosing ? ' is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
      onClick={handleRequestClose}
    >
      <div
        className={`ann-modal-card${isClosing ? ' is-closing' : ''}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="ann-modal-header">
          <div className="ann-modal-header-left">
            <span className="ann-modal-icon" aria-hidden="true">
              {reportDetails ? <ShieldCheck size={18} /> : <Megaphone size={18} />}
            </span>
            <div className="ann-modal-heading">
              <div className="ann-modal-meta-row">
                <span className="ann-modal-kicker">
                  {t('announcementModalKicker', { defaultValue: 'Thông báo hệ thống' })}
                </span>
                {timeText ? <span className="ann-modal-time">{timeText}</span> : null}
              </div>
              <h2>{displayTitle}</h2>
            </div>
          </div>

          <button
            type="button"
            className="ann-modal-close"
            onClick={handleRequestClose}
            aria-label={t('announcementCloseBtn', { defaultValue: 'Đóng' })}
            title={t('announcementCloseBtn', { defaultValue: 'Đóng' })}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="ann-modal-body">
          {reportDetails ? (
            <div className="ann-report-detail">
              <div className="ann-report-badges">
                <span
                  className={`ann-report-status-pill ${
                    reportDetails.outcome === 'dismissed' ? 'is-dismissed' : 'is-handled'
                  }`}
                >
                  {reportDetails.outcome === 'dismissed' ? (
                    <XCircle size={13} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={13} aria-hidden="true" />
                  )}
                  <span>
                    {reportDetails.outcome === 'dismissed'
                      ? t('reportNotif.modal.statusDismissed', { defaultValue: 'Đã bác bỏ' })
                      : t('reportNotif.modal.statusHandled', { defaultValue: 'Đã xử lý' })}
                  </span>
                </span>
                <span className="ann-report-kind-pill">{reportKindLabel}</span>
              </div>

              <p className="ann-report-summary">{reportDetails.summary}</p>

              <div
                className={`ann-report-action-box is-action-${reportDetails.actionCode}`}
              >
                <span className="ann-report-action-icon">
                  {renderResolutionActionIcon(reportDetails.actionCode)}
                </span>
                <div className="ann-report-action-copy">
                  <span className="ann-report-action-label">
                    {t('reportNotif.modal.actionLabel', { defaultValue: 'Hình thức xử lý' })}
                  </span>
                  <strong className="ann-report-action-value">{reportDetails.actionLabel}</strong>
                  {reportDetails.actionCode === 'unspecified' ? (
                    <span className="ann-report-legacy-hint">
                      {t('reportNotif.modal.legacyHint', {
                        defaultValue:
                          'Thông báo này được tạo trước khi hệ thống lưu chi tiết biện pháp xử lý.',
                      })}
                    </span>
                  ) : null}
                </div>
              </div>

              {reportDetails.note ? (
                <div className="ann-report-note-box">
                  <span className="ann-report-note-label">
                    {t('reportNotif.modal.noteLabel', {
                      defaultValue: 'Ghi chú từ quản trị viên',
                    })}
                  </span>
                  <p className="ann-report-note-text">{reportDetails.note}</p>
                </div>
              ) : null}
            </div>
          ) : (
            <AnnouncementContentRenderer
              content={fullContent}
              format={format}
              title={displayTitle}
            />
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
