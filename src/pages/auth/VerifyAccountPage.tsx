import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Mail,
  Pencil,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import { toast } from 'sonner'
import { localizeServerMessage } from '../../utils/localizeServerMessage'
import { useTranslation } from 'react-i18next'
import loginBg from '../../bg-images/LoginBG.jpg'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'
import { AuthShowcasePanel } from '../../components/auth/AuthShowcasePanel'
import { OtpCodeInput } from '../../components/auth/OtpCodeInput'
import { resendVerification, verifyAccount } from '../../services/api/authApi'
import {
  DEFAULT_OTP_EXPIRES_SECONDS,
  DEFAULT_OTP_RESEND_COOLDOWN_SECONDS,
  VERIFY_COOLDOWN_STORAGE_KEY,
  VERIFY_EXPIRES_STORAGE_KEY,
  formatOtpCountdown,
  readCooldownSecondsFromStorage,
  writeCooldownSecondsToStorage,
} from '../../utils/otpUtils'

export type VerifyAccountPageProps = {
  initialEmail?: string
  initialDevCode?: string | null
  autoSendOnMount?: boolean
  onVerified: (email: string) => void
  onBackToLogin: (email?: string) => void
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function VerifyAccountPage({
  initialEmail = '',
  initialDevCode = null,
  autoSendOnMount = false,
  onVerified,
  onBackToLogin,
}: VerifyAccountPageProps) {
  const { t } = useTranslation('auth')
  const [email, setEmail] = useState(initialEmail)
  const [isEditingEmail, setIsEditingEmail] = useState(!initialEmail)
  const [code, setCode] = useState((initialDevCode || '').replace(/\D/g, '').slice(0, 6))
  const [devCode, setDevCode] = useState<string | null>(initialDevCode)
  const [copiedDevOtp, setCopiedDevOtp] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isResending, setIsResending] = useState(false)
  const [cooldownEmail, setCooldownEmail] = useState(() => initialEmail.trim().toLowerCase())
  const [countdown, setCountdown] = useState(() => {
    const clean = initialEmail.trim().toLowerCase()
    if (!clean) return 0
    return readCooldownSecondsFromStorage(VERIFY_COOLDOWN_STORAGE_KEY, clean)
  })
  const [otpExpiresIn, setOtpExpiresIn] = useState(() => {
    const clean = initialEmail.trim().toLowerCase()
    if (!clean) return 0
    return readCooldownSecondsFromStorage(VERIFY_EXPIRES_STORAGE_KEY, clean)
  })
  const [hadOtpWindow, setHadOtpWindow] = useState(() => {
    const clean = initialEmail.trim().toLowerCase()
    return Boolean(initialDevCode) || (clean ? readCooldownSecondsFromStorage(VERIFY_EXPIRES_STORAGE_KEY, clean) > 0 : false)
  })
  const [errorMessage, setErrorMessage] = useState('')
  const hasAutoSentRef = useRef(false)
  const copyTimerRef = useRef<number | null>(null)

  const normalizedEmail = email.trim().toLowerCase()
  const isEmailValid = EMAIL_PATTERN.test(normalizedEmail)
  const normalizedCode = code.replace(/\D/g, '').slice(0, 6)
  const activeCooldown = cooldownEmail === normalizedEmail ? countdown : 0

  useEffect(() => {
    if (initialEmail) {
      setEmail((prev) => prev || initialEmail)
      setIsEditingEmail(false)
      const clean = initialEmail.trim().toLowerCase()
      const persistedCooldown = readCooldownSecondsFromStorage(VERIFY_COOLDOWN_STORAGE_KEY, clean)
      const persistedExpires = readCooldownSecondsFromStorage(VERIFY_EXPIRES_STORAGE_KEY, clean)
      setCooldownEmail(clean)
      setCountdown(persistedCooldown)
      setOtpExpiresIn(persistedExpires)
      if (persistedExpires > 0) setHadOtpWindow(true)
    }
  }, [initialEmail])

  useEffect(() => {
    if (!normalizedEmail) return
    if (cooldownEmail !== normalizedEmail) {
      const persistedCooldown = readCooldownSecondsFromStorage(VERIFY_COOLDOWN_STORAGE_KEY, normalizedEmail)
      const persistedExpires = readCooldownSecondsFromStorage(VERIFY_EXPIRES_STORAGE_KEY, normalizedEmail)
      setCooldownEmail(normalizedEmail)
      setCountdown(persistedCooldown)
      setOtpExpiresIn(persistedExpires)
      setHadOtpWindow(persistedExpires > 0)
    }
  }, [normalizedEmail, cooldownEmail])

  useEffect(() => {
    if (initialDevCode) {
      setDevCode(initialDevCode)
      setCode((prev) => prev || initialDevCode.replace(/\D/g, '').slice(0, 6))
    }
  }, [initialDevCode])

  useEffect(() => {
    if (countdown <= 0) return undefined
    const timer = window.setTimeout(() => setCountdown((prev) => Math.max(0, prev - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  useEffect(() => {
    if (otpExpiresIn <= 0) return undefined
    const timer = window.setTimeout(() => setOtpExpiresIn((prev) => Math.max(0, prev - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [otpExpiresIn])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!autoSendOnMount || !initialEmail || hasAutoSentRef.current) return
    hasAutoSentRef.current = true
    void handleResend(initialEmail)
  }, [autoSendOnMount, initialEmail])

  async function handleResend(targetEmailInput?: string) {
    const targetEmail = (targetEmailInput ?? email).trim().toLowerCase()
    if (!targetEmail || !EMAIL_PATTERN.test(targetEmail)) {
      toast.error(t('forgotPassword.errorInvalidEmail'))
      setIsEditingEmail(true)
      return
    }
    const targetCooldown =
      targetEmail === cooldownEmail
        ? countdown
        : readCooldownSecondsFromStorage(VERIFY_COOLDOWN_STORAGE_KEY, targetEmail)
    if (targetCooldown > 0 || isResending) return

    setIsResending(true)
    setErrorMessage('')
    try {
      const res = await resendVerification({ email: targetEmail, channel: 'email' })
      toast.success(localizeServerMessage(res.message))
      if (res.verificationCode) {
        setDevCode(res.verificationCode)
        setCode(res.verificationCode.replace(/\D/g, '').slice(0, 6))
      } else {
        setDevCode(null)
      }
      const nextCooldown = res.resendCooldownSeconds ?? DEFAULT_OTP_RESEND_COOLDOWN_SECONDS
      const nextExpires = res.expiresInSeconds ?? DEFAULT_OTP_EXPIRES_SECONDS
      setCooldownEmail(targetEmail)
      setCountdown(nextCooldown)
      setOtpExpiresIn(nextExpires)
      setHadOtpWindow(true)
      writeCooldownSecondsToStorage(VERIFY_COOLDOWN_STORAGE_KEY, targetEmail, nextCooldown)
      writeCooldownSecondsToStorage(VERIFY_EXPIRES_STORAGE_KEY, targetEmail, nextExpires)
    } catch (err: any) {
      const msg = err?.message || t('verifyAccount.errorGeneric', { defaultValue: 'Không thể gửi lại mã xác thực!' })
      setErrorMessage(msg)
      toast.error(msg)
      if (err?.status === 429) {
        const waitSeconds = err.retryAfterSeconds || DEFAULT_OTP_RESEND_COOLDOWN_SECONDS
        setCooldownEmail(targetEmail)
        setCountdown(waitSeconds)
        writeCooldownSecondsToStorage(VERIFY_COOLDOWN_STORAGE_KEY, targetEmail, waitSeconds)
      }
    } finally {
      setIsResending(false)
    }
  }

  function handleUseDevOtp() {
    if (!devCode) return
    const clean = devCode.replace(/\D/g, '').slice(0, 6)
    setCode(clean)
    setErrorMessage('')
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(clean).catch(() => undefined)
    }
    setCopiedDevOtp(true)
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
    copyTimerRef.current = window.setTimeout(() => setCopiedDevOtp(false), 1800)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!isEmailValid) {
      setErrorMessage(t('forgotPassword.errorInvalidEmail'))
      setIsEditingEmail(true)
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
      writeCooldownSecondsToStorage(VERIFY_COOLDOWN_STORAGE_KEY, normalizedEmail, 0)
      writeCooldownSecondsToStorage(VERIFY_EXPIRES_STORAGE_KEY, normalizedEmail, 0)
      toast.success(localizeServerMessage(res.message))
      onVerified(normalizedEmail)
    } catch (err: any) {
      const msg = err?.message || t('verifyAccount.errorGeneric', { defaultValue: 'Xác thực Email thất bại!' })
      setErrorMessage(msg)
      toast.error(msg)
      if (err?.code === 'OTP_ATTEMPTS_EXHAUSTED' || err?.status === 429) {
        setCode('')
        setDevCode(null)
      }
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
      <section className="auth-card auth-card--split auth-card--otp" aria-labelledby="verify-account-title">
        <AuthShowcasePanel
          mode="verify-account"
          onSwitchMode={() => onBackToLogin(normalizedEmail || undefined)}
          switchLabel={t('forgotPassword.backToLogin')}
          switchPrompt={t('showcase.switchToLoginPrompt')}
          isSwitchDisabled={isSubmitting}
        />

        <div className="auth-form-pane auth-otp-pane">
          <div className="auth-pane-transition auth-otp-shell">
            {/* 1. Đầu (Head) */}
            <header className="auth-otp-head">
              <div className="auth-otp-head-top">
                <button
                  type="button"
                  className="auth-back-link auth-otp-back-btn"
                  disabled={isSubmitting}
                  onClick={() => onBackToLogin(normalizedEmail || undefined)}
                >
                  <ArrowLeft size={15} />
                  <span>{t('forgotPassword.backToLogin')}</span>
                </button>
                <span className="section-kicker">
                  <ShieldCheck size={13} />
                  <span>{t('verifyAccount.kicker', { defaultValue: 'Xác thực Email' })}</span>
                </span>
              </div>

              <div className="auth-card-header auth-otp-header-copy">
                <h1 id="verify-account-title">
                  {t('verifyAccount.title', { defaultValue: 'Kích hoạt tài khoản' })}
                </h1>
                <p>
                  {email && !isEditingEmail
                    ? t('verifyAccount.subtitleWithEmail', {
                        email: normalizedEmail,
                        defaultValue: `Nhập mã OTP 6 số đã được gửi tới ${normalizedEmail}.`,
                      })
                    : t('verifyAccount.subtitle', {
                        defaultValue: 'Nhập email và mã OTP 6 số để xác thực tài khoản của bạn.',
                      })}
                </p>
              </div>
            </header>

            {/* 2. Thân (Body) */}
            <form className="auth-form auth-otp-form" onSubmit={handleSubmit} noValidate>
              <div className="auth-otp-body">
                {errorMessage ? (
                  <div className="auth-error-notice" role="alert">
                    <AlertCircle size={16} />
                    <span>{errorMessage}</span>
                  </div>
                ) : null}

                {devCode ? (
                  <div className="auth-dev-otp-banner" role="status">
                    <div className="auth-dev-otp-info">
                      <span>{t('verifyAccount.devCodeLabel', { defaultValue: 'Mã OTP (Dev):' })}</span>
                      <strong>{devCode}</strong>
                    </div>
                    <button
                      type="button"
                      className="auth-dev-otp-btn"
                      onClick={handleUseDevOtp}
                      disabled={isSubmitting}
                    >
                      {copiedDevOtp ? <Check size={13} /> : <Copy size={13} />}
                      <span>
                        {copiedDevOtp
                          ? t('verifyAccount.copiedDevOtp', { defaultValue: 'Đã điền' })
                          : t('verifyAccount.fillDevOtp', { defaultValue: 'Điền nhanh' })}
                      </span>
                    </button>
                  </div>
                ) : null}

                {!isEditingEmail && email ? (
                  <div className="auth-target-email-card">
                    <span className="auth-target-email-icon" aria-hidden="true">
                      <Mail size={16} />
                    </span>
                    <div className="auth-target-email-meta">
                      <small>{t('verifyAccount.targetEmailLabel', { defaultValue: 'Hộp thư nhận mã' })}</small>
                      <strong>{normalizedEmail}</strong>
                    </div>
                    <button
                      type="button"
                      className="auth-selected-banner-switch"
                      disabled={isSubmitting || isResending}
                      onClick={() => setIsEditingEmail(true)}
                    >
                      <Pencil size={12} />
                      <span>{t('verifyAccount.editEmailBtn', { defaultValue: 'Đổi' })}</span>
                    </button>
                  </div>
                ) : (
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
                        onChange={(e) => {
                          setEmail(e.target.value)
                          if (errorMessage) setErrorMessage('')
                        }}
                      />
                    </div>
                  </label>
                )}

                <div className="auth-field">
                  <div className="auth-otp-label-row">
                    <label htmlFor="verify-otp">
                      {t('verifyAccount.otpLabel', { defaultValue: 'Mã OTP Email (6 chữ số)' })}
                    </label>
                  </div>
                  <OtpCodeInput
                    idPrefix="verify-otp"
                    value={code}
                    onChange={(next) => {
                      setCode(next)
                      if (errorMessage) setErrorMessage('')
                    }}
                    disabled={isSubmitting}
                    hasError={Boolean(errorMessage)}
                    autoFocus={!isEditingEmail || Boolean(initialEmail)}
                    describedBy="verify-otp-hint"
                  />
                  <span id="verify-otp-hint" className="auth-otp-hint-text">
                    {t('verifyAccount.otpHint', { defaultValue: 'Nhập hoặc dán trực tiếp mã 6 chữ số từ email' })}
                  </span>
                </div>

                <div className="auth-otp-resend-bar">
                  {otpExpiresIn > 0 ? (
                    <span className="auth-otp-expiry-pill">
                      <Clock size={12} />
                      <span>
                        {t('verifyAccount.expiresIn', {
                          time: formatOtpCountdown(otpExpiresIn),
                          defaultValue: `Mã hết hạn sau ${formatOtpCountdown(otpExpiresIn)}`,
                        })}
                      </span>
                    </span>
                  ) : hadOtpWindow ? (
                    <span className="auth-otp-expiry-pill is-expired">
                      <Clock size={12} />
                      <span>{t('verifyAccount.expiredNotice', { defaultValue: 'Mã OTP đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.' })}</span>
                    </span>
                  ) : null}
                  <button
                    className="auth-otp-resend-btn"
                    type="button"
                    disabled={isResending || activeCooldown > 0 || !isEmailValid || isSubmitting}
                    onClick={() => void handleResend()}
                  >
                    <RefreshCw size={14} className={isResending ? 'animate-spin' : undefined} />
                    <span>
                      {isResending
                        ? t('forgotPassword.sending')
                        : activeCooldown > 0
                          ? t('forgotPassword.resendAfter', { seconds: activeCooldown })
                          : t('verifyAccount.resendBtn', { defaultValue: 'Gửi lại mã OTP' })}
                    </span>
                  </button>
                </div>
              </div>

              {/* 3. Cuối (Footer) */}
              <footer className="auth-otp-footer">
                <button
                  className="auth-primary"
                  disabled={isSubmitting || normalizedCode.length !== 6 || !isEmailValid}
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

                <div className="auth-otp-security-note">
                  <ShieldCheck size={14} />
                  <span>
                    {t('verifyAccount.securityFooter', {
                      defaultValue: 'Mã xác thực chỉ dùng một lần và được giới hạn số lần thử để bảo vệ tài khoản.',
                    })}
                  </span>
                </div>
              </footer>
            </form>
          </div>
        </div>
      </section>
    </main>
  )
}
