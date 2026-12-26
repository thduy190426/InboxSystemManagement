import { memo, useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import {
  Bookmark,
  Check,
  Edit3,
  Film,
  Globe,
  Lock,
  MessageCircle,
  Share2,
  Trash2,
  Users,
} from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import { isTimelineVideo } from '../../services/api/timelineMediaClient'
import type { PostPrivacy, PostReactionType, TimelinePost } from '../../types/timeline'
import { parsePostContentHashtags } from '../../utils/postHashtags'
import { buildSearchPath } from '../../utils/searchUtils'
import { AvatarFallback } from '../ui/AvatarFallback'
import { VerifiedBadge } from '../ui/VerifiedBadge'
import type { ConfirmDialogState } from '../ui/ConfirmDialog'
import { PostCommentsSection } from './PostCommentsSection'
import { PostReactionButton } from './PostReactionButton'
import { TimelineProtectedMedia } from './TimelineProtectedMedia'

type PostCardProps = {
  post: TimelinePost
  currentUser: AuthUser | null
  isOwnProfile: boolean
  feedFilter: 'all' | 'saved'
  isHighlighted: boolean
  isCommentsOpen: boolean
  copiedPostId: string | null
  editingCommentId: string | null
  editCommentContent: string
  isUpdatingComment: boolean
  submittingCommentPostId: string | null
  commentInput: string
  commentError: string | null
  setLightboxState: (state: { images: string[]; initialIndex: number } | null) => void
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
  t,
}: PostCardProps) {
  const { i18n } = useTranslation('profile')
  const locale = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en') ? 'en-US' : 'vi-VN'
  const baseCommentsCount =
    typeof post.commentsCount === 'number' ? post.commentsCount : post.comments.length
  const [liveCommentsCount, setLiveCommentsCount] = useState(baseCommentsCount)
  const [hasMountedComments, setHasMountedComments] = useState(isCommentsOpen)

  useEffect(() => {
    setLiveCommentsCount(baseCommentsCount)
  }, [baseCommentsCount, post.id])

  useEffect(() => {
    if (isCommentsOpen) setHasMountedComments(true)
  }, [isCommentsOpen])

  const isAuthor =
    (isOwnProfile && feedFilter === 'all') || String(post.userId) === String(currentUser?.id)
  const isEdited =
    Boolean(post.updatedAt) &&
    new Date(post.updatedAt as string).getTime() - new Date(post.createdAt).getTime() > 5000

  return (
    <article
      className={`timeline-post-card${isHighlighted ? ' timeline-post-card--highlighted' : ''}`}
      id={`post-${post.id}`}
    >
      <header className="post-header-row">
        <div className="post-author-info">
          <AvatarFallback
            className="post-author-avatar"
            name={post.authorName}
            src={post.authorAvatar}
          />
          <div className="post-author-details">
            <div className="post-author-name">
              <span>{post.authorName}</span>
              <VerifiedBadge verified={post.authorVerifiedBadge} role={post.authorRole} size="sm" />
            </div>
            <div className="post-meta-row">
              <span>{formatRelativeTime(post.createdAt)}</span>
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

        {isAuthor && (
          <div style={{ display: 'flex', gap: '4px' }}>
            <button
              aria-label={t('editPost', { defaultValue: 'Chỉnh sửa bài viết' })}
              className="profile-btn profile-btn--ghost"
              onClick={() => startEditingPost(post)}
              style={{ padding: '6px' }}
              title={t('editPost', { defaultValue: 'Chỉnh sửa bài viết' })}
              type="button"
            >
              <Edit3 size={15} />
            </button>
            <button
              aria-label={t('deletePost', { defaultValue: 'Xóa bài viết' })}
              className="profile-btn profile-btn--ghost"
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
              style={{ padding: '6px' }}
              title={t('deletePost', { defaultValue: 'Xóa bài viết' })}
              type="button"
            >
              <Trash2 size={15} />
            </button>
          </div>
        )}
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
                  title={t('searchByHashtag', {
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

      {post.mediaUrls.length > 0 && (
        <div className="post-media-grid">
          {post.mediaUrls.map((mediaUrl, i) => (
            <button
              aria-label={`${t('lightboxTitle', { defaultValue: 'Xem media bài viết' })} ${i + 1}`}
              className="post-media-btn"
              key={`${mediaUrl}-${i}`}
              onClick={() =>
                setLightboxState({
                  images: post.mediaUrls,
                  initialIndex: i,
                })
              }
              type="button"
            >
              {isTimelineVideo(mediaUrl) ? (
                <div className="post-media-video-thumb">
                  <TimelineProtectedMedia mediaUrl={mediaUrl} autoPlayInView />
                  <span className="post-media-video-badge" aria-hidden="true">
                    <Film size={14} />
                  </span>
                </div>
              ) : (
                <TimelineProtectedMedia mediaUrl={mediaUrl} />
              )}
            </button>
          ))}
        </div>
      )}

      <div className="post-actions-bar">
        <PostReactionButton
          postId={post.id}
          reactions={post.reactions}
          currentUserId={currentUser?.id}
          onToggleReaction={onToggleReaction}
          t={t}
        />

        <button
          className="post-action-btn"
          onClick={() => toggleComments(post.id)}
          type="button"
        >
          <MessageCircle size={17} />
          <span>
            {t('commentBtn', { defaultValue: 'Bình luận' })}{' '}
            {liveCommentsCount > 0 && `(${liveCommentsCount})`}
          </span>
        </button>

        <button
          className={`post-action-btn${copiedPostId === post.id ? ' post-action-btn--shared' : ''}`}
          onClick={() => void handleShareClick(post)}
          type="button"
        >
          {copiedPostId === post.id ? <Check size={17} /> : <Share2 size={17} />}
          <span>
            {copiedPostId === post.id
              ? t('postCopiedBtn', { defaultValue: 'Đã sao chép' })
              : t('sharePostBtn', { defaultValue: 'Chia sẻ' })}
          </span>
        </button>

        {currentUser && onToggleSavePost && (
          <button
            aria-pressed={Boolean(post.isSaved)}
            className={`post-action-btn${post.isSaved ? ' post-action-btn--saved' : ''}`}
            onClick={() => void handleToggleSaveClick(post.id)}
            type="button"
          >
            <Bookmark fill={post.isSaved ? 'currentColor' : 'none'} size={17} />
            <span>
              {post.isSaved
                ? t('savedPostBtn', { defaultValue: 'Đã lưu' })
                : t('savePostBtn', { defaultValue: 'Lưu' })}
            </span>
          </button>
        )}
      </div>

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
    </article>
  )
})
