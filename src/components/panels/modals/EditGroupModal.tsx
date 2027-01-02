import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ImagePlus, Save, Upload, UserCog, X } from 'lucide-react'
import { ALLOWED_IMAGE_MIME_TYPES, PROFILE_LIMITS } from '../../../utils/profileValidation'
import { useFocusTrap } from '../../../hooks/ui/useFocusTrap'

export type EditGroupModalProps = {
  isEditGroupModalOpen: boolean
  isEditGroupModalClosing: boolean
  handleGroupSubmit: (event: React.FormEvent<HTMLFormElement>) => void
  t: any
  closeEditGroupModal: () => void
  groupTitle: string
  setGroupTitle: (title: string) => void
  groupAvatar: File | null
  handleAvatarChange: (event: React.ChangeEvent<HTMLInputElement>) => void
  onClearAvatar?: () => void
  busyAction?: string
  activeConversationName: string
  activeConversationAvatar?: string | null
}

const GROUP_NAME_MIN = 2
const GROUP_NAME_MAX = 60

export function EditGroupModal({
  isEditGroupModalOpen,
  isEditGroupModalClosing,
  handleGroupSubmit,
  t,
  closeEditGroupModal,
  groupTitle,
  setGroupTitle,
  groupAvatar,
  handleAvatarChange,
  onClearAvatar,
  busyAction,
  activeConversationName,
  activeConversationAvatar,
}: EditGroupModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const editModalRef = useRef<HTMLFormElement | null>(null)
  const [titleTouched, setTitleTouched] = useState(false)

  useFocusTrap(editModalRef, isEditGroupModalOpen && !isEditGroupModalClosing, {
    onEscape: () => {
      if (!busyAction) {
        closeEditGroupModal()
      }
    },
  })

  useEffect(() => {
    if (isEditGroupModalOpen) {
      setTitleTouched(false)
    }
  }, [isEditGroupModalOpen])

  const previewUrl = useMemo(() => {
    if (!groupAvatar) return null
    return URL.createObjectURL(groupAvatar)
  }, [groupAvatar])

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl)
      }
    }
  }, [previewUrl])

  if (!isEditGroupModalOpen) return null

  const trimmedTitle = groupTitle.trim()
  const titleError = !trimmedTitle
    ? t('groupNameRequired', { defaultValue: 'Vui lòng nhập tên nhóm' })
    : trimmedTitle.length < GROUP_NAME_MIN
      ? t('groupNameMinLen', { defaultValue: 'Tên nhóm phải có ít nhất 2 ký tự' })
      : trimmedTitle.length > GROUP_NAME_MAX
        ? t('groupNameMaxLen', { defaultValue: 'Tên nhóm tối đa 60 ký tự' })
        : ''

  let avatarError = ''
  if (groupAvatar) {
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(groupAvatar.type)) {
      avatarError = t('groupAvatarInvalidType', {
        defaultValue: 'Chỉ hỗ trợ ảnh JPG, PNG, WEBP hoặc GIF',
      })
    } else if (groupAvatar.size > PROFILE_LIMITS.MAX_AVATAR_SIZE) {
      avatarError = t('groupAvatarTooLarge', {
        defaultValue: 'Dung lượng ảnh đại diện không được vượt quá 5MB',
      })
    }
  }

  const hasValidTitleChange = trimmedTitle !== activeConversationName.trim() && !titleError
  const hasValidAvatarChange = Boolean(groupAvatar) && !avatarError
  const hasChanges = Boolean(groupAvatar) || trimmedTitle !== activeConversationName.trim()
  const canSave = !busyAction && hasChanges && !titleError && !avatarError && (hasValidTitleChange || hasValidAvatarChange)
  const displayAvatarSrc = previewUrl || activeConversationAvatar || null

  return createPortal(
    <div
      className={isEditGroupModalClosing ? 'modal-backdrop is-exiting' : 'modal-backdrop'}
      onClick={closeEditGroupModal}
      role="presentation"
      style={{ zIndex: 100 }}
    >
      <form
        ref={editModalRef}
        aria-modal="true"
        className="group-modal edit-group-modal"
        role="dialog"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          setTitleTouched(true)
          if (!canSave) {
            e.preventDefault()
            return
          }
          handleGroupSubmit(e)
        }}
      >
        <div className="edit-group-modal-header">
          <div className="edit-group-modal-heading">
            <div className="edit-group-modal-badge" aria-hidden="true">
              <UserCog size={20} />
            </div>
            <div>
              <h2>{t('updateGroupTitle')}</h2>
              <p>{t('updateGroupDesc')}</p>
            </div>
          </div>
          <button
            aria-label={t('closeModal')}
            className="edit-group-close-btn"
            onClick={closeEditGroupModal}
            title={t('closeModal')}
            type="button"
          >
            <X size={18} />
          </button>
        </div>

        <div className="edit-group-modal-body">
          <label className="edit-group-field">
            <div className="edit-group-field-head">
              <span>{t('groupNameInputD')}</span>
              <small>{trimmedTitle.length}/{GROUP_NAME_MAX}</small>
            </div>
            <input
              aria-label={t('groupNameAria')}
              className={`edit-group-input${titleTouched && titleError ? ' is-error' : ''}`}
              maxLength={GROUP_NAME_MAX}
              onChange={(event) => {
                setTitleTouched(true)
                setGroupTitle(event.target.value)
              }}
              value={groupTitle}
            />
            {titleTouched && titleError ? (
              <span className="edit-group-error" role="alert">{titleError}</span>
            ) : null}
          </label>

          <div className="edit-group-field">
            <span className="edit-group-field-label">{t('groupAvatarInputD')}</span>
            <div className="edit-group-file-picker">
              <div className="edit-group-avatar-preview">
                {displayAvatarSrc ? (
                  <img alt={trimmedTitle || 'Group avatar'} src={displayAvatarSrc} />
                ) : groupAvatar ? (
                  <Check size={20} color="var(--primary)" />
                ) : (
                  <ImagePlus size={20} />
                )}
              </div>

              <div className="edit-group-file-controls">
                <input
                  ref={fileInputRef}
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  hidden
                  onChange={handleAvatarChange}
                  type="file"
                />
                <div className="edit-group-file-actions">
                  <button
                    className="edit-group-choose-btn"
                    onClick={() => fileInputRef.current?.click()}
                    type="button"
                  >
                    <Upload size={14} />
                    <span>{t('chooseAvatarFileBtn', { defaultValue: 'Chọn ảnh' })}</span>
                  </button>
                  <span className="edit-group-file-name" title={groupAvatar?.name || undefined}>
                    {groupAvatar
                      ? groupAvatar.name
                      : t('noAvatarFileSelected', { defaultValue: 'Chưa chọn tệp nào' })}
                  </span>
                  {groupAvatar && onClearAvatar ? (
                    <button
                      aria-label={t('clearAvatarFileBtn', { defaultValue: 'Bỏ chọn ảnh' })}
                      className="edit-group-clear-file-btn"
                      onClick={() => {
                        if (fileInputRef.current) fileInputRef.current.value = ''
                        onClearAvatar()
                      }}
                      title={t('clearAvatarFileBtn', { defaultValue: 'Bỏ chọn ảnh' })}
                      type="button"
                    >
                      <X size={14} />
                    </button>
                  ) : null}
                </div>
                <small className="edit-group-file-hint">
                  {t('groupAvatarHint', { defaultValue: 'JPG, PNG, WEBP hoặc GIF (tối đa 5MB)' })}
                </small>
              </div>
            </div>
            {avatarError ? (
              <span className="edit-group-error" role="alert">{avatarError}</span>
            ) : null}
          </div>
        </div>

        <div className="edit-group-modal-footer">
          <button
            className="edit-group-cancel-btn"
            onClick={closeEditGroupModal}
            type="button"
          >
            <X size={15} />
            <span>{t('cancelBtn')}</span>
          </button>
          <button
            className="edit-group-submit-btn"
            data-modal-confirm="true"
            disabled={!canSave}
            type="submit"
          >
            <Save size={15} />
            <span>{t('saveChangesBtn')}</span>
          </button>
        </div>
      </form>
    </div>,
    document.body
  )
}
