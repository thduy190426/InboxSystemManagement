import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Send, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export type ContentReportTargetType = 'post' | 'comment' | 'story'

const MAX_NOTES_LENGTH = 350
const MIN_OTHER_NOTES_LENGTH = 6
const EXIT_ANIMATION_MS = 150

export type ContentReportModalProps = {
  isOpen: boolean
  targetType: ContentReportTargetType
  targetPreview?: string
  onClose: () => void
  onSubmit: (reason: string) => Promise<void> | void
}

export function ContentReportModal({
  isOpen,
  targetType,
  targetPreview,
  onClose,
  onSubmit,
}: ContentReportModalProps) {
  const { t } = useTranslation('profile')
  const [reasonId, setReasonId] = useState('')
  const [notes, setNotes] = useState('')
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [shouldRender, setShouldRender] = useState(isOpen)
  const [isClosing, setIsClosing] = useState(false)
  const pressedOutsideRef = useRef(false)

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true)
      setIsClosing(false)
      setReasonId('')
      setNotes('')
      setSubmitAttempted(false)
      return
    }
    if (!shouldRender) return
    setIsClosing(true)
    const timer = window.setTimeout(() => {
      setShouldRender(false)
      setIsClosing(false)
    }, EXIT_ANIMATION_MS)
    return () => window.clearTimeout(timer)
  }, [isOpen, shouldRender])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape' && !isSubmitting) {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isOpen, isSubmitting, onClose])

  if (!shouldRender) return null

  const title =
    targetType === 'story'
      ? t('contentReport.storyTitle', { defaultValue: 'Báo cáo tin (Story)' })
      : targetType === 'comment'
        ? t('contentReport.commentTitle', { defaultValue: 'Báo cáo bình luận' })
        : t('contentReport.postTitle', { defaultValue: 'Báo cáo bài viết' })

  const subtitle =
    targetType === 'story'
      ? t('contentReport.storySubtitle', {
          defaultValue: 'Báo cáo của bạn sẽ được gửi tới quản trị viên để xem xét tin này.',
        })
      : targetType === 'comment'
        ? t('contentReport.commentSubtitle', {
            defaultValue: 'Báo cáo của bạn sẽ được gửi tới quản trị viên để xem xét bình luận này.',
          })
        : t('contentReport.postSubtitle', {
            defaultValue: 'Báo cáo của bạn sẽ được gửi tới quản trị viên để xem xét bài viết này.',
          })

  const reasons = [
    {
      id: 'spam',
      label: t('contentReport.reasons.spam', {
        defaultValue: 'Nội dung rác, quảng cáo hoặc gây hiểu lầm',
      }),
    },
    {
      id: 'harassment',
      label: t('contentReport.reasons.harassment', {
        defaultValue: 'Quấy rối, xúc phạm hoặc bắt nạt',
      }),
    },
    {
      id: 'inappropriate',
      label: t('contentReport.reasons.inappropriate', {
        defaultValue: 'Nội dung nhạy cảm, bạo lực hoặc không phù hợp',
      }),
    },
    {
      id: 'misinformation',
      label: t('contentReport.reasons.misinformation', {
        defaultValue: 'Thông tin sai sự thật hoặc lừa đảo',
      }),
    },
    {
      id: 'other',
      label: t('contentReport.reasons.other', { defaultValue: 'Lý do khác' }),
    },
  ]

  const selectedReasonObj = reasons.find((item) => item.id === reasonId)
  const isOther = reasonId === 'other'
  const trimmedNotes = notes.trim()
  const reasonError = !selectedReasonObj
    ? t('contentReport.reasonRequired', { defaultValue: 'Vui lòng chọn lý do báo cáo' })
    : ''
  const notesError =
    isOther && trimmedNotes.length < MIN_OTHER_NOTES_LENGTH
      ? t('contentReport.notesMinError', {
          defaultValue: 'Vui lòng mô tả chi tiết tối thiểu 6 ký tự',
        })
      : ''

  const canSubmit = !isSubmitting && !reasonError && !notesError

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setSubmitAttempted(true)
    if (!canSubmit || !selectedReasonObj) return
    const finalReason = trimmedNotes
      ? `${selectedReasonObj.label}: ${trimmedNotes}`.slice(0, 480)
      : selectedReasonObj.label

    setIsSubmitting(true)
    try {
      await onSubmit(finalReason)
      onClose()
    } finally {
      setIsSubmitting(false)
    }
  }

  const previewText = targetPreview?.trim()
    ? targetPreview.trim().slice(0, 120) + (targetPreview.trim().length > 120 ? '…' : '')
    : ''

  const modalNode = (
    <div
      className={`profile-modal-backdrop${isClosing ? ' is-exiting' : ''}`}
      onPointerDown={(event) => {
        event.stopPropagation()
        pressedOutsideRef.current = event.target === event.currentTarget
      }}
      onPointerUp={(event) => {
        event.stopPropagation()
        const shouldClose =
          pressedOutsideRef.current && event.target === event.currentTarget && !isSubmitting
        pressedOutsideRef.current = false
        if (shouldClose) onClose()
      }}
      onClick={(event) => event.stopPropagation()}
      role="presentation"
      style={{ zIndex: 10050 }}
    >
      <div
        aria-labelledby="content-report-modal-title"
        aria-modal="true"
        className="profile-modal-card report-modal-card"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="profile-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div className="report-modal-icon-badge">
              <AlertTriangle size={18} />
            </div>
            <h3 className="profile-modal-title" id="content-report-modal-title">
              {title}
            </h3>
          </div>
          <button
            aria-label={t('close', { defaultValue: 'Đóng' })}
            className="profile-btn profile-btn--ghost post-header-action-btn"
            data-modal-close="true"
            disabled={isSubmitting}
            onClick={onClose}
            type="button"
          >
            <X size={18} />
          </button>
        </div>

        <form noValidate onSubmit={handleSubmit}>
          <div className="profile-modal-body">
            <p className="report-modal-desc">
              {subtitle}{' '}
              <a
                href="/guidelines"
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--primary, #14b8a6)', fontWeight: 600 }}
              >
                {t('contentReport.guidelinesLink', { defaultValue: 'Xem Tiêu chuẩn cộng đồng' })}
              </a>
            </p>
            {previewText ? (
              <blockquote
                style={{
                  margin: '0 0 12px',
                  padding: '8px 12px',
                  borderRadius: '10px',
                  borderLeft: '3px solid var(--primary, #14b8a6)',
                  background: 'var(--bg-soft, rgba(148,163,184,0.1))',
                  fontSize: '0.84rem',
                  color: 'var(--text-secondary)',
                  wordBreak: 'break-word',
                }}
              >
                “{previewText}”
              </blockquote>
            ) : null}

            <div
              className="report-reasons-list"
              role="radiogroup"
              aria-label={t('reportReasonLabel', { defaultValue: 'Lý do báo cáo' })}
            >
              <label className="report-label">
                {t('reportReasonLabel', { defaultValue: 'Lý do báo cáo' })}
                <span className="report-required-mark" aria-hidden="true"> *</span>
              </label>
              {reasons.map((item) => (
                <label
                  className={`report-reason-item${reasonId === item.id ? ' is-selected' : ''}`}
                  key={item.id}
                >
                  <input
                    checked={reasonId === item.id}
                    name="contentReportReason"
                    onChange={() => setReasonId(item.id)}
                    type="radio"
                    value={item.id}
                  />
                  <span>{item.label}</span>
                </label>
              ))}
              {submitAttempted && reasonError ? (
                <p className="report-field-error" role="alert">
                  {reasonError}
                </p>
              ) : null}
            </div>

            <div className="report-notes-group">
              <div className="report-notes-meta">
                <label className="report-label" htmlFor="content-report-notes">
                  {isOther
                    ? t('reportNotesRequiredLabel', { defaultValue: 'Chi tiết bổ sung (bắt buộc)' })
                    : t('reportNotesLabel', { defaultValue: 'Chi tiết bổ sung (tùy chọn)' })}
                  {isOther ? <span className="report-required-mark" aria-hidden="true"> *</span> : null}
                </label>
                <span className="report-char-count">
                  {notes.length}/{MAX_NOTES_LENGTH}
                </span>
              </div>
              <textarea
                aria-invalid={Boolean(submitAttempted && notesError)}
                className={`composer-textarea${submitAttempted && notesError ? ' is-invalid' : ''}`}
                id="content-report-notes"
                maxLength={MAX_NOTES_LENGTH}
                onChange={(event) => setNotes(event.target.value)}
                placeholder={t('reportNotesPlaceholder', {
                  defaultValue: 'Mô tả thêm chi tiết vi phạm',
                })}
                rows={3}
                style={{ width: '100%', marginTop: '4px' }}
                value={notes}
              />
              {submitAttempted && notesError ? (
                <p className="report-field-error" role="alert">
                  {notesError}
                </p>
              ) : null}
            </div>
          </div>

          <div className="profile-modal-footer">
            <button
              className="profile-btn report-modal-cancel-btn"
              disabled={isSubmitting}
              onClick={onClose}
              type="button"
            >
              <X size={15} />
              <span>{t('cancel', { defaultValue: 'Hủy' })}</span>
            </button>
            <button
              className="profile-btn profile-btn--danger"
              data-modal-confirm="true"
              disabled={isSubmitting}
              type="submit"
            >
              <Send size={14} />
              <span>
                {isSubmitting
                  ? t('submitting', { defaultValue: 'Đang gửi' })
                  : t('reportSubmit', { defaultValue: 'Gửi báo cáo' })}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )

  if (typeof document === 'undefined') return modalNode
  return createPortal(modalNode, document.body)
}
