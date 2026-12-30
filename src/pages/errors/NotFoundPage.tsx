import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Check,
  Compass,
  Copy,
  Home,
  Link2Off,
  MessageCircleOff,
  Radio,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'

type NotFoundPageProps = {
  isAuthenticated?: boolean
  onGoHome: () => void
  onGoBack: () => void
  onNavigate?: (path: string) => void
}

export function NotFoundPage({
  isAuthenticated = false,
  onGoHome,
  onGoBack,
  onNavigate,
}: NotFoundPageProps) {
  const { t } = useTranslation('notfound')
  const [copied, setCopied] = useState(false)

  const requestedPath =
    typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}` || '/404'
      : '/404'

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return

      if (event.key === 'Escape') {
        event.preventDefault()
        onGoBack()
      } else if (event.key === 'h' || event.key === 'H') {
        event.preventDefault()
        onGoHome()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onGoBack, onGoHome])

  async function handleCopyPath() {
    const fullUrl =
      typeof window !== 'undefined' ? window.location.href : requestedPath
    let didCopy = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl)
        didCopy = true
      }
    } catch {
      didCopy = false
    }

    if (!didCopy && typeof document !== 'undefined') {
      try {
        const textarea = document.createElement('textarea')
        textarea.value = fullUrl
        textarea.setAttribute('readonly', '')
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        didCopy = document.execCommand('copy')
        document.body.removeChild(textarea)
      } catch {
        didCopy = false
      }
    }

    if (didCopy) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    }
  }

  function handleLinkClick(event: React.MouseEvent<HTMLAnchorElement>, path: string) {
    if (!onNavigate) return
    event.preventDefault()
    onNavigate(path)
  }

  return (
    <div className="nf-shell">
      <header className="nf-topbar">
        <button
          type="button"
          className="nf-brand"
          onClick={onGoHome}
          aria-label="TDuyyMessage"
        >
          <span className="nf-brand-mark" aria-hidden="true">
            <img src="/Favicon.png" alt="" width={24} height={24} decoding="async" />
          </span>
          <span className="nf-brand-name">TDuyyMessage</span>
        </button>

        <div className="nf-topbar-actions">
          <AuthLanguageSwitcher className="nf-lang-switcher" />
        </div>
      </header>

      <main className="nf-main" aria-labelledby="not-found-title">
        <section className="nf-content">
          <div className="nf-content-inner">
            <span className="nf-kicker">
              <Link2Off size={14} strokeWidth={2} aria-hidden="true" />
              <span>{t('kicker')}</span>
            </span>

            <h1 id="not-found-title" className="nf-title">
              {t('title')}
            </h1>

            <p className="nf-desc">{t('description')}</p>

            <div className="nf-path-box">
              <div className="nf-path-header">
                <span className="nf-path-label">{t('requestedPath')}</span>
                <button
                  type="button"
                  className={`nf-copy-btn${copied ? ' is-copied' : ''}`}
                  onClick={handleCopyPath}
                  aria-label={copied ? t('copiedPath') : t('copyPath')}
                >
                  {copied ? (
                    <Check size={14} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <Copy size={14} strokeWidth={2} aria-hidden="true" />
                  )}
                  <span>{copied ? t('copiedPath') : t('copyPath')}</span>
                </button>
              </div>

              <div className="nf-path-value" title={requestedPath}>
                <span className="nf-path-badge">{t('routeBadge')}</span>
                <code>{requestedPath}</code>
              </div>

              <p className="nf-tip-row">
                <Compass size={16} strokeWidth={1.85} aria-hidden="true" />
                <span>{t('suggestion')}</span>
              </p>
            </div>

            <div className="nf-actions">
              <button
                className="nf-btn nf-btn--primary"
                onClick={onGoHome}
                type="button"
              >
                <Home size={18} strokeWidth={2} aria-hidden="true" />
                <span>{isAuthenticated ? t('homeAuth') : t('homeUnauth')}</span>
              </button>
              <button
                className="nf-btn nf-btn--secondary"
                onClick={onGoBack}
                type="button"
              >
                <ArrowLeft size={18} strokeWidth={2} aria-hidden="true" />
                <span>{t('back')}</span>
              </button>
            </div>
          </div>
        </section>

        <aside className="nf-stage" aria-hidden="true">
          <div className="nf-stage-grid" />
          <div className="nf-stage-top">
            <span className="nf-status-pill">
              <Radio size={14} strokeWidth={2} />
              <span>{t('signalLost')}</span>
            </span>
          </div>

          <div className="nf-stage-center">
            <div className="nf-stage-icon">
              <MessageCircleOff size={32} strokeWidth={1.75} />
            </div>
            <div className="nf-big-code">404</div>
          </div>

          <div className="nf-stage-thread">
            <div className="nf-thread-row nf-thread-row--in">
              <span className="nf-thread-line nf-thread-line--long" />
              <span className="nf-thread-line nf-thread-line--short" />
            </div>
            <div className="nf-thread-row nf-thread-row--out">
              <Link2Off size={14} strokeWidth={2} />
              <span>{t('ghostMessage')}</span>
            </div>
          </div>
        </aside>
      </main>

      <footer className="nf-footer">
        <div className="nf-shortcuts" aria-hidden="true">
          <span className="nf-shortcut-item">
            <kbd>Esc</kbd>
            <span>{t('shortcutBack')}</span>
          </span>
          <span className="nf-shortcut-sep">·</span>
          <span className="nf-shortcut-item">
            <kbd>H</kbd>
            <span>{t('shortcutHome')}</span>
          </span>
        </div>

        <nav className="nf-footer-links" aria-label={t('kicker')}>
          <a href="/help" onClick={(e) => handleLinkClick(e, '/help')}>
            {t('forbidden.help')}
          </a>
          <span className="nf-footer-sep" aria-hidden="true">·</span>
          <a href="/terms" onClick={(e) => handleLinkClick(e, '/terms')}>
            {t('termsLink')}
          </a>
          <span className="nf-footer-sep" aria-hidden="true">·</span>
          <a href="/privacy" onClick={(e) => handleLinkClick(e, '/privacy')}>
            {t('privacyLink')}
          </a>
        </nav>
      </footer>
    </div>
  )
}
