import '../../styles/core/contacts-redesign.css'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Clock, Phone, User, Users, Video, X } from 'lucide-react'
import type { CallType, ContactUser } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { MutualFriendsBadge } from '../ui/MutualFriendsBadge'
import {
  formatProfileDate,
  getContactDisplayTitle,
  getPrimaryContactName,
} from '../../utils/contactFormatters'

export type ContactProfileProps = {
  user: ContactUser
  isClosing: boolean
  onClose: () => void
  onCallContact?: (user: ContactUser, type: CallType) => Promise<void> | void
  onOpenMutualModal?: (targetUserId: string, targetName: string) => void
  onViewFullProfile?: (user: ContactUser) => void
}

export function ContactProfile({
  user,
  isClosing,
  onClose,
  onCallContact,
  onOpenMutualModal,
  onViewFullProfile,
}: ContactProfileProps) {
  const { t, i18n } = useTranslation('panels')
  const locale = i18n.language?.startsWith('en') ? 'en-US' : 'vi-VN'
  const safePresence = ['online', 'away', 'busy'].includes(user.presence) ? user.presence : 'offline'
  const primaryName = getPrimaryContactName(user)
  const heroTitle = getContactDisplayTitle(user)
  const presenceLabel =
    safePresence === 'online'
      ? t('presenceOnline')
      : safePresence === 'away'
      ? t('presenceAway')
      : safePresence === 'busy'
      ? t('presenceBusy')
      : t('presenceOffline')
  const presenceClass = `cp-presence--${safePresence}`

  const safeStatusMessage = user.showStatusMessage !== false ? user.statusMessage?.trim() : ''
  const safePhone = user.showPhone !== false ? user.phone?.trim() : ''
  const safeBio = user.showBio !== false ? user.bio?.trim() : ''
  const friendSinceDate =
    user.friendshipStatus === 'accepted' ? formatProfileDate(user.contactCreatedAt, locale) : null
  const joinedDate = formatProfileDate(user.createdAt, locale)
  const hasMutualFriends = Boolean(user.mutualCount && user.mutualCount > 0)
  const hasInfoCards = Boolean(
    safeStatusMessage || safePhone || friendSinceDate || joinedDate || hasMutualFriends,
  )

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return (
    <div
      className={`cp-backdrop${isClosing ? ' cp-backdrop--exiting' : ''}`}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <section
        aria-labelledby="cp-dialog-title"
        aria-modal="true"
        className="cp-dialog"
        role="dialog"
      >
        <div className="cp-hero">
          <button
            aria-label={t('closeBtn', { defaultValue: 'Đóng' })}
            className="cp-close-btn"
            onClick={onClose}
            title={t('closeBtn', { defaultValue: 'Đóng' })}
            type="button"
          >
            <X size={16} />
          </button>
          <div className="cp-avatar-wrap">
            <AvatarFallback className="cp-avatar" name={heroTitle} src={user.avatarUrl} />
            <span className={`cp-presence-dot ${presenceClass}`} />
          </div>
          <div className="cp-hero-text">
            <strong id="cp-dialog-title">{heroTitle}</strong>
            {user.nickname ? (
              <span className="cp-full-name">{primaryName}</span>
            ) : user.displayName && user.displayName !== user.fullName ? (
              <span className="cp-full-name">{user.fullName}</span>
            ) : null}
            {user.handle && <span className="cp-handle">@{user.handle}</span>}
            <span className={`cp-presence-label ${presenceClass}`}>{presenceLabel}</span>
          </div>
        </div>

        {hasInfoCards && (
          <div className="cp-info-list">
            {safeStatusMessage && (
              <div className="cp-info-row">
                <span className="cp-info-icon"><User size={14} /></span>
                <div className="cp-info-text">
                  <small>{t('statusMsgLabel')}</small>
                  <span>{safeStatusMessage}</span>
                </div>
              </div>
            )}
            {safePhone && (
              <div className="cp-info-row">
                <span className="cp-info-icon"><Phone size={14} /></span>
                <div className="cp-info-text">
                  <small>{t('phoneLabel')}</small>
                  <span>{safePhone}</span>
                </div>
              </div>
            )}
            {friendSinceDate ? (
              <div className="cp-info-row">
                <span className="cp-info-icon"><Clock size={14} /></span>
                <div className="cp-info-text">
                  <small>{t('friendSinceLabel')}</small>
                  <span>{friendSinceDate}</span>
                </div>
              </div>
            ) : joinedDate ? (
              <div className="cp-info-row">
                <span className="cp-info-icon"><Clock size={14} /></span>
                <div className="cp-info-text">
                  <small>{t('joinedLabel', { defaultValue: 'Tham gia' })}</small>
                  <span>{joinedDate}</span>
                </div>
              </div>
            ) : null}
            {hasMutualFriends && (
              <div className="cp-info-row">
                <span className="cp-info-icon"><Users size={14} /></span>
                <div className="cp-info-text">
                  <small>{t('mutualFriends', { defaultValue: 'Bạn chung' })}</small>
                  <MutualFriendsBadge
                    mutualCount={user.mutualCount}
                    mutualPreviews={user.mutualPreviews}
                    targetUserId={user.id}
                    targetName={primaryName}
                    onOpenModal={onOpenMutualModal}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {safeBio && (
          <div className="cp-bio">
            <small>{t('bioLabel')}</small>
            <p>{safeBio}</p>
          </div>
        )}

        {(onViewFullProfile || onCallContact) && (
          <div className="cp-actions">
            {onCallContact && user.friendshipStatus === 'accepted' && (
              <div className="cp-call-actions">
                <button
                  className="cp-btn cp-btn--ghost cp-action-btn"
                  onClick={() => {
                    onClose()
                    void onCallContact(user, 'audio')
                  }}
                  type="button"
                >
                  <Phone size={15} />
                  <span>{t('callAudioBtn')}</span>
                </button>
                <button
                  className="cp-btn cp-btn--ghost cp-action-btn"
                  onClick={() => {
                    onClose()
                    void onCallContact(user, 'video')
                  }}
                  type="button"
                >
                  <Video size={15} />
                  <span>{t('callVideoBtn')}</span>
                </button>
              </div>
            )}
            {onViewFullProfile && (
              <button
                className="cp-btn cp-btn--primary cp-profile-btn"
                onClick={() => onViewFullProfile(user)}
                type="button"
              >
                <User size={15} />
                <span>{t('viewFullProfile', { defaultValue: 'Xem trang cá nhân đầy đủ' })}</span>
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
