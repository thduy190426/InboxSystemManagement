import { ArrowRight, Layers, Lock, ShieldCheck, Video } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export type AuthShowcaseMode = 'login' | 'register' | 'verify-account' | 'forgot-password'

type AuthShowcasePanelProps = {
  mode: AuthShowcaseMode
  allowRegistration?: boolean
  onSwitchMode?: () => void
  switchLabel?: string
  switchPrompt?: string
  isSwitchDisabled?: boolean
}

export function AuthShowcasePanel({
  mode,
  allowRegistration = true,
  onSwitchMode,
  switchLabel,
  switchPrompt,
  isSwitchDisabled = false,
}: AuthShowcasePanelProps) {
  const { t } = useTranslation('auth')
  const isLogin = mode === 'login'

  const headline =
    mode === 'login'
      ? t('showcase.loginHeadline')
      : mode === 'register'
        ? t('showcase.registerHeadline')
        : mode === 'verify-account'
          ? t('showcase.verifyHeadline', { defaultValue: 'Xác thực email chỉ trong vài giây' })
          : t('showcase.forgotHeadline', { defaultValue: 'Khôi phục quyền truy cập an toàn' })

  const description =
    mode === 'login'
      ? t('showcase.loginDesc')
      : mode === 'register'
        ? t('showcase.registerDesc')
        : mode === 'verify-account'
          ? t('showcase.verifyDesc', {
              defaultValue: 'Nhập mã OTP 6 chữ số đã gửi về hộp thư của bạn để kích hoạt và bảo vệ tài khoản.',
            })
          : t('showcase.forgotDesc', {
              defaultValue: 'Xác nhận quyền sở hữu bằng mã OTP qua email và thiết lập mật khẩu mới an toàn.',
            })

  const features = [
    {
      icon: Lock,
      title: t('showcase.featureE2eeTitle'),
      desc: t('showcase.featureE2eeDesc'),
    },
    {
      icon: Video,
      title: t('showcase.featureCallTitle'),
      desc: t('showcase.featureCallDesc'),
    },
    {
      icon: Layers,
      title: t('showcase.featureSyncTitle'),
      desc: t('showcase.featureSyncDesc'),
    },
  ]

  return (
    <aside className="auth-showcase" aria-label="TDuyyMessage">
      <div className="auth-showcase-bg" aria-hidden="true" />
      <div className="auth-showcase-top">
        <div className="auth-brand-lockup">
          <span className="auth-brand-mark">
            <img src="/Favicon.png" alt="TDuyyMessage" width={28} height={28} decoding="async" />
          </span>
          <div className="auth-brand-copy">
            <strong>TDuyyMessage</strong>
            <span>
              <ShieldCheck size={12} strokeWidth={2} />
              {t('showcase.badge')}
            </span>
          </div>
        </div>

        <div className="auth-showcase-hero">
          <h2>{headline}</h2>
          <p>{description}</p>
        </div>
      </div>

      <ul className="auth-showcase-features">
        {features.map((item) => {
          const Icon = item.icon
          return (
            <li key={item.title} className="auth-showcase-feature">
              <span className="auth-showcase-feature-icon" aria-hidden="true">
                <Icon size={17} strokeWidth={1.9} />
              </span>
              <div className="auth-showcase-feature-text">
                <strong>{item.title}</strong>
                <span>{item.desc}</span>
              </div>
            </li>
          )
        })}
      </ul>

      {onSwitchMode && (mode !== 'login' || allowRegistration) ? (
        <div className="auth-showcase-footer">
          <span>
            {switchPrompt ||
              (isLogin ? t('showcase.switchToRegisterPrompt') : t('showcase.switchToLoginPrompt'))}
          </span>
          <button
            className="auth-showcase-switch-btn"
            disabled={isSwitchDisabled}
            onClick={onSwitchMode}
            type="button"
          >
            <span>{switchLabel || (isLogin ? t('login.createNewAccount') : t('register.loginNow'))}</span>
            <ArrowRight size={15} />
          </button>
        </div>
      ) : null}
    </aside>
  )
}
