import {
  ArrowLeft,
  Database,
  Eye,
  LockKeyhole,
  ShieldCheck,
  HardDrive,
  Target,
  Key,
  Share2,
  Trash2,
  UserCog,
  FileText,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'

type PrivacyPolicyPageProps = {
  isAuthenticated?: boolean
  onNavigate?: (path: string) => void
}

export function PrivacyPolicyPage({ isAuthenticated = false, onNavigate }: PrivacyPolicyPageProps = {}) {
  const { t } = useTranslation(['privacy', 'terms'])

  const backHref = isAuthenticated ? '/chat' : '/register'
  const backLabel = isAuthenticated ? t('backToApp') : t('backToRegister')

  function handleNavClick(event: React.MouseEvent<HTMLAnchorElement>, path: string) {
    if (onNavigate) {
      event.preventDefault()
      onNavigate(path)
    }
  }

  const privacySections = [
    {
      icon: HardDrive,
      title: t('s1Title'),
      body: t('s1Body'),
    },
    {
      icon: Target,
      title: t('s2Title'),
      body: t('s2Body'),
    },
    {
      icon: Key,
      title: t('s3Title'),
      body: t('s3Body'),
    },
    {
      icon: Share2,
      title: t('s4Title'),
      body: t('s4Body'),
    },
    {
      icon: Trash2,
      title: t('s5Title'),
      body: t('s5Body'),
    },
    {
      icon: UserCog,
      title: t('s6Title'),
      body: t('s6Body'),
    },
  ]

  return (
    <main className="legal-shell">
      <div className="auth-top-controls">
        <AuthLanguageSwitcher />
      </div>
      <article className="legal-document" aria-labelledby="privacy-title">
        <div className="legal-top-bar">
          <a
            className="legal-back-link"
            href={backHref}
            onClick={(e) => handleNavClick(e, backHref)}
          >
            <ArrowLeft size={18} />
            {backLabel}
          </a>
          <div className="legal-nav-links">
            <a
              className="legal-back-link"
              href="/terms"
              onClick={(e) => handleNavClick(e, '/terms')}
            >
              <FileText size={15} />
              {t('terms:title')}
            </a>
          </div>
        </div>

        <header className="legal-hero">
          <div className="legal-icon">
            <LockKeyhole size={30} />
          </div>
          <div>
            <span className="section-kicker">{t('kicker')}</span>
            <h1 id="privacy-title">{t('title')}</h1>
            <p>
              {t('description')}
            </p>
          </div>
        </header>

        <section className="legal-summary" aria-label={t('summary')}>
          <div>
            <ShieldCheck size={18} />
            <span>{t('lastUpdate')}</span>
          </div>
          <div>
            <Database size={18} />
            <span>{t('dataUsage')}</span>
          </div>
          <div>
            <Eye size={18} />
            <span>{t('noSelling')}</span>
          </div>
        </section>

        <div className="legal-section-list">
          {privacySections.map((section) => (
            <section className="legal-section" key={section.title}>
              <div className="legal-section-icon">
                <section.icon size={24} />
              </div>
              <div className="legal-section-content">
                <h2>{section.title}</h2>
                <p>{section.body}</p>
              </div>
            </section>
          ))}
        </div>
      </article>
    </main>
  )
}
