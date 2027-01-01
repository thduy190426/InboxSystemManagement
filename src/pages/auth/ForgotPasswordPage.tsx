import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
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
import { AuthRecaptchaField } from '../../components/auth/AuthRecaptchaField'
import { AuthShowcasePanel } from '../../components/auth/AuthShowcasePanel'
import { OtpCodeInput } from '../../components/auth/OtpCodeInput'
import { useTheme } from '../../components/providers/ThemeProvider'
import { forgotPassword, resetPassword, type AuthConfig } from '../../services/api/authApi'
import { resolveRecaptchaState } from '../../utils/recaptchaConfig'
import {
  DEFAULT_OTP_EXPIRES_SECONDS,
  DEFAULT_OTP_RESEND_COOLDOWN_SECONDS,
  FORGOT_COOLDOWN_STORAGE_KEY,
  FORGOT_EXPIRES_STORAGE_KEY,
  formatOtpCountdown,
  readCooldownSecondsFromStorage,
  writeCooldownSecondsToStorage,
} from '../../utils/otpUtils'

export interface ForgotPasswordPageProps {
  initialEmail?: string
  initialStep?: 1 | 2
  authConfig?: AuthConfig
  recaptchaEnabled?: boolean
  onBackToLogin: (email?: string) => void
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function getNewPasswordErrors(password: string, t: (key: string) => string) {
  const requirements = [
    password.length >= 8 || t('register.errors.passwordLengthMin'),
    password.length <= 72 || t('register.errors.passwordLengthMax'),
    !/\s/.test(password) || t('register.errors.passwordNoSpaces'),
    /[a-z]/.test(password) || t('register.errors.passwordLowercase'),
    /[A-Z]/.test(password) || t('register.errors.passwordUppercase'),
    /[0-9]/.test(password) || t('register.errors.passwordNumber'),
    /[^A-Za-z0-9]/.test(password) || t('register.errors.passwordSpecial'),
  ].filter((req): req is string => typeof req === 'string')

  return requirements.length
    ? `${t('register.errors.passwordNeeds')} ${requirements.join(', ')}`
    : ''
}

export function ForgotPasswordPage({
  initialEmail = '',
  initialStep = 1,
  authConfig,
  recaptchaEnabled = true,
  onBackToLogin,
}: ForgotPasswordPageProps) {
  const { t, i18n } = useTranslation('auth')
  const { theme } = useTheme()
  const initialQuery = (() => {
    try {
      const params = new URLSearchParams(window.location.search)
      const qEmail = String(params.get('email') || '').trim()
      const qToken = String(params.get('token') || params.get('code') || params.get('otp') || '')
        .replace(/\D/g, '')
        .slice(0, 6)
      return { qEmail, qToken }
    } catch {
      return { qEmail: '', qToken: '' }
    }
  })()
  const resolvedInitialEmail = initialQuery.qEmail || initialEmail
  const [step, setStep] = useState<1 | 2>(() => {
    if (initialStep === 2 || initialQuery.qToken.length > 0) return 2
    const clean = resolvedInitialEmail.trim().toLowerCase()
    if (
      clean &&
      (readCooldownSecondsFromStorage(FORGOT_COOLDOWN_STORAGE_KEY, clean) > 0 ||
        readCooldownSecondsFromStorage(FORGOT_EXPIRES_STORAGE_KEY, clean) > 0)
    ) {
      return 2
    }
    return 1
  })
  const [email, setEmail] = useState(resolvedInitialEmail)
  const [resetCode, setResetCode] = useState(initialQuery.qToken)
  const [devResetCode, setDevResetCode] = useState<string | null>(null)
  const [copiedDevOtp, setCopiedDevOtp] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [confirmError, setConfirmError] = useState('')
  const [formError, setFormError] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isResending, setIsResending] = useState(false)
  const [cooldownEmail, setCooldownEmail] = useState(() => initialEmail.trim().toLowerCase())
  const [countdown, setCountdown] = useState(() => {
    const clean = initialEmail.trim().toLowerCase()
    return clean ? readCooldownSecondsFromStorage(FORGOT_COOLDOWN_STORAGE_KEY, clean) : 0
  })
  const [otpExpiresIn, setOtpExpiresIn] = useState(0)
  const [recaptchaToken, setRecaptchaToken] = useState<string | null>(null)
  const [recaptchaResetSignal, setRecaptchaResetSignal] = useState(0)
  const copyTimerRef = useRef<number | null>(null)
  const effectiveAuthConfig = authConfig ?? { recaptchaEnabled }
  const recaptchaState = resolveRecaptchaState({
    authConfig: effectiveAuthConfig,
    viteEnabled: import.meta.env.VITE_RECAPTCHA_ENABLED,
    siteKey: import.meta.env.VITE_RECAPTCHA_SITE_KEY,
  })
  const isRecaptchaBlocked =
    recaptchaState.status === 'misconfigured' ||
    (recaptchaState.status === 'enabled' && !recaptchaToken)

  const handleRecaptchaChange = useCallback((token: string | null) => {
    setRecaptchaToken(token)
  }, [])

  const normalizedEmail = email.trim().toLowerCase()
  const isEmailValid = EMAIL_PATTERN.test(normalizedEmail)
  const normalizedResetCode = resetCode.replace(/\D/g, '').slice(0, 6)
  const activeCooldown = cooldownEmail === normalizedEmail ? countdown : 0

  const passwordStrengthScore = (() => {
    if (!newPassword) return 0
    let score = 0
    if (newPassword.length >= 8 && !/\s/.test(newPassword)) score += 1
    if (/[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword)) score += 1
    if (/[0-9]/.test(newPassword)) score += 1
    if (/[^A-Za-z0-9]/.test(newPassword)) score += 1
    return score
  })()

  const passwordStrengthLabel =
    passwordStrengthScore <= 1
      ? t('register.strength.weak')
      : passwordStrengthScore === 2
        ? t('register.strength.fair')
        : passwordStrengthScore === 3
          ? t('register.strength.good')
          : t('register.strength.strong')

  const passwordStrengthColor =
    passwordStrengthScore <= 1 ? '#f87171' :
    passwordStrengthScore === 2 ? '#fbbf24' :
    passwordStrengthScore === 3 ? '#38bdf8' :
    '#34d399'

  useEffect(() => {
    if (!normalizedEmail) return
    const persisted = readCooldownSecondsFromStorage(FORGOT_COOLDOWN_STORAGE_KEY, normalizedEmail)
    if (persisted > 0 && cooldownEmail !== normalizedEmail) {
      setCooldownEmail(normalizedEmail)
      setCountdown(persisted)
    }
  }, [normalizedEmail, cooldownEmail])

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

  async function requestResetOtp(isFromResend = false) {
    if (!isEmailValid) {
      const msg = t('forgotPassword.errorInvalidEmail')
      setFormError(msg)
      toast.error(msg)
      return
    }
    if (recaptchaState.status === 'misconfigured') {
      const msg =
        recaptchaState.reason === 'missing_site_key'
          ? t('recaptcha.missingSiteKey', {
              defaultValue:
                'Máy chủ yêu cầu reCAPTCHA nhưng thiếu VITE_RECAPTCHA_SITE_KEY ở frontend. Vui lòng kiểm tra cấu hình.',
            })
          : t('recaptcha.missingSecret', {
              defaultValue:
                'reCAPTCHA đang bật nhưng máy chủ thiếu RECAPTCHA_SECRET_KEY. Vui lòng thử lại sau.',
            })
      setFormError(msg)
      toast.error(msg)
      return
    }
    if (recaptchaState.status === 'enabled' && !recaptchaToken) {
      const msg = t('recaptcha.required', {
        defaultValue: 'Vui lòng hoàn tất xác minh reCAPTCHA trước khi tiếp tục.',
      })
      setFormError(msg)
      toast.error(msg)
      return
    }
    setFormError('')
    if (isFromResend) {
      setIsResending(true)
    } else {
      setIsSubmitting(true)
    }
    try {
      const res = await forgotPassword({
        email: normalizedEmail,
        ...(recaptchaToken ? { recaptchaToken } : {}),
      })
      toast.success(localizeServerMessage(res.message))
      if (res.resetCode) {
        setDevResetCode(res.resetCode)
        setResetCode(res.resetCode.replace(/\D/g, '').slice(0, 6))
      } else {
        setDevResetCode(null)
      }
      setStep(2)
      const nextCooldown = res.resendCooldownSeconds ?? DEFAULT_OTP_RESEND_COOLDOWN_SECONDS
      const nextExpires = res.expiresInSeconds ?? DEFAULT_OTP_EXPIRES_SECONDS
      setCooldownEmail(normalizedEmail)
      setCountdown(nextCooldown)
      setOtpExpiresIn(nextExpires)
      writeCooldownSecondsToStorage(FORGOT_COOLDOWN_STORAGE_KEY, normalizedEmail, nextCooldown)
      writeCooldownSecondsToStorage(FORGOT_EXPIRES_STORAGE_KEY, normalizedEmail, nextExpires)
    } catch (err: any) {
      const msg = err.message || t('forgotPassword.errorGeneric')
      setFormError(msg)
      toast.error(msg)
      if (err.status === 429) {
        const waitSeconds = err.retryAfterSeconds || DEFAULT_OTP_RESEND_COOLDOWN_SECONDS
        setCooldownEmail(normalizedEmail)
        setCountdown(waitSeconds)
        writeCooldownSecondsToStorage(FORGOT_COOLDOWN_STORAGE_KEY, normalizedEmail, waitSeconds)
      }
    } finally {
      setRecaptchaResetSignal((prev) => prev + 1)
      setRecaptchaToken(null)
      setIsSubmitting(false)
      setIsResending(false)
    }
  }

  function handleUseDevOtp() {
    if (!devResetCode) return
    const clean = devResetCode.replace(/\D/g, '').slice(0, 6)
    setResetCode(clean)
    setFormError('')
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(clean).catch(() => undefined)
    }
    setCopiedDevOtp(true)
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
    copyTimerRef.current = window.setTimeout(() => setCopiedDevOtp(false), 1800)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    if (step === 1) {
      await requestResetOtp(false)
      return
    }

    const pwdErr = getNewPasswordErrors(newPassword, t)
    const cfmErr = newPassword !== confirmNewPassword ? t('forgotPassword.errorMismatch') : ''
    setPasswordError(pwdErr)
    setConfirmError(cfmErr)
    if (!isEmailValid || normalizedResetCode.length !== 6 || pwdErr || cfmErr) {
      const msg = !isEmailValid
        ? t('forgotPassword.errorInvalidEmail')
        : normalizedResetCode.length !== 6
          ? t('verifyAccount.invalidOtp', { defaultValue: 'Vui lòng nhập đủ mã OTP 6 chữ số' })
          : pwdErr || cfmErr || t('forgotPassword.errorGeneric')
      setFormError(msg)
      toast.error(msg)
      return
    }

    setIsSubmitting(true)
    setFormError('')
    try {
      const res = await resetPassword({
        email: normalizedEmail,
        token: normalizedResetCode,
        password: newPassword,
        confirmPassword: confirmNewPassword,
      })
      writeCooldownSecondsToStorage(FORGOT_COOLDOWN_STORAGE_KEY, normalizedEmail, 0)
      writeCooldownSecondsToStorage(FORGOT_EXPIRES_STORAGE_KEY, normalizedEmail, 0)
      toast.success(localizeServerMessage(res.message))
      onBackToLogin(normalizedEmail)
    } catch (err: any) {
      const msg = err.message || t('forgotPassword.errorGeneric')
      setFormError(msg)
      toast.error(msg)
      if (err?.status === 429 && !err?.retryAfterSeconds) {
        setResetCode('')
        setDevResetCode(null)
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
      <section
        className="auth-card auth-card--split auth-card--otp"
        aria-labelledby="forgot-password-title"
      >
        <AuthShowcasePanel
          mode="forgot-password"
          onSwitchMode={() => onBackToLogin(normalizedEmail || undefined)}
          switchLabel={t('forgotPassword.backToLogin')}
          switchPrompt={t('showcase.switchToLoginPrompt')}
          isSwitchDisabled={isSubmitting}
        />

        <div className="auth-form-pane auth-otp-pane">
          <div key={step} className="auth-pane-transition auth-otp-shell">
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
                  <KeyRound size={13} />
                  <span>
                    {step === 2
                      ? t('forgotPassword.stepTwoBadge', { defaultValue: 'Bước 2 / 2 • Xác nhận OTP' })
                      : t('forgotPassword.kicker')}
                  </span>
                </span>
              </div>

              <div className="auth-card-header auth-otp-header-copy">
                <h1 id="forgot-password-title">{t('forgotPassword.title')}</h1>
                <p>
                  {step === 1
                    ? t('forgotPassword.step1Subtitle')
                    : t('forgotPassword.step2Subtitle', { email: normalizedEmail || email })}
                </p>
              </div>
            </header>

            {/* 2. Thân (Body) */}
            <form className="auth-form auth-otp-form" onSubmit={handleSubmit} noValidate>
              <div className="auth-otp-body">
                {formError ? (
                  <div className="auth-error-notice" role="alert">
                    <AlertCircle size={16} />
                    <span>{formError}</span>
                  </div>
                ) : null}

                {step === 1 ? (
                  <>
                    <label className="auth-field" htmlFor="email">
                      <span>{t('forgotPassword.emailLabel')}</span>
                      <div className="auth-input-row">
                        <Mail size={18} />
                        <input
                          id="email"
                          autoComplete="email"
                          autoFocus
                          placeholder={t('forgotPassword.emailPlaceholder')}
                          required
                          type="email"
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value)
                            if (formError) setFormError('')
                          }}
                        />
                      </div>
                    </label>

                    <AuthRecaptchaField
                      state={recaptchaState}
                      theme={theme}
                      language={i18n.language}
                      resetSignal={recaptchaResetSignal}
                      onTokenChange={handleRecaptchaChange}
                    />
                  </>
                ) : (
                  <>
                    {devResetCode ? (
                      <div className="auth-dev-otp-banner" role="status">
                        <div className="auth-dev-otp-info">
                          <span>{t('verifyAccount.devCodeLabel', { defaultValue: 'Mã OTP (Dev):' })}</span>
                          <strong>{devResetCode}</strong>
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

                    {isEmailValid ? (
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
                          onClick={() => {
                            setStep(1)
                            setResetCode('')
                            setDevResetCode(null)
                            setNewPassword('')
                            setConfirmNewPassword('')
                            setPasswordError('')
                            setConfirmError('')
                            setFormError('')
                            setOtpExpiresIn(0)
                            setRecaptchaToken(null)
                          }}
                        >
                          <Pencil size={12} />
                          <span>{t('forgotPassword.changeEmail', { defaultValue: 'Đổi email' })}</span>
                        </button>
                      </div>
                    ) : (
                      <label className="auth-field" htmlFor="reset-email">
                        <span>{t('forgotPassword.emailLabel')}</span>
                        <div className="auth-input-row">
                          <Mail size={18} />
                          <input
                            id="reset-email"
                            type="email"
                            autoComplete="email"
                            required
                            placeholder={t('forgotPassword.emailPlaceholder')}
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value)
                              if (formError) setFormError('')
                            }}
                          />
                        </div>
                      </label>
                    )}

                    <div className="auth-field">
                      <label htmlFor="reset-code">{t('forgotPassword.otpLabel')}</label>
                      <OtpCodeInput
                        idPrefix="reset-code"
                        value={resetCode}
                        onChange={(next) => {
                          setResetCode(next)
                          if (formError) setFormError('')
                        }}
                        disabled={isSubmitting}
                        hasError={Boolean(formError)}
                        autoFocus
                        describedBy="reset-otp-hint"
                      />
                      <span id="reset-otp-hint" className="auth-otp-hint-text">
                        {t('verifyAccount.otpHint', { defaultValue: 'Nhập hoặc dán trực tiếp mã 6 chữ số từ email' })}
                      </span>
                    </div>

                    {activeCooldown <= 0 ? (
                      <AuthRecaptchaField
                        state={recaptchaState}
                        theme={theme}
                        language={i18n.language}
                        resetSignal={recaptchaResetSignal}
                        hintText={t('recaptcha.resendHint', {
                          defaultValue: 'Chỉ cần xác minh reCAPTCHA khi gửi lại mã OTP mới.',
                        })}
                        onTokenChange={handleRecaptchaChange}
                      />
                    ) : null}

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
                      ) : (
                        <span className="auth-otp-expiry-pill is-expired">
                          <Clock size={12} />
                          <span>{t('verifyAccount.expiredNotice', { defaultValue: 'Mã OTP đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.' })}</span>
                        </span>
                      )}
                      <button
                        className="auth-otp-resend-btn"
                        type="button"
                        disabled={
                          isSubmitting ||
                          isResending ||
                          activeCooldown > 0 ||
                          isRecaptchaBlocked
                        }
                        onClick={() => void requestResetOtp(true)}
                      >
                        <RefreshCw size={14} className={isResending ? 'animate-spin' : undefined} />
                        <span>
                          {isResending
                            ? t('forgotPassword.sending')
                            : activeCooldown > 0
                              ? t('forgotPassword.resendAfter', { seconds: activeCooldown })
                              : t('forgotPassword.resendOtpOnly', { defaultValue: 'Gửi lại mã OTP' })}
                        </span>
                      </button>
                    </div>

                    <label className="auth-field" htmlFor="new-password">
                      <span>{t('forgotPassword.newPasswordLabel')}</span>
                      <div className={`auth-input-row${passwordError ? ' is-error' : ''}`}>
                        <Lock size={18} />
                        <input
                          id="new-password"
                          autoComplete="new-password"
                          maxLength={72}
                          placeholder={t('register.passwordPlaceholder')}
                          required
                          minLength={8}
                          type={showPassword ? 'text' : 'password'}
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value)
                            if (passwordError) setPasswordError('')
                            if (formError) setFormError('')
                          }}
                        />
                        <button
                          aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                          className="password-toggle"
                          onClick={() => setShowPassword((current) => !current)}
                          type="button"
                        >
                          {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                      </div>
                      {newPassword.length > 0 ? (
                        <div className="auth-pwd-strength-meta" aria-live="polite">
                          <div className="auth-pwd-strength-bars">
                            {[1, 2, 3, 4].map((level) => (
                              <span
                                key={level}
                                className="auth-pwd-strength-bar"
                                style={passwordStrengthScore >= level ? { backgroundColor: passwordStrengthColor } : undefined}
                              />
                            ))}
                          </div>
                          <span className="auth-pwd-strength-label" style={{ color: passwordStrengthColor }}>
                            {passwordStrengthLabel}
                          </span>
                        </div>
                      ) : null}
                      {passwordError ? <span className="auth-field-error">{passwordError}</span> : null}
                    </label>

                    <label className="auth-field" htmlFor="confirm-new-password">
                      <span>{t('forgotPassword.confirmPasswordLabel')}</span>
                      <div className={`auth-input-row${confirmError ? ' is-error' : ''}`}>
                        <Lock size={18} />
                        <input
                          id="confirm-new-password"
                          autoComplete="new-password"
                          maxLength={72}
                          placeholder={t('forgotPassword.confirmPasswordPlaceholder')}
                          required
                          minLength={8}
                          type={showPassword ? 'text' : 'password'}
                          value={confirmNewPassword}
                          onChange={(e) => {
                            setConfirmNewPassword(e.target.value)
                            if (confirmError) setConfirmError('')
                            if (formError) setFormError('')
                          }}
                        />
                      </div>
                      {confirmNewPassword.length > 0 ? (
                        <span
                          className={`auth-pwd-match-pill ${
                            newPassword === confirmNewPassword ? 'is-matched' : 'is-mismatch'
                          }`}
                        >
                          {newPassword === confirmNewPassword ? (
                            <>
                              <Check size={12} />
                              <span>{t('register.strength.matched')}</span>
                            </>
                          ) : (
                            <span>{t('register.strength.mismatch')}</span>
                          )}
                        </span>
                      ) : null}
                      {confirmError ? <span className="auth-field-error">{confirmError}</span> : null}
                    </label>
                  </>
                )}
              </div>

              {/* 3. Cuối (Footer) */}
              <footer className="auth-otp-footer">
                {step === 1 ? (
                  <>
                    <button
                      className="auth-primary"
                      disabled={isSubmitting || !isEmailValid || activeCooldown > 0 || isRecaptchaBlocked}
                      type="submit"
                    >
                      <span>
                        {isSubmitting
                          ? t('forgotPassword.sending')
                          : activeCooldown > 0
                            ? t('forgotPassword.resendAfter', { seconds: activeCooldown })
                            : t('forgotPassword.getOtp')}
                      </span>
                      <ArrowRight size={18} />
                    </button>
                    <button
                      type="button"
                      className="auth-secondary-action"
                      disabled={isSubmitting || !isEmailValid}
                      onClick={() => {
                        setFormError('')
                        setRecaptchaToken(null)
                        const persistedExpiry = readCooldownSecondsFromStorage(FORGOT_EXPIRES_STORAGE_KEY, normalizedEmail)
                        if (persistedExpiry > 0) setOtpExpiresIn(persistedExpiry)
                        setStep(2)
                      }}
                    >
                      <KeyRound size={15} />
                      <span>
                        {t('forgotPassword.alreadyHaveOtp', {
                          defaultValue: 'Đã có mã OTP? Nhập mã đặt lại ngay',
                        })}
                      </span>
                    </button>
                  </>
                ) : (
                  <button
                    className="auth-primary"
                    disabled={isSubmitting || !isEmailValid || normalizedResetCode.length !== 6 || !newPassword || !confirmNewPassword}
                    type="submit"
                  >
                    <CheckCircle2 size={18} />
                    <span>{isSubmitting ? t('forgotPassword.processing') : t('forgotPassword.submitBtn')}</span>
                    <ArrowRight size={18} />
                  </button>
                )}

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
