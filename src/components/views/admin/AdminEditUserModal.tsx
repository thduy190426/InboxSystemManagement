import { useEffect, useRef, useState, type Dispatch, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type SetStateAction } from 'react'
import {
  Check,
  CheckCircle2,
  ChevronDown,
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

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_PATTERN = /^[+\d][\d\s().-]{5,24}$/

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
  const original = visibleEditUser.user
  const trimmedFullName = visibleEditUser.fullName.trim()
  const trimmedDisplayName = visibleEditUser.displayName.trim()
  const trimmedEmail = visibleEditUser.email.trim()
  const trimmedPhone = visibleEditUser.phone.trim()

  const effectiveOriginalVerified = Boolean(
    original.isVerifiedBadge || original.role === 'admin' || original.role === 'owner',
  )
  const effectiveNextVerified = Boolean(
    visibleEditUser.isVerifiedBadge ||
      visibleEditUser.role === 'admin' ||
      visibleEditUser.role === 'owner',
  )

  const hasChanges =
    trimmedFullName !== (original.fullName || '').trim() ||
    trimmedDisplayName !== (original.displayName || '').trim() ||
    trimmedEmail !== (original.email || '').trim() ||
    trimmedPhone !== (original.phone || '').trim() ||
    visibleEditUser.gender !== (original.gender || 'unknown') ||
    visibleEditUser.role !== original.role ||
    effectiveNextVerified !== effectiveOriginalVerified

  const isValid =
    trimmedFullName.length >= 2 &&
    EMAIL_PATTERN.test(trimmedEmail) &&
    (!trimmedPhone || PHONE_PATTERN.test(trimmedPhone))

  const canSave = hasChanges && isValid && !isSavingUser && !isEditExiting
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
          data-modal-close="true"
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
          <div className="admin-edit-field">
            <span className="admin-edit-field-label">{t('genderFilterLabel')}</span>
            <AdminEditModalSelect
              value={visibleEditUser.gender}
              ariaLabel={t('genderFilterLabel')}
              disabled={isSavingUser || isEditExiting}
              onChange={(nextGender) =>
                setVisibleEditUser((current) =>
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
            {editFieldErrors.gender ? <span className="admin-field-error">{editFieldErrors.gender}</span> : null}
          </div>
          <div className="admin-edit-field">
            <span className="admin-edit-field-label">{t('roleLabel')}</span>
            <AdminEditModalSelect
              value={visibleEditUser.role}
              ariaLabel={t('roleLabel')}
              icon={<ShieldCheck size={16} />}
              disabled={
                isSavingUser ||
                isEditExiting ||
                visibleEditUser.user.id === currentUser?.id ||
                (currentUser?.role !== 'owner' && (visibleEditUser.user.role === 'admin' || visibleEditUser.user.role === 'owner'))
              }
              onChange={(nextRole) =>
                setVisibleEditUser((current) =>
                  current ? { ...current, role: nextRole as AdminUserRole } : current,
                )
              }
              options={[
                { value: 'user', label: 'user' },
                { value: 'agent', label: 'agent' },
                ...(currentUser?.role === 'owner' || visibleEditUser.role === 'admin'
                  ? [{ value: 'admin', label: 'admin' }]
                  : []),
                ...(visibleEditUser.role === 'owner'
                  ? [{ value: 'owner', label: 'owner' }]
                  : []),
              ]}
            />
            {editFieldErrors.role ? <span className="admin-field-error">{editFieldErrors.role}</span> : null}
          </div>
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
                  className="admin-verified-checkbox"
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
          <button
            className="admin-btn-cancel"
            disabled={isSavingUser || isEditExiting}
            type="button"
            onClick={() => { setEditUser(null); setEditFieldErrors({}) }}
          >
            <X size={16} />
            {t('cancelBtn')}
          </button>
          <button
            data-modal-confirm="true"
            disabled={!canSave}
            type="button"
            onClick={() => {
              if (!canSave) return
              void handleSaveUser()
            }}
          >
            {isSavingUser ? <Loader2 size={16} /> : <CheckCircle2 size={16} />}
            {isSavingUser ? t('savingBtn') : t('saveBtn')}
          </button>
        </div>
      </section>
    </div>
  )
}

function AdminEditModalSelect({
  value,
  onChange,
  options,
  ariaLabel,
  icon,
  disabled = false,
}: {
  value: string
  onChange: (value: string) => void
  options: Array<{ value: string; label: string }>
  ariaLabel: string
  icon?: ReactNode
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const currentIndex = Math.max(
    0,
    options.findIndex((item) => item.value === value),
  )
  const selected = options[currentIndex] ?? options[0]

  useEffect(() => {
    if (!open) return undefined
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex = (currentIndex + delta + options.length) % options.length
      onChange(options[nextIndex].value)
    }
  }

  return (
    <div className="composer-privacy-picker admin-edit-select-picker" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className={`composer-privacy-select composer-privacy-trigger admin-edit-select-trigger${open ? ' is-open' : ''}`}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev)
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        {icon ? <span className="admin-edit-select-icon">{icon}</span> : null}
        <span className="admin-edit-select-value">{selected?.label}</span>
        <ChevronDown
          size={15}
          aria-hidden="true"
          className={`composer-privacy-chevron${open ? ' is-rotated' : ''}`}
        />
      </button>

      {open ? (
        <div aria-label={ariaLabel} className="composer-privacy-menu admin-edit-select-menu" role="listbox">
          {options.map((option) => {
            const isSelected = option.value === selected?.value
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`composer-privacy-option${isSelected ? ' is-selected' : ''}`}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                  triggerRef.current?.focus()
                }}
              >
                <span className="composer-privacy-option-label">{option.label}</span>
                {isSelected ? <Check size={14} className="composer-privacy-check" aria-hidden="true" /> : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
