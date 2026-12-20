import type { Dispatch, SetStateAction } from 'react'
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
        aria-labelledby="admin-create-title"
        aria-modal="true"
        className="admin-edit-modal"
        role="dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className="admin-edit-close"
          disabled={isCreatingUser || isCreateExiting}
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
              placeholder={t('fullNamePlaceholder', { defaultValue: 'VD: Nguyễn Văn A' })}
              value={createUser.fullName}
              onChange={(event) => {
                setCreateFieldErrors((prev) => ({ ...prev, fullName: '' }))
                setCreateUser((current) =>
                  current ? { ...current, fullName: event.target.value } : current,
                )
              }}
            />
            {createFieldErrors.fullName ? <span className="admin-field-error">{createFieldErrors.fullName}</span> : null}
          </label>
          <label>
            {t('displayNameLabel')}
            <input
              placeholder={t('displayNamePlaceholder')}
              value={createUser.displayName}
              onChange={(event) => {
                setCreateFieldErrors((prev) => ({ ...prev, displayName: '' }))
                setCreateUser((current) =>
                  current ? { ...current, displayName: event.target.value } : current,
                )
              }}
            />
            {createFieldErrors.displayName ? <span className="admin-field-error">{createFieldErrors.displayName}</span> : null}
          </label>
          <label>
            {t('emailLabel')}
            <span className="admin-input-with-icon">
              <Mail size={16} />
              <input
                type="email"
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
            {createFieldErrors.email ? <span className="admin-field-error">{createFieldErrors.email}</span> : null}
          </label>
          <label>
            {t('phoneLabel', { defaultValue: 'Số điện thoại' })}
            <span className="admin-input-with-icon">
              <Phone size={16} />
              <input
                type="tel"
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
            {createFieldErrors.phone ? <span className="admin-field-error">{createFieldErrors.phone}</span> : null}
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
          <label>
            {t('genderFilterLabel')}
            <select
              value={createUser.gender}
              onChange={(event) =>
                setCreateUser((current) =>
                  current ? { ...current, gender: event.target.value } : current,
                )
              }
            >
              <option value="unknown">{t('genderUnknown')}</option>
              <option value="male">{t('genderMale')}</option>
              <option value="female">{t('genderFemale')}</option>
              <option value="other">{t('genderOther')}</option>
              <option value="prefer_not_to_say">{t('genderHidden')}</option>
            </select>
            {createFieldErrors.gender ? <span className="admin-field-error">{createFieldErrors.gender}</span> : null}
          </label>
          <label style={{ gridColumn: '1 / -1' }}>
            {t('roleLabel')}
            <span className="admin-input-with-icon">
              <ShieldCheck size={16} />
              <select
                value={createUser.role}
                onChange={(event) =>
                  setCreateUser((current) =>
                    current ? { ...current, role: event.target.value as AdminUserRole } : current,
                  )
                }
              >
                <option value="user">user</option>
                <option value="agent">agent</option>
                {currentUser?.role === 'owner' ? <option value="admin">admin</option> : null}
              </select>
            </span>
            {createFieldErrors.role ? <span className="admin-field-error">{createFieldErrors.role}</span> : null}
          </label>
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
          <button disabled={isCreatingUser || isCreateExiting} type="button" onClick={() => void handleCreateUser()}>
            {isCreatingUser ? <Loader2 size={16} /> : <CheckCircle2 size={16} />}
            {isCreatingUser ? t('creatingBtn') : t('createBtn')}
          </button>
        </div>
      </section>
    </div>
  )
}
