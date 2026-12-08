import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, Loader2, Lock, RefreshCw, ShieldCheck, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

type SafetyNumberModalProps = {
  isOpen: boolean
  localUserId?: string | number
  remoteUserId?: string | number
  remoteUserName: string
  onClose: () => void
  onResetSession?: () => Promise<void> | void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

export function SafetyNumberModal({
  isOpen,
  localUserId,
  remoteUserId,
  remoteUserName,
  onClose,
  onResetSession,
  pushToast,
}: SafetyNumberModalProps) {
  const { t } = useTranslation('panels')
  const [isLoading, setIsLoading] = useState(false)
  const [isResetting, setIsResetting] = useState(false)
  const [fingerprint, setFingerprint] = useState('')
  const [formatted, setFormatted] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!isOpen || !localUserId || !remoteUserId) {
      return
    }

    let cancelled = false
    setIsLoading(true)
    setCopied(false)

    import('../../lib/e2ee/E2EEEngine')
      .then(({ e2eeEngine }) => e2eeEngine.getSafetyNumber(localUserId, remoteUserId))
      .then((result) => {
        if (cancelled) return
        if (result) {
          setFingerprint(result.fingerprint)
          setFormatted(result.formatted)
        } else {
          setFingerprint('')
          setFormatted('')
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFingerprint('')
          setFormatted('')
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [isOpen, localUserId, remoteUserId])

  useEffect(() => {
    if (!isOpen) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const blocks = formatted ? formatted.split(/\s+/).filter(Boolean) : []

  async function handleCopy() {
    const value = formatted || fingerprint
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      pushToast?.(t('copyFailed', { defaultValue: 'Không thể sao chép!' }), 'error')
    }
  }

  async function handleReset() {
    if (!remoteUserId || isResetting) return
    try {
      setIsResetting(true)
      const { e2eeEngine } = await import('../../lib/e2ee/E2EEEngine')
      if (onResetSession) {
        await onResetSession()
      } else {
        await e2eeEngine.resetPeerSession(remoteUserId)
      }
      if (localUserId) {
        const nextResult = await e2eeEngine.getSafetyNumber(localUserId, remoteUserId)
        setFingerprint(nextResult?.fingerprint ?? '')
        setFormatted(nextResult?.formatted ?? '')
      }
      pushToast?.(
        t('e2eeSessionResetSuccess', { defaultValue: 'Đã làm mới phiên mã hóa đầu cuối!' }),
        'info',
      )
    } catch {
      pushToast?.(
        t('e2eeSessionResetErr', { defaultValue: 'Không thể làm mới phiên mã hóa!' }),
        'error',
      )
    } finally {
      setIsResetting(false)
    }
  }

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      style={{ zIndex: 110 }}
      onClick={onClose}
    >
      <div
        aria-labelledby="safety-number-modal-title"
        aria-modal="true"
        className="group-modal safety-number-modal"
        role="dialog"
        style={{ maxWidth: '420px', width: '100%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="group-modal-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '20px 24px 16px',
            borderBottom: '1px solid var(--line)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div className="safety-number-icon-badge" aria-hidden="true">
              <ShieldCheck size={20} />
            </div>
            <div>
              <h2 id="safety-number-modal-title" style={{ margin: 0, fontSize: '17px' }}>
                {t('safetyNumberTitle', { defaultValue: 'Mã an toàn E2EE' })}
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '13px', color: 'var(--muted)' }}>
                {remoteUserName}
              </p>
            </div>
          </div>
          <button
            aria-label={t('closeModal', { defaultValue: 'Đóng' })}
            className="icon-button"
            onClick={onClose}
            type="button"
          >
            <X size={18} />
          </button>
        </div>

        <div className="safety-number-body">
          <p className="safety-number-desc">
            <Lock size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>
              {t('safetyNumberDesc', {
                name: remoteUserName,
                defaultValue: `So sánh dãy số bảo mật bên dưới với thiết bị của ${remoteUserName}. Nếu trùng khớp 100%, cuộc trò chuyện được mã hóa đầu cuối an toàn.`,
              })}
            </span>
          </p>

          {isLoading ? (
            <div className="safety-number-loading">
              <Loader2 size={20} className="spin" />
              <span>{t('loadingTxtShort', { defaultValue: 'Đang tải...' })}</span>
            </div>
          ) : blocks.length > 0 ? (
            <div className="safety-number-grid" aria-label={t('safetyNumberTitle', { defaultValue: 'Mã an toàn E2EE' })}>
              {blocks.map((block, index) => (
                <span className="safety-number-block" key={`${block}-${index}`}>
                  {block}
                </span>
              ))}
            </div>
          ) : (
            <div className="safety-number-empty">
              {t('safetyNumberUnavailable', {
                defaultValue: 'Chưa có khóa danh tính của đối phương hoặc chưa khởi tạo phiên E2EE. Hãy nhấn làm mới phiên để đồng bộ khóa.',
              })}
            </div>
          )}

          <div className="safety-number-actions">
            <button
              className="secondary-btn"
              disabled={isLoading || blocks.length === 0}
              onClick={handleCopy}
              type="button"
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              <span>
                {copied
                  ? t('safetyNumberCopied', { defaultValue: 'Đã sao chép' })
                  : t('safetyNumberCopyBtn', { defaultValue: 'Sao chép mã' })}
              </span>
            </button>
            <button
              className="secondary-btn"
              disabled={isLoading || isResetting || !remoteUserId}
              onClick={handleReset}
              type="button"
            >
              {isResetting ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
              <span>
                {t('resetE2eeSessionBtn', { defaultValue: 'Làm mới phiên mã hóa' })}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
