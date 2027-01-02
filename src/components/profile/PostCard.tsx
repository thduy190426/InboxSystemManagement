import { memo, useCallback, useEffect, useMemo, useState, type Dispatch, type MouseEvent, type SetStateAction } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import {
  Bookmark,
  Check,
  Edit3,
  Eye,
  EyeOff,
  Film,
  Flag,
  Globe,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Share2,
  Tag,
  Trash2,
  UserMinus,
  Users,
  X,
} from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import { toast } from 'sonner'
import { timelineApi } from '../../services/api/timelineApi'
import { isTimelineVideo } from '../../services/api/timelineMediaClient'
import type {
  PostLightboxState,
  PostPrivacy,
  PostReactionType,
  PostTag,
  TimelinePost,
} from '../../types/timeline'
import { parsePostContentHashtags } from '../../utils/postHashtags'
import { buildSearchPath } from '../../utils/searchUtils'
import {
  buildProfileHrefFromTag,
  buildSafePostLocationUrl,
  groupTagsByMediaUrl,
} from '../../utils/postTagsAndLocation'
import { AvatarFallback } from '../ui/AvatarFallback'
import { ContentReportModal } from '../ui/ContentReportModal'
import { VerifiedBadge, isAccountVerified } from '../ui/VerifiedBadge'
import type { ConfirmDialogState } from '../ui/ConfirmDialog'
import {
  computePostReactionSummary,
  getTopReactionTypes,
  getTotalReactionsCount,
} from '../../utils/postReactions'
import { PostCommentsSection } from './PostCommentsSection'
import { PostCommentsModal } from './PostCommentsModal'
import { POST_REACTION_META_MAP, PostReactionButton } from './PostReactionButton'
import { PostReactionsModal } from './PostReactionsModal'
import { TimelineProtectedMedia } from './TimelineProtectedMedia'

type PostCardProps = {
  post: TimelinePost
  currentUser: AuthUser | null
  isOwnProfile: boolean
  feedFilter: 'all' | 'saved' | 'tagged'
  isHighlighted: boolean
  isCommentsOpen: boolean
  copiedPostId: string | null
  editingCommentId: string | null
  editCommentContent: string
  isUpdatingComment: boolean
  submittingCommentPostId: string | null
  commentInput: string
  commentError: string | null
  setLightboxState: (state: PostLightboxState | null) => void
  setConfirmDialog: (dialog: ConfirmDialogState | null) => void
  setEditingCommentId: (id: string | null) => void
  setEditCommentContent: (content: string) => void
  setCommentInputs: Dispatch<SetStateAction<Record<string, string>>>
  setCommentErrors: Dispatch<SetStateAction<Record<string, string | null>>>
  formatRelativeTime: (dateStr: string) => string
  startEditingPost: (post: TimelinePost) => void
  onDeletePost: (postId: string) => Promise<void>
  onToggleReaction: (postId: string, type: PostReactionType) => Promise<void>
  toggleComments: (postId: string) => void
  handleShareClick: (post: TimelinePost) => Promise<void>
  handleToggleSaveClick: (postId: string) => Promise<void>
  onToggleSavePost?: (postId: string) => Promise<void>
  onUpdateComment?: (postId: string, commentId: string, content: string) => Promise<void>
  onDeleteComment?: (postId: string, commentId: string) => Promise<void>
  handleSendComment: (postId: string) => Promise<void>
  handleSaveCommentEdit: (postId: string, commentId: string) => Promise<void>
  onManageMyTag?: (postId: string, action: 'approve' | 'reject' | 'hide' | 'unhide') => Promise<TimelinePost | null | void>
  onRemoveMyTag?: (postId: string) => Promise<TimelinePost | null | void>
  onOpenProfile?: (slug: string) => void
  onOpenPostDetail?: (postId: string) => void
  commentsPresentation?: 'modal' | 'inline'
  t: TFunction<'profile'>
}

function renderPrivacyIcon(p: PostPrivacy, t: TFunction<'profile'>) {
  switch (p) {
    case 'friends':
      return (
        <span title={t('privacyFriends', { defaultValue: 'Bạn bè' })}>
          <Users size={13} />
        </span>
      )
    case 'only_me':
      return (
        <span title={t('privacyOnlyMe', { defaultValue: 'Chỉ mình tôi' })}>
          <Lock size={13} />
        </span>
      )
    default:
      return (
        <span title={t('privacyPublic', { defaultValue: 'Công khai' })}>
          <Globe size={13} />
        </span>
      )
  }
}

export const PostCard = memo(function PostCard({
  post,
  currentUser,
  isOwnProfile,
  feedFilter,
  isHighlighted,
  isCommentsOpen,
  copiedPostId,
  setLightboxState,
  setConfirmDialog,
  formatRelativeTime,
  startEditingPost,
  onDeletePost,
  onToggleReaction,
  toggleComments,
  handleShareClick,
  handleToggleSaveClick,
  onToggleSavePost,
  onManageMyTag,
  onRemoveMyTag,
  onOpenProfile,
  onOpenPostDetail,
  commentsPresentation = 'modal',
  t,
}: PostCardProps) {
  const { i18n } = useTranslation('profile')
  const { t: tCommon } = useTranslation('common')
  const locale = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en') ? 'en-US' : 'vi-VN'
  const baseCommentsCount =
    typeof post.commentsCount === 'number' ? post.commentsCount : post.comments.length
  const [liveCommentsCount, setLiveCommentsCount] = useState(baseCommentsCount)
  const [hasMountedComments, setHasMountedComments] = useState(isCommentsOpen)
  const [focusComposerSignal, setFocusComposerSignal] = useState(0)
  const [hasOpenedReactionsModal, setHasOpenedReactionsModal] = useState(false)
  const [isReactionsModalOpen, setIsReactionsModalOpen] = useState(false)
  const [hasOpenedReportModal, setHasOpenedReportModal] = useState(false)
  const [isReportModalOpen, setIsReportModalOpen] = useState(false)
  const [isTagActionBusy, setIsTagActionBusy] = useState(false)

  const handleCloseCommentsModal = useCallback(() => {
    toggleComments(post.id)
  }, [toggleComments, post.id])

  const handleCloseReactionsModal = useCallback(() => {
    setIsReactionsModalOpen(false)
  }, [])

  const handleCloseReportModal = useCallback(() => {
    setIsReportModalOpen(false)
  }, [])

  const handleTotalCountChange = useCallback((total: number) => {
    setLiveCommentsCount(total)
  }, [])
  const [isFollowingAuthor, setIsFollowingAuthor] = useState(Boolean(post.authorIsFollowing))
  const [isFollowBusy, setIsFollowBusy] = useState(false)

  const postTags = useMemo(() => (Array.isArray(post.tags) ? post.tags : []), [post.tags])
  const mediaTagsByUrl = useMemo(() => groupTagsByMediaUrl(postTags), [postTags])
  const locationUrl = useMemo(() => buildSafePostLocationUrl(post.location), [post.location])

  const reactionSummary = useMemo(
    () => computePostReactionSummary(post.reactions, post.reactionSummary),
    [post.reactions, post.reactionSummary],
  )
  const totalReactionsCount = useMemo(
    () => getTotalReactionsCount(post.reactions, post.reactionsCount, reactionSummary),
    [post.reactions, post.reactionsCount, reactionSummary],
  )
  const topReactionTypes = useMemo(
    () => getTopReactionTypes(reactionSummary, 3),
    [reactionSummary],
  )

  useEffect(() => {
    setLiveCommentsCount(baseCommentsCount)
  }, [baseCommentsCount, post.id])

  useEffect(() => {
    if (isCommentsOpen) setHasMountedComments(true)
  }, [isCommentsOpen])

  useEffect(() => {
    setIsFollowingAuthor(Boolean(post.authorIsFollowing))
  }, [post.authorIsFollowing, post.userId])

  useEffect(() => {
    const handleFollowChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string; isFollowing?: boolean }>).detail
      if (detail?.userId && String(detail.userId) === String(post.userId) && typeof detail.isFollowing === 'boolean') {
        setIsFollowingAuthor(detail.isFollowing)
      }
    }
    window.addEventListener('social:follow-changed', handleFollowChanged)
    return () => window.removeEventListener('social:follow-changed', handleFollowChanged)
  }, [post.userId])

  const isSelfPost = Boolean(currentUser?.id && String(post.userId) === String(currentUser.id))
  const isVerifiedAuthor = isAccountVerified(post.authorVerifiedBadge, post.authorRole)
  const showFollowButton =
    Boolean(currentUser?.id) &&
    !isSelfPost &&
    (isVerifiedAuthor || post.authorIsFriend === false)

  const handleToggleAuthorFollow = async (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
    if (!currentUser?.id || isSelfPost || isFollowBusy) return
    const previous = isFollowingAuthor
    setIsFollowBusy(true)
    setIsFollowingAuthor(!previous)
    try {
      const res = await timelineApi.toggleFollowUser(post.userId, currentUser.id)
      setIsFollowingAuthor(res.isFollowing)
      window.dispatchEvent(
        new CustomEvent('social:follow-changed', {
          detail: { userId: String(post.userId), isFollowing: res.isFollowing },
        }),
      )
      toast.success(
        res.isFollowing
          ? t('followedSuccess', { name: post.authorName, defaultValue: `Đã theo dõi ${post.authorName}` })
          : t('unfollowedSuccess', { name: post.authorName, defaultValue: `Đã bỏ theo dõi ${post.authorName}` }),
      )
    } catch (err) {
      setIsFollowingAuthor(previous)
      toast.error(
        err instanceof Error
          ? err.message
          : tCommon('api.followUpdateErr', { defaultValue: 'Không thể cập nhật trạng thái theo dõi' }),
      )
    } finally {
      setIsFollowBusy(false)
    }
  }

  const isAuthor =
    (isOwnProfile && feedFilter === 'all') || String(post.userId) === String(currentUser?.id)
  const isEdited =
    Boolean(post.updatedAt) &&
    new Date(post.updatedAt as string).getTime() - new Date(post.createdAt).getTime() > 5000

  const authorSlug = String(post.authorHandle || post.userId || '').trim()
  const profileHref = authorSlug ? `/profile/${encodeURIComponent(authorSlug)}` : ''
  const postDetailHref = `/post/${encodeURIComponent(post.id)}`

  const isPlainLeftClick = (event: MouseEvent<HTMLAnchorElement>) =>
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey

  const closeModalIfOpen = () => {
    if (commentsPresentation === 'modal' && isCommentsOpen) {
      toggleComments(post.id)
    }
  }

  const handleAuthorClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!profileHref || !isPlainLeftClick(event)) return
    event.preventDefault()
    event.stopPropagation()
    closeModalIfOpen()
    if (window.location.pathname === profileHref) return
    if (onOpenProfile) {
      onOpenProfile(authorSlug)
      return
    }
    window.history.pushState(null, '', profileHref)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }

  const handlePostDetailClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isPlainLeftClick(event)) return
    event.preventDefault()
    event.stopPropagation()
    closeModalIfOpen()
    if (window.location.pathname === postDetailHref) return
    if (onOpenPostDetail) {
      onOpenPostDetail(post.id)
      return
    }
    window.history.pushState(null, '', postDetailHref)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }

  const authorProfileLabel = t('reactions.viewProfile', {
    name: post.authorName,
    defaultValue: `Xem trang cá nhân của ${post.authorName}`,
  })
  const postDetailLabel = tCommon('feed.openPostDetail', {
    defaultValue: 'Xem chi tiết bài viết',
  })

  const handleTagLinkClick = (event: MouseEvent<HTMLAnchorElement>, tag: PostTag) => {
    const href = buildProfileHrefFromTag(tag)
    if (!href || !isPlainLeftClick(event)) return
    event.preventDefault()
    event.stopPropagation()
    closeModalIfOpen()
    const slug = String(tag.userHandle || tag.userId || '').trim()
    if (window.location.pathname === href) return
    if (onOpenProfile && slug) {
      onOpenProfile(slug)
      return
    }
    window.history.pushState(null, '', href)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }

  const runMyTagAction = async (action: 'approve' | 'reject' | 'hide' | 'unhide' | 'remove') => {
    if (isTagActionBusy) return
    setIsTagActionBusy(true)
    try {
      if (action === 'remove') {
        await onRemoveMyTag?.(post.id)
      } else {
        await onManageMyTag?.(post.id, action)
      }
    } finally {
      setIsTagActionBusy(false)
    }
  }

  const renderPostBody = (mode: 'card' | 'modal') => (
    <>
      {post.myTag && post.myTag.status === 'pending' && (onManageMyTag || onRemoveMyTag) && (
        <div className="post-my-tag-banner is-pending">
          <div className="post-my-tag-banner__copy">
            <Tag size={14} />
            <span>
              {t('tagReviewBannerText', {
                defaultValue: 'Bạn được gắn thẻ trong bài viết này. Hãy xét duyệt trước khi hiển thị công khai.',
              })}
            </span>
          </div>
          <div className="post-my-tag-banner__actions">
            {onManageMyTag && (
              <>
                <button
                  className="post-my-tag-btn is-primary"
                  disabled={isTagActionBusy}
                  onClick={() => void runMyTagAction('approve')}
                  type="button"
                >
                  <Check size={13} />
                  <span>{t('tagApproveBtn', { defaultValue: 'Duyệt thẻ' })}</span>
                </button>
                <button
                  className="post-my-tag-btn"
                  disabled={isTagActionBusy}
                  onClick={() => void runMyTagAction('reject')}
                  type="button"
                >
                  <X size={13} />
                  <span>{t('tagRejectBtn', { defaultValue: 'Từ chối' })}</span>
                </button>
              </>
            )}
            {onRemoveMyTag && (
              <button
                className="post-my-tag-btn is-danger"
                disabled={isTagActionBusy}
                onClick={() => void runMyTagAction('remove')}
                type="button"
              >
                <UserMinus size={13} />
                <span>{t('tagRemoveSelfBtn', { defaultValue: 'Gỡ thẻ' })}</span>
              </button>
            )}
          </div>
        </div>
      )}

      <header className="post-header-row">
        <div className="post-author-info">
          {profileHref ? (
            <a
              aria-label={authorProfileLabel}
              className="post-author-avatar-link"
              href={profileHref}
              onClick={handleAuthorClick}
              title={authorProfileLabel}
            >
              <AvatarFallback
                className="post-author-avatar"
                name={post.authorName}
                src={post.authorAvatar}
              />
            </a>
          ) : (
            <AvatarFallback
              className="post-author-avatar"
              name={post.authorName}
              src={post.authorAvatar}
            />
          )}
          <div className="post-author-details">
            <div className="post-author-name post-author-name--wrap">
              {profileHref ? (
                <a
                  className="post-author-name-link"
                  href={profileHref}
                  onClick={handleAuthorClick}
                >
                  {post.authorName}
                </a>
              ) : (
                <span>{post.authorName}</span>
              )}
              <VerifiedBadge verified={post.authorVerifiedBadge} role={post.authorRole} size="sm" />
              {showFollowButton && (
                <span className="post-author-follow-wrap">
                  <span className="post-author-follow-dot" aria-hidden="true">·</span>
                  <button
                    type="button"
                    className={`post-author-follow-btn${isFollowingAuthor ? ' is-following' : ''}`}
                    disabled={isFollowBusy}
                    aria-pressed={isFollowingAuthor}
                    title={
                      isFollowingAuthor
                        ? t('unfollowBtn', { defaultValue: 'Bỏ theo dõi' })
                        : t('followBtn', { defaultValue: 'Theo dõi' })
                    }
                    onClick={(e) => void handleToggleAuthorFollow(e)}
                  >
                    {isFollowBusy ? <Loader2 size={11} className="animate-spin" aria-hidden="true" /> : null}
                    <span>
                      {isFollowingAuthor
                        ? t('followingBtn', { defaultValue: 'Đang theo dõi' })
                        : t('followBtn', { defaultValue: 'Theo dõi' })}
                    </span>
                  </button>
                </span>
              )}
              {postTags.length > 0 && (
                <span className="post-header-context">
                  <span>{t('postWithPrefix', { defaultValue: 'cùng với' })}</span>{' '}
                  {postTags.map((tag, idx) => {
                    const tagHref = buildProfileHrefFromTag(tag)
                    const sep =
                      idx === postTags.length - 1
                        ? ''
                        : idx === postTags.length - 2
                          ? ` ${t('postAndConnector', { defaultValue: 'và' })} `
                          : ', '
                    return (
                      <span key={tag.id} className="post-inline-tag-item">
                        <a
                          className="post-inline-tag-link"
                          href={tagHref}
                          onClick={(e) => handleTagLinkClick(e, tag)}
                        >
                          {tag.userName}
                        </a>
                        {tag.status === 'pending' && (
                          <span className="post-tag-status-pill is-pending">
                            {t('tagStatusPending', { defaultValue: 'Chờ duyệt' })}
                          </span>
                        )}
                        {sep}
                      </span>
                    )
                  })}
                </span>
              )}
              {post.location?.name && locationUrl && (
                <span className="post-header-context">
                  <span>{t('postAtPrefix', { defaultValue: 'tại' })}</span>{' '}
                  <a
                    className="post-location-link"
                    href={locationUrl}
                    onClick={(e) => e.stopPropagation()}
                    rel="noopener noreferrer"
                    target="_blank"
                    title={post.location.address || post.location.name}
                  >
                    <MapPin size={12} aria-hidden="true" />
                    <span>{post.location.name}</span>
                  </a>
                </span>
              )}
            </div>
            <div className="post-meta-row">
              <a
                aria-label={`${formatRelativeTime(post.createdAt)} — ${postDetailLabel}`}
                className="post-meta-link"
                href={postDetailHref}
                onClick={handlePostDetailClick}
                title={postDetailLabel}
              >
                {formatRelativeTime(post.createdAt)}
              </a>
              <span>•</span>
              {renderPrivacyIcon(post.privacy, t)}
              {isEdited && (
                <>
                  <span>•</span>
                  <span className="post-edited-tag">
                    {t('postEditedTag', { defaultValue: 'Đã chỉnh sửa' })}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {isAuthor ? (
          <div style={{ display: 'flex', gap: '4px' }}>
            <button
              aria-label={t('editPost', { defaultValue: 'Chỉnh sửa bài viết' })}
              className="profile-btn profile-btn--ghost post-header-action-btn"
              onClick={() => startEditingPost(post)}
              title={t('editPost', { defaultValue: 'Chỉnh sửa bài viết' })}
              type="button"
            >
              <Edit3 size={15} />
            </button>
            <button
              aria-label={t('deletePost', { defaultValue: 'Xóa bài viết' })}
              className="profile-btn profile-btn--ghost post-header-action-btn"
              onClick={() => {
                setConfirmDialog({
                  title: t('deletePost', { defaultValue: 'Xóa bài viết' }),
                  description: t('deletePostConfirm', {
                    defaultValue: 'Bạn có chắc chắn muốn xóa bài viết này không?',
                  }),
                  confirmLabel: t('deletePost', { defaultValue: 'Xóa bài viết' }),
                  cancelLabel: t('cancel', { defaultValue: 'Hủy' }),
                  tone: 'danger',
                  onConfirm: () => onDeletePost(post.id),
                })
              }}
              title={t('deletePost', { defaultValue: 'Xóa bài viết' })}
              type="button"
            >
              <Trash2 size={15} />
            </button>
          </div>
        ) : currentUser ? (
          <div style={{ display: 'flex', gap: '4px' }}>
            <button
              aria-haspopup="dialog"
              aria-label={t('contentReport.reportPostAction', { defaultValue: 'Báo cáo bài viết' })}
              className="profile-btn profile-btn--ghost post-header-action-btn"
              onClick={() => {
                setHasOpenedReportModal(true)
                setIsReportModalOpen(true)
              }}
              title={t('contentReport.reportPostAction', { defaultValue: 'Báo cáo bài viết' })}
              type="button"
            >
              <Flag size={15} />
            </button>
          </div>
        ) : null}
      </header>

      {post.content && (
        <div className="post-content-text">
          {parsePostContentHashtags(post.content).map((token, idx) => {
            if (token.type === 'hashtag') {
              const targetUrl = buildSearchPath(token.value, 'posts')
              return (
                <a
                  key={`${post.id}-ht-${idx}`}
                  href={targetUrl}
                  className="post-hashtag-link"
                  aria-label={t('searchByHashtag', {
                    tag: token.value,
                    defaultValue: `Tìm bài viết với ${token.value}`,
                  })}
                  onClick={(event) => {
                    if (
                      event.defaultPrevented ||
                      event.button !== 0 ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    ) {
                      return
                    }
                    event.preventDefault()
                    event.stopPropagation()
                    closeModalIfOpen()
                    window.history.pushState(null, '', targetUrl)
                    window.dispatchEvent(new PopStateEvent('popstate'))
                  }}
                >
                  {token.value}
                </a>
              )
            }
            return token.value
          })}
        </div>
      )}

      {post.mediaUrls.length > 0 && (() => {
        const mediaCount = post.mediaUrls.length
        const maxVisibleMedia = 5
        const visibleMedia = mediaCount > maxVisibleMedia ? post.mediaUrls.slice(0, maxVisibleMedia) : post.mediaUrls
        const overflowCount = Math.max(0, mediaCount - maxVisibleMedia)
        const mediaLayout = mediaCount >= 5 ? '5' : String(mediaCount)
        return (
          <div className="post-media-grid" data-layout={mediaLayout}>
            {visibleMedia.map((mediaUrl, i) => {
              const mediaTags = mediaTagsByUrl.get(mediaUrl) || []
              const showMoreOverlay = overflowCount > 0 && i === visibleMedia.length - 1
              return (
                <button
                  aria-label={
                    showMoreOverlay
                      ? `${t('lightboxTitle', { defaultValue: 'Xem media bài viết' })} ${i + 1} (${t('moreMediaCount', {
                          count: overflowCount,
                          defaultValue: `Còn ${overflowCount} ảnh/video khác`,
                        })})`
                      : `${t('lightboxTitle', { defaultValue: 'Xem media bài viết' })} ${i + 1}`
                  }
                  className={`post-media-btn${showMoreOverlay ? ' has-more-overlay' : ''}`}
                  key={`${mediaUrl}-${i}`}
                  onClick={() =>
                    setLightboxState({
                      images: post.mediaUrls,
                      initialIndex: i,
                      tagsByUrl: mediaTagsByUrl,
                      post,
                    })
                  }
                  type="button"
                >
                  {isTimelineVideo(mediaUrl) ? (
                    <div className="post-media-video-thumb">
                      <TimelineProtectedMedia
                        mediaUrl={mediaUrl}
                        autoPlayInView={mode === 'card' && !showMoreOverlay}
                      />
                      {!showMoreOverlay && (
                        <span className="post-media-video-badge" aria-hidden="true">
                          <Film size={14} />
                        </span>
                      )}
                    </div>
                  ) : (
                    <TimelineProtectedMedia mediaUrl={mediaUrl} />
                  )}
                  {mediaTags.length > 0 && !showMoreOverlay && (
                    <span
                      className="post-media-tag-badge"
                      title={mediaTags.map((item) => item.userName).join(', ')}
                    >
                      <Tag size={11} />
                      <span>{mediaTags.length}</span>
                    </span>
                  )}
                  {showMoreOverlay && (
                    <span className="post-media-more-overlay" aria-hidden="true">
                      <span>+{overflowCount}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )
      })()}

      {post.myTag && post.myTag.status === 'approved' && (onManageMyTag || onRemoveMyTag) && (
        <div className="post-my-tag-banner is-approved">
          <div className="post-my-tag-banner__copy">
            <Tag size={13} />
            <span>
              {post.myTag.isHiddenFromProfile
                ? t('tagHiddenFromProfileLabel', { defaultValue: 'Đã ẩn bài viết này khỏi trang cá nhân của bạn.' })
                : t('tagOnProfileLabel', { defaultValue: 'Bạn đang được gắn thẻ trong bài viết này.' })}
            </span>
          </div>
          <div className="post-my-tag-banner__actions">
            {onManageMyTag && (
              <button
                className="post-my-tag-btn"
                disabled={isTagActionBusy}
                onClick={() => void runMyTagAction(post.myTag?.isHiddenFromProfile ? 'unhide' : 'hide')}
                type="button"
              >
                {post.myTag.isHiddenFromProfile ? <Eye size={13} /> : <EyeOff size={13} />}
                <span>
                  {post.myTag.isHiddenFromProfile
                    ? t('tagShowOnProfileBtn', { defaultValue: 'Hiện trên trang cá nhân' })
                    : t('tagHideFromProfileBtn', { defaultValue: 'Ẩn khỏi trang cá nhân' })}
                </span>
              </button>
            )}
            {onRemoveMyTag && (
              <button
                className="post-my-tag-btn is-danger"
                disabled={isTagActionBusy}
                onClick={() => void runMyTagAction('remove')}
                type="button"
              >
                <UserMinus size={13} />
                <span>{t('tagRemoveSelfBtn', { defaultValue: 'Gỡ thẻ' })}</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="post-actions-bar">
        <div className="post-actions-left">
          <PostReactionButton
            postId={post.id}
            reactions={post.reactions}
            totalCount={totalReactionsCount}
            currentUserId={currentUser?.id}
            onToggleReaction={onToggleReaction}
            t={t}
          />

          <button
            aria-expanded={mode === 'modal' ? undefined : isCommentsOpen}
            aria-haspopup={mode === 'card' && commentsPresentation === 'modal' ? 'dialog' : undefined}
            aria-label={
              liveCommentsCount > 0
                ? `${t('commentBtn', { defaultValue: 'Bình luận' })}, ${liveCommentsCount}`
                : t('commentBtn', { defaultValue: 'Bình luận' })
            }
            className={`post-action-btn${mode === 'card' && isCommentsOpen ? ' post-action-btn--active' : ''}`}
            onClick={() => {
              if (mode === 'modal') {
                setFocusComposerSignal((prev) => prev + 1)
                return
              }
              toggleComments(post.id)
            }}
            title={t('commentBtn', { defaultValue: 'Bình luận' })}
            type="button"
          >
            <MessageCircle size={19} strokeWidth={1.75} aria-hidden="true" />
            {liveCommentsCount > 0 && <span className="post-action-count">{liveCommentsCount}</span>}
          </button>

          <button
            aria-label={
              copiedPostId === post.id
                ? t('postCopiedBtn', { defaultValue: 'Đã sao chép' })
                : t('sharePostBtn', { defaultValue: 'Chia sẻ' })
            }
            className={`post-action-btn post-action-btn--icon${copiedPostId === post.id ? ' post-action-btn--shared' : ''}`}
            onClick={() => void handleShareClick(post)}
            title={
              copiedPostId === post.id
                ? t('postCopiedBtn', { defaultValue: 'Đã sao chép' })
                : t('sharePostBtn', { defaultValue: 'Chia sẻ' })
            }
            type="button"
          >
            {copiedPostId === post.id ? (
              <Check size={19} strokeWidth={2} aria-hidden="true" />
            ) : (
              <Share2 size={19} strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>

          {currentUser && onToggleSavePost && (
            <button
              aria-label={
                post.isSaved
                  ? t('savedPostBtn', { defaultValue: 'Đã lưu' })
                  : t('savePostBtn', { defaultValue: 'Lưu' })
              }
              aria-pressed={Boolean(post.isSaved)}
              className={`post-action-btn post-action-btn--icon${post.isSaved ? ' post-action-btn--saved' : ''}`}
              onClick={() => void handleToggleSaveClick(post.id)}
              title={
                post.isSaved
                  ? t('savedPostBtn', { defaultValue: 'Đã lưu' })
                  : t('savePostBtn', { defaultValue: 'Lưu' })
              }
              type="button"
            >
              <Bookmark
                fill={post.isSaved ? 'currentColor' : 'none'}
                size={19}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          )}
        </div>

        {totalReactionsCount > 0 && topReactionTypes.length > 0 && (
          <button
            aria-label={t('reactions.summaryLabel', {
              count: totalReactionsCount,
              defaultValue: `Xem ${totalReactionsCount} lượt bày tỏ cảm xúc`,
            })}
            className="post-reactions-summary-btn"
            onClick={() => {
              setHasOpenedReactionsModal(true)
              setIsReactionsModalOpen(true)
            }}
            title={t('reactions.summaryLabel', {
              count: totalReactionsCount,
              defaultValue: `Xem ${totalReactionsCount} lượt bày tỏ cảm xúc`,
            })}
            type="button"
          >
            <span className="post-reactions-badge-stack" aria-hidden="true">
              {topReactionTypes.map((type, idx) => {
                const meta = POST_REACTION_META_MAP.get(type)
                if (!meta) return null
                return (
                  <span
                    className={`post-reactions-badge-circle ${meta.colorClass}`}
                    key={type}
                    style={{ zIndex: topReactionTypes.length - idx }}
                  >
                    {meta.emoji}
                  </span>
                )
              })}
            </span>
          </button>
        )}
      </div>
    </>
  )

  return (
    <article
      className={`timeline-post-card${isHighlighted ? ' timeline-post-card--highlighted' : ''}`}
      id={`post-${post.id}`}
    >
      {renderPostBody('card')}

      {hasOpenedReactionsModal ? (
        <PostReactionsModal
          currentUserId={currentUser?.id}
          initialSummary={reactionSummary}
          initialTotalCount={totalReactionsCount}
          isOpen={isReactionsModalOpen}
          onClose={handleCloseReactionsModal}
          postId={post.id}
          t={t}
        />
      ) : null}

      {hasOpenedReportModal ? (
        <ContentReportModal
          isOpen={isReportModalOpen}
          targetType="post"
          targetPreview={post.content}
          onClose={handleCloseReportModal}
          onSubmit={async (reason) => {
            try {
              const res = await timelineApi.reportPost(post.id, reason)
              toast.success(
                res.message || t('contentReport.sentSuccess', { defaultValue: 'Đã gửi báo cáo thành công' }),
              )
            } catch (err) {
              toast.error(
                err instanceof Error
                  ? err.message
                  : t('contentReport.sentError', { defaultValue: 'Không thể gửi báo cáo' }),
              )
              throw err
            }
          }}
        />
      ) : null}

      {commentsPresentation === 'inline' ? (
        <div
          aria-hidden={!isCommentsOpen}
          className={`ppc-collapse ${isCommentsOpen ? 'is-open' : ''}`}
        >
          <div className="ppc-collapse-inner">
            {hasMountedComments ? (
              <PostCommentsSection
                currentUser={currentUser}
                initialTotalCount={liveCommentsCount}
                locale={locale}
                onTotalCountChange={(total) => setLiveCommentsCount(total)}
                postAuthorId={String(post.userId)}
                postId={post.id}
                setConfirmDialog={setConfirmDialog}
                t={t}
              />
            ) : null}
          </div>
        </div>
      ) : hasMountedComments ? (
        <PostCommentsModal
          currentUser={currentUser}
          focusComposerSignal={focusComposerSignal}
          formatRelativeTime={formatRelativeTime}
          isNestedModalOpen={isReactionsModalOpen || isReportModalOpen}
          isOpen={isCommentsOpen}
          liveCommentsCount={liveCommentsCount}
          locale={locale}
          onClose={handleCloseCommentsModal}
          onTotalCountChange={handleTotalCountChange}
          post={post}
          renderPostContent={() => renderPostBody('modal')}
          setConfirmDialog={setConfirmDialog}
          t={t}
        />
      ) : null}
    </article>
  )
})
