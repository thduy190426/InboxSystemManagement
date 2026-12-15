import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  IdCard,
  Lock,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Phone,
  UserMinus,
  Video,
} from 'lucide-react'
import type { CallType, ContactUser } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { MutualFriendsBadge } from '../ui/MutualFriendsBadge'
import {
  getContactDisplayTitle,
  getGenderLabel,
  getPrimaryContactName,
} from '../../utils/contactFormatters'

export type ContactCardProps = {
  user: ContactUser
  busyId: string
  onProfile: (user: ContactUser) => void
  onMessage: (user: ContactUser) => void
  onStartSecretChat?: (user: ContactUser) => void
  onCallContact?: (user: ContactUser, type: CallType) => void
  onUnfriend?: (user: ContactUser) => void
  action?: ReactNode
  onOpenMutualModal?: (targetUserId: string, targetName: string) => void
}

export function ContactCard({
  user,
  busyId,
  onProfile,
  onMessage,
  onStartSecretChat,
  onCallContact,
  onUnfriend,
  action,
  onOpenMutualModal,
}: ContactCardProps) {
  const { t } = useTranslation('panels')
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const safePresence = ['online', 'away', 'busy'].includes(user.presence) ? user.presence : 'offline'
  const isFriend = user.friendshipStatus === 'accepted'
  const isBlocked = user.friendshipStatus === 'blocked'
  const primaryName = getPrimaryContactName(user)
  const displayTitle = getContactDisplayTitle(user)

  const hasOverflowActions = Boolean(
    (onStartSecretChat && !isBlocked) ||
    (onCallContact && isFriend && !isBlocked) ||
    onUnfriend,
  )

  useEffect(() => {
    if (!isMenuOpen) return
    function handleOutsideClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false)
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setIsMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    window.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [isMenuOpen])

  return (
    <article className={`cp-card${isMenuOpen ? ' is-menu-open' : ''}`}>
      <div className="cp-card-main">
        <div
          aria-label={`${t('profileBtn')}: ${displayTitle}`}
          className="cp-card-avatar-wrap"
          onClick={() => onProfile(user)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onProfile(user)
            }
          }}
          role="button"
          tabIndex={0}
          title={t('profileBtn')}
        >
          <AvatarFallback name={displayTitle} src={user.avatarUrl} />
          <span className={`cp-presence-dot cp-presence--${safePresence}`} />
        </div>
        <div className="cp-card-info">
          <div className="cp-card-title-row">
            <strong
              className="cp-card-name"
              onClick={() => onProfile(user)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onProfile(user)
                }
              }}
              role="button"
              tabIndex={0}
              title={displayTitle}
            >
              {displayTitle}
            </strong>
            {user.gender && user.gender !== 'unknown' && (
              <span className="cp-card-badge">{getGenderLabel(user.gender, t)}</span>
            )}
          </div>

          {safePresence === 'online' && (
            <div className="cp-card-status-text cp-card-status-text--online">
              <span className="cp-status-dot cp-status-dot--online" />
              <span>{t('filterOnline', { defaultValue: 'Đang online' })}</span>
            </div>
          )}

          <MutualFriendsBadge
            mutualCount={user.mutualCount}
            mutualPreviews={user.mutualPreviews}
            targetUserId={user.id}
            targetName={primaryName}
            onOpenModal={onOpenMutualModal}
          />

          <small className="cp-card-bio" title={user.address || user.bio || t('addressEmptyCompact')}>
            {user.address ? (
              <>
                <MapPin size={12} className="cp-card-bio-icon" />
                <span>{user.address}</span>
              </>
            ) : (
              <span>{user.bio || t('addressEmptyCompact')}</span>
            )}
          </small>
        </div>
      </div>

      <div className="cp-card-actions">
        {!action && (
          <button
            aria-label={`${t('profileBtn')}: ${displayTitle}`}
            className="cp-btn cp-btn--ghost cp-btn--sm cp-btn--compact-mobile"
            onClick={() => onProfile(user)}
            title={t('profileBtn')}
            type="button"
          >
            <IdCard size={14} />
            <span className="cp-btn-compact-label">{t('profileBtn')}</span>
          </button>
        )}

        <button
          className={`cp-btn cp-btn--sm ${isFriend ? 'cp-btn--primary' : 'cp-btn--ghost'}`}
          disabled={busyId === `message:${user.id}` || isBlocked}
          onClick={() => onMessage(user)}
          title={t('messageBtn')}
          type="button"
        >
          <MessageCircle size={14} />
          <span>{busyId === `message:${user.id}` ? t('messageBusy') : t('messageBtn')}</span>
        </button>

        {action}

        {hasOverflowActions && (
          <div className="cp-more-wrap" ref={menuRef}>
            <button
              aria-expanded={isMenuOpen}
              aria-haspopup="menu"
              aria-label={`${t('moreActionsBtn', { defaultValue: 'Tùy chọn khác' })}: ${displayTitle}`}
              className={`cp-btn cp-btn--ghost cp-btn--sm cp-btn--icon${isMenuOpen ? ' is-open' : ''}`}
              onClick={() => setIsMenuOpen((open) => !open)}
              title={t('moreActionsBtn', { defaultValue: 'Tùy chọn khác' })}
              type="button"
            >
              <MoreHorizontal size={17} />
            </button>

            {isMenuOpen && (
              <div className="cp-more-menu" role="menu">
                {Boolean(action) && (
                  <button
                    className="cp-more-item"
                    onClick={() => {
                      setIsMenuOpen(false)
                      onProfile(user)
                    }}
                    role="menuitem"
                    type="button"
                  >
                    <IdCard size={14} />
                    <span>{t('profileBtn')}</span>
                  </button>
                )}

                {onStartSecretChat && !isBlocked && (
                  <button
                    className="cp-more-item"
                    disabled={busyId === `secret:${user.id}`}
                    onClick={() => {
                      setIsMenuOpen(false)
                      onStartSecretChat(user)
                    }}
                    role="menuitem"
                    type="button"
                  >
                    <Lock size={14} />
                    <span>{t('secretChatStartBtn', { defaultValue: 'Trò chuyện bí mật (E2EE)' })}</span>
                  </button>
                )}

                {onCallContact && isFriend && !isBlocked && (
                  <>
                    <button
                      className="cp-more-item"
                      onClick={() => {
                        setIsMenuOpen(false)
                        onCallContact(user, 'audio')
                      }}
                      role="menuitem"
                      type="button"
                    >
                      <Phone size={14} />
                      <span>{t('callAudioBtn')}</span>
                    </button>
                    <button
                      className="cp-more-item"
                      onClick={() => {
                        setIsMenuOpen(false)
                        onCallContact(user, 'video')
                      }}
                      role="menuitem"
                      type="button"
                    >
                      <Video size={14} />
                      <span>{t('callVideoBtn')}</span>
                    </button>
                  </>
                )}

                {onUnfriend && (
                  <button
                    className="cp-more-item cp-more-item--danger"
                    disabled={busyId === user.id}
                    onClick={() => {
                      setIsMenuOpen(false)
                      onUnfriend(user)
                    }}
                    role="menuitem"
                    type="button"
                  >
                    <UserMinus size={14} />
                    <span>{busyId === user.id ? t('processingBtn') : t('unfriendAction')}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  )
}
