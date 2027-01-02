import '../../styles/core/message-comments.css'
import '../../styles/core/post-comments-threaded.css'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import type { TFunction } from 'i18next'
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  CornerDownRight,
  Edit3,
  Flag,
  Loader2,
  PenLine,
  RotateCcw,
  SendHorizontal,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import { timelineApi } from '../../services/api/timelineApi'
import type { PostComment } from '../../types/timeline'
import { formatCommentTime } from '../../utils/messageComments'
import {
  POST_MAX_COMMENT_LENGTH,
  POST_REPLY_COMMENTS_PAGE_SIZE,
  POST_ROOT_COMMENTS_PAGE_SIZE,
  applyCreatedPostComment,
  applyDeletedPostComments,
  countUnloadedPostReplies,
  createEmptyPostBranchState,
  createEmptyPostThreadState,
  mergePostCommentsById,
  shouldShowPostReplyMention,
  updatePostCommentNode,
  type PostCommentBranchState,
  type PostThreadState,
} from '../../utils/postComments'
import { AvatarFallback } from '../ui/AvatarFallback'
import { ContentReportModal } from '../ui/ContentReportModal'
import { VerifiedBadge } from '../ui/VerifiedBadge'
import { toast } from 'sonner'
import type { ConfirmDialogState } from '../ui/ConfirmDialog'

type ReplyTarget = {
  commentId: string
  authorName: string
}

export type PostCommentsSectionProps = {
  postId: string
  postAuthorId: string
  initialTotalCount: number
  currentUser: AuthUser | null
  locale: string
  setConfirmDialog: (dialog: ConfirmDialogState | null) => void
  onTotalCountChange?: (totalCount: number) => void
  variant?: 'inline' | 'modal'
  focusComposerSignal?: number
  t: TFunction<'profile'>
}

function flattenDeepPostReplies(
  parent: PostComment,
  branches: Record<string, PostCommentBranchState>,
  out: PostComment[],
) {
  const branch = branches[parent.id]
  if (!branch || !branch.isExpanded) return
  for (const child of branch.items) {
    out.push(child)
    flattenDeepPostReplies(child, branches, out)
  }
}

export function PostCommentsSection({
  postId,
  postAuthorId,
  initialTotalCount,
  currentUser,
  locale,
  setConfirmDialog,
  onTotalCountChange,
  variant = 'inline',
  focusComposerSignal = 0,
  t,
}: PostCommentsSectionProps) {
  const [thread, setThread] = useState<PostThreadState>(() =>
    createEmptyPostThreadState(initialTotalCount),
  )
  const [draft, setDraft] = useState('')
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [pendingLikeIds, setPendingLikeIds] = useState<Record<string, boolean>>({})
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editContent, setEditContent] = useState('')
  const [isSavingEdit, setIsSavingEdit] = useState(false)
  const [reportingComment, setReportingComment] = useState<PostComment | null>(null)

  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const threadRef = useRef(thread)
  threadRef.current = thread
  const onTotalCountChangeRef = useRef(onTotalCountChange)
  onTotalCountChangeRef.current = onTotalCountChange
  const initialCountRef = useRef(initialTotalCount)
  initialCountRef.current = initialTotalCount
  const activePostIdRef = useRef(postId)

  // Reset reply target and inline errors if this section ever switches postId
  useEffect(() => {
    if (activePostIdRef.current !== postId) {
      activePostIdRef.current = postId
      setThread(createEmptyPostThreadState(initialCountRef.current))
      setDraft('')
      setReplyTarget(null)
      setSubmitError(null)
      setEditingCommentId(null)
      setEditContent('')
    }
  }, [postId])

  // Auto-resize composer textarea
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  }, [draft])

  useEffect(() => {
    if (!focusComposerSignal) return
    const el = inputRef.current
    if (!el) return
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    el.focus({ preventScroll: true })
  }, [focusComposerSignal])

  const loadRootComments = useCallback(
    async (options: { loadMore?: boolean } = {}) => {
      const curr = threadRef.current
      const cursor = options.loadMore ? curr.rootsNextCursor : null

      setThread((prev) => ({
        ...prev,
        isLoadingRoots: !options.loadMore,
        isLoadingMoreRoots: Boolean(options.loadMore),
        rootsError: null,
      }))

      try {
        const page = await timelineApi.fetchPostComments(postId, {
          cursor,
          limit: POST_ROOT_COMMENTS_PAGE_SIZE,
        })
        if (activePostIdRef.current !== postId) return
        setThread((prev) => ({
          ...prev,
          roots: options.loadMore
            ? mergePostCommentsById(prev.roots, page.comments, 'append')
            : mergePostCommentsById(
                page.comments,
                prev.roots.filter((c) => !page.comments.some((p) => p.id === c.id)),
                'prepend-new',
              ),
          rootsHasMore: page.hasMore,
          rootsNextCursor: page.nextCursor,
          totalCount: page.totalCount,
          hasLoadedRootsOnce: true,
          isLoadingRoots: false,
          isLoadingMoreRoots: false,
          rootsError: null,
        }))
        onTotalCountChangeRef.current?.(page.totalCount)
      } catch (err) {
        if (activePostIdRef.current !== postId) return
        setThread((prev) => ({
          ...prev,
          isLoadingRoots: false,
          isLoadingMoreRoots: false,
          rootsError:
            err instanceof Error
              ? err.message
              : t('postComments.loadError', { defaultValue: 'Không thể tải bình luận. Vui lòng thử lại.' }),
        }))
      }
    },
    [postId, t],
  )

  useEffect(() => {
    void loadRootComments()
  }, [loadRootComments])

  const loadReplies = useCallback(
    async (parentCommentId: string, options: { loadMore?: boolean } = {}) => {
      const currBranch = threadRef.current.branches[parentCommentId] ?? createEmptyPostBranchState()
      const shouldFetchFromStart = !currBranch.hasLoadedOnce
      const cursor = options.loadMore && !shouldFetchFromStart ? currBranch.nextCursor : null

      setThread((prev) => {
        const b = prev.branches[parentCommentId] ?? createEmptyPostBranchState()
        return {
          ...prev,
          branches: {
            ...prev.branches,
            [parentCommentId]: {
              ...b,
              isExpanded: true,
              isLoading: !options.loadMore,
              isLoadingMore: Boolean(options.loadMore),
              error: null,
            },
          },
        }
      })

      try {
        const page = await timelineApi.fetchPostComments(postId, {
          parentId: parentCommentId,
          cursor,
          limit: POST_REPLY_COMMENTS_PAGE_SIZE,
        })
        if (activePostIdRef.current !== postId) return
        setThread((prev) => {
          const b = prev.branches[parentCommentId] ?? createEmptyPostBranchState()
          const mergedItems = shouldFetchFromStart
            ? mergePostCommentsById(page.comments, b.items, 'append')
            : mergePostCommentsById(b.items, page.comments, 'append')
          return {
            ...prev,
            totalCount: page.totalCount,
            branches: {
              ...prev.branches,
              [parentCommentId]: {
                ...b,
                items: mergedItems,
                hasMore: page.hasMore,
                nextCursor: page.nextCursor,
                hasLoadedOnce: true,
                isExpanded: true,
                isLoading: false,
                isLoadingMore: false,
                error: null,
              },
            },
          }
        })
        onTotalCountChangeRef.current?.(page.totalCount)
      } catch (err) {
        if (activePostIdRef.current !== postId) return
        setThread((prev) => {
          const b = prev.branches[parentCommentId] ?? createEmptyPostBranchState()
          return {
            ...prev,
            branches: {
              ...prev.branches,
              [parentCommentId]: {
                ...b,
                isLoading: false,
                isLoadingMore: false,
                error:
                  err instanceof Error
                    ? err.message
                    : t('postComments.loadRepliesError', { defaultValue: 'Không thể tải phản hồi' }),
              },
            },
          }
        })
      }
    },
    [postId, t],
  )

  const handleToggleBranch = useCallback(
    (comment: PostComment) => {
      const branch = threadRef.current.branches[comment.id]
      if (branch?.isExpanded) {
        setThread((prev) => ({
          ...prev,
          branches: {
            ...prev.branches,
            [comment.id]: { ...(prev.branches[comment.id] ?? createEmptyPostBranchState()), isExpanded: false },
          },
        }))
        return
      }
      if (branch?.hasLoadedOnce) {
        setThread((prev) => ({
          ...prev,
          branches: {
            ...prev.branches,
            [comment.id]: { ...branch, isExpanded: true },
          },
        }))
        return
      }
      void loadReplies(comment.id)
    },
    [loadReplies],
  )

  const handleStartReply = (comment: PostComment) => {
    setReplyTarget({ commentId: comment.id, authorName: comment.userName })
    setSubmitError(null)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const handleCancelReply = () => {
    // Keep draft intact when cancelling reply target
    setReplyTarget(null)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const handleSubmit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault()
    if (!currentUser || isSubmitting) return
    const trimmed = draft.trim()
    if (!trimmed) return
    if (trimmed.length > POST_MAX_COMMENT_LENGTH) {
      setSubmitError(
        t('postComments.tooLong', {
          max: POST_MAX_COMMENT_LENGTH,
          defaultValue: `Bình luận không được vượt quá ${POST_MAX_COMMENT_LENGTH} ký tự`,
        }),
      )
      return
    }

    const parentCommentId = replyTarget?.commentId || null
    setIsSubmitting(true)
    setSubmitError(null)

    try {
      const res = await timelineApi.addThreadedComment(postId, {
        content: trimmed,
        parentCommentId,
      })
      setThread((prev) =>
        applyCreatedPostComment(prev, res.comment, {
          totalCount: res.totalCount,
          parentDirectReplyCount: res.parentDirectReplyCount,
          autoExpandBranch: Boolean(parentCommentId),
        }),
      )
      onTotalCountChangeRef.current?.(res.totalCount)
      setDraft('')
      setReplyTarget(null)
    } catch (err) {
      // Preserve draft and replyTarget for retry
      setSubmitError(
        err instanceof Error
          ? err.message
          : t('postComments.submitError', { defaultValue: 'Không thể gửi bình luận. Vui lòng thử lại.' }),
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void handleSubmit()
    }
  }

  const handleToggleLike = async (comment: PostComment) => {
    if (!currentUser || pendingLikeIds[comment.id]) return
    setPendingLikeIds((prev) => ({ ...prev, [comment.id]: true }))
    try {
      const res = await timelineApi.togglePostCommentLike(postId, comment.id)
      setThread((prev) =>
        updatePostCommentNode(prev, res.commentId, (node) => ({
          ...node,
          likesCount: res.likesCount,
          likedByMe: res.likedByMe,
        })),
      )
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : t('postComments.likeError', { defaultValue: 'Không thể cập nhật lượt thích' }),
      )
    } finally {
      setPendingLikeIds((prev) => {
        const next = { ...prev }
        delete next[comment.id]
        return next
      })
    }
  }

  const handleSaveEdit = async (commentId: string) => {
    const trimmed = editContent.trim()
    if (!trimmed || isSavingEdit) return
    setIsSavingEdit(true)
    setSubmitError(null)
    try {
      const updated = await timelineApi.updateComment(postId, commentId, trimmed)
      setThread((prev) => updatePostCommentNode(prev, commentId, () => updated))
      setEditingCommentId(null)
      setEditContent('')
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : t('postComments.editError', { defaultValue: 'Không thể cập nhật bình luận' }),
      )
    } finally {
      setIsSavingEdit(false)
    }
  }

  const handleDelete = async (commentId: string) => {
    try {
      const res = await timelineApi.deleteThreadedComment(postId, commentId)
      setThread((prev) =>
        applyDeletedPostComments(prev, res.deletedCommentIds, {
          totalCount: res.totalCount,
          parentCommentId: res.parentCommentId,
          parentDirectReplyCount: res.parentDirectReplyCount,
        }),
      )
      onTotalCountChangeRef.current?.(res.totalCount)
      if (replyTarget && res.deletedCommentIds.includes(replyTarget.commentId)) {
        setReplyTarget(null)
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : t('postComments.deleteError', { defaultValue: 'Không thể xóa bình luận' }),
      )
    }
  }

  const renderCommentCard = (comment: PostComment, visualLevel: number) => {
    const isCommentAuthor = Boolean(
      comment.canEdit ?? (currentUser && String(comment.userId) === String(currentUser.id)),
    )
    const canDelete = Boolean(
      comment.canDelete ??
        (currentUser &&
          (String(comment.userId) === String(currentUser.id) ||
            String(postAuthorId) === String(currentUser.id))),
    )
    const isPostAuthor = Boolean(
      comment.isPostAuthor ?? String(comment.userId) === String(postAuthorId),
    )
    const isEditing = editingCommentId === comment.id
    const isLiking = Boolean(pendingLikeIds[comment.id])
    const showMention = shouldShowPostReplyMention(comment)
    const likesCount = Number(comment.likesCount || 0)

    return (
      <div
        className={`mc-comment-core mc-level-${visualLevel}`}
        data-comment-id={comment.id}
        data-depth={Number(comment.depth || 0)}
      >
        <AvatarFallback
          className="mc-avatar"
          name={comment.userName}
          src={comment.userAvatar || ''}
        />
        <div className="mc-content-col">
          <div className="mc-bubble">
            <div className="mc-bubble-header">
              <span className="mc-author-name">
                <span>{comment.userName}</span>
                <VerifiedBadge verified={comment.userVerifiedBadge} role={comment.userRole} size="xs" />
              </span>
              {isPostAuthor ? (
                <span className="mc-author-badge">
                  <PenLine size={10} aria-hidden="true" />
                  <span>{t('postComments.authorBadge', { defaultValue: 'Tác giả' })}</span>
                </span>
              ) : null}
            </div>

            {isEditing ? (
              <div className="ppc-edit-row">
                <input
                  autoFocus
                  className="ppc-edit-input"
                  disabled={isSavingEdit}
                  maxLength={POST_MAX_COMMENT_LENGTH}
                  onChange={(e) => setEditContent(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      void handleSaveEdit(comment.id)
                    } else if (e.key === 'Escape') {
                      setEditingCommentId(null)
                    }
                  }}
                  type="text"
                  value={editContent}
                />
                <button
                  aria-label={t('savePost', { defaultValue: 'Lưu' })}
                  className="ppc-edit-btn is-save"
                  disabled={isSavingEdit || !editContent.trim()}
                  onClick={() => void handleSaveEdit(comment.id)}
                  type="button"
                >
                  <Check size={14} />
                </button>
                <button
                  aria-label={t('cancel', { defaultValue: 'Hủy' })}
                  className="ppc-edit-btn"
                  disabled={isSavingEdit}
                  onClick={() => setEditingCommentId(null)}
                  type="button"
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              <p className="mc-bubble-text">
                {showMention && comment.replyTo ? (
                  <span className="mc-reply-mention">{comment.replyTo.fullName} </span>
                ) : null}
                <span>{comment.content}</span>
              </p>
            )}
          </div>

          <div className="mc-actions-row">
            <span className="mc-time">{formatCommentTime(comment.createdAt, locale)}</span>
            {currentUser ? (
              <>
                <button
                  className={`mc-action-link ${comment.likedByMe ? 'is-liked' : ''}`}
                  disabled={isLiking}
                  onClick={() => void handleToggleLike(comment)}
                  type="button"
                >
                  {comment.likedByMe
                    ? t('postComments.unlike', { defaultValue: 'Bỏ thích' })
                    : t('postComments.like', { defaultValue: 'Thích' })}
                </button>
                <button
                  className="mc-action-link"
                  onClick={() => handleStartReply(comment)}
                  type="button"
                >
                  {t('postComments.reply', { defaultValue: 'Phản hồi' })}
                </button>
              </>
            ) : null}
            {likesCount > 0 ? (
              <span
                className={`mc-like-pill ${comment.likedByMe ? 'is-liked' : ''}`}
                aria-label={t('postComments.likesCount', {
                  count: likesCount,
                  defaultValue: `${likesCount} lượt thích`,
                })}
              >
                <span className="mc-like-pill-icon" aria-hidden="true">
                  <ThumbsUp size={10} strokeWidth={2.4} />
                </span>
                <span>{likesCount}</span>
              </span>
            ) : null}
            {!isEditing && isCommentAuthor ? (
              <button
                aria-label={t('editComment', { defaultValue: 'Sửa bình luận' })}
                className="mc-action-link ppc-action-edit"
                onClick={() => {
                  setEditingCommentId(comment.id)
                  setEditContent(comment.content)
                }}
                title={t('editComment', { defaultValue: 'Sửa bình luận' })}
                type="button"
              >
                <Edit3 size={12} />
              </button>
            ) : null}
            {!isEditing && currentUser && !isCommentAuthor ? (
              <button
                aria-label={t('contentReport.reportCommentAction', { defaultValue: 'Báo cáo bình luận' })}
                className="mc-action-link"
                onClick={() => setReportingComment(comment)}
                title={t('contentReport.reportCommentAction', { defaultValue: 'Báo cáo bình luận' })}
                type="button"
              >
                <Flag size={12} />
              </button>
            ) : null}
            {!isEditing && canDelete ? (
              <button
                aria-label={t('deleteComment', { defaultValue: 'Xóa bình luận' })}
                className="mc-action-link mc-action-delete"
                onClick={() => {
                  setConfirmDialog({
                    title: t('deleteComment', { defaultValue: 'Xóa bình luận' }),
                    description: t('deleteCommentConfirm', {
                      defaultValue: 'Bạn có chắc chắn muốn xóa bình luận này không?',
                    }),
                    confirmLabel: t('deleteComment', { defaultValue: 'Xóa' }),
                    cancelLabel: t('cancel', { defaultValue: 'Hủy' }),
                    tone: 'danger',
                    onConfirm: () => handleDelete(comment.id),
                  })
                }}
                title={t('deleteComment', { defaultValue: 'Xóa bình luận' })}
                type="button"
              >
                <Trash2 size={12} />
              </button>
            ) : null}
          </div>
        </div>
      </div>
    )
  }

  const renderBranchToggle = (
    comment: PostComment,
    branch: PostCommentBranchState | undefined,
    compact = false,
  ) => {
    const directCount = Number(comment.directReplyCount || 0)
    const isExpanded = Boolean(branch?.isExpanded)
    const remaining = countUnloadedPostReplies(comment, branch)
    const showExpandBtn = directCount > 0 && !isExpanded
    const showLoadMoreBtn =
      isExpanded && (Boolean(branch?.hasMore) || (!branch?.hasLoadedOnce && remaining > 0))
    const showCollapseBtn = isExpanded && directCount > 0

    if (!showExpandBtn && !showLoadMoreBtn && !showCollapseBtn && !branch?.isLoading && !branch?.error) {
      return null
    }

    return (
      <div className={`mc-branch-controls ${compact ? 'is-compact' : ''}`}>
        {branch?.isLoading ? (
          <span className="mc-branch-status">
            <Loader2 size={13} className="mc-spin" />
            <span>{t('postComments.loadingReplies', { defaultValue: 'Đang tải phản hồi' })}</span>
          </span>
        ) : null}
        {branch?.error ? (
          <button
            className="mc-branch-btn is-error"
            onClick={() => void loadReplies(comment.id, { loadMore: branch.hasLoadedOnce })}
            type="button"
          >
            <RotateCcw size={12} />
            <span>{t('postComments.retry', { defaultValue: 'Thử lại' })}</span>
          </button>
        ) : null}
        {showExpandBtn && !branch?.isLoading ? (
          <button
            className="mc-branch-btn"
            onClick={() => handleToggleBranch(comment)}
            type="button"
          >
            <CornerDownRight size={13} aria-hidden="true" />
            <span>
              {t('postComments.viewReplies', {
                count: directCount,
                defaultValue: `Xem ${directCount} phản hồi`,
              })}
            </span>
            <ChevronDown size={13} aria-hidden="true" />
          </button>
        ) : null}
        {showLoadMoreBtn && !branch?.isLoading ? (
          <button
            className="mc-branch-btn"
            disabled={branch?.isLoadingMore}
            onClick={() => void loadReplies(comment.id, { loadMore: true })}
            type="button"
          >
            {branch?.isLoadingMore ? (
              <Loader2 size={12} className="mc-spin" />
            ) : (
              <CornerDownRight size={13} aria-hidden="true" />
            )}
            <span>
              {remaining > 0
                ? t('postComments.loadMoreRepliesCount', {
                    count: remaining,
                    defaultValue: `Xem thêm ${remaining} phản hồi`,
                  })
                : t('postComments.loadMoreReplies', { defaultValue: 'Xem thêm phản hồi' })}
            </span>
          </button>
        ) : null}
        {showCollapseBtn && !branch?.isLoading ? (
          <button
            className="mc-branch-btn is-collapse"
            onClick={() => handleToggleBranch(comment)}
            type="button"
          >
            <ChevronUp size={13} aria-hidden="true" />
            <span>{t('postComments.collapseReplies', { defaultValue: 'Thu gọn' })}</span>
          </button>
        ) : null}
      </div>
    )
  }

  const renderRootTree = (root: PostComment) => {
    const branchA = thread.branches[root.id]
    const showBranchA = Boolean(branchA?.isExpanded && branchA.items.length > 0)
    const hasRootFooter =
      Number(root.directReplyCount || 0) > 0 ||
      Boolean(branchA?.isLoading) ||
      Boolean(branchA?.error)

    return (
      <div className="mc-root-item" key={root.id}>
        <div className={`mc-root-body ${showBranchA || hasRootFooter ? 'has-children-rail' : ''}`}>
          {renderCommentCard(root, 0)}

          {showBranchA || hasRootFooter ? (
            <div className="mc-children-list mc-children-level-1">
              {showBranchA
                ? branchA!.items.map((level1Item) => {
                    const branchB = thread.branches[level1Item.id]
                    const showBranchB = Boolean(branchB?.isExpanded && branchB.items.length > 0)
                    const hasLevel1Footer =
                      Number(level1Item.directReplyCount || 0) > 0 ||
                      Boolean(branchB?.isLoading) ||
                      Boolean(branchB?.error)

                    const level2Items: PostComment[] = []
                    if (showBranchB) {
                      for (const level2Item of branchB!.items) {
                        level2Items.push(level2Item)
                        flattenDeepPostReplies(level2Item, thread.branches, level2Items)
                      }
                    }

                    return (
                      <div className="mc-branch-item" key={level1Item.id}>
                        <div className={`mc-branch-node ${showBranchB || hasLevel1Footer ? 'has-children-rail' : ''}`}>
                          {renderCommentCard(level1Item, 1)}

                          {showBranchB || hasLevel1Footer ? (
                            <div className="mc-children-list mc-children-level-2">
                              {level2Items.map((item) => {
                                const deepBranch = thread.branches[item.id]
                                const hasDeepToggle =
                                  Number(item.directReplyCount || 0) > 0 ||
                                  Boolean(deepBranch?.isLoading) ||
                                  Boolean(deepBranch?.error)
                                return (
                                  <div
                                    className={`mc-branch-item ${Number(item.depth || 0) >= 3 ? 'is-deep-sibling' : ''}`}
                                    key={item.id}
                                  >
                                    {renderCommentCard(item, 2)}
                                    {hasDeepToggle ? renderBranchToggle(item, deepBranch, true) : null}
                                  </div>
                                )
                              })}

                              {hasLevel1Footer ? (
                                <div className="mc-branch-item mc-branch-toggle-item">
                                  {renderBranchToggle(level1Item, branchB)}
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    )
                  })
                : null}

              {hasRootFooter ? (
                <div className="mc-branch-item mc-branch-toggle-item">
                  {renderBranchToggle(root, branchA)}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div className={`post-comments-container ppc-section${variant === 'modal' ? ' is-modal' : ''}`}>
      <div className="ppc-header">
        <span className="ppc-header-title">
          {t('postComments.allComments', { defaultValue: 'Tất cả bình luận' })}
        </span>
        <span className="ppc-header-count">
          {t('postComments.countLabel', {
            count: thread.totalCount,
            defaultValue: `${thread.totalCount} bình luận`,
          })}
        </span>
      </div>

      {thread.isLoadingRoots && thread.roots.length === 0 ? (
        <div className="mc-state-box ppc-state-compact">
          <Loader2 size={18} className="mc-spin" />
          <span>{t('postComments.loading', { defaultValue: 'Đang tải bình luận' })}</span>
        </div>
      ) : thread.rootsError && thread.roots.length === 0 ? (
        <div className="mc-state-box ppc-state-compact is-error">
          <AlertCircle size={18} />
          <span>{thread.rootsError}</span>
          <button
            className="mc-retry-btn"
            onClick={() => void loadRootComments()}
            type="button"
          >
            <RotateCcw size={13} />
            <span>{t('postComments.retry', { defaultValue: 'Thử lại' })}</span>
          </button>
        </div>
      ) : thread.roots.length === 0 ? (
        <div className="ppc-empty">
          {t('postComments.empty', { defaultValue: 'Chưa có bình luận nào. Hãy viết bình luận đầu tiên.' })}
        </div>
      ) : (
        <div className="mc-thread-list ppc-thread-list">
          {thread.rootsError ? (
            <div className="mc-inline-error">
              <AlertCircle size={14} />
              <span>{thread.rootsError}</span>
              <button
                className="mc-inline-retry"
                onClick={() => void loadRootComments({ loadMore: true })}
                type="button"
              >
                {t('postComments.retry', { defaultValue: 'Thử lại' })}
              </button>
            </div>
          ) : null}

          {thread.roots.map((root) => renderRootTree(root))}

          {thread.rootsHasMore ? (
            <button
              className="mc-load-more-roots"
              disabled={thread.isLoadingMoreRoots}
              onClick={() => void loadRootComments({ loadMore: true })}
              type="button"
            >
              {thread.isLoadingMoreRoots ? <Loader2 size={14} className="mc-spin" /> : null}
              <span>{t('postComments.loadMoreRoots', { defaultValue: 'Xem thêm bình luận' })}</span>
            </button>
          ) : null}
        </div>
      )}

      {currentUser ? (
        <div className="ppc-composer-wrap">
          {replyTarget ? (
            <div className="mc-replying-bar" role="status">
              <span>
                {t('postComments.replyingTo', {
                  name: replyTarget.authorName,
                  defaultValue: `Đang trả lời ${replyTarget.authorName}`,
                })}
                <span aria-hidden="true"> · </span>
                <button
                  className="mc-cancel-reply-btn"
                  onClick={handleCancelReply}
                  type="button"
                >
                  {t('postComments.cancelReply', { defaultValue: 'Hủy' })}
                </button>
              </span>
            </div>
          ) : null}

          {submitError ? (
            <div className="mc-inline-error" role="alert">
              <AlertCircle size={14} />
              <span>{submitError}</span>
            </div>
          ) : null}

          <form className="mc-composer-form" onSubmit={(e) => void handleSubmit(e)}>
            <AvatarFallback
              className="mc-composer-avatar"
              name={currentUser.displayName || currentUser.fullName}
              src={currentUser.avatarUrl || ''}
            />
            <div className="mc-composer-pill">
              <textarea
                ref={inputRef}
                aria-label={
                  replyTarget
                    ? t('postComments.replyPlaceholder', { defaultValue: 'Viết phản hồi' })
                    : t('postComments.commentPlaceholder', { defaultValue: 'Viết bình luận' })
                }
                maxLength={POST_MAX_COMMENT_LENGTH}
                onChange={(e) => {
                  setDraft(e.target.value)
                  if (submitError) setSubmitError(null)
                }}
                onKeyDown={handleComposerKeyDown}
                placeholder={
                  replyTarget
                    ? t('postComments.replyPlaceholder', { defaultValue: 'Viết phản hồi' })
                    : t('postComments.commentPlaceholder', { defaultValue: 'Viết bình luận' })
                }
                rows={1}
                value={draft}
              />
              <button
                aria-label={t('postComments.sendAria', { defaultValue: 'Gửi bình luận' })}
                className="mc-send-btn"
                disabled={!draft.trim() || isSubmitting}
                type="submit"
              >
                {isSubmitting ? <Loader2 size={16} className="mc-spin" /> : <SendHorizontal size={16} />}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <ContentReportModal
        isOpen={Boolean(reportingComment)}
        targetType="comment"
        targetPreview={reportingComment?.content}
        onClose={() => setReportingComment(null)}
        onSubmit={async (reason) => {
          if (!reportingComment) return
          try {
            const res = await timelineApi.reportPostComment(postId, reportingComment.id, reason)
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
    </div>
  )
}
