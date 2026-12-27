import '../../styles/core/legal-redesign.css'
import '../../styles/core/new-pages-redesign.css'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  LifeBuoy,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Ticket,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'
import { apiFetch } from '../../services/api/apiClient'
import type { AuthUser } from '../../services/api/authApi'

type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed'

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
  const [isLookingUp, setIsLookingUp] = useState(false)
  const [lookupError, setLookupError] = useState('')
  const [lookupResult, setLookupResult] = useState<TicketRecord | null>(null)

  const loadMyTickets = useCallback(async () => {
    if (!isAuthenticated) return
    setIsLoading(true)
    setLoadError('')
    try {
      const response = await apiFetch('/support/tickets/me', { method: 'GET', auth: true })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(payload?.message || t('help:ticketsLoadErr', { defaultValue: 'Không thể tải danh sách phiếu hỗ trợ!' }))
      }
      setTickets(Array.isArray(payload?.tickets) ? payload.tickets : [])
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t('help:ticketsLoadErr', { defaultValue: 'Không thể tải danh sách phiếu hỗ trợ!' }))
    } finally {
      setIsLoading(false)
    }
  }, [isAuthenticated, t])

  useEffect(() => {
    void loadMyTickets()
  }, [loadMyTickets])

  async function handleLookup(event: FormEvent<HTMLFormElement>) {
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
    <main className="legal-shell">
      <div className="auth-top-controls">
        <AuthLanguageSwitcher />
      </div>

      <article className="legal-document help-document" aria-labelledby="tickets-page-title">
        <div className="legal-top-bar">
          <a className="legal-back-link" href="/help" onClick={(e) => navigate('/help', e)}>
            <ArrowLeft size={18} />
            {t('help:title')}
          </a>
          <div className="legal-nav-links">
            <a className="legal-back-link" href="/help" onClick={(e) => navigate('/help', e)}>
              <Plus size={15} />
              {t('help:submitNewTicket', { defaultValue: 'Gửi phiếu mới' })}
            </a>
          </div>
        </div>

        <header className="legal-hero">
          <div className="legal-icon">
            <Ticket size={28} />
          </div>
          <div>
            <span className="section-kicker">{t('help:kicker')}</span>
            <h1 id="tickets-page-title">{t('help:ticketsPageTitle', { defaultValue: 'Theo dõi phiếu hỗ trợ' })}</h1>
            <p>{t('help:ticketsPageSubtitle', { defaultValue: 'Xem tiến độ xử lý các yêu cầu hỗ trợ đã gửi hoặc tra cứu bằng mã phiếu.' })}</p>
          </div>
        </header>

        <section className="help-contact-section" aria-labelledby="ticket-lookup-title">
          <div className="help-section-header">
            <div>
              <h2 id="ticket-lookup-title">{t('help:lookupTitle', { defaultValue: 'Tra cứu nhanh bằng mã phiếu' })}</h2>
              <p>{t('help:lookupSubtitle', { defaultValue: 'Nhập mã phiếu (VD: SUP-A1B2C3) và email bạn đã dùng khi gửi yêu cầu.' })}</p>
            </div>
          </div>

          <form className="help-contact-form" onSubmit={handleLookup}>
            {lookupError ? (
              <div className="auth-error-notice" role="alert">{lookupError}</div>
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
              <button type="submit" className="auth-primary help-submit-btn" disabled={isLookingUp}>
                {isLookingUp ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
                <span>{isLookingUp ? t('help:lookingUp', { defaultValue: 'Đang tra cứu...' }) : t('help:lookupBtn', { defaultValue: 'Tra cứu' })}</span>
              </button>
            </div>
          </form>

          {lookupResult ? (
            <div className="help-lookup-result" role="status">
              <div className="help-lookup-result__top">
                <strong className="support-ticket-code">{lookupResult.ticketCode}</strong>
                <span className={`support-status-badge status-${lookupResult.status}`}>
                  {getStatusLabel(lookupResult.status)}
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
                {getCategoryLabel(lookupResult.category)} · {formatDateDdMmYyyy(lookupResult.createdAt)}
              </small>
            </div>
          ) : null}
        </section>

        {isAuthenticated ? (
          <section className="help-contact-section help-lookup-section" aria-labelledby="my-tickets-title">
            <div className="help-section-header">
              <div>
                <h2 id="my-tickets-title">{t('help:myTicketsTitle', { defaultValue: 'Phiếu hỗ trợ của tôi' })}</h2>
                <p>{t('help:myTicketsSubtitle', { defaultValue: 'Danh sách các yêu cầu đã gửi từ tài khoản hiện tại.' })}</p>
              </div>
              <button
                type="button"
                className="feed-refresh-btn"
                disabled={isLoading}
                onClick={() => void loadMyTickets()}
              >
                <RefreshCw size={15} className={isLoading ? 'animate-spin' : undefined} />
                <span>{t('help:refresh', { defaultValue: 'Làm mới' })}</span>
              </button>
            </div>

            <div className="help-filter-pills" role="tablist">
              {(['all', 'open', 'in_progress', 'resolved'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === status}
                  className={`help-filter-pill${statusFilter === status ? ' is-active' : ''}`}
                  onClick={() => setStatusFilter(status)}
                >
                  {status === 'all' ? t('help:catAll') : getStatusLabel(status)}
                </button>
              ))}
            </div>

            {isLoading ? (
              <div
                className="tickets-list-grid"
                role="status"
                aria-busy="true"
                aria-label={t('help:loadingTickets', { defaultValue: 'Đang tải phiếu hỗ trợ...' })}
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
              <div className="auth-error-notice" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                <span>{loadError}</span>
                <button
                  type="button"
                  className="feed-refresh-btn"
                  disabled={isLoading}
                  onClick={() => void loadMyTickets()}
                >
                  <RefreshCw size={14} />
                  <span>{t('help:retry', { defaultValue: 'Thử lại' })}</span>
                </button>
              </div>
            ) : filteredTickets.length === 0 ? (
              <div className="help-faq-empty">
                <LifeBuoy size={18} />
                <span>{t('help:emptyTickets', { defaultValue: 'Chưa có phiếu hỗ trợ nào trong mục này.' })}</span>
              </div>
            ) : (
              <div className="tickets-list-grid">
                {filteredTickets.map((ticket) => (
                  <article className="ticket-card" key={ticket.ticketCode}>
                    <div className="ticket-card__top">
                      <span className="support-ticket-code">{ticket.ticketCode}</span>
                      <span className={`support-status-badge status-${ticket.status}`}>
                        {ticket.status === 'resolved' ? <CheckCircle2 size={12} /> : <Clock size={12} />}
                        <span>{getStatusLabel(ticket.status)}</span>
                      </span>
                    </div>
                    <h3>{ticket.subject}</h3>
                    {ticket.message ? <p>{ticket.message}</p> : null}
                    {ticket.adminReply ? (
                      <div className="ticket-admin-reply">
                        <strong>{t('help:adminReplyLabel', { defaultValue: 'Phản hồi từ đội ngũ hỗ trợ:' })}</strong>
                        <p>{ticket.adminReply}</p>
                        {ticket.repliedAt ? <small>{formatDateDdMmYyyy(ticket.repliedAt)}</small> : null}
                      </div>
                    ) : null}
                    <div className="ticket-card__meta">
                      <span className={`support-category-badge cat-${ticket.category}`}>
                        {getCategoryLabel(ticket.category)}
                      </span>
                      <small>{formatDateDdMmYyyy(ticket.createdAt)}</small>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : null}
      </article>
    </main>
  )
}
