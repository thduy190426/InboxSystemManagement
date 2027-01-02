import '../../styles/core/legal-redesign.css'
import '../../styles/core/new-pages-redesign.css'
import '../../styles/core/support-tickets.css'
import '../../styles/core/help-redesign.css'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock3,
  Inbox,
  Layers,
  LifeBuoy,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Ticket,
  X,
  XCircle,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'
import {
  TicketCategoryBadge,
  TicketCodeBadge,
  TicketPriorityPill,
  TicketStatusBadge,
  TicketThreadList,
} from '../../components/support/SupportTicketParts'
import { apiFetch } from '../../services/api/apiClient'
import type { AuthUser } from '../../services/api/authApi'
import {
  TICKET_LIMITS,
  normalizeTicketCode,
  validateTicketLookup,
  validateTicketReply,
  type TicketLookupErrorCode,
} from '../../utils/supportTicketValidation'

type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed'

type TicketMessage = {
  id: number
  senderRole: 'user' | 'admin'
  body: string
  createdAt: string
}

type TicketRecord = {
  ticketCode: string
  category: string
  subject: string
  message?: string
  status: TicketStatus
  priority?: 'normal' | 'high'
  adminReply?: string | null
  repliedAt?: string | null
  closedAt?: string | null
  createdAt: string
  messages?: TicketMessage[]
}

type SupportTicketsPageProps = {
  isAuthenticated?: boolean
  currentUser?: AuthUser | null
  onNavigate?: (path: string) => void
}

function formatDateDdMmYyyy(value?: string): string {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

export function SupportTicketsPage({
  isAuthenticated = false,
  currentUser = null,
  onNavigate,
}: SupportTicketsPageProps) {
  const { t } = useTranslation(['help'])
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all')
  const [tickets, setTickets] = useState<TicketRecord[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [loadError, setLoadError] = useState('')

  const [lookupCode, setLookupCode] = useState('')
  const [lookupEmail, setLookupEmail] = useState(currentUser?.email || '')
  const [lookupTouched, setLookupTouched] = useState<{ code?: boolean; email?: boolean }>({})
  const [lookupSubmitted, setLookupSubmitted] = useState(false)
  const [isLookingUp, setIsLookingUp] = useState(false)
  const [lookupError, setLookupError] = useState('')
  const [lookupResult, setLookupResult] = useState<TicketRecord | null>(null)
  const lookupCodeRef = useRef<HTMLInputElement>(null)
  const lookupEmailRef = useRef<HTMLInputElement>(null)

  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({})
  const [replyErrors, setReplyErrors] = useState<Record<string, string>>({})
  const [busyActionCode, setBusyActionCode] = useState<string | null>(null)
  const [ticketFeedback, setTicketFeedback] = useState<Record<string, { tone: 'info' | 'error'; text: string }>>({})

  const loadMyTickets = useCallback(async () => {
    if (!isAuthenticated) return
    setIsLoading(true)
    setLoadError('')
    try {
      const response = await apiFetch('/support/tickets/me', { method: 'GET', auth: true })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(payload?.message || t('help:ticketsLoadErr', { defaultValue: 'Không thể tải danh sách phiếu hỗ trợ' }))
      }
      setTickets(Array.isArray(payload?.tickets) ? payload.tickets : [])
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t('help:ticketsLoadErr', { defaultValue: 'Không thể tải danh sách phiếu hỗ trợ' }))
    } finally {
      setIsLoading(false)
    }
  }, [isAuthenticated, t])

  useEffect(() => {
    void loadMyTickets()
  }, [loadMyTickets])

  const getLookupErrorText = (code?: TicketLookupErrorCode) => {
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

  const lookupValidation = validateTicketLookup(lookupCode, lookupEmail)
  const showLookupCodeErr = (lookupSubmitted || lookupTouched.code) ? getLookupErrorText(lookupValidation.errors.code) : ''
  const showLookupEmailErr = (lookupSubmitted || lookupTouched.email) ? getLookupErrorText(lookupValidation.errors.email) : ''

  async function handleLookup(event: FormEvent<HTMLFormElement>) {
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

  async function handleSendTicketReply(ticketCode: string) {
    if (busyActionCode) return
    const check = validateTicketReply(replyDrafts[ticketCode] || '', { required: true })
    if (!check.isValid) {
      const errText =
        check.error === 'replyTooLong'
          ? t('help:validationReplyTooLong', { defaultValue: 'Nội dung phản hồi tối đa 2000 ký tự' })
          : check.error === 'replyTooShort'
            ? t('help:validationReplyTooShort', { defaultValue: 'Nội dung phản hồi cần tối thiểu 2 ký tự' })
            : t('help:validationReplyRequired', { defaultValue: 'Vui lòng nhập nội dung phản hồi' })
      setReplyErrors((prev) => ({ ...prev, [ticketCode]: errText }))
      return
    }

    setBusyActionCode(`reply:${ticketCode}`)
    setReplyErrors((prev) => {
      const next = { ...prev }
      delete next[ticketCode]
      return next
    })
    setTicketFeedback((prev) => {
      const next = { ...prev }
      delete next[ticketCode]
      return next
    })
    try {
      const response = await apiFetch(`/support/tickets/${encodeURIComponent(ticketCode)}/replies`, {
        method: 'POST',
        auth: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: check.trimmed }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(payload?.message || t('help:ticketReplyFailed', { defaultValue: 'Không thể gửi phản hồi' }))
      }
      const addedReply: TicketMessage | null = payload?.reply || null
      const nextStatus: TicketStatus | undefined = payload?.status
      setTickets((prev) =>
        prev.map((item) =>
          item.ticketCode === ticketCode
            ? {
                ...item,
                status: nextStatus || item.status,
                messages: addedReply ? [...(item.messages || []), addedReply] : item.messages,
              }
            : item,
        ),
      )
      setReplyDrafts((prev) => ({ ...prev, [ticketCode]: '' }))
      setTicketFeedback((prev) => ({
        ...prev,
        [ticketCode]: {
          tone: 'info',
          text: t('help:ticketReplySent', { defaultValue: 'Đã gửi phản hồi' }),
        },
      }))
    } catch (err) {
      setTicketFeedback((prev) => ({
        ...prev,
        [ticketCode]: {
          tone: 'error',
          text: err instanceof Error ? err.message : t('help:ticketReplyFailed', { defaultValue: 'Không thể gửi phản hồi' }),
        },
      }))
    } finally {
      setBusyActionCode(null)
    }
  }

  async function handleCloseTicket(ticketCode: string) {
    if (busyActionCode) return
    setBusyActionCode(`close:${ticketCode}`)
    try {
      const response = await apiFetch(`/support/tickets/${encodeURIComponent(ticketCode)}/close`, {
        method: 'POST',
        auth: true,
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(payload?.message || t('help:ticketCloseFailed', { defaultValue: 'Không thể đóng phiếu hỗ trợ' }))
      }
      setTickets((prev) =>
        prev.map((item) =>
          item.ticketCode === ticketCode
            ? { ...item, status: 'closed', closedAt: new Date().toISOString() }
            : item,
        ),
      )
      setTicketFeedback((prev) => ({
        ...prev,
        [ticketCode]: {
          tone: 'info',
          text: t('help:ticketClosedSuccess', { defaultValue: 'Đã đóng phiếu hỗ trợ' }),
        },
      }))
    } catch (err) {
      setTicketFeedback((prev) => ({
        ...prev,
        [ticketCode]: {
          tone: 'error',
          text: err instanceof Error ? err.message : t('help:ticketCloseFailed', { defaultValue: 'Không thể đóng phiếu hỗ trợ' }),
        },
      }))
    } finally {
      setBusyActionCode(null)
    }
  }

  function getStatusLabel(status: TicketStatus) {
    if (status === 'closed') return t('help:statusClosed', { defaultValue: 'Đã đóng' })
    if (status === 'resolved') return t('help:statusResolved', { defaultValue: 'Đã giải quyết' })
    if (status === 'in_progress') return t('help:statusInProgress', { defaultValue: 'Đang xử lý' })
    return t('help:statusOpen', { defaultValue: 'Mới tiếp nhận' })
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

  function navigate(path: string, event?: React.MouseEvent<HTMLAnchorElement>) {
    if (onNavigate) {
      event?.preventDefault()
      onNavigate(path)
    }
  }

  const filteredTickets = tickets.filter(
    (item) => statusFilter === 'all' || item.status === statusFilter,
  )

  return (
    <main className="legal-v2-shell help-v2-shell">
      <div className="legal-v2-container">
        <div className="legal-v2-topbar">
          <a className="legal-v2-pill-btn legal-v2-pill-btn--back" href="/help" onClick={(e) => navigate('/help', e)}>
            <ArrowLeft size={16} aria-hidden="true" />
            <span>{t('help:title')}</span>
          </a>
          <div className="legal-v2-topbar-right">
            <a className="legal-v2-pill-btn" href="/help" onClick={(e) => navigate('/help', e)}>
              <Plus size={15} aria-hidden="true" />
              <span>{t('help:submitNewTicket', { defaultValue: 'Gửi phiếu mới' })}</span>
            </a>
            <div className="legal-v2-lang-slot">
              <AuthLanguageSwitcher />
            </div>
          </div>
        </div>

        <article className="legal-v2-article help-v2-article" aria-labelledby="tickets-page-title">
          <header className="legal-v2-hero">
            <div className="legal-v2-hero-main">
              <div className="legal-v2-hero-icon">
                <Ticket size={28} aria-hidden="true" />
              </div>
              <div className="legal-v2-hero-copy">
                <span className="legal-v2-kicker">{t('help:kicker')}</span>
                <h1 id="tickets-page-title">{t('help:ticketsPageTitle', { defaultValue: 'Theo dõi phiếu hỗ trợ' })}</h1>
                <p>{t('help:ticketsPageSubtitle', { defaultValue: 'Xem tiến độ xử lý các yêu cầu hỗ trợ đã gửi hoặc tra cứu bằng mã phiếu.' })}</p>
              </div>
            </div>
          </header>

          <section className="help-v2-card" aria-labelledby="ticket-lookup-title">
            <div className="help-v2-card-head">
              <div className="help-v2-card-title-group">
                <span className="help-v2-card-badge" aria-hidden="true">
                  <Search size={17} />
                </span>
                <div>
                  <h2 id="ticket-lookup-title">{t('help:lookupTitle', { defaultValue: 'Tra cứu nhanh bằng mã phiếu' })}</h2>
                  <p>{t('help:lookupSubtitle', { defaultValue: 'Nhập mã phiếu (VD: SUP-A1B2C3) và email bạn đã dùng khi gửi yêu cầu.' })}</p>
                </div>
              </div>
            </div>

          <form className="help-contact-form" onSubmit={handleLookup} noValidate>
            {lookupError ? (
              <div className="auth-error-notice" role="alert">
                <AlertCircle size={16} aria-hidden="true" />
                <span>{lookupError}</span>
              </div>
            ) : null}
            <div className="help-form-grid">
              <div className="help-field">
                <label htmlFor="lookup-ticket-code">
                  <strong>{t('help:lookupCodeLabel', { defaultValue: 'Mã phiếu hỗ trợ' })}</strong>
                </label>
                <span id="lookup-code-hint" className="support-field-hint">
                  {t('help:lookupCodeHint', { defaultValue: 'Định dạng: SUP-XXXXXX (ví dụ SUP-MOCK08)' })}
                </span>
                <input
                  ref={lookupCodeRef}
                  id="lookup-ticket-code"
                  type="text"
                  maxLength={TICKET_LIMITS.codeMax}
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  className={showLookupCodeErr ? 'is-invalid' : undefined}
                  aria-invalid={Boolean(showLookupCodeErr)}
                  aria-describedby={showLookupCodeErr ? 'lookup-code-hint lookup-code-err' : 'lookup-code-hint'}
                  value={lookupCode}
                  onChange={(e) => setLookupCode(normalizeTicketCode(e.target.value))}
                  onBlur={() => setLookupTouched((prev) => ({ ...prev, code: true }))}
                  placeholder="SUP-MOCK08"
                />
                {showLookupCodeErr ? (
                  <span id="lookup-code-err" className="support-field-error" role="alert">
                    <AlertCircle size={12} aria-hidden="true" />
                    <span>{showLookupCodeErr}</span>
                  </span>
                ) : null}
              </div>

              <div className="help-field">
                <label htmlFor="lookup-ticket-email">
                  <strong>{t('help:emailLabel')}</strong>
                </label>
                <span id="lookup-email-hint" className="support-field-hint">
                  {t('help:lookupEmailHint', { defaultValue: 'Email bạn đã dùng khi gửi yêu cầu' })}
                </span>
                <input
                  ref={lookupEmailRef}
                  id="lookup-ticket-email"
                  type="email"
                  maxLength={TICKET_LIMITS.emailMax}
                  autoComplete="email"
                  className={showLookupEmailErr ? 'is-invalid' : undefined}
                  aria-invalid={Boolean(showLookupEmailErr)}
                  aria-describedby={showLookupEmailErr ? 'lookup-email-hint lookup-email-err' : 'lookup-email-hint'}
                  value={lookupEmail}
                  onChange={(e) => setLookupEmail(e.target.value)}
                  onBlur={() => setLookupTouched((prev) => ({ ...prev, email: true }))}
                  placeholder={t('help:emailPlaceholder')}
                />
                {showLookupEmailErr ? (
                  <span id="lookup-email-err" className="support-field-error" role="alert">
                    <AlertCircle size={12} aria-hidden="true" />
                    <span>{showLookupEmailErr}</span>
                  </span>
                ) : null}
              </div>
            </div>
            <div className="help-lookup-actions help-v2-inline-actions">
              {lookupResult ? (
                <button type="button" className="help-reset-btn" onClick={handleClearLookup}>
                  <X size={15} aria-hidden="true" />
                  <span>{t('help:clearLookupBtn', { defaultValue: 'Xóa kết quả' })}</span>
                </button>
              ) : null}
              <button type="submit" className="auth-primary help-submit-btn" disabled={isLookingUp}>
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
                    label={getStatusLabel(lookupResult.status)}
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
                  formatTime={formatDateDdMmYyyy}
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
                  <span>{formatDateDdMmYyyy(lookupResult.createdAt)}</span>
                </small>
              </div>
            </div>
          ) : null}
        </section>

        {isAuthenticated ? (
          <section className="help-v2-card" aria-labelledby="my-tickets-title">
            <div className="help-v2-card-head">
              <div className="help-v2-card-title-group">
                <span className="help-v2-card-badge" aria-hidden="true">
                  <Ticket size={17} />
                </span>
                <div>
                  <h2 id="my-tickets-title">{t('help:myTicketsTitle', { defaultValue: 'Phiếu hỗ trợ của tôi' })}</h2>
                  <p>{t('help:myTicketsSubtitle', { defaultValue: 'Danh sách các yêu cầu đã gửi từ tài khoản hiện tại.' })}</p>
                </div>
              </div>
              <button
                type="button"
                className="help-reset-btn"
                disabled={isLoading}
                onClick={() => void loadMyTickets()}
              >
                <RefreshCw size={15} className={isLoading ? 'animate-spin' : undefined} aria-hidden="true" />
                <span>{t('help:refresh', { defaultValue: 'Làm mới' })}</span>
              </button>
            </div>

            <div className="help-filter-pills" role="tablist">
              {(
                [
                  { id: 'all', icon: Layers, label: t('help:catAll') },
                  { id: 'open', icon: Inbox, label: getStatusLabel('open') },
                  { id: 'in_progress', icon: Clock3, label: getStatusLabel('in_progress') },
                  { id: 'resolved', icon: CheckCircle2, label: getStatusLabel('resolved') },
                  { id: 'closed', icon: XCircle, label: getStatusLabel('closed') },
                ] as const
              ).map((pill) => {
                const Icon = pill.icon
                return (
                  <button
                    key={pill.id}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === pill.id}
                    className={`help-filter-pill${statusFilter === pill.id ? ' is-active' : ''}`}
                    onClick={() => setStatusFilter(pill.id)}
                  >
                    <Icon size={13} aria-hidden="true" />
                    <span>{pill.label}</span>
                  </button>
                )
              })}
            </div>

            {isLoading ? (
              <div
                className="tickets-list-grid"
                role="status"
                aria-busy="true"
                aria-label={t('help:loadingTickets', { defaultValue: 'Đang tải phiếu hỗ trợ' })}
              >
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div className="ticket-card ticket-card-skeleton" key={idx}>
                    <div className="ticket-card__top">
                      <span className="skeleton-loader ticket-skeleton-line is-code" />
                      <span className="skeleton-loader ticket-skeleton-line is-badge" />
                    </div>
                    <span className="skeleton-loader ticket-skeleton-line is-title" />
                    <span className="skeleton-loader ticket-skeleton-line is-short" />
                  </div>
                ))}
              </div>
            ) : loadError ? (
              <div className="auth-error-notice" role="alert" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <AlertCircle size={16} aria-hidden="true" />
                  <span>{loadError}</span>
                </span>
                <button
                  type="button"
                  className="feed-refresh-btn"
                  disabled={isLoading}
                  onClick={() => void loadMyTickets()}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>{t('help:retry', { defaultValue: 'Thử lại' })}</span>
                </button>
              </div>
            ) : filteredTickets.length === 0 ? (
              <div className="help-faq-empty">
                <LifeBuoy size={18} aria-hidden="true" />
                <span>{t('help:emptyTickets', { defaultValue: 'Chưa có phiếu hỗ trợ nào trong mục này.' })}</span>
              </div>
            ) : (
              <div className="tickets-list-grid">
                {filteredTickets.map((ticket) => {
                  const draft = replyDrafts[ticket.ticketCode] || ''
                  const replyErr = replyErrors[ticket.ticketCode] || ''
                  const feedback = ticketFeedback[ticket.ticketCode]
                  const replyErrId = `reply-err-${ticket.ticketCode}`
                  return (
                    <article className="ticket-card" key={ticket.ticketCode}>
                      <div className="ticket-card__top">
                        <TicketCodeBadge
                          code={ticket.ticketCode}
                          copyAriaLabel={t('help:copyCodeAria', {
                            code: ticket.ticketCode,
                            defaultValue: `Sao chép mã phiếu ${ticket.ticketCode}`,
                          })}
                          copiedTitle={t('help:copiedCode', { defaultValue: 'Đã sao chép mã phiếu' })}
                        />
                        <div className="ticket-card__status-group">
                          <TicketStatusBadge
                            status={ticket.status}
                            label={getStatusLabel(ticket.status)}
                          />
                          {ticket.priority === 'high' ? (
                            <TicketPriorityPill label={t('help:priorityHigh', { defaultValue: 'Ưu tiên Pro' })} />
                          ) : null}
                        </div>
                      </div>
                      <h3>{ticket.subject}</h3>
                      {ticket.message && !(Array.isArray(ticket.messages) && ticket.messages.some((m) => m.senderRole === 'user' && m.body.trim() === ticket.message!.trim())) ? (
                        <p>{ticket.message}</p>
                      ) : null}
                      {Array.isArray(ticket.messages) && ticket.messages.length > 0 ? (
                        <TicketThreadList
                          messages={ticket.messages}
                          heading={t('help:ticketThreadCount', {
                            count: ticket.messages.length,
                            defaultValue: `Trao đổi (${ticket.messages.length})`,
                          })}
                          adminLabel={t('help:adminReplyLabel', { defaultValue: 'Đội ngũ hỗ trợ' }).replace(/:$/, '')}
                          userLabel={t('help:userReplyLabel', { defaultValue: 'Bạn' })}
                          formatTime={formatDateDdMmYyyy}
                        />
                      ) : ticket.adminReply ? (
                        <div className="ticket-admin-reply is-admin">
                          <strong>{t('help:adminReplyLabel', { defaultValue: 'Phản hồi từ đội ngũ hỗ trợ:' })}</strong>
                          <p>{ticket.adminReply}</p>
                          {ticket.repliedAt ? <small>{formatDateDdMmYyyy(ticket.repliedAt)}</small> : null}
                        </div>
                      ) : null}

                      {feedback ? (
                        <p className={`support-ticket-feedback is-${feedback.tone}`} role="status">
                          {feedback.tone === 'error'
                            ? <AlertCircle size={13} aria-hidden="true" />
                            : <CheckCircle2 size={13} aria-hidden="true" />}
                          <span>{feedback.text}</span>
                        </p>
                      ) : null}

                      {ticket.status !== 'closed' ? (
                        <div className="support-reply-wrap">
                          <div className="support-reply-inline">
                            <input
                              type="text"
                              className={`support-reply-input${replyErr ? ' is-invalid' : ''}`}
                              maxLength={TICKET_LIMITS.replyMax}
                              value={draft}
                              aria-invalid={Boolean(replyErr)}
                              aria-describedby={replyErr ? replyErrId : undefined}
                              aria-label={t('help:ticketReplyPlaceholder', {
                                defaultValue: 'Viết phản hồi bổ sung cho đội ngũ hỗ trợ',
                              })}
                              onChange={(e) => {
                                const val = e.target.value
                                setReplyDrafts((prev) => ({ ...prev, [ticket.ticketCode]: val }))
                                if (replyErr) {
                                  const check = validateTicketReply(val, { required: true })
                                  if (check.isValid) {
                                    setReplyErrors((prev) => {
                                      const next = { ...prev }
                                      delete next[ticket.ticketCode]
                                      return next
                                    })
                                  }
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                  e.preventDefault()
                                  void handleSendTicketReply(ticket.ticketCode)
                                }
                              }}
                              placeholder={t('help:ticketReplyPlaceholder', {
                                defaultValue: 'Viết phản hồi bổ sung cho đội ngũ hỗ trợ',
                              })}
                              disabled={Boolean(busyActionCode)}
                            />
                            <button
                              type="button"
                              className="support-action-btn reopen"
                              disabled={Boolean(busyActionCode)}
                              onClick={() => void handleSendTicketReply(ticket.ticketCode)}
                            >
                              {busyActionCode === `reply:${ticket.ticketCode}` ? (
                                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                              ) : (
                                <Send size={14} aria-hidden="true" />
                              )}
                              <span>{t('help:sendReplyBtn', { defaultValue: 'Gửi' })}</span>
                            </button>
                          </div>
                          {replyErr ? (
                            <span id={replyErrId} className="support-field-error" role="alert">
                              <AlertCircle size={12} aria-hidden="true" />
                              <span>{replyErr}</span>
                            </span>
                          ) : null}
                          <div className="support-reply-actions-row">
                            <span className={`support-char-counter${draft.length > TICKET_LIMITS.replyMax ? ' is-invalid' : ''}`} style={{ marginLeft: 0 }}>
                              {draft.length}/{TICKET_LIMITS.replyMax}
                            </span>
                            <button
                              type="button"
                              className="support-action-btn close"
                              disabled={Boolean(busyActionCode)}
                              onClick={() => void handleCloseTicket(ticket.ticketCode)}
                            >
                              {busyActionCode === `close:${ticket.ticketCode}` ? (
                                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                              ) : (
                                <XCircle size={13} aria-hidden="true" />
                              )}
                              <span>{t('help:closeTicketBtn', { defaultValue: 'Đóng phiếu hỗ trợ' })}</span>
                            </button>
                          </div>
                        </div>
                      ) : null}
                      <div className="ticket-card__meta">
                        <TicketCategoryBadge
                          category={ticket.category}
                          label={getCategoryLabel(ticket.category)}
                        />
                        <small>
                          <Calendar size={12} aria-hidden="true" />
                          <span>{formatDateDdMmYyyy(ticket.createdAt)}</span>
                        </small>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        ) : null}
        </article>
      </div>
    </main>
  )
}
