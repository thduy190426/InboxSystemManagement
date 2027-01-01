import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  CheckCircle2,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import {
  confirmEmailChange,
  listMyOauthAccounts,
  requestEmailChange,
  unlinkMyOauthAccount,
} from '../../services/api/userApi'
import { Card } from './SettingsPrimitives'

type OAuthAccountItem = {
  provider: 'google' | 'facebook'
  email: string | null
  linkedAt: string
}

type AccountSecurityExtrasSectionProps = {
  highlightedSection: string | null
  currentUser: AuthUser | null
  onUserChange: (user: AuthUser) => void
  onJumpToSection?: (sectionId: string) => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
  t: any
}

function formatShortDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`
}

export function AccountSecurityExtrasSection({
  highlightedSection,
  currentUser,
  onUserChange,
  onJumpToSection,
  pushToast,
  t,
}: AccountSecurityExtrasSectionProps) {
  // Email change (OTP) state
  const [isEmailExpanded, setIsEmailExpanded] = useState(false)
  const [newEmail, setNewEmail] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [totpToken, setTotpToken] = useState('')
  const [pendingEmail, setPendingEmail] = useState<string | null>(null)
  const [otpExpiresAt, setOtpExpiresAt] = useState<string | null>(null)
  const [otpCode, setOtpCode] = useState('')
  const [isRequestingEmail, setIsRequestingEmail] = useState(false)
  const [isConfirmingEmail, setIsConfirmingEmail] = useState(false)
  const [emailError, setEmailError] = useState('')

  // OAuth linked accounts state
  const [isOauthExpanded, setIsOauthExpanded] = useState(false)
  const [oauthLoading, setOauthLoading] = useState(false)
  const [oauthLoaded, setOauthLoaded] = useState(false)
  const [oauthError, setOauthError] = useState('')
  const [oauthHasPassword, setOauthHasPassword] = useState(currentUser?.hasPassword !== false)
  const [oauthAccounts, setOauthAccounts] = useState<OAuthAccountItem[]>([])
  const [unlinkingProvider, setUnlinkingProvider] = useState<string | null>(null)

  useEffect(() => {
    if (highlightedSection === 'email-change') setIsEmailExpanded(true)
    if (highlightedSection === 'oauth-accounts') setIsOauthExpanded(true)
  }, [highlightedSection])

  const loadOauthAccounts = useCallback(async () => {
    setOauthLoading(true)
    setOauthError('')
    try {
      const res = await listMyOauthAccounts()
      setOauthHasPassword(Boolean(res.hasPassword))
      setOauthAccounts(Array.isArray(res.accounts) ? res.accounts : [])
      setOauthLoaded(true)
    } catch (err) {
      setOauthError(
        err instanceof Error
          ? err.message
          : t('oauthAccounts.loadError', { defaultValue: 'Không thể tải danh sách tài khoản liên kết' }),
      )
    } finally {
      setOauthLoading(false)
    }
  }, [t])

  useEffect(() => {
    if (isOauthExpanded && !oauthLoaded && !oauthLoading) {
      void loadOauthAccounts()
    }
  }, [isOauthExpanded, oauthLoaded, oauthLoading, loadOauthAccounts])

  const handleRequestEmailChange = async (event: FormEvent) => {
    event.preventDefault()
    setEmailError('')
    const trimmedEmail = newEmail.trim().toLowerCase()
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setEmailError(t('emailChange.invalidEmail', { defaultValue: 'Địa chỉ email mới không hợp lệ' }))
      return
    }
    if (currentUser?.email && trimmedEmail === currentUser.email.trim().toLowerCase()) {
      setEmailError(t('emailChange.sameEmail', { defaultValue: 'Email mới phải khác email hiện tại' }))
      return
    }
    if (currentUser?.hasPassword !== false && !currentPassword) {
      setEmailError(t('emailChange.passwordRequired', { defaultValue: 'Vui lòng nhập mật khẩu hiện tại để xác minh' }))
      return
    }
    if (currentUser?.twoFactorEnabled && !totpToken.trim()) {
      setEmailError(t('emailChange.totpRequired', { defaultValue: 'Vui lòng nhập mã xác thực 2 bước (2FA)' }))
      return
    }

    setIsRequestingEmail(true)
    try {
      const res = await requestEmailChange(trimmedEmail, {
        ...(currentUser?.hasPassword !== false ? { currentPassword } : {}),
        ...(currentUser?.twoFactorEnabled ? { totpToken: totpToken.trim() } : {}),
      })
      setPendingEmail(trimmedEmail)
      setOtpExpiresAt(res.expiresAt || null)
      setOtpCode('')
      pushToast(
        res.message || t('emailChange.otpSent', { defaultValue: 'Đã gửi mã xác minh 6 chữ số tới email mới' }),
        'info',
      )
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t('emailChange.requestError', { defaultValue: 'Không thể gửi mã xác minh email' })
      setEmailError(msg)
      pushToast(msg, 'error')
    } finally {
      setIsRequestingEmail(false)
    }
  }

  const handleConfirmEmailChange = async (event: FormEvent) => {
    event.preventDefault()
    setEmailError('')
    const cleaned = otpCode.trim()
    if (!/^\d{6}$/.test(cleaned)) {
      setEmailError(t('emailChange.invalidOtp', { defaultValue: 'Mã xác minh phải gồm đúng 6 chữ số' }))
      return
    }
    setIsConfirmingEmail(true)
    try {
      const res = await confirmEmailChange(cleaned)
      if (currentUser) {
        onUserChange({
          ...currentUser,
          email: res.value,
          isEmailVerified: true,
        })
      }
      setPendingEmail(null)
      setOtpExpiresAt(null)
      setOtpCode('')
      setNewEmail('')
      setCurrentPassword('')
      setTotpToken('')
      pushToast(
        res.message || t('emailChange.confirmed', { defaultValue: 'Đã cập nhật và xác minh email mới' }),
        'info',
      )
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t('emailChange.confirmError', { defaultValue: 'Không thể xác minh email mới' })
      setEmailError(msg)
      pushToast(msg, 'error')
    } finally {
      setIsConfirmingEmail(false)
    }
  }

  const handleUnlinkOauth = async (provider: 'google' | 'facebook') => {
    setUnlinkingProvider(provider)
    try {
      const res = await unlinkMyOauthAccount(provider)
      setOauthAccounts((prev) => prev.filter((item) => item.provider !== provider))
      pushToast(
        res.message || t('oauthAccounts.unlinked', { defaultValue: 'Đã hủy liên kết tài khoản' }),
        'info',
      )
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : t('oauthAccounts.unlinkError', { defaultValue: 'Không thể hủy liên kết tài khoản' }),
        'error',
      )
    } finally {
      setUnlinkingProvider(null)
    }
  }

  const cannotUnlinkLastMethod = !oauthHasPassword && oauthAccounts.length <= 1

  return (
    <>
      <Card
        id="email-change"
        isHighlighted={highlightedSection === 'email-change'}
        icon={<Mail size={16} />}
        title={t('emailChange.title', { defaultValue: 'Đổi địa chỉ Email (xác minh OTP)' })}
        description={t('emailChange.description', {
          defaultValue:
            'Cập nhật email đăng nhập với xác minh 2 lớp. Sau khi đổi thành công, các phiên đăng nhập khác sẽ tự động đăng xuất.',
        })}
        collapsible
        isExpanded={isEmailExpanded}
        onToggleExpand={() => setIsEmailExpanded((prev) => !prev)}
        expandLabel={t('expandSection', { defaultValue: 'Mở rộng' })}
        collapseLabel={t('collapseSection', { defaultValue: 'Thu gọn' })}
      >
        <div className="sp-field-group">
          <div className="sp-hint" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span>{t('emailChange.currentEmailLabel', { defaultValue: 'Email hiện tại:' })}</span>
            <strong>{currentUser?.email || '—'}</strong>
            {currentUser?.isEmailVerified ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: 12,
                  color: 'var(--success, #10b981)',
                  fontWeight: 600,
                }}
              >
                <CheckCircle2 size={13} />
                {t('emailChange.verifiedBadge', { defaultValue: 'Đã xác minh' })}
              </span>
            ) : null}
          </div>

          {!pendingEmail ? (
            <form className="sp-field-group" onSubmit={handleRequestEmailChange}>
              <div className="sp-field">
                <label htmlFor="settings-new-email">
                  <Mail size={13} />
                  <span>{t('emailChange.newEmailLabel', { defaultValue: 'Địa chỉ email mới' })}</span>
                </label>
                <input
                  id="settings-new-email"
                  type="email"
                  autoComplete="email"
                  maxLength={190}
                  value={newEmail}
                  onChange={(e) => {
                    setNewEmail(e.target.value)
                    if (emailError) setEmailError('')
                  }}
                  placeholder="name@example.com"
                />
              </div>

              {currentUser?.hasPassword !== false ? (
                <div className="sp-field">
                  <label htmlFor="settings-email-current-password">
                    <Lock size={13} />
                    <span>{t('emailChange.currentPasswordLabel', { defaultValue: 'Mật khẩu hiện tại' })}</span>
                  </label>
                  <input
                    id="settings-email-current-password"
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => {
                      setCurrentPassword(e.target.value)
                      if (emailError) setEmailError('')
                    }}
                    placeholder="••••••••"
                  />
                </div>
              ) : null}

              {currentUser?.twoFactorEnabled ? (
                <div className="sp-field">
                  <label htmlFor="settings-email-totp">
                    <ShieldCheck size={13} />
                    <span>{t('emailChange.totpLabel', { defaultValue: 'Mã xác thực 2 bước (2FA)' })}</span>
                  </label>
                  <input
                    id="settings-email-totp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={totpToken}
                    onChange={(e) => {
                      setTotpToken(e.target.value.replace(/\D/g, '').slice(0, 6))
                      if (emailError) setEmailError('')
                    }}
                    placeholder="000000"
                  />
                </div>
              ) : null}

              {emailError ? <span className="sp-field-error">{emailError}</span> : null}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="submit"
                  className="sp-btn sp-btn--primary"
                  disabled={isRequestingEmail || !newEmail.trim()}
                >
                  {isRequestingEmail ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} />}
                  <span>
                    {isRequestingEmail
                      ? t('emailChange.sendingOtp', { defaultValue: 'Đang gửi mã' })
                      : t('emailChange.sendOtpBtn', { defaultValue: 'Gửi mã xác minh' })}
                  </span>
                </button>
              </div>
            </form>
          ) : (
            <form className="sp-field-group" onSubmit={handleConfirmEmailChange}>
              <div className="sp-hint">
                {t('emailChange.pendingOtpHint', {
                  email: pendingEmail,
                  defaultValue: `Nhập mã 6 chữ số đã gửi tới ${pendingEmail}.`,
                })}
                {otpExpiresAt ? ` (${new Date(otpExpiresAt).toLocaleTimeString()})` : ''}
              </div>
              <div className="sp-field">
                <label htmlFor="settings-email-otp">
                  <KeyRound size={13} />
                  <span>{t('emailChange.otpLabel', { defaultValue: 'Mã xác minh OTP (6 chữ số)' })}</span>
                </label>
                <input
                  id="settings-email-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => {
                    setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                    if (emailError) setEmailError('')
                  }}
                  placeholder="123456"
                />
              </div>
              {emailError ? <span className="sp-field-error">{emailError}</span> : null}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="sp-btn sp-btn--secondary"
                  disabled={isConfirmingEmail}
                  onClick={() => {
                    setPendingEmail(null)
                    setOtpCode('')
                    setEmailError('')
                  }}
                >
                  {t('cancel', { defaultValue: 'Hủy' })}
                </button>
                <button
                  type="submit"
                  className="sp-btn sp-btn--primary"
                  disabled={isConfirmingEmail || otpCode.trim().length !== 6}
                >
                  {isConfirmingEmail ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  <span>
                    {isConfirmingEmail
                      ? t('emailChange.confirming', { defaultValue: 'Đang xác nhận' })
                      : t('emailChange.confirmBtn', { defaultValue: 'Xác nhận đổi Email' })}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </Card>

      <Card
        id="oauth-accounts"
        isHighlighted={highlightedSection === 'oauth-accounts'}
        icon={<Link2 size={16} />}
        title={t('oauthAccounts.title', { defaultValue: 'Tài khoản liên kết (OAuth)' })}
        description={t('oauthAccounts.description', {
          defaultValue: 'Xem và hủy liên kết các phương thức đăng nhập Google hoặc Facebook của tài khoản.',
        })}
        collapsible
        isExpanded={isOauthExpanded}
        onToggleExpand={() => setIsOauthExpanded((prev) => !prev)}
        itemCount={oauthLoaded ? oauthAccounts.length : undefined}
        itemCountLabel={
          oauthLoaded
            ? t('itemsCountBadge', { count: oauthAccounts.length, defaultValue: `${oauthAccounts.length} mục` })
            : undefined
        }
        expandLabel={t('expandSection', { defaultValue: 'Mở rộng' })}
        collapseLabel={t('collapseSection', { defaultValue: 'Thu gọn' })}
        footer={
          <button
            type="button"
            className="sp-btn sp-btn--secondary"
            disabled={oauthLoading}
            onClick={() => void loadOauthAccounts()}
          >
            <RefreshCw size={14} className={oauthLoading ? 'animate-spin' : undefined} />
            <span>{t('oauthAccounts.refreshBtn', { defaultValue: 'Làm mới danh sách' })}</span>
          </button>
        }
      >
        {oauthLoading && !oauthLoaded ? (
          <div className="sp-hint" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Loader2 size={15} className="animate-spin" />
            <span>{t('oauthAccounts.loading', { defaultValue: 'Đang tải tài khoản liên kết' })}</span>
          </div>
        ) : oauthError ? (
          <span className="sp-field-error">{oauthError}</span>
        ) : oauthAccounts.length === 0 ? (
          <p className="sp-hint">
            {t('oauthAccounts.empty', {
              defaultValue: 'Tài khoản của bạn hiện chưa liên kết với Google hoặc Facebook.',
            })}
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {cannotUnlinkLastMethod ? (
              <div className="sp-hint" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span>
                  {t('oauthAccounts.needPasswordHint', {
                    defaultValue: 'Hãy thiết lập mật khẩu đăng nhập trước khi hủy liên kết phương thức OAuth duy nhất.',
                  })}
                </span>
                {onJumpToSection ? (
                  <button
                    type="button"
                    className="sp-btn sp-btn--secondary"
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => onJumpToSection('password')}
                  >
                    <KeyRound size={12} />
                    <span>{t('oauthAccounts.goSetPassword', { defaultValue: 'Đặt mật khẩu' })}</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            {oauthAccounts.map((acc) => {
              const label = acc.provider === 'google' ? 'Google' : 'Facebook'
              const isBusy = unlinkingProvider === acc.provider
              return (
                <div
                  key={acc.provider}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '10px 12px',
                    borderRadius: 12,
                    border: '1px solid var(--border-color, rgba(148,163,184,0.22))',
                    background: 'var(--bg-soft, rgba(148,163,184,0.06))',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <strong style={{ fontSize: '0.92rem' }}>{label}</strong>
                    <span className="sp-hint" style={{ margin: 0 }}>
                      {acc.email || t('oauthAccounts.noEmail', { defaultValue: 'Đã liên kết' })} ·{' '}
                      {t('oauthAccounts.linkedOn', {
                        date: formatShortDate(acc.linkedAt),
                        defaultValue: `Liên kết ngày ${formatShortDate(acc.linkedAt)}`,
                      })}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="sp-btn sp-btn--secondary"
                    disabled={cannotUnlinkLastMethod || isBusy}
                    onClick={() => void handleUnlinkOauth(acc.provider)}
                  >
                    {isBusy ? <Loader2 size={14} className="animate-spin" /> : <Unlink size={14} />}
                    <span>{t('oauthAccounts.unlinkBtn', { defaultValue: 'Hủy liên kết' })}</span>
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </Card>
    </>
  )
}
