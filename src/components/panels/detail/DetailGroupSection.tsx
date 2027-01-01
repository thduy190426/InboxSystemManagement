import { useState } from 'react'
import { Ban, Check, Copy, QrCode, Settings2, ShieldCheck, UserPlus, Users, X } from 'lucide-react'
import type { Conversation, ConversationMember, GroupJoinRequest } from '../../../types'
import { AvatarFallback } from '../../ui/AvatarFallback'
import { VerifiedBadge } from '../../ui/VerifiedBadge'
import {
  GroupInviteAndBansModal,
  type GroupInviteAndBansTab,
} from '../modals/GroupInviteAndBansModal'

type DetailGroupSectionProps = {
  activeConversation: Conversation
  busyAction?: string
  canManageGroup?: boolean
  groupInviteToken?: string
  joinRequests?: GroupJoinRequest[]
  members: ConversationMember[]
  memberPreviewCount: number
  getRoleLabel: (role: 'admin' | 'member' | 'moderator' | 'owner') => string
  openEditGroupModal: () => void
  openAddMemberModal: () => void
  openMembersModal: () => void
  onCopyGroupInviteLink: () => Promise<void> | void
  onResetGroupInviteLink: () => Promise<void> | void
  onSyncGroupInviteToken?: (token: string) => void
  onUpdateGroupSettings?: (settings: { requireJoinApproval?: boolean; onlyAdminsCanSend?: boolean }) => Promise<void> | void
  onReviewGroupJoinRequest: (requestId: string, action: 'approve' | 'decline') => Promise<void> | void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
  t: any
}

export function DetailGroupSection({
  activeConversation,
  busyAction,
  canManageGroup,
  groupInviteToken,
  joinRequests,
  members,
  memberPreviewCount,
  getRoleLabel,
  openEditGroupModal,
  openAddMemberModal,
  openMembersModal,
  onCopyGroupInviteLink,
  onResetGroupInviteLink,
  onSyncGroupInviteToken,
  onUpdateGroupSettings,
  onReviewGroupJoinRequest,
  pushToast,
  t,
}: DetailGroupSectionProps) {
  const [manageModalTab, setManageModalTab] = useState<GroupInviteAndBansTab | null>(null)

  return (
    <section className="detail-section group-management">
      <div className="detail-section-title">
        <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Users size={16} /> {t('groupChatTitle')}
        </h3>
        <span>{t('membersCount', { count: members.length })}</span>
      </div>

      {canManageGroup ? (
        <div className="detail-soft-list">
          <button
            className="detail-soft-btn"
            onClick={openEditGroupModal}
            type="button"
          >
            <span className="detail-soft-btn-icon">
              <Settings2 size={15} />
            </span>
            <span>{t('updateGroupInfoBtn')}</span>
          </button>
          <button
            className="detail-soft-btn"
            onClick={openAddMemberModal}
            type="button"
          >
            <span className="detail-soft-btn-icon">
              <UserPlus size={15} />
            </span>
            <span>{t('addMemberTitle')}</span>
          </button>
          <button
            className="detail-soft-btn"
            onClick={() => setManageModalTab('bans')}
            type="button"
          >
            <span className="detail-soft-btn-icon">
              <Ban size={15} />
            </span>
            <span>{t('groupBansTitle', { defaultValue: 'Danh sách thành viên bị chặn' })}</span>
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
              aria-label={t('copyGroupLinkTitle')}
              disabled={Boolean(busyAction)}
              onClick={onCopyGroupInviteLink}
              title={t('copyGroupLinkTitle')}
              type="button"
            >
              <Copy size={15} />
            </button>
            <button
              aria-label={t('createNewLinkTitle')}
              disabled={Boolean(busyAction)}
              onClick={onResetGroupInviteLink}
              title={t('createNewLinkTitle')}
              type="button"
            >
              <ShieldCheck size={15} />
            </button>
            <button
              aria-label={t('groupInviteQrSettingsBtn', { defaultValue: 'Mã QR & Hạn mức link mời' })}
              disabled={Boolean(busyAction)}
              onClick={() => setManageModalTab('invite')}
              title={t('groupInviteQrSettingsBtn', { defaultValue: 'Mã QR & Hạn mức link mời' })}
              type="button"
            >
              <QrCode size={15} />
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
        {members.slice(0, memberPreviewCount).map((member) => (
          <div className="group-detail-member" key={member.id}>
            <AvatarFallback name={member.fullName} src={member.avatarUrl} />
            <div className="group-member-body">
              <span className="member-name-meta">
                <strong className="member-name-row">
                  <span title={member.nickname || member.fullName}>{member.nickname || member.fullName}</span>
                  <VerifiedBadge verified={member.isVerifiedBadge} size="xs" />
                </strong>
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
          className="group-member-toggle detail-soft-btn detail-soft-btn--center"
          onClick={openMembersModal}
          type="button"
        >
          <Users size={15} />
          <span>{t('viewAllMembers', { count: members.length })}</span>
        </button>
      </div>

      <GroupInviteAndBansModal
        isOpen={manageModalTab !== null}
        initialTab={manageModalTab ?? 'invite'}
        conversationId={activeConversation.id}
        groupTitle={activeConversation.name}
        initialToken={groupInviteToken}
        onClose={() => setManageModalTab(null)}
        onTokenChange={onSyncGroupInviteToken}
        pushToast={pushToast}
        t={t}
      />
    </section>
  )
}
