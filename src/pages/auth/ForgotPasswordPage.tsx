import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Lock, Mail, ArrowLeft, EyeOff, Eye, KeyRound, RefreshCw } from 'lucide-react'
import ReCAPTCHA from 'react-google-recaptcha'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import loginBg from '../../bg-images/LoginBG.jpg'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'
import { useTheme } from '../../components/providers/ThemeProvider'
import { forgotPassword, resetPassword } from '../../services/api/authApi'

export interface ForgotPasswordPageProps {
  initialEmail?: string
  recaptchaEnabled?: boolean
  onBackToLogin: (email?: string) => void
}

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
    ? `${t('register.errors.passwordNeeds')} ${requirements.join(', ')}!`
    : ''
}

export function ForgotPasswordPage({
  initialEmail = '',
  recaptchaEnabled = true,
  onBackToLogin,
}: ForgotPasswordPageProps) {
  const { t, i18n } = useTranslation('auth')
  const { theme } = useTheme()
  const [step, setStep] = useState<1 | 2>(1)
  const [email, setEmail] = useState(initialEmail)
  const [resetCode, setResetCode] = useState('')
  const [devResetCode, setDevResetCode] = useState<string | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [confirmError, setConfirmError] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isResending, setIsResending] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [cooldownEmail, setCooldownEmail] = useState('')
  const [recaptchaToken, setRecaptchaToken] = useState<string | null>(null)
  const recaptchaRef = useRef<ReCAPTCHA>(null)
  const recaptchaSiteKey = String(import.meta.env.VITE_RECAPTCHA_SITE_KEY ?? '').trim()
  const isRecaptchaEnabled = import.meta.env.VITE_RECAPTCHA_ENABLED === 'true' && recaptchaEnabled && Boolean(recaptchaSiteKey)

  const normalizedEmail = email.trim().toLowerCase()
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

  const passwordStrengthColor =
    passwordStrengthScore <= 1 ? '#f87171' :
    passwordStrengthScore === 2 ? '#fbbf24' :
    passwordStrengthScore === 3 ? '#38bdf8' :
    '#34d399'

  useEffect(() => {
    if (countdown <= 0) return undefined
    const timer = window.setTimeout(() => setCountdown((prev) => Math.max(0, prev - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  async function requestResetOtp(isFromResend = false) {
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      toast.error(t('forgotPassword.errorInvalidEmail'))
      return
    }
    if (isRecaptchaEnabled && !recaptchaToken && !isFromResend) {
      return
    }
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
      toast.success(res.message)
      if (res.resetCode) {
        setDevResetCode(res.resetCode)
        setResetCode(res.resetCode)
      } else {
        setDevResetCode(null)
      }
      setStep(2)
      setCooldownEmail(normalizedEmail)
      setCountdown(60)
    } catch (err: any) {
      toast.error(err.message || t('forgotPassword.errorGeneric'))
      if (recaptchaRef.current) {
        recaptchaRef.current.reset()
        setRecaptchaToken(null)
      }
      if (err.status === 429) {
        setCooldownEmail(normalizedEmail)
        setCountdown(err.retryAfterSeconds || 60)
      }
    } finally {
      setIsSubmitting(false)
      setIsResending(false)
    }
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
    if (!resetCode || pwdErr || cfmErr) {
      toast.error(pwdErr || cfmErr || t('forgotPassword.errorGeneric'))
      return
    }

    setIsSubmitting(true)
    try {
      const res = await resetPassword({
        email: normalizedEmail,
        token: resetCode.replace(/\D/g, '').slice(0, 6),
        password: newPassword,
        confirmPassword: confirmNewPassword,
      })
      toast.success(res.message)
      onBackToLogin(normalizedEmail)
    } catch (err: any) {
      toast.error(err.message || t('forgotPassword.errorGeneric'))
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
        className="auth-card forgot-password-card" 
        aria-labelledby="forgot-password-title"
      >
        <div className="auth-card-header">
          <span className="section-kicker" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <KeyRound size={14} />
            {t('forgotPassword.kicker')}
          </span>
          <h1 id="forgot-password-title">{t('forgotPassword.title')}</h1>
          <p>
            {step === 1 
              ? t('forgotPassword.step1Subtitle')
              : t('forgotPassword.step2Subtitle').replace('{{email}}', email)}
          </p>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          {step === 1 ? (
            <>
              <label className="auth-field" htmlFor="email">
                <span>{t('forgotPassword.emailLabel')}</span>
                <div className="auth-input-row">
                  <Mail size={18} />
                  <input
                    id="email"
                    autoComplete="email"
                    placeholder={t('forgotPassword.emailPlaceholder')}
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </label>

              {isRecaptchaEnabled ? (
                <div className="auth-recaptcha-wrap">
                  <ReCAPTCHA
                    key={theme}
                    ref={recaptchaRef}
                    sitekey={recaptchaSiteKey}
                    onChange={(token) => setRecaptchaToken(token)}
                    theme={theme}
                    hl={i18n.language}
                  />
                </div>
              ) : null}

              <button 
                className="auth-primary" 
                disabled={isSubmitting || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || activeCooldown > 0 || (isRecaptchaEnabled && !recaptchaToken)} 
                type="submit" 
              >
                {isSubmitting 
                  ? t('forgotPassword.sending')
                  : activeCooldown > 0 
                    ? t('forgotPassword.resendAfter', { seconds: activeCooldown })
                    : t('forgotPassword.getOtp')}
                <ArrowRight size={18} />
              </button>
            </>
          ) : (
            <>
              <div className="auth-step-indicator">
                {t('forgotPassword.stepTwoBadge', { defaultValue: 'Bước 2 / 2 • Xác nhận OTP' })}
              </div>

              {devResetCode ? (
                <p className="auth-reset-code" role="status">
                  <span>{t('verifyAccount.devCodeLabel', { defaultValue: 'Mã OTP (Dev):' })}</span>
                  <strong>{devResetCode}</strong>
                </p>
              ) : null}

              <label className="auth-field" htmlFor="reset-code">
                <span>{t('forgotPassword.otpLabel')}</span>
                <div className="auth-input-row">
                  <Lock size={18} />
                  <input
                    id="reset-code"
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder={t('forgotPassword.otpPlaceholder')}
                    required
                    type="text"
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  />
                </div>
              </label>

              <label className="auth-field" htmlFor="new-password">
                <span>{t('forgotPassword.newPasswordLabel')}</span>
                <div className="auth-input-row">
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
                  <div className="auth-pwd-strength" aria-live="polite">
                    <div className="auth-pwd-strength-bars">
                      {[1, 2, 3, 4].map((level) => (
                        <span
                          key={level}
                          className="auth-pwd-strength-bar"
                          style={passwordStrengthScore >= level ? { backgroundColor: passwordStrengthColor } : undefined}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
                {passwordError ? <span className="auth-field-error">{passwordError}</span> : null}
              </label>

              <label className="auth-field" htmlFor="confirm-new-password">
                <span>{t('forgotPassword.confirmPasswordLabel')}</span>
                <div className="auth-input-row">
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
                    }}
                  />
                </div>
                {confirmError ? <span className="auth-field-error">{confirmError}</span> : null}
              </label>

              <div className="auth-form-row" style={{ fontSize: '13px', gap: '12px', flexWrap: 'wrap' }}>
                <button
                  className="auth-link-btn"
                  type="button"
                  disabled={isSubmitting || isResending || activeCooldown > 0}
                  onClick={() => void requestResetOtp(true)}
                  style={{
                    background: 'none',
                    border: 'none',
                    fontWeight: 600,
                    cursor: activeCooldown > 0 || isResending ? 'not-allowed' : 'pointer',
                    padding: 0,
                    opacity: activeCooldown > 0 || isResending ? 0.6 : 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <RefreshCw size={13} className={isResending ? 'animate-spin' : undefined} />
                  {isResending
                    ? t('forgotPassword.sending')
                    : activeCooldown > 0
                      ? t('forgotPassword.resendAfter', { seconds: activeCooldown })
                      : t('forgotPassword.resendOtpOnly', { defaultValue: 'Gửi lại mã OTP' })}
                </button>
                <button
                  className="auth-link-btn"
                  type="button"
                  disabled={isSubmitting || isResending}
                  onClick={() => setStep(1)}
                  style={{ background: 'none', border: 'none', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                >
                  {t('forgotPassword.changeEmail', { defaultValue: 'Đổi email' })}
                </button>
              </div>

              <button 
                className="auth-primary" 
                disabled={isSubmitting || resetCode.replace(/\D/g, '').length !== 6 || !newPassword || !confirmNewPassword} 
                type="submit" 
              >
                {isSubmitting ? t('forgotPassword.processing') : t('forgotPassword.submitBtn')}
                <ArrowRight size={18} />
              </button>
            </>
          )}

          <div style={{ textAlign: 'center', marginTop: '8px' }}>
            <button 
              className="auth-link-btn"
              type="button" 
              onClick={() => onBackToLogin(normalizedEmail || undefined)} 
              style={{ 
                background: 'none', 
                border: 'none', 
                fontSize: '14px', 
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px'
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
