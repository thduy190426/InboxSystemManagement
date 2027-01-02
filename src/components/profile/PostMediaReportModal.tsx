import { useState } from 'react'
import { Flag, Loader2, X } from 'lucide-react'
import type { TFunction } from 'i18next'
import { timelineApi } from '../../services/api/timelineApi'

type PostMediaReportModalProps = {
  isOpen: boolean
  postId: string
  mediaId: number
  isVideo?: boolean
  onClose: () => void
  onReported: (message: string) => void
  onError: (message: string) => void
  t: TFunction<'profile'>
}

export function PostMediaReportModal({
  isOpen,
  postId,
  mediaId,
  isVideo = false,
  onClose,
  onReported,
  onError,
  t,
}: PostMediaReportModalProps) {
  const presetReasons = [
    t('mediaViewer.reportReasonSpam', { defaultValue: 'Nội dung rác hoặc gây hiểu lầm' }),
    isVideo
      ? t('mediaViewer.reportVideoReasonInappropriate', {
          defaultValue: 'Video nhạy cảm hoặc không phù hợp',
        })
      : t('mediaViewer.reportReasonInappropriate', {
          defaultValue: 'Hình ảnh nhạy cảm hoặc không phù hợp',
        }),
    t('mediaViewer.reportReasonHarassment', { defaultValue: 'Quấy rối hoặc xúc phạm' }),
    t('mediaViewer.reportReasonCopyright', { defaultValue: 'Vi phạm bản quyền hoặc quyền riêng tư' }),
  ]

  const [selectedReason, setSelectedReason] = useState(presetReasons[0])
  const [details, setDetails] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  if (!isOpen) return null

  const titleText = isVideo
    ? t('mediaViewer.reportVideoTitle', { defaultValue: 'Báo cáo video' })
    : t('mediaViewer.reportTitle', { defaultValue: 'Báo cáo hình ảnh' })

  const handleSubmit = async () => {
    const trimmedDetails = details.trim()
    const finalReason = trimmedDetails
      ? `${selectedReason}: ${trimmedDetails}`.slice(0, 450)
      : selectedReason
    setIsSubmitting(true)
    try {
      const res = await timelineApi.reportPostMedia(postId, mediaId, finalReason)
      onReported(
        res.message ||
          (isVideo
            ? t('mediaViewer.videoReportSent', { defaultValue: 'Đã gửi báo cáo video' })
            : t('mediaViewer.reportSent', { defaultValue: 'Đã gửi báo cáo hình ảnh' })),
      )
      setDetails('')
      onClose()
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : isVideo
            ? t('mediaViewer.videoReportFailed', { defaultValue: 'Không thể gửi báo cáo video' })
            : t('mediaViewer.reportFailed', { defaultValue: 'Không thể gửi báo cáo hình ảnh' }),
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div
      className="pmv-report-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose()
      }}
    >
      <div
        className="pmv-report-card"
        role="dialog"
        aria-modal="true"
        aria-label={titleText}
      >
        <div className="pmv-report-head">
          <h3>
            <Flag size={16} aria-hidden="true" />
            <span>{titleText}</span>
          </h3>
          <button
            type="button"
            className="pmv-secondary-btn"
            data-modal-close="true"
            style={{ padding: '4px 6px', border: 'none' }}
            disabled={isSubmitting}
            onClick={onClose}
            aria-label={t('lightboxClose', { defaultValue: 'Đóng' })}
          >
            <X size={18} />
          </button>
        </div>

        <div className="pmv-report-body">
          <div className="pmv-report-reasons">
            {presetReasons.map((reason) => (
              <button
                key={reason}
                type="button"
                className={`pmv-report-chip${selectedReason === reason ? ' is-selected' : ''}`}
                onClick={() => setSelectedReason(reason)}
              >
                {reason}
              </button>
            ))}
          </div>

          <textarea
            className="pmv-report-textarea"
            maxLength={350}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder={t('mediaViewer.reportNotePlaceholder', {
              defaultValue: 'Mô tả thêm chi tiết (không bắt buộc)',
            })}
          />
        </div>

        <div className="pmv-report-footer">
          <button
            type="button"
            className="pmv-secondary-btn"
            disabled={isSubmitting}
            onClick={onClose}
          >
            {t('cancel', { defaultValue: 'Hủy' })}
          </button>
          <button
            type="button"
            className="pmv-primary-btn"
            data-modal-confirm="true"
            disabled={isSubmitting}
            onClick={() => void handleSubmit()}
          >
            {isSubmitting ? <Loader2 size={15} className="animate-spin" /> : <Flag size={14} />}
            <span>{t('mediaViewer.reportSubmit', { defaultValue: 'Gửi báo cáo' })}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
