import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, LifeBuoy, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../auth/AuthLanguageSwitcher'

export type LegalSectionItem = {
  id: string
  icon: LucideIcon
  title: string
  body: string
}

export type LegalSummaryPill = {
  icon: LucideIcon
  label: string
}

export type LegalPageLayoutProps = {
  titleId: string
  kicker: string
  title: string
  description: string
  heroIcon: ReactNode
  summaryAriaLabel: string
  summaryPills: LegalSummaryPill[]
  sections: LegalSectionItem[]
  backHref: string
  backLabel: string
  siblingHref: string
  siblingLabel: string
  siblingIcon: ReactNode
  onNavigate?: (path: string) => void
}

export function LegalPageLayout({
  titleId,
  kicker,
  title,
  description,
  heroIcon,
  summaryAriaLabel,
  summaryPills,
  sections,
  backHref,
  backLabel,
  siblingHref,
  siblingLabel,
  siblingIcon,
  onNavigate,
}: LegalPageLayoutProps) {
  const { t } = useTranslation(['privacy', 'terms'])
  const shellRef = useRef<HTMLElement | null>(null)
  const [activeId, setActiveId] = useState<string>(sections[0]?.id || '')

  useEffect(() => {
    const rootEl = shellRef.current
    if (!rootEl || typeof IntersectionObserver === 'undefined' || sections.length === 0) return

    const targets = sections
      .map((s) => document.getElementById(s.id))
      .filter((el): el is HTMLElement => Boolean(el))

    if (targets.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]?.target.id) {
          setActiveId(visible[0].target.id)
        }
      },
      {
        root: rootEl,
        rootMargin: '-12% 0px -68% 0px',
        threshold: [0, 0.25],
      },
    )

    targets.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [sections])

  function handleNavClick(event: React.MouseEvent<HTMLAnchorElement>, path: string) {
    if (onNavigate) {
      event.preventDefault()
      onNavigate(path)
    }
  }

  function handleJumpToSection(sectionId: string) {
    setActiveId(sectionId)
    const target = document.getElementById(sectionId)
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  return (
    <main className="legal-v2-shell" ref={shellRef}>
      <div className="legal-v2-container">
        <nav className="legal-v2-topbar" aria-label={t('privacy:legalNavAria', { defaultValue: 'Điều hướng trang pháp lý' })}>
          <a
            className="legal-v2-pill-btn legal-v2-pill-btn--back"
            href={backHref}
            onClick={(e) => handleNavClick(e, backHref)}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>{backLabel}</span>
          </a>

          <div className="legal-v2-topbar-right">
            <a
              className="legal-v2-pill-btn"
              href={siblingHref}
              onClick={(e) => handleNavClick(e, siblingHref)}
            >
              {siblingIcon}
              <span>{siblingLabel}</span>
            </a>
            <a
              className="legal-v2-pill-btn"
              href="/help"
              onClick={(e) => handleNavClick(e, '/help')}
            >
              <LifeBuoy size={15} aria-hidden="true" />
              <span>{t('privacy:helpLink', { defaultValue: 'Hỗ trợ' })}</span>
            </a>
            <div className="legal-v2-lang-slot">
              <AuthLanguageSwitcher />
            </div>
          </div>
        </nav>

        <article className="legal-v2-article" aria-labelledby={titleId}>
          <header className="legal-v2-hero">
            <div className="legal-v2-hero-main">
              <div className="legal-v2-hero-icon" aria-hidden="true">
                {heroIcon}
              </div>
              <div className="legal-v2-hero-copy">
                <span className="legal-v2-kicker">{kicker}</span>
                <h1 id={titleId}>{title}</h1>
                <p>{description}</p>
              </div>
            </div>

            <section className="legal-v2-summary" aria-label={summaryAriaLabel}>
              {summaryPills.map((pill) => (
                <div className="legal-v2-summary-pill" key={pill.label}>
                  <pill.icon size={15} aria-hidden="true" />
                  <span>{pill.label}</span>
                </div>
              ))}
            </section>
          </header>

          <div className="legal-v2-toc-mobile" aria-label={t('privacy:tocTitle', { defaultValue: 'Mục lục' })}>
            {sections.map((section, idx) => (
              <button
                key={section.id}
                type="button"
                className={`legal-v2-toc-chip${activeId === section.id ? ' is-active' : ''}`}
                onClick={() => handleJumpToSection(section.id)}
              >
                <span className="legal-v2-toc-num">{idx + 1}</span>
                <span>{section.title.replace(/^\d+\.\s*/, '')}</span>
              </button>
            ))}
          </div>

          <div className="legal-v2-sections">
            {sections.map((section) => {
              const Icon = section.icon
              return (
                <section
                  id={section.id}
                  className={`legal-v2-section-card${activeId === section.id ? ' is-current' : ''}`}
                  key={section.id}
                >
                  <div className="legal-v2-section-icon" aria-hidden="true">
                    <Icon size={20} />
                  </div>
                  <div className="legal-v2-section-body">
                    <h2>{section.title}</h2>
                    <p>{section.body}</p>
                  </div>
                </section>
              )
            })}
          </div>
        </article>
      </div>
    </main>
  )
}
