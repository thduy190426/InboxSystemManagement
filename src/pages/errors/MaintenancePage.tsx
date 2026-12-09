import { LifeBuoy, LogOut, Wrench } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'

type MaintenancePageProps = {
  message?: string
  onLogoutToSwitchAccount: () => void
  onNavigateHelp?: () => void
}

export function MaintenancePage({
  message,
  onLogoutToSwitchAccount,
  onNavigateHelp,
}: MaintenancePageProps) {
  const { t } = useTranslation('notfound')

  return (
    <main className="err-state-shell" role="status">
      <div className="auth-top-controls">
        <AuthLanguageSwitcher />
      </div>
      <section className="err-state-card">
        <div className="err-state-icon is-warning" aria-hidden="true">
          <Wrench size={28} />
        </div>
        <span className="section-kicker">
          {t('maintenance.badge', { defaultValue: 'BẢO TRÌ HỆ THỐNG' })}
        </span>
        <h1 className="err-state-title">
          {t('maintenance.title', { defaultValue: 'Hệ thống đang tạm bảo trì' })}
        </h1>
        <p className="err-state-desc">
          {message ||
            t('maintenance.desc', {
              defaultValue: 'Chúng tôi đang nâng cấp hệ thống để phục vụ tốt hơn. Chỉ Quản trị viên mới có thể truy cập trong thời gian này.',
            })}
        </p>

        <div className="err-state-actions">
          <button
            type="button"
            className="err-state-btn is-primary"
            onClick={onLogoutToSwitchAccount}
          >
            <LogOut size={16} />
            <span>
              {t('maintenance.switchAccount', {
                defaultValue: 'Đăng xuất / Đăng nhập tài khoản Quản trị',
              })}
            </span>
          </button>
          {onNavigateHelp && (
            <button
              type="button"
              className="err-state-btn is-secondary"
              onClick={onNavigateHelp}
            >
              <LifeBuoy size={16} />
              <span>{t('maintenance.help', { defaultValue: 'Trung tâm trợ giúp' })}</span>
            </button>
          )}
        </div>
      </section>
    </main>
  )
}
