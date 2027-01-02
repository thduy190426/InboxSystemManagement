import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, AlertTriangle, Send, ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AuthUser } from '../../services/api/authApi'
import type { ContactUser } from '../../types'

const VALID_REASON_IDS = new Set([
  'spam',
  'harassment',
  'impersonation',
  'inappropriate',
  'other',
])
const MAX_NOTES_LENGTH = 500
const MIN_OTHER_NOTES_LENGTH = 10
const EXIT_ANIMATION_MS = 150

export type ReportTargetUser = {
  id: string
  fullName: string
  displayName?: string | null
  role?: string | null
}

export type ReportUserModalProps = {
  targetUser: AuthUser | ContactUser | ReportTargetUser
  isOpen: boolean
  onClose: () => void
  onSubmit: (reason: string, notes: string) => Promise<void> | void
}

export function ReportUserModal({
  targetUser,
  isOpen,
  onClose,
  onSubmit,
}: ReportUserModalProps) {
  const { t } = useTranslation('profile')
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [notesTouched, setNotesTouched] = useState(false)
  const [reasonTouched, setReasonTouched] = useState(false)
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [shouldRender, setShouldRender] = useState(isOpen)
  const [isClosing, setIsClosing] = useState(false)

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true)
      setIsClosing(false)
      setReason('')
      setNotes('')
      setNotesTouched(false)
      setReasonTouched(false)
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
    setReason('')
    setNotes('')
    setNotesTouched(false)
    setReasonTouched(false)
    setSubmitAttempted(false)
  }, [isOpen, targetUser.id])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isSubmitting, onClose])

  if (!shouldRender) return null

  const targetRole = 'role' in targetUser ? String(targetUser.role || '').toLowerCase() : ''
  const isProtectedAdmin = targetRole === 'owner' || targetRole === 'admin'

  const targetName =
    ('displayName' in targetUser && targetUser.displayName) ||
    targetUser.fullName ||
    t('defaultUser')

  const reasons = [
    {
      id: 'spam',
      label: t('reportReasons.spam', {
        defaultValue: 'Nội dung rác hoặc tin nhắn quảng cáo (Spam)',
      }),
    },
    {
      id: 'harassment',
      label: t('reportReasons.harassment', {
        defaultValue: 'Quấy rối hoặc đe dọa',
      }),
    },
    {
      id: 'impersonation',
      label: t('reportReasons.impersonation', {
        defaultValue: 'Giả mạo danh tính người khác',
      }),
    },
    {
      id: 'inappropriate',
      label: t('reportReasons.inappropriate', {
        defaultValue: 'Nội dung không phù hợp hoặc nhạy cảm',
      }),
    },
    {
      id: 'other',
      label: t('reportReasons.other', {
        defaultValue: 'Lý do khác',
      }),
    },
  ]

  const trimmedNotes = notes.trim()
  const isReasonValid = VALID_REASON_IDS.has(reason)
  const isOtherReason = reason === 'other'
  const notesError =
    notes.length > MAX_NOTES_LENGTH
      ? t('reportNotesTooLong', {
          defaultValue: 'Chi tiết bổ sung không được vượt quá 500 ký tự.',
        })
      : isOtherReason && trimmedNotes.length < MIN_OTHER_NOTES_LENGTH
        ? t('reportNotesTooShort', {
            defaultValue: 'Vui lòng mô tả ít nhất 10 ký tự khi chọn lý do khác.',
          })
        : ''
  const reasonError = !isReasonValid
    ? t('reportReasonRequired', {
        defaultValue: 'Vui lòng chọn một lý do báo cáo.',
      })
    : ''
  const isNotesValid = !notesError
  const canSubmit = !isSubmitting && !isProtectedAdmin && isReasonValid && isNotesValid

  const showReasonError = Boolean(reasonError && (reasonTouched || submitAttempted))
  const showNotesError = Boolean(notesError && (notesTouched || submitAttempted || isOtherReason && notes.length > 0))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitAttempted(true)
    if (!canSubmit) return
    setIsSubmitting(true)
    try {
      await onSubmit(reason, trimmedNotes)
      onClose()
    } catch {
      // Keep modal open on failure so user can see error toast and retry
    } finally {
      setIsSubmitting(false)
    }
  }

  const modalNode = (
    <div
      aria-labelledby="report-user-modal-title"
      aria-modal="true"
      className={`profile-modal-backdrop${isClosing ? ' is-exiting' : ''}`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onClose()
        }
      }}
      role="dialog"
    >
      <div className="profile-modal-card report-modal-card">
        <div className="profile-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div className="report-modal-icon-badge">
              <AlertTriangle size={18} />
            </div>
            <h3 className="profile-modal-title" id="report-user-modal-title">
              {t('reportTitle', { defaultValue: 'Báo cáo tài khoản' })}
            </h3>
          </div>
          <button
            aria-label={t('close', { defaultValue: 'Đóng' })}
            className="profile-btn profile-btn--ghost"
            disabled={isSubmitting}
            onClick={onClose}
            style={{ padding: '6px' }}
            type="button"
          >
            <X size={18} />
          </button>
        </div>

        <form noValidate onSubmit={handleSubmit}>
          <div className="profile-modal-body">
            {isProtectedAdmin ? (
              <div className="report-protected-alert" role="alert">
                <ShieldAlert size={18} />
                <span>
                  {t('reportAdminProtected', {
                    defaultValue:
                      'Không thể báo cáo tài khoản quản trị viên cao nhất của hệ thống.',
                  })}
                </span>
              </div>
            ) : (
              <>
                <p className="report-modal-desc">
                  {t('reportSubtitle', {
                    defaultValue:
                      'Báo cáo của bạn sẽ được gửi tới ban quản trị để xem xét tài khoản',
                  })}{' '}
                  <strong>{targetName}</strong>.
                </p>

                <div className="report-reasons-list" role="radiogroup" aria-label={t('reportReasonLabel', { defaultValue: 'Lý do báo cáo' })}>
                  <label className="report-label">
                    {t('reportReasonLabel', { defaultValue: 'Lý do báo cáo' })}
                    <span className="report-required-mark" aria-hidden="true"> *</span>
                  </label>
                  {reasons.map((r) => (
                    <label
                      className={`report-reason-item${reason === r.id ? ' is-selected' : ''}`}
                      key={r.id}
                    >
                      <input
                        checked={reason === r.id}
                        name="reportReason"
                        onChange={() => {
                          setReason(r.id)
                          setReasonTouched(true)
                        }}
                        type="radio"
                        value={r.id}
                      />
                      <span>{r.label}</span>
                    </label>
                  ))}
                  {showReasonError && (
                    <p className="report-field-error" role="alert">
                      {reasonError}
                    </p>
                  )}
                </div>

                <div className="report-notes-group">
                  <div className="report-notes-meta">
                    <label className="report-label" htmlFor="report-user-notes">
                      {isOtherReason
                        ? t('reportNotesRequiredLabel', {
                            defaultValue: 'Chi tiết bổ sung (bắt buộc)',
                          })
                        : t('reportNotesLabel', {
                            defaultValue: 'Chi tiết bổ sung (tùy chọn)',
                          })}
                      {isOtherReason && (
                        <span className="report-required-mark" aria-hidden="true"> *</span>
                      )}
                    </label>
                    <span
                      className={`report-char-count${notes.length > MAX_NOTES_LENGTH ? ' is-over' : ''}`}
                    >
                      {notes.length}/{MAX_NOTES_LENGTH}
                    </span>
                  </div>
                  <textarea
                    aria-invalid={showNotesError}
                    className={`composer-textarea${showNotesError ? ' is-invalid' : ''}`}
                    id="report-user-notes"
                    maxLength={MAX_NOTES_LENGTH}
                    onBlur={() => setNotesTouched(true)}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={
                      isOtherReason
                        ? t('reportOtherPlaceholder', {
                            defaultValue: 'Mô tả rõ hành vi vi phạm (tối thiểu 10 ký tự)',
                          })
                        : t('reportNotesPlaceholder', {
                            defaultValue: 'Mô tả thêm chi tiết vi phạm',
                          })
                    }
                    required={isOtherReason}
                    rows={3}
                    style={{ width: '100%', marginTop: '4px' }}
                    value={notes}
                  />
                  {showNotesError && (
                    <p className="report-field-error" role="alert">
                      {notesError}
                    </p>
                  )}
                </div>
              </>
            )}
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
              disabled={!canSubmit}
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
