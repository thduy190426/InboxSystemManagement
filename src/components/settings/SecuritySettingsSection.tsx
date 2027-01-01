import type { ChangeEvent, FormEvent } from 'react'
import { KeyRound, Lock, ShieldCheck } from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import type { ChangePasswordPayload } from '../../services/api/userApi'
import { TwoFactorSettings } from '../views/TwoFactorSettings'
import { AccountSecurityExtrasSection } from './AccountSecurityExtrasSection'
import { LoginActivitySection } from './LoginActivitySection'
import { Card } from './SettingsPrimitives'

type SecuritySettingsSectionProps = {
  highlightedSection: string | null
  isPasswordExpanded: boolean
  onTogglePasswordExpand: () => void
  currentUser: AuthUser | null
  isChangingPassword: boolean
  passwordForm: ChangePasswordPayload
  passwordErrors: Record<string, string | undefined>
  handlePasswordFieldChange: (event: ChangeEvent<HTMLInputElement>) => void
  handlePasswordSubmit: (event: FormEvent<HTMLFormElement>) => void
  onUserChange: (user: AuthUser) => void
  onJumpToSection?: (sectionId: string) => void
  onSessionRevoked?: () => void
  onOpenRecovery?: () => void
  lng?: string
  pushToast: (text: string, tone?: 'info' | 'error') => void
  t: any
}

export function SecuritySettingsSection({
  highlightedSection,
  isPasswordExpanded,
  onTogglePasswordExpand,
  currentUser,
  isChangingPassword,
  passwordForm,
  passwordErrors,
  handlePasswordFieldChange,
  handlePasswordSubmit,
  onUserChange,
  onJumpToSection,
  onSessionRevoked,
  onOpenRecovery,
  lng,
  pushToast,
  t,
}: SecuritySettingsSectionProps) {
  const passwordItemCount = currentUser?.hasPassword !== false ? 3 : 2
  return (
    <>
      <Card
        id="password"
        isHighlighted={highlightedSection === 'password'}
        icon={<KeyRound size={16} />}
        title={currentUser?.hasPassword === false ? t('setInitialPwdTitle', { defaultValue: 'Thiết lập mật khẩu đăng nhập' }) : t('changePwd')}
        description={currentUser?.hasPassword === false ? t('setInitialPwdDesc', { defaultValue: 'Tài khoản liên kết OAuth chưa có mật khẩu. Tạo mật khẩu để có thể đăng nhập bằng Email.' }) : t('changePwdDesc')}
        collapsible
        isExpanded={isPasswordExpanded}
        onToggleExpand={onTogglePasswordExpand}
        itemCount={passwordItemCount}
        itemCountLabel={t('itemsCountBadge', { count: passwordItemCount, defaultValue: `${passwordItemCount} mục` })}
        expandLabel={t('expandSection', { defaultValue: 'Mở rộng' })}
        collapseLabel={t('collapseSection', { defaultValue: 'Thu gọn' })}
        footer={
          <button
            className="sp-btn sp-btn--primary"
            disabled={
              isChangingPassword ||
              (currentUser?.hasPassword !== false
                ? (!passwordForm.currentPassword && !passwordForm.newPassword && !passwordForm.confirmNewPassword)
                : (!passwordForm.newPassword && !passwordForm.confirmNewPassword))
            }
            form="password-form"
            type="submit"
          >
            <KeyRound size={14} />
            {isChangingPassword ? t('saving') : t('savePwd')}
          </button>
        }
      >
        <form id="password-form" className="sp-field-group" onSubmit={handlePasswordSubmit}>
          {currentUser?.hasPassword !== false ? (
            <div className="sp-field">
              <label htmlFor="currentPassword">
                <Lock size={13} />
                <span>{t('currentPwd')}</span>
              </label>
              <input
                autoComplete="current-password"
                id="currentPassword"
                name="currentPassword"
                onChange={handlePasswordFieldChange}
                placeholder="••••••••"
                type="password"
                value={passwordForm.currentPassword}
              />
              {passwordErrors.currentPassword && <span className="sp-field-error">{passwordErrors.currentPassword}</span>}
            </div>
          ) : null}
          <div className="sp-field">
            <label htmlFor="newPassword">
              <KeyRound size={13} />
              <span>{t('newPwd')}</span>
            </label>
            <input
              autoComplete="new-password"
              id="newPassword"
              maxLength={72}
              minLength={8}
              name="newPassword"
              onChange={handlePasswordFieldChange}
              placeholder="••••••••"
              type="password"
              value={passwordForm.newPassword}
            />
            {passwordErrors.newPassword && <span className="sp-field-error">{passwordErrors.newPassword}</span>}
          </div>
          <div className="sp-field">
            <label htmlFor="confirmNewPassword">
              <ShieldCheck size={13} />
              <span>{t('confirmNewPwd')}</span>
            </label>
            <input
              autoComplete="new-password"
              id="confirmNewPassword"
              maxLength={72}
              minLength={8}
              name="confirmNewPassword"
              onChange={handlePasswordFieldChange}
              placeholder="••••••••"
              type="password"
              value={passwordForm.confirmNewPassword}
            />
            {passwordErrors.confirmNewPassword && <span className="sp-field-error">{passwordErrors.confirmNewPassword}</span>}
          </div>
        </form>
      </Card>

      <AccountSecurityExtrasSection
        highlightedSection={highlightedSection}
        currentUser={currentUser}
        onUserChange={onUserChange}
        onJumpToSection={onJumpToSection}
        pushToast={pushToast}
        t={t}
      />

      <Card
        id="two-factor"
        isHighlighted={highlightedSection === 'two-factor'}
        dataTour="settings-security-2fa"
        icon={<ShieldCheck size={16} />}
        title={t('twoFactor.title')}
        description={t('twoFactor.description')}
      >
        <TwoFactorSettings
          isEnabled={!!currentUser?.twoFactorEnabled}
          hasPassword={currentUser?.hasPassword !== false}
          backupCodesRemaining={currentUser?.backupCodesRemaining ?? 0}
          onEnabled={(remaining) => {
            if (currentUser) {
              onUserChange({
                ...currentUser,
                twoFactorEnabled: true,
                backupCodesRemaining: remaining ?? currentUser.backupCodesRemaining ?? 8,
              })
            }
          }}
          onDisabled={() => {
            if (currentUser) {
              onUserChange({ ...currentUser, twoFactorEnabled: false, backupCodesRemaining: 0 })
            }
          }}
          onBackupCodesRegenerated={(remaining) => {
            if (currentUser) {
              onUserChange({ ...currentUser, backupCodesRemaining: remaining })
            }
          }}
          pushToast={pushToast}
        />
      </Card>

      <Card
        id="e2ee-vault"
        isHighlighted={highlightedSection === 'e2ee-vault'}
        icon={<Lock size={16} />}
        title={t('e2eeVault.title', { defaultValue: 'Kho mã hóa đầu cuối (E2EE Vault)' })}
        description={t('e2eeVault.description', {
          defaultValue: 'Mở khóa, sao lưu mã hóa đám mây hoặc khôi phục khóa trò chuyện bí mật ngay từ cài đặt bảo mật.',
        })}
        footer={
          <button
            type="button"
            className="sp-btn sp-btn--secondary"
            onClick={() => {
              window.dispatchEvent(new Event('vault:open'))
            }}
          >
            <Lock size={14} />
            <span>{t('e2eeVault.openBtn', { defaultValue: 'Mở quản lý Kho E2EE' })}</span>
          </button>
        }
      >
        <p className="sp-hint">
          {t('e2eeVault.hint', {
            defaultValue: 'Mật khẩu kho được giữ hoàn toàn trên thiết bị của bạn và không bao giờ gửi dưới dạng văn bản gốc lên máy chủ.',
          })}
        </p>
      </Card>

      <LoginActivitySection
        isHighlighted={highlightedSection === 'login-activity'}
        onJumpToSection={onJumpToSection}
        onSessionRevoked={onSessionRevoked}
        onOpenRecovery={onOpenRecovery}
        pushToast={pushToast}
        lng={lng}
        t={t}
      />
    </>
  )
}
