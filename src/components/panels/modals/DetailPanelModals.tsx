import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ImagePlus, Save, Search, Shield, ShieldCheck, Tag, Trash2, Upload, UserCog, UserPlus, Users, X, MoreHorizontal } from 'lucide-react'
import { AvatarFallback } from '../../ui/AvatarFallback'
import { ALLOWED_IMAGE_MIME_TYPES, PROFILE_LIMITS } from '../../../utils/profileValidation'
import type { ContactUser, Conversation, ConversationMember } from '../../../types'

export type MembersModalProps = {
  isMembersModalOpen: boolean
  isMembersModalClosing: boolean
  members: ConversationMember[]
  totalMembersCount?: number
  memberSearchQuery?: string
  setMemberSearchQuery?: (q: string) => void
  closeMembersModal: () => void
  t: any
  editingNicknameId: string | null
  handleMemberNicknameSubmit: (event: React.FormEvent<HTMLFormElement>, memberId: string) => void
  setEditingNicknameId: (id: string | null) => void
  memberNicknames: Record<string, string>
  setMemberNicknames: React.Dispatch<React.SetStateAction<Record<string, string>>>
  busyAction?: string
  handleClearMemberNickname: (id: string) => void
  getRoleLabel: (role: 'admin' | 'member' | 'moderator' | 'owner') => string
  actionMenuMemberId: string | null
  setActionMenuMemberId: React.Dispatch<React.SetStateAction<string | null>>
  isGroupOwner: boolean
  canManageGroup?: boolean
  currentUserId?: string
  currentUserRole?: ConversationMember['role']
  onUpdateMemberRole: (userId: string, role: 'admin' | 'moderator' | 'member') => void
  onTransferOwner: (userId: string) => void
  onRemoveMember: (userId: string) => void
}

export function MembersModal({
  isMembersModalOpen, isMembersModalClosing, members, totalMembersCount, memberSearchQuery = '', setMemberSearchQuery, closeMembersModal, t, editingNicknameId, handleMemberNicknameSubmit, setEditingNicknameId, memberNicknames, setMemberNicknames, busyAction, handleClearMemberNickname, getRoleLabel, actionMenuMemberId, setActionMenuMemberId, isGroupOwner, canManageGroup, currentUserId, currentUserRole, onUpdateMemberRole, onTransferOwner, onRemoveMember
}: MembersModalProps) {
  const activeMenuWrapRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!isMembersModalOpen) {
      setActionMenuMemberId(null)
    }
  }, [isMembersModalOpen, setActionMenuMemberId])

  useEffect(() => {
    if (!isMembersModalOpen || !actionMenuMemberId) {
      return
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (activeMenuWrapRef.current && !activeMenuWrapRef.current.contains(event.target as Node)) {
        setActionMenuMemberId(null)
      }
    }

    const handleFocusIn = (event: FocusEvent) => {
      if (activeMenuWrapRef.current && !activeMenuWrapRef.current.contains(event.target as Node)) {
        setActionMenuMemberId(null)
      }
    }

    const handleWindowBlur = () => {
      setActionMenuMemberId(null)
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setActionMenuMemberId(null)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('focusin', handleFocusIn, true)
    window.addEventListener('blur', handleWindowBlur)
    document.addEventListener('keydown', handleKeyDown, true)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      document.removeEventListener('focusin', handleFocusIn, true)
      window.removeEventListener('blur', handleWindowBlur)
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [isMembersModalOpen, actionMenuMemberId, setActionMenuMemberId])

  if (!isMembersModalOpen) return null

  const isGroupAdmin = currentUserRole === 'admin'
  const isGroupDeputy = currentUserRole === 'moderator' || (!isGroupOwner && !isGroupAdmin && Boolean(canManageGroup))

  return createPortal(
    <div className={isMembersModalClosing ? 'modal-backdrop is-exiting' : 'modal-backdrop'} role="presentation" style={{ zIndex: 100 }} onClick={closeMembersModal}>
      <div className="group-modal members-modal" onClick={(e) => e.stopPropagation()}>
        <div className="group-modal-header members-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '46px', height: '46px', borderRadius: '50%', background: 'var(--primary)', color: '#fff', flexShrink: 0 }}>
              <Users size={22} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '19px' }}>{t('groupMembersTitle')}</h2>
              <p style={{ margin: 0, marginTop: '4px', color: 'var(--muted)', fontSize: '14px' }}>{t('membersCount', { count: totalMembersCount ?? members.length })}</p>
            </div>
          </div>
          <button className="icon-button" onClick={closeMembersModal} type="button" title={t('closeModal')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '34px', height: '34px', borderRadius: '50%', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--subtle)' }}>
            <X size={18} />
          </button>
        </div>

        {setMemberSearchQuery ? (
          <div className="members-modal-search-wrap">
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 14px', borderRadius: '12px', border: '1px solid var(--line)', background: 'var(--surface-soft)' }}>
              <Search size={16} color="var(--muted)" />
              <input
                type="search"
                value={memberSearchQuery}
                onChange={(e) => setMemberSearchQuery(e.target.value)}
                placeholder={t('searchMemberPlaceholder', { defaultValue: 'Tìm thành viên theo tên, biệt danh...' })}
                style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', color: 'var(--text)', fontSize: '14px' }}
              />
            </label>
          </div>
        ) : null}

        <div
          className="group-member-stack members-modal-list"
          onScroll={() => {
            if (actionMenuMemberId) {
              setActionMenuMemberId(null)
            }
          }}
        >
          {members.map((member) => {
            const isSelf = member.id === currentUserId
            const canEditNickname = isSelf || Boolean(canManageGroup)
            const canManageRolesForMember = !isSelf && member.role !== 'owner' && (isGroupOwner || isGroupAdmin)
            const canRemoveThisMember =
              !isSelf &&
              member.role !== 'owner' &&
              (isGroupOwner ||
                (isGroupAdmin && (member.role === 'member' || member.role === 'moderator')) ||
                (isGroupDeputy && member.role === 'member'))
            const hasAnyMenuAction = canEditNickname || canManageRolesForMember || canRemoveThisMember
            const isMenuOpen = actionMenuMemberId === member.id && hasAnyMenuAction

            return (
              <div className="group-detail-member members-modal-row" key={member.id}>
                <AvatarFallback name={member.fullName} src={member.avatarUrl} />
                <div className="group-member-body">
                  {editingNicknameId === member.id ? (
                    <form
                      className="member-nickname-form"
                      onSubmit={(event) => {
                        handleMemberNicknameSubmit(event, member.id);
                        setEditingNicknameId(null);
                      }}
                      style={{ display: 'flex', gap: '4px', width: '100%', alignItems: 'center' }}
                    >
                      <input
                        aria-label={t('memberAliasAria', { name: member.fullName })}
                        maxLength={80}
                        onChange={(event) =>
                          setMemberNicknames((current) => ({
                            ...current,
                            [member.id]: event.target.value,
                          }))
                        }
                        placeholder={t('aliasInputPlaceholder')}
                        value={memberNicknames[member.id] || ''}
                        style={{ flex: 1, minWidth: 0, padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--line-strong)', outline: 'none' }}
                        autoFocus
                      />
                      <button
                        disabled={Boolean(busyAction) || !memberNicknames[member.id]?.trim() || memberNicknames[member.id]?.trim() === (member.nickname || '')}
                        title={t('saveAliasTitle')}
                        type="submit"
                        style={{ display: 'grid', placeItems: 'center', width: '30px', height: '30px', background: 'var(--primary)', color: '#fff', borderRadius: '6px', cursor: 'pointer', border: 'none' }}
                      >
                        <Save size={14} />
                      </button>
                      <button
                        disabled={Boolean(busyAction) || !memberNicknames[member.id]?.trim()}
                        onClick={() => {
                          handleClearMemberNickname(member.id);
                          setEditingNicknameId(null);
                        }}
                        title={t('removeAliasBtn')}
                        type="button"
                        style={{ display: 'grid', placeItems: 'center', width: '30px', height: '30px', background: 'var(--surface-soft)', color: '#ef4444', borderRadius: '6px', cursor: 'pointer', border: '1px solid var(--line)' }}
                      >
                        <X size={14} />
                      </button>
                      <button
                        onClick={() => setEditingNicknameId(null)}
                        title={t('cancelBtn')}
                        type="button"
                        style={{ display: 'grid', placeItems: 'center', width: '30px', height: '30px', background: 'var(--surface-soft)', color: 'var(--muted)', borderRadius: '6px', cursor: 'pointer', border: '1px solid var(--line)' }}
                      >
                        <X size={14} />
                      </button>
                    </form>
                  ) : (
                    <span>
                      <strong>{member.nickname || member.fullName}</strong>
                      <small className="members-modal-meta">
                        {member.nickname ? <span>{member.fullName} · </span> : null}
                        <span className={`members-modal-role is-${member.role}`}>{getRoleLabel(member.role)}</span>
                      </small>
                    </span>
                  )}
                </div>

                {editingNicknameId !== member.id && hasAnyMenuAction ? (
                  <div
                    ref={isMenuOpen ? activeMenuWrapRef : null}
                    className="member-action-menu-wrap"
                    onBlur={(event) => {
                      const nextFocused = event.relatedTarget as Node | null
                      if (isMenuOpen && nextFocused && !event.currentTarget.contains(nextFocused)) {
                        setActionMenuMemberId(null)
                      }
                    }}
                  >
                    <button
                      aria-expanded={isMenuOpen}
                      aria-haspopup="menu"
                      className={`member-action-trigger ${isMenuOpen ? 'is-active' : ''}`}
                      onClick={() => setActionMenuMemberId((prev) => (prev === member.id ? null : member.id))}
                      title={t('actionsTitle')}
                      type="button"
                    >
                      <MoreHorizontal size={18} />
                    </button>

                    {isMenuOpen ? (
                      <div className="member-action-menu" role="menu">
                        {canEditNickname ? (
                          <button
                            className="detail-member-menu-item"
                            role="menuitem"
                            type="button"
                            onClick={() => {
                              setEditingNicknameId(member.id)
                              setActionMenuMemberId(null)
                            }}
                          >
                            <Tag size={14} />
                            <span>{t('changeAliasMenu')}</span>
                          </button>
                        ) : null}

                        {canManageRolesForMember ? (
                          <>
                            {isGroupOwner ? (
                              <>
                                {member.role === 'admin' ? (
                                  <button
                                    className="detail-member-menu-item"
                                    role="menuitem"
                                    type="button"
                                    disabled={Boolean(busyAction)}
                                    onClick={() => {
                                      onUpdateMemberRole(member.id, 'member')
                                      setActionMenuMemberId(null)
                                    }}
                                  >
                                    <Shield size={14} />
                                    <span>{t('demoteAdminMenu')}</span>
                                  </button>
                                ) : (
                                  <button
                                    className="detail-member-menu-item"
                                    role="menuitem"
                                    type="button"
                                    disabled={Boolean(busyAction)}
                                    onClick={() => {
                                      onUpdateMemberRole(member.id, 'admin')
                                      setActionMenuMemberId(null)
                                    }}
                                  >
                                    <ShieldCheck size={14} />
                                    <span>{t('promoteAdminMenu')}</span>
                                  </button>
                                )}

                                {member.role === 'moderator' ? (
                                  <button
                                    className="detail-member-menu-item"
                                    role="menuitem"
                                    type="button"
                                    disabled={Boolean(busyAction)}
                                    onClick={() => {
                                      onUpdateMemberRole(member.id, 'member')
                                      setActionMenuMemberId(null)
                                    }}
                                  >
                                    <Shield size={14} />
                                    <span>{t('demoteModeratorMenu')}</span>
                                  </button>
                                ) : (
                                  <button
                                    className="detail-member-menu-item"
                                    role="menuitem"
                                    type="button"
                                    disabled={Boolean(busyAction)}
                                    onClick={() => {
                                      onUpdateMemberRole(member.id, 'moderator')
                                      setActionMenuMemberId(null)
                                    }}
                                  >
                                    <ShieldCheck size={14} />
                                    <span>{t('promoteModeratorMenu')}</span>
                                  </button>
                                )}

                                <button
                                  className="detail-member-menu-item"
                                  role="menuitem"
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() => {
                                    onTransferOwner(member.id)
                                    setActionMenuMemberId(null)
                                  }}
                                >
                                  <UserCog size={14} />
                                  <span>{t('transferOwnerMenu')}</span>
                                </button>
                              </>
                            ) : isGroupAdmin ? (
                              member.role === 'moderator' ? (
                                <button
                                  className="detail-member-menu-item"
                                  role="menuitem"
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() => {
                                    onUpdateMemberRole(member.id, 'member')
                                    setActionMenuMemberId(null)
                                  }}
                                >
                                  <Shield size={14} />
                                  <span>{t('demoteModeratorMenu')}</span>
                                </button>
                              ) : (
                                <button
                                  className="detail-member-menu-item"
                                  role="menuitem"
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() => {
                                    onUpdateMemberRole(member.id, 'moderator')
                                    setActionMenuMemberId(null)
                                  }}
                                >
                                  <ShieldCheck size={14} />
                                  <span>{t('promoteModeratorMenu')}</span>
                                </button>
                              )
                            ) : null}
                          </>
                        ) : null}

                        {(canEditNickname || canManageRolesForMember) && canRemoveThisMember ? (
                          <div className="member-action-menu-divider" />
                        ) : null}

                        {canRemoveThisMember ? (
                          <button
                            className="detail-member-menu-item is-danger"
                            role="menuitem"
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() => {
                              onRemoveMember(member.id)
                              setActionMenuMemberId(null)
                            }}
                          >
                            <Trash2 size={14} />
                            <span>{t('removeMemberMenu')}</span>
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      </div>
    </div>,
    document.body
  )
}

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
  const [titleTouched, setTitleTouched] = useState(false)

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
    ? t('groupNameRequired', { defaultValue: 'Vui lòng nhập tên nhóm!' })
    : trimmedTitle.length < GROUP_NAME_MIN
      ? t('groupNameMinLen', { defaultValue: 'Tên nhóm phải có ít nhất 2 ký tự!' })
      : trimmedTitle.length > GROUP_NAME_MAX
        ? t('groupNameMaxLen', { defaultValue: 'Tên nhóm tối đa 60 ký tự!' })
        : ''

  let avatarError = ''
  if (groupAvatar) {
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(groupAvatar.type)) {
      avatarError = t('groupAvatarInvalidType', {
        defaultValue: 'Chỉ hỗ trợ ảnh JPG, PNG, WEBP hoặc GIF!',
      })
    } else if (groupAvatar.size > PROFILE_LIMITS.MAX_AVATAR_SIZE) {
      avatarError = t('groupAvatarTooLarge', {
        defaultValue: 'Dung lượng ảnh đại diện không được vượt quá 5MB!',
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
        className="group-modal edit-group-modal"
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

export type AddMemberModalProps = {
  isAddMemberModalOpen: boolean
  isAddMemberModalClosing: boolean
  t: any
  closeAddMemberModal: () => void
  setSelectedFriendId: (id: string) => void
  selectedFriendId: string
  selectedFriendIds?: string[]
  toggleSelectFriendId?: (id: string) => void
  addMemberQuery?: string
  setAddMemberQuery?: (q: string) => void
  addableFriends: ContactUser[]
  busyAction?: string
  handleAddMember: () => void
}

export function AddMemberModal({
  isAddMemberModalOpen, isAddMemberModalClosing, t, closeAddMemberModal, setSelectedFriendId, selectedFriendId, selectedFriendIds = [], toggleSelectFriendId, addMemberQuery = '', setAddMemberQuery, addableFriends, busyAction, handleAddMember
}: AddMemberModalProps) {
  if (!isAddMemberModalOpen) return null

  const selectedCount = selectedFriendIds.length || (selectedFriendId ? 1 : 0)

  return createPortal(
    <div className={isAddMemberModalClosing ? 'modal-backdrop is-exiting' : 'modal-backdrop'} role="presentation" style={{ zIndex: 100 }} onClick={closeAddMemberModal}>
      <div className="group-modal" role="dialog" aria-modal="true" style={{ maxWidth: '420px', width: '100%' }} onClick={(e) => e.stopPropagation()}>
        <div className="group-modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '24px 24px 16px', borderBottom: '1px solid var(--line)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '44px', height: '44px', borderRadius: '50%', background: 'var(--primary)', color: '#fff' }}>
              <UserPlus size={22} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '18px' }}>{t('addMemberTitle')}</h2>
              <p style={{ margin: 0, marginTop: '4px', color: 'var(--muted)', fontSize: '14px' }}>{t('addMemberDesc')}</p>
            </div>
          </div>
          <button className="icon-button" onClick={closeAddMemberModal} type="button" title={t('closeModal')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '32px', height: '32px', borderRadius: '50%', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--subtle)' }}>
            <X size={18} />
          </button>
        </div>
        
        <div style={{ padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {setAddMemberQuery ? (
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px', borderRadius: '10px', border: '1px solid var(--line)', background: 'var(--surface-soft)' }}>
              <Search size={15} color="var(--muted)" />
              <input
                type="search"
                value={addMemberQuery}
                onChange={(e) => setAddMemberQuery(e.target.value)}
                placeholder={t('searchFriendPlaceholder', { defaultValue: 'Tìm bạn bè để thêm vào nhóm...' })}
                style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', color: 'var(--text)', fontSize: '13px' }}
              />
            </label>
          ) : null}

          <div style={{ maxHeight: '280px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {addableFriends.map((friend) => {
              const isChecked = selectedFriendIds.includes(friend.id) || selectedFriendId === friend.id
              return (
                <button
                  key={friend.id}
                  type="button"
                  onClick={() => {
                    if (toggleSelectFriendId) {
                      toggleSelectFriendId(friend.id)
                    } else {
                      setSelectedFriendId(friend.id)
                    }
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '8px 10px',
                    borderRadius: '10px',
                    border: isChecked ? '1.5px solid var(--primary)' : '1px solid var(--line)',
                    background: isChecked ? 'var(--primary-soft)' : 'var(--surface-soft)',
                    color: 'var(--text)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    width: '100%',
                  }}
                >
                  <AvatarFallback name={friend.fullName} src={friend.avatarUrl} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: '14px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {friend.fullName}
                    </strong>
                    <small style={{ color: 'var(--muted)', fontSize: '12px' }}>
                      {friend.handle ? `@${friend.handle}` : friend.email}
                    </small>
                  </div>
                  <span style={{
                    width: '20px',
                    height: '20px',
                    borderRadius: '6px',
                    border: isChecked ? 'none' : '1.5px solid var(--muted)',
                    background: isChecked ? 'var(--primary)' : 'transparent',
                    color: '#fff',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}>
                    {isChecked ? <Check size={13} /> : null}
                  </span>
                </button>
              )
            })}
            {addableFriends.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '24px 8px', color: 'var(--muted)', fontSize: '13px' }}>
                {t('noAddableFriends', { defaultValue: 'Không có bạn bè phù hợp để thêm.' })}
              </div>
            ) : null}
          </div>
        </div>

        <div style={{ padding: '16px 24px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end', gap: '12px', background: 'var(--surface-soft)', borderBottomLeftRadius: '12px', borderBottomRightRadius: '12px' }}>
          <button
            onClick={closeAddMemberModal}
            type="button"
            style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 16px', borderRadius: '6px', border: '1px solid var(--line)', background: 'var(--surface)', cursor: 'pointer', fontWeight: 600, color: 'var(--text)' }}
          >
            <X size={16} /> {t('cancelBtn')}
          </button>
          <button
            disabled={Boolean(busyAction) || selectedCount === 0}
            onClick={handleAddMember}
            type="button"
            style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 16px', borderRadius: '6px', border: 'none', background: 'var(--primary)', color: '#fff', cursor: 'pointer', fontWeight: 600, opacity: selectedCount === 0 ? 0.55 : 1 }}
          >
            <Check size={16} /> {selectedCount > 1 ? `${t('addNowBtn')} (${selectedCount})` : t('addNowBtn')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

export type RestrictedModalProps = {
  isRestrictedModalOpen: boolean
  isRestrictedModalClosing: boolean
  t: any
  restrictedContacts?: ContactUser[]
  closeRestrictedModal: () => void
  activeConversation: Conversation
  onToggleRestricted?: (conversationId?: string) => void
}

export function RestrictedModal({
  isRestrictedModalOpen, isRestrictedModalClosing, t, restrictedContacts, closeRestrictedModal, activeConversation, onToggleRestricted
}: RestrictedModalProps) {
  useEffect(() => {
    if (!isRestrictedModalOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeRestrictedModal()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isRestrictedModalOpen, closeRestrictedModal])

  if (!isRestrictedModalOpen) return null

  return createPortal(
    <div
      className={isRestrictedModalClosing ? 'modal-backdrop is-exiting' : 'modal-backdrop'}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          closeRestrictedModal()
        }
      }}
      role="presentation"
      style={{ zIndex: 100 }}
    >
      <section
        aria-labelledby="restricted-modal-title"
        aria-modal="true"
        className="group-modal"
        role="dialog"
        style={{ maxWidth: '440px', width: '100%' }}
      >
        <div className="group-modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '24px 24px 16px', borderBottom: '1px solid var(--line)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '44px', height: '44px', borderRadius: '50%', background: 'var(--surface-soft)', color: 'var(--text)' }}>
              <Shield size={22} />
            </div>
            <div>
              <h2 id="restricted-modal-title" style={{ margin: 0, fontSize: '18px' }}>{t('restrictedAccTitle')}</h2>
              <p style={{ margin: 0, marginTop: '4px', color: 'var(--muted)', fontSize: '14px' }}>{t('restrictedAccCount', { count: (restrictedContacts || []).length })}</p>
            </div>
          </div>
          <button
            aria-label={t('closeModal')}
            className="icon-button"
            onClick={closeRestrictedModal}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '32px', height: '32px', borderRadius: '50%', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--subtle)' }}
            title={t('closeModal')}
            type="button"
          >
            <X size={18} />
          </button>
        </div>
        
        <div className="group-member-stack" style={{ padding: '16px 24px 24px', maxHeight: '65vh', overflowY: 'auto' }}>
          <p style={{ fontSize: '13px', color: 'var(--subtle)', marginBottom: '16px', lineHeight: 1.5 }}>
            {t('restrictedAccDesc')}
          </p>
          {(restrictedContacts || []).map((contact) => (
            <div className="group-detail-member" key={contact.id} style={{ position: 'relative' }}>
              <AvatarFallback name={contact.fullName} src={contact.avatarUrl} />
              <div className="group-member-body">
                <span>
                  <strong>{contact.fullName}</strong>
                </span>
              </div>
              <button
                type="button"
                className="primary-button outline"
                style={{ padding: '4px 12px', fontSize: '13px' }}
                onClick={() => {
                  if (activeConversation.contactId === contact.contactId || activeConversation.id === contact.id) {
                    onToggleRestricted?.(activeConversation.id)
                  } else {
                    onToggleRestricted?.(contact.contactId || contact.id)
                  }
                }}
              >
                {t('unrestrictBtn')}
              </button>
            </div>
          ))}
          {(restrictedContacts || []).length === 0 && (
            <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--subtle)' }}>
              {t('noRestrictedAcc')}
            </div>
          )}
        </div>
      </section>
    </div>,
    document.body
  )
}
