import type { ChangeEvent } from 'react'
import { useRef, useState, useEffect } from 'react'
import {
  Camera,
  Edit3,
  MessageCircle,
  UserPlus,
  UserCheck,
  UserX,
  Shield,
  Users,
  FileText,
  Heart,
  Sparkles,
  Bookmark,
  MoreVertical,
  Copy,
  Flag,
  QrCode,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AvatarFallback } from '../ui/AvatarFallback'
import { PlanBadge } from '../ui/PlanBadge'
import { VerifiedBadge } from '../ui/VerifiedBadge'
import { resolveClientEffectiveTier } from '../../utils/subscriptionPlans'
import { StoryHighlightBar } from '../story/StoryHighlightBar'
import type { AuthUser } from '../../services/api/authApi'
import type { ContactUser } from '../../types'

type ProfileHeaderProps = {
  user: AuthUser | ContactUser
  isOwnProfile: boolean
  stats: {
    postsCount: number
    friendsCount: number
    followersCount: number
    followingCount: number
  }
  isFollowing?: boolean
  friendshipStatus?: string
  requestDirection?: string | null
  isFollowLoading?: boolean
  isFriendLoading?: boolean
  onEditProfile?: () => void
  onFollowToggle?: () => void
  onFriendAction?: () => void
  onSendMessage?: () => void
  onAvatarChange?: (file: File) => void
  isAvatarUploading?: boolean
  onStatClick?: (targetTab: string) => void
  onCopyProfileLink?: () => void
  onShowQrCode?: () => void
  onReportUser?: () => void
  onBlockUser?: () => void
  onUnblockUser?: () => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

export function ProfileHeader({
  user,
  isOwnProfile,
  stats,
  isFollowing = false,
  friendshipStatus = 'none',
  requestDirection = null,
  isFollowLoading = false,
  isFriendLoading = false,
  onEditProfile,
  onFollowToggle,
  onFriendAction,
  onSendMessage,
  onAvatarChange,
  isAvatarUploading = false,
  onStatClick,
  onCopyProfileLink,
  onShowQrCode,
  onReportUser,
  onBlockUser,
  onUnblockUser,
  pushToast,
}: ProfileHeaderProps) {
  const { t } = useTranslation('profile')
  const avatarInputRef = useRef<HTMLInputElement>(null)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isMenuOpen) return
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMenuOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isMenuOpen])

  const displayName =
    ('displayName' in user && user.displayName) || user.fullName || t('defaultUser')
  const handle = user.handle ? `@${user.handle}` : null
  const role = 'role' in user ? user.role : null
  const isProtectedAdmin = role === 'owner' || role === 'admin'
  const isVerifiedBadge = 'isVerifiedBadge' in user ? Boolean(user.isVerifiedBadge) : false
  const presence = user.presence || 'offline'
  const statusMessage = user.statusMessage || null
  const statusEmoji = 'statusEmoji' in user && user.statusEmoji ? user.statusEmoji : '💬'

  function handleAvatarInput(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (file && onAvatarChange) {
      onAvatarChange(file)
    }
    event.target.value = ''
  }

  const isBlocked = friendshipStatus === 'blocked'

  const renderFriendButton = () => {
    if (isOwnProfile) return null

    if (isBlocked) {
      return (
        <button
          className="profile-btn profile-btn--secondary"
          disabled={isFriendLoading}
          onClick={onUnblockUser}
          type="button"
        >
          <UserCheck size={15} />
          <span>{t('unblockUser', { defaultValue: 'Bỏ chặn' })}</span>
        </button>
      )
    }

    let icon = <UserPlus size={15} />
    let label = t('friendAdd', { defaultValue: 'Thêm bạn bè' })
    let btnClass = 'profile-btn profile-btn--secondary'

    if (friendshipStatus === 'accepted') {
      icon = <UserCheck size={15} />
      label = t('friendStatus', { defaultValue: 'Bạn bè' })
      btnClass = 'profile-btn profile-btn--ghost'
    } else if (friendshipStatus === 'pending' && requestDirection === 'incoming') {
      icon = <UserCheck size={15} />
      label = t('friendAccept', { defaultValue: 'Chấp nhận lời mời' })
      btnClass = 'profile-btn profile-btn--primary'
    } else if (friendshipStatus === 'pending') {
      icon = <UserX size={15} />
      label = t('friendCancel', { defaultValue: 'Hủy lời mời' })
      btnClass = 'profile-btn profile-btn--danger'
    }

    return (
      <button
        className={btnClass}
        disabled={isFriendLoading}
        onClick={onFriendAction}
        type="button"
      >
        {icon}
        <span>{label}</span>
      </button>
    )
  }

  return (
    <div className="profile-header-card">
      <div className="profile-header-top">
        <div className="profile-avatar-container">
          <div className="profile-avatar-frame">
            <AvatarFallback
              className="profile-avatar-large"
              name={displayName}
              src={user.avatarUrl}
            />
            {presence !== 'offline' && (
              <span
                aria-label={presence}
                className={`profile-presence-indicator cp-presence--${presence}`}
              />
            )}
            {isOwnProfile && (
              <>
                <input
                  accept="image/*"
                  className="sr-only"
                  disabled={isAvatarUploading}
                  onChange={handleAvatarInput}
                  ref={avatarInputRef}
                  style={{ display: 'none' }}
                  type="file"
                />
                <button
                  className="profile-avatar-upload-btn"
                  disabled={isAvatarUploading}
                  onClick={() => avatarInputRef.current?.click()}
                  aria-label={t('changeAvatar', { defaultValue: 'Đổi ảnh đại diện' })}
                  title={t('changeAvatar', { defaultValue: 'Đổi ảnh đại diện' })}
                  type="button"
                >
                  <Camera size={14} />
                </button>
              </>
            )}
          </div>
        </div>

        <div className="profile-user-summary" data-tour="profile-info-fields">
          <div className="profile-names-row">
            <h1 id="profile-heading" className="profile-display-name">
              <span>{displayName}</span>
              <VerifiedBadge verified={isVerifiedBadge} role={role} size="md" />
            </h1>
            {role && (
              <span className={`profile-header-role-badge pp-role-badge--${role.toLowerCase()}`}>
                <Shield size={11} />
                <span>{role.toUpperCase()}</span>
              </span>
            )}
            <PlanBadge
              tier={
                'effectivePlanTier' in user && user.effectivePlanTier
                  ? user.effectivePlanTier
                  : resolveClientEffectiveTier('planTier' in user ? user.planTier : null, role)
              }
              size="sm"
            />
          </div>

          {handle && <span className="profile-handle-tag">{handle}</span>}

          {statusMessage && (
            <div className="profile-status-bubble">
              <span className="profile-status-emoji">{statusEmoji}</span>
              <span className="profile-status-text">{statusMessage}</span>
            </div>
          )}

          {user.bio && <p className="profile-bio-text">{user.bio}</p>}
        </div>

        <div className="profile-actions-toolbar" data-tour="profile-actions">
          {isOwnProfile ? (
            <>
              <button
                className="profile-btn profile-btn--primary"
                onClick={onEditProfile}
                type="button"
              >
                <Edit3 size={15} />
                <span>{t('editProfile', { defaultValue: 'Chỉnh sửa hồ sơ' })}</span>
              </button>
              {onShowQrCode && (
                <button
                  className="profile-btn profile-btn--secondary"
                  onClick={onShowQrCode}
                  title={t('showQrBtn', { defaultValue: 'Mã QR cá nhân' })}
                  type="button"
                >
                  <QrCode size={15} />
                  <span>{t('showQrBtn', { defaultValue: 'Mã QR' })}</span>
                </button>
              )}
            </>
          ) : (
            <>
              {onSendMessage && !isBlocked && (
                <button
                  className="profile-btn profile-btn--primary"
                  onClick={onSendMessage}
                  type="button"
                >
                  <MessageCircle size={15} />
                  <span>{t('messageBtn', { defaultValue: 'Nhắn tin' })}</span>
                </button>
              )}

              {renderFriendButton()}

              {!isBlocked && (
                <button
                  className={`profile-btn ${isFollowing ? 'profile-btn--following' : 'profile-btn--accent'}`}
                  disabled={isFollowLoading}
                  onClick={onFollowToggle}
                  type="button"
                >
                  {isFollowing ? (
                    <>
                      <UserCheck size={15} />
                      <span>{t('followingBtn', { defaultValue: 'Đang theo dõi' })}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles size={15} />
                      <span>{t('followBtn', { defaultValue: 'Theo dõi' })}</span>
                    </>
                  )}
                </button>
              )}

              <div className="profile-options-menu-wrapper" ref={menuRef} style={{ position: 'relative' }}>
                <button
                  aria-expanded={isMenuOpen}
                  aria-haspopup="menu"
                  aria-label={t('optionsMenu', { defaultValue: 'Tùy chọn khác' })}
                  className="profile-btn profile-btn--ghost"
                  onClick={() => setIsMenuOpen((prev) => !prev)}
                  style={{ padding: '8px 10px' }}
                  title={t('optionsMenu', { defaultValue: 'Tùy chọn khác' })}
                  type="button"
                >
                  <MoreVertical size={16} />
                </button>

                {isMenuOpen && (
                  <div className="profile-options-dropdown" role="menu">
                    <button
                      className="profile-dropdown-item"
                      onClick={() => {
                        setIsMenuOpen(false)
                        onCopyProfileLink?.()
                      }}
                      role="menuitem"
                      type="button"
                    >
                      <Copy size={14} />
                      <span>{t('copyProfileLink', { defaultValue: 'Sao chép liên kết trang cá nhân' })}</span>
                    </button>

                    {onShowQrCode && (
                      <button
                        className="profile-dropdown-item"
                        onClick={() => {
                          setIsMenuOpen(false)
                          onShowQrCode()
                        }}
                        role="menuitem"
                        type="button"
                      >
                        <QrCode size={14} />
                        <span>{t('viewProfileQr', { defaultValue: 'Xem mã QR hồ sơ' })}</span>
                      </button>
                    )}

                    {!isProtectedAdmin && (
                      <button
                        className="profile-dropdown-item profile-dropdown-item--danger"
                        onClick={() => {
                          setIsMenuOpen(false)
                          onReportUser?.()
                        }}
                        role="menuitem"
                        type="button"
                      >
                        <Flag size={14} />
                        <span>{t('reportAccount', { defaultValue: 'Báo cáo tài khoản' })}</span>
                      </button>
                    )}

                    <button
                      className="profile-dropdown-item profile-dropdown-item--danger"
                      onClick={() => {
                        setIsMenuOpen(false)
                        if (isBlocked) onUnblockUser?.()
                        else onBlockUser?.()
                      }}
                      role="menuitem"
                      type="button"
                    >
                      <UserX size={14} />
                      <span>
                        {isBlocked
                          ? t('unblockUser', { defaultValue: 'Bỏ chặn người này' })
                          : t('blockUser', { defaultValue: 'Chặn người này' })}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="profile-stats-bar">
        <button
          className="profile-stat-item"
          onClick={() => onStatClick?.('timeline')}
          type="button"
        >
          <span className="profile-stat-icon"><FileText size={16} /></span>
          <div className="profile-stat-content">
            <strong className="profile-stat-number">{stats.postsCount}</strong>
            <span className="profile-stat-label">{t('statPosts', { defaultValue: 'Bài viết' })}</span>
          </div>
        </button>

        <button
          className="profile-stat-item"
          onClick={() => onStatClick?.('friends')}
          type="button"
        >
          <span className="profile-stat-icon"><Users size={16} /></span>
          <div className="profile-stat-content">
            <strong className="profile-stat-number">{stats.friendsCount}</strong>
            <span className="profile-stat-label">{t('statFriends', { defaultValue: 'Bạn bè' })}</span>
          </div>
        </button>

        <button
          className="profile-stat-item"
          onClick={() => onStatClick?.('followers')}
          type="button"
        >
          <span className="profile-stat-icon"><Heart size={16} /></span>
          <div className="profile-stat-content">
            <strong className="profile-stat-number">{stats.followersCount}</strong>
            <span className="profile-stat-label">{t('statFollowers', { defaultValue: 'Người theo dõi' })}</span>
          </div>
        </button>

        <button
          className="profile-stat-item"
          onClick={() => onStatClick?.('following')}
          type="button"
        >
          <span className="profile-stat-icon"><Sparkles size={16} /></span>
          <div className="profile-stat-content">
            <strong className="profile-stat-number">{stats.followingCount}</strong>
            <span className="profile-stat-label">{t('statFollowing', { defaultValue: 'Đang theo dõi' })}</span>
          </div>
        </button>
      </div>

      {(isOwnProfile || ('userId' in user && Number(user.userId) > 0)) ? (
        <div className="profile-highlights-wrapper">
          <div className="profile-highlights-label">
            <Bookmark size={13} />
            <span>{t('storyHighlights', { defaultValue: 'Tin nổi bật' })}</span>
          </div>
          <StoryHighlightBar
            isOwnProfile={isOwnProfile}
            pushToast={pushToast}
            userId={'userId' in user && user.userId ? Number(user.userId) : undefined}
          />
        </div>
      ) : null}
    </div>
  )
}
