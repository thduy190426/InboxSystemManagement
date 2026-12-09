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
  Sparkles,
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
  const [tilt, setTilt] = useState({ x: 0, y: 0 })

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

  function handleVisualPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse') return
    const rect = event.currentTarget.getBoundingClientRect()
    const relX = (event.clientX - rect.left) / rect.width - 0.5
    const relY = (event.clientY - rect.top) / rect.height - 0.5
    setTilt({
      x: Math.max(-1, Math.min(1, relX * 2)),
      y: Math.max(-1, Math.min(1, relY * 2)),
    })
  }

  function handleVisualPointerLeave() {
    setTilt({ x: 0, y: 0 })
  }

  return (
    <main className="nf-shell">
      <div className="nf-ambient" aria-hidden="true">
        <span className="nf-orb nf-orb--teal" />
        <span className="nf-orb nf-orb--sky" />
        <span className="nf-orb nf-orb--indigo" />
        <span className="nf-grid-pattern" />
      </div>

      <div className="auth-top-controls">
        <AuthLanguageSwitcher />
      </div>

      <section className="nf-card" aria-labelledby="not-found-title">
        <div
          className="nf-visual"
          aria-hidden="true"
          onPointerMove={handleVisualPointerMove}
          onPointerLeave={handleVisualPointerLeave}
          style={
            {
              '--nf-tx': `${(tilt.x * 10).toFixed(1)}px`,
              '--nf-ty': `${(tilt.y * 10).toFixed(1)}px`,
            } as React.CSSProperties
          }
        >
          <div className="nf-visual-glow" />
          <div className="nf-radar nf-radar--outer" />
          <div className="nf-radar nf-radar--inner" />

          <div className="nf-float-chip nf-float-chip--top">
            <span className="nf-live-dot" />
            <Radio size={13} />
            <span>{t('signalLost')}</span>
          </div>

          <div className="nf-hero-stage">
            <div className="nf-bubble-badge">
              <MessageCircleOff size={34} strokeWidth={1.75} />
            </div>
            <div className="nf-big-code" data-text="404">
              404
            </div>
          </div>

          <div className="nf-ghost-thread">
            <div className="nf-ghost-msg nf-ghost-msg--in">
              <span className="nf-ghost-dots">
                <i />
                <i />
                <i />
              </span>
            </div>
            <div className="nf-ghost-msg nf-ghost-msg--out">
              <Link2Off size={13} />
              <span>{t('ghostMessage')}</span>
            </div>
          </div>
        </div>

        <div className="nf-body">
          <div className="nf-copy">
            <span className="nf-kicker">
              <Sparkles size={14} />
              <span>{t('kicker')}</span>
            </span>
            <h1 id="not-found-title" className="nf-title">
              {t('title')}
            </h1>
            <p className="nf-desc">{t('description')}</p>
          </div>

          <div className="nf-path-card">
            <div className="nf-path-header">
              <span className="nf-path-label">{t('requestedPath')}</span>
              <button
                type="button"
                className={`nf-copy-btn${copied ? ' is-copied' : ''}`}
                onClick={handleCopyPath}
                aria-label={copied ? t('copiedPath') : t('copyPath')}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                <span>{copied ? t('copiedPath') : t('copyPath')}</span>
              </button>
            </div>
            <div className="nf-path-value" title={requestedPath}>
              <span className="nf-path-method">{t('routeBadge')}</span>
              <code>{requestedPath}</code>
            </div>
            <div className="nf-tip-row">
              <Compass size={15} />
              <span>{t('suggestion')}</span>
            </div>
          </div>

          <div className="nf-actions">
            <button className="nf-btn nf-btn--primary" onClick={onGoHome} type="button">
              <Home size={18} />
              <span>{isAuthenticated ? t('homeAuth') : t('homeUnauth')}</span>
            </button>
            <button className="nf-btn nf-btn--secondary" onClick={onGoBack} type="button">
              <ArrowLeft size={18} />
              <span>{t('back')}</span>
            </button>
          </div>

          <footer className="nf-footer">
            <div className="nf-shortcuts" aria-hidden="true">
              <span className="nf-shortcut-item">
                <kbd>Esc</kbd> {t('shortcutBack')}
              </span>
              <span className="nf-shortcut-sep">·</span>
              <span className="nf-shortcut-item">
                <kbd>H</kbd> {t('shortcutHome')}
              </span>
            </div>
            <div className="nf-footer-links">
              <a
                href="/terms"
                onClick={(e) => {
                  if (onNavigate) {
                    e.preventDefault()
                    onNavigate('/terms')
                  }
                }}
              >
                {t('termsLink')}
              </a>
              <span aria-hidden="true">·</span>
              <a
                href="/privacy"
                onClick={(e) => {
                  if (onNavigate) {
                    e.preventDefault()
                    onNavigate('/privacy')
                  }
                }}
              >
                {t('privacyLink')}
              </a>
            </div>
          </footer>
        </div>
      </section>
    </main>
  )
}
