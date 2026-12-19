import { Wrench } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export function AuthDevNotice() {
  const { t } = useTranslation('auth')

  return (
    <div className="auth-dev-notice" role="status" aria-live="polite">
      <div className="auth-dev-notice__icon" aria-hidden="true">
        <Wrench size={16} strokeWidth={2.1} />
      </div>
      <div className="auth-dev-notice__body">
        <div className="auth-dev-notice__head">
          <span className="auth-dev-notice__badge">
            {t('devNotice.badge', { defaultValue: 'Đang phát triển' })}
          </span>
          <strong>
            {t('devNotice.title', { defaultValue: 'Hệ thống đang được nâng cấp' })}
          </strong>
        </div>
        <p>
          {t('devNotice.description', {
            defaultValue:
              'Một số tính năng đang trong quá trình hoàn thiện và sẽ sớm đưa vào sử dụng chính thức.',
          })}
        </p>
      </div>
    </div>
  )
}
