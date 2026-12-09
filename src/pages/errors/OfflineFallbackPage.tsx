import { useState } from 'react'
import { ArrowLeft, RefreshCw, WifiOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'

type OfflineFallbackPageProps = {
  isAuthenticated?: boolean
  onRetry?: () => void
  onGoBack?: () => void
}

export function OfflineFallbackPage({
  isAuthenticated = false,
  onRetry,
  onGoBack,
}: OfflineFallbackPageProps) {
  const { t } = useTranslation('notfound')
  const [isChecking, setIsChecking] = useState(false)

  function handleRetry() {
    setIsChecking(true)
    if (onRetry) {
      onRetry()
    } else if (typeof navigator !== 'undefined' && navigator.onLine) {
      window.location.href = isAuthenticated ? '/chat' : '/login'
    } else {
      window.location.reload()
    }
    window.setTimeout(() => setIsChecking(false), 1200)
  }

  return (
    <main className="err-state-shell" role="status">
      <div className="auth-top-controls">
        <AuthLanguageSwitcher />
      </div>
      <section className="err-state-card">
        <div className="err-state-icon is-info" aria-hidden="true">
          <WifiOff size={28} />
        </div>
        <span className="section-kicker">
          {t('offline.badge', { defaultValue: 'NGOẠI TUYẾN (OFFLINE)' })}
        </span>
        <h1 className="err-state-title">
          {t('offline.title', { defaultValue: 'Không có kết nối Internet' })}
        </h1>
        <p className="err-state-desc">
          {t('offline.desc', {
            defaultValue: 'Trang bạn đang truy cập chưa khả dụng khi ngoại tuyến. Kiểm tra lại Wi-Fi hoặc dữ liệu di động rồi thử lại.',
          })}
        </p>

        <div className="err-state-actions">
          <button
            type="button"
            className="err-state-btn is-primary"
            disabled={isChecking}
            onClick={handleRetry}
          >
            <RefreshCw size={16} className={isChecking ? 'animate-spin' : ''} />
            <span>
              {isChecking
                ? t('offline.retrying', { defaultValue: 'Đang kiểm tra...' })
                : t('offline.retry', { defaultValue: 'Thử kết nối lại' })}
            </span>
          </button>
          {onGoBack && (
            <button
              type="button"
              className="err-state-btn is-secondary"
              onClick={onGoBack}
            >
              <ArrowLeft size={16} />
              <span>{t('offline.goBack', { defaultValue: 'Quay lại' })}</span>
            </button>
          )}
        </div>
      </section>
    </main>
  )
}
