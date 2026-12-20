import type { Dispatch, SetStateAction } from 'react'
import {
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  Unlock,
  X,
} from 'lucide-react'
import type { AdminUserRole } from '../../../services/api/adminApi'
import type { AuthUser } from '../../../services/api/authApi'
import { AvatarFallback } from '../../ui/AvatarFallback'
import { VerifiedBadge, isAccountVerified } from '../../ui/VerifiedBadge'
import type { EditUserState } from '../../../hooks/views/useAdminPageController'

type AdminEditUserModalProps = {
  visibleEditUser: EditUserState
  isEditExiting: boolean
  isSavingUser: boolean
  editFieldErrors: Record<string, string>
  currentUser: AuthUser | null
  setEditUser: Dispatch<SetStateAction<EditUserState | null>>
  setVisibleEditUser: Dispatch<SetStateAction<EditUserState | null>>
  setEditFieldErrors: Dispatch<SetStateAction<Record<string, string>>>
  handleSaveUser: () => Promise<void>
  t: any
}

export function AdminEditUserModal({
  visibleEditUser,
  isEditExiting,
  isSavingUser,
  editFieldErrors,
  currentUser,
  setEditUser,
  setVisibleEditUser,
  setEditFieldErrors,
  handleSaveUser,
  t,
}: AdminEditUserModalProps) {
  return (
    <div
      className={isEditExiting ? 'admin-edit-backdrop is-exiting' : 'admin-edit-backdrop'}
      role="presentation"
      onClick={() => {
        if (!isSavingUser && !isEditExiting) {
          setEditUser(null)
          setEditFieldErrors({})
        }
      }}
    >
      <section
        aria-labelledby="admin-edit-title"
        aria-modal="true"
        className="admin-edit-modal"
        role="dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className="admin-edit-close"
          disabled={isSavingUser || isEditExiting}
          title={t('closeBtnTitle')}
          type="button"
          onClick={() => {
            setEditUser(null)
            setEditFieldErrors({})
          }}
        >
          <X size={18} />
        </button>
        <div className="admin-edit-hero">
          <AvatarFallback className="admin-edit-avatar" name={visibleEditUser.user.fullName} src={visibleEditUser.user.avatarUrl} />
          <div>
            <span className={`admin-lock-pill ${visibleEditUser.user.isActive ? 'is-open' : 'is-locked'}`}>
              {visibleEditUser.user.isActive ? <Unlock size={13} /> : <Lock size={13} />}
              {visibleEditUser.user.isActive ? t('statusNormalBadge') : t('statusLockedBadge')}
            </span>
            <h2 id="admin-edit-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>{t('editAccountTitle')}</span>
              <VerifiedBadge
                verified={isAccountVerified(visibleEditUser.isVerifiedBadge, visibleEditUser.role)}
                size="sm"
              />
            </h2>
            <p>{visibleEditUser.user.id}</p>
          </div>
        </div>

        <div className="admin-edit-grid">
          <label>
            {t('fullNameLabel')}
            <input
              value={visibleEditUser.fullName}
              onChange={(event) => {
                setEditFieldErrors((prev) => ({ ...prev, fullName: '' }))
                setVisibleEditUser((current) =>
                  current ? { ...current, fullName: event.target.value } : current,
                )
              }}
            />
            {editFieldErrors.fullName ? <span className="admin-field-error">{editFieldErrors.fullName}</span> : null}
          </label>
          <label>
            {t('displayNameLabel')}
            <input
              placeholder={t('displayNamePlaceholder')}
              value={visibleEditUser.displayName}
              onChange={(event) => {
                setEditFieldErrors((prev) => ({ ...prev, displayName: '' }))
                setVisibleEditUser((current) =>
                  current ? { ...current, displayName: event.target.value } : current,
                )
              }}
            />
            {editFieldErrors.displayName ? <span className="admin-field-error">{editFieldErrors.displayName}</span> : null}
          </label>
          <label>
            {t('emailLabel')}
            <span className="admin-input-with-icon">
              <Mail size={16} />
              <input
                type="email"
                value={visibleEditUser.email}
                onChange={(event) => {
                  setEditFieldErrors((prev) => ({ ...prev, email: '' }))
                  setVisibleEditUser((current) =>
                    current ? { ...current, email: event.target.value } : current,
                  )
                }}
              />
            </span>
            {editFieldErrors.email ? <span className="admin-field-error">{editFieldErrors.email}</span> : null}
          </label>
          <label>
            {t('phoneLabel', { defaultValue: 'Số điện thoại' })}
            <span className="admin-input-with-icon">
              <Phone size={16} />
              <input
                type="tel"
                placeholder={t('phonePlaceholder', { defaultValue: 'Tùy chọn' })}
                value={visibleEditUser.phone}
                onChange={(event) => {
                  setEditFieldErrors((prev) => ({ ...prev, phone: '' }))
                  setVisibleEditUser((current) =>
                    current ? { ...current, phone: event.target.value } : current,
                  )
                }}
              />
            </span>
            {editFieldErrors.phone ? <span className="admin-field-error">{editFieldErrors.phone}</span> : null}
          </label>
          <label>
            {t('genderFilterLabel')}
            <select
              value={visibleEditUser.gender}
              onChange={(event) =>
                setVisibleEditUser((current) =>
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
            {editFieldErrors.gender ? <span className="admin-field-error">{editFieldErrors.gender}</span> : null}
          </label>
          <label>
            {t('roleLabel')}
            <span className="admin-input-with-icon">
              <ShieldCheck size={16} />
              <select
                disabled={
                  visibleEditUser.user.id === currentUser?.id ||
                  (currentUser?.role !== 'owner' && (visibleEditUser.user.role === 'admin' || visibleEditUser.user.role === 'owner'))
                }
                value={visibleEditUser.role}
                onChange={(event) =>
                  setVisibleEditUser((current) =>
                    current ? { ...current, role: event.target.value as AdminUserRole } : current,
                  )
                }
              >
                <option value="user">user</option>
                <option value="agent">agent</option>
                {currentUser?.role === 'owner' || visibleEditUser.role === 'admin' ? (
                  <option value="admin">admin</option>
                ) : null}
                {visibleEditUser.role === 'owner' ? <option value="owner">owner</option> : null}
              </select>
            </span>
            {editFieldErrors.role ? <span className="admin-field-error">{editFieldErrors.role}</span> : null}
          </label>
          {(() => {
            const isRoleForcedVerified =
              visibleEditUser.role === 'admin' || visibleEditUser.role === 'owner'
            const checked = isRoleForcedVerified || visibleEditUser.isVerifiedBadge
            return (
              <label
                className={`admin-verified-toggle-row${isRoleForcedVerified ? ' is-disabled' : ''}`}
              >
                <span className="admin-verified-toggle-copy">
                  <VerifiedBadge verified size="md" />
                  <span>
                    <strong>
                      {t('verifiedBadgeLabel', { defaultValue: 'Tick xanh xác minh' })}
                    </strong>
                    <small>
                      {isRoleForcedVerified
                        ? t('verifiedBadgeLockedHint', {
                            defaultValue: 'Tài khoản Quản trị viên / Chủ sở hữu luôn có tick xanh mặc định.',
                          })
                        : t('verifiedBadgeHint', {
                            defaultValue: 'Hiển thị dấu tick xanh uy tín trên hồ sơ, bài viết, bình luận và hội thoại.',
                          })}
                    </small>
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={isSavingUser || isEditExiting || isRoleForcedVerified}
                  onChange={(event) => {
                    const nextVal = event.target.checked
                    setVisibleEditUser((current) =>
                      current ? { ...current, isVerifiedBadge: nextVal } : current,
                    )
                  }}
                />
              </label>
            )
          })()}
        </div>

        <div className="admin-edit-note">
          {visibleEditUser.user.isActive
            ? t('editAccountDescNormal')
            : t('editAccountDescLocked')}
        </div>

        <div className="admin-edit-actions">
          <button disabled={isSavingUser || isEditExiting} type="button" onClick={() => { setEditUser(null); setEditFieldErrors({}) }}>
            <X size={16} />
            {t('cancelBtn')}
          </button>
          <button disabled={isSavingUser || isEditExiting} type="button" onClick={() => void handleSaveUser()}>
            {isSavingUser ? <Loader2 size={16} /> : <CheckCircle2 size={16} />}
            {isSavingUser ? t('savingBtn') : t('saveBtn')}
          </button>
        </div>
      </section>
    </div>
  )
}
