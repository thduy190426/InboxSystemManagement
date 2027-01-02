import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Ban, MoreHorizontal, Save, Search, SearchX, Shield, ShieldCheck, Tag, Trash2, UserCog, Users, X } from 'lucide-react'
import { AvatarFallback } from '../../ui/AvatarFallback'
import { VerifiedBadge } from '../../ui/VerifiedBadge'
import type { ConversationMember } from '../../../types'
import { useFocusTrap } from '../../../hooks/ui/useFocusTrap'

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
  onRemoveMember: (userId: string, options?: { ban?: boolean; reason?: string }) => void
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

  const membersModalRef = useRef<HTMLDivElement | null>(null)
  useFocusTrap(membersModalRef, isMembersModalOpen && !isMembersModalClosing, {
    onEscape: () => {
      if (!busyAction) {
        closeMembersModal()
      }
    },
  })

  if (!isMembersModalOpen) return null

  const isGroupAdmin = currentUserRole === 'admin'
  const isGroupDeputy = currentUserRole === 'moderator' || (!isGroupOwner && !isGroupAdmin && Boolean(canManageGroup))

  return createPortal(
    <div className={isMembersModalClosing ? 'modal-backdrop is-exiting' : 'modal-backdrop'} role="presentation" style={{ zIndex: 100 }} onClick={closeMembersModal}>
      <div ref={membersModalRef} aria-modal="true" className="group-modal members-modal" role="dialog" onClick={(e) => e.stopPropagation()}>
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
          <button aria-label={t('closeModal')} className="icon-button" data-modal-close="true" onClick={closeMembersModal} type="button" title={t('closeModal')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '34px', height: '34px', borderRadius: '50%', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--subtle)' }}>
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
                placeholder={t('searchMemberPlaceholder', { defaultValue: 'Tìm thành viên theo tên, biệt danh' })}
                style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', color: 'var(--text)', fontSize: '14px' }}
              />
            </label>
          </div>
        ) : null}

        <div
          className={`group-member-stack members-modal-list${members.length === 0 ? ' is-empty' : ''}`}
          onScroll={() => {
            if (actionMenuMemberId) {
              setActionMenuMemberId(null)
            }
          }}
        >
          {members.length === 0 ? (
            <div className="members-modal-empty" role="status">
              <div className="members-modal-empty-icon" aria-hidden="true">
                <SearchX size={28} strokeWidth={1.7} />
              </div>
              <strong>
                {memberSearchQuery?.trim()
                  ? t('noMatchingMembersTitle', { defaultValue: 'Không tìm thấy thành viên phù hợp' })
                  : t('noGroupMembersTitle', { defaultValue: 'Chưa có thành viên nào' })}
              </strong>
              <span>
                {memberSearchQuery?.trim()
                  ? t('noMatchingMembersDesc', {
                      defaultValue: 'Hãy thử tìm bằng tên hoặc biệt danh khác.',
                    })
                  : t('noGroupMembersDesc', {
                      defaultValue: 'Nhóm hiện chưa có thành viên để hiển thị.',
                    })}
              </span>
            </div>
          ) : null}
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
                        aria-label={t('saveAliasTitle')}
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
                    <span className="member-name-meta">
                      <strong className="member-name-row">
                        <span title={member.nickname || member.fullName}>{member.nickname || member.fullName}</span>
                        <VerifiedBadge verified={member.isVerifiedBadge} size="xs" />
                      </strong>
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
                          <>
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
                            <button
                              className="detail-member-menu-item is-danger"
                              role="menuitem"
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => {
                                onRemoveMember(member.id, { ban: true })
                                setActionMenuMemberId(null)
                              }}
                            >
                              <Ban size={14} />
                              <span>{t('banMemberMenu', { defaultValue: 'Xóa & chặn khỏi nhóm' })}</span>
                            </button>
                          </>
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
