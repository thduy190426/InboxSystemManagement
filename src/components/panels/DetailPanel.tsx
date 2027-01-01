
import '../../styles/core/detail-redesign.css'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useTheme } from '../providers/ThemeProvider'
import { handlePreventAssetDragStart } from '../../utils/preventAssetDrag'
import {
  Archive,
  Bell,
  BellOff,
  Clock,
  EyeOff,
  Flag,
  LogOut,
  MoreHorizontal,
  Phone,
  Pin,
  PinOff,
  Save,
  Shield,
  Tag,
  Trash2,
  UserCheck,
  UserX,
  Video,
  X,
} from 'lucide-react'
import type { CallHistoryItem, CallType, ContactUser, Conversation, ConversationMember, GroupJoinRequest, Message } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { OnlineDurationBadge } from '../ui/OnlineDurationBadge'
import { SafetyNumberModal } from '../ui/SafetyNumberModal'
import { reportUser } from '../../services/api/userApi'
import i18n from '../../i18n'

const ReportUserModal = lazy(() =>
  import('../profile/ReportUserModal').then((m) => ({ default: m.ReportUserModal })),
)

export type DetailPanelProps = {
  activeConversation: Conversation
  busyAction?: string
  callHistory?: CallHistoryItem[]
  hasActiveCall?: boolean
  onStartCall?: (type: CallType) => void
  onOpenAllCalls?: () => void
  onOpenAllMedia?: (tab: 'image' | 'file' | 'link') => void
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
  onRemoveMember: (userId: string, options?: { ban?: boolean; reason?: string }) => Promise<void> | void
  onOpenPinnedMessage: (messageId: string) => void
  onResetGroupInviteLink: () => Promise<void> | void
  onSyncGroupInviteToken?: (token: string) => void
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
import { DetailSecuritySection } from './detail/DetailSecuritySection'
import { DetailGroupSection } from './detail/DetailGroupSection'
import { DetailBackgroundSection } from './detail/DetailBackgroundSection'
import { DetailCallHistorySection } from './detail/DetailCallHistorySection'
import { DetailMediaSection } from './detail/DetailMediaSection'
import { useDetailPanelController } from '../../hooks/chat/useDetailPanelController'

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
    imageCount,
    fileCount,
    linkCount,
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
    t
  } = useDetailPanelController(props)

  const { theme: appTheme } = useTheme()
  const [isSafetyNumberModalOpen, setIsSafetyNumberModalOpen] = useState(false)
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false)
  const [isReportModalOpen, setIsReportModalOpen] = useState(false)
  const [hasOpenedReportModal, setHasOpenedReportModal] = useState(false)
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
    activeConversation, busyAction, callHistory = [], hasActiveCall = false, onStartCall, onOpenAllCalls, onOpenAllMedia, currentUserId, currentUserNumericId, groupInviteToken, isOpen, joinRequests, members, pinnedMessages, restrictedContacts, onArchive, onClose, onCopyGroupInviteLink, onDisbandGroup, onLeaveGroup, onRemoveMember, onOpenPinnedMessage, onResetGroupInviteLink, onSyncGroupInviteToken, onReviewGroupJoinRequest, onToggleBlocked, onToggleRestricted, onToggleMuted, onTogglePinned, onTransferOwner, onUpdateContactNickname, onUpdateBackground, onUpdateThemeColor, onUpdateGroupSettings, onUpdateMemberRole, onUpdateQuickEmoji, onStartSecretChat, onResetE2eeSession, pushToast
  } = props
  const localMember = members.find((member) => String(member.id) === String(currentUserId))
  const remoteMember = members.find((member) => String(member.id) !== String(currentUserId))
  const localNumericUserId = currentUserNumericId ?? localMember?.userId
  const remoteNumericUserId = activeConversation.userId || remoteMember?.userId
  const isDirectOrSecret = activeConversation.type === 'direct' || activeConversation.type === 'secret'
  const peerRole = String(activeConversation.userRole || '').trim().toLocaleLowerCase('vi-VN')
  const isProtectedPeer = [
    'owner',
    'chủ sở hữu',
    'người sáng lập',
    'admin',
    'administrator',
    'quản trị',
    'quản trị viên',
  ].includes(peerRole)
  const peerReportTargetId =
    activeConversation.userPublicId ||
    (remoteMember?.id ? String(remoteMember.id) : '') ||
    (activeConversation.userId ? String(activeConversation.userId) : '')
  const canReportPeer = Boolean(isDirectOrSecret && peerReportTargetId && !isProtectedPeer)

  useEffect(() => {
    setIsReportModalOpen(false)
  }, [activeConversation.id])

  const handleReportPeerSubmit = async (reason: string, notes: string) => {
    if (!peerReportTargetId || isProtectedPeer) return
    try {
      const response = await reportUser(peerReportTargetId, { reason, notes })
      pushToast?.(
        response?.message ||
          t('reportSuccess', {
            defaultValue: 'Cảm ơn bạn, báo cáo đã được gửi tới đội ngũ quản trị viên.',
          }),
        'info',
      )
    } catch (err) {
      pushToast?.(
        err instanceof Error
          ? err.message
          : t('reportFailed', { defaultValue: 'Không thể gửi báo cáo người dùng' }),
        'error',
      )
      throw err
    }
  }
  const canCallInDetail =
    !activeConversation.blocked &&
    !activeConversation.restricted &&
    activeConversation.messageRequestStatus !== 'pending' &&
    !hasActiveCall
  const isEnglishLocale = (i18n.resolvedLanguage || i18n.language || 'vi').toLowerCase().startsWith('en')
  const conversationTypeLabel =
    activeConversation.type === 'group'
      ? t('detailTypeGroup', { defaultValue: 'Nhóm' })
      : activeConversation.type === 'secret'
        ? t('detailTypeSecret', { defaultValue: 'Bảo mật E2EE' })
        : activeConversation.type === 'support'
          ? t('detailTypeSupport', { defaultValue: 'Hỗ trợ' })
          : t('detailTypeDirect', { defaultValue: 'Trực tiếp' })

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
      inert={!isOpen}
      aria-label={t('detailHeader')}
      style={swipeStyle}
      onDragStartCapture={handlePreventAssetDragStart}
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
      <header className="detail-header">
        <div className="detail-header-copy">
          <span className="detail-header-kicker">
            <span className="detail-header-kicker-dot" aria-hidden="true" />
            <span>{t('detailPanelKicker', { defaultValue: 'Hội thoại' })}</span>
            <span className="detail-header-type-pill">{conversationTypeLabel}</span>
          </span>
          <span className="detail-header-title">{t('detailHeader')}</span>
        </div>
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
      </header>
      <div className="detail-scroll-body">
        <div className="detail-hero-card">
        <div className="profile-block">
        <span className="profile-avatar-shell">
          <AvatarFallback name={activeConversation.name} src={activeConversation.avatar} />
          <OnlineDurationBadge
            onlineSince={activeConversation.onlineSince}
            presence={activeConversation.presence}
          />
        </span>
        <h2 title={activeConversation.name}>{activeConversation.name}</h2>
        {activeConversation.type !== 'group' && activeConversation.type !== 'support' ? (
          <span
            className={`profile-header-role-badge pp-role-badge--${(activeConversation.userRole || 'user').toLowerCase()}`}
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

                  {canReportPeer ? (
                    <button
                      className="detail-more-item is-danger"
                      disabled={Boolean(busyAction)}
                      onClick={() => {
                        setIsMoreMenuOpen(false)
                        setHasOpenedReportModal(true)
                        setIsReportModalOpen(true)
                      }}
                      role="menuitem"
                      type="button"
                    >
                      <Flag size={15} />
                      <span>{t('reportAccountBtn', { defaultValue: 'Báo cáo tài khoản' })}</span>
                    </button>
                  ) : null}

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
              aria-label={t('saveAliasTitle')}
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
              aria-label={t('removeAliasBtn')}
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

      <DetailSecuritySection
        activeConversation={activeConversation}
        busyAction={busyAction}
        localNumericUserId={localNumericUserId}
        remoteNumericUserId={remoteNumericUserId}
        remotePublicId={remoteMember?.id ? String(remoteMember.id) : null}
        setIsSafetyNumberModalOpen={setIsSafetyNumberModalOpen}
        onResetE2eeSession={onResetE2eeSession}
        onStartSecretChat={onStartSecretChat}
        t={t}
      />

      {isGroup ? (
        <DetailGroupSection
          activeConversation={activeConversation}
          busyAction={busyAction}
          canManageGroup={canManageGroup}
          groupInviteToken={groupInviteToken}
          joinRequests={joinRequests}
          members={members}
          memberPreviewCount={MEMBER_PREVIEW_COUNT}
          getRoleLabel={getRoleLabel}
          openEditGroupModal={openEditGroupModal}
          openAddMemberModal={openAddMemberModal}
          openMembersModal={openMembersModal}
          onCopyGroupInviteLink={onCopyGroupInviteLink}
          onResetGroupInviteLink={onResetGroupInviteLink}
          onSyncGroupInviteToken={onSyncGroupInviteToken}
          onUpdateGroupSettings={onUpdateGroupSettings}
          onReviewGroupJoinRequest={onReviewGroupJoinRequest}
          pushToast={pushToast}
          t={t}
        />
      ) : null}

      {(!isGroup || canManageGroup) ? (
        <DetailBackgroundSection
          activeConversation={activeConversation}
          busyAction={busyAction}
          canManageGroup={canManageGroup}
          appTheme={appTheme}
          isEmojiPickerOpen={isEmojiPickerOpen}
          setIsEmojiPickerOpen={setIsEmojiPickerOpen}
          onUpdateBackground={onUpdateBackground}
          onUpdateQuickEmoji={onUpdateQuickEmoji}
          onUpdateThemeColor={onUpdateThemeColor}
          t={t}
        />
      ) : null}

      <DetailCallHistorySection
        callHistory={callHistory}
        isEnglishLocale={isEnglishLocale}
        canCallInDetail={canCallInDetail}
        onStartCall={onStartCall}
        onOpenAllCalls={onOpenAllCalls}
        t={t}
      />

      <DetailMediaSection
        pinnedMessages={pinnedMessages}
        attachmentTab={attachmentTab}
        setAttachmentTab={setAttachmentTab}
        imageAttachments={imageAttachments}
        fileAttachments={fileAttachments}
        linkAttachments={linkAttachments}
        imageCount={imageCount}
        fileCount={fileCount}
        linkCount={linkCount}
        currentTabAttachments={currentTabAttachments}
        isLoadingLinks={isLoadingLinks}
        getPinnedMessageText={getPinnedMessageText}
        getPinnedMessageAuthor={getPinnedMessageAuthor}
        onOpenPinnedMessage={onOpenPinnedMessage}
        onOpenAllMedia={onOpenAllMedia}
        t={t}
      />
      </div>

      {isGroup ? (
        <footer className="detail-footer detail-footer--group">
          <div className="detail-footer-actions">
            <button
              className="group-leave-button"
              disabled={Boolean(busyAction)}
              onClick={onLeaveGroup}
              type="button"
            >
              <LogOut size={16} />
              <span>{t('leaveGroupBtn')}</span>
            </button>
            {isGroupOwner ? (
              <button
                className="group-disband-button"
                disabled={Boolean(busyAction)}
                onClick={onDisbandGroup}
                type="button"
              >
                <Trash2 size={16} />
                <span>{t('disbandGroupBtn')}</span>
              </button>
            ) : null}
          </div>
        </footer>
      ) : null}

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
      {canReportPeer && (isReportModalOpen || hasOpenedReportModal) ? (
        <Suspense fallback={null}>
          <ReportUserModal
            isOpen={isReportModalOpen}
            onClose={() => setIsReportModalOpen(false)}
            onSubmit={handleReportPeerSubmit}
            targetUser={{
              id: String(activeConversation.contactId),
              fullName: activeConversation.name,
              role: activeConversation.role,
            }}
          />
        </Suspense>
      ) : null}
    </aside>
  )
}

