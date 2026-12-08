import React, { useState } from 'react'
import { setup2FA, verifySetup2FA, disable2FA, regenerateBackupCodes } from '../../services/api/authApi'
import { Check, Copy, KeyRound, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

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
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [backupCodes, setBackupCodes] = useState<string[]>([])
  
  const [showDisable, setShowDisable] = useState(false)
  const [disablePassword, setDisablePassword] = useState('')
  const [disableToken, setDisableToken] = useState('')
  const [showRegenerate, setShowRegenerate] = useState(false)
  const [regenPassword, setRegenPassword] = useState('')
  const [regenToken, setRegenToken] = useState('')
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
    setIsSubmitting(true)
    try {
      const res = await setup2FA()
      setVerifyCode('')
      setSetupData(res)
    } catch (err: any) {
      pushToast(err.message || t('twoFactor.setupErr'), 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault()
    if (!setupData || !verifyCode) return
    setIsSubmitting(true)
    try {
      const res = await verifySetup2FA({ secret: setupData.secret, token: verifyCode })
      setSetupData(null)
      setVerifyCode('')
      setBackupCodes(res.backupCodes)
      pushToast(t('twoFactor.verifySuccess'), 'info')
      onEnabled(res.backupCodesRemaining ?? res.backupCodes.length)
    } catch (err: any) {
      pushToast(err.message || t('twoFactor.verifyErr'), 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleDisable(e: React.FormEvent) {
    e.preventDefault()
    if (!disableToken.trim() || (hasPassword && !disablePassword)) return
    setIsSubmitting(true)
    try {
      await disable2FA({
        token: disableToken.trim(),
        ...(hasPassword ? { password: disablePassword } : {}),
      })
      pushToast(t('twoFactor.disableSuccess'), 'info')
      setShowDisable(false)
      setDisablePassword('')
      setDisableToken('')
      onDisabled()
    } catch (err: any) {
      pushToast(err.message || t('twoFactor.disableErr'), 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleRegenerateBackupCodes(e: React.FormEvent) {
    e.preventDefault()
    if (!regenToken.trim() || (hasPassword && !regenPassword)) return
    setIsSubmitting(true)
    try {
      const res = await regenerateBackupCodes({
        token: regenToken.trim(),
        ...(hasPassword ? { password: regenPassword } : {}),
      })
      setShowRegenerate(false)
      setRegenPassword('')
      setRegenToken('')
      setBackupCodes(res.backupCodes)
      onBackupCodesRegenerated?.(res.backupCodesRemaining ?? res.backupCodes.length)
      pushToast(res.message || t('twoFactor.regenerateSuccess', { defaultValue: 'Đã tạo lại bộ mã dự phòng mới!' }), 'info')
    } catch (err: any) {
      pushToast(err.message || t('twoFactor.regenerateErr', { defaultValue: 'Không thể tạo lại mã dự phòng!' }), 'error')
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
            {t('twoFactor.savedBackupCodesBtn')}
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
            onChange={(e) => setDisableToken(e.target.value.replace(/\s+/g, ''))}
            required
            maxLength={12}
            style={{ padding: '10px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-color)' }}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
            <button className="sp-btn sp-btn--danger" type="submit" disabled={isSubmitting}>
              {t('twoFactor.confirmDisableBtn')}
            </button>
            <button
              className="sp-btn sp-btn--ghost"
              type="button"
              onClick={() => {
                setShowDisable(false)
                setDisablePassword('')
                setDisableToken('')
              }}
              disabled={isSubmitting}
            >
              {t('twoFactor.cancelBtn')}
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
            onChange={(e) => setRegenToken(e.target.value.replace(/\D/g, ''))}
            required
            maxLength={6}
            style={{ padding: '10px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-color)' }}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
            <button className="sp-btn sp-btn--primary" type="submit" disabled={isSubmitting}>
              <RefreshCw size={15} />
              {t('twoFactor.confirmRegenerateBtn', { defaultValue: 'Tạo lại mã dự phòng' })}
            </button>
            <button
              className="sp-btn sp-btn--ghost"
              type="button"
              onClick={() => {
                setShowRegenerate(false)
                setRegenPassword('')
                setRegenToken('')
              }}
              disabled={isSubmitting}
            >
              {t('twoFactor.cancelBtn')}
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
    return (
      <form onSubmit={handleVerify} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <p>{t('twoFactor.step1')}</p>
        <img src={setupData.qrCodeUrl} alt="QR Code" style={{ width: '200px', maxWidth: '100%', height: 'auto', alignSelf: 'center', background: '#fff', padding: '12px', borderRadius: '12px', border: '1px solid var(--line)' }} />
        {setupData.secret ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--line)' }}>
            <div style={{ minWidth: 0, flex: '1 1 180px' }}>
              <small style={{ display: 'block', color: 'var(--muted)', fontSize: '11.5px', marginBottom: '2px' }}>
                {t('twoFactor.manualSecretLabel', { defaultValue: 'Hoặc nhập mã thủ công:' })}
              </small>
              <code style={{ fontFamily: 'monospace', fontSize: '13px', fontWeight: 700, color: 'var(--text)', wordBreak: 'break-all' }}>
                {setupData.secret}
              </code>
            </div>
            <button
              className="sp-btn sp-btn--ghost sp-btn--sm"
              type="button"
              onClick={() => handleCopyText(setupData.secret, 'secret')}
            >
              {copiedSecret ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedSecret ? t('twoFactor.copiedBtn', { defaultValue: 'Đã sao chép' }) : t('twoFactor.copySecretBtn', { defaultValue: 'Sao chép' })}</span>
            </button>
          </div>
        ) : null}
        <p>{t('twoFactor.step2')}</p>
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          aria-label={t('twoFactor.codePlaceholder')}
          placeholder={t('twoFactor.codePlaceholder')}
          value={verifyCode}
          onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ''))}
          required
          maxLength={6}
          style={{ padding: '10px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', color: 'var(--text-color)', textAlign: 'center', fontSize: '18px', letterSpacing: '4px' }}
        />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', justifyContent: 'center' }}>
          <button className="sp-btn sp-btn--primary" type="submit" disabled={isSubmitting}>
            {t('twoFactor.confirmSetupBtn')}
          </button>
          <button className="sp-btn sp-btn--ghost" type="button" onClick={() => setSetupData(null)} disabled={isSubmitting}>
            {t('twoFactor.cancelBtn')}
          </button>
        </div>
      </form>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <p>{t('twoFactor.infoText')}</p>
      <button type="button" className="sp-btn sp-btn--primary" onClick={handleSetup} disabled={isSubmitting} style={{ alignSelf: 'flex-start' }}>
        {t('twoFactor.setupBtn')}
      </button>
    </div>
  )
}
