import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, CheckCircle2, Flag, Loader2, MessageSquareWarning, PhoneCall, Send, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Message } from '../../types'
import { useFocusTrap } from '../../hooks/ui/useFocusTrap'
import { isCallSystemText } from '../../utils/callFormatters'
import {
  MESSAGE_REPORT_CUSTOM_MAX_LENGTH,
  MESSAGE_REPORT_CUSTOM_MIN_LENGTH,
  MESSAGE_REPORT_PRESET_DETAILS_MAX_LENGTH,
  MESSAGE_REPORT_REASON_CODES,
  validateMessageReport,
  type MessageReportPayload,
  type MessageReportReasonCode,
} from '../../utils/messageReportValidation'

const EXIT_ANIMATION_MS = 150

export type ReportMessageModalProps = {
  message: Message | null
  messagePreview: string
  senderLabel: string
  onClose: () => void
  onSubmit: (messageId: string, payload: MessageReportPayload) => Promise<void> | void
}

export function ReportMessageModal({
  message,
  messagePreview,
  senderLabel,
  onClose,
  onSubmit,
}: ReportMessageModalProps) {
  const { t } = useTranslation('panels')
  const fieldId = useId()
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const isOpen = Boolean(message)

  const [renderedMessage, setRenderedMessage] = useState<Message | null>(message)
  const [isClosing, setIsClosing] = useState(false)
  const [reasonCode, setReasonCode] = useState<MessageReportReasonCode | ''>('')
  const [customReason, setCustomReason] = useState('')
  const [customDirty, setCustomDirty] = useState(false)
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    if (message) {
      setRenderedMessage(message)
      setIsClosing(false)
      setReasonCode('')
      setCustomReason('')
      setCustomDirty(false)
      setSubmitAttempted(false)
      setIsSubmitting(false)
      return
    }
    if (!renderedMessage) return
    setIsClosing(true)
    const timer = window.setTimeout(() => {
      setRenderedMessage(null)
      setIsClosing(false)
    }, EXIT_ANIMATION_MS)
    return () => window.clearTimeout(timer)
  }, [message, renderedMessage])

  useFocusTrap(dialogRef, Boolean(isOpen && renderedMessage), {
    onEscape: () => {
      if (!isSubmitting) onClose()
    },
  })

  const validation = useMemo(
    () => validateMessageReport(reasonCode, customReason),
    [reasonCode, customReason],
  )

  if (!renderedMessage) return null

  const isCallMessage = renderedMessage.author === 'system' && isCallSystemText(renderedMessage.text)
  const alreadyReported = Boolean(renderedMessage.reportedByMe)
  const isOtherReason = reasonCode === 'other'
  const maxTextLength = isOtherReason
    ? MESSAGE_REPORT_CUSTOM_MAX_LENGTH
    : MESSAGE_REPORT_PRESET_DETAILS_MAX_LENGTH

  const reasonOptions: Array<{ id: MessageReportReasonCode; label: string }> = [
    {
      id: 'spam',
      label: t('reportMsgReasons.spam', {
        defaultValue: 'Spam hoặc quảng cáo rác',
      }),
    },
    {
      id: 'harassment',
      label: t('reportMsgReasons.harassment', {
        defaultValue: 'Quấy rối, bắt nạt hoặc đe dọa',
      }),
    },
    {
      id: 'scam',
      label: t('reportMsgReasons.scam', {
        defaultValue: 'Lừa đảo hoặc liên kết độc hại',
      }),
    },
    {
      id: 'hate_speech',
      label: t('reportMsgReasons.hate_speech', {
        defaultValue: 'Ngôn từ thù ghét hoặc xúc phạm',
      }),
    },
    {
      id: 'inappropriate',
      label: t('reportMsgReasons.inappropriate', {
        defaultValue: 'Nội dung nhạy cảm hoặc không phù hợp',
      }),
    },
    {
      id: 'misinformation',
      label: t('reportMsgReasons.misinformation', {
        defaultValue: 'Thông tin sai lệch hoặc giả mạo',
      }),
    },
    {
      id: 'other',
      label: t('reportMsgReasons.other', {
        defaultValue: 'Lý do khác (tự nhập)',
      }),
    },
  ]

  // Keep option list strictly aligned with validator constants
  const orderedOptions = MESSAGE_REPORT_REASON_CODES.map(
    (code) => reasonOptions.find((item) => item.id === code)!,
  )

  const reasonErrorText =
    submitAttempted && validation.reasonError
      ? t('reportMsgReasonRequired', {
          defaultValue: 'Vui lòng chọn một lý do báo cáo tin nhắn',
        })
      : null

  const getCustomErrorText = (): string | null => {
    if (!validation.customReasonError) return null
    const shouldShow =
      submitAttempted ||
      (customDirty && !(isOtherReason && validation.customReasonError === 'required' && customReason.length === 0))
    if (!shouldShow) return null

    switch (validation.customReasonError) {
      case 'required':
        return t('reportMsgCustomRequired', {
          defaultValue: 'Vui lòng nhập lý do báo cáo cụ thể',
        })
      case 'too_short':
        return t('reportMsgCustomMinErr', {
          min: MESSAGE_REPORT_CUSTOM_MIN_LENGTH,
          defaultValue: `Vui lòng mô tả lý do cụ thể tối thiểu ${MESSAGE_REPORT_CUSTOM_MIN_LENGTH} ký tự`,
        })
      case 'too_long':
        return isOtherReason
          ? t('reportMsgCustomMaxErr', {
              max: MESSAGE_REPORT_CUSTOM_MAX_LENGTH,
              defaultValue: `Lý do báo cáo tối đa ${MESSAGE_REPORT_CUSTOM_MAX_LENGTH} ký tự`,
            })
          : t('reportMsgDetailsMaxErr', {
              max: MESSAGE_REPORT_PRESET_DETAILS_MAX_LENGTH,
              defaultValue: `Chi tiết bổ sung tối đa ${MESSAGE_REPORT_PRESET_DETAILS_MAX_LENGTH} ký tự`,
            })
      case 'invalid_chars':
        return t('reportMsgCustomInvalidErr', {
          defaultValue: 'Lý do báo cáo phải chứa chữ cái hoặc chữ số hợp lệ',
        })
      default:
        return null
    }
  }

  const customErrorText = getCustomErrorText()
  const canSubmit = !isSubmitting && !alreadyReported && validation.isValid

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setSubmitAttempted(true)
    if (!canSubmit || !reasonCode) return

    setIsSubmitting(true)
    try {
      await onSubmit(renderedMessage.id, {
        reasonCode,
        ...(validation.normalizedCustomReason
          ? { customReason: validation.normalizedCustomReason }
          : {}),
      })
      onClose()
    } catch {
      // Keep modal open on retryable failure so user can review error toast
    } finally {
      setIsSubmitting(false)
    }
  }

  const trimmedPreview = (messagePreview || '').trim()
  const displayPreview =
    trimmedPreview.length > 140 ? `${trimmedPreview.slice(0, 140)}…` : trimmedPreview

  const modalNode = (
    <div
      className={`profile-modal-backdrop${isClosing ? ' is-exiting' : ''}`}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
          onClose()
        }
      }}
    >
      <div
        ref={dialogRef}
        className="profile-modal-card report-modal-card report-message-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${fieldId}-title`}
      >
        <div className="profile-modal-header">
          <div className="report-message-modal-title-wrap">
            <div className="report-modal-icon-badge" aria-hidden="true">
              <Flag size={17} />
            </div>
            <div>
              <h3 className="profile-modal-title" id={`${fieldId}-title`}>
                {isCallMessage
                  ? t('reportCallModalTitle', { defaultValue: 'Báo cáo cuộc gọi' })
                  : t('reportMsgModalTitle', { defaultValue: 'Báo cáo tin nhắn' })}
              </h3>
              <p className="report-message-modal-subtitle">
                {isCallMessage
                  ? t('reportCallModalSubtitle', {
                      defaultValue: 'Mỗi cuộc gọi chỉ được báo cáo một lần duy nhất tới quản trị viên.',
                    })
                  : t('reportMsgModalSubtitle', {
                      defaultValue: 'Mỗi tin nhắn chỉ được báo cáo một lần duy nhất tới quản trị viên.',
                    })}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="profile-btn profile-btn--ghost"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label={t('closeModal', { defaultValue: 'Đóng' })}
            style={{ padding: '6px' }}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form noValidate onSubmit={handleSubmit}>
          <div className="profile-modal-body">
            <div className="report-message-preview-box">
              <div className="report-message-preview-head">
                {isCallMessage ? (
                  <PhoneCall size={14} aria-hidden="true" />
                ) : (
                  <MessageSquareWarning size={14} aria-hidden="true" />
                )}
                <span>{senderLabel || t('defaultReaderName', { defaultValue: 'Người dùng' })}</span>
              </div>
              <p className="report-message-preview-text">
                {displayPreview || t('reportMsgAttachmentFallback', { defaultValue: '[Tệp đính kèm / Nội dung tin nhắn]' })}
              </p>
            </div>

            {alreadyReported ? (
              <div className="report-already-alert" role="status">
                <CheckCircle2 size={18} aria-hidden="true" />
                <span>
                  {isCallMessage
                    ? t('reportCallAlreadyReported', {
                        defaultValue: 'Bạn đã báo cáo cuộc gọi này trước đó',
                      })
                    : t('reportMsgAlreadyReported', {
                        defaultValue: 'Bạn đã báo cáo tin nhắn này trước đó',
                      })}
                </span>
              </div>
            ) : (
              <>
                <div
                  className="report-reasons-list"
                  role="radiogroup"
                  aria-label={t('reportMsgReasonLabel', { defaultValue: 'Chọn lý do báo cáo' })}
                  aria-describedby={reasonErrorText ? `${fieldId}-reason-err` : undefined}
                >
                  <label className="report-label">
                    {t('reportMsgReasonLabel', { defaultValue: 'Chọn lý do báo cáo' })}
                    <span className="report-required-mark" aria-hidden="true"> *</span>
                  </label>
                  {orderedOptions.map((option) => (
                    <label
                      key={option.id}
                      className={`report-reason-item${reasonCode === option.id ? ' is-selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name={`${fieldId}-reason`}
                        value={option.id}
                        checked={reasonCode === option.id}
                        disabled={isSubmitting}
                        onChange={() => {
                          setReasonCode(option.id)
                          if (option.id !== 'other' && customReason.length > MESSAGE_REPORT_PRESET_DETAILS_MAX_LENGTH) {
                            setCustomDirty(true)
                          }
                        }}
                      />
                      <span>{option.label}</span>
                    </label>
                  ))}
                  {reasonErrorText ? (
                    <p id={`${fieldId}-reason-err`} className="report-field-error" role="alert">
                      <AlertTriangle size={13} aria-hidden="true" />
                      <span>{reasonErrorText}</span>
                    </p>
                  ) : null}
                </div>

                <div className="report-notes-group">
                  <div className="report-notes-meta">
                    <label className="report-label" htmlFor={`${fieldId}-custom`}>
                      {isOtherReason
                        ? t('reportMsgCustomRequiredLabel', {
                            defaultValue: 'Nhập lý do cụ thể (bắt buộc)',
                          })
                        : t('reportMsgCustomOptionalLabel', {
                            defaultValue: 'Chi tiết bổ sung (tùy chọn)',
                          })}
                      {isOtherReason ? (
                        <span className="report-required-mark" aria-hidden="true"> *</span>
                      ) : null}
                    </label>
                    <span
                      className={`report-char-count${validation.normalizedCustomReason.length > maxTextLength ? ' is-over' : ''}`}
                    >
                      {validation.normalizedCustomReason.length}/{maxTextLength}
                    </span>
                  </div>
                  <textarea
                    id={`${fieldId}-custom`}
                    className={`composer-textarea report-message-textarea${customErrorText ? ' is-invalid' : ''}`}
                    rows={3}
                    maxLength={maxTextLength}
                    disabled={isSubmitting}
                    required={isOtherReason}
                    aria-invalid={Boolean(customErrorText)}
                    aria-describedby={customErrorText ? `${fieldId}-custom-err` : undefined}
                    value={customReason}
                    onChange={(event) => {
                      const next = event.target.value
                      setCustomReason(next)
                      setCustomDirty(next.length > 0)
                    }}
                    placeholder={
                      isOtherReason
                        ? t('reportMsgCustomPlaceholder', {
                            min: MESSAGE_REPORT_CUSTOM_MIN_LENGTH,
                            defaultValue: `Mô tả rõ lý do vi phạm (tối thiểu ${MESSAGE_REPORT_CUSTOM_MIN_LENGTH} ký tự)`,
                          })
                        : t('reportMsgDetailsPlaceholder', {
                            defaultValue: 'Thêm thông tin giúp quản trị viên xem xét nhanh hơn',
                          })
                    }
                  />
                  {customErrorText ? (
                    <p id={`${fieldId}-custom-err`} className="report-field-error" role="alert">
                      <AlertTriangle size={13} aria-hidden="true" />
                      <span>{customErrorText}</span>
                    </p>
                  ) : null}
                </div>
              </>
            )}
          </div>

          <div className="profile-modal-footer">
            <button
              type="button"
              className="profile-btn report-modal-cancel-btn"
              disabled={isSubmitting}
              onClick={onClose}
            >
              <X size={15} aria-hidden="true" />
              <span>{t('cancelBtn', { defaultValue: 'Hủy' })}</span>
            </button>
            {!alreadyReported ? (
              <button
                type="submit"
                className={`profile-btn profile-btn--danger report-message-submit-btn${canSubmit ? ' is-ready' : ''}`}
                data-modal-confirm="true"
                disabled={!canSubmit}
              >
                {isSubmitting ? (
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Send size={14} aria-hidden="true" />
                )}
                <span>
                  {isSubmitting
                    ? t('reportMsgSubmitting', { defaultValue: 'Đang gửi' })
                    : t('reportMsgConfirmBtn', { defaultValue: 'Gửi báo cáo' })}
                </span>
              </button>
            ) : null}
          </div>
        </form>
      </div>
    </div>
  )

  if (typeof document === 'undefined') return modalNode
  return createPortal(modalNode, document.body)
}
