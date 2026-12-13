
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { Theme } from 'emoji-picker-react'
import { useTheme } from '../providers/ThemeProvider'

const EmojiPicker = lazy(() => import('emoji-picker-react'))
import {
  Archive,
  Bell,
  BellOff,
  Check,
  Copy,
  FileText,
  Image,
  ImagePlus,
  Lock,
  LogOut,
  Pin,
  PinOff,
  MoreHorizontal,
  RefreshCw,
  Save,
  Shield,
  ShieldCheck,
  Smile,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
  Tag,
  Settings2,
  FolderOpen,
  EyeOff,
  Users,
  Link2,
  Palette,
  Clock,
  Phone,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Video,
} from 'lucide-react'
import type { CallHistoryItem, CallType, ContactUser, Conversation, ConversationMember, GroupJoinRequest, Message } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { OnlineDurationBadge } from '../ui/OnlineDurationBadge'
import { SafetyNumberModal } from '../ui/SafetyNumberModal'
import { formatLocalizedCallDuration } from '../../utils/callFormatters'
import i18n from '../../i18n'

export type DetailPanelProps = {
  activeConversation: Conversation
  busyAction?: string
  callHistory?: CallHistoryItem[]
  hasActiveCall?: boolean
  onStartCall?: (type: CallType) => void
  currentUserId?: string
  currentUserNumericId?: number
  friends: ContactUser[]
  groupInviteToken?: string
  isOpen: boolean
  joinRequests?: GroupJoinRequest[]
  members: ConversationMember[]
  pinnedMessages: Message[]
  restrictedContacts?: ContactUser[]
  onAddMember: (userId: string) => Promise<void> | void
  onArchive: () => void
  onCopyGroupInviteLink: () => Promise<void> | void
  onDisbandGroup: () => Promise<void> | void
  onLeaveGroup: () => Promise<void> | void
  onRemoveMember: (userId: string) => Promise<void> | void
  onOpenPinnedMessage: (messageId: string) => void
  onResetGroupInviteLink: () => Promise<void> | void
  onReviewGroupJoinRequest: (requestId: string, action: 'approve' | 'decline') => Promise<void> | void
  onToggleBlocked: () => void
  onToggleRestricted?: (conversationId?: string) => void
  onToggleMuted: (mutedUntil?: string | null) => void
  onTogglePinned: () => void
  onTransferOwner: (userId: string) => Promise<void> | void
  onUpdateContactNickname: (nickname: string) => Promise<void> | void
  onUpdateGroup: (payload: { title?: string; avatar?: File | null }) => Promise<void> | void
  onUpdateBackground?: (payload: { backgroundImage?: File | null; removeBackground?: boolean }) => Promise<void> | void
  onUpdateThemeColor?: (themeColor: string | null) => Promise<void> | void
  onUpdateGroupSettings?: (settings: { requireJoinApproval?: boolean; onlyAdminsCanSend?: boolean }) => Promise<void> | void
  onUpdateMemberNickname: (userId: string, nickname: string) => Promise<void> | void
  onUpdateMemberRole: (userId: string, role: 'admin' | 'moderator' | 'member') => Promise<void> | void
  onUpdateQuickEmoji?: (emoji: string) => Promise<void> | void
  onStartSecretChat?: (user: Pick<ContactUser, 'id' | 'fullName' | 'friendshipStatus' | 'contactId'>) => Promise<boolean | void> | void
  onResetE2eeSession?: (peerNumericId?: string | number) => Promise<void> | void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
  onClose?: () => void
}


import { MembersModal, EditGroupModal, AddMemberModal, RestrictedModal } from './modals/DetailPanelModals'
import { useDetailPanelController } from '../../hooks/chat/useDetailPanelController'

const THEME_COLOR_SWATCHES: { label: string; value: string | null }[] = [
  { label: 'Default', value: null },
  { label: 'Ocean', value: '#2563eb' },
  { label: 'Violet', value: '#7c3aed' },
  { label: 'Berry', value: '#db2777' },
  { label: 'Sunset', value: '#ea580c' },
  { label: 'Emerald', value: '#059669' },
  { label: 'Cyan', value: '#0891b2' },
  { label: 'Crimson', value: '#dc2626' },
]

export function DetailPanel(props: DetailPanelProps) {
  const {
    addMemberQuery,
    setAddMemberQuery,
    filteredAddableFriends,
    filteredMembers,
    isLoadingLinks,
    isMuteMenuOpen,
    setIsMuteMenuOpen,
    memberSearchQuery,
    setMemberSearchQuery,
    selectedFriendIds,
    toggleSelectFriendId,
    MEMBER_PREVIEW_COUNT,
    actionMenuMemberId,
    attachmentTab,
    canManageGroup,
    closeAddMemberModal,
    closeEditGroupModal,
    closeMembersModal,
    closeRestrictedModal,
    currentMemberRole,
    currentTabAttachments,
    directNickname,
    editingNicknameId,
    fileAttachments,
    getConversationRoleLabel,
    getPinnedMessageAuthor,
    getPinnedMessageText,
    getRoleLabel,
    groupAvatar,
    groupTitle,
    handleAddMember,
    handleAvatarChange,
    handleClearMemberNickname,
    handleDirectNicknameSubmit,
    handleGroupSubmit,
    handleMemberNicknameSubmit,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    imageAttachments,
    isAddMemberModalClosing,
    isAddMemberModalOpen,
    isEditGroupModalClosing,
    isEditGroupModalOpen,
    isEmojiPickerOpen,
    isGroup,
    isGroupOwner,
    isMembersModalClosing,
    isMembersModalOpen,
    isRestrictedModalClosing,
    isRestrictedModalOpen,
    isSwiping,
    linkAttachments,
    memberNicknames,
    openAddMemberModal,
    openEditGroupModal,
    openMembersModal,
    openRestrictedModal,
    panelRef,
    selectedFriendId,
    setActionMenuMemberId,
    setAttachmentTab,
    setDirectNickname,
    setEditingNicknameId,
    setGroupAvatar,
    setGroupTitle,
    setIsEmojiPickerOpen,
    setMemberNicknames,
    setSelectedFriendId,
    swipeStyle,
    t,
    validAttachments
  } = useDetailPanelController(props)

  const { theme: appTheme } = useTheme()
  const [isSafetyNumberModalOpen, setIsSafetyNumberModalOpen] = useState(false)
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false)
  const actionsRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isMuteMenuOpen && !isMoreMenuOpen) return undefined
    const handlePointerDown = (event: MouseEvent) => {
      if (actionsRef.current && !actionsRef.current.contains(event.target as Node)) {
        setIsMuteMenuOpen(false)
        setIsMoreMenuOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMuteMenuOpen(false)
        setIsMoreMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isMuteMenuOpen, isMoreMenuOpen, setIsMuteMenuOpen])
  const {
    activeConversation, busyAction, callHistory = [], hasActiveCall = false, onStartCall, currentUserId, currentUserNumericId, groupInviteToken, isOpen, joinRequests, members, pinnedMessages, restrictedContacts, onArchive, onClose, onCopyGroupInviteLink, onDisbandGroup, onLeaveGroup, onRemoveMember, onOpenPinnedMessage, onResetGroupInviteLink, onReviewGroupJoinRequest, onToggleBlocked, onToggleRestricted, onToggleMuted, onTogglePinned, onTransferOwner, onUpdateContactNickname, onUpdateBackground, onUpdateThemeColor, onUpdateGroupSettings, onUpdateMemberRole, onUpdateQuickEmoji, onStartSecretChat, onResetE2eeSession, pushToast
  } = props
  const localMember = members.find((member) => String(member.id) === String(currentUserId))
  const remoteMember = members.find((member) => String(member.id) !== String(currentUserId))
  const localNumericUserId = currentUserNumericId ?? localMember?.userId
  const remoteNumericUserId = activeConversation.userId || remoteMember?.userId
  const canCallInDetail =
    !activeConversation.blocked &&
    !activeConversation.restricted &&
    activeConversation.messageRequestStatus !== 'pending' &&
    !hasActiveCall
  const isEnglishLocale = (i18n.resolvedLanguage || i18n.language || 'vi').toLowerCase().startsWith('en')

  const muteDurations = [
    { label: t('mute15m', { defaultValue: '15 phút' }), ms: 15 * 60 * 1000 },
    { label: t('mute1h', { defaultValue: '1 giờ' }), ms: 60 * 60 * 1000 },
    { label: t('mute8h', { defaultValue: '8 giờ' }), ms: 8 * 60 * 60 * 1000 },
    { label: t('mute24h', { defaultValue: '24 giờ' }), ms: 24 * 60 * 60 * 1000 },
    { label: t('muteForever', { defaultValue: 'Cho đến khi bật lại' }), ms: null },
  ]

  return (
    <aside
      ref={panelRef}
      className={[
        'detail-panel',
        isOpen ? 'is-open' : '',
        isSwiping ? 'is-dragging' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-hidden={!isOpen}
      aria-label={t('detailHeader')}
      style={swipeStyle}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      {onClose && isOpen ? (
        <div
          className="detail-drag-edge"
          aria-hidden="true"
          title={t('closeBtn', { defaultValue: 'Đóng' })}
        >
          <span className="detail-drag-pill" />
        </div>
      ) : null}
      <div className="detail-header">
        <span className="detail-header-title">{t('detailHeader')}</span>
        {onClose ? (
          <button
            className="icon-button detail-close"
            onClick={onClose}
            aria-label={t('closeBtn', { defaultValue: 'Đóng' })}
            title={t('closeBtn', { defaultValue: 'Đóng' })}
            type="button"
          >
            <X size={18} />
          </button>
        ) : null}
      </div>
      <div className="detail-scroll-body">
        <div className="profile-block">
        <span className="profile-avatar-shell">
          <AvatarFallback name={activeConversation.name} src={activeConversation.avatar} />
          <OnlineDurationBadge
            onlineSince={activeConversation.onlineSince}
            presence={activeConversation.presence}
          />
        </span>
        <h2>{activeConversation.name}</h2>
        {activeConversation.type !== 'group' && activeConversation.type !== 'support' ? (
          <span
            className={`profile-header-role-badge pp-role-badge--${(activeConversation.userRole || 'user').toLowerCase()}`}
            style={{ marginTop: '6px' }}
          >
            <Shield size={11} />
            <span>{(activeConversation.userRole || 'user').toUpperCase()}</span>
          </span>
        ) : (
          <p>{getConversationRoleLabel(activeConversation.role)}</p>
        )}
      </div>

      <div className="detail-actions" ref={actionsRef}>
        {onStartCall ? (
          <>
            {!isGroup && (
              <button
                className="detail-action-btn"
                disabled={Boolean(busyAction) || !canCallInDetail}
                onClick={() => onStartCall('audio')}
                type="button"
                title={t('callAudioBtn')}
              >
                <span className="detail-action-icon">
                  <Phone size={18} />
                </span>
                <span className="detail-action-label">{t('callAudioBtn')}</span>
              </button>
            )}
            <button
              className="detail-action-btn"
              disabled={Boolean(busyAction) || !canCallInDetail}
              onClick={() => onStartCall('video')}
              type="button"
              title={t('callVideoBtn')}
            >
              <span className="detail-action-icon">
                <Video size={18} />
              </span>
              <span className="detail-action-label">{t('callVideoBtn')}</span>
            </button>
          </>
        ) : (
          <button
            className={`detail-action-btn${activeConversation.pinned ? ' is-active' : ''}`}
            disabled={Boolean(busyAction)}
            onClick={onTogglePinned}
            type="button"
            title={activeConversation.pinned ? t('unpinBtn') : t('pinBtn')}
          >
            <span className="detail-action-icon">
              {activeConversation.pinned ? <PinOff size={18} /> : <Pin size={18} />}
            </span>
            <span className="detail-action-label">
              {activeConversation.pinned ? t('unpinBtn') : t('pinBtn')}
            </span>
          </button>
        )}

        <div className="detail-action-slot">
          <button
            aria-expanded={isMuteMenuOpen && !activeConversation.muted}
            aria-haspopup={!activeConversation.muted ? 'menu' : undefined}
            className={`detail-action-btn${activeConversation.muted ? ' is-active' : ''}`}
            disabled={Boolean(busyAction)}
            onClick={() => {
              setIsMoreMenuOpen(false)
              if (activeConversation.muted) {
                onToggleMuted()
                setIsMuteMenuOpen(false)
              } else {
                setIsMuteMenuOpen((prev) => !prev)
              }
            }}
            type="button"
            title={activeConversation.muted ? t('unmuteBtn') : t('muteBtn')}
          >
            <span className="detail-action-icon">
              {activeConversation.muted ? <BellOff size={18} /> : <Bell size={18} />}
            </span>
            <span className="detail-action-label">
              {activeConversation.muted ? t('mutedBtn') : t('muteBtn')}
            </span>
          </button>
          {isMuteMenuOpen && !activeConversation.muted ? (
            <div className="detail-mute-popover" role="menu">
              <div className="detail-mute-popover-title">
                <Clock size={13} />
                <span>{t('muteDurationTitle', { defaultValue: 'Tắt thông báo trong' })}</span>
              </div>
              {muteDurations.map((opt) => (
                <button
                  key={opt.label}
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    const until = opt.ms ? new Date(Date.now() + opt.ms).toISOString() : null
                    onToggleMuted(until)
                    setIsMuteMenuOpen(false)
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="detail-action-slot">
          <button
            aria-expanded={isMoreMenuOpen}
            aria-haspopup="menu"
            className={`detail-action-btn${isMoreMenuOpen ? ' is-active' : ''}`}
            disabled={Boolean(busyAction)}
            onClick={() => {
              setIsMuteMenuOpen(false)
              setIsMoreMenuOpen((prev) => !prev)
            }}
            type="button"
            title={t('moreBtn', { defaultValue: 'Thêm' })}
          >
            <span className="detail-action-icon">
              <MoreHorizontal size={18} />
            </span>
            <span className="detail-action-label">{t('moreBtn', { defaultValue: 'Thêm' })}</span>
          </button>

          {isMoreMenuOpen ? (
            <div className="detail-more-menu" role="menu">
              {onStartCall ? (
                <button
                  className={`detail-more-item${activeConversation.pinned ? ' is-active' : ''}`}
                  disabled={Boolean(busyAction)}
                  onClick={() => {
                    setIsMoreMenuOpen(false)
                    onTogglePinned()
                  }}
                  role="menuitem"
                  type="button"
                >
                  {activeConversation.pinned ? <PinOff size={15} /> : <Pin size={15} />}
                  <span>{activeConversation.pinned ? t('unpinBtn') : t('pinBtn')}</span>
                </button>
              ) : null}

              <button
                className="detail-more-item"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  setIsMoreMenuOpen(false)
                  onArchive()
                }}
                role="menuitem"
                type="button"
              >
                <Archive size={15} />
                <span>{t('archiveBtn')}</span>
              </button>

              {(activeConversation.type === 'direct' || activeConversation.type === 'secret') && activeConversation.contactId ? (
                <>
                  <button
                    className={`detail-more-item${activeConversation.restricted ? ' is-active' : ''}`}
                    disabled={Boolean(busyAction)}
                    onClick={() => {
                      setIsMoreMenuOpen(false)
                      onToggleRestricted?.()
                    }}
                    role="menuitem"
                    type="button"
                  >
                    <EyeOff size={15} />
                    <span>{activeConversation.restricted ? t('unrestrictActionBtn') : t('restrictBtn')}</span>
                  </button>

                  <button
                    className="detail-more-item"
                    disabled={Boolean(busyAction)}
                    onClick={() => {
                      setIsMoreMenuOpen(false)
                      openRestrictedModal()
                    }}
                    role="menuitem"
                    type="button"
                  >
                    <Shield size={15} />
                    <span>{t('restrictedListBtn')}</span>
                  </button>

                  <div className="detail-more-divider" role="separator" />

                  <button
                    className={`detail-more-item${activeConversation.blocked ? ' is-active' : ' is-danger'}`}
                    disabled={Boolean(busyAction)}
                    onClick={() => {
                      setIsMoreMenuOpen(false)
                      onToggleBlocked()
                    }}
                    role="menuitem"
                    type="button"
                  >
                    {activeConversation.blocked ? <UserCheck size={15} /> : <UserX size={15} />}
                    <span>{activeConversation.blocked ? t('unblockBtn') : t('blockBtn')}</span>
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {(activeConversation.type === 'direct' || activeConversation.type === 'secret') && activeConversation.contactId ? (
        <section className="detail-section nickname-section">
          <div className="detail-section-title">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Tag size={16} /> {t('aliasTitle')}
            </h3>
            <span>{t('privateLabel')}</span>
          </div>
          <form className="nickname-form" onSubmit={handleDirectNicknameSubmit}>
            <input
              aria-label={t('aliasTitle')}
              maxLength={80}
              onChange={(event) => setDirectNickname(event.target.value)}
              placeholder={t('aliasPlaceholder')}
              value={directNickname}
            />
            <button
              disabled={
                Boolean(busyAction) ||
                (!directNickname.trim() && !activeConversation.nickname) ||
                directNickname.trim() === (activeConversation.nickname || '')
              }
              title={t('saveAliasTitle')}
              type="submit"
            >
              <Save size={16} />
            </button>
            <button
              disabled={Boolean(busyAction) || (!directNickname.trim() && !activeConversation.nickname)}
              onClick={() => {
                setDirectNickname('')
                void onUpdateContactNickname('')
              }}
              title={t('removeAliasBtn')}
              type="button"
            >
              <X size={16} />
            </button>
          </form>
        </section>
      ) : null}

      {activeConversation.type === 'secret' ? (
        <section className="detail-section e2ee-security-section">
          <div className="detail-section-title">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <ShieldCheck size={16} /> {t('e2eeSecurityTitle', { defaultValue: 'Bảo mật đầu cuối (E2EE)' })}
            </h3>
            <span>Signal</span>
          </div>
          <p className="detail-e2ee-note">
            <Lock size={13} aria-hidden="true" />
            <span>
              {t('secretChatSubtitle', { defaultValue: 'Tin nhắn được mã hóa đầu cuối trên thiết bị của hai bạn.' })}
            </span>
          </p>
          <div className="detail-e2ee-actions">
            <button
              className="secondary-btn"
              disabled={!localNumericUserId || !remoteNumericUserId}
              onClick={() => setIsSafetyNumberModalOpen(true)}
              type="button"
            >
              <ShieldCheck size={15} />
              <span>{t('verifySafetyNumberBtn', { defaultValue: 'Xác minh mã an toàn' })}</span>
            </button>
            {onResetE2eeSession ? (
              <button
                className="secondary-btn"
                disabled={!remoteNumericUserId}
                onClick={() => void onResetE2eeSession(remoteNumericUserId)}
                type="button"
              >
                <RefreshCw size={15} />
                <span>{t('resetE2eeSessionBtn', { defaultValue: 'Làm mới phiên mã hóa' })}</span>
              </button>
            ) : null}
          </div>
        </section>
      ) : activeConversation.type === 'direct' && activeConversation.contactId && onStartSecretChat && !activeConversation.blocked ? (
        <section className="detail-section e2ee-security-section">
          <div className="detail-section-title">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Lock size={16} /> {t('e2eeSecurityTitle', { defaultValue: 'Bảo mật đầu cuối (E2EE)' })}
            </h3>
          </div>
          <div className="detail-e2ee-actions">
            <button
              className="secondary-btn"
              disabled={Boolean(busyAction)}
              onClick={() => {
                if (!activeConversation.contactId) return
                void onStartSecretChat({
                  id: activeConversation.contactId,
                  fullName: activeConversation.name,
                  friendshipStatus: activeConversation.friendshipStatus ?? 'none',
                  contactId: activeConversation.contactId,
                })
              }}
              type="button"
            >
              <Lock size={15} />
              <span>{t('secretChatStartBtn', { defaultValue: 'Bắt đầu trò chuyện bí mật' })}</span>
            </button>
          </div>
        </section>
      ) : null}

      {isGroup ? (
        <section className="detail-section group-management">
          <div className="detail-section-title">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Users size={16} /> {t('groupChatTitle')}
            </h3>
            <span>{t('membersCount', { count: members.length })}</span>
          </div>

          {canManageGroup ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
              <button
                onClick={openEditGroupModal}
                type="button"
                style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', background: 'var(--surface-soft)', border: '1px solid var(--line)', borderRadius: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}
              >
                <Settings2 size={16} color="var(--primary-strong)" /> {t('updateGroupInfoBtn')}
              </button>
              <button
                onClick={openAddMemberModal}
                type="button"
                style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', background: 'var(--surface-soft)', border: '1px solid var(--line)', borderRadius: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}
              >
                <UserPlus size={16} color="var(--primary-strong)" /> {t('addMemberTitle')}
              </button>
            </div>
          ) : null}

          {canManageGroup ? (
            <div className="group-advanced-management">
              <div className="detail-section-title">
                <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Settings2 size={16} /> {t('advancedAdminTitle')}
                </h3>
                <span>{t('requestsCount', { count: (joinRequests || []).length })}</span>
              </div>

              <div className="group-invite-row">
                <input
                  aria-label={t('groupInviteLinkLabel')}
                  readOnly
                  value={
                    groupInviteToken
                      ? `${window.location.origin}/chat?join=${groupInviteToken}`
                      : t('noNewLink')
                  }
                />
                <button
                  disabled={Boolean(busyAction)}
                  onClick={onCopyGroupInviteLink}
                  title={t('copyGroupLinkTitle')}
                  type="button"
                >
                  <Copy size={15} />
                </button>
                <button
                  disabled={Boolean(busyAction)}
                  onClick={onResetGroupInviteLink}
                  title={t('createNewLinkTitle')}
                  type="button"
                >
                  <ShieldCheck size={15} />
                </button>
              </div>

              {onUpdateGroupSettings ? (
                <div className="detail-group-toggles">
                  <label className="detail-group-toggle-row">
                    <span>{t('requireJoinApprovalLabel', { defaultValue: 'Phê duyệt thành viên mới' })}</span>
                    <div className="sp-toggle-switch">
                      <input
                        type="checkbox"
                        disabled={Boolean(busyAction)}
                        checked={activeConversation.requireJoinApproval !== false}
                        onChange={(e) => onUpdateGroupSettings({ requireJoinApproval: e.target.checked })}
                      />
                      <div className="sp-toggle-track">
                        <div className="sp-toggle-thumb" />
                      </div>
                    </div>
                  </label>
                  <label className="detail-group-toggle-row">
                    <span>{t('onlyAdminsCanSendLabel', { defaultValue: 'Chỉ Quản trị viên được nhắn tin' })}</span>
                    <div className="sp-toggle-switch">
                      <input
                        type="checkbox"
                        disabled={Boolean(busyAction)}
                        checked={Boolean(activeConversation.onlyAdminsCanSend)}
                        onChange={(e) => onUpdateGroupSettings({ onlyAdminsCanSend: e.target.checked })}
                      />
                      <div className="sp-toggle-track">
                        <div className="sp-toggle-thumb" />
                      </div>
                    </div>
                  </label>
                </div>
              ) : null}

              {(joinRequests || []).length > 0 ? (
                <div className="group-join-request-stack">
                  {(joinRequests || []).map((joinRequest) => (
                    <div className="group-join-request" key={joinRequest.id}>
                      <AvatarFallback
                        name={joinRequest.user.fullName}
                        src={joinRequest.user.avatarUrl}
                      />
                      <span>
                        <strong>{joinRequest.user.fullName}</strong>
                        <small>{joinRequest.user.email}</small>
                      </span>
                      <button
                        disabled={Boolean(busyAction)}
                        onClick={() => onReviewGroupJoinRequest(joinRequest.id, 'approve')}
                        title={t('approveTitle')}
                        type="button"
                      >
                        <Check size={14} />
                      </button>
                      <button
                        disabled={Boolean(busyAction)}
                        onClick={() => onReviewGroupJoinRequest(joinRequest.id, 'decline')}
                        title={t('declineTitle')}
                        type="button"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="group-member-stack">
            {members.slice(0, MEMBER_PREVIEW_COUNT).map((member) => (
              <div className="group-detail-member" key={member.id}>
                <AvatarFallback name={member.fullName} src={member.avatarUrl} />
                <div className="group-member-body">
                  <span>
                    <strong>{member.nickname || member.fullName}</strong>
                    <small>
                      {member.nickname
                        ? `${member.fullName} · ${getRoleLabel(member.role)}`
                        : getRoleLabel(member.role)}
                    </small>
                  </span>
                </div>
              </div>
            ))}
            <button
              className="group-member-toggle"
              onClick={openMembersModal}
              type="button"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '10px', background: 'var(--surface-soft)', border: '1px solid var(--line)', borderRadius: '8px', cursor: 'pointer', fontWeight: 600, color: 'var(--text)' }}
            >
              <Users size={16} color="var(--primary-strong)" />
              <span>{t('viewAllMembers', { count: members.length })}</span>
            </button>
          </div>
        </section>
      ) : null}

      {(!isGroup || canManageGroup) ? (
      <section className="detail-section background-section">
        <div className="detail-section-title">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <ImagePlus size={16} /> {t('customizeChatTitle')}
          </h3>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '0 16px', marginBottom: '16px' }}>
          <label
            style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', background: 'var(--surface-soft)', border: '1px solid var(--line)', borderRadius: '8px', cursor: Boolean(busyAction) ? 'not-allowed' : 'pointer', fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}
          >
            <ImagePlus size={16} color="var(--primary-strong)" /> {t('changeBackgroundBtn')}
            <input
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              disabled={Boolean(busyAction)}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file && onUpdateBackground) {
                  onUpdateBackground({ backgroundImage: file })
                  e.target.value = ''
                }
              }}
            />
          </label>
          <div style={{ position: 'relative' }}>
            <button
              disabled={Boolean(busyAction)}
              onClick={() => setIsEmojiPickerOpen(prev => !prev)}
              type="button"
              style={{ display: 'flex', width: '100%', justifyContent: 'flex-start', alignItems: 'center', gap: '8px', padding: '10px 14px', background: 'var(--surface-soft)', border: '1px solid var(--line)', borderRadius: '8px', cursor: Boolean(busyAction) ? 'not-allowed' : 'pointer', fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}
            >
              <Smile size={16} color="var(--primary-strong)" /> {t('changeEmojiBtn')}
              <span style={{ marginLeft: 'auto', fontSize: '18px' }}>{activeConversation.quickEmoji || '👍'}</span>
            </button>
            {isEmojiPickerOpen && (
              <div style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, maxWidth: '100%', zIndex: 100 }}>
                <Suspense fallback={<div>{t('loadingTxtShort')}</div>}>
                  <EmojiPicker
                    height={340}
                    onEmojiClick={(data: any) => {
                      if (onUpdateQuickEmoji) {
                        onUpdateQuickEmoji(data.emoji)
                      }
                      setIsEmojiPickerOpen(false)
                    }}
                    lazyLoadEmojis
                    previewConfig={{ showPreview: false }}
                    theme={appTheme as Theme}
                    width="100%"
                  />
                </Suspense>
              </div>
            )}
          </div>
          {onUpdateThemeColor && (activeConversation.type !== 'group' || canManageGroup) ? (
            <div className="detail-theme-picker">
              <div className="detail-theme-label">
                <Palette size={15} color="var(--primary-strong)" />
                <span>{t('chatThemeColorLabel', { defaultValue: 'Màu chủ đề tin nhắn' })}</span>
              </div>
              <div className="detail-theme-swatches">
                {THEME_COLOR_SWATCHES.map((swatch) => {
                  const isActive = (activeConversation.themeColor || null) === swatch.value
                  return (
                    <button
                      key={swatch.label}
                      type="button"
                      disabled={Boolean(busyAction)}
                      className={`detail-theme-swatch ${isActive ? 'is-active' : ''}`}
                      style={{ background: swatch.value || 'var(--primary)' }}
                      title={swatch.label}
                      aria-label={swatch.label}
                      onClick={() => onUpdateThemeColor(swatch.value)}
                    >
                      {isActive ? <Check size={13} color="#fff" /> : null}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}
          {activeConversation.backgroundImage && (
            <button
              disabled={Boolean(busyAction)}
              onClick={() => {
                if (onUpdateBackground) {
                  onUpdateBackground({ removeBackground: true })
                }
              }}
              type="button"
              style={{ display: 'flex', justifyContent: 'flex-start', alignItems: 'center', gap: '8px', padding: '10px 14px', background: 'var(--surface-soft)', border: '1px solid var(--line)', borderRadius: '8px', cursor: Boolean(busyAction) ? 'not-allowed' : 'pointer', fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}
            >
              <Trash2 size={16} color="#ef4444" /> {t('removeBackgroundBtn')}
            </button>
          )}
        </div>
      </section>
      ) : null}

      <section className="detail-section detail-call-history-section">
        <div className="detail-section-title">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Phone size={16} /> {t('callHistoryTitle', { defaultValue: 'Lịch sử cuộc gọi' })}
          </h3>
          <span>{callHistory.length}</span>
        </div>
        <div className="detail-call-history-list">
          {callHistory.slice(0, 10).map((item) => {
            const isVideo = item.type === 'video'
            const isMissedOrFailed = item.isMissed || item.status === 'declined' || item.status === 'cancelled'
            const statusText =
              item.isMissed
                ? t('missedCallShort', { defaultValue: 'Cuộc gọi nhỡ' })
                : item.status === 'declined'
                  ? t('inboxDeclined', { defaultValue: 'Đã từ chối!' })
                  : item.status === 'cancelled'
                    ? t('inboxCanceled', { defaultValue: 'Đã hủy!' })
                    : item.durationSeconds > 0
                      ? formatLocalizedCallDuration(item.durationLabel, isEnglishLocale)
                      : item.statusLabel

            return (
              <div className={`detail-call-history-row ${isMissedOrFailed ? 'is-missed' : ''}`} key={item.id}>
                <span className={`detail-call-history-icon ${isMissedOrFailed ? 'is-danger' : ''}`}>
                  {isMissedOrFailed ? (
                    <PhoneMissed size={15} />
                  ) : item.direction === 'outgoing' ? (
                    <PhoneOutgoing size={15} />
                  ) : (
                    <PhoneIncoming size={15} />
                  )}
                </span>
                <div className="detail-call-history-meta">
                  <strong>
                    {isVideo ? t('callVideoBtn') : t('callAudioBtn')} · {item.caller.fullName}
                  </strong>
                  <small>
                    {statusText} · {item.time}
                  </small>
                </div>
                {onStartCall ? (
                  <button
                    type="button"
                    className="detail-call-redial-btn"
                    disabled={!canCallInDetail}
                    onClick={() => onStartCall(item.type)}
                    title={t('callAgain')}
                  >
                    {isVideo ? <Video size={14} /> : <Phone size={14} />}
                  </button>
                ) : null}
              </div>
            )
          })}
          {callHistory.length === 0 ? (
            <div className="detail-empty-state">
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                <Phone size={22} strokeWidth={1.5} style={{ opacity: 0.45 }} />
                <span>{t('noCallHistory', { defaultValue: 'Chưa có cuộc gọi nào' })}</span>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <section className="detail-section pinned-messages-section">
        <div className="detail-section-title">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Pin size={16} /> {t('pinnedSectionTitle')}
          </h3>
          <span>{pinnedMessages.length}</span>
        </div>
        <div className="pinned-message-list">
          {pinnedMessages.map((message) => (
            <button
              className="pinned-message-row"
              key={message.id}
              onClick={() => onOpenPinnedMessage(message.id)}
              type="button"
            >
              <Pin size={15} />
              <span>
                <strong>{getPinnedMessageText(message)}</strong>
                <small>
                  {getPinnedMessageAuthor(message)}
                  {message.time ? ` · ${message.time}` : ''}
                </small>
              </span>
            </button>
          ))}
          {pinnedMessages.length === 0 ? (
            <div className="detail-empty-state">
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                <PinOff size={24} strokeWidth={1.5} style={{ opacity: 0.5 }} />
                <span>{t('noPinnedMessages')}</span>
              </div>
            </div>
          ) : null}
        </div>
      </section>


      <section className="detail-section">
        <div className="detail-section-title">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <FolderOpen size={16} /> {t('recentFilesTitle')}
          </h3>
          <span>{validAttachments.length}</span>
        </div>
        
        <div className="detail-tab-pills" role="tablist">
          <button
            aria-selected={attachmentTab === 'image'}
            className={`detail-tab-pill ${attachmentTab === 'image' ? 'is-active' : ''}`}
            onClick={() => setAttachmentTab('image')}
            role="tab"
            type="button"
          >
            {t('tabImages')} ({imageAttachments.length})
          </button>
          <button
            aria-selected={attachmentTab === 'file'}
            className={`detail-tab-pill ${attachmentTab === 'file' ? 'is-active' : ''}`}
            onClick={() => setAttachmentTab('file')}
            role="tab"
            type="button"
          >
            {t('tabFiles')} ({fileAttachments.length})
          </button>
          <button
            aria-selected={attachmentTab === 'link'}
            className={`detail-tab-pill ${attachmentTab === 'link' ? 'is-active' : ''}`}
            onClick={() => setAttachmentTab('link')}
            role="tab"
            type="button"
          >
            {t('tabLinks')} ({linkAttachments.length})
          </button>
        </div>

        <div key={attachmentTab} className="attachment-list ui-tab-pane-enter" role="tabpanel">
          {currentTabAttachments.map((attachment) => (
            <a
              className="attachment-row"
              download={attachment.type !== 'link' ? attachment.name : undefined}
              href={attachment.url && (/^https?:\/\//i.test(attachment.url) || attachment.url.startsWith('/uploads/')) ? attachment.url : '#'}
              key={`${attachment.name}-${attachment.url || ''}`}
              rel="noopener noreferrer"
              target={attachment.url && (/^https?:\/\//i.test(attachment.url) || attachment.url.startsWith('/uploads/')) ? '_blank' : undefined}
            >
              <span className={attachment.type === 'image' || attachment.type === 'video' ? 'attachment-icon attachment-thumb' : 'attachment-icon'}>
                {attachment.type === 'image' || attachment.type === 'video' ? (
                  <>
                    {attachment.url ? (
                      <img
                        alt={attachment.name}
                        decoding="async"
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.style.display = 'none'
                        }}
                        src={attachment.url}
                      />
                    ) : null}
                    <Image size={18} />
                  </>
                ) : attachment.type === 'link' ? (
                  <Link2 size={18} />
                ) : (
                  <FileText size={18} />
                )}
              </span>
              <span>
                <strong>{attachment.name}</strong>
                <small>{attachment.meta}</small>
              </span>
            </a>
          ))}
          {currentTabAttachments.length === 0 && (
            <div style={{ textAlign: 'center', padding: '16px', color: 'var(--subtle)', fontSize: '13px' }}>
              {attachmentTab === 'link' && isLoadingLinks ? t('loadingTxtShort') : t('noAttachmentsInTab')}
            </div>
          )}
        </div>
      </section>

      {isGroup ? (
        <section className="detail-section detail-danger-section">
          <button
            className="group-leave-button"
            disabled={Boolean(busyAction)}
            onClick={onLeaveGroup}
            type="button"
          >
            <LogOut size={17} />
            <span>{t('leaveGroupBtn')}</span>
          </button>
          {isGroupOwner ? (
            <button
              className="group-disband-button"
              disabled={Boolean(busyAction)}
              onClick={onDisbandGroup}
              type="button"
            >
              <Trash2 size={17} />
              <span>{t('disbandGroupBtn')}</span>
            </button>
          ) : null}
        </section>
      ) : null}
      </div>

      <MembersModal
        isMembersModalOpen={isMembersModalOpen}
        isMembersModalClosing={isMembersModalClosing}
        members={filteredMembers}
        totalMembersCount={members.length}
        memberSearchQuery={memberSearchQuery}
        setMemberSearchQuery={setMemberSearchQuery}
        closeMembersModal={closeMembersModal}
        t={t}
        editingNicknameId={editingNicknameId}
        handleMemberNicknameSubmit={handleMemberNicknameSubmit}
        setEditingNicknameId={setEditingNicknameId}
        memberNicknames={memberNicknames}
        setMemberNicknames={setMemberNicknames}
        busyAction={busyAction}
        handleClearMemberNickname={handleClearMemberNickname}
        getRoleLabel={getRoleLabel}
        actionMenuMemberId={actionMenuMemberId}
        setActionMenuMemberId={setActionMenuMemberId}
        isGroupOwner={isGroupOwner}
        canManageGroup={canManageGroup}
        currentUserId={currentUserId}
        currentUserRole={currentMemberRole}
        onUpdateMemberRole={onUpdateMemberRole}
        onTransferOwner={onTransferOwner}
        onRemoveMember={onRemoveMember}
      />

      <EditGroupModal
        isEditGroupModalOpen={isEditGroupModalOpen}
        isEditGroupModalClosing={isEditGroupModalClosing}
        handleGroupSubmit={handleGroupSubmit}
        t={t}
        closeEditGroupModal={closeEditGroupModal}
        groupTitle={groupTitle}
        setGroupTitle={setGroupTitle}
        groupAvatar={groupAvatar}
        handleAvatarChange={handleAvatarChange}
        onClearAvatar={() => setGroupAvatar(null)}
        busyAction={busyAction}
        activeConversationName={activeConversation.name}
        activeConversationAvatar={activeConversation.avatar}
      />

      <AddMemberModal
        isAddMemberModalOpen={isAddMemberModalOpen}
        isAddMemberModalClosing={isAddMemberModalClosing}
        t={t}
        closeAddMemberModal={closeAddMemberModal}
        setSelectedFriendId={setSelectedFriendId}
        selectedFriendId={selectedFriendId}
        selectedFriendIds={selectedFriendIds}
        toggleSelectFriendId={toggleSelectFriendId}
        addMemberQuery={addMemberQuery}
        setAddMemberQuery={setAddMemberQuery}
        addableFriends={filteredAddableFriends}
        busyAction={busyAction}
        handleAddMember={handleAddMember}
      />

      <RestrictedModal
        isRestrictedModalOpen={isRestrictedModalOpen}
        isRestrictedModalClosing={isRestrictedModalClosing}
        t={t}
        restrictedContacts={restrictedContacts}
        closeRestrictedModal={closeRestrictedModal}
        activeConversation={activeConversation}
        onToggleRestricted={onToggleRestricted}
      />

      {activeConversation.type === 'secret' ? (
        <SafetyNumberModal
          isOpen={isSafetyNumberModalOpen}
          localUserId={localNumericUserId}
          remoteUserId={remoteNumericUserId}
          remoteUserName={activeConversation.name}
          onClose={() => setIsSafetyNumberModalOpen(false)}
          onResetSession={
            onResetE2eeSession
              ? () => onResetE2eeSession(remoteNumericUserId)
              : undefined
          }
          pushToast={pushToast}
        />
      ) : null}
    </aside>
  )
}

