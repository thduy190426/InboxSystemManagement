import type { Dispatch, SetStateAction } from 'react'
import type { TFunction } from 'i18next'
import {
  Bookmark,
  Check,
  Edit3,
  Film,
  Globe,
  Heart,
  Lock,
  MessageCircle,
  Send,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import { isTimelineVideo } from '../../services/api/timelineMediaClient'
import type { PostPrivacy, PostReactionType, TimelinePost } from '../../types/timeline'
import { PROFILE_LIMITS } from '../../utils/profileValidation'
import { AvatarFallback } from '../ui/AvatarFallback'
import type { ConfirmDialogState } from '../ui/ConfirmDialog'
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

export function PostCard({
  post,
  currentUser,
  isOwnProfile,
  feedFilter,
  isHighlighted,
  isCommentsOpen,
  copiedPostId,
  editingCommentId,
  editCommentContent,
  isUpdatingComment,
  submittingCommentPostId,
  commentInput,
  commentError,
  setLightboxState,
  setConfirmDialog,
  setEditingCommentId,
  setEditCommentContent,
  setCommentInputs,
  setCommentErrors,
  formatRelativeTime,
  startEditingPost,
  onDeletePost,
  onToggleReaction,
  toggleComments,
  handleShareClick,
  handleToggleSaveClick,
  onToggleSavePost,
  onUpdateComment,
  onDeleteComment,
  handleSendComment,
  handleSaveCommentEdit,
  t,
}: PostCardProps) {
  const isLiked = post.reactions.some((r) => String(r.userId) === String(currentUser?.id))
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
            <div className="post-author-name">{post.authorName}</div>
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

      {post.content && <div className="post-content-text">{post.content}</div>}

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
                  <TimelineProtectedMedia mediaUrl={mediaUrl} />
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
        <button
          className={`post-action-btn${isLiked ? ' post-action-btn--liked' : ''}`}
          onClick={() => void onToggleReaction(post.id, 'like')}
          type="button"
        >
          <Heart fill={isLiked ? '#ef4444' : 'none'} size={17} />
          <span>
            {t('likeBtn', { defaultValue: 'Thích' })}{' '}
            {post.reactions.length > 0 && `(${post.reactions.length})`}
          </span>
        </button>

        <button
          className="post-action-btn"
          onClick={() => toggleComments(post.id)}
          type="button"
        >
          <MessageCircle size={17} />
          <span>
            {t('commentBtn', { defaultValue: 'Bình luận' })}{' '}
            {post.comments.length > 0 && `(${post.comments.length})`}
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

      {isCommentsOpen && (
        <div className="post-comments-container">
          {post.comments.map((comment) => {
            const isCommentAuthor =
              currentUser && String(comment.userId) === String(currentUser.id)
            const canDeleteComment = isCommentAuthor || isAuthor
            const isEditingThisComment = editingCommentId === comment.id

            return (
              <div className="comment-item-row" key={comment.id}>
                <AvatarFallback
                  className="comment-avatar"
                  name={comment.userName}
                  src={comment.userAvatar}
                />
                <div className="comment-bubble">
                  <div className="comment-bubble-header">
                    <div className="comment-author-name">{comment.userName}</div>
                    {!isEditingThisComment && (isCommentAuthor || canDeleteComment) && (
                      <div className="comment-actions">
                        {isCommentAuthor && onUpdateComment && (
                          <button
                            aria-label={t('editComment', { defaultValue: 'Sửa bình luận' })}
                            className="comment-action-icon"
                            onClick={() => {
                              setEditingCommentId(comment.id)
                              setEditCommentContent(comment.content)
                            }}
                            title={t('editComment', { defaultValue: 'Sửa bình luận' })}
                            type="button"
                          >
                            <Edit3 size={12} />
                          </button>
                        )}
                        {canDeleteComment && onDeleteComment && (
                          <button
                            aria-label={t('deleteComment', { defaultValue: 'Xóa bình luận' })}
                            className="comment-action-icon"
                            onClick={() => {
                              setConfirmDialog({
                                title: t('deleteComment', { defaultValue: 'Xóa bình luận' }),
                                description: t('deleteCommentConfirm', {
                                  defaultValue: 'Bạn có chắc chắn muốn xóa bình luận này không?',
                                }),
                                confirmLabel: t('deleteComment', { defaultValue: 'Xóa' }),
                                cancelLabel: t('cancel', { defaultValue: 'Hủy' }),
                                tone: 'danger',
                                onConfirm: () => onDeleteComment(post.id, comment.id),
                              })
                            }}
                            title={t('deleteComment', { defaultValue: 'Xóa bình luận' })}
                            type="button"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {isEditingThisComment ? (
                    <div className="comment-edit-row">
                      <input
                        className="comment-input-field"
                        disabled={isUpdatingComment}
                        maxLength={PROFILE_LIMITS.COMMENT_CONTENT_MAX}
                        onChange={(e) => setEditCommentContent(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault()
                            void handleSaveCommentEdit(post.id, comment.id)
                          } else if (e.key === 'Escape') {
                            setEditingCommentId(null)
                          }
                        }}
                        type="text"
                        value={editCommentContent}
                      />
                      <button
                        aria-label={t('savePost', { defaultValue: 'Lưu' })}
                        className="comment-send-btn"
                        disabled={isUpdatingComment || !editCommentContent.trim()}
                        onClick={() => void handleSaveCommentEdit(post.id, comment.id)}
                        type="button"
                      >
                        <Check size={14} />
                      </button>
                      <button
                        aria-label={t('cancel', { defaultValue: 'Hủy' })}
                        className="comment-action-icon"
                        disabled={isUpdatingComment}
                        onClick={() => setEditingCommentId(null)}
                        type="button"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ) : (
                    <div className="comment-content-text">{comment.content}</div>
                  )}
                </div>
              </div>
            )
          })}

          {commentError && (
            <div className="pp-field-error" role="alert" style={{ color: '#ef4444', fontSize: '0.8rem' }}>
              {commentError}
            </div>
          )}

          {currentUser && (
            <div className="comment-input-row">
              <input
                aria-label={t('writeComment', { defaultValue: 'Viết bình luận công khai...' })}
                className="comment-input-field"
                disabled={submittingCommentPostId === post.id}
                maxLength={PROFILE_LIMITS.COMMENT_CONTENT_MAX}
                onChange={(e) => {
                  setCommentInputs((prev) => ({
                    ...prev,
                    [post.id]: e.target.value,
                  }))
                  if (commentError) {
                    setCommentErrors((prev) => ({ ...prev, [post.id]: null }))
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void handleSendComment(post.id)
                  }
                }}
                placeholder={t('writeComment', {
                  defaultValue: 'Viết bình luận công khai...',
                })}
                type="text"
                value={commentInput}
              />
              <button
                aria-label={t('commentBtn', { defaultValue: 'Gửi bình luận' })}
                className="comment-send-btn"
                disabled={submittingCommentPostId === post.id || !commentInput.trim()}
                onClick={() => void handleSendComment(post.id)}
                type="button"
              >
                <Send size={14} />
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  )
}
