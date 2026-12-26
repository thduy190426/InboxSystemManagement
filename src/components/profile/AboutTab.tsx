import type { ChangeEvent, FormEvent } from 'react'
import { useState, useEffect, lazy, Suspense, useMemo } from 'react'
import {
  IdCard,
  AtSign,
  Phone,
  Users,
  CalendarDays,
  MapPin,
  MessageSquare,
  AlignLeft,
  Save,
  Mail,
  Edit2,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../providers/ThemeProvider'
import type { AuthUser } from '../../services/api/authApi'
import type { ContactUser } from '../../types'
import type { ProfilePayload } from '../../services/api/userApi'
import type { EmojiClickData, EmojiStyle, Theme } from 'emoji-picker-react'
import { AdminSelect } from '../views/admin/AdminSelect'
import {
  validateProfileForm,
  PROFILE_LIMITS,
  type ProfileErrors,
} from '../../utils/profileValidation'

const EmojiPicker = lazy(() => import('emoji-picker-react'))

type AboutTabProps = {
  user: AuthUser | ContactUser
  isOwnProfile: boolean
  isEditing: boolean
  onToggleEdit: (editing: boolean) => void
  onSaveProfile?: (payload: ProfilePayload) => Promise<void>
  isSaving?: boolean
}

function getLocalDateInputValue(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function AboutTab({
  user,
  isOwnProfile,
  isEditing,
  onToggleEdit,
  onSaveProfile,
  isSaving = false,
}: AboutTabProps) {
  const { t } = useTranslation('profile')

  const baselinePayload = useMemo<ProfilePayload>(
    () => ({
      displayName: ('displayName' in user && user.displayName) || user.fullName || '',
      handle: user.handle || '',
      phone: user.phone || '',
      gender: user.gender || '',
      address: user.address || '',
      birthDate: user.birthDate ? user.birthDate.slice(0, 10) : '',
      bio: user.bio || '',
      statusMessage: user.statusMessage || '',
      statusEmoji: ('statusEmoji' in user && user.statusEmoji) || '💬',
      statusDuration: ('statusDuration' in user && user.statusDuration) || 'none',
    }),
    [
      user.id,
      user.fullName,
      'displayName' in user ? user.displayName : '',
      user.handle,
      user.phone,
      user.gender,
      user.address,
      user.birthDate,
      user.bio,
      user.statusMessage,
      'statusEmoji' in user ? user.statusEmoji : '',
      'statusDuration' in user ? user.statusDuration : '',
    ],
  )

  const [form, setForm] = useState<ProfilePayload>(baselinePayload)
  const [errors, setErrors] = useState<ProfileErrors>({})
  const [touched, setTouched] = useState<Partial<Record<keyof ProfilePayload, boolean>>>({})
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false)

  useEffect(() => {
    setForm(baselinePayload)
    setErrors({})
    setTouched({})
  }, [baselinePayload])

  const formValidation = useMemo(() => validateProfileForm(form, t), [form, t])
  const isFormValid = formValidation.isValid

  const hasChanges = useMemo(() => {
    const norm = (val?: string | null) => String(val ?? '').trim()
    return (
      norm(form.displayName) !== norm(baselinePayload.displayName) ||
      norm(form.handle).toLowerCase() !== norm(baselinePayload.handle).toLowerCase() ||
      norm(form.phone) !== norm(baselinePayload.phone) ||
      String(form.gender || '') !== String(baselinePayload.gender || '') ||
      String(form.birthDate || '') !== String(baselinePayload.birthDate || '') ||
      norm(form.address) !== norm(baselinePayload.address) ||
      norm(form.bio) !== norm(baselinePayload.bio) ||
      norm(form.statusMessage) !== norm(baselinePayload.statusMessage) ||
      String(form.statusEmoji || '💬') !== String(baselinePayload.statusEmoji || '💬') ||
      String(form.statusDuration || 'none') !== String(baselinePayload.statusDuration || 'none')
    )
  }, [form, baselinePayload])

  const canSave = hasChanges && isFormValid && !isSaving

  const visibleErrors: ProfileErrors = {
    displayName: errors.displayName || (touched.displayName ? formValidation.errors.displayName : undefined),
    handle: errors.handle || (touched.handle ? formValidation.errors.handle : undefined),
    phone: errors.phone || (touched.phone ? formValidation.errors.phone : undefined),
    birthDate: errors.birthDate || (touched.birthDate ? formValidation.errors.birthDate : undefined),
    address: errors.address || (touched.address ? formValidation.errors.address : undefined),
    statusMessage: errors.statusMessage || (touched.statusMessage ? formValidation.errors.statusMessage : undefined),
    bio: errors.bio || (touched.bio ? formValidation.errors.bio : undefined),
  }

  function updateFieldValue(fieldName: keyof ProfilePayload, value: string) {
    setForm((prev) => ({
      ...prev,
      [fieldName]: fieldName === 'handle' ? value.toLowerCase() : value,
    }))
    setTouched((prev) => ({ ...prev, [fieldName]: true }))
    setErrors((prev) => ({ ...prev, [fieldName]: '' }))
  }

  function handleChange(
    event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
  ) {
    const { name, value } = event.target
    updateFieldValue(name as keyof ProfilePayload, value)
  }

  function handleCancelEdit() {
    setForm(baselinePayload)
    setErrors({})
    setTouched({})
    setIsEmojiPickerOpen(false)
    onToggleEdit(false)
  }

  function handleEmojiClick(data: EmojiClickData) {
    setForm((prev) => ({ ...prev, statusEmoji: data.emoji }))
    setIsEmojiPickerOpen(false)
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!onSaveProfile || !hasChanges) return

    if (!formValidation.isValid) {
      setErrors(formValidation.errors)
      return
    }

    try {
      await onSaveProfile(form)
      setTouched({})
      onToggleEdit(false)
    } catch {
      // Keep edit form open so user can fix server validation errors
    }
  }

  function getGenderLabel(gender?: string | null) {
    if (gender === 'male') return t('genderMale', { defaultValue: 'Nam' })
    if (gender === 'female') return t('genderFemale', { defaultValue: 'Nữ' })
    if (gender === 'other') return t('genderOther', { defaultValue: 'Khác' })
    if (gender === 'prefer_not_to_say') return t('genderPreferNotToSay', { defaultValue: 'Không muốn chia sẻ' })
    return t('genderUnknown', { defaultValue: 'Chưa cập nhật' })
  }

  const { theme: appTheme } = useTheme()

  return (
    <div className="profile-tab-content">
      {isOwnProfile && isEditing ? (
        <form className="pp-card" onSubmit={handleSubmit} style={{ padding: '24px', background: 'var(--surface)', borderRadius: '20px', border: '1px solid var(--line)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '20px' }}>
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--text)' }}>
              {t('title', { defaultValue: 'Chỉnh sửa hồ sơ' })}
            </h2>
            <button
              className="profile-btn profile-btn--ghost"
              onClick={handleCancelEdit}
              type="button"
            >
              <X size={15} />
              <span>{t('close', { defaultValue: 'Đóng' })}</span>
            </button>
          </div>

          <div className="pp-fields" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '16px' }}>
            <label className={`pp-field${visibleErrors.displayName ? ' pp-field--error' : ''}`}>
              <span className="pp-field-label">
                <IdCard size={14} /> {t('displayNameLabel', { defaultValue: 'Tên hiển thị' })} <span style={{ color: '#ef4444' }}>*</span>
              </span>
              <input
                className="pp-input"
                maxLength={PROFILE_LIMITS.DISPLAY_NAME_MAX}
                name="displayName"
                onChange={handleChange}
                placeholder={t('displayNamePlaceholder', { defaultValue: 'Nhập tên hiển thị' })}
                required
                value={form.displayName}
              />
              {visibleErrors.displayName && <span className="pp-field-error">{visibleErrors.displayName}</span>}
            </label>

            <label className={`pp-field${visibleErrors.handle ? ' pp-field--error' : ''}`}>
              <span className="pp-field-label"><AtSign size={14} /> {t('handleLabel', { defaultValue: 'Tên định danh' })}</span>
              <input
                className="pp-input"
                maxLength={PROFILE_LIMITS.HANDLE_MAX}
                name="handle"
                onChange={handleChange}
                placeholder="username"
                value={form.handle}
              />
              {visibleErrors.handle && <span className="pp-field-error">{visibleErrors.handle}</span>}
            </label>

            <label className={`pp-field${visibleErrors.phone ? ' pp-field--error' : ''}`}>
              <span className="pp-field-label"><Phone size={14} /> {t('phoneLabel', { defaultValue: 'Số điện thoại' })}</span>
              <input
                className="pp-input"
                name="phone"
                onChange={handleChange}
                placeholder="0912345678"
                type="tel"
                value={form.phone}
              />
              {visibleErrors.phone && <span className="pp-field-error">{visibleErrors.phone}</span>}
            </label>

            <div className="pp-field">
              <span className="pp-field-label"><Users size={14} /> {t('genderLabel', { defaultValue: 'Giới tính' })}</span>
              <AdminSelect
                ariaLabel={t('genderLabel', { defaultValue: 'Giới tính' })}
                className="pp-select-picker"
                onChange={(val) => updateFieldValue('gender', val)}
                options={[
                  { value: '', label: t('genderPlaceholder', { defaultValue: 'Chưa cập nhật' }) },
                  { value: 'male', label: t('genderMale', { defaultValue: 'Nam' }) },
                  { value: 'female', label: t('genderFemale', { defaultValue: 'Nữ' }) },
                  { value: 'other', label: t('genderOther', { defaultValue: 'Khác' }) },
                  { value: 'prefer_not_to_say', label: t('genderPreferNotToSay', { defaultValue: 'Không muốn chia sẻ' }) },
                ]}
                value={form.gender || ''}
              />
            </div>

            <label className={`pp-field${visibleErrors.birthDate ? ' pp-field--error' : ''}`}>
              <span className="pp-field-label"><CalendarDays size={14} /> {t('birthDateLabel', { defaultValue: 'Ngày sinh' })}</span>
              <input
                className="pp-input"
                max={getLocalDateInputValue()}
                min="1900-01-01"
                name="birthDate"
                onChange={handleChange}
                type="date"
                value={form.birthDate}
              />
              {visibleErrors.birthDate && <span className="pp-field-error">{visibleErrors.birthDate}</span>}
            </label>

            <label className={`pp-field${visibleErrors.address ? ' pp-field--error' : ''}`}>
              <span className="pp-field-label"><MapPin size={14} /> {t('addressLabel', { defaultValue: 'Địa chỉ' })}</span>
              <input
                className="pp-input"
                maxLength={PROFILE_LIMITS.ADDRESS_MAX}
                name="address"
                onChange={handleChange}
                placeholder={t('addressPlaceholder', { defaultValue: 'Ví dụ: Hà Nội, Việt Nam' })}
                value={form.address}
              />
              {visibleErrors.address && <span className="pp-field-error">{visibleErrors.address}</span>}
            </label>
          </div>

          <div style={{ marginTop: '16px' }}>
            <div className={`pp-field${visibleErrors.statusMessage ? ' pp-field--error' : ''}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label htmlFor="pp-status-message-input" className="pp-field-label"><MessageSquare size={14} /> {t('statusLabel', { defaultValue: 'Trạng thái cá nhân' })}</label>
                <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                  {form.statusMessage ? form.statusMessage.length : 0}/{PROFILE_LIMITS.STATUS_MESSAGE_MAX}
                </span>
              </div>
              <div style={{ display: 'flex', gap: '8px', position: 'relative' }}>
                <button
                  className="pp-input pp-select"
                  onClick={() => setIsEmojiPickerOpen(!isEmojiPickerOpen)}
                  style={{ width: '60px', flexShrink: 0, textAlign: 'center', cursor: 'pointer' }}
                  type="button"
                >
                  {form.statusEmoji}
                </button>
                {isEmojiPickerOpen && (
                  <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 50, marginTop: '4px', maxWidth: 'calc(100vw - 48px)' }}>
                    <Suspense fallback={<div>{t('loading', { defaultValue: 'Đang tải...' })}</div>}>
                      <EmojiPicker
                        emojiStyle={'native' as EmojiStyle}
                        onEmojiClick={handleEmojiClick}
                        theme={appTheme as Theme}
                        width={typeof window !== 'undefined' ? Math.min(320, window.innerWidth - 48) : 320}
                      />
                    </Suspense>
                  </div>
                )}
                <input
                  id="pp-status-message-input"
                  className="pp-input"
                  maxLength={PROFILE_LIMITS.STATUS_MESSAGE_MAX}
                  name="statusMessage"
                  onChange={handleChange}
                  placeholder={t('statusPlaceholder', { defaultValue: 'Đang sẵn sàng hỗ trợ' })}
                  style={{ flexGrow: 1 }}
                  value={form.statusMessage}
                />
                <AdminSelect
                  align="right"
                  ariaLabel={t('statusDurationLabel', { defaultValue: 'Thời hạn trạng thái' })}
                  className="pp-select-picker pp-status-duration-picker"
                  onChange={(val) => updateFieldValue('statusDuration', val)}
                  options={[
                    { value: 'none', label: t('statusDurationNone', { defaultValue: 'Không tự xóa' }) },
                    { value: '1h', label: t('statusDuration1h', { defaultValue: '1 giờ' }) },
                    { value: '4h', label: t('statusDuration4h', { defaultValue: '4 giờ' }) },
                    { value: 'today', label: t('statusDurationToday', { defaultValue: '24 giờ' }) },
                    { value: '1w', label: t('statusDuration1w', { defaultValue: '1 tuần' }) },
                  ]}
                  value={form.statusDuration || 'none'}
                />
              </div>
              {visibleErrors.statusMessage && <span className="pp-field-error">{visibleErrors.statusMessage}</span>}
            </div>
          </div>

          <div style={{ marginTop: '16px' }}>
            <label className={`pp-field${visibleErrors.bio ? ' pp-field--error' : ''}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="pp-field-label"><AlignLeft size={14} /> {t('bioLabel', { defaultValue: 'Giới thiệu' })}</span>
                <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                  {form.bio ? form.bio.length : 0}/{PROFILE_LIMITS.BIO_MAX}
                </span>
              </div>
              <textarea
                className="pp-input pp-textarea"
                maxLength={PROFILE_LIMITS.BIO_MAX}
                name="bio"
                onChange={handleChange}
                placeholder={t('bioPlaceholder', { defaultValue: 'Viết vài dòng giới thiệu về bản thân bạn...' })}
                rows={3}
                value={form.bio}
              />
              {visibleErrors.bio && <span className="pp-field-error">{visibleErrors.bio}</span>}
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
            <button
              className="profile-btn profile-btn--ghost pp-cancel-btn"
              onClick={handleCancelEdit}
              type="button"
            >
              <X size={15} />
              <span>{t('cancel', { defaultValue: 'Hủy' })}</span>
            </button>
            <button
              className="profile-btn profile-btn--primary"
              disabled={!canSave}
              title={
                !isFormValid
                  ? t('errors.formHasErrors', { defaultValue: 'Vui lòng nhập đúng và đủ các thông tin hợp lệ!' })
                  : !hasChanges
                    ? t('noChangesYet', { defaultValue: 'Chưa có thay đổi nào để lưu.' })
                    : undefined
              }
              type="submit"
            >
              <Save size={15} />
              <span>{isSaving ? t('saving', { defaultValue: 'Đang lưu...' }) : t('saveChanges', { defaultValue: 'Lưu thay đổi' })}</span>
            </button>
          </div>
        </form>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--text)' }}>
              {t('tabAbout', { defaultValue: 'Giới thiệu' })}
            </h2>
            {isOwnProfile && (
              <button
                className="profile-btn profile-btn--secondary"
                onClick={() => onToggleEdit(true)}
                type="button"
              >
                <Edit2 size={14} />
                <span>{t('editProfile', { defaultValue: 'Chỉnh sửa' })}</span>
              </button>
            )}
          </div>

          <div className="profile-info-grid">
            {!user.email &&
              !(user.phone && user.showPhone !== false) &&
              !(user.gender && user.showGender !== false) &&
              !(user.birthDate && user.showBirthDate !== false) &&
              !(user.address && user.showAddress !== false) && (
                <div className="empty-tab-state" style={{ gridColumn: '1 / -1' }}>
                  <p>{t('noPublicInfo', { defaultValue: 'Chưa có thông tin giới thiệu công khai.' })}</p>
                </div>
              )}
            {user.email && (
              <div className="profile-info-card" title={user.email}>
                <div className="profile-info-card-left">
                  <div className="profile-stat-icon"><Mail size={16} /></div>
                  <div className="profile-info-card-body">
                    <div className="profile-info-sub">{t('emailLabel', { defaultValue: 'Email' })}</div>
                    <strong className="profile-info-value" style={{ wordBreak: 'break-all' }}>{user.email}</strong>
                  </div>
                </div>
              </div>
            )}

            {user.phone && user.showPhone !== false && (
              <div className="profile-info-card" title={user.phone}>
                <div className="profile-info-card-left">
                  <div className="profile-stat-icon"><Phone size={16} /></div>
                  <div className="profile-info-card-body">
                    <div className="profile-info-sub">{t('phoneLabel', { defaultValue: 'Số điện thoại' })}</div>
                    <strong className="profile-info-value">{user.phone}</strong>
                  </div>
                </div>
              </div>
            )}

            {user.gender && user.showGender !== false && (
              <div className="profile-info-card" title={getGenderLabel(user.gender)}>
                <div className="profile-info-card-left">
                  <div className="profile-stat-icon"><Users size={16} /></div>
                  <div className="profile-info-card-body">
                    <div className="profile-info-sub">{t('genderLabel', { defaultValue: 'Giới tính' })}</div>
                    <strong className="profile-info-value">{getGenderLabel(user.gender)}</strong>
                  </div>
                </div>
              </div>
            )}

            {user.birthDate && user.showBirthDate !== false && (
              <div className="profile-info-card" title={user.birthDate.slice(0, 10)}>
                <div className="profile-info-card-left">
                  <div className="profile-stat-icon"><CalendarDays size={16} /></div>
                  <div className="profile-info-card-body">
                    <div className="profile-info-sub">{t('birthDateLabel', { defaultValue: 'Ngày sinh' })}</div>
                    <strong className="profile-info-value">{user.birthDate.slice(0, 10)}</strong>
                  </div>
                </div>
              </div>
            )}

            {user.address && user.showAddress !== false && (
              <div className="profile-info-card profile-info-card--wide profile-info-card--align-top" title={user.address}>
                <div className="profile-info-card-left">
                  <div className="profile-stat-icon" style={{ marginTop: '2px' }}><MapPin size={16} /></div>
                  <div className="profile-info-card-body">
                    <div className="profile-info-sub">{t('addressLabel', { defaultValue: 'Địa chỉ' })}</div>
                    <strong className="profile-info-value">{user.address}</strong>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
