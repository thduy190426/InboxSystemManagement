import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  Globe,
  Loader2,
  Lock,
  MessageCircle,
  RefreshCw,
  SendHorizontal,
  Share2,
  ThumbsUp,
  Trash2,
  Users,
} from 'lucide-react'
import type { TFunction } from 'i18next'
import type { AuthUser } from '../../services/api/authApi'
import type {
  PostMediaInteractionsResponse,
  PostReactionType,
  TimelinePost,
} from '../../types/timeline'
import {
  computePostReactionSummary,
  getTopReactionTypes,
  getTotalReactionsCount,
} from '../../utils/postReactions'
import { parsePostContentHashtags } from '../../utils/postHashtags'
import { buildSearchPath } from '../../utils/searchUtils'
import { formatCommentTime } from '../../utils/messageComments'
import { AvatarFallback } from '../ui/AvatarFallback'
import { VerifiedBadge } from '../ui/VerifiedBadge'
import type { ConfirmDialogState } from '../ui/ConfirmDialog'
import { PostCommentsSection } from './PostCommentsSection'
import {
  POST_REACTION_META_MAP,
  POST_REACTION_OPTIONS,
  PostReactionButton,
} from './PostReactionButton'

export type ViewerInteractionScope = 'photo' | 'post'

type PostMediaInteractionPanelProps = {
  post: TimelinePost
  mediaId: number | null
  mediaIndex: number
  mediaCount: number
  isVideo?: boolean
  scope: ViewerInteractionScope
  onChangeScope: (scope: ViewerInteractionScope) => void
  currentUser: AuthUser | null
  locale: string
  mediaData: PostMediaInteractionsResponse | null
  isLoadingMediaData: boolean
  mediaDataError: string | null
  onRetryMediaData: () => void
  onReactToPhoto: (type: PostReactionType) => Promise<void>
  onSubmitPhotoComment: (content: string) => Promise<void>
  onDeletePhotoComment: (commentId: string) => Promise<void>
  onLoadMorePhotoComments: () => Promise<void>
  isLoadingMoreComments: boolean
  onTogglePostReaction?: (postId: string, type: PostReactionType) => Promise<void>
  onSharePhoto: () => void
  onSharePost?: (post: TimelinePost) => void
  onOpenProfile?: (slug: string) => void
  onPostCommentCountChange?: (totalCount: number) => void
  onCloseViewer: () => void
  onNavigateHref?: (href: string) => void
  t: TFunction<'profile'>
}

export function PostMediaInteractionPanel({
  post,
  mediaId,
  mediaIndex,
  mediaCount,
  isVideo = false,
  scope,
  onChangeScope,
  currentUser,
  locale,
  mediaData,
  isLoadingMediaData,
  mediaDataError,
  onRetryMediaData,
  onReactToPhoto,
  onSubmitPhotoComment,
  onDeletePhotoComment,
  onLoadMorePhotoComments,
  isLoadingMoreComments,
  onTogglePostReaction,
  onSharePhoto,
  onSharePost,
  onOpenProfile,
  onPostCommentCountChange,
  onCloseViewer,
  onNavigateHref,
  t,
}: PostMediaInteractionPanelProps) {
  const [commentText, setCommentText] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const pickerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const longPressTimerRef = useRef<number | null>(null)
  const didLongPressRef = useRef(false)

  const clearPickerTimers = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }

  useEffect(() => clearPickerTimers, [])

  const schedulePickerOpen = () => {
    if (!currentUser) return
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (pickerOpen || openTimerRef.current !== null) return
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null
      setPickerOpen(true)
    }, 180)
  }

  const schedulePickerClose = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setPickerOpen(false)
    }, 240)
  }

  const handleTouchStartLike = () => {
    if (!currentUser) return
    didLongPressRef.current = false
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
    }
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null
      didLongPressRef.current = true
      setPickerOpen(true)
    }, 400)
  }

  const handleTouchEndLike = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }

  const effectiveScope: ViewerInteractionScope = mediaId ? scope : 'post'
  const captionTokens = useMemo(
    () => (post.content ? parsePostContentHashtags(post.content) : []),
    [post.content],
  )

  useEffect(() => {
    if (!pickerOpen) return
    const handleOutside = (event: PointerEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setPickerOpen(false)
      }
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setPickerOpen(false)
      }
    }
    document.addEventListener('pointerdown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('pointerdown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [pickerOpen])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = commentText.trim()
    if (!trimmed || isSubmitting) return
    setIsSubmitting(true)
    try {
      await onSubmitPhotoComment(trimmed)
      setCommentText('')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDeleteComment = async (commentId: string) => {
    setDeletingCommentId(commentId)
    try {
      await onDeletePhotoComment(commentId)
    } finally {
      setDeletingCommentId(null)
    }
  }

  const privacyIcon =
    post.privacy === 'only_me' ? (
      <Lock size={12} />
    ) : post.privacy === 'friends' ? (
      <Users size={12} />
    ) : (
      <Globe size={12} />
    )

  const photoMyMeta = mediaData?.myReaction
    ? POST_REACTION_META_MAP.get(mediaData.myReaction) ?? null
    : null
  const photoTopEmojis = mediaData
    ? getTopReactionTypes(mediaData.reactionSummary || {}, 3).map(
        (type) => POST_REACTION_META_MAP.get(type)?.emoji || '👍',
      )
    : []

  const postReactionSummary = computePostReactionSummary(post.reactions, post.reactionSummary)
  const postReactionsTotal = getTotalReactionsCount(post.reactions, post.reactionsCount)
  const postTopEmojis = getTopReactionTypes(postReactionSummary, 3).map(
    (type) => POST_REACTION_META_MAP.get(type)?.emoji || '👍',
  )

  return (
    <div className="pmv-panel">
      <div className="pmv-panel-header">
        <button
          type="button"
          className="pmv-author-btn"
          onClick={() => {
            if (onOpenProfile) {
              onCloseViewer()
              onOpenProfile(post.authorHandle || post.userId)
            }
          }}
        >
          <AvatarFallback
            src={post.authorAvatar}
            name={post.authorName}
            style={{ width: 40, height: 40, flexShrink: 0 }}
          />
          <div className="pmv-author-meta">
            <span className="pmv-author-name">
              {post.authorName}
              <VerifiedBadge verified={post.authorVerifiedBadge} role={post.authorRole} size="sm" />
            </span>
            <span className="pmv-author-sub">
              <span>{formatCommentTime(post.createdAt, locale)}</span>
              <span>·</span>
              {privacyIcon}
            </span>
          </div>
        </button>
      </div>

      {post.content ? (
        <div className="pmv-caption-box">
          {captionTokens.map((token, idx) => {
            if (token.type === 'hashtag') {
              const targetUrl = buildSearchPath(token.value, 'posts')
              return (
                <a
                  key={`${post.id}-mv-ht-${idx}`}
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
                    if (onNavigateHref) {
                      onNavigateHref(targetUrl)
                    } else {
                      onCloseViewer()
                      window.history.pushState(null, '', targetUrl)
                      window.dispatchEvent(new PopStateEvent('popstate'))
                    }
                  }}
                >
                  {token.value}
                </a>
              )
            }
            return token.value
          })}
        </div>
      ) : null}

      {effectiveScope === 'photo' ? (
        <>
          <div className="pmv-stats-bar">
            <span className="pmv-reaction-emojis">
              {photoTopEmojis.map((emoji, idx) => (
                <span key={`${emoji}-${idx}`}>{emoji}</span>
              ))}
              <span>
                {mediaData?.reactionsCount ?? 0}{' '}
                {t('mediaViewer.reactionsLabel', { defaultValue: 'lượt thích' })}
              </span>
            </span>
            <span>
              {mediaData?.commentsCount ?? 0}{' '}
              {t('mediaViewer.commentsLabel', { defaultValue: 'bình luận' })}
            </span>
          </div>

          <div className="pmv-actions-row">
            <div
              className="pmv-action-wrap"
              ref={pickerRef}
              onMouseEnter={schedulePickerOpen}
              onMouseLeave={schedulePickerClose}
            >
              {currentUser && (
                <div
                  className={`pmv-reaction-picker${pickerOpen ? ' is-open' : ''}`}
                  role="toolbar"
                  aria-label={t('reactions.pickerLabel', { defaultValue: 'Chọn cảm xúc' })}
                  aria-hidden={!pickerOpen}
                  onMouseEnter={schedulePickerOpen}
                  onMouseLeave={schedulePickerClose}
                >
                  {POST_REACTION_OPTIONS.map((opt, idx) => {
                    const label = t(opt.labelKey, { defaultValue: opt.defaultLabel })
                    const isSelected = mediaData?.myReaction === opt.type
                    return (
                      <button
                        key={opt.type}
                        type="button"
                        className={`pmv-reaction-emoji-btn${isSelected ? ' is-selected' : ''}`}
                        style={{ transitionDelay: pickerOpen ? `${idx * 22}ms` : '0ms' }}
                        title={label}
                        aria-label={label}
                        aria-pressed={isSelected}
                        onClick={(event) => {
                          event.stopPropagation()
                          clearPickerTimers()
                          setPickerOpen(false)
                          void onReactToPhoto(opt.type)
                        }}
                      >
                        <span className="pmv-reaction-emoji" aria-hidden="true">
                          {opt.emoji}
                        </span>
                        <span className="pmv-reaction-tooltip" aria-hidden="true">
                          {label}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
              <button
                type="button"
                className={`pmv-action-btn${photoMyMeta ? ' is-active' : ''}`}
                disabled={!currentUser}
                aria-expanded={pickerOpen}
                aria-pressed={Boolean(photoMyMeta)}
                onTouchStart={handleTouchStartLike}
                onTouchEnd={handleTouchEndLike}
                onTouchCancel={handleTouchEndLike}
                onClick={() => {
                  if (didLongPressRef.current) {
                    didLongPressRef.current = false
                    return
                  }
                  clearPickerTimers()
                  setPickerOpen(false)
                  void onReactToPhoto(mediaData?.myReaction || 'like')
                }}
              >
                {photoMyMeta ? <span>{photoMyMeta.emoji}</span> : <ThumbsUp size={15} />}
                <span>
                  {photoMyMeta
                    ? t(photoMyMeta.labelKey, { defaultValue: photoMyMeta.defaultLabel })
                    : t('reactions.like', { defaultValue: 'Thích' })}
                </span>
              </button>
            </div>

            <button
              type="button"
              className="pmv-action-btn"
              onClick={() => inputRef.current?.focus()}
            >
              <MessageCircle size={15} />
              <span>{t('comment', { defaultValue: 'Bình luận' })}</span>
            </button>

            <button type="button" className="pmv-action-btn" onClick={onSharePhoto}>
              <Share2 size={15} />
              <span>{t('share', { defaultValue: 'Chia sẻ' })}</span>
            </button>
          </div>

          <div className="pmv-comments-scroll">
            {mediaId && (
              <div className="pmv-scope-hint-row">
                <span className="pmv-scope-hint-label">
                  {t('mediaViewer.photoScopeHeading', {
                    index: mediaIndex + 1,
                    total: mediaCount,
                    defaultValue: `Bình luận mục ${mediaIndex + 1}/${mediaCount}`,
                  })}
                </span>
                <button
                  type="button"
                  className="pmv-scope-switch-link"
                  onClick={() => onChangeScope('post')}
                >
                  {t('mediaViewer.switchToPostScope', {
                    defaultValue: 'Xem bình luận cả bài viết',
                  })}
                </button>
              </div>
            )}
            {isLoadingMediaData && !mediaData ? (
              <div className="pmv-comments-empty">
                <Loader2 size={20} className="animate-spin" style={{ margin: '0 auto 6px' }} />
                <div>{t('loadingComments', { defaultValue: 'Đang tải bình luận' })}</div>
              </div>
            ) : mediaDataError ? (
              <div className="pmv-comments-empty">
                <AlertTriangle size={20} color="#ef4444" style={{ margin: '0 auto 8px' }} />
                <div style={{ marginBottom: 10 }}>{mediaDataError}</div>
                <button type="button" className="pmv-primary-btn" onClick={onRetryMediaData}>
                  <RefreshCw size={14} />
                  <span>{t('mediaViewer.retryLoad', { defaultValue: 'Thử tải lại' })}</span>
                </button>
              </div>
            ) : (mediaData?.comments?.length ?? 0) === 0 ? (
              <div className="pmv-comments-empty">
                {isVideo
                  ? t('mediaViewer.noVideoComments', {
                      defaultValue: 'Chưa có bình luận cho video này. Hãy là người đầu tiên bình luận.',
                    })
                  : t('mediaViewer.noPhotoComments', {
                      defaultValue: 'Chưa có bình luận cho ảnh này. Hãy là người đầu tiên bình luận.',
                    })}
              </div>
            ) : (
              <>
                {mediaData?.comments.map((comment) => (
                  <div className="pmv-comment-item" key={comment.id}>
                    <AvatarFallback
                      src={comment.userAvatar}
                      name={comment.userName}
                      style={{ width: 30, height: 30, flexShrink: 0 }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="pmv-comment-bubble">
                        <div className="pmv-comment-head">
                          <span className="pmv-comment-author">
                            {comment.userName}
                            <VerifiedBadge
                              verified={comment.userVerifiedBadge}
                              role={comment.userRole}
                              size="xs"
                            />
                            {comment.isPostAuthor ? (
                              <span className="pmv-comment-author-tag">
                                {t('authorBadge', { defaultValue: 'Tác giả' })}
                              </span>
                            ) : null}
                          </span>
                        </div>
                        <p className="pmv-comment-text">{comment.content}</p>
                      </div>
                      <div className="pmv-comment-meta">
                        <span>{formatCommentTime(comment.createdAt, locale)}</span>
                        {comment.canDelete && (
                          <button
                            type="button"
                            className="pmv-comment-del-btn"
                            disabled={deletingCommentId === comment.id}
                            onClick={() => void handleDeleteComment(comment.id)}
                          >
                            <Trash2 size={12} />
                            <span>{t('delete', { defaultValue: 'Xóa' })}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
                {mediaData?.hasMoreComments && (
                  <button
                    type="button"
                    className="pmv-secondary-btn"
                    disabled={isLoadingMoreComments}
                    onClick={() => void onLoadMorePhotoComments()}
                  >
                    {isLoadingMoreComments
                      ? t('loadingMore', { defaultValue: 'Đang tải thêm' })
                      : t('mediaViewer.loadMoreComments', { defaultValue: 'Xem thêm bình luận' })}
                  </button>
                )}
              </>
            )}
          </div>

          {currentUser && (
            <form className="pmv-composer" onSubmit={(e) => void handleSubmit(e)}>
              <AvatarFallback
                src={currentUser.avatarUrl}
                name={currentUser.displayName || currentUser.fullName}
                style={{ width: 32, height: 32, flexShrink: 0 }}
              />
              <input
                ref={inputRef}
                type="text"
                className="pmv-composer-input"
                maxLength={500}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={
                  isVideo
                    ? t('mediaViewer.writeVideoComment', {
                        defaultValue: 'Viết bình luận cho video này',
                      })
                    : t('mediaViewer.writePhotoComment', {
                        defaultValue: 'Viết bình luận cho ảnh này',
                      })
                }
              />
              <button
                type="submit"
                className="pmv-composer-send"
                disabled={isSubmitting || !commentText.trim()}
                aria-label={t('sendComment', { defaultValue: 'Gửi bình luận' })}
              >
                {isSubmitting ? <Loader2 size={15} className="animate-spin" /> : <SendHorizontal size={15} />}
              </button>
            </form>
          )}
        </>
      ) : (
        <>
          <div className="pmv-stats-bar">
            <span className="pmv-reaction-emojis">
              {postTopEmojis.map((emoji, idx) => (
                <span key={`${emoji}-${idx}`}>{emoji}</span>
              ))}
              <span>
                {postReactionsTotal}{' '}
                {t('mediaViewer.reactionsLabel', { defaultValue: 'lượt thích' })}
              </span>
            </span>
            <span>
              {post.commentsCount ?? post.comments.length}{' '}
              {t('mediaViewer.commentsLabel', { defaultValue: 'bình luận' })}
            </span>
          </div>

          <div className="pmv-actions-row">
            {onTogglePostReaction ? (
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <PostReactionButton
                  postId={post.id}
                  reactions={post.reactions}
                  totalCount={postReactionsTotal}
                  currentUserId={currentUser?.id}
                  onToggleReaction={onTogglePostReaction}
                  t={t}
                />
              </div>
            ) : (
              <button type="button" className="pmv-action-btn" disabled>
                <ThumbsUp size={15} />
                <span>{t('reactions.like', { defaultValue: 'Thích' })}</span>
              </button>
            )}

            <button type="button" className="pmv-action-btn" disabled>
              <MessageCircle size={15} />
              <span>{t('comment', { defaultValue: 'Bình luận' })}</span>
            </button>

            <button
              type="button"
              className="pmv-action-btn"
              onClick={() => {
                if (onSharePost) {
                  onSharePost(post)
                } else {
                  onSharePhoto()
                }
              }}
            >
              <Share2 size={15} />
              <span>{t('share', { defaultValue: 'Chia sẻ' })}</span>
            </button>
          </div>

          <div className="pmv-comments-scroll is-post-scope">
            {mediaId && (
              <div className="pmv-scope-hint-row is-post-scope">
                <span className="pmv-scope-hint-label">
                  {t('mediaViewer.postScopeHeading', {
                    defaultValue: 'Bình luận cả bài viết',
                  })}
                </span>
                <button
                  type="button"
                  className="pmv-scope-switch-link"
                  onClick={() => onChangeScope('photo')}
                >
                  {t('mediaViewer.switchToPhotoScope', {
                    index: mediaIndex + 1,
                    total: mediaCount,
                    defaultValue: `Quay lại mục ${mediaIndex + 1}/${mediaCount}`,
                  })}
                </button>
              </div>
            )}
            <PostCommentsSection
              postId={post.id}
              postAuthorId={post.userId}
              initialTotalCount={post.commentsCount ?? post.comments.length}
              currentUser={currentUser}
              locale={locale}
              setConfirmDialog={setConfirmDialog}
              onTotalCountChange={onPostCommentCountChange}
              t={t}
            />
          </div>

          {confirmDialog && (
            <div
              className="pmv-report-backdrop"
              role="presentation"
              onClick={(e) => {
                if (e.target === e.currentTarget) setConfirmDialog(null)
              }}
            >
              <div className="pmv-report-card" role="alertdialog" aria-modal="true" aria-label={confirmDialog.title}>
                <div className="pmv-report-head">
                  <h3>{confirmDialog.title}</h3>
                </div>
                <div className="pmv-report-body">
                  <p style={{ margin: 0, fontSize: 13.5 }}>{confirmDialog.description}</p>
                </div>
                <div className="pmv-report-footer">
                  <button
                    type="button"
                    className="pmv-secondary-btn"
                    data-modal-close="true"
                    onClick={() => setConfirmDialog(null)}
                  >
                    {confirmDialog.cancelLabel || t('cancel', { defaultValue: 'Hủy' })}
                  </button>
                  <button
                    type="button"
                    className="pmv-primary-btn"
                    data-modal-confirm="true"
                    onClick={() => {
                      const run = confirmDialog.onConfirm
                      setConfirmDialog(null)
                      void run?.()
                    }}
                  >
                    {confirmDialog.confirmLabel || t('confirm', { defaultValue: 'Xác nhận' })}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
