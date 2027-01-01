import '../../styles/core/legal-redesign.css'
import '../../styles/core/support-tickets.css'
import { useRef, useState, type FormEvent, type MouseEvent } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Loader2,
  Send,
  ShieldAlert,
  Ticket,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'
import { TicketCodeBadge } from '../../components/support/SupportTicketParts'
import { apiFetch } from '../../services/api/apiClient'
import type { AuthUser } from '../../services/api/authApi'
import {
  TICKET_LIMITS,
  validateSupportTicketCreate,
  type TicketCreateErrorCode,
} from '../../utils/supportTicketValidation'

type BanAppealPageProps = {
  isAuthenticated?: boolean
  currentUser?: AuthUser | null
  initialEmail?: string
  onNavigate?: (path: string) => void
}

export function BanAppealPage({
  isAuthenticated = false,
  currentUser = null,
  initialEmail = '',
  onNavigate,
}: BanAppealPageProps) {
  const { t } = useTranslation(['help', 'common'])
  const [name, setName] = useState(currentUser?.displayName || currentUser?.fullName || '')
  const [email, setEmail] = useState(currentUser?.email || initialEmail || '')
  const [subject, setSubject] = useState('')
  const [details, setDetails] = useState('')
  const [touched, setTouched] = useState<Partial<Record<'name' | 'email' | 'subject' | 'message', boolean>>>({})
  const [submitted, setSubmitted] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [submittedCode, setSubmittedCode] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const subjectRef = useRef<HTMLInputElement>(null)
  const detailsRef = useRef<HTMLTextAreaElement>(null)

  const go = (path: string, event?: MouseEvent<HTMLAnchorElement>) => {
    if (onNavigate) {
      event?.preventDefault()
      onNavigate(path)
    }
  }

  function getErrorText(code?: TicketCreateErrorCode) {
    switch (code) {
      case 'nameRequired':
        return t('common:appealPage.nameRequired', { defaultValue: 'Vui lòng nhập họ tên đầy đủ' })
      case 'nameTooShort':
        return t('help:validationNameTooShort', { defaultValue: 'Họ và tên cần tối thiểu 2 ký tự' })
      case 'nameTooLong':
        return t('help:validationNameTooLong', { defaultValue: 'Họ và tên tối đa 120 ký tự' })
      case 'emailRequired':
        return t('help:validationEmailRequired', { defaultValue: 'Vui lòng nhập địa chỉ email' })
      case 'emailInvalid':
        return t('common:appealPage.emailInvalid', { defaultValue: 'Vui lòng nhập địa chỉ email tài khoản hợp lệ' })
      case 'emailTooLong':
        return t('help:validationEmailTooLong', { defaultValue: 'Email tối đa 190 ký tự' })
      case 'subjectTooShort':
        return t('help:validationSubjectTooShort', { defaultValue: 'Tiêu đề cần tối thiểu 4 ký tự' })
      case 'subjectTooLong':
        return t('help:validationSubjectTooLong', { defaultValue: 'Tiêu đề tối đa 180 ký tự' })
      case 'messageRequired':
      case 'messageTooShort':
        return t('common:appealPage.detailsMinErr', { defaultValue: 'Vui lòng trình bày chi tiết lý do kháng nghị (tối thiểu 15 ký tự)' })
      case 'messageTooLong':
        return t('help:validationMessageTooLong', { max: TICKET_LIMITS.appealMessageMax, defaultValue: `Nội dung tối đa ${TICKET_LIMITS.appealMessageMax} ký tự` })
      default:
        return ''
    }
  }

  const check = validateSupportTicketCreate(
    { name, email, subject, message: details },
    {
      requireSubject: false,
      messageMin: TICKET_LIMITS.appealMessageMin,
      messageMax: TICKET_LIMITS.appealMessageMax,
    },
  )

  const showNameErr = (submitted || touched.name) ? getErrorText(check.errors.name) : ''
  const showEmailErr = (submitted || touched.email) ? getErrorText(check.errors.email) : ''
  const showSubjectErr = (submitted || touched.subject) ? getErrorText(check.errors.subject) : ''
  const showDetailsErr = (submitted || touched.message) ? getErrorText(check.errors.message) : ''

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) return
    setSubmitted(true)
    setErrorMessage('')

    if (!check.isValid) {
      if (check.errors.name) nameRef.current?.focus()
      else if (check.errors.email) emailRef.current?.focus()
      else if (check.errors.subject) subjectRef.current?.focus()
      else if (check.errors.message) detailsRef.current?.focus()
      return
    }

    const finalSubject =
      check.normalized.subject ||
      t('common:appealPage.defaultSubject', { defaultValue: 'Yêu cầu xem xét mở khóa tài khoản' })

    setIsSubmitting(true)
    try {
      const response = await apiFetch('/support/tickets', {
        method: 'POST',
        auth: isAuthenticated,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: check.normalized.name,
          email: check.normalized.email,
          category: 'account_appeal',
          subject: finalSubject.slice(0, TICKET_LIMITS.subjectMax),
          message: check.normalized.message.slice(0, TICKET_LIMITS.appealMessageMax),
        }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(
          payload?.message ||
            t('common:appealPage.submitError', { defaultValue: 'Không thể gửi đơn kháng nghị. Vui lòng thử lại.' }),
        )
      }
      setSubmittedCode(payload?.ticket?.ticketCode || payload?.ticketCode || 'SUP-APPEAL')
      setDetails('')
      setSubmitted(false)
      setTouched({})
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : t('common:appealPage.submitError', { defaultValue: 'Không thể gửi đơn kháng nghị. Vui lòng thử lại.' }),
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="legal-shell">
      <div className="auth-top-controls">
        <AuthLanguageSwitcher />
      </div>

      <article className="legal-document help-document" aria-labelledby="appeal-page-title">
        <div className="legal-top-bar">
          <a
            className="legal-back-link"
            href={isAuthenticated ? '/chat' : '/login'}
            onClick={(e) => go(isAuthenticated ? '/chat' : '/login', e)}
          >
            <ArrowLeft size={18} aria-hidden="true" />
            {isAuthenticated
              ? t('common:pricing.backToApp', { defaultValue: 'Quay lại ứng dụng' })
              : t('help:backToLogin', { defaultValue: 'Quay lại đăng nhập' })}
          </a>
          <div className="legal-nav-links">
            <a className="legal-back-link" href="/guidelines" onClick={(e) => go('/guidelines', e)}>
              <BookOpen size={15} aria-hidden="true" />
              {t('common:landing.navGuidelines', { defaultValue: 'Tiêu chuẩn cộng đồng' })}
            </a>
            <a className="legal-back-link" href="/support/tickets" onClick={(e) => go('/support/tickets', e)}>
              <Ticket size={15} aria-hidden="true" />
              {t('help:ticketsPageTitle', { defaultValue: 'Tra cứu phiếu' })}
            </a>
          </div>
        </div>

        <header className="legal-hero">
          <div className="legal-icon">
            <ShieldAlert size={28} aria-hidden="true" />
          </div>
          <div>
            <span className="section-kicker">{t('common:appealPage.kicker', { defaultValue: 'KHÔI PHỤC & KHÁNG NGHỊ' })}</span>
            <h1 id="appeal-page-title">{t('common:appealPage.title', { defaultValue: 'Kháng nghị khóa tài khoản' })}</h1>
            <p>
              {t('common:appealPage.subtitle', {
                defaultValue:
                  'Nếu bạn cho rằng tài khoản bị khóa hoặc hạn chế do nhầm lẫn, hãy gửi thông tin xác minh để ban quản trị rà soát trong vòng 24–48 giờ.',
              })}
            </p>
          </div>
        </header>

        <section className="help-contact-section">
          {submittedCode ? (
            <div className="help-lookup-result" role="status">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--sp-success, #10b981)', fontWeight: 700 }}>
                <CheckCircle2 size={20} aria-hidden="true" />
                <span>{t('common:appealPage.submittedTitle', { defaultValue: 'Đã tiếp nhận đơn kháng nghị của bạn' })}</span>
              </div>
              <TicketCodeBadge
                code={submittedCode}
                large
                copyAriaLabel={t('help:copyCodeAria', {
                  code: submittedCode,
                  defaultValue: `Sao chép mã phiếu ${submittedCode}`,
                })}
                copiedTitle={t('help:copiedCode', { defaultValue: 'Đã sao chép mã phiếu' })}
              />
              <p style={{ margin: 0 }}>
                {t('common:appealPage.submittedDesc', {
                  code: submittedCode,
                  defaultValue: `Mã theo dõi của bạn là ${submittedCode}. Kết quả xử lý sẽ được gửi qua email và có thể tra cứu trực tiếp tại trang Phiếu hỗ trợ.`,
                })}
              </p>
              <div>
                <a className="auth-primary help-submit-btn" href="/support/tickets" onClick={(e) => go('/support/tickets', e)}>
                  <Ticket size={15} aria-hidden="true" />
                  <span>{t('common:appealPage.trackAppealBtn', { defaultValue: 'Tra cứu tiến độ xử lý' })}</span>
                </a>
              </div>
            </div>
          ) : (
            <form className="help-contact-form" onSubmit={handleSubmit} noValidate>
              {errorMessage ? (
                <div className="auth-error-notice" role="alert">
                  <AlertCircle size={16} aria-hidden="true" />
                  <span>{errorMessage}</span>
                </div>
              ) : null}

              <div className="help-form-grid">
                <div className="help-field">
                  <label htmlFor="appeal-name"><strong>{t('help:nameLabel', { defaultValue: 'Họ và tên' })} *</strong></label>
                  <input
                    ref={nameRef}
                    id="appeal-name"
                    type="text"
                    maxLength={TICKET_LIMITS.nameMax}
                    className={showNameErr ? 'is-invalid' : undefined}
                    aria-invalid={Boolean(showNameErr)}
                    aria-describedby={showNameErr ? 'appeal-name-err' : undefined}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={() => setTouched((prev) => ({ ...prev, name: true }))}
                    placeholder={t('help:namePlaceholder', { defaultValue: 'Nguyễn Văn A' })}
                  />
                  {showNameErr ? (
                    <span id="appeal-name-err" className="support-field-error" role="alert">
                      <AlertCircle size={12} aria-hidden="true" />
                      <span>{showNameErr}</span>
                    </span>
                  ) : null}
                </div>
                <div className="help-field">
                  <label htmlFor="appeal-email"><strong>{t('common:appealPage.accountEmailLabel', { defaultValue: 'Email tài khoản bị khóa' })} *</strong></label>
                  <input
                    ref={emailRef}
                    id="appeal-email"
                    type="email"
                    maxLength={TICKET_LIMITS.emailMax}
                    className={showEmailErr ? 'is-invalid' : undefined}
                    aria-invalid={Boolean(showEmailErr)}
                    aria-describedby={showEmailErr ? 'appeal-email-err' : undefined}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onBlur={() => setTouched((prev) => ({ ...prev, email: true }))}
                    placeholder="name@example.com"
                  />
                  {showEmailErr ? (
                    <span id="appeal-email-err" className="support-field-error" role="alert">
                      <AlertCircle size={12} aria-hidden="true" />
                      <span>{showEmailErr}</span>
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="help-field">
                <div className="help-label-row">
                  <label htmlFor="appeal-subject"><strong>{t('common:appealPage.subjectLabel', { defaultValue: 'Tiêu đề yêu cầu' })}</strong></label>
                  <span className="support-char-counter">{subject.length}/{TICKET_LIMITS.subjectMax}</span>
                </div>
                <input
                  ref={subjectRef}
                  id="appeal-subject"
                  type="text"
                  maxLength={TICKET_LIMITS.subjectMax}
                  className={showSubjectErr ? 'is-invalid' : undefined}
                  aria-invalid={Boolean(showSubjectErr)}
                  aria-describedby={showSubjectErr ? 'appeal-subject-err' : undefined}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  onBlur={() => setTouched((prev) => ({ ...prev, subject: true }))}
                  placeholder={t('common:appealPage.defaultSubject', { defaultValue: 'Yêu cầu xem xét mở khóa tài khoản' })}
                />
                {showSubjectErr ? (
                  <span id="appeal-subject-err" className="support-field-error" role="alert">
                    <AlertCircle size={12} aria-hidden="true" />
                    <span>{showSubjectErr}</span>
                  </span>
                ) : null}
              </div>

              <div className="help-field">
                <div className="help-label-row">
                  <label htmlFor="appeal-details"><strong>{t('common:appealPage.detailsLabel', { defaultValue: 'Nội dung giải trình chi tiết' })} *</strong></label>
                  <span className={`support-char-counter${details.length > TICKET_LIMITS.appealMessageMax ? ' is-invalid' : ''}`}>
                    {details.length}/{TICKET_LIMITS.appealMessageMax}
                  </span>
                </div>
                <textarea
                  ref={detailsRef}
                  id="appeal-details"
                  rows={5}
                  maxLength={TICKET_LIMITS.appealMessageMax}
                  className={showDetailsErr ? 'is-invalid' : undefined}
                  aria-invalid={Boolean(showDetailsErr)}
                  aria-describedby={showDetailsErr ? 'appeal-details-err' : undefined}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  onBlur={() => setTouched((prev) => ({ ...prev, message: true }))}
                  placeholder={t('common:appealPage.detailsPlaceholder', {
                    defaultValue:
                      'Mô tả thời điểm tài khoản bị khóa, ngữ cảnh hoạt động gần nhất và lý do bạn đề nghị mở khóa lại tài khoản.',
                  })}
                />
                {showDetailsErr ? (
                  <span id="appeal-details-err" className="support-field-error" role="alert">
                    <AlertCircle size={12} aria-hidden="true" />
                    <span>{showDetailsErr}</span>
                  </span>
                ) : null}
              </div>

              <div className="help-form-actions">
                <button type="submit" className="auth-primary help-submit-btn" disabled={isSubmitting}>
                  {isSubmitting ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
                  <span>
                    {isSubmitting
                      ? t('common:appealPage.submitting', { defaultValue: 'Đang gửi đơn' })
                      : t('common:appealPage.submitBtn', { defaultValue: 'Gửi đơn kháng nghị' })}
                  </span>
                </button>
              </div>
            </form>
          )}
        </section>
      </article>
    </main>
  )
}
