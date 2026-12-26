import { AlertTriangle, Check, CheckCircle2, Loader2, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFocusTrap } from '../../hooks/ui/useFocusTrap'

export type ConfirmDialogTone = 'default' | 'danger'

export type ConfirmDialogState = {
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: ConfirmDialogTone
  onConfirm: () => Promise<void> | void
}

type ConfirmDialogProps = {
  dialog: ConfirmDialogState | null
  isWorking?: boolean
  onCancel: () => void
  onConfirm: () => void
}

const EXIT_DURATION_MS = 200

export function ConfirmDialog({
  dialog,
  isWorking = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const { t } = useTranslation()
  const [visibleDialog, setVisibleDialog] = useState(dialog)
  const [isExiting, setIsExiting] = useState(false)
  const dialogRef = useRef<HTMLElement | null>(null)
  const visibleDialogRef = useRef<ConfirmDialogState | null>(dialog)
  visibleDialogRef.current = visibleDialog

  useFocusTrap(dialogRef, Boolean(visibleDialog) && !isExiting, {
    onEscape: () => {
      if (!isWorking && !isExiting) {
        onCancel()
      }
    },
  })

  useEffect(() => {
    if (dialog) {
      setVisibleDialog(dialog)
      setIsExiting(false)
      return
    }

    if (!visibleDialogRef.current) {
      return
    }

    setIsExiting(true)
    const timer = window.setTimeout(() => {
      setVisibleDialog(null)
      setIsExiting(false)
    }, EXIT_DURATION_MS)

    return () => window.clearTimeout(timer)
  }, [dialog])

  useEffect(() => {
    if (!visibleDialog || isWorking || isExiting) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCancel()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [visibleDialog, isWorking, isExiting, onCancel])

  if (!visibleDialog) {
    return null
  }

  const isDanger = visibleDialog.tone === 'danger'
  const Icon = isDanger ? AlertTriangle : CheckCircle2
  const ActionIcon = isDanger ? Trash2 : Check

  return (
    <div
      className={isExiting ? 'confirm-dialog-backdrop is-exiting' : 'confirm-dialog-backdrop'}
      onClick={(event) => {
        if (event.target === event.currentTarget && !isWorking && !isExiting) {
          onCancel()
        }
      }}
      role="presentation"
    >
      <section
        ref={dialogRef}
        aria-labelledby="confirm-dialog-title"
        aria-modal="true"
        className={isDanger ? 'confirm-dialog is-danger' : 'confirm-dialog'}
        role="dialog"
      >
        <button
          aria-label={t('close', { defaultValue: 'Đóng' })}
          className="confirm-dialog-close"
          disabled={isWorking || isExiting}
          onClick={onCancel}
          title={t('close', { defaultValue: 'Đóng' })}
          type="button"
        >
          <X size={18} />
        </button>
        <span className="confirm-dialog-icon">
          <Icon size={22} />
        </span>
        <div className="confirm-dialog-copy">
          <h2 id="confirm-dialog-title">{visibleDialog.title}</h2>
          <p>{visibleDialog.description}</p>
        </div>
        <div className="confirm-dialog-actions">
          <button
            className="confirm-dialog-secondary"
            disabled={isWorking || isExiting}
            onClick={onCancel}
            type="button"
          >
            <X size={16} />
            {visibleDialog.cancelLabel || t('cancel', { defaultValue: 'Huỷ' })}
          </button>
          <button
            className="confirm-dialog-primary"
            disabled={isWorking || isExiting}
            onClick={onConfirm}
            type="button"
          >
            {isWorking ? <Loader2 className="confirm-dialog-spinner" size={16} /> : <ActionIcon size={16} />}
            {isWorking ? t('processing', { defaultValue: 'Đang xử lí...' }) : visibleDialog.confirmLabel || t('confirm', { defaultValue: 'Xác nhận' })}
          </button>
        </div>
      </section>
    </div>
  )
}
