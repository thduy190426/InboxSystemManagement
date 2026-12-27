import { Lock, RefreshCw, ShieldCheck } from 'lucide-react'
import type { ContactUser, Conversation } from '../../../types'

type DetailSecuritySectionProps = {
  activeConversation: Conversation
  busyAction?: string
  localNumericUserId?: number
  remoteNumericUserId?: number | string
  remotePublicId?: string | null
  setIsSafetyNumberModalOpen: (open: boolean) => void
  onResetE2eeSession?: (peerNumericId?: string | number) => Promise<void> | void
  onStartSecretChat?: (
    user: Pick<ContactUser, 'id' | 'fullName' | 'friendshipStatus' | 'contactId'>,
  ) => Promise<boolean | void> | void
  t: any
}

export function DetailSecuritySection({
  activeConversation,
  busyAction,
  localNumericUserId,
  remoteNumericUserId,
  remotePublicId,
  setIsSafetyNumberModalOpen,
  onResetE2eeSession,
  onStartSecretChat,
  t,
}: DetailSecuritySectionProps) {
  if (activeConversation.type === 'secret') {
    return (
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
    )
  }

  const peerPublicId = activeConversation.userPublicId || remotePublicId || ''

  if (
    activeConversation.type === 'direct' &&
    peerPublicId &&
    onStartSecretChat &&
    !activeConversation.blocked
  ) {
    return (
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
              if (!peerPublicId) return
              void onStartSecretChat({
                id: peerPublicId,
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
    )
  }

  return null
}
