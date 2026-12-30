import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Megaphone, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AppNotification } from '../../types'
import { normalizeAnnouncementFormat } from '../../utils/richNotification'
import { formatNotificationTimestamp } from '../../utils/notificationFormatters'
import { AnnouncementContentRenderer } from './AnnouncementContentRenderer'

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
  const fullContent = notification.richBody || notification.body || ''
  const timeText = formatNotificationTimestamp(notification.createdAt, notification.time, language)

  return createPortal(
    <div
      className={`ann-modal-backdrop${isClosing ? ' is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={notification.title}
      onClick={handleRequestClose}
    >
      <div
        className={`ann-modal-card${isClosing ? ' is-closing' : ''}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="ann-modal-header">
          <div className="ann-modal-header-left">
            <span className="ann-modal-icon" aria-hidden="true">
              <Megaphone size={18} />
            </span>
            <div className="ann-modal-heading">
              <div className="ann-modal-meta-row">
                <span className="ann-modal-kicker">
                  {t('announcementModalKicker', { defaultValue: 'Thông báo hệ thống' })}
                </span>
                {timeText ? <span className="ann-modal-time">{timeText}</span> : null}
              </div>
              <h2>{notification.title}</h2>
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
          <AnnouncementContentRenderer
            content={fullContent}
            format={format}
            title={notification.title}
          />
        </div>
      </div>
    </div>,
    document.body,
  )
}
