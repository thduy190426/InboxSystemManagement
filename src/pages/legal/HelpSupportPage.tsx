import '../../styles/core/legal-redesign.css'
import { useMemo, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  FileText,
  HelpCircle,
  KeyRound,
  LifeBuoy,
  Lock,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'
import { AdminSelect } from '../../components/views/admin/AdminSelect'
import { apiFetch } from '../../services/api/apiClient'
import type { AuthUser } from '../../services/api/authApi'

type HelpSupportPageProps = {
  isAuthenticated?: boolean
  currentUser?: AuthUser | null
  onNavigate?: (path: string) => void
}

type SupportCategory = 'all' | '2fa_recovery' | 'e2ee_verify' | 'account_appeal' | 'bug_report' | 'other'

export function HelpSupportPage({
  isAuthenticated = false,
  currentUser = null,
  onNavigate,
}: HelpSupportPageProps) {
  const { t } = useTranslation(['help', 'terms', 'privacy'])

  const backHref = isAuthenticated ? '/chat' : '/login'
  const backLabel = isAuthenticated ? t('help:backToChat') : t('help:backToLogin')

  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<SupportCategory>('all')
  const [openFaqId, setOpenFaqId] = useState<string | null>('faq-2fa')

  const [name, setName] = useState(currentUser?.displayName || currentUser?.fullName || '')
  const [email, setEmail] = useState(currentUser?.email || '')
  const [ticketCategory, setTicketCategory] = useState<Exclude<SupportCategory, 'all'>>('2fa_recovery')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submittedTicketCode, setSubmittedTicketCode] = useState<string | null>(null)

  const [lookupCode, setLookupCode] = useState('')
  const [lookupEmail, setLookupEmail] = useState(currentUser?.email || '')
  const [isLookingUp, setIsLookingUp] = useState(false)
  const [lookupError, setLookupError] = useState('')
  const [lookupResult, setLookupResult] = useState<{
    ticketCode: string
    category: string
    subject: string
    status: 'open' | 'in_progress' | 'resolved'
    adminReply?: string | null
    repliedAt?: string | null
    createdAt: string
  } | null>(null)

  const quickGuides = useMemo(
    () => [
      {
        id: '2fa',
        category: '2fa_recovery' as const,
        icon: KeyRound,
        title: t('help:guide2faTitle'),
        desc: t('help:guide2faDesc'),
      },
      {
        id: 'e2ee',
        category: 'e2ee_verify' as const,
        icon: Lock,
        title: t('help:guideE2eeTitle'),
        desc: t('help:guideE2eeDesc'),
      },
      {
        id: 'appeal',
        category: 'account_appeal' as const,
        icon: ShieldAlert,
        title: t('help:guideAppealTitle'),
        desc: t('help:guideAppealDesc'),
      },
    ],
    [t],
  )

  const faqItems = useMemo(
    () => [
      {
        id: 'faq-2fa',
        category: '2fa_recovery' as const,
        question: t('help:faq1Q'),
        answer: t('help:faq1A'),
      },
      {
        id: 'faq-e2ee',
        category: 'e2ee_verify' as const,
        question: t('help:faq2Q'),
        answer: t('help:faq2A'),
      },
      {
        id: 'faq-locked',
        category: 'account_appeal' as const,
        question: t('help:faq3Q'),
        answer: t('help:faq3A'),
      },
      {
        id: 'faq-push',
        category: 'bug_report' as const,
        question: t('help:faq4Q'),
        answer: t('help:faq4A'),
      },
      {
        id: 'faq-group',
        category: 'other' as const,
        question: t('help:faq5Q'),
        answer: t('help:faq5A'),
      },
    ],
    [t],
  )

  const filteredFaqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return faqItems.filter((item) => {
      const categoryMatch = selectedCategory === 'all' || item.category === selectedCategory
      if (!categoryMatch) return false
      if (!q) return true
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q)
      )
    })
  }, [faqItems, searchQuery, selectedCategory])

  function handleNavClick(event: React.MouseEvent<HTMLAnchorElement>, path: string) {
    if (onNavigate) {
      event.preventDefault()
      onNavigate(path)
    }
  }

  async function handleSubmitTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) return

    setIsSubmitting(true)
    setSubmitError('')

    try {
      const response = await apiFetch('/support/tickets', {
        method: 'POST',
        auth: isAuthenticated,
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          category: ticketCategory,
          subject: subject.trim(),
          message: message.trim(),
        }),
      })

      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(payload?.message || t('help:submitFailed'))
      }

      setSubmittedTicketCode(payload?.ticketCode || 'SUP-OK')
      setSubject('')
      setMessage('')
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : t('help:submitFailed'))
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleLookupTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isLookingUp) return
    setIsLookingUp(true)
    setLookupError('')
    setLookupResult(null)
    try {
      const params = new URLSearchParams({
        code: lookupCode.trim().toUpperCase(),
        email: lookupEmail.trim().toLowerCase(),
      })
      const response = await apiFetch(`/support/tickets/lookup?${params.toString()}`, {
        method: 'GET',
        auth: false,
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(payload?.message || t('help:lookupFailed', { defaultValue: 'Không tìm thấy phiếu hỗ trợ!' }))
      }
      setLookupResult(payload?.ticket || null)
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : t('help:lookupFailed', { defaultValue: 'Không tìm thấy phiếu hỗ trợ!' }))
    } finally {
      setIsLookingUp(false)
    }
  }

  function formatTicketDate(value?: string) {
    if (!value) return '—'
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return '—'
    const day = String(d.getDate()).padStart(2, '0')
    const month = String(d.getMonth() + 1).padStart(2, '0')
    return `${day}/${month}/${d.getFullYear()}`
  }

  function getTicketStatusText(status: 'open' | 'in_progress' | 'resolved') {
    if (status === 'resolved') return t('help:statusResolved', { defaultValue: 'Đã giải quyết' })
    if (status === 'in_progress') return t('help:statusInProgress', { defaultValue: 'Đang xử lý' })
    return t('help:statusOpen', { defaultValue: 'Mới tiếp nhận' })
  }

  return (
    <main className="legal-shell">
      <div className="auth-top-controls">
        <AuthLanguageSwitcher />
      </div>

      <article className="legal-document help-document" aria-labelledby="help-title">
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
              href="/support/tickets"
              onClick={(e) => handleNavClick(e, '/support/tickets')}
            >
              <LifeBuoy size={15} />
              {t('help:trackTicketsLink', { defaultValue: 'Theo dõi phiếu hỗ trợ' })}
            </a>
            <a
              className="legal-back-link"
              href="/terms"
              onClick={(e) => handleNavClick(e, '/terms')}
            >
              <FileText size={15} />
              {t('terms:title')}
            </a>
            <a
              className="legal-back-link"
              href="/privacy"
              onClick={(e) => handleNavClick(e, '/privacy')}
            >
              <ShieldCheck size={15} />
              {t('privacy:title')}
            </a>
          </div>
        </div>

        <header className="legal-hero">
          <div className="legal-icon">
            <LifeBuoy size={30} />
          </div>
          <div>
            <span className="section-kicker">{t('help:kicker')}</span>
            <h1 id="help-title">{t('help:title')}</h1>
            <p>{t('help:description')}</p>
          </div>
        </header>

        <section className="help-guides-grid" aria-label={t('help:guidesLabel')}>
          {quickGuides.map((guide) => (
            <button
              key={guide.id}
              type="button"
              className={`help-guide-card${selectedCategory === guide.category ? ' is-active' : ''}`}
              onClick={() => {
                setSelectedCategory((prev) => (prev === guide.category ? 'all' : guide.category))
                setTicketCategory(guide.category)
              }}
            >
              <div className="help-guide-icon">
                <guide.icon size={20} />
              </div>
              <h2>{guide.title}</h2>
              <p>{guide.desc}</p>
            </button>
          ))}
        </section>

        <section className="help-faq-section" aria-labelledby="faq-heading">
          <div className="help-section-header">
            <div>
              <h2 id="faq-heading">{t('help:faqTitle')}</h2>
              <p>{t('help:faqSubtitle')}</p>
            </div>
            <label className="help-search-box">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('help:searchPlaceholder')}
                aria-label={t('help:searchPlaceholder')}
              />
            </label>
          </div>

          <div className="help-filter-pills" role="tablist" aria-label={t('help:categoryFilterLabel')}>
            {(
              [
                ['all', t('help:catAll')],
                ['2fa_recovery', t('help:cat2fa')],
                ['e2ee_verify', t('help:catE2ee')],
                ['account_appeal', t('help:catAppeal')],
                ['bug_report', t('help:catBug')],
                ['other', t('help:catOther')],
              ] as const
            ).map(([cat, label]) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={selectedCategory === cat}
                className={`help-filter-pill${selectedCategory === cat ? ' is-active' : ''}`}
                onClick={() => setSelectedCategory(cat)}
              >
                {label}
              </button>
            ))}
          </div>

          {filteredFaqs.length === 0 ? (
            <div className="help-faq-empty">
              <HelpCircle size={20} />
              <span>{t('help:faqEmpty')}</span>
            </div>
          ) : (
            <div className="help-faq-list">
              {filteredFaqs.map((item) => {
                const isOpen = openFaqId === item.id
                return (
                  <div className={`help-faq-item${isOpen ? ' is-open' : ''}`} key={item.id}>
                    <button
                      type="button"
                      className="help-faq-trigger"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                    >
                      <span>{item.question}</span>
                      <ChevronDown size={18} className="help-faq-chevron" />
                    </button>
                    {isOpen && <div className="help-faq-answer">{item.answer}</div>}
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <section className="help-contact-section" aria-labelledby="support-form-heading">
          <div className="help-section-header">
            <div>
              <h2 id="support-form-heading">{t('help:formTitle')}</h2>
              <p>{t('help:formSubtitle')}</p>
            </div>
          </div>

          {submittedTicketCode ? (
            <div className="help-ticket-success" role="status">
              <CheckCircle2 size={24} />
              <div>
                <h3>{t('help:ticketCreatedTitle')}</h3>
                <p>
                  {t('help:ticketCreatedDesc', { code: submittedTicketCode })}
                </p>
              </div>
              <button
                type="button"
                className="help-reset-btn"
                onClick={() => setSubmittedTicketCode(null)}
              >
                {t('help:sendAnother')}
              </button>
            </div>
          ) : (
            <form className="help-contact-form" onSubmit={handleSubmitTicket}>
              {submitError && (
                <div className="auth-error-notice" role="alert">
                  {submitError}
                </div>
              )}

              <div className="help-form-grid">
                <label className="help-field">
                  <span>{t('help:nameLabel')}</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t('help:namePlaceholder')}
                  />
                </label>

                <label className="help-field">
                  <span>{t('help:emailLabel')}</span>
                  <input
                    type="email"
                    required
                    maxLength={190}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t('help:emailPlaceholder')}
                  />
                </label>
              </div>

              <div className="help-form-grid">
                <div className="help-field">
                  <span>{t('help:categoryLabel')}</span>
                  <AdminSelect
                    value={ticketCategory}
                    ariaLabel={t('help:categoryLabel')}
                    className="help-category-picker"
                    onChange={(nextValue) =>
                      setTicketCategory(nextValue as Exclude<SupportCategory, 'all'>)
                    }
                    options={[
                      { value: '2fa_recovery', label: t('help:cat2fa') },
                      { value: 'e2ee_verify', label: t('help:catE2ee') },
                      { value: 'account_appeal', label: t('help:catAppeal') },
                      { value: 'bug_report', label: t('help:catBug') },
                      { value: 'other', label: t('help:catOther') },
                    ]}
                  />
                </div>

                <label className="help-field">
                  <span>{t('help:subjectLabel')}</span>
                  <input
                    type="text"
                    required
                    minLength={4}
                    maxLength={180}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder={t('help:subjectPlaceholder')}
                  />
                </label>
              </div>

              <label className="help-field">
                <span>{t('help:messageLabel')}</span>
                <textarea
                  required
                  rows={4}
                  minLength={10}
                  maxLength={4000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={t('help:messagePlaceholder')}
                />
              </label>

              <div className="help-form-actions">
                <button
                  type="submit"
                  className="auth-primary help-submit-btn"
                  disabled={isSubmitting}
                >
                  <Send size={16} />
                  <span>{isSubmitting ? t('help:submitting') : t('help:submitBtn')}</span>
                </button>
              </div>
            </form>
          )}
        </section>

        <section className="help-contact-section help-lookup-section" aria-labelledby="ticket-lookup-heading">
          <div className="help-section-header">
            <div>
              <h2 id="ticket-lookup-heading">{t('help:lookupTitle', { defaultValue: 'Tra cứu trạng thái phiếu hỗ trợ' })}</h2>
              <p>{t('help:lookupSubtitle', { defaultValue: 'Nhập mã phiếu (VD: SUP-A1B2C3) và email bạn đã dùng khi gửi yêu cầu.' })}</p>
            </div>
          </div>

          <form className="help-contact-form" onSubmit={handleLookupTicket}>
            {lookupError ? (
              <div className="auth-error-notice" role="alert">
                {lookupError}
              </div>
            ) : null}

            <div className="help-form-grid">
              <label className="help-field">
                <span>{t('help:lookupCodeLabel', { defaultValue: 'Mã phiếu hỗ trợ' })}</span>
                <input
                  type="text"
                  required
                  maxLength={20}
                  value={lookupCode}
                  onChange={(e) => setLookupCode(e.target.value.toUpperCase())}
                  placeholder="SUP-A1B2C3"
                />
              </label>
              <label className="help-field">
                <span>{t('help:emailLabel')}</span>
                <input
                  type="email"
                  required
                  maxLength={190}
                  value={lookupEmail}
                  onChange={(e) => setLookupEmail(e.target.value)}
                  placeholder={t('help:emailPlaceholder')}
                />
              </label>
            </div>

            <div className="help-form-actions">
              <button
                type="submit"
                className="auth-primary help-submit-btn"
                disabled={isLookingUp || !lookupCode.trim() || !lookupEmail.trim()}
              >
                <Search size={16} />
                <span>{isLookingUp ? t('help:lookingUp', { defaultValue: 'Đang tra cứu...' }) : t('help:lookupBtn', { defaultValue: 'Tra cứu' })}</span>
              </button>
            </div>
          </form>

          {lookupResult ? (
            <div className="help-lookup-result" role="status">
              <div className="help-lookup-result__top">
                <strong className="support-ticket-code">{lookupResult.ticketCode}</strong>
                <span className={`support-status-badge status-${lookupResult.status}`}>
                  {getTicketStatusText(lookupResult.status)}
                </span>
              </div>
              <p className="help-lookup-result__subject">{lookupResult.subject}</p>
              {lookupResult.adminReply ? (
                <div className="ticket-admin-reply">
                  <strong>{t('help:adminReplyLabel', { defaultValue: 'Phản hồi từ đội ngũ hỗ trợ:' })}</strong>
                  <p>{lookupResult.adminReply}</p>
                </div>
              ) : null}
              <small className="help-lookup-result__meta">
                {t('help:lookupCreatedAt', {
                  date: formatTicketDate(lookupResult.createdAt),
                  defaultValue: `Ngày gửi: ${formatTicketDate(lookupResult.createdAt)}`,
                })}
              </small>
            </div>
          ) : null}
        </section>
      </article>
    </main>
  )
}
