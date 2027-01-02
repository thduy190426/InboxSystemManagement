import '../../styles/core/post-comments-threaded.css'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  FileText,
  Heart,
  IdCard,
  Images,
  Link2,
  MessageSquare,
  UserX,
  Users,
} from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import type { ContactUser } from '../../types'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { ProfileTabSkeleton } from '../ui/PageSkeletons'
import { timelineApi } from '../../services/api/timelineApi'
import { ProfileCover } from '../profile/ProfileCover'
import { ProfileHeader } from '../profile/ProfileHeader'
import { TimelineTab } from '../profile/TimelineTab'
import { buildProfileSlug } from '../../utils/profileSlug'
import { buildPostShareUrl } from '../../utils/postShare'
import { useProfilePageController, type TabType } from '../../hooks/views/useProfilePageController'

const ReportUserModal = lazy(() => import('../profile/ReportUserModal').then((m) => ({ default: m.ReportUserModal })))
const UserQrModal = lazy(() => import('../modals/UserQrModal').then((m) => ({ default: m.UserQrModal })))
const AvatarCropper = lazy(() => import('../ui/AvatarCropper').then((m) => ({ default: m.AvatarCropper })))
const AboutTab = lazy(() => import('../profile/AboutTab').then((m) => ({ default: m.AboutTab })))
const MediaTab = lazy(() => import('../profile/MediaTab').then((m) => ({ default: m.MediaTab })))
const FriendsTab = lazy(() => import('../profile/FriendsTab').then((m) => ({ default: m.FriendsTab })))
const FollowersTab = lazy(() => import('../profile/FollowersTab').then((m) => ({ default: m.FollowersTab })))
const SharePostModal = lazy(() => import('../profile/SharePostModal').then((m) => ({ default: m.SharePostModal })))

export type ProfilePageProps = {
  currentUser: AuthUser | null
  routeProfileId?: string | null
  targetUser?: ContactUser | AuthUser | null
  onUserChange: (user: AuthUser) => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
  onBackToMyProfile?: () => void
  onBackToChat?: () => void
  onSendMessage?: (user: ContactUser | AuthUser) => void
  onViewUserProfile?: (user: ContactUser) => void
}

export function ProfilePage({
  currentUser,
  routeProfileId,
  targetUser,
  onUserChange,
  pushToast,
  onBackToMyProfile,
  onBackToChat,
  onSendMessage,
  onViewUserProfile,
}: ProfilePageProps) {
  const pendingFollowIdsRef = useRef<Set<string>>(new Set())
  const copyFeedbackTimerRef = useRef<number | null>(null)
  const [isLinkCopied, setIsLinkCopied] = useState(false)
  const {
    t,
    isOwnProfile,
    profileLoadError,
    isProfileLoading,
    displayUser,
    activeTab,
    setActiveTab,
    followersSubTab,
    setFollowersSubTab,
    isEditingAbout,
    setIsEditingAbout,
    coverUrl,
    isUploadingCover,
    profileViewportRef,
    cropImageSrc,
    isAvatarUploading,
    posts,
    postsTotal,
    postsHasMore,
    isPostsLoading,
    isLoadingMorePosts,
    postsLoadMoreError,
    friends,
    isFriendsLoading,
    followers,
    following,
    isFollowersLoading,
    followStats,
    isFollowLoading,
    friendshipStatus,
    requestDirection,
    isFriendLoading,
    isSavingProfile,
    isReportModalOpen,
    setIsReportModalOpen,
    hasOpenedReportModal,
    isQrModalOpen,
    setIsQrModalOpen,
    hasOpenedQrModal,
    sharingPost,
    setSharingPost,
    hasOpenedShareModal,
    confirmDialog,
    setConfirmDialog,
    isConfirmWorking,
    refreshPublicProfile,
    handleLoadMorePosts,
    loadFriends,
    loadFollowersAndFollowing,
    handleCoverChange,
    handleAvatarSelect,
    clearCropImageSrc,
    handleCroppedAvatar,
    handleCreatePost,
    handleDeletePost,
    handleUpdatePost,
    handleToggleSavePost,
    handleSharePost,
    handleToggleReaction,
    handleAddComment,
    handleUpdateComment,
    handleDeleteComment,
    handleToggleFollow,
    handleFriendAction,
    handleCopyProfileLink,
    handleBlockUser,
    handleUnblockUser,
    handleReportSubmit,
    handleSaveProfile,
    executeConfirmDialog,
  } = useProfilePageController({
    currentUser,
    routeProfileId,
    targetUser,
    onUserChange,
    pushToast,
  })

  useEffect(() => {
    setIsLinkCopied(false)
    if (copyFeedbackTimerRef.current !== null) {
      window.clearTimeout(copyFeedbackTimerRef.current)
      copyFeedbackTimerRef.current = null
    }
  }, [displayUser?.id])

  useEffect(() => {
    return () => {
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current)
        copyFeedbackTimerRef.current = null
      }
    }
  }, [])

  if (profileLoadError && !displayUser) {
    return (
      <div className="public-profile-viewport">
        <div className="public-profile-shell">
          <div className="profile-state-card" role="alert">
            <div className="profile-state-icon" aria-hidden="true">
              <UserX size={28} />
            </div>
            <h2 className="profile-state-title">
              {t('profileNotFoundTitle', { defaultValue: 'Không thể mở trang cá nhân' })}
            </h2>
            <p className="profile-state-desc">{profileLoadError}</p>
            {routeProfileId && (
              <span className="profile-state-slug">
                {typeof window !== 'undefined' && window.location.pathname.startsWith('/u/')
                  ? `/u/${routeProfileId}`
                  : `/profile/${routeProfileId}`}
              </span>
            )}
            <div className="profile-state-actions">
              {onBackToMyProfile && (
                <button
                  className="profile-btn profile-btn--primary"
                  onClick={onBackToMyProfile}
                  type="button"
                >
                  <ArrowLeft size={16} />
                  <span>{t('backToMyProfile', { defaultValue: 'Trang cá nhân của tôi' })}</span>
                </button>
              )}
              {onBackToChat && (
                <button
                  className="profile-btn profile-btn--secondary"
                  onClick={onBackToChat}
                  type="button"
                >
                  <MessageSquare size={16} />
                  <span>{t('backToChat', { defaultValue: 'Quay lại trò chuyện' })}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    )
  }

  if ((isProfileLoading && !displayUser) || !displayUser) {
    return (
      <div className="public-profile-viewport" aria-busy="true" aria-label={t('loading', { defaultValue: 'Đang tải thông tin hồ sơ' })}>
        <div className="public-profile-shell">
          <div className="profile-skeleton-wrap">
            <div className="profile-skeleton-cover skeleton-loader" />
            <div className="profile-skeleton-header">
              <div className="profile-skeleton-avatar skeleton-loader" />
              <div className="profile-skeleton-identity">
                <div className="profile-skeleton-line profile-skeleton-line--title skeleton-loader" />
                <div className="profile-skeleton-line profile-skeleton-line--sub skeleton-loader" />
              </div>
              <div className="profile-skeleton-stats">
                <div className="profile-skeleton-stat skeleton-loader" />
                <div className="profile-skeleton-stat skeleton-loader" />
                <div className="profile-skeleton-stat skeleton-loader" />
                <div className="profile-skeleton-stat skeleton-loader" />
              </div>
            </div>
            <div className="profile-skeleton-tabs">
              <div className="profile-skeleton-tab skeleton-loader" />
              <div className="profile-skeleton-tab skeleton-loader" />
              <div className="profile-skeleton-tab skeleton-loader" />
              <div className="profile-skeleton-tab skeleton-loader" />
            </div>
            <div className="profile-skeleton-post skeleton-loader" />
          </div>
        </div>
      </div>
    )
  }

  function handleCopyLinkClick() {
    void handleCopyProfileLink().then((copied) => {
      if (!copied) return
      setIsLinkCopied(true)
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current)
      }
      copyFeedbackTimerRef.current = window.setTimeout(() => {
        setIsLinkCopied(false)
        copyFeedbackTimerRef.current = null
      }, 2000)
    })
  }

  return (
    <div className="public-profile-viewport" ref={profileViewportRef}>
      <section className="public-profile-shell" aria-labelledby="profile-heading">
        {!isOwnProfile && (
          <div className="profile-route-topbar">
            {onBackToMyProfile ? (
              <button
                className="profile-route-action profile-route-back-btn"
                onClick={onBackToMyProfile}
                type="button"
              >
                <span className="profile-route-icon-chip" aria-hidden="true">
                  <ArrowLeft size={14} strokeWidth={2.25} className="profile-route-back-icon" />
                </span>
                <span className="profile-route-btn-label">
                  {t('backToMyProfile', { defaultValue: 'Trang cá nhân của tôi' })}
                </span>
              </button>
            ) : (
              <span />
            )}
            <div className="profile-route-meta">
              <button
                className={`profile-route-action profile-route-copy-btn${isLinkCopied ? ' is-copied' : ''}`}
                onClick={handleCopyLinkClick}
                title={
                  isLinkCopied
                    ? t('copiedProfileUrl', { defaultValue: 'Đã sao chép' })
                    : t('copyProfileUrl', { defaultValue: 'Sao chép liên kết' })
                }
                aria-label={
                  isLinkCopied
                    ? t('copiedProfileUrl', { defaultValue: 'Đã sao chép' })
                    : t('copyProfileUrl', { defaultValue: 'Sao chép liên kết' })
                }
                type="button"
              >
                <span className="profile-route-copy-icon-wrap" aria-hidden="true">
                  {isLinkCopied ? (
                    <Check key="check" size={14} strokeWidth={2.5} className="profile-route-copy-icon is-check" />
                  ) : (
                    <Link2 key="link" size={14} strokeWidth={2.2} className="profile-route-copy-icon" />
                  )}
                </span>
                <span
                  key={isLinkCopied ? 'copied' : 'copy'}
                  className="profile-route-btn-label profile-route-copy-label"
                  aria-live="polite"
                >
                  {isLinkCopied
                    ? t('copiedProfileUrl', { defaultValue: 'Đã sao chép' })
                    : t('copyProfileUrl', { defaultValue: 'Sao chép liên kết' })}
                </span>
              </button>
            </div>
          </div>
        )}

        <div data-tour="profile-avatar-cover">
          <ProfileCover
            coverUrl={coverUrl}
            isOwnProfile={isOwnProfile}
            isUploading={isUploadingCover}
            onCoverChange={handleCoverChange}
          />

          <ProfileHeader
            friendshipStatus={friendshipStatus}
            isAvatarUploading={isAvatarUploading}
            isFollowLoading={isFollowLoading}
            isFollowing={followStats.isFollowing}
            isFriendLoading={isFriendLoading}
            isOwnProfile={isOwnProfile}
            onAvatarChange={handleAvatarSelect}
            onBlockUser={handleBlockUser}
            onCopyProfileLink={handleCopyProfileLink}
            onShowQrCode={isOwnProfile ? () => setIsQrModalOpen(true) : undefined}
            onEditProfile={() => {
              setActiveTab('about')
              setIsEditingAbout(true)
            }}
            onFollowToggle={handleToggleFollow}
            onFriendAction={handleFriendAction}
            onReportUser={() => setIsReportModalOpen(true)}
            onSendMessage={() => onSendMessage?.(displayUser)}
            onStatClick={(tab) => {
              if (tab === 'following') {
                setFollowersSubTab('following')
                setActiveTab('followers')
              } else if (tab === 'followers') {
                setFollowersSubTab('followers')
                setActiveTab('followers')
              } else {
                setActiveTab(tab as TabType)
              }
            }}
            onUnblockUser={handleUnblockUser}
            pushToast={pushToast}
            requestDirection={requestDirection}
            stats={{
              postsCount: postsTotal || posts.length,
              friendsCount: friends.length,
              followersCount: followStats.followersCount,
              followingCount: followStats.followingCount,
            }}
            user={displayUser}
          />
        </div>

        <nav aria-label="Profile tabs" className="profile-nav-tabs" data-tour="profile-nav-tabs" role="tablist">
          <button
            aria-selected={activeTab === 'timeline'}
            className={`profile-nav-tab${activeTab === 'timeline' ? ' profile-nav-tab--active' : ''}`}
            onClick={() => setActiveTab('timeline')}
            role="tab"
            type="button"
          >
            <FileText size={16} />
            <span>{t('tabTimeline', { defaultValue: 'Dòng thời gian' })}</span>
            <span className="profile-nav-tab-badge">{postsTotal || posts.length}</span>
          </button>

          <button
            aria-selected={activeTab === 'about'}
            className={`profile-nav-tab${activeTab === 'about' ? ' profile-nav-tab--active' : ''}`}
            onClick={() => setActiveTab('about')}
            role="tab"
            type="button"
          >
            <IdCard size={16} />
            <span>{t('tabAbout', { defaultValue: 'Giới thiệu' })}</span>
          </button>

          <button
            aria-selected={activeTab === 'media'}
            className={`profile-nav-tab${activeTab === 'media' ? ' profile-nav-tab--active' : ''}`}
            onClick={() => setActiveTab('media')}
            role="tab"
            type="button"
          >
            <Images size={16} />
            <span>{t('tabMedia', { defaultValue: 'Ảnh & Video' })}</span>
            <span className="profile-nav-tab-badge">
              {posts.reduce((sum, p) => sum + (Array.isArray(p.mediaUrls) ? p.mediaUrls.length : 0), 0)}
            </span>
          </button>

          <button
            aria-selected={activeTab === 'friends'}
            className={`profile-nav-tab${activeTab === 'friends' ? ' profile-nav-tab--active' : ''}`}
            onClick={() => setActiveTab('friends')}
            role="tab"
            type="button"
          >
            <Users size={16} />
            <span>{t('tabFriends', { defaultValue: 'Bạn bè' })}</span>
            <span className="profile-nav-tab-badge">{friends.length}</span>
          </button>

          <button
            aria-selected={activeTab === 'followers'}
            className={`profile-nav-tab${activeTab === 'followers' ? ' profile-nav-tab--active' : ''}`}
            onClick={() => setActiveTab('followers')}
            role="tab"
            type="button"
          >
            <Heart size={16} />
            <span>{t('tabFollowers', { defaultValue: 'Người theo dõi' })}</span>
            <span className="profile-nav-tab-badge">{followStats.followersCount}</span>
          </button>
        </nav>

        <div key={activeTab} className="profile-tab-panel ui-tab-pane-enter" role="tabpanel">
          {activeTab === 'timeline' && (
            <TimelineTab
              currentUser={currentUser}
              hasMore={postsHasMore}
              highlightedPostId={
                typeof window !== 'undefined'
                  ? new URLSearchParams(window.location.search).get('post')
                  : null
              }
              isLoading={isPostsLoading}
              isLoadingMore={isLoadingMorePosts}
              loadMoreError={postsLoadMoreError}
              scrollContainerRef={profileViewportRef}
              isOwnProfile={isOwnProfile}
              onAddComment={handleAddComment}
              onCreatePost={handleCreatePost}
              onDeleteComment={handleDeleteComment}
              onDeletePost={handleDeletePost}
              onLoadMore={handleLoadMorePosts}
              onSharePost={handleSharePost}
              onToggleReaction={handleToggleReaction}
              onToggleSavePost={handleToggleSavePost}
              onUpdateComment={handleUpdateComment}
              onUpdatePost={handleUpdatePost}
              posts={posts}
            />
          )}

          {activeTab === 'about' && (
            <Suspense fallback={<ProfileTabSkeleton />}>
              <AboutTab
                isEditing={isEditingAbout}
                isOwnProfile={isOwnProfile}
                isSaving={isSavingProfile}
                onSaveProfile={handleSaveProfile}
                onToggleEdit={setIsEditingAbout}
                user={displayUser}
              />
            </Suspense>
          )}

          {activeTab === 'media' && (
            <Suspense fallback={<ProfileTabSkeleton />}>
              <MediaTab posts={posts} isLoading={isPostsLoading} />
            </Suspense>
          )}

          {activeTab === 'friends' && (
            <Suspense fallback={<ProfileTabSkeleton />}>
              <FriendsTab
                friends={friends}
                isLoading={isFriendsLoading}
                onSendMessage={onSendMessage}
                onViewFriendProfile={onViewUserProfile}
              />
            </Suspense>
          )}

          {activeTab === 'followers' && (
            <Suspense fallback={<ProfileTabSkeleton />}>
              <FollowersTab
                followers={followers}
                following={following}
                initialSubTab={followersSubTab}
                isLoading={isFollowersLoading}
                onToggleFollow={async (user) => {
                  if (!currentUser) return
                  const key = String(user.id)
                  if (pendingFollowIdsRef.current.has(key)) return
                  pendingFollowIdsRef.current.add(key)
                  try {
                    await timelineApi.toggleFollowUser(user.id, currentUser.id)
                    loadFollowersAndFollowing()
                    refreshPublicProfile()
                  } catch (err) {
                    pushToast(err instanceof Error ? err.message : t('friendActionError'), 'error')
                  } finally {
                    pendingFollowIdsRef.current.delete(key)
                  }
                }}
                onViewUserProfile={onViewUserProfile}
              />
            </Suspense>
          )}
        </div>

        {cropImageSrc && (
          <Suspense fallback={null}>
            <AvatarCropper
              imageSrc={cropImageSrc}
              onCancel={clearCropImageSrc}
              onCropped={handleCroppedAvatar}
            />
          </Suspense>
        )}

        {!isOwnProfile &&
          displayUser &&
          !('role' in displayUser && (displayUser.role === 'owner' || displayUser.role === 'admin')) &&
          (isReportModalOpen || hasOpenedReportModal) && (
          <Suspense fallback={null}>
            <ReportUserModal
              isOpen={isReportModalOpen}
              onClose={() => setIsReportModalOpen(false)}
              onSubmit={handleReportSubmit}
              targetUser={displayUser}
            />
          </Suspense>
        )}

        <ConfirmDialog
          dialog={confirmDialog}
          isWorking={isConfirmWorking}
          onCancel={() => setConfirmDialog(null)}
          onConfirm={executeConfirmDialog}
        />

        {isOwnProfile && (isQrModalOpen || hasOpenedQrModal) && (
          <Suspense fallback={null}>
            <UserQrModal
              currentUser={currentUser}
              initialMode="my-qr"
              isOpen={isQrModalOpen}
              onClose={() => setIsQrModalOpen(false)}
              onFriendUpdated={() => void loadFriends()}
              onOpenProfile={(user) => onViewUserProfile?.(user as ContactUser)}
              onSendMessage={onSendMessage}
              pushToast={pushToast}
              targetUser={displayUser}
            />
          </Suspense>
        )}

        {(Boolean(sharingPost) || hasOpenedShareModal) && (
          <Suspense fallback={null}>
            <SharePostModal
              isAuthenticated={Boolean(currentUser)}
              isOpen={Boolean(sharingPost)}
              onClose={() => setSharingPost(null)}
              post={sharingPost}
              pushToast={pushToast}
              shareUrl={
                sharingPost
                  ? buildPostShareUrl(
                      typeof window !== 'undefined' ? window.location.origin : '',
                      displayUser
                        ? buildProfileSlug(displayUser)
                        : sharingPost.authorHandle || sharingPost.userId,
                      sharingPost.id,
                    )
                  : ''
              }
            />
          </Suspense>
        )}
      </section>
    </div>
  )
}
