import { ArrowLeft, CheckCircle2, FileText, ShieldCheck, BookOpen, Lock, Users, AlertTriangle, RefreshCw, Scale } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'

type LegalPageProps = {
  isAuthenticated?: boolean
  onNavigate?: (path: string) => void
}

export function TermsPage({ isAuthenticated = false, onNavigate }: LegalPageProps = {}) {
  const { t } = useTranslation(['terms', 'privacy'])

  const backHref = isAuthenticated ? '/chat' : '/register'
  const backLabel = isAuthenticated ? t('backToApp') : t('backToRegister')

  const termsSections = [
    { icon: BookOpen, title: t('s1Title'), body: t('s1Body') },
    { icon: Users, title: t('s2Title'), body: t('s2Body') },
    { icon: ShieldCheck, title: t('s3Title'), body: t('s3Body') },
    { icon: Lock, title: t('s4Title'), body: t('s4Body') },
    { icon: AlertTriangle, title: t('s5Title'), body: t('s5Body') },
    { icon: Scale, title: t('s6Title'), body: t('s6Body') },
  ]

  function handleNavClick(event: React.MouseEvent<HTMLAnchorElement>, path: string) {
    if (onNavigate) {
      event.preventDefault()
      onNavigate(path)
    }
  }

  return (
    <main className="legal-shell">
      <div className="auth-top-controls">
        <AuthLanguageSwitcher />
      </div>
      <article className="legal-document" aria-labelledby="terms-title">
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
              href="/privacy"
              onClick={(e) => handleNavClick(e, '/privacy')}
            >
              <RefreshCw size={15} />
              {t('privacy:title')}
            </a>
          </div>
        </div>

        <header className="legal-hero">
          <div className="legal-icon">
            <FileText size={30} />
          </div>
          <div>
            <span className="section-kicker">{t('kicker')}</span>
            <h1 id="terms-title">{t('title')}</h1>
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
            <CheckCircle2 size={18} />
            <span>{t('appliesTo')}</span>
          </div>
        </section>

        <div className="legal-section-list">
          {termsSections.map((section) => (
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
