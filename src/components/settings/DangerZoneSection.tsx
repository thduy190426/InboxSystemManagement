import type { ChangeEvent, FormEvent } from 'react'
import { AlertTriangle, HelpCircle, Lock, PauseCircle, Trash2 } from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import type { DeactivateAccountPayload, DeleteAccountPayload } from '../../services/api/userApi'
import { Card } from './SettingsPrimitives'

type DangerZoneSectionProps = {
  highlightedSection: string | null
  currentUser: AuthUser | null
  deactivateForm: DeactivateAccountPayload
  deactivateErrors: Record<string, string | undefined>
  isDeactivatingAccount: boolean
  handleDeactivateFieldChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void
  handleDeactivateAccountSubmit: (event: FormEvent<HTMLFormElement>) => void
  deleteForm: DeleteAccountPayload
  deleteErrors: Record<string, string | undefined>
  isDeletingAccount: boolean
  handleDeleteFieldChange: (event: ChangeEvent<HTMLInputElement>) => void
  handleDeleteAccountSubmit: (event: FormEvent<HTMLFormElement>) => void
  t: any
}

export function DangerZoneSection({
  highlightedSection,
  currentUser,
  deactivateForm,
  deactivateErrors,
  isDeactivatingAccount,
  handleDeactivateFieldChange,
  handleDeactivateAccountSubmit,
  deleteForm,
  deleteErrors,
  isDeletingAccount,
  handleDeleteFieldChange,
  handleDeleteAccountSubmit,
  t,
}: DangerZoneSectionProps) {
  return (
    <>
      <Card
        id="deactivate-account"
        isHighlighted={highlightedSection === 'deactivate-account'}
        icon={<PauseCircle size={16} />}
        iconVariant="warning"
        title={t('deactivateAccount')}
        description={t('deactivateDesc')}
        warningBorder
        footer={
          <button
            className="sp-btn sp-btn--warning"
            disabled={isDeactivatingAccount || (currentUser?.hasPassword !== false && !deactivateForm.password)}
            form="deactivate-form"
            type="submit"
          >
            <PauseCircle size={14} />
            {isDeactivatingAccount ? t('deactivatingBtn') : t('deactivateBtn')}
          </button>
        }
      >
        <form id="deactivate-form" className="sp-field-group" onSubmit={handleDeactivateAccountSubmit}>
          <div className="sp-field">
            <label htmlFor="deactivate-reason" className="sp-field-label--warning">
              <HelpCircle size={13} />
              <span>{t('deactivateReason')}</span>
            </label>
            <select
              id="deactivate-reason"
              name="reason"
              value={deactivateForm.reason || ''}
              onChange={handleDeactivateFieldChange}
              className="sp-select"
            >
              <option value="">{t('deactivateReasonPlaceholder')}</option>
              <option value="break">{t('deactivateReasonBreak')}</option>
              <option value="not_needed">{t('deactivateReasonNotNeeded')}</option>
              <option value="privacy">{t('deactivateReasonPrivacy')}</option>
              <option value="other">{t('deactivateReasonOther')}</option>
            </select>
          </div>
          {currentUser?.hasPassword !== false ? (
            <div className="sp-field">
              <label htmlFor="deactivate-password" className="sp-field-label--warning">
                <Lock size={13} />
                <span>{t('currentPwd')}</span>
              </label>
              <input
                autoComplete="current-password"
                id="deactivate-password"
                name="password"
                onChange={handleDeactivateFieldChange}
                placeholder={t('pwdPlaceholder')}
                type="password"
                value={deactivateForm.password}
              />
              {deactivateErrors.password && <span className="sp-field-error">{deactivateErrors.password}</span>}
            </div>
          ) : null}
        </form>
      </Card>

      <Card
        id="delete-account"
        isHighlighted={highlightedSection === 'delete-account'}
        icon={<AlertTriangle size={16} />}
        iconVariant="danger"
        title={t('deleteAccount')}
        description={t('deleteDesc')}
        dangerBorder
        footer={
          <button
            className="sp-btn sp-btn--danger"
            disabled={
              isDeletingAccount ||
              (currentUser?.hasPassword !== false
                ? (!deleteForm.password && !deleteForm.confirmationText)
                : !deleteForm.confirmationText)
            }
            form="delete-form"
            type="submit"
          >
            <Trash2 size={14} />
            {isDeletingAccount ? t('deletingBtn') : t('deleteBtn')}
          </button>
        }
      >
        <form id="delete-form" className="sp-field-group" onSubmit={handleDeleteAccountSubmit}>
          {currentUser?.hasPassword !== false ? (
            <div className="sp-field">
              <label htmlFor="delete-password" className="sp-field-label--danger">
                <Lock size={13} />
                <span>{t('currentPwd')}</span>
              </label>
              <input
                autoComplete="current-password"
                id="delete-password"
                name="password"
                onChange={handleDeleteFieldChange}
                placeholder={t('pwdPlaceholder')}
                type="password"
                value={deleteForm.password}
              />
              {deleteErrors.password && <span className="sp-field-error">{deleteErrors.password}</span>}
            </div>
          ) : null}
          <div className="sp-field">
            <label htmlFor="delete-confirm" className="sp-field-label--danger">
              <AlertTriangle size={13} />
              <span>{t('deleteConfirmLabel')}</span>
            </label>
            <input
              autoComplete="off"
              id="delete-confirm"
              name="confirmationText"
              onChange={handleDeleteFieldChange}
              placeholder={t('deleteConfirmPlaceholder')}
              value={deleteForm.confirmationText}
            />
            {deleteErrors.confirmationText && <span className="sp-field-error">{deleteErrors.confirmationText}</span>}
          </div>
        </form>
      </Card>
    </>
  )
}
