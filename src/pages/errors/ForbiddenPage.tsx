import { LifeBuoy, MessageSquare, ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'

type ForbiddenPageProps = {
  message?: string
  onBackToChat: () => void
  onNavigateHelp?: () => void
}

export function ForbiddenPage({
  message,
  onBackToChat,
  onNavigateHelp,
}: ForbiddenPageProps) {
  const { t } = useTranslation('notfound')

  return (
    <section className="err-state-panel" role="alert">
      <div className="err-state-card">
        <div className="err-state-icon is-warning" aria-hidden="true">
          <ShieldAlert size={28} />
        </div>
        <span className="section-kicker">
          {t('forbidden.badge', { defaultValue: 'TRUY CẬP BỊ TỪ CHỐI (403)' })}
        </span>
        <h1 className="err-state-title">
          {t('forbidden.title', { defaultValue: 'Bạn không có quyền truy cập trang này' })}
        </h1>
        <p className="err-state-desc">
          {message ||
            t('forbidden.desc', {
              defaultValue: 'Khu vực này chỉ dành cho Quản trị viên hoặc tài khoản được cấp quyền.',
            })}
        </p>

        <div className="err-state-actions">
          <button
            type="button"
            className="err-state-btn is-primary"
            onClick={onBackToChat}
          >
            <MessageSquare size={16} />
            <span>{t('forbidden.backToChat', { defaultValue: 'Quay lại trò chuyện' })}</span>
          </button>
          {onNavigateHelp && (
            <button
              type="button"
              className="err-state-btn is-secondary"
              onClick={onNavigateHelp}
            >
              <LifeBuoy size={16} />
              <span>{t('forbidden.help', { defaultValue: 'Trung tâm trợ giúp' })}</span>
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
