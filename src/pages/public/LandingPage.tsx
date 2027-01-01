import '../../styles/core/public-pages.css'
import type { MouseEvent } from 'react'
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Crown,
  Lock,
  MessageCircle,
  Newspaper,
  Receipt,
  ShieldCheck,
  Sparkles,
  Video,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'

type LandingPageProps = {
  isAuthenticated?: boolean
  allowRegistration?: boolean
  onNavigate?: (path: string) => void
}

export function LandingPage({
  isAuthenticated = false,
  allowRegistration = true,
  onNavigate,
}: LandingPageProps) {
  const { t } = useTranslation('common')

  const go = (path: string, event?: MouseEvent<HTMLAnchorElement>) => {
    if (onNavigate) {
      event?.preventDefault()
      onNavigate(path)
    }
  }

  const features = [
    {
      icon: MessageCircle,
      title: t('landing.features.chatTitle', { defaultValue: 'Nhắn tin thời gian thực 60fps' }),
      desc: t('landing.features.chatDesc', {
        defaultValue:
          'Hội thoại cá nhân và nhóm tới 200 thành viên, xem trước PDF/DOCX/XLSX/PPTX, bình chọn, ghim tin và đồng bộ đa thiết bị.',
      }),
    },
    {
      icon: Lock,
      title: t('landing.features.e2eeTitle', { defaultValue: 'Mã hóa đầu cuối Signal (E2EE)' }),
      desc: t('landing.features.e2eeDesc', {
        defaultValue:
          'Trò chuyện bí mật chuẩn Double Ratchet kèm Kho khóa mã hóa cục bộ và sao lưu đám mây bằng mật khẩu riêng.',
      }),
    },
    {
      icon: Video,
      title: t('landing.features.callsTitle', { defaultValue: 'Gọi thoại & Video HD WebRTC' }),
      desc: t('landing.features.callsDesc', {
        defaultValue:
          'Gọi 1-1 và nhóm mượt mà, chia sẻ màn hình, cửa sổ Picture-in-Picture, nhận diện người đang nói và lịch sử cuộc gọi.',
      }),
    },
    {
      icon: Newspaper,
      title: t('landing.features.socialTitle', { defaultValue: 'Bảng tin, Story 24h & Hồ sơ' }),
      desc: t('landing.features.socialDesc', {
        defaultValue:
          'Đăng bài nhiều ảnh/video, gắn thẻ bạn bè, check-in địa điểm, thả cảm xúc, Story kèm nhạc & Highlights.',
      }),
    },
    {
      icon: Receipt,
      title: t('landing.features.billingTitle', { defaultValue: 'Gói Plus/Pro & Hóa đơn PDF A4' }),
      desc: t('landing.features.billingDesc', {
        defaultValue:
          'Nâng cấp linh hoạt, hỗ trợ mã giảm giá, hóa đơn VAT chuẩn A4 kèm mã QR xác thực gửi tự động qua email.',
      }),
    },
    {
      icon: ShieldCheck,
      title: t('landing.features.securityTitle', { defaultValue: 'Bảo mật & Kiểm duyệt chuẩn Production' }),
      desc: t('landing.features.securityDesc', {
        defaultValue:
          'Xác thực 2 bước (2FA), cảnh báo đăng nhập bất thường, quản lý thiết bị tin cậy và công cụ quản trị minh bạch.',
      }),
    },
  ]

  return (
    <div className="pub-shell">
      <header className="pub-nav">
        <div className="pub-nav__inner">
          <a className="pub-brand" href="/" onClick={(e) => go('/', e)}>
            <span className="pub-brand__logo" aria-hidden="true">
              <img src="/Favicon.png" alt="" width={22} height={22} />
            </span>
            <span>TDuyyMessage</span>
          </a>

          <nav className="pub-nav__links" aria-label={t('landing.navAria', { defaultValue: 'Điều hướng công khai' })}>
            <a href="/pricing" onClick={(e) => go('/pricing', e)}>
              {t('landing.navPricing', { defaultValue: 'Bảng giá' })}
            </a>
            <a href="/status" onClick={(e) => go('/status', e)}>
              {t('landing.navStatus', { defaultValue: 'Trạng thái' })}
            </a>
            <a href="/help" onClick={(e) => go('/help', e)}>
              {t('landing.navHelp', { defaultValue: 'Hỗ trợ' })}
            </a>
            <a href="/guidelines" onClick={(e) => go('/guidelines', e)}>
              {t('landing.navGuidelines', { defaultValue: 'Tiêu chuẩn cộng đồng' })}
            </a>
          </nav>

          <div className="pub-nav__actions">
            <AuthLanguageSwitcher />
            {isAuthenticated ? (
              <a className="pub-btn pub-btn--primary" href="/chat" onClick={(e) => go('/chat', e)}>
                <span>{t('landing.openAppBtn', { defaultValue: 'Mở ứng dụng' })}</span>
                <ArrowRight size={15} />
              </a>
            ) : (
              <>
                <a className="pub-btn pub-btn--ghost" href="/login" onClick={(e) => go('/login', e)}>
                  {t('landing.signInBtn', { defaultValue: 'Đăng nhập' })}
                </a>
                {allowRegistration ? (
                  <a className="pub-btn pub-btn--primary" href="/register" onClick={(e) => go('/register', e)}>
                    {t('landing.getStartedBtn', { defaultValue: 'Bắt đầu miễn phí' })}
                  </a>
                ) : null}
              </>
            )}
          </div>
        </div>
      </header>

      <main className="pub-container">
        <section className="pub-hero">
          <span className="pub-kicker">
            <Sparkles size={13} aria-hidden="true" />
            <span>{t('landing.kicker', { defaultValue: 'Nhắn tin · Gọi Video · Mạng xã hội · E2EE' })}</span>
          </span>
          <h1>
            {t('landing.heroTitle', {
              defaultValue: 'Nền tảng giao tiếp thời gian thực nhanh, riêng tư và trọn vẹn',
            })}
          </h1>
          <p>
            {t('landing.heroSubtitle', {
              defaultValue:
                'TDuyyMessage kết hợp nhắn tin tức thời, gọi video HD, trò chuyện mã hóa đầu cuối Signal, Bảng tin và Story 24h trong một không gian làm việc & kết nối thống nhất.',
            })}
          </p>

          <div className="pub-hero__cta">
            {isAuthenticated ? (
              <a className="pub-btn pub-btn--primary pub-btn--lg" href="/chat" onClick={(e) => go('/chat', e)}>
                <span>{t('landing.openWorkspaceBtn', { defaultValue: 'Vào không gian trò chuyện' })}</span>
                <ArrowRight size={17} />
              </a>
            ) : (
              <>
                {allowRegistration ? (
                  <a className="pub-btn pub-btn--primary pub-btn--lg" href="/register" onClick={(e) => go('/register', e)}>
                    <span>{t('landing.createAccountBtn', { defaultValue: 'Tạo tài khoản miễn phí' })}</span>
                    <ArrowRight size={17} />
                  </a>
                ) : null}
                <a className="pub-btn pub-btn--ghost pub-btn--lg" href="/login" onClick={(e) => go('/login', e)}>
                  {t('landing.signInBtn', { defaultValue: 'Đăng nhập' })}
                </a>
              </>
            )}
            <a className="pub-btn pub-btn--ghost pub-btn--lg" href="/pricing" onClick={(e) => go('/pricing', e)}>
              <Crown size={16} />
              <span>{t('landing.viewPricingBtn', { defaultValue: 'Xem bảng giá' })}</span>
            </a>
          </div>

          <div className="pub-trust-row">
            <span>
              <CheckCircle2 size={15} color="#10b981" />
              {t('landing.trustE2ee', { defaultValue: 'Mã hóa đầu cuối Signal Protocol' })}
            </span>
            <span>
              <CheckCircle2 size={15} color="#10b981" />
              {t('landing.trust2fa', { defaultValue: 'Xác thực 2FA & Thiết bị tin cậy' })}
            </span>
            <span>
              <Activity size={15} color="#10b981" />
              <a href="/status" style={{ color: 'inherit', textDecoration: 'underline' }} onClick={(e) => go('/status', e)}>
                {t('landing.trustStatus', { defaultValue: 'Theo dõi trạng thái hệ thống trực tiếp' })}
              </a>
            </span>
          </div>
        </section>

        <section className="pub-section" aria-labelledby="landing-features-title">
          <div className="pub-section__head">
            <h2 id="landing-features-title">
              {t('landing.featuresHeading', { defaultValue: 'Mọi công cụ kết nối trong một nền tảng duy nhất' })}
            </h2>
            <p>
              {t('landing.featuresSubheading', {
                defaultValue:
                  'Thiết kế tối ưu cho cả trò chuyện cá nhân, cộng đồng nhóm lớn và vận hành chuẩn doanh nghiệp.',
              })}
            </p>
          </div>

          <div className="pub-feature-grid">
            {features.map((feat) => {
              const Icon = feat.icon
              return (
                <article className="pub-card" key={feat.title}>
                  <span className="pub-card__icon" aria-hidden="true">
                    <Icon size={20} />
                  </span>
                  <h3>{feat.title}</h3>
                  <p>{feat.desc}</p>
                </article>
              )
            })}
          </div>
        </section>
      </main>

      <footer className="pub-footer">
        <div className="pub-footer__inner">
          <span>© {new Date().getFullYear()} TDuyyMessage</span>
          <div className="pub-footer__links">
            <a href="/pricing" onClick={(e) => go('/pricing', e)}>
              {t('landing.navPricing', { defaultValue: 'Bảng giá' })}
            </a>
            <a href="/status" onClick={(e) => go('/status', e)}>
              {t('landing.navStatus', { defaultValue: 'Trạng thái' })}
            </a>
            <a href="/help" onClick={(e) => go('/help', e)}>
              {t('landing.navHelp', { defaultValue: 'Hỗ trợ' })}
            </a>
            <a href="/appeal" onClick={(e) => go('/appeal', e)}>
              {t('landing.navAppeal', { defaultValue: 'Kháng nghị tài khoản' })}
            </a>
            <a href="/terms" onClick={(e) => go('/terms', e)}>
              {t('landing.navTerms', { defaultValue: 'Điều khoản' })}
            </a>
            <a href="/privacy" onClick={(e) => go('/privacy', e)}>
              {t('landing.navPrivacy', { defaultValue: 'Bảo mật' })}
            </a>
            <a href="/cookies" onClick={(e) => go('/cookies', e)}>
              {t('landing.navCookies', { defaultValue: 'Cookie' })}
            </a>
            <a href="/guidelines" onClick={(e) => go('/guidelines', e)}>
              {t('landing.navGuidelines', { defaultValue: 'Tiêu chuẩn cộng đồng' })}
            </a>
          </div>
        </div>
      </footer>
    </div>
  )
}
