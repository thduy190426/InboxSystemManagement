import type { FormEvent } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
  Mars,
  NonBinary,
  Phone,
  RefreshCw,
  User,
  UserPlus,
  Venus,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AuthPageProps } from '../../types'
import type { AuthConfig } from '../../services/api/authApi'
import registerBg from '../../bg-images/RegisterBG.jpg'
import { AuthDevNotice } from '../../components/auth/AuthDevNotice'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'
import { AuthRecaptchaField } from '../../components/auth/AuthRecaptchaField'
import { AuthShowcasePanel } from '../../components/auth/AuthShowcasePanel'
import { useTheme } from '../../components/providers/ThemeProvider'
import { resolveRecaptchaState } from '../../utils/recaptchaConfig'

export type RegisterErrors = Partial<
  Record<'fullName' | 'email' | 'phone' | 'gender' | 'password' | 'confirmPassword', string>
>

type RegisterPageProps = AuthPageProps & {
  allowRegistration?: boolean
  authConfig?: AuthConfig
  recaptchaEnabled?: boolean
  serverErrors?: RegisterErrors
  pushToast: (text: string, tone?: 'info' | 'error') => void
}

const emailPattern = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i
const fullNamePattern = /^[\p{L}\p{M}][\p{L}\p{M}' .-]*$/u
const phonePattern = /^\+?[0-9]{9,15}$/

function normalizeText(value: FormDataEntryValue | null) {
  return String(value ?? '').trim().replace(/\s+/g, ' ')
}

function normalizeEmail(value: FormDataEntryValue | null) {
  return normalizeText(value).toLowerCase()
}

function normalizePhone(value: FormDataEntryValue | null) {
  const phone = normalizeText(value)

  return phone ? phone.replace(/[()\s.-]/g, '') : ''
}

function validateRegisterForm(formData: FormData, t: (key: string) => string) {
  const fullName = normalizeText(formData.get('fullName'))
  const email = normalizeEmail(formData.get('email'))
  const phone = normalizePhone(formData.get('phone'))
  const password = String(formData.get('password') ?? '')
  const gender = String(formData.get('gender') ?? '')
  const confirmPassword = String(formData.get('confirmPassword') ?? '')
  const errors: RegisterErrors = {}

  if (!gender) {
    errors.gender = t('register.errors.genderRequired')
  } else if (!['male', 'female', 'other'].includes(gender)) {
    errors.gender = t('register.errors.genderInvalid')
  }

  if (!fullName) {
    errors.fullName = t('register.errors.fullNameRequired')
  } else if (fullName.length < 2) {
    errors.fullName = t('register.errors.fullNameMin')
  } else if (fullName.length > 120) {
    errors.fullName = t('register.errors.fullNameMax')
  } else if (!fullNamePattern.test(fullName)) {
    errors.fullName = t('register.errors.fullNamePattern')
  }

  if (!email) {
    errors.email = t('register.errors.emailRequired')
  } else if (email.length > 190) {
    errors.email = t('register.errors.emailMax')
  } else if (!emailPattern.test(email)) {
    errors.email = t('register.errors.emailPattern')
  }

  if (phone && !phonePattern.test(phone)) {
    errors.phone = t('register.errors.phonePattern')
  }

  const passwordRequirements = [
    password.length >= 8 || t('register.errors.passwordLengthMin'),
    password.length <= 72 || t('register.errors.passwordLengthMax'),
    !/\s/.test(password) || t('register.errors.passwordNoSpaces'),
    /[a-z]/.test(password) || t('register.errors.passwordLowercase'),
    /[A-Z]/.test(password) || t('register.errors.passwordUppercase'),
    /[0-9]/.test(password) || t('register.errors.passwordNumber'),
    /[^A-Za-z0-9]/.test(password) || t('register.errors.passwordSpecial'),
  ].filter((requirement): requirement is string => typeof requirement === 'string')

  if (!password) {
    errors.password = t('register.errors.passwordRequired')
  } else if (passwordRequirements.length) {
    errors.password = `${t('register.errors.passwordNeeds')} ${passwordRequirements.join(', ')}`
  }

  if (!confirmPassword) {
    errors.confirmPassword = t('register.errors.confirmPasswordRequired')
  } else if (password && confirmPassword !== password) {
    errors.confirmPassword = t('register.errors.confirmPasswordMismatch')
  }

  return {
    data: {
      fullName,
      email,
      phone,
      gender,
      password,
      confirmPassword,
    },
    errors,
  }
}

export function RegisterPage({
  allowRegistration = true,
  authConfig,
  recaptchaEnabled = true,
  errorMessage,
  serverErrors,
  isSubmitting = false,
  onSubmit,
  onSwitchMode,
  pushToast,
}: RegisterPageProps) {
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<RegisterErrors>({})
  const [isFormFilled, setIsFormFilled] = useState(false)
  const [passwordValue, setPasswordValue] = useState('')
  const [confirmPasswordValue, setConfirmPasswordValue] = useState('')
  const [recaptchaToken, setRecaptchaToken] = useState<string | null>(null)
  const [recaptchaResetSignal, setRecaptchaResetSignal] = useState(0)
  const wasSubmittingRef = useRef(isSubmitting)
  const effectiveAuthConfig = authConfig ?? { recaptchaEnabled }
  const recaptchaState = resolveRecaptchaState({
    authConfig: effectiveAuthConfig,
    viteEnabled: import.meta.env.VITE_RECAPTCHA_ENABLED,
    siteKey: import.meta.env.VITE_RECAPTCHA_SITE_KEY,
  })
  const isRecaptchaBlocked =
    recaptchaState.status === 'misconfigured' ||
    (recaptchaState.status === 'enabled' && !recaptchaToken)
  const { t, i18n } = useTranslation('auth')
  const { theme } = useTheme()

  const handleRecaptchaChange = useCallback((token: string | null) => {
    setRecaptchaToken(token)
  }, [])

  useEffect(() => {
    if (serverErrors && Object.keys(serverErrors).length > 0) {
      setFieldErrors(serverErrors)
    }
  }, [serverErrors])

  useEffect(() => {
    if (wasSubmittingRef.current && !isSubmitting) {
      setRecaptchaResetSignal((prev) => prev + 1)
    }
    wasSubmittingRef.current = isSubmitting
  }, [isSubmitting])

  useEffect(() => {
    if (errorMessage) {
      setRecaptchaResetSignal((prev) => prev + 1)
    }
  }, [errorMessage])

  const passwordStrengthScore = (() => {
    if (!passwordValue) return 0
    let score = 0
    if (passwordValue.length >= 8 && !/\s/.test(passwordValue)) score += 1
    if (/[a-z]/.test(passwordValue) && /[A-Z]/.test(passwordValue)) score += 1
    if (/[0-9]/.test(passwordValue)) score += 1
    if (/[^A-Za-z0-9]/.test(passwordValue)) score += 1
    return score
  })()

  const passwordStrengthColor =
    passwordStrengthScore <= 1
      ? '#f87171'
      : passwordStrengthScore === 2
        ? '#f59e0b'
        : passwordStrengthScore === 3
          ? '#0ea5e9'
          : '#10b981'

  const passwordStrengthLabel =
    passwordStrengthScore <= 1
      ? t('register.strength.weak')
      : passwordStrengthScore === 2
        ? t('register.strength.fair')
        : passwordStrengthScore === 3
          ? t('register.strength.good')
          : t('register.strength.strong')

  const passwordsMatch =
    passwordValue.length > 0 && confirmPasswordValue.length > 0 && passwordValue === confirmPasswordValue

  function handleFormChange(event: FormEvent<HTMLFormElement>) {
    const formData = new FormData(event.currentTarget)
    const fullName = String(formData.get('fullName') ?? '').trim()
    const email = String(formData.get('email') ?? '').trim()
    const password = String(formData.get('password') ?? '')
    const gender = String(formData.get('gender') ?? '')
    const confirmPassword = String(formData.get('confirmPassword') ?? '')
    const terms = formData.get('terms')

    setPasswordValue(password)
    setConfirmPasswordValue(confirmPassword)

    const targetName = (event.target as HTMLInputElement | HTMLSelectElement | null)?.name as
      | keyof RegisterErrors
      | undefined
    if (targetName && fieldErrors[targetName]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[targetName]
        return next
      })
    }

    setIsFormFilled(
      fullName.length > 0 &&
        email.length > 0 &&
        password.trim().length > 0 &&
        gender !== '' &&
        confirmPassword.trim().length > 0 &&
        terms === 'on',
    )
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const validation = validateRegisterForm(new FormData(event.currentTarget), t)

    if (Object.keys(validation.errors).length > 0) {
      setFieldErrors(validation.errors)
      pushToast(t('register.errors.checkInfo'), 'error')
      return
    }

    if (recaptchaState.status === 'misconfigured') {
      pushToast(
        recaptchaState.reason === 'missing_site_key'
          ? t('recaptcha.missingSiteKey', {
              defaultValue:
                'Máy chủ yêu cầu reCAPTCHA nhưng thiếu VITE_RECAPTCHA_SITE_KEY ở frontend. Vui lòng kiểm tra cấu hình.',
            })
          : t('recaptcha.missingSecret', {
              defaultValue:
                'reCAPTCHA đang bật nhưng máy chủ thiếu RECAPTCHA_SECRET_KEY. Vui lòng thử lại sau.',
            }),
        'error',
      )
      return
    }

    if (recaptchaState.status === 'enabled' && !recaptchaToken) {
      pushToast(
        t('recaptcha.required', {
          defaultValue: 'Vui lòng hoàn tất xác minh reCAPTCHA trước khi tiếp tục.',
        }),
        'error',
      )
      return
    }

    setFieldErrors({})
    onSubmit({
      ...validation.data,
      ...(recaptchaToken ? { recaptchaToken } : {}),
    })
  }

  return (
    <main
      className="auth-shell"
      style={{
        backgroundImage: `url(${registerBg})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
    >
      <AuthLanguageSwitcher />
      <section className="auth-card auth-card--split auth-card--register" aria-labelledby="register-title">
        <AuthShowcasePanel
          mode="register"
          allowRegistration={allowRegistration}
          onSwitchMode={onSwitchMode}
          isSwitchDisabled={isSubmitting}
        />

        <div className="auth-form-pane">
          <div className="auth-mode-tabs" role="tablist" aria-label={t('register.registerButton')}>
            <button
              type="button"
              role="tab"
              aria-selected="false"
              className="auth-mode-tab"
              disabled={isSubmitting}
              onClick={onSwitchMode}
            >
              <LogIn size={15} />
              <span>{t('login.loginButton')}</span>
            </button>
            <button type="button" role="tab" aria-selected="true" className="auth-mode-tab is-active">
              <UserPlus size={15} />
              <span>{t('register.registerButton')}</span>
            </button>
          </div>

          <AuthDevNotice />

          <div className="auth-pane-transition">
            <div className="auth-card-header">
              <span className="section-kicker">
                <UserPlus size={13} />
                <span>{t('register.registerButton')}</span>
              </span>
              <h1 id="register-title">{t('register.title')}</h1>
              <p>{t('register.subtitle')}</p>
            </div>

            {errorMessage ? (
              <div className="auth-error-notice" role="alert">
                <AlertCircle size={16} />
                <span>{errorMessage}</span>
              </div>
            ) : null}

            {!allowRegistration ? (
              <div className="auth-form-actions-stack">
                <div className="auth-warning-notice" role="status">
                  <AlertTriangle size={16} />
                  <span>
                    {t('register.disabledByAdmin', {
                      defaultValue:
                        'Cổng đăng ký tài khoản mới hiện đang tạm đóng bởi Quản trị viên. Vui lòng liên hệ quản trị viên nếu bạn cần cấp tài khoản.',
                    })}
                  </span>
                </div>
                <button className="auth-primary" onClick={onSwitchMode} type="button">
                  <span>{t('register.loginNow')}</span>
                  <ArrowRight size={18} />
                </button>
              </div>
            ) : (
              <form className="auth-form auth-form-grid" noValidate onChange={handleFormChange} onSubmit={handleSubmit}>
                <label className="auth-field auth-field--full">
                  <span>{t('register.fullNameLabel')}</span>
                  <div className={`auth-input-row${fieldErrors.fullName ? ' is-error' : ''}`}>
                    <User size={18} />
                    <input
                      autoComplete="name"
                      maxLength={120}
                      minLength={2}
                      name="fullName"
                      placeholder={t('register.fullNamePlaceholder')}
                      required
                      type="text"
                    />
                  </div>
                  {fieldErrors.fullName ? (
                    <span className="auth-field-error" role="alert">
                      {fieldErrors.fullName}
                    </span>
                  ) : null}
                </label>

                <label className="auth-field auth-field--full">
                  <span>{t('register.emailLabel')}</span>
                  <div className={`auth-input-row${fieldErrors.email ? ' is-error' : ''}`}>
                    <Mail size={18} />
                    <input
                      autoComplete="email"
                      maxLength={190}
                      name="email"
                      placeholder={t('register.emailPlaceholder')}
                      required
                      type="email"
                    />
                  </div>
                  {fieldErrors.email ? (
                    <span className="auth-field-error" role="alert">
                      {fieldErrors.email}
                    </span>
                  ) : null}
                </label>

                <label className="auth-field">
                  <span>{t('register.phoneLabel')}</span>
                  <div className={`auth-input-row${fieldErrors.phone ? ' is-error' : ''}`}>
                    <Phone size={18} />
                    <input
                      autoComplete="tel"
                      inputMode="tel"
                      maxLength={32}
                      name="phone"
                      placeholder={t('register.phonePlaceholder')}
                      type="tel"
                    />
                  </div>
                  {fieldErrors.phone ? (
                    <span className="auth-field-error" role="alert">
                      {fieldErrors.phone}
                    </span>
                  ) : null}
                </label>

                <div className="auth-field" role="radiogroup" aria-labelledby="register-gender-label">
                  <span id="register-gender-label">{t('register.genderLabel')}</span>
                  <div className={`auth-gender-group${fieldErrors.gender ? ' is-error' : ''}`}>
                    {[
                      { value: 'male', label: t('register.genderMale'), Icon: Mars },
                      { value: 'female', label: t('register.genderFemale'), Icon: Venus },
                      { value: 'other', label: t('register.genderOther'), Icon: NonBinary },
                    ].map(({ value, label, Icon }) => (
                      <label key={value} className="auth-gender-option">
                        <input
                          className="auth-gender-input"
                          name="gender"
                          type="radio"
                          value={value}
                        />
                        <Icon size={14} strokeWidth={2.1} aria-hidden="true" />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  {fieldErrors.gender ? (
                    <span className="auth-field-error" role="alert">
                      {fieldErrors.gender}
                    </span>
                  ) : null}
                </div>

                <label className="auth-field">
                  <span>{t('register.passwordLabel')}</span>
                  <div className={`auth-input-row${fieldErrors.password ? ' is-error' : ''}`}>
                    <Lock size={18} />
                    <input
                      autoComplete="new-password"
                      maxLength={72}
                      minLength={8}
                      name="password"
                      placeholder={t('register.passwordPlaceholder')}
                      required
                      type={showPassword ? 'text' : 'password'}
                    />
                    <button
                      aria-label={showPassword ? t('register.hidePassword') : t('register.showPassword')}
                      className="password-toggle"
                      onClick={() => setShowPassword((current) => !current)}
                      title={showPassword ? t('register.hidePassword') : t('register.showPassword')}
                      type="button"
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                  {fieldErrors.password ? (
                    <span className="auth-field-error" role="alert">
                      {fieldErrors.password}
                    </span>
                  ) : null}
                </label>

                <label className="auth-field">
                  <span>{t('register.confirmPasswordLabel')}</span>
                  <div className={`auth-input-row${fieldErrors.confirmPassword ? ' is-error' : ''}`}>
                    <Lock size={18} />
                    <input
                      autoComplete="new-password"
                      maxLength={72}
                      minLength={8}
                      name="confirmPassword"
                      placeholder={t('register.confirmPasswordPlaceholder')}
                      required
                      type={showConfirmPassword ? 'text' : 'password'}
                    />
                    <button
                      aria-label={
                        showConfirmPassword
                          ? t('register.hideConfirmPassword')
                          : t('register.showConfirmPassword')
                      }
                      className="password-toggle"
                      onClick={() => setShowConfirmPassword((current) => !current)}
                      title={
                        showConfirmPassword
                          ? t('register.hideConfirmPassword')
                          : t('register.showConfirmPassword')
                      }
                      type="button"
                    >
                      {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                  {fieldErrors.confirmPassword ? (
                    <span className="auth-field-error" role="alert">
                      {fieldErrors.confirmPassword}
                    </span>
                  ) : null}
                </label>

                {passwordValue.length > 0 || confirmPasswordValue.length > 0 ? (
                  <div className="auth-pwd-strength auth-field--full" aria-live="polite">
                    {passwordValue.length > 0 ? (
                      <div className="auth-pwd-strength-meta">
                        <div className="auth-pwd-strength-bars">
                          {[1, 2, 3, 4].map((level) => (
                            <span
                              key={level}
                              className="auth-pwd-strength-bar"
                              style={
                                passwordStrengthScore >= level
                                  ? { backgroundColor: passwordStrengthColor }
                                  : undefined
                              }
                            />
                          ))}
                        </div>
                        <span className="auth-pwd-strength-label" style={{ color: passwordStrengthColor }}>
                          {passwordStrengthLabel}
                        </span>
                      </div>
                    ) : null}
                    {confirmPasswordValue.length > 0 ? (
                      <div className={`auth-pwd-match-pill ${passwordsMatch ? 'is-matched' : 'is-mismatch'}`}>
                        {passwordsMatch ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
                        <span>
                          {passwordsMatch ? t('register.strength.matched') : t('register.strength.mismatch')}
                        </span>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <label className="auth-check auth-policy auth-field--full">
                  <input name="terms" required type="checkbox" />
                  <span>
                    {t('register.termsStart')}{' '}
                    <a href="/terms" target="_blank" rel="noreferrer">
                      {t('register.termsLink')}
                    </a>{' '}
                    {t('register.termsAnd')}{' '}
                    <a href="/privacy" target="_blank" rel="noreferrer">
                      {t('register.privacyLink')}
                    </a>
                    .
                  </span>
                </label>

                <AuthRecaptchaField
                  className="auth-field--full"
                  state={recaptchaState}
                  theme={theme}
                  language={i18n.language}
                  resetSignal={recaptchaResetSignal}
                  onTokenChange={handleRecaptchaChange}
                />

                <button
                  className="auth-primary auth-field--full"
                  disabled={isSubmitting || !isFormFilled || isRecaptchaBlocked}
                  type="submit"
                >
                  {isSubmitting ? <RefreshCw size={17} className="animate-spin" /> : <UserPlus size={18} />}
                  <span>{isSubmitting ? t('register.registering') : t('register.registerButton')}</span>
                </button>
              </form>
            )}
          </div>

          <p className="auth-switch">
            {t('register.hasAccount')}
            <button disabled={isSubmitting} onClick={onSwitchMode} type="button">
              {t('register.loginNow')}
            </button>
          </p>
        </div>
      </section>
    </main>
  )
}
