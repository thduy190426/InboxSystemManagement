import { AlertTriangle, LifeBuoy, RefreshCw, RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'

type ServerErrorPageProps = {
  errorMessage?: string
  onRetry?: () => void
  onReload?: () => void
  onNavigateHelp?: () => void
}

export function ServerErrorPage({
  errorMessage,
  onRetry,
  onReload,
  onNavigateHelp,
}: ServerErrorPageProps) {
  const { t } = useTranslation('notfound')

  return (
    <main className="err-state-shell" role="alert">
      <section className="err-state-card">
        <div className="err-state-icon is-danger" aria-hidden="true">
          <AlertTriangle size={28} />
        </div>
        <span className="section-kicker">
          {t('serverError.badge', { defaultValue: 'LỖI HỆ THỐNG (500)' })}
        </span>
        <h1 className="err-state-title">
          {t('serverError.title', { defaultValue: 'Đã xảy ra sự cố không mong muốn' })}
        </h1>
        <p className="err-state-desc">
          {errorMessage ||
            t('serverError.desc', {
              defaultValue: 'Thành phần giao diện hoặc kết nối máy chủ vừa gặp lỗi. Bạn có thể thử lại hoặc tải lại trang.',
            })}
        </p>

        <div className="err-state-actions">
          {onRetry && (
            <button
              type="button"
              className="err-state-btn is-secondary"
              onClick={onRetry}
            >
              <RotateCcw size={16} />
              <span>{t('serverError.retry', { defaultValue: 'Thử lại' })}</span>
            </button>
          )}
          <button
            type="button"
            className="err-state-btn is-primary"
            onClick={onReload || (() => window.location.reload())}
          >
            <RefreshCw size={16} />
            <span>{t('serverError.reload', { defaultValue: 'Tải lại trang' })}</span>
          </button>
          {onNavigateHelp && (
            <button
              type="button"
              className="err-state-btn is-ghost"
              onClick={onNavigateHelp}
            >
              <LifeBuoy size={16} />
              <span>{t('serverError.help', { defaultValue: 'Báo lỗi / Hỗ trợ' })}</span>
            </button>
          )}
        </div>
      </section>
    </main>
  )
}
