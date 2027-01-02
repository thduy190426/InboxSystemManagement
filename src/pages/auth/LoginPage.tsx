import '../../styles/core/accounts-and-profile.css'
import type { FormEvent } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  UserPlus,
  X,
} from 'lucide-react'
import { GoogleOAuthProvider, useGoogleLogin } from '@react-oauth/google'
import FacebookLoginDefault from '@greatsumini/react-facebook-login'
const FacebookLogin = (FacebookLoginDefault as any).default || FacebookLoginDefault
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import type { AuthPageProps } from '../../types'
import type { AuthConfig, PendingAccountRecovery } from '../../services/api/authApi'
import loginBg from '../../bg-images/LoginBG.jpg'
import { AuthDevNotice } from '../../components/auth/AuthDevNotice'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'
import { AuthRecaptchaField } from '../../components/auth/AuthRecaptchaField'
import { AuthShowcasePanel } from '../../components/auth/AuthShowcasePanel'
import { useTheme } from '../../components/providers/ThemeProvider'
import { resolveRecaptchaState } from '../../utils/recaptchaConfig'
import {
  getSavedAccounts,
  removeSavedAccount,
  isSavedAccountSessionActive,
  type SavedAccount,
} from '../../services/storage/authStorage'

type LoginPageProps = AuthPageProps & {
  allowRegistration?: boolean
  maintenanceMode?: boolean
  authConfig?: AuthConfig
  initialPrefilledEmail?: string
  hasPendingReturnSession?: boolean
  onCancelAddAccount?: () => void
  onForgotPassword?: () => void
  twoFactorToken?: string | null
  onLogin2FA?: (code: string) => void
  onCancel2FA?: () => void
  pendingRecovery?: PendingAccountRecovery | null
  onConfirmRecovery?: () => void
  onCancelRecovery?: () => void
  accountNotice?: { tone: 'info' | 'warning' | 'danger'; message: string } | null
  onDismissAccountNotice?: () => void
  onSelectSavedAccount?: (account: SavedAccount) => Promise<boolean> | void
}

const MAX_VISIBLE_SAVED_ACCOUNTS = 3

export function LoginPage({
  allowRegistration = true,
  maintenanceMode = false,
  authConfig,
  initialPrefilledEmail = '',
  hasPendingReturnSession = false,
  onCancelAddAccount,
  errorMessage,
  isSubmitting = false,
  onSubmit,
  onSwitchMode,
  onGoogleLogin,
  onFacebookLogin,
  onForgotPassword,
  twoFactorToken,
  onLogin2FA,
  onCancel2FA,
  pendingRecovery,
  onConfirmRecovery,
  onCancelRecovery,
  accountNotice,
  onDismissAccountNotice,
  onSelectSavedAccount,
}: LoginPageProps) {
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>(() => getSavedAccounts())
  const [showAllSavedAccounts, setShowAllSavedAccounts] = useState(false)
  const [isCollapsingSavedAccounts, setIsCollapsingSavedAccounts] = useState(false)
  const [savedAccountsSlotHeight, setSavedAccountsSlotHeight] = useState<number | null>(null)
  const [scrollEdgeHints, setScrollEdgeHints] = useState<{ start: boolean; end: boolean }>({
    start: false,
    end: false,
  })
  const recentListRef = useRef<HTMLDivElement>(null)
  const collapseTimerRef = useRef<number | null>(null)
  const [showStandardForm, setShowStandardForm] = useState<boolean>(
    () => Boolean(initialPrefilledEmail) || getSavedAccounts().length === 0,
  )
  const [selectedAccount, setSelectedAccount] = useState<SavedAccount | null>(null)
  const [isVerifyingAccount, setIsVerifyingAccount] = useState<string | null>(null)
  const [prefilledEmail, setPrefilledEmail] = useState<string>(initialPrefilledEmail)
  const [identifierValue, setIdentifierValue] = useState<string>(initialPrefilledEmail)
  const [rememberLogin, setRememberLogin] = useState(true)
  const [showPassword, setShowPassword] = useState(false)
  const [recaptchaToken, setRecaptchaToken] = useState<string | null>(null)
  const [recaptchaResetSignal, setRecaptchaResetSignal] = useState(0)
  const wasSubmittingRef = useRef(isSubmitting)

  const recaptchaState = resolveRecaptchaState({
    authConfig,
    viteEnabled: import.meta.env.VITE_RECAPTCHA_ENABLED,
    siteKey: import.meta.env.VITE_RECAPTCHA_SITE_KEY,
  })
  const isRecaptchaBlocked =
    recaptchaState.status === 'misconfigured' ||
    (recaptchaState.status === 'enabled' && !recaptchaToken)
  const googleClientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim()
  const facebookAppId = String(import.meta.env.VITE_FACEBOOK_APP_ID ?? '').trim()
  const showGoogleOAuth = Boolean(googleClientId) && (authConfig?.googleEnabled ?? true)
  const showFacebookOAuth = Boolean(facebookAppId) && (authConfig?.facebookEnabled ?? true)

  const { t, i18n } = useTranslation('auth')
  const { theme } = useTheme()

  useEffect(() => {
    if (initialPrefilledEmail) {
      setPrefilledEmail(initialPrefilledEmail)
      setIdentifierValue(initialPrefilledEmail)
      setSelectedAccount(null)
      setShowStandardForm(true)
    }
  }, [initialPrefilledEmail])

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

  const handleRecaptchaChange = useCallback((token: string | null) => {
    setRecaptchaToken(token)
  }, [])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (recaptchaState.status === 'misconfigured') {
      toast.error(
        recaptchaState.reason === 'missing_site_key'
          ? t('recaptcha.missingSiteKey', {
              defaultValue:
                'Máy chủ yêu cầu reCAPTCHA nhưng thiếu VITE_RECAPTCHA_SITE_KEY ở frontend. Vui lòng kiểm tra cấu hình.',
            })
          : t('recaptcha.missingSecret', {
              defaultValue:
                'reCAPTCHA đang bật nhưng máy chủ thiếu RECAPTCHA_SECRET_KEY. Vui lòng thử lại sau.',
            }),
      )
      return
    }

    if (recaptchaState.status === 'enabled' && !recaptchaToken) {
      toast.error(
        t('recaptcha.required', {
          defaultValue: 'Vui lòng hoàn tất xác minh reCAPTCHA trước khi tiếp tục.',
        }),
      )
      return
    }

    const formData = new FormData(event.currentTarget)

    onSubmit({
      email: String(formData.get('email') ?? ''),
      password: String(formData.get('password') ?? ''),
      rememberLogin: String(rememberLogin),
      ...(recaptchaToken ? { recaptchaToken } : {}),
    })
  }

  async function handleSelectSavedAccount(account: SavedAccount) {
    setSelectedAccount(account)
    setPrefilledEmail(account.user.email)

    if (!isSavedAccountSessionActive(account) || !account.refreshToken) {
      setShowStandardForm(true)
      return
    }

    setIsVerifyingAccount(String(account.user.id))
    try {
      if (onSelectSavedAccount) {
        const success = await onSelectSavedAccount(account)
        if (!success) {
          setShowStandardForm(true)
        }
      } else {
        setShowStandardForm(true)
      }
    } catch {
      setShowStandardForm(true)
    } finally {
      setIsVerifyingAccount(null)
    }
  }

  function handleRemoveSavedAccount(e: React.MouseEvent, account: SavedAccount) {
    e.stopPropagation()
    removeSavedAccount(account.user.id)
    const remaining = getSavedAccounts()
    setSavedAccounts(remaining)
    if (selectedAccount?.user.id === account.user.id) {
      setSelectedAccount(null)
      setPrefilledEmail('')
    }
    if (remaining.length <= MAX_VISIBLE_SAVED_ACCOUNTS) {
      setShowAllSavedAccounts(false)
    }
    if (remaining.length <= MAX_VISIBLE_SAVED_ACCOUNTS) {
      if (collapseTimerRef.current !== null) {
        window.clearTimeout(collapseTimerRef.current)
        collapseTimerRef.current = null
      }
      setShowAllSavedAccounts(false)
      setIsCollapsingSavedAccounts(false)
    }
    if (remaining.length === 0) {
      setShowStandardForm(true)
    }
  }

  const hiddenSavedAccountCount = Math.max(0, savedAccounts.length - MAX_VISIBLE_SAVED_ACCOUNTS)
  const hasOverflowSavedAccounts = hiddenSavedAccountCount > 0
  const isScrollableSavedList = hasOverflowSavedAccounts && (showAllSavedAccounts || isCollapsingSavedAccounts)

  const syncScrollEdgeHints = useCallback(() => {
    const list = recentListRef.current
    if (!list || !isScrollableSavedList) {
      setScrollEdgeHints((prev) => (prev.start || prev.end ? { start: false, end: false } : prev))
      return
    }
    const start = list.scrollTop > 2
    const end = list.scrollTop + list.clientHeight < list.scrollHeight - 2
    setScrollEdgeHints((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
  }, [isScrollableSavedList])

  const measureSavedAccountsSlotHeight = useCallback(() => {
    const list = recentListRef.current
    if (!list || !hasOverflowSavedAccounts) {
      setSavedAccountsSlotHeight(null)
      return
    }
    const cards = Array.from(list.children).filter((el): el is HTMLElement =>
      el.classList.contains('recent-account-card'),
    )
    if (cards.length < MAX_VISIBLE_SAVED_ACCOUNTS) return
    const first = cards[0]
    const lastVisible = cards[MAX_VISIBLE_SAVED_ACCOUNTS - 1]
    const measured = Math.ceil(lastVisible.offsetTop + lastVisible.offsetHeight - first.offsetTop + 8)
    if (measured > 0) {
      setSavedAccountsSlotHeight((prev) => (prev === measured ? prev : measured))
    }
  }, [hasOverflowSavedAccounts])

  useLayoutEffect(() => {
    measureSavedAccountsSlotHeight()
    const list = recentListRef.current
    if (!list || !hasOverflowSavedAccounts || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => {
      measureSavedAccountsSlotHeight()
      syncScrollEdgeHints()
    })
    observer.observe(list)
    const cards = Array.from(list.children).filter((el): el is HTMLElement =>
      el.classList.contains('recent-account-card'),
    )
    cards.slice(0, MAX_VISIBLE_SAVED_ACCOUNTS).forEach((card) => observer.observe(card))
    return () => observer.disconnect()
  }, [hasOverflowSavedAccounts, measureSavedAccountsSlotHeight, syncScrollEdgeHints, savedAccounts, showStandardForm])

  useEffect(() => {
    return () => {
      if (collapseTimerRef.current !== null) {
        window.clearTimeout(collapseTimerRef.current)
      }
    }
  }, [])

  function handleToggleSavedAccounts() {
    const list = recentListRef.current
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current)
      collapseTimerRef.current = null
    }

    if (!showAllSavedAccounts) {
      setIsCollapsingSavedAccounts(false)
      setShowAllSavedAccounts(true)
      window.requestAnimationFrame(() => {
        const currentList = recentListRef.current
        if (!currentList) return
        const cards = Array.from(currentList.children).filter((el): el is HTMLElement =>
          el.classList.contains('recent-account-card'),
        )
        const nextCard = cards[MAX_VISIBLE_SAVED_ACCOUNTS]
        const firstCard = cards[0]
        if (nextCard && firstCard) {
          const targetBottom = nextCard.offsetTop + nextCard.offsetHeight - firstCard.offsetTop + 8
          const targetTop = Math.max(
            0,
            Math.min(
              currentList.scrollHeight - currentList.clientHeight,
              targetBottom - currentList.clientHeight,
            ),
          )
          currentList.scrollTo({
            top: targetTop,
            behavior: prefersReducedMotion ? 'auto' : 'smooth',
          })
        }
        syncScrollEdgeHints()
      })
      return
    }

    setShowAllSavedAccounts(false)
    if (!list || prefersReducedMotion || list.scrollTop <= 1) {
      if (list) list.scrollTop = 0
      setIsCollapsingSavedAccounts(false)
      setScrollEdgeHints({ start: false, end: false })
      return
    }

    setIsCollapsingSavedAccounts(true)
    list.scrollTo({ top: 0, behavior: 'smooth' })
    collapseTimerRef.current = window.setTimeout(() => {
      if (recentListRef.current) {
        recentListRef.current.scrollTop = 0
      }
      setIsCollapsingSavedAccounts(false)
      setScrollEdgeHints({ start: false, end: false })
      collapseTimerRef.current = null
    }, 340)
  }

  const activePaneKey = pendingRecovery
    ? `recovery-${pendingRecovery.mode}`
    : twoFactorToken
      ? 'two-factor'
      : savedAccounts.length > 0 && !showStandardForm
        ? 'recent-accounts'
        : 'standard-login'

  const prevPaneKeyRef = useRef(activePaneKey)
  useEffect(() => {
    if (prevPaneKeyRef.current !== activePaneKey) {
      prevPaneKeyRef.current = activePaneKey
      setRecaptchaToken(null)
    }
  }, [activePaneKey])

  const formattedRecoveryDeadline = (() => {
    if (!pendingRecovery?.deletionScheduledAt) return ''
    const parsed = new Date(pendingRecovery.deletionScheduledAt)
    if (Number.isNaN(parsed.getTime())) return pendingRecovery.deletionScheduledAt
    try {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(parsed)
    } catch {
      return parsed.toLocaleString()
    }
  })()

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
      <section className="auth-card auth-card--split" aria-labelledby="login-title">
        <AuthShowcasePanel
          mode="login"
          allowRegistration={allowRegistration}
          onSwitchMode={onSwitchMode}
          isSwitchDisabled={isSubmitting}
        />

        <div className="auth-form-pane">
          {!twoFactorToken && !pendingRecovery && allowRegistration ? (
            <div className="auth-mode-tabs" role="tablist" aria-label={t('login.loginButton')}>
              <button type="button" role="tab" aria-selected="true" className="auth-mode-tab is-active">
                <LogIn size={15} />
                <span>{t('login.loginButton')}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected="false"
                className="auth-mode-tab"
                disabled={isSubmitting}
                onClick={onSwitchMode}
              >
                <UserPlus size={15} />
                <span>{t('register.registerButton')}</span>
              </button>
            </div>
          ) : null}

          {!twoFactorToken && !pendingRecovery ? <AuthDevNotice /> : null}

          {!pendingRecovery && accountNotice ? (
            <div className={`auth-account-notice auth-account-notice--${accountNotice.tone}`} role="status">
              <AlertTriangle size={16} />
              <span>{accountNotice.message}</span>
              {onDismissAccountNotice ? (
                <button
                  type="button"
                  className="auth-account-notice-close"
                  aria-label="Close"
                  onClick={onDismissAccountNotice}
                >
                  <X size={14} />
                </button>
              ) : null}
            </div>
          ) : null}

          {maintenanceMode ? (
            <div className="auth-warning-notice" role="status">
              <AlertTriangle size={16} />
              <span>
                {t('login.maintenanceNotice', {
                  defaultValue: 'Hệ thống đang bảo trì. Chỉ tài khoản Quản trị viên mới có thể đăng nhập lúc này.',
                })}
              </span>
            </div>
          ) : null}

          {hasPendingReturnSession && onCancelAddAccount && !twoFactorToken ? (
            <button type="button" className="auth-back-link" onClick={onCancelAddAccount}>
              <ArrowLeft size={15} />
              <span>{t('accountSwitcher.returnToCurrentSession', { defaultValue: 'Quay lại tài khoản hiện tại' })}</span>
            </button>
          ) : null}

          <div key={activePaneKey} className="auth-pane-transition">
            {pendingRecovery ? (
              <div className="auth-recovery-card" role="region" aria-labelledby="recovery-title">
                <div className="auth-card-header">
                  <span className="section-kicker">
                    <RotateCcw size={13} />
                    <span>
                      {pendingRecovery.mode === 'cancel_deletion'
                        ? t('settings:recoveryKickerDeletion', { defaultValue: 'Chờ xóa tài khoản' })
                        : t('settings:recoveryKickerDeactivated', { defaultValue: 'Tài khoản tạm ẩn' })}
                    </span>
                  </span>
                  <h1 id="recovery-title">
                    {pendingRecovery.mode === 'cancel_deletion'
                      ? t('settings:recoveryTitleDeletion', { defaultValue: 'Tài khoản đang được lên lịch xóa' })
                      : t('settings:recoveryTitleDeactivated', { defaultValue: 'Tài khoản đang tạm vô hiệu hóa' })}
                  </h1>
                  <p>
                    {pendingRecovery.mode === 'cancel_deletion'
                      ? t('settings:recoverySubDeletion', {
                          defaultValue:
                            'Đăng nhập không tự động khôi phục tài khoản. Vui lòng chọn hủy lịch xóa để tiếp tục hoặc giữ lịch xóa và đăng xuất.',
                        })
                      : t('settings:recoverySubDeactivated', {
                          defaultValue:
                            'Đăng nhập không tự động kích hoạt lại tài khoản. Vui lòng xác nhận nếu bạn muốn kích hoạt lại.',
                        })}
                  </p>
                </div>

                <div className="auth-recovery-account">
                  {pendingRecovery.account.avatarUrl ? (
                    <img src={pendingRecovery.account.avatarUrl} alt="" className="auth-recovery-avatar" loading="lazy" decoding="async" />
                  ) : (
                    <div className="auth-recovery-avatar-fallback" aria-hidden="true">
                      {(pendingRecovery.account.displayName || pendingRecovery.account.fullName || 'U')[0]}
                    </div>
                  )}
                  <div className="auth-recovery-account-meta">
                    <strong>{pendingRecovery.account.displayName || pendingRecovery.account.fullName}</strong>
                    {pendingRecovery.account.email ? <small>{pendingRecovery.account.email}</small> : null}
                  </div>
                </div>

                {pendingRecovery.mode === 'cancel_deletion' && formattedRecoveryDeadline ? (
                  <div className="auth-recovery-deadline" role="note">
                    <CalendarClock size={16} />
                    <span>
                      {t('settings:recoveryDeadlineLabel', {
                        date: formattedRecoveryDeadline,
                        defaultValue: `Thời hạn xóa vĩnh viễn (theo múi giờ của bạn): ${formattedRecoveryDeadline}`,
                      })}
                    </span>
                  </div>
                ) : null}

                {errorMessage ? (
                  <div className="auth-error-notice" role="alert" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <AlertCircle size={16} />
                      <span>{errorMessage}</span>
                    </div>
                    {/khóa|bị tạm khóa|vô hiệu|disabled|suspended|banned|locked/i.test(errorMessage) ? (
                      <a
                        href="/appeal"
                        style={{
                          fontSize: '0.82rem',
                          fontWeight: 600,
                          color: 'inherit',
                          textDecoration: 'underline',
                          paddingLeft: 24,
                        }}
                      >
                        {t('common:appealPage.loginAppealCta', {
                          defaultValue: 'Cho rằng đây là nhầm lẫn? Gửi đơn kháng nghị mở khóa →',
                        })}
                      </a>
                    ) : null}
                  </div>
                ) : null}

                <div className="auth-recovery-actions">
                  <button
                    type="button"
                    className="auth-primary"
                    disabled={isSubmitting}
                    onClick={onConfirmRecovery}
                  >
                    <RotateCcw size={16} />
                    <span>
                      {pendingRecovery.mode === 'cancel_deletion'
                        ? t('settings:recoveryConfirmDeletion', { defaultValue: 'Hủy yêu cầu xóa và khôi phục' })
                        : t('settings:recoveryConfirmDeactivated', { defaultValue: 'Kích hoạt lại' })}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="auth-recovery-secondary"
                    disabled={isSubmitting}
                    onClick={onCancelRecovery}
                  >
                    <LogOut size={16} />
                    <span>
                      {pendingRecovery.mode === 'cancel_deletion'
                        ? t('settings:recoveryCancelDeletion', { defaultValue: 'Giữ lịch xóa và đăng xuất' })
                        : t('settings:recoveryCancelDeactivated', { defaultValue: 'Đăng xuất' })}
                    </span>
                  </button>
                </div>
              </div>
            ) : !twoFactorToken && savedAccounts.length > 0 && !showStandardForm ? (
              <>
                <div className="auth-card-header">
                  <span className="section-kicker">
                    <LogIn size={13} />
                    <span>{t('login.loginButton')}</span>
                  </span>
                  <h1 id="login-title">
                    {t('accountSwitcher.recentAccounts', { defaultValue: 'Tài khoản gần đây' })}
                  </h1>
                  <p>
                    {t('accountSwitcher.recentAccountsSub', {
                      defaultValue: 'Nhấp vào ảnh đại diện hoặc đăng nhập bằng tài khoản khác.',
                    })}
                  </p>
                </div>

                {errorMessage ? (
                  <div className="auth-error-notice" role="alert" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <AlertCircle size={16} />
                      <span>{errorMessage}</span>
                    </div>
                    {/khóa|bị tạm khóa|vô hiệu|disabled|suspended|banned|locked/i.test(errorMessage) ? (
                      <a
                        href="/appeal"
                        style={{
                          fontSize: '0.82rem',
                          fontWeight: 600,
                          color: 'inherit',
                          textDecoration: 'underline',
                          paddingLeft: 24,
                        }}
                      >
                        {t('common:appealPage.loginAppealCta', {
                          defaultValue: 'Cho rằng đây là nhầm lẫn? Gửi đơn kháng nghị mở khóa →',
                        })}
                      </a>
                    ) : null}
                  </div>
                ) : null}

                <div className="recent-accounts-container">
                  <div
                    className={`recent-accounts-viewport${hasOverflowSavedAccounts ? ' is-capped' : ''}${
                      isScrollableSavedList ? ' is-scrollable' : ''
                    }${scrollEdgeHints.start ? ' has-more-start' : ''}${scrollEdgeHints.end ? ' has-more-end' : ''}`}
                    style={
                      hasOverflowSavedAccounts && savedAccountsSlotHeight
                        ? ({ '--recent-accounts-slot-h': `${savedAccountsSlotHeight}px` } as React.CSSProperties)
                        : undefined
                    }
                  >
                  <div
                    id="recent-accounts-list"
                    ref={recentListRef}
                    className={`recent-accounts-list${hasOverflowSavedAccounts ? ' is-capped' : ''}${
                      showAllSavedAccounts ? ' is-expanded' : ''
                    }${isScrollableSavedList ? ' is-scrollable' : ''}`}
                    onScroll={isScrollableSavedList ? syncScrollEdgeHints : undefined}
                  >
                  {savedAccounts.map((account, index) => {
                    const isThisVerifying = isVerifyingAccount === String(account.user.id)
                    const hasActiveSession = isSavedAccountSessionActive(account)
                    const isExtraAccount = index >= MAX_VISIBLE_SAVED_ACCOUNTS
                    const isHiddenExtra = isExtraAccount && !showAllSavedAccounts
                    const staggerIndex = Math.min(Math.max(0, index - MAX_VISIBLE_SAVED_ACCOUNTS), 4)
                    return (
                      <div
                        key={account.user.id}
                        role="button"
                        aria-hidden={isHiddenExtra ? true : undefined}
                        tabIndex={isVerifyingAccount || isHiddenExtra ? -1 : 0}
                        className={`recent-account-card${isVerifyingAccount ? ' is-busy' : ''}${
                          isVerifyingAccount && !isThisVerifying ? ' is-dimmed' : ''
                        }${isExtraAccount ? ' is-extra' : ''}${isHiddenExtra ? ' is-hidden-extra' : ''}`}
                        style={
                          isExtraAccount
                            ? ({ '--ra-stagger': `${staggerIndex * 38}ms` } as React.CSSProperties)
                            : undefined
                        }
                        onClick={() => {
                          if (!isHiddenExtra) void handleSelectSavedAccount(account)
                        }}
                        onKeyDown={(e) => {
                          if ((e.key === 'Enter' || e.key === ' ') && !isVerifyingAccount && !isHiddenExtra) {
                            e.preventDefault()
                            void handleSelectSavedAccount(account)
                          }
                        }}
                      >
                        {account.user.avatarUrl ? (
                          <img
                            src={account.user.avatarUrl}
                            alt=""
                            className="recent-account-avatar"
                            decoding="async"
                            loading="lazy"
                          />
                        ) : (
                          <div className="recent-account-avatar-fallback">
                            {account.user.displayName?.[0] || account.user.fullName?.[0] || 'U'}
                          </div>
                        )}

                        <div className="recent-account-meta">
                          <div className="recent-account-name">
                            {account.user.displayName || account.user.fullName}
                          </div>
                          <div className={`recent-account-email${isThisVerifying ? ' is-verifying' : ''}`}>
                            {isThisVerifying ? (
                              <>
                                <RefreshCw size={12} className="animate-spin" />
                                <span>{t('translation:app.loadingTitle', { defaultValue: 'Đang kiểm tra phiên' })}</span>
                              </>
                            ) : (
                              account.user.email
                            )}
                          </div>
                          <span className={`recent-account-session-badge ${hasActiveSession ? 'is-active' : account.signedOut ? 'is-signed-out' : 'is-expired'}`}>
                            {hasActiveSession
                              ? t('accountSwitcher.sessionReady', { defaultValue: 'Phiên sẵn sàng' })
                              : account.signedOut
                                ? t('accountSwitcher.signedOutShort', { defaultValue: 'Đã đăng xuất • Nhấn để đăng nhập lại' })
                                : t('accountSwitcher.sessionExpiredShort', { defaultValue: 'Hết phiên • Cần đăng nhập lại' })}
                          </span>
                        </div>

                        <button
                          type="button"
                          className="recent-account-remove-btn"
                          aria-label={t('accountSwitcher.removeAccount', { defaultValue: 'Xóa tài khoản khỏi thiết bị' })}
                          title={t('accountSwitcher.removeAccount', { defaultValue: 'Xóa tài khoản khỏi thiết bị' })}
                          onClick={(e) => handleRemoveSavedAccount(e, account)}
                          tabIndex={isVerifyingAccount || isHiddenExtra ? -1 : 0}
                          disabled={Boolean(isVerifyingAccount) || isHiddenExtra}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    )
                  })}
                  </div>
                  </div>

                  {hiddenSavedAccountCount > 0 ? (
                    <button
                      type="button"
                      className={`recent-accounts-toggle-btn${showAllSavedAccounts ? ' is-expanded' : ''}`}
                      aria-expanded={showAllSavedAccounts}
                      aria-controls="recent-accounts-list"
                      disabled={Boolean(isVerifyingAccount)}
                      onClick={handleToggleSavedAccounts}
                    >
                      <ChevronDown size={15} className="recent-accounts-toggle-chevron" aria-hidden="true" />
                      <span
                        key={showAllSavedAccounts ? 'less' : 'more'}
                        className="recent-accounts-toggle-label"
                      >
                        {showAllSavedAccounts
                          ? t('accountSwitcher.showLessAccounts', { defaultValue: 'Thu gọn' })
                          : t('accountSwitcher.showMoreAccounts', {
                              count: hiddenSavedAccountCount,
                              defaultValue: `Xem thêm (${hiddenSavedAccountCount})`,
                            })}
                      </span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    className="auth-add-account-btn"
                    disabled={Boolean(isVerifyingAccount)}
                    onClick={() => {
                      setSelectedAccount(null)
                      setPrefilledEmail('')
                      setShowStandardForm(true)
                    }}
                  >
                    <Plus size={18} />
                    <span>{t('accountSwitcher.addAccount', { defaultValue: 'Đăng nhập bằng tài khoản khác' })}</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="auth-card-header">
                  <div className="auth-card-header-top">
                    {savedAccounts.length > 0 && !twoFactorToken ? (
                      <button
                        type="button"
                        className="auth-back-link"
                        onClick={() => {
                          setSelectedAccount(null)
                          setPrefilledEmail('')
                          setShowStandardForm(false)
                        }}
                      >
                        <ChevronLeft size={16} />
                        <span>{t('accountSwitcher.recentAccounts', { defaultValue: 'Tài khoản gần đây' })}</span>
                      </button>
                    ) : null}
                    <span className="section-kicker">
                      {twoFactorToken ? <KeyRound size={13} /> : <LogIn size={13} />}
                      <span>{twoFactorToken ? t('login.twoFactorConfirm') : t('login.loginButton')}</span>
                    </span>
                  </div>
                  <h1 id="login-title">
                    {twoFactorToken ? t('login.twoFactorLabel') : t('login.title')}
                  </h1>
                  <p>
                    {twoFactorToken
                      ? t('login.twoFactorHint', {
                          defaultValue: 'Nhập mã 6 chữ số từ ứng dụng xác thực hoặc mã dự phòng 8 ký tự.',
                        })
                      : t('login.subtitle')}
                  </p>
                </div>

                {selectedAccount && !twoFactorToken ? (
                  <div className="auth-selected-banner">
                    {selectedAccount.user.avatarUrl ? (
                      <img
                        src={selectedAccount.user.avatarUrl}
                        alt=""
                        decoding="async"
                        className="auth-selected-banner-avatar"
                      />
                    ) : (
                      <div className="auth-selected-banner-fallback">
                        {selectedAccount.user.displayName?.[0] || selectedAccount.user.fullName?.[0] || 'U'}
                      </div>
                    )}
                    <div className="auth-selected-banner-info">
                      <strong>{selectedAccount.user.displayName || selectedAccount.user.fullName}</strong>
                      <span>{selectedAccount.user.email}</span>
                    </div>
                    <button
                      type="button"
                      className="auth-selected-banner-switch"
                      onClick={() => {
                        setSelectedAccount(null)
                        setPrefilledEmail('')
                        setShowStandardForm(false)
                      }}
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                      <span>{t('accountSwitcher.switchAccount', { defaultValue: 'Đổi' })}</span>
                    </button>
                  </div>
                ) : null}

                {errorMessage ? (
                  <div className="auth-error-notice" role="alert" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <AlertCircle size={16} />
                      <span>{errorMessage}</span>
                    </div>
                    {/khóa|bị tạm khóa|vô hiệu|disabled|suspended|banned|locked/i.test(errorMessage) ? (
                      <a
                        href="/appeal"
                        style={{
                          fontSize: '0.82rem',
                          fontWeight: 600,
                          color: 'inherit',
                          textDecoration: 'underline',
                          paddingLeft: 24,
                        }}
                      >
                        {t('common:appealPage.loginAppealCta', {
                          defaultValue: 'Cho rằng đây là nhầm lẫn? Gửi đơn kháng nghị mở khóa →',
                        })}
                      </a>
                    ) : null}
                  </div>
                ) : null}

                {twoFactorToken ? (
                  <form
                    className="auth-form"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const formData = new FormData(e.currentTarget)
                      const code = String(formData.get('code') ?? '').trim()
                      if (code && onLogin2FA) onLogin2FA(code)
                    }}
                  >
                    <label className="auth-field" htmlFor="login-2fa-code">
                      <span>{t('login.twoFactorLabel')}</span>
                      <div className="auth-input-row">
                        <Lock size={18} />
                        <input
                          id="login-2fa-code"
                          name="code"
                          autoComplete="one-time-code"
                          autoFocus
                          inputMode="text"
                          autoCapitalize="none"
                          spellCheck={false}
                          maxLength={12}
                          placeholder={t('login.twoFactorPlaceholder')}
                          required
                          type="text"
                          minLength={6}
                        />
                      </div>
                    </label>
                    <div className="auth-form-actions-stack">
                      <button className="auth-primary" disabled={isSubmitting} type="submit">
                        <span>{t('login.twoFactorConfirm')}</span>
                        <ArrowRight size={18} />
                      </button>
                      <button className="auth-secondary" disabled={isSubmitting} type="button" onClick={onCancel2FA}>
                        {t('login.twoFactorCancel')}
                      </button>
                    </div>
                  </form>
                ) : (
                  <form className="auth-form" onSubmit={handleSubmit}>
                    <label className="auth-field" htmlFor="login-email">
                      <span>{t('login.emailLabel')}</span>
                      <div className="auth-input-row">
                        {/^\+?[0-9()\s.-]{3,}$/.test(identifierValue.trim()) && !identifierValue.includes('@') ? (
                          <Phone size={18} />
                        ) : (
                          <Mail size={18} />
                        )}
                        <input
                          key={prefilledEmail}
                          id="login-email"
                          autoComplete="username"
                          defaultValue={prefilledEmail}
                          name="email"
                          onChange={(e) => setIdentifierValue(e.target.value)}
                          placeholder={t('login.emailPlaceholder')}
                          required
                          type="text"
                        />
                      </div>
                    </label>

                    <label className="auth-field" htmlFor="login-password">
                      <span>{t('login.passwordLabel')}</span>
                      <div className="auth-input-row">
                        <Lock size={18} />
                        <input
                          id="login-password"
                          autoComplete="current-password"
                          minLength={6}
                          name="password"
                          placeholder={t('login.passwordPlaceholder')}
                          required
                          type={showPassword ? 'text' : 'password'}
                        />
                        <button
                          aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                          className="password-toggle"
                          onClick={() => setShowPassword((current) => !current)}
                          title={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                          type="button"
                        >
                          {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                      </div>
                    </label>

                    <div className="auth-form-row">
                      <label className="auth-check">
                        <input
                          checked={rememberLogin}
                          onChange={(e) => setRememberLogin(e.target.checked)}
                          name="rememberLogin"
                          type="checkbox"
                        />
                        <span>{t('login.rememberLogin')}</span>
                      </label>
                      <button className="auth-link-btn" type="button" onClick={onForgotPassword}>
                        {t('login.forgotPasswordLink')}
                      </button>
                    </div>

                    <AuthRecaptchaField
                      state={recaptchaState}
                      theme={theme}
                      language={i18n.language}
                      resetSignal={recaptchaResetSignal}
                      onTokenChange={handleRecaptchaChange}
                    />

                    <button
                      className="auth-primary"
                      disabled={isSubmitting || isRecaptchaBlocked}
                      type="submit"
                    >
                      <span>{isSubmitting ? t('login.loggingIn') : t('login.loginButton')}</span>
                      {isSubmitting ? <RefreshCw size={17} className="animate-spin" /> : <ArrowRight size={18} />}
                    </button>
                  </form>
                )}

                {!twoFactorToken && (showGoogleOAuth || showFacebookOAuth) ? (
                  <>
                    <div className="auth-divider">
                      <span>{t('login.or')}</span>
                    </div>

                    <div className="auth-oauth-group">
                      {showGoogleOAuth ? (
                        <GoogleOAuthProvider clientId={googleClientId}>
                          <GoogleLoginActionButton
                            disabled={isSubmitting}
                            label={t('login.googleLogin')}
                            errorText={t('login.googleLoginFailed')}
                            onSuccess={async (accessToken) => {
                              if (onGoogleLogin) {
                                await onGoogleLogin(accessToken, rememberLogin)
                              }
                            }}
                          />
                        </GoogleOAuthProvider>
                      ) : null}

                      {showFacebookOAuth ? (
                        <FacebookLogin
                          appId={facebookAppId}
                          onSuccess={async (response: any) => {
                            if (onFacebookLogin && response.accessToken) {
                              await onFacebookLogin(response.accessToken, rememberLogin)
                            }
                          }}
                          onFail={() => {
                            toast.error(t('login.facebookLoginFailed'))
                          }}
                          render={({ onClick }: any) => (
                            <button
                              className="auth-facebook-btn"
                              disabled={isSubmitting}
                              onClick={onClick}
                              type="button"
                            >
                              <svg
                                version="1.1"
                                xmlns="http://www.w3.org/2000/svg"
                                viewBox="0 0 24 24"
                                style={{ width: '19px', height: '19px', flexShrink: 0 }}
                              >
                                <path fill="#1877F2" d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.469h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.469h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                                <path fill="#fff" d="M16.671 15.542l.532-3.469h-3.328v-2.25c0-.949.465-1.874 1.956-1.874h1.514V5.006s-1.374-.235-2.686-.235c-2.741 0-4.533 1.662-4.533 4.669v2.633H7.078v3.469h3.047v8.385a12.09 12.09 0 003.75 0v-8.385h2.796z" />
                              </svg>
                              <span>{t('login.facebookLogin')}</span>
                            </button>
                          )}
                        />
                      ) : null}
                    </div>
                  </>
                ) : null}
              </>
            )}
          </div>

          {allowRegistration ? (
            <p className="auth-switch">
              {t('login.noAccount')}
              <button disabled={isSubmitting} onClick={onSwitchMode} type="button">
                {t('login.createNewAccount')}
              </button>
            </p>
          ) : (
            <p className="auth-switch auth-switch--muted">
              {t('login.registrationClosedNotice', {
                defaultValue: 'Tính năng đăng ký tài khoản mới đang tạm đóng bởi Quản trị viên.',
              })}
            </p>
          )}
        </div>
      </section>
    </main>
  )
}

function GoogleLoginActionButton({
  disabled,
  label,
  errorText,
  onSuccess,
}: {
  disabled: boolean
  label: string
  errorText: string
  onSuccess: (accessToken: string) => Promise<void>
}) {
  const triggerGoogleLogin = useGoogleLogin({
    onSuccess: async (tokenResponse) => {
      await onSuccess(tokenResponse.access_token)
    },
    onError: () => {
      toast.error(errorText)
    },
  })

  return (
    <button
      className="auth-google-btn"
      disabled={disabled}
      onClick={() => triggerGoogleLogin()}
      type="button"
    >
      <svg
        version="1.1"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 48 48"
        style={{ width: '19px', height: '19px', flexShrink: 0 }}
        aria-hidden="true"
      >
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        <path fill="none" d="M0 0h48v48H0z" />
      </svg>
      <span>{label}</span>
    </button>
  )
}
