import React, { useState } from 'react'
import { setup2FA, verifySetup2FA, disable2FA, regenerateBackupCodes } from '../../services/api/authApi'
import { AlertCircle, Check, CheckCircle2, Copy, KeyRound, Loader2, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { OtpCodeInput } from '../auth/OtpCodeInput'

function formatSecretKey(secret: string): string {
  const cleaned = secret.replace(/\s+/g, '')
  return cleaned.replace(/(.{4})/g, '$1 ').trim()
}

export function TwoFactorSettings({
  isEnabled,
  hasPassword = true,
  backupCodesRemaining = 0,
  onEnabled,
  onDisabled,
  onBackupCodesRegenerated,
  pushToast
}: {
  isEnabled: boolean
  hasPassword?: boolean
  backupCodesRemaining?: number
  onEnabled: (backupCodesRemaining?: number) => void
  onDisabled: () => void
  onBackupCodesRegenerated?: (remaining: number) => void
  pushToast: (msg: string, tone?: 'info'|'error') => void
}) {
  const { t } = useTranslation('settings')
  const [setupData, setSetupData] = useState<{ secret: string, qrCodeUrl: string } | null>(null)
  const [verifyCode, setVerifyCode] = useState('')
  const [verifyError, setVerifyError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [backupCodes, setBackupCodes] = useState<string[]>([])
  
  const [showDisable, setShowDisable] = useState(false)
  const [disablePassword, setDisablePassword] = useState('')
  const [disableToken, setDisableToken] = useState('')
  const [disableError, setDisableError] = useState('')
  const [showRegenerate, setShowRegenerate] = useState(false)
  const [regenPassword, setRegenPassword] = useState('')
  const [regenToken, setRegenToken] = useState('')
  const [regenError, setRegenError] = useState('')
  const [copiedSecret, setCopiedSecret] = useState(false)
  const [copiedBackup, setCopiedBackup] = useState(false)

  async function handleCopyText(text: string, kind: 'secret' | 'backup') {
    try {
      await navigator.clipboard.writeText(text)
      if (kind === 'secret') {
        setCopiedSecret(true)
        setTimeout(() => setCopiedSecret(false), 2000)
      } else {
        setCopiedBackup(true)
        setTimeout(() => setCopiedBackup(false), 2000)
      }
      pushToast(t('twoFactor.copiedSuccess', { defaultValue: 'Đã sao chép vào bộ nhớ tạm' }), 'info')
    } catch {
      pushToast(t('twoFactor.copiedErr', { defaultValue: 'Không thể sao chép tự động' }), 'error')
    }
  }

  async function handleSetup() {
    if (isSubmitting) return
    setIsSubmitting(true)
    setVerifyError('')
    try {
      const res = await setup2FA()
      setVerifyCode('')
      setCopiedSecret(false)
      setSetupData(res)
    } catch (err: any) {
      pushToast(err.message || t('twoFactor.setupErr'), 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault()
    if (!setupData || isSubmitting) return
    const cleaned = verifyCode.replace(/\D/g, '')
    if (cleaned.length !== 6) {
      setVerifyError(t('twoFactor.codeLengthErr', { defaultValue: 'Vui lòng nhập đầy đủ 6 chữ số từ ứng dụng xác thực.' }))
      return
    }
    setVerifyError('')
    setIsSubmitting(true)
    try {
      const res = await verifySetup2FA({ secret: setupData.secret, token: cleaned })
      setSetupData(null)
      setVerifyCode('')
      setVerifyError('')
      setCopiedSecret(false)
      setBackupCodes(res.backupCodes)
      pushToast(t('twoFactor.verifySuccess'), 'info')
      onEnabled(res.backupCodesRemaining ?? res.backupCodes.length)
    } catch (err: any) {
      const msg = err.message || t('twoFactor.verifyErr')
      setVerifyError(msg)
      pushToast(msg, 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  function handleCancelSetup() {
    setSetupData(null)
    setVerifyCode('')
    setVerifyError('')
    setCopiedSecret(false)
  }

  async function handleDisable(e: React.FormEvent) {
    e.preventDefault()
    if (isSubmitting) return
    const cleanedToken = disableToken.trim()
    if (hasPassword && !disablePassword) {
      setDisableError(t('twoFactor.passwordRequiredErr', { defaultValue: 'Vui lòng nhập mật khẩu hiện tại.' }))
      return
    }
    if (!/^\d{6}$/.test(cleanedToken) && cleanedToken.length < 8) {
      setDisableError(t('twoFactor.disableCodeInvalidErr', { defaultValue: 'Vui lòng nhập mã 2FA 6 số hoặc mã dự phòng hợp lệ.' }))
      return
    }
    setDisableError('')
    setIsSubmitting(true)
    try {
      await disable2FA({
        token: cleanedToken,
        ...(hasPassword ? { password: disablePassword } : {}),
      })
      pushToast(t('twoFactor.disableSuccess'), 'info')
      setShowDisable(false)
      setDisablePassword('')
      setDisableToken('')
      setDisableError('')
      onDisabled()
    } catch (err: any) {
      const msg = err.message || t('twoFactor.disableErr')
      setDisableError(msg)
      pushToast(msg, 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleRegenerateBackupCodes(e: React.FormEvent) {
    e.preventDefault()
    if (isSubmitting) return
    const cleanedToken = regenToken.replace(/\D/g, '')
    if (hasPassword && !regenPassword) {
      setRegenError(t('twoFactor.passwordRequiredErr', { defaultValue: 'Vui lòng nhập mật khẩu hiện tại.' }))
      return
    }
    if (cleanedToken.length !== 6) {
      setRegenError(t('twoFactor.codeLengthErr', { defaultValue: 'Vui lòng nhập đầy đủ 6 chữ số từ ứng dụng xác thực.' }))
      return
    }
    setRegenError('')
    setIsSubmitting(true)
    try {
      const res = await regenerateBackupCodes({
        token: cleanedToken,
        ...(hasPassword ? { password: regenPassword } : {}),
      })
      setShowRegenerate(false)
      setRegenPassword('')
      setRegenToken('')
      setRegenError('')
      setBackupCodes(res.backupCodes)
      onBackupCodesRegenerated?.(res.backupCodesRemaining ?? res.backupCodes.length)
      pushToast(t('twoFactor.regenerateSuccess', { defaultValue: 'Đã tạo lại bộ mã dự phòng mới!' }), 'info')
    } catch (err: any) {
      const msg = err.message || t('twoFactor.regenerateErr', { defaultValue: 'Không thể tạo lại mã dự phòng!' })
      setRegenError(msg)
      pushToast(msg, 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  if (backupCodes.length > 0) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ padding: '16px', background: 'var(--sp-success-bg, #e6f4ea)', borderRadius: '8px', color: 'var(--sp-success, #137333)' }}>
          <strong>{t('twoFactor.backupCodesTitle')}</strong>
          <p>{t('twoFactor.backupCodesDesc')}</p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '10px' }}>
          {backupCodes.map((code) => (
            <div key={code} style={{ padding: '8px 12px', background: 'var(--bg-secondary)', border: '1px solid var(--line)', borderRadius: '8px', fontFamily: 'monospace', fontWeight: 'bold', textAlign: 'center', color: 'var(--text)' }}>
              {code}
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
          <button
            className="sp-btn sp-btn--ghost"
            type="button"
            onClick={() => handleCopyText(backupCodes.join('\n'), 'backup')}
          >
            {copiedBackup ? <Check size={15} /> : <Copy size={15} />}
            <span>{copiedBackup ? t('twoFactor.copiedBtn', { defaultValue: 'Đã sao chép' }) : t('twoFactor.copyAllCodesBtn', { defaultValue: 'Sao chép tất cả' })}</span>
          </button>
          <button className="sp-btn sp-btn--primary" type="button" onClick={() => setBackupCodes([])}>
            <CheckCircle2 size={15} aria-hidden="true" />
            <span>{t('twoFactor.savedBackupCodesBtn')}</span>
          </button>
        </div>
      </div>
    )
  }

  if (isEnabled) {
    if (showDisable) {
      return (
        <form onSubmit={handleDisable} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <p>{hasPassword ? t('twoFactor.disablePrompt') : t('twoFactor.disablePromptOAuth', { defaultValue: 'Nhập mã xác thực 6 số (hoặc mã dự phòng 8 ký tự) để tắt Xác thực 2 bước.' })}</p>
          {hasPassword ? (
            <input
              type="password"
              aria-label={t('twoFactor.passwordPlaceholder')}
              placeholder={t('twoFactor.passwordPlaceholder')}
              className="sp-input"
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
              required
              style={{ padding: '10px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-color)' }}
            />
          ) : null}
          <input
            type="text"
            inputMode="text"
            autoCapitalize="none"
            spellCheck={false}
            aria-label={t('twoFactor.disableCodePlaceholder', { defaultValue: 'Mã 6 số hoặc mã dự phòng 8 ký tự' })}
            placeholder={t('twoFactor.disableCodePlaceholder', { defaultValue: 'Mã 6 số hoặc mã dự phòng 8 ký tự' })}
            className="sp-input"
            value={disableToken}
            onChange={(e) => {
              setDisableToken(e.target.value.replace(/\s+/g, ''))
              if (disableError) setDisableError('')
            }}
            required
            maxLength={12}
            style={{ padding: '10px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-color)' }}
          />
          {disableError ? (
            <p className="sp-tfa-error" role="alert">
              <AlertCircle size={14} aria-hidden="true" />
              <span>{disableError}</span>
            </p>
          ) : null}
          <div className="sp-tfa-actions sp-tfa-actions--start">
            <button className="sp-btn sp-btn--danger" type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Trash2 size={15} aria-hidden="true" />}
              <span>{t('twoFactor.confirmDisableBtn')}</span>
            </button>
            <button
              className="sp-btn sp-btn--danger-outline"
              type="button"
              onClick={() => {
                setShowDisable(false)
                setDisablePassword('')
                setDisableToken('')
                setDisableError('')
              }}
              disabled={isSubmitting}
            >
              <X size={15} aria-hidden="true" />
              <span>{t('twoFactor.cancelBtn')}</span>
            </button>
          </div>
        </form>
      )
    }

    if (showRegenerate) {
      return (
        <form onSubmit={handleRegenerateBackupCodes} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <p>{t('twoFactor.regeneratePrompt', { defaultValue: 'Tạo bộ 8 mã dự phòng mới (toàn bộ mã dự phòng cũ sẽ bị vô hiệu hóa).' })}</p>
          {hasPassword ? (
            <input
              type="password"
              aria-label={t('twoFactor.passwordPlaceholder')}
              placeholder={t('twoFactor.passwordPlaceholder')}
              className="sp-input"
              value={regenPassword}
              onChange={(e) => setRegenPassword(e.target.value)}
              required
              style={{ padding: '10px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-color)' }}
            />
          ) : null}
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            aria-label={t('twoFactor.codePlaceholder')}
            placeholder={t('twoFactor.codePlaceholder')}
            className="sp-input"
            value={regenToken}
            onChange={(e) => {
              setRegenToken(e.target.value.replace(/\D/g, ''))
              if (regenError) setRegenError('')
            }}
            required
            maxLength={6}
            style={{ padding: '10px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-color)' }}
          />
          {regenError ? (
            <p className="sp-tfa-error" role="alert">
              <AlertCircle size={14} aria-hidden="true" />
              <span>{regenError}</span>
            </p>
          ) : null}
          <div className="sp-tfa-actions sp-tfa-actions--start">
            <button className="sp-btn sp-btn--primary" type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
              <span>{t('twoFactor.confirmRegenerateBtn', { defaultValue: 'Tạo lại mã dự phòng' })}</span>
            </button>
            <button
              className="sp-btn sp-btn--danger-outline"
              type="button"
              onClick={() => {
                setShowRegenerate(false)
                setRegenPassword('')
                setRegenToken('')
                setRegenError('')
              }}
              disabled={isSubmitting}
            >
              <X size={15} aria-hidden="true" />
              <span>{t('twoFactor.cancelBtn')}</span>
            </button>
          </div>
        </form>
      )
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <p style={{ color: 'var(--sp-success, #137333)', display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
          <ShieldCheck size={18} /> {t('twoFactor.enabledText')}
        </p>
        <p style={{ margin: 0, fontSize: '13px', color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <KeyRound size={14} />
          <span>
            {t('twoFactor.backupRemainingText', {
              count: backupCodesRemaining,
              defaultValue: `Số mã dự phòng còn lại: ${backupCodesRemaining}`,
            })}
          </span>
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
          <button
            className="sp-btn sp-btn--ghost"
            type="button"
            onClick={() => setShowRegenerate(true)}
          >
            <RefreshCw size={15} /> {t('twoFactor.regenerateBtn', { defaultValue: 'Tạo lại mã dự phòng' })}
          </button>
          <button
            className="sp-btn sp-btn--danger"
            type="button"
            onClick={() => setShowDisable(true)}
          >
            <Trash2 size={15} /> {t('twoFactor.disableBtn')}
          </button>
        </div>
      </div>
    )
  }

  if (setupData) {
    const cleanStep1 = t('twoFactor.step1').replace(/^\s*1\.\s*/, '')
    const cleanStep2 = t('twoFactor.step2').replace(/^\s*2\.\s*/, '')
    const isCodeReady = /^\d{6}$/.test(verifyCode)

    return (
      <form className="sp-tfa-setup-card" onSubmit={handleVerify} noValidate>
        <div className="sp-tfa-step">
          <div className="sp-tfa-step-head">
            <span className="sp-tfa-step-badge" aria-hidden="true">1</span>
            <p className="sp-tfa-step-text">{cleanStep1}</p>
          </div>

          <div className="sp-tfa-qr-stage">
            <div className="sp-tfa-qr-frame">
              <img
                src={setupData.qrCodeUrl}
                alt={t('twoFactor.qrAlt', { defaultValue: 'Mã QR thiết lập xác thực 2 bước' })}
                decoding="async"
                className="sp-tfa-qr-img"
              />
            </div>

            {setupData.secret ? (
              <div className="sp-tfa-secret-box">
                <div className="sp-tfa-secret-copy">
                  <small className="sp-tfa-secret-label">
                    {t('twoFactor.manualSecretLabel', { defaultValue: 'Hoặc nhập mã thủ công:' })}
                  </small>
                  <code className="sp-tfa-secret-code">{formatSecretKey(setupData.secret)}</code>
                </div>
                <button
                  className={`sp-btn sp-btn--ghost sp-btn--sm sp-tfa-copy-btn${copiedSecret ? ' is-copied' : ''}`}
                  type="button"
                  onClick={() => handleCopyText(setupData.secret, 'secret')}
                >
                  {copiedSecret ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  <span>
                    {copiedSecret
                      ? t('twoFactor.copiedBtn', { defaultValue: 'Đã sao chép' })
                      : t('twoFactor.copySecretBtn', { defaultValue: 'Sao chép' })}
                  </span>
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="sp-tfa-divider" aria-hidden="true" />

        <div className="sp-tfa-step">
          <div className="sp-tfa-step-head">
            <span className="sp-tfa-step-badge" aria-hidden="true">2</span>
            <p className="sp-tfa-step-text">{cleanStep2}</p>
          </div>

          <div className="sp-tfa-otp-wrap">
            <OtpCodeInput
              idPrefix="settings-2fa-setup"
              value={verifyCode}
              onChange={(next) => {
                setVerifyCode(next)
                if (verifyError) setVerifyError('')
              }}
              disabled={isSubmitting}
              hasError={Boolean(verifyError)}
              describedBy={verifyError ? 'settings-2fa-error' : undefined}
            />
            {verifyError ? (
              <p id="settings-2fa-error" className="sp-tfa-error" role="alert">
                <AlertCircle size={14} aria-hidden="true" />
                <span>{verifyError}</span>
              </p>
            ) : (
              <p className="sp-tfa-hint">
                {t('twoFactor.codeHint', {
                  count: verifyCode.length,
                  defaultValue: isCodeReady
                    ? 'Mã đã đủ 6 số — nhấn Xác nhận để kích hoạt.'
                    : `Đã nhập ${verifyCode.length}/6 chữ số.`,
                })}
              </p>
            )}
          </div>
        </div>

        <div className="sp-tfa-actions">
          <button
            className="sp-btn sp-btn--danger-outline sp-tfa-cancel-btn"
            type="button"
            onClick={handleCancelSetup}
            disabled={isSubmitting}
          >
            <X size={16} aria-hidden="true" />
            <span>{t('twoFactor.cancelBtn')}</span>
          </button>
          <button
            className="sp-btn sp-btn--primary sp-tfa-confirm-btn"
            type="submit"
            disabled={isSubmitting || !isCodeReady}
          >
            {isSubmitting ? (
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 size={16} aria-hidden="true" />
            )}
            <span>{t('twoFactor.confirmSetupBtn')}</span>
          </button>
        </div>
      </form>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <p>{t('twoFactor.infoText')}</p>
      <button type="button" className="sp-btn sp-btn--primary" onClick={handleSetup} disabled={isSubmitting} style={{ alignSelf: 'flex-start' }}>
        {isSubmitting ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={15} aria-hidden="true" />}
        <span>{t('twoFactor.setupBtn')}</span>
      </button>
    </div>
  )
}
