import { useEffect, useState } from 'react'
import { BellRing, Check, RefreshCw, X } from 'lucide-react'
import type { TFunction } from 'i18next'

type NotificationGuideModalProps = {
  isOpen: boolean
  isSyncing: boolean
  onClose: () => void
  onResync: () => Promise<void>
  t: TFunction<'notifications'>
}

export function NotificationGuideModal({
  isOpen,
  isSyncing,
  onClose,
  onResync,
  t,
}: NotificationGuideModalProps) {
  const [isRendered, setIsRendered] = useState(isOpen)
  const [isClosing, setIsClosing] = useState(false)

  useEffect(() => {
    if (isOpen) {
      setIsRendered(true)
      setIsClosing(false)
      return
    }
    if (isRendered) {
      setIsClosing(true)
      const timer = window.setTimeout(() => {
        setIsRendered(false)
        setIsClosing(false)
      }, 180)
      return () => window.clearTimeout(timer)
    }
  }, [isOpen, isRendered])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isRendered) return null

  return (
    <div
      className={`np-guide-backdrop${isClosing ? ' is-exiting' : ''}`}
      role="presentation"
      onClick={onClose}
    >
      <div
        className={`np-guide-modal${isClosing ? ' is-exiting' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="np-guide-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="np-guide-header">
          <div className="np-guide-header-icon">
            <BellRing size={22} />
          </div>
          <div className="np-guide-header-copy">
            <h3 id="np-guide-title">{t('guideModalTitle')}</h3>
            <p>{t('guideModalDesc')}</p>
          </div>
          <button
            className="np-guide-close-btn"
            onClick={onClose}
            type="button"
            aria-label={t('closeGuide')}
          >
            <X size={18} />
          </button>
        </div>

        <div className="np-guide-steps">
          <div className="np-guide-step-card">
            <span className="np-step-number">1</span>
            <div className="np-step-text">
              <strong>{t('guideStep1')}</strong>
              <small>{t('guideStep1Desc')}</small>
            </div>
          </div>

          <div className="np-guide-step-card">
            <span className="np-step-number">2</span>
            <div className="np-step-text">
              <strong>{t('guideStep2')}</strong>
              <small>{t('guideStep2Desc')}</small>
            </div>
          </div>

          <div className="np-guide-step-card">
            <span className="np-step-number">3</span>
            <div className="np-step-text">
              <strong>{t('guideStep3')}</strong>
              <small>{t('guideStep3Desc')}</small>
            </div>
          </div>
        </div>

        <div className="np-guide-footer">
          <button
            className="np-guide-btn-test"
            disabled={isSyncing}
            onClick={() => void onResync()}
            type="button"
          >
            <RefreshCw size={15} className={isSyncing ? 'np-spin' : ''} />
            <span>{isSyncing ? t('resyncing') : t('sendTestBtn')}</span>
          </button>
          <button
            className="np-guide-btn-close"
            onClick={onClose}
            type="button"
          >
            <Check size={15} />
            <span>{t('closeGuide')}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
