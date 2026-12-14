import { BellRing, RefreshCw, X } from 'lucide-react'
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
  if (!isOpen) return null

  return (
    <div className="np-guide-backdrop" role="presentation" onClick={onClose}>
      <div
        className="np-guide-modal animate-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby="np-guide-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="np-guide-header">
          <div className="np-guide-header-icon">
            <BellRing size={22} />
          </div>
          <div style={{ flex: 1, minWidth: 0, paddingRight: '24px' }}>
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
            {t('closeGuide')}
          </button>
        </div>
      </div>
    </div>
  )
}
