import { useRef, type Dispatch, type SetStateAction } from 'react'
import { useFocusTrap } from '../../../hooks/ui/useFocusTrap'
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  ShieldCheck,
  Unlock,
  UserPlus,
  X,
} from 'lucide-react'
import type { AdminUserRole } from '../../../services/api/adminApi'
import type { AuthUser } from '../../../services/api/authApi'
import type { CreateUserState } from '../../../hooks/views/useAdminPageController'
import { AdminSelect } from './AdminSelect'

type AdminCreateUserModalProps = {
  createUser: CreateUserState
  isCreateExiting: boolean
  isCreatingUser: boolean
  showCreatePassword: boolean
  createFieldErrors: Record<string, string>
  currentUser: AuthUser | null
  setCreateUser: Dispatch<SetStateAction<CreateUserState | null>>
  setCreateFieldErrors: Dispatch<SetStateAction<Record<string, string>>>
  setShowCreatePassword: Dispatch<SetStateAction<boolean>>
  handleCreateUser: () => Promise<void>
  t: any
}

export function AdminCreateUserModal({
  createUser,
  isCreateExiting,
  isCreatingUser,
  showCreatePassword,
  createFieldErrors,
  currentUser,
  setCreateUser,
  setCreateFieldErrors,
  setShowCreatePassword,
  handleCreateUser,
  t,
}: AdminCreateUserModalProps) {
  const modalRef = useRef<HTMLElement | null>(null)
  useFocusTrap(modalRef, !isCreateExiting, {
    onEscape: () => {
      if (!isCreatingUser && !isCreateExiting) {
        setCreateUser(null)
        setCreateFieldErrors({})
      }
    },
  })

  return (
    <div
      className={isCreateExiting ? 'admin-edit-backdrop is-exiting' : 'admin-edit-backdrop'}
      role="presentation"
      onClick={() => {
        if (!isCreatingUser && !isCreateExiting) {
          setCreateUser(null)
          setCreateFieldErrors({})
        }
      }}
    >
      <section
        ref={modalRef}
        aria-labelledby="admin-create-title"
        aria-modal="true"
        className="admin-edit-modal"
        role="dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className="admin-edit-close"
          data-modal-close="true"
          disabled={isCreatingUser || isCreateExiting}
          aria-label={t('closeBtnTitle')}
          title={t('closeBtnTitle')}
          type="button"
          onClick={() => {
            setCreateUser(null)
            setCreateFieldErrors({})
          }}
        >
          <X size={18} />
        </button>
        <div className="admin-edit-hero">
          <div className="admin-edit-avatar"><UserPlus size={24} /></div>
          <div>
            <span className="admin-lock-pill is-open">
              <Unlock size={13} />
              {t('newAccountBadge')}
            </span>
            <h2 id="admin-create-title">{t('createAccountTitle')}</h2>
            <p>{t('createAccountDesc')}</p>
          </div>
        </div>

        <div className="admin-edit-grid">
          <label>
            {t('fullNameLabel')}
            <input
              aria-invalid={Boolean(createFieldErrors.fullName)}
              aria-describedby={createFieldErrors.fullName ? 'admin-create-fullname-err' : undefined}
              placeholder={t('fullNamePlaceholder', { defaultValue: 'VD: Nguyễn Văn A' })}
              value={createUser.fullName}
              onChange={(event) => {
                setCreateFieldErrors((prev) => ({ ...prev, fullName: '' }))
                setCreateUser((current) =>
                  current ? { ...current, fullName: event.target.value } : current,
                )
              }}
            />
            {createFieldErrors.fullName ? <span id="admin-create-fullname-err" className="admin-field-error" role="alert">{createFieldErrors.fullName}</span> : null}
          </label>
          <label>
            {t('displayNameLabel')}
            <input
              aria-invalid={Boolean(createFieldErrors.displayName)}
              aria-describedby={createFieldErrors.displayName ? 'admin-create-displayname-err' : undefined}
              placeholder={t('displayNamePlaceholder')}
              value={createUser.displayName}
              onChange={(event) => {
                setCreateFieldErrors((prev) => ({ ...prev, displayName: '' }))
                setCreateUser((current) =>
                  current ? { ...current, displayName: event.target.value } : current,
                )
              }}
            />
            {createFieldErrors.displayName ? <span id="admin-create-displayname-err" className="admin-field-error" role="alert">{createFieldErrors.displayName}</span> : null}
          </label>
          <label>
            {t('emailLabel')}
            <span className="admin-input-with-icon">
              <Mail size={16} />
              <input
                type="email"
                aria-invalid={Boolean(createFieldErrors.email)}
                aria-describedby={createFieldErrors.email ? 'admin-create-email-err' : undefined}
                placeholder={t('emailPlaceholder', { defaultValue: 'VD: nguyenvana@example.com' })}
                value={createUser.email}
                onChange={(event) => {
                  setCreateFieldErrors((prev) => ({ ...prev, email: '' }))
                  setCreateUser((current) =>
                    current ? { ...current, email: event.target.value } : current,
                  )
                }}
              />
            </span>
            {createFieldErrors.email ? <span id="admin-create-email-err" className="admin-field-error" role="alert">{createFieldErrors.email}</span> : null}
          </label>
          <label>
            {t('phoneLabel', { defaultValue: 'Số điện thoại' })}
            <span className="admin-input-with-icon">
              <Phone size={16} />
              <input
                type="tel"
                aria-invalid={Boolean(createFieldErrors.phone)}
                aria-describedby={createFieldErrors.phone ? 'admin-create-phone-err' : undefined}
                placeholder={t('phonePlaceholder', { defaultValue: 'Tùy chọn' })}
                value={createUser.phone}
                onChange={(event) => {
                  setCreateFieldErrors((prev) => ({ ...prev, phone: '' }))
                  setCreateUser((current) =>
                    current ? { ...current, phone: event.target.value } : current,
                  )
                }}
              />
            </span>
            {createFieldErrors.phone ? <span id="admin-create-phone-err" className="admin-field-error" role="alert">{createFieldErrors.phone}</span> : null}
          </label>
          <label>
            {t('passwordLabel')}
            <span className="admin-input-with-icon">
              <KeyRound size={16} />
              <input
                autoComplete="new-password"
                placeholder={t('passwordPlaceholder', { defaultValue: 'VD: Tối thiểu 8 ký tự, gồm chữ và số' })}
                type={showCreatePassword ? 'text' : 'password'}
                style={{ paddingRight: '40px' }}
                value={createUser.password}
                onChange={(event) => {
                  setCreateFieldErrors((prev) => ({ ...prev, password: '' }))
                  setCreateUser((current) =>
                    current ? { ...current, password: event.target.value } : current,
                  )
                }}
              />
              <button
                type="button"
                className="admin-password-eye"
                onClick={() => setShowCreatePassword((prev) => !prev)}
                aria-label={showCreatePassword ? t('hidePassword', { defaultValue: 'Ẩn mật khẩu' }) : t('showPassword', { defaultValue: 'Hiện mật khẩu' })}
              >
                {showCreatePassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </span>
            {createFieldErrors.password ? <span className="admin-field-error">{createFieldErrors.password}</span> : null}
          </label>
          <div className="admin-edit-field">
            <span className="admin-edit-field-label">{t('genderFilterLabel')}</span>
            <AdminSelect
              value={createUser.gender}
              ariaLabel={t('genderFilterLabel')}
              className="admin-modal-select-picker"
              onChange={(nextGender) =>
                setCreateUser((current) =>
                  current ? { ...current, gender: nextGender } : current,
                )
              }
              options={[
                { value: 'unknown', label: t('genderUnknown') },
                { value: 'male', label: t('genderMale') },
                { value: 'female', label: t('genderFemale') },
                { value: 'other', label: t('genderOther') },
                { value: 'prefer_not_to_say', label: t('genderHidden') },
              ]}
            />
            {createFieldErrors.gender ? <span className="admin-field-error">{createFieldErrors.gender}</span> : null}
          </div>
          <div className="admin-edit-field">
            <span className="admin-edit-field-label">{t('roleLabel')}</span>
            <AdminSelect
              value={createUser.role}
              ariaLabel={t('roleLabel')}
              icon={<ShieldCheck size={16} />}
              className="admin-modal-select-picker"
              onChange={(nextRole) =>
                setCreateUser((current) =>
                  current ? { ...current, role: nextRole as AdminUserRole } : current,
                )
              }
              options={[
                { value: 'user', label: 'user' },
                { value: 'agent', label: 'agent' },
                ...(currentUser?.role === 'owner' ? [{ value: 'admin', label: 'admin' }] : []),
              ]}
            />
            {createFieldErrors.role ? <span className="admin-field-error">{createFieldErrors.role}</span> : null}
          </div>
        </div>

        <div className="admin-edit-note">
          {t('passwordPolicyDesc')}
        </div>

        <div className="admin-edit-actions">
          <button
            className="admin-btn-cancel"
            disabled={isCreatingUser || isCreateExiting}
            type="button"
            onClick={() => { setCreateUser(null); setCreateFieldErrors({}) }}
          >
            <X size={16} />
            {t('cancelBtn')}
          </button>
          <button data-modal-confirm="true" disabled={isCreatingUser || isCreateExiting} type="button" onClick={() => void handleCreateUser()}>
            {isCreatingUser ? <Loader2 size={16} /> : <CheckCircle2 size={16} />}
            {isCreatingUser ? t('creatingBtn') : t('createBtn')}
          </button>
        </div>
      </section>
    </div>
  )
}
