import '../../styles/core/legal-redesign.css'
import '../../styles/core/support-tickets.css'
import '../../styles/core/help-redesign.css'
import { useMemo, useRef, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  FileText,
  HelpCircle,
  KeyRound,
  LifeBuoy,
  Loader2,
  Lock,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'
import {
  TicketCategoryBadge,
  TicketCodeBadge,
  TicketPriorityPill,
  TicketStatusBadge,
  TicketThreadList,
  type SharedTicketMessage,
  type SharedTicketStatus,
} from '../../components/support/SupportTicketParts'
import { AdminSelect } from '../../components/views/admin/AdminSelect'
import { apiFetch } from '../../services/api/apiClient'
import type { AuthUser } from '../../services/api/authApi'
import {
  TICKET_LIMITS,
  normalizeTicketCode,
  validateSupportTicketCreate,
  validateTicketLookup,
  type TicketCreateErrorCode,
  type TicketLookupErrorCode,
} from '../../utils/supportTicketValidation'

type HelpSupportPageProps = {
  isAuthenticated?: boolean
  currentUser?: AuthUser | null
  onNavigate?: (path: string) => void
}

type SupportCategory = 'all' | '2fa_recovery' | 'e2ee_verify' | 'account_appeal' | 'bug_report' | 'billing' | 'other'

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
  const [createTouched, setCreateTouched] = useState<Partial<Record<'name' | 'email' | 'subject' | 'message', boolean>>>({})
  const [createSubmitted, setCreateSubmitted] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submittedTicketCode, setSubmittedTicketCode] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const subjectRef = useRef<HTMLInputElement>(null)
  const messageRef = useRef<HTMLTextAreaElement>(null)

  const [lookupCode, setLookupCode] = useState('')
  const [lookupEmail, setLookupEmail] = useState(currentUser?.email || '')
  const [lookupTouched, setLookupTouched] = useState<{ code?: boolean; email?: boolean }>({})
  const [lookupSubmitted, setLookupSubmitted] = useState(false)
  const [isLookingUp, setIsLookingUp] = useState(false)
  const [lookupError, setLookupError] = useState('')
  const [lookupResult, setLookupResult] = useState<{
    ticketCode: string
    category: string
    subject: string
    status: SharedTicketStatus
    priority?: 'normal' | 'high'
    adminReply?: string | null
    repliedAt?: string | null
    createdAt: string
    messages?: SharedTicketMessage[]
  } | null>(null)
  const lookupCodeRef = useRef<HTMLInputElement>(null)
  const lookupEmailRef = useRef<HTMLInputElement>(null)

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

  function getCreateErrorText(code?: TicketCreateErrorCode) {
    switch (code) {
      case 'nameRequired':
        return t('help:validationNameRequired', { defaultValue: 'Vui lòng nhập họ và tên' })
      case 'nameTooShort':
        return t('help:validationNameTooShort', { defaultValue: 'Họ và tên cần tối thiểu 2 ký tự' })
      case 'nameTooLong':
        return t('help:validationNameTooLong', { defaultValue: 'Họ và tên tối đa 120 ký tự' })
      case 'emailRequired':
        return t('help:validationEmailRequired', { defaultValue: 'Vui lòng nhập địa chỉ email' })
      case 'emailInvalid':
        return t('help:validationEmailInvalid', { defaultValue: 'Địa chỉ email không đúng định dạng' })
      case 'emailTooLong':
        return t('help:validationEmailTooLong', { defaultValue: 'Email tối đa 190 ký tự' })
      case 'subjectRequired':
        return t('help:validationSubjectRequired', { defaultValue: 'Vui lòng nhập tiêu đề yêu cầu' })
      case 'subjectTooShort':
        return t('help:validationSubjectTooShort', { defaultValue: 'Tiêu đề cần tối thiểu 4 ký tự' })
      case 'subjectTooLong':
        return t('help:validationSubjectTooLong', { defaultValue: 'Tiêu đề tối đa 180 ký tự' })
      case 'messageRequired':
        return t('help:validationMessageRequired', { defaultValue: 'Vui lòng nhập nội dung chi tiết' })
      case 'messageTooShort':
        return t('help:validationMessageTooShort', { min: TICKET_LIMITS.messageMin, defaultValue: `Nội dung cần tối thiểu ${TICKET_LIMITS.messageMin} ký tự` })
      case 'messageTooLong':
        return t('help:validationMessageTooLong', { max: TICKET_LIMITS.messageMax, defaultValue: `Nội dung tối đa ${TICKET_LIMITS.messageMax} ký tự` })
      default:
        return ''
    }
  }

  function getLookupErrorText(code?: TicketLookupErrorCode) {
    switch (code) {
      case 'codeRequired':
        return t('help:validationCodeRequired', { defaultValue: 'Vui lòng nhập mã phiếu hỗ trợ' })
      case 'codeInvalid':
        return t('help:validationCodeInvalid', { defaultValue: 'Mã phiếu cần có dạng SUP-XXXX (4-12 ký tự chữ/số sau SUP-)' })
      case 'emailRequired':
        return t('help:validationEmailRequired', { defaultValue: 'Vui lòng nhập địa chỉ email' })
      case 'emailInvalid':
        return t('help:validationEmailInvalid', { defaultValue: 'Địa chỉ email không đúng định dạng' })
      case 'emailTooLong':
        return t('help:validationEmailTooLong', { defaultValue: 'Email tối đa 190 ký tự' })
      default:
        return ''
    }
  }

  function getCategoryLabel(cat: string) {
    switch (cat) {
      case '2fa_recovery':
        return t('help:cat2fa')
      case 'e2ee_verify':
        return t('help:catE2ee')
      case 'account_appeal':
        return t('help:catAppeal')
      case 'bug_report':
        return t('help:catBug')
      case 'billing':
        return t('help:catBilling', { defaultValue: 'Thanh toán & Gói cước' })
      default:
        return t('help:catOther')
    }
  }

  const createValidation = validateSupportTicketCreate({ name, email, subject, message })
  const showNameErr = (createSubmitted || createTouched.name) ? getCreateErrorText(createValidation.errors.name) : ''
  const showEmailErr = (createSubmitted || createTouched.email) ? getCreateErrorText(createValidation.errors.email) : ''
  const showSubjectErr = (createSubmitted || createTouched.subject) ? getCreateErrorText(createValidation.errors.subject) : ''
  const showMessageErr = (createSubmitted || createTouched.message) ? getCreateErrorText(createValidation.errors.message) : ''

  const lookupValidation = validateTicketLookup(lookupCode, lookupEmail)
  const showLookupCodeErr = (lookupSubmitted || lookupTouched.code) ? getLookupErrorText(lookupValidation.errors.code) : ''
  const showLookupEmailErr = (lookupSubmitted || lookupTouched.email) ? getLookupErrorText(lookupValidation.errors.email) : ''

  function handleNavClick(event: React.MouseEvent<HTMLAnchorElement>, path: string) {
    if (onNavigate) {
      event.preventDefault()
      onNavigate(path)
    }
  }

  async function handleSubmitTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) return
    setCreateSubmitted(true)
    setSubmitError('')

    const check = validateSupportTicketCreate({ name, email, subject, message })
    if (!check.isValid) {
      if (check.errors.name) nameRef.current?.focus()
      else if (check.errors.email) emailRef.current?.focus()
      else if (check.errors.subject) subjectRef.current?.focus()
      else if (check.errors.message) messageRef.current?.focus()
      return
    }

    setIsSubmitting(true)
    try {
      const response = await apiFetch('/support/tickets', {
        method: 'POST',
        auth: isAuthenticated,
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: check.normalized.name,
          email: check.normalized.email,
          category: ticketCategory,
          subject: check.normalized.subject,
          message: check.normalized.message,
        }),
      })

      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(payload?.message || t('help:submitFailed'))
      }

      setSubmittedTicketCode(payload?.ticketCode || 'SUP-OK')
      setSubject('')
      setMessage('')
      setCreateSubmitted(false)
      setCreateTouched({})
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : t('help:submitFailed'))
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleLookupTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isLookingUp) return
    setLookupSubmitted(true)
    setLookupError('')

    const check = validateTicketLookup(lookupCode, lookupEmail)
    if (!check.isValid) {
      if (check.errors.code) lookupCodeRef.current?.focus()
      else if (check.errors.email) lookupEmailRef.current?.focus()
      return
    }

    setIsLookingUp(true)
    setLookupResult(null)
    try {
      const params = new URLSearchParams({
        code: check.normalizedCode,
        email: check.normalizedEmail,
      })
      const response = await apiFetch(`/support/tickets/lookup?${params.toString()}`, {
        method: 'GET',
        auth: false,
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        if (response.status === 429) {
          throw new Error(t('help:lookupRateLimited', { defaultValue: 'Bạn đã tra cứu quá nhiều lần. Vui lòng thử lại sau.' }))
        }
        if (response.status === 404) {
          throw new Error(t('help:lookupFailed', { defaultValue: 'Không tìm thấy phiếu hỗ trợ khớp với thông tin đã nhập' }))
        }
        throw new Error(payload?.message || t('help:lookupFailed', { defaultValue: 'Không tìm thấy phiếu hỗ trợ khớp với thông tin đã nhập' }))
      }
      setLookupResult(payload?.ticket || null)
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : t('help:lookupFailed', { defaultValue: 'Không tìm thấy phiếu hỗ trợ khớp với thông tin đã nhập' }))
    } finally {
      setIsLookingUp(false)
    }
  }

  function handleClearLookup() {
    setLookupResult(null)
    setLookupError('')
    setLookupSubmitted(false)
    setLookupTouched({})
    setLookupCode('')
    lookupCodeRef.current?.focus()
  }

  function formatTicketDate(value?: string) {
    if (!value) return '—'
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return '—'
    const day = String(d.getDate()).padStart(2, '0')
    const month = String(d.getMonth() + 1).padStart(2, '0')
    return `${day}/${month}/${d.getFullYear()}`
  }

  function getTicketStatusText(status: SharedTicketStatus) {
    if (status === 'closed') return t('help:statusClosed', { defaultValue: 'Đã đóng' })
    if (status === 'resolved') return t('help:statusResolved', { defaultValue: 'Đã giải quyết' })
    if (status === 'in_progress') return t('help:statusInProgress', { defaultValue: 'Đang xử lý' })
    return t('help:statusOpen', { defaultValue: 'Mới tiếp nhận' })
  }

  return (
    <main className="legal-v2-shell help-v2-shell">
      <div className="legal-v2-container">
        <div className="legal-v2-topbar">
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
              href="/support/tickets"
              onClick={(e) => handleNavClick(e, '/support/tickets')}
            >
              <Ticket size={15} aria-hidden="true" />
              <span>{t('help:trackTicketsLink', { defaultValue: 'Theo dõi phiếu hỗ trợ' })}</span>
            </a>
            <a
              className="legal-v2-pill-btn"
              href="/terms"
              onClick={(e) => handleNavClick(e, '/terms')}
            >
              <FileText size={15} aria-hidden="true" />
              <span>{t('terms:title')}</span>
            </a>
            <a
              className="legal-v2-pill-btn"
              href="/privacy"
              onClick={(e) => handleNavClick(e, '/privacy')}
            >
              <ShieldCheck size={15} aria-hidden="true" />
              <span>{t('privacy:title')}</span>
            </a>
            <div className="legal-v2-lang-slot">
              <AuthLanguageSwitcher />
            </div>
          </div>
        </div>

        <article className="legal-v2-article help-v2-article" aria-labelledby="help-title">
          <header className="legal-v2-hero">
            <div className="legal-v2-hero-main">
              <div className="legal-v2-hero-icon">
                <LifeBuoy size={28} aria-hidden="true" />
              </div>
              <div className="legal-v2-hero-copy">
                <span className="legal-v2-kicker">{t('help:kicker')}</span>
                <h1 id="help-title">{t('help:title')}</h1>
                <p>{t('help:description')}</p>
              </div>
            </div>
            <nav className="help-v2-jump-bar" aria-label={t('help:guidesLabel')}>
              <a className="help-v2-jump-link" href="#faq-section">
                <HelpCircle size={14} aria-hidden="true" />
                <span>{t('help:faqTitle')}</span>
              </a>
              <a className="help-v2-jump-link" href="#support-form-section">
                <Send size={14} aria-hidden="true" />
                <span>{t('help:formTitle')}</span>
              </a>
              <a className="help-v2-jump-link" href="#ticket-lookup-section">
                <Search size={14} aria-hidden="true" />
                <span>{t('help:lookupTitle', { defaultValue: 'Tra cứu trạng thái phiếu hỗ trợ' })}</span>
              </a>
            </nav>
          </header>

          <section className="help-v2-guides" aria-label={t('help:guidesLabel')}>
            {quickGuides.map((guide) => (
              <button
                key={guide.id}
                type="button"
                className={`help-v2-guide-card${selectedCategory === guide.category ? ' is-active' : ''}`}
                aria-pressed={selectedCategory === guide.category}
                onClick={() => {
                  setSelectedCategory((prev) => (prev === guide.category ? 'all' : guide.category))
                  setTicketCategory(guide.category)
                }}
              >
                <div className="help-v2-guide-icon">
                  <guide.icon size={20} aria-hidden="true" />
                </div>
                <div className="help-v2-guide-copy">
                  <h2>{guide.title}</h2>
                  <p>{guide.desc}</p>
                </div>
              </button>
            ))}
          </section>

          <section id="faq-section" className="help-v2-card" aria-labelledby="faq-heading">
            <div className="help-v2-card-head">
              <div className="help-v2-card-title-group">
                <span className="help-v2-card-badge" aria-hidden="true">
                  <HelpCircle size={18} />
                </span>
                <div>
                  <h2 id="faq-heading">{t('help:faqTitle')}</h2>
                  <p>{t('help:faqSubtitle')}</p>
                </div>
              </div>
              <label className="help-v2-search">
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
              <HelpCircle size={20} aria-hidden="true" />
              <span>{t('help:faqEmpty')}</span>
            </div>
          ) : (
            <div className="help-faq-list">
              {filteredFaqs.map((item) => {
                const isOpen = openFaqId === item.id
                const panelId = `${item.id}-panel`
                return (
                  <div className={`help-faq-item${isOpen ? ' is-open' : ''}`} key={item.id}>
                    <button
                      type="button"
                      className="help-faq-trigger"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                    >
                      <span>{item.question}</span>
                      <ChevronDown size={18} className="help-faq-chevron" aria-hidden="true" />
                    </button>
                    {isOpen && (
                      <div id={panelId} className="help-faq-answer">
                        {item.answer}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <div className="help-v2-lower-grid">
        <section id="support-form-section" className="help-v2-card" aria-labelledby="support-form-heading">
          <div className="help-v2-card-head">
            <div className="help-v2-card-title-group">
              <span className="help-v2-card-badge" aria-hidden="true">
                <Send size={17} />
              </span>
              <div>
                <h2 id="support-form-heading">{t('help:formTitle')}</h2>
                <p>{t('help:formSubtitle')}</p>
              </div>
            </div>
          </div>

          {submittedTicketCode ? (
            <div className="help-ticket-success" role="status">
              <div className="help-ticket-success-head">
                <CheckCircle2 size={24} aria-hidden="true" />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 200px' }}>
                  <h3>{t('help:ticketCreatedTitle')}</h3>
                  <p>{t('help:ticketCreatedDesc', { code: submittedTicketCode })}</p>
                  <TicketCodeBadge
                    code={submittedTicketCode}
                    large
                    copyAriaLabel={t('help:copyCodeAria', {
                      code: submittedTicketCode,
                      defaultValue: `Sao chép mã phiếu ${submittedTicketCode}`,
                    })}
                    copiedTitle={t('help:copiedCode', { defaultValue: 'Đã sao chép mã phiếu' })}
                  />
                </div>
              </div>
              <div className="help-ticket-success-actions">
                <a
                  className="help-reset-btn"
                  href="/support/tickets"
                  onClick={(e) => handleNavClick(e, '/support/tickets')}
                >
                  <Ticket size={14} aria-hidden="true" />
                  <span>{t('help:trackTicketsLink', { defaultValue: 'Theo dõi phiếu hỗ trợ' })}</span>
                </a>
                <button
                  type="button"
                  className="help-reset-btn"
                  onClick={() => setSubmittedTicketCode(null)}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>{t('help:sendAnother')}</span>
                </button>
              </div>
            </div>
          ) : (
            <form className="help-contact-form" onSubmit={handleSubmitTicket} noValidate>
              {submitError && (
                <div className="auth-error-notice" role="alert">
                  <AlertCircle size={16} aria-hidden="true" />
                  <span>{submitError}</span>
                </div>
              )}

              <div className="help-form-grid">
                <div className="help-field">
                  <label htmlFor="help-name"><strong>{t('help:nameLabel')} *</strong></label>
                  <input
                    ref={nameRef}
                    id="help-name"
                    type="text"
                    maxLength={TICKET_LIMITS.nameMax}
                    className={showNameErr ? 'is-invalid' : undefined}
                    aria-invalid={Boolean(showNameErr)}
                    aria-describedby={showNameErr ? 'help-name-err' : undefined}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={() => setCreateTouched((prev) => ({ ...prev, name: true }))}
                    placeholder={t('help:namePlaceholder')}
                  />
                  {showNameErr ? (
                    <span id="help-name-err" className="support-field-error" role="alert">
                      <AlertCircle size={12} aria-hidden="true" />
                      <span>{showNameErr}</span>
                    </span>
                  ) : null}
                </div>

                <div className="help-field">
                  <label htmlFor="help-email"><strong>{t('help:emailLabel')} *</strong></label>
                  <input
                    ref={emailRef}
                    id="help-email"
                    type="email"
                    maxLength={TICKET_LIMITS.emailMax}
                    className={showEmailErr ? 'is-invalid' : undefined}
                    aria-invalid={Boolean(showEmailErr)}
                    aria-describedby={showEmailErr ? 'help-email-err' : undefined}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onBlur={() => setCreateTouched((prev) => ({ ...prev, email: true }))}
                    placeholder={t('help:emailPlaceholder')}
                  />
                  {showEmailErr ? (
                    <span id="help-email-err" className="support-field-error" role="alert">
                      <AlertCircle size={12} aria-hidden="true" />
                      <span>{showEmailErr}</span>
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="help-form-grid">
                <div className="help-field">
                  <div className="help-label-row">
                    <span><strong>{t('help:categoryLabel')}</strong></span>
                  </div>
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
                      { value: 'billing', label: t('help:catBilling', { defaultValue: 'Thanh toán & Gói cước' }) },
                      { value: 'other', label: t('help:catOther') },
                    ]}
                  />
                </div>

                <div className="help-field">
                  <div className="help-label-row">
                    <label htmlFor="help-subject"><strong>{t('help:subjectLabel')} *</strong></label>
                    <span className={`support-char-counter${subject.length > TICKET_LIMITS.subjectMax ? ' is-invalid' : ''}`}>
                      {subject.length}/{TICKET_LIMITS.subjectMax}
                    </span>
                  </div>
                  <input
                    ref={subjectRef}
                    id="help-subject"
                    type="text"
                    maxLength={TICKET_LIMITS.subjectMax}
                    className={showSubjectErr ? 'is-invalid' : undefined}
                    aria-invalid={Boolean(showSubjectErr)}
                    aria-describedby={showSubjectErr ? 'help-subject-err' : undefined}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    onBlur={() => setCreateTouched((prev) => ({ ...prev, subject: true }))}
                    placeholder={t('help:subjectPlaceholder')}
                  />
                  {showSubjectErr ? (
                    <span id="help-subject-err" className="support-field-error" role="alert">
                      <AlertCircle size={12} aria-hidden="true" />
                      <span>{showSubjectErr}</span>
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="help-field">
                <div className="help-label-row">
                  <label htmlFor="help-message"><strong>{t('help:messageLabel')} *</strong></label>
                  <span className={`support-char-counter${message.length > TICKET_LIMITS.messageMax ? ' is-invalid' : ''}`}>
                    {message.length}/{TICKET_LIMITS.messageMax}
                  </span>
                </div>
                <textarea
                  ref={messageRef}
                  id="help-message"
                  rows={4}
                  maxLength={TICKET_LIMITS.messageMax}
                  className={showMessageErr ? 'is-invalid' : undefined}
                  aria-invalid={Boolean(showMessageErr)}
                  aria-describedby={showMessageErr ? 'help-message-err' : undefined}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  onBlur={() => setCreateTouched((prev) => ({ ...prev, message: true }))}
                  placeholder={t('help:messagePlaceholder')}
                />
                {showMessageErr ? (
                  <span id="help-message-err" className="support-field-error" role="alert">
                    <AlertCircle size={12} aria-hidden="true" />
                    <span>{showMessageErr}</span>
                  </span>
                ) : null}
              </div>

              <div className="help-form-actions">
                <button
                  type="submit"
                  className="auth-primary help-submit-btn"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
                  <span>{isSubmitting ? t('help:submitting') : t('help:submitBtn')}</span>
                </button>
              </div>
            </form>
          )}
        </section>

        <section id="ticket-lookup-section" className="help-v2-card" aria-labelledby="ticket-lookup-heading">
          <div className="help-v2-card-head">
            <div className="help-v2-card-title-group">
              <span className="help-v2-card-badge" aria-hidden="true">
                <Ticket size={18} />
              </span>
              <div>
                <h2 id="ticket-lookup-heading">{t('help:lookupTitle', { defaultValue: 'Tra cứu trạng thái phiếu hỗ trợ' })}</h2>
                <p>{t('help:lookupSubtitle', { defaultValue: 'Nhập mã phiếu (VD: SUP-A1B2C3) và email bạn đã dùng khi gửi yêu cầu.' })}</p>
              </div>
            </div>
          </div>

          <form className="help-contact-form" onSubmit={handleLookupTicket} noValidate>
            {lookupError ? (
              <div className="auth-error-notice" role="alert">
                <AlertCircle size={16} aria-hidden="true" />
                <span>{lookupError}</span>
              </div>
            ) : null}

            <div className="help-v2-lookup-fields">
              <div className="help-field">
                <label htmlFor="help-lookup-code"><strong>{t('help:lookupCodeLabel', { defaultValue: 'Mã phiếu hỗ trợ' })}</strong></label>
                <span id="help-lookup-code-hint" className="support-field-hint">
                  {t('help:lookupCodeHint', { defaultValue: 'Định dạng: SUP-XXXXXX (ví dụ SUP-MOCK08)' })}
                </span>
                <input
                  ref={lookupCodeRef}
                  id="help-lookup-code"
                  type="text"
                  maxLength={TICKET_LIMITS.codeMax}
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  className={showLookupCodeErr ? 'is-invalid' : undefined}
                  aria-invalid={Boolean(showLookupCodeErr)}
                  aria-describedby={showLookupCodeErr ? 'help-lookup-code-hint help-lookup-code-err' : 'help-lookup-code-hint'}
                  value={lookupCode}
                  onChange={(e) => setLookupCode(normalizeTicketCode(e.target.value))}
                  onBlur={() => setLookupTouched((prev) => ({ ...prev, code: true }))}
                  placeholder="SUP-MOCK08"
                />
                {showLookupCodeErr ? (
                  <span id="help-lookup-code-err" className="support-field-error" role="alert">
                    <AlertCircle size={12} aria-hidden="true" />
                    <span>{showLookupCodeErr}</span>
                  </span>
                ) : null}
              </div>
              <div className="help-field">
                <label htmlFor="help-lookup-email"><strong>{t('help:emailLabel')}</strong></label>
                <span id="help-lookup-email-hint" className="support-field-hint">
                  {t('help:lookupEmailHint', { defaultValue: 'Email bạn đã dùng khi gửi yêu cầu' })}
                </span>
                <input
                  ref={lookupEmailRef}
                  id="help-lookup-email"
                  type="email"
                  maxLength={TICKET_LIMITS.emailMax}
                  className={showLookupEmailErr ? 'is-invalid' : undefined}
                  aria-invalid={Boolean(showLookupEmailErr)}
                  aria-describedby={showLookupEmailErr ? 'help-lookup-email-hint help-lookup-email-err' : 'help-lookup-email-hint'}
                  value={lookupEmail}
                  onChange={(e) => setLookupEmail(e.target.value)}
                  onBlur={() => setLookupTouched((prev) => ({ ...prev, email: true }))}
                  placeholder={t('help:emailPlaceholder')}
                />
                {showLookupEmailErr ? (
                  <span id="help-lookup-email-err" className="support-field-error" role="alert">
                    <AlertCircle size={12} aria-hidden="true" />
                    <span>{showLookupEmailErr}</span>
                  </span>
                ) : null}
              </div>
            </div>

            <div className="help-lookup-actions">
              {lookupResult ? (
                <button type="button" className="help-reset-btn" onClick={handleClearLookup}>
                  <X size={15} aria-hidden="true" />
                  <span>{t('help:clearLookupBtn', { defaultValue: 'Xóa kết quả' })}</span>
                </button>
              ) : null}
              <button
                type="submit"
                className="auth-primary help-submit-btn"
                disabled={isLookingUp}
              >
                {isLookingUp ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Search size={16} aria-hidden="true" />}
                <span>{isLookingUp ? t('help:lookingUp', { defaultValue: 'Đang tra cứu' }) : t('help:lookupBtn', { defaultValue: 'Tra cứu' })}</span>
              </button>
            </div>
          </form>

          {lookupResult ? (
            <div className="help-lookup-result" role="status">
              <div className="help-lookup-result__top">
                <TicketCodeBadge
                  code={lookupResult.ticketCode}
                  large
                  copyAriaLabel={t('help:copyCodeAria', {
                    code: lookupResult.ticketCode,
                    defaultValue: `Sao chép mã phiếu ${lookupResult.ticketCode}`,
                  })}
                  copiedTitle={t('help:copiedCode', { defaultValue: 'Đã sao chép mã phiếu' })}
                />
                <div className="help-lookup-result__badges">
                  <TicketStatusBadge
                    status={lookupResult.status}
                    label={getTicketStatusText(lookupResult.status)}
                  />
                  {lookupResult.priority === 'high' ? (
                    <TicketPriorityPill label={t('help:priorityHigh', { defaultValue: 'Ưu tiên Pro' })} />
                  ) : null}
                </div>
              </div>
              <p className="help-lookup-result__subject">{lookupResult.subject}</p>
              {Array.isArray(lookupResult.messages) && lookupResult.messages.length > 0 ? (
                <TicketThreadList
                  messages={lookupResult.messages}
                  heading={t('help:ticketThreadCount', {
                    count: lookupResult.messages.length,
                    defaultValue: `Trao đổi (${lookupResult.messages.length})`,
                  })}
                  adminLabel={t('help:adminReplyLabel', { defaultValue: 'Đội ngũ hỗ trợ' }).replace(/:$/, '')}
                  userLabel={t('help:userReplyLabel', { defaultValue: 'Bạn' })}
                  formatTime={formatTicketDate}
                />
              ) : lookupResult.adminReply ? (
                <div className="ticket-admin-reply is-admin">
                  <strong>{t('help:adminReplyLabel', { defaultValue: 'Phản hồi từ đội ngũ hỗ trợ:' })}</strong>
                  <p>{lookupResult.adminReply}</p>
                </div>
              ) : null}
              <div className="help-lookup-result__footer">
                <TicketCategoryBadge
                  category={lookupResult.category}
                  label={getCategoryLabel(lookupResult.category)}
                />
                <small className="help-lookup-result__meta" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Calendar size={12} aria-hidden="true" />
                  <span>{formatTicketDate(lookupResult.createdAt)}</span>
                </small>
              </div>
            </div>
          ) : null}
        </section>
        </div>
        </article>
      </div>
    </main>
  )
}
