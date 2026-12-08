import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, Lock, Mail, RefreshCw, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import loginBg from '../../bg-images/LoginBG.jpg'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'
import { resendVerification, verifyAccount } from '../../services/api/authApi'

export type VerifyAccountPageProps = {
  initialEmail?: string
  initialDevCode?: string | null
  autoSendOnMount?: boolean
  onVerified: (email: string) => void
  onBackToLogin: (email?: string) => void
}

export function VerifyAccountPage({
  initialEmail = '',
  initialDevCode = null,
  autoSendOnMount = false,
  onVerified,
  onBackToLogin,
}: VerifyAccountPageProps) {
  const { t } = useTranslation('auth')
  const [email, setEmail] = useState(initialEmail)
  const [code, setCode] = useState(initialDevCode || '')
  const [devCode, setDevCode] = useState<string | null>(initialDevCode)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isResending, setIsResending] = useState(false)
  const [countdown, setCountdown] = useState(initialEmail && !autoSendOnMount ? 60 : 0)
  const [errorMessage, setErrorMessage] = useState('')
  const hasAutoSentRef = useRef(false)

  useEffect(() => {
    if (initialEmail) {
      setEmail((prev) => prev || initialEmail)
    }
  }, [initialEmail])

  useEffect(() => {
    if (initialDevCode) {
      setDevCode(initialDevCode)
      setCode((prev) => prev || initialDevCode)
    }
  }, [initialDevCode])

  useEffect(() => {
    if (countdown <= 0) return undefined
    const timer = window.setTimeout(() => setCountdown((prev) => Math.max(0, prev - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  useEffect(() => {
    if (!autoSendOnMount || !initialEmail || hasAutoSentRef.current) return
    hasAutoSentRef.current = true
    void handleResend(initialEmail)
  }, [autoSendOnMount, initialEmail])

  async function handleResend(targetEmailInput?: string) {
    const targetEmail = (targetEmailInput ?? email).trim().toLowerCase()
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      toast.error(t('forgotPassword.errorInvalidEmail'))
      return
    }
    if (countdown > 0 || isResending) return

    setIsResending(true)
    setErrorMessage('')
    try {
      const res = await resendVerification({ email: targetEmail, channel: 'email' })
      toast.success(res.message)
      if (res.verificationCode) {
        setDevCode(res.verificationCode)
        setCode(res.verificationCode)
      }
      setCountdown(60)
    } catch (err: any) {
      const msg = err?.message || t('verifyAccount.errorGeneric', { defaultValue: 'Không thể gửi lại mã xác thực!' })
      setErrorMessage(msg)
      toast.error(msg)
      if (err?.status === 429) {
        setCountdown(err.retryAfterSeconds || 60)
      }
    } finally {
      setIsResending(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const normalizedEmail = email.trim().toLowerCase()
    const normalizedCode = code.replace(/\D/g, '').slice(0, 6)
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setErrorMessage(t('forgotPassword.errorInvalidEmail'))
      return
    }
    if (!/^[0-9]{6}$/.test(normalizedCode)) {
      setErrorMessage(t('verifyAccount.invalidOtp', { defaultValue: 'Vui lòng nhập đủ mã OTP 6 chữ số!' }))
      return
    }

    setIsSubmitting(true)
    setErrorMessage('')
    try {
      const res = await verifyAccount({
        email: normalizedEmail,
        channel: 'email',
        code: normalizedCode,
      })
      toast.success(res.message)
      onVerified(normalizedEmail)
    } catch (err: any) {
      const msg = err?.message || t('verifyAccount.errorGeneric', { defaultValue: 'Xác thực Email thất bại!' })
      setErrorMessage(msg)
      toast.error(msg)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main
      className="auth-shell"
      style={{
        backgroundImage: `url(${loginBg})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
    >
      <AuthLanguageSwitcher />
      <section className="auth-card" aria-labelledby="verify-account-title">
        <div className="auth-card-header">
          <span className="section-kicker" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <ShieldCheck size={14} />
            {t('verifyAccount.kicker', { defaultValue: 'Xác thực Email' })}
          </span>
          <h1 id="verify-account-title">
            {t('verifyAccount.title', { defaultValue: 'Kích hoạt tài khoản' })}
          </h1>
          <p>
            {email
              ? t('verifyAccount.subtitleWithEmail', {
                  email,
                  defaultValue: `Nhập mã OTP 6 số đã được gửi tới ${email}.`,
                })
              : t('verifyAccount.subtitle', {
                  defaultValue: 'Nhập email và mã OTP 6 số để xác thực tài khoản của bạn.',
                })}
          </p>
        </div>

        {errorMessage ? (
          <div className="auth-error-notice" role="alert">
            {errorMessage}
          </div>
        ) : null}

        {devCode ? (
          <p className="auth-reset-code" role="status">
            <span>{t('verifyAccount.devCodeLabel', { defaultValue: 'Mã OTP (Dev):' })}</span>
            <strong>{devCode}</strong>
          </p>
        ) : null}

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="auth-field" htmlFor="verify-email">
            <span>{t('forgotPassword.emailLabel')}</span>
            <div className="auth-input-row">
              <Mail size={18} />
              <input
                id="verify-email"
                autoComplete="email"
                placeholder={t('forgotPassword.emailPlaceholder')}
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </label>

          <label className="auth-field" htmlFor="verify-otp">
            <span>{t('verifyAccount.otpLabel', { defaultValue: 'Mã OTP Email (6 chữ số)' })}</span>
            <div className="auth-input-row">
              <Lock size={18} />
              <input
                id="verify-otp"
                autoComplete="one-time-code"
                autoFocus
                inputMode="numeric"
                maxLength={6}
                minLength={6}
                placeholder={t('forgotPassword.otpPlaceholder')}
                required
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              />
            </div>
          </label>

          <div className="auth-form-row" style={{ fontSize: '13px' }}>
            <button
              className="auth-link-btn"
              type="button"
              disabled={isResending || countdown > 0 || !email.trim()}
              onClick={() => void handleResend()}
              style={{
                background: 'none',
                border: 'none',
                fontWeight: 600,
                cursor: countdown > 0 || isResending ? 'not-allowed' : 'pointer',
                padding: 0,
                opacity: countdown > 0 || isResending ? 0.6 : 1,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <RefreshCw size={13} className={isResending ? 'animate-spin' : undefined} />
              {isResending
                ? t('forgotPassword.sending')
                : countdown > 0
                  ? t('forgotPassword.resendAfter', { seconds: countdown })
                  : t('verifyAccount.resendBtn', { defaultValue: 'Gửi lại mã OTP' })}
            </button>
          </div>

          <button
            className="auth-primary"
            disabled={isSubmitting || code.replace(/\D/g, '').length !== 6 || !email.trim()}
            type="submit"
          >
            <CheckCircle2 size={18} />
            <span>
              {isSubmitting
                ? t('verifyAccount.verifying', { defaultValue: 'Đang xác thực...' })
                : t('verifyAccount.submitBtn', { defaultValue: 'Xác nhận kích hoạt' })}
            </span>
            <ArrowRight size={18} />
          </button>

          <div style={{ textAlign: 'center', marginTop: '8px' }}>
            <button
              className="auth-link-btn"
              type="button"
              onClick={() => onBackToLogin(email.trim().toLowerCase() || undefined)}
              style={{
                background: 'none',
                border: 'none',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <ArrowLeft size={16} />
              {t('forgotPassword.backToLogin')}
            </button>
          </div>
        </form>
      </section>
    </main>
  )
}
