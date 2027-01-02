import '../../styles/core/message-comments.css'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  CornerDownRight,
  Loader2,
  MessageSquare,
  PenLine,
  RotateCcw,
  SendHorizontal,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react'
import type {
  Conversation,
  Message,
  MessageComment,
  MessageCommentRealtimeEvent,
} from '../../types'
import {
  createMessageComment,
  deleteMessageComment,
  fetchMessageComments,
  toggleMessageCommentLike,
  updateMessageComment,
} from '../../services/api/chat/messagesApi'
import { AvatarFallback } from '../ui/AvatarFallback'
import {
  MAX_COMMENT_LENGTH,
  REPLY_COMMENTS_PAGE_SIZE,
  ROOT_COMMENTS_PAGE_SIZE,
  applyCreatedCommentToState,
  applyDeletedCommentsToState,
  applyLikeUpdateToState,
  countUnloadedReplies,
  createEmptyBranchState,
  createEmptyThreadState,
  formatCommentTime,
  mergeCommentsById,
  shouldShowReplyMention,
  type CommentBranchState,
  type MessageThreadState,
} from '../../utils/messageComments'

type ReplyTarget = {
  commentId: string
  authorName: string
}

export type MessageCommentsPanelProps = {
  isOpen: boolean
  conversation: Conversation
  message: Message | null
  currentUserId?: string
  currentUserName?: string
  currentUserAvatar?: string | null
  isBlocked?: boolean
  onClose: () => void
  onCommentCountChange?: (messageId: string, totalCount: number) => void
  getMessagePreviewText?: (message: Message) => string
}

function getPreviewFallback(message: Message, isEnglish: boolean): string {
  if (message.type === 'poll' && message.poll?.question) {
    return message.poll.question
  }
  if (message.text?.trim()) {
    return message.text.trim()
  }
  if (message.attachments && message.attachments.length > 0) {
    const first = message.attachments[0]
    if (first.type === 'image') return isEnglish ? '[Image]' : '[Hình ảnh]'
    if (first.type === 'video') return isEnglish ? '[Video]' : '[Video]'
    if (first.type === 'audio') return isEnglish ? '[Voice message]' : '[Tin nhắn thoại]'
    return first.name || (isEnglish ? '[Attachment]' : '[Tệp đính kèm]')
  }
  return ''
}

type FlatCommentRow = {
  comment: MessageComment
  level: number
  isReplyToggleOnly?: boolean
  toggleParentId?: string
}

/**
 * Collects depth >= 2 replies so C, D, E... share visual level 2 while keeping
 * exact parentCommentId links and independent expand/collapse per node.
 */
function flattenDeepReplies(
  parent: MessageComment,
  branches: Record<string, CommentBranchState>,
  out: MessageComment[],
) {
  const branch = branches[parent.id]
  if (!branch || !branch.isExpanded) return
  for (const child of branch.items) {
    out.push(child)
    flattenDeepReplies(child, branches, out)
  }
}

export function MessageCommentsPanel({
  isOpen,
  conversation,
  message,
  currentUserId,
  currentUserName,
  currentUserAvatar,
  isBlocked = false,
  onClose,
  onCommentCountChange,
  getMessagePreviewText,
}: MessageCommentsPanelProps) {
  const { t, i18n } = useTranslation('panels')
  const locale = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en') ? 'en-US' : 'vi-VN'
  const isEnglish = locale.startsWith('en')

  const [threadsByMessage, setThreadsByMessage] = useState<Record<string, MessageThreadState>>({})
  const [draftByMessage, setDraftByMessage] = useState<Record<string, string>>({})
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [pendingLikeIds, setPendingLikeIds] = useState<Record<string, boolean>>({})
  const [pendingDeleteIds, setPendingDeleteIds] = useState<Record<string, boolean>>({})
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editingContent, setEditingContent] = useState('')
  const [isSavingEdit, setIsSavingEdit] = useState(false)

  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const scrollBodyRef = useRef<HTMLDivElement | null>(null)
  const activeMessageIdRef = useRef<string>('')
  const loadSeqRef = useRef(0)
  const threadsRef = useRef<Record<string, MessageThreadState>>({})
  threadsRef.current = threadsByMessage
  const onCommentCountChangeRef = useRef(onCommentCountChange)
  onCommentCountChangeRef.current = onCommentCountChange
  const messageCommentCountRef = useRef(message?.commentCount ?? 0)
  messageCommentCountRef.current = message?.commentCount ?? 0

  const messageId = message?.id || ''
  const conversationId = conversation.id
  const thread = messageId
    ? threadsByMessage[messageId] ?? createEmptyThreadState(message?.commentCount ?? 0)
    : createEmptyThreadState(0)
  const draft = messageId ? draftByMessage[messageId] ?? '' : ''

  // Always clear reply recipient and inline submit error when switching messages
  useEffect(() => {
    if (activeMessageIdRef.current !== messageId) {
      activeMessageIdRef.current = messageId
      setReplyTarget(null)
      setSubmitError(null)
      setIsSubmitting(false)
    }
  }, [messageId])

  // Escape closes the panel cleanly
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  // Auto-resize composer textarea
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  }, [draft, isOpen, messageId])

  const loadRootComments = useCallback(
    async (targetMessageId: string, options: { loadMore?: boolean } = {}) => {
      if (!targetMessageId || !conversationId) return
      const seq = ++loadSeqRef.current
      const existing = threadsRef.current[targetMessageId] ?? createEmptyThreadState(messageCommentCountRef.current)
      const cursor = options.loadMore ? existing.rootsNextCursor : null

      setThreadsByMessage((prev) => {
        const curr = prev[targetMessageId] ?? createEmptyThreadState(messageCommentCountRef.current)
        return {
          ...prev,
          [targetMessageId]: {
            ...curr,
            isLoadingRoots: !options.loadMore,
            isLoadingMoreRoots: Boolean(options.loadMore),
            rootsError: null,
          },
        }
      })

      try {
        const page = await fetchMessageComments(conversationId, targetMessageId, {
          cursor,
          limit: ROOT_COMMENTS_PAGE_SIZE,
        })
        if (options.loadMore !== true && seq !== loadSeqRef.current && activeMessageIdRef.current !== targetMessageId) {
          return
        }
        setThreadsByMessage((prev) => {
          const curr = prev[targetMessageId] ?? createEmptyThreadState(page.totalCount)
          const mergedRoots = options.loadMore
            ? mergeCommentsById(curr.roots, page.comments, 'append')
            : mergeCommentsById(page.comments, curr.roots.filter((c) => !page.comments.some((p) => p.id === c.id)), 'prepend-new')
          return {
            ...prev,
            [targetMessageId]: {
              ...curr,
              roots: mergedRoots,
              rootsHasMore: page.hasMore,
              rootsNextCursor: page.nextCursor,
              totalCount: page.totalCount,
              isLoadingRoots: false,
              isLoadingMoreRoots: false,
              rootsError: null,
            },
          }
        })
        onCommentCountChangeRef.current?.(targetMessageId, page.totalCount)
      } catch (err) {
        const errMsg =
          err instanceof Error
            ? err.message
            : t('comments.loadError', { defaultValue: 'Không thể tải bình luận. Vui lòng thử lại.' })
        setThreadsByMessage((prev) => {
          const curr = prev[targetMessageId] ?? createEmptyThreadState(messageCommentCountRef.current)
          return {
            ...prev,
            [targetMessageId]: {
              ...curr,
              isLoadingRoots: false,
              isLoadingMoreRoots: false,
              rootsError: errMsg,
            },
          }
        })
      }
    },
    [conversationId, t],
  )

  // Initial load whenever panel opens for a message
  useEffect(() => {
    if (!isOpen || !messageId) return
    void loadRootComments(messageId)
  }, [isOpen, messageId, conversationId, loadRootComments])

  // Subscribe to realtime message-comment events
  useEffect(() => {
    const handleRealtime = (event: Event) => {
      const detail = (event as CustomEvent<MessageCommentRealtimeEvent>).detail
      if (!detail || String(detail.conversationId) !== String(conversationId)) return
      const targetMsgId = String(detail.messageId)
      const isFromMe = Boolean(
        currentUserId &&
          ((detail.actorPublicId && String(detail.actorPublicId) === String(currentUserId)) ||
            (detail.actorUserId && String(detail.actorUserId) === String(currentUserId))),
      )

      setThreadsByMessage((prev) => {
        const existing = prev[targetMsgId]
        if (!existing) return prev
        if (detail.type === 'created') {
          return {
            ...prev,
            [targetMsgId]: applyCreatedCommentToState(existing, detail.comment, {
              totalCount: detail.totalCount,
              parentDirectReplyCount: detail.parentDirectReplyCount,
              // Never force-open another user's branch; dedupe own submitted comment
              autoExpandBranch: false,
              fromCurrentUser: isFromMe,
            }),
          }
        }
        if (detail.type === 'liked') {
          return {
            ...prev,
            [targetMsgId]: applyLikeUpdateToState(existing, detail.commentId, detail.likesCount, {
              ...(isFromMe ? { likedByMe: detail.likedByActor } : {}),
            }),
          }
        }
        if (detail.type === 'updated') {
          const patchComment = (c: MessageComment) =>
            c.id === detail.commentId ? { ...c, content: detail.content, editedAt: detail.editedAt } : c
          const nextBranches: Record<string, CommentBranchState> = {}
          for (const [k, b] of Object.entries(existing.branches)) {
            nextBranches[k] = { ...b, items: b.items.map(patchComment) }
          }
          return {
            ...prev,
            [targetMsgId]: {
              ...existing,
              roots: existing.roots.map(patchComment),
              branches: nextBranches,
            },
          }
        }
        if (detail.type === 'deleted') {
          return {
            ...prev,
            [targetMsgId]: applyDeletedCommentsToState(existing, detail.deletedCommentIds, {
              totalCount: detail.totalCount,
              parentCommentId: detail.parentCommentId,
              parentDirectReplyCount: detail.parentDirectReplyCount,
            }),
          }
        }
        return prev
      })
    }
    window.addEventListener('message-comments:event', handleRealtime)
    return () => window.removeEventListener('message-comments:event', handleRealtime)
  }, [conversationId, currentUserId])

  const loadReplies = useCallback(
    async (parentCommentId: string, options: { loadMore?: boolean } = {}) => {
      if (!messageId || !conversationId) return
      const currThread = threadsRef.current[messageId] ?? createEmptyThreadState(message?.commentCount ?? 0)
      const currBranch = currThread.branches[parentCommentId] ?? createEmptyBranchState()
      const shouldFetchFromStart = !currBranch.hasLoadedOnce
      const cursor = options.loadMore && !shouldFetchFromStart ? currBranch.nextCursor : null

      setThreadsByMessage((prev) => {
        const tState = prev[messageId] ?? createEmptyThreadState(message?.commentCount ?? 0)
        const bState = tState.branches[parentCommentId] ?? createEmptyBranchState()
        return {
          ...prev,
          [messageId]: {
            ...tState,
            branches: {
              ...tState.branches,
              [parentCommentId]: {
                ...bState,
                isExpanded: true,
                isLoading: !options.loadMore,
                isLoadingMore: Boolean(options.loadMore),
                error: null,
              },
            },
          },
        }
      })

      try {
        const page = await fetchMessageComments(conversationId, messageId, {
          parentId: parentCommentId,
          cursor,
          limit: REPLY_COMMENTS_PAGE_SIZE,
        })
        setThreadsByMessage((prev) => {
          const tState = prev[messageId] ?? createEmptyThreadState(page.totalCount)
          const bState = tState.branches[parentCommentId] ?? createEmptyBranchState()
          // When branch previously held only locally submitted new replies, place oldest fetched items first
          const mergedItems = shouldFetchFromStart
            ? mergeCommentsById(page.comments, bState.items, 'append')
            : mergeCommentsById(bState.items, page.comments, 'append')
          return {
            ...prev,
            [messageId]: {
              ...tState,
              totalCount: page.totalCount,
              branches: {
                ...tState.branches,
                [parentCommentId]: {
                  ...bState,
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
            },
          }
        })
        onCommentCountChange?.(messageId, page.totalCount)
      } catch (err) {
        const errMsg =
          err instanceof Error
            ? err.message
            : t('comments.loadRepliesError', { defaultValue: 'Không thể tải phản hồi' })
        setThreadsByMessage((prev) => {
          const tState = prev[messageId] ?? createEmptyThreadState(message?.commentCount ?? 0)
          const bState = tState.branches[parentCommentId] ?? createEmptyBranchState()
          return {
            ...prev,
            [messageId]: {
              ...tState,
              branches: {
                ...tState.branches,
                [parentCommentId]: {
                  ...bState,
                  isLoading: false,
                  isLoadingMore: false,
                  error: errMsg,
                },
              },
            },
          }
        })
      }
    },
    [conversationId, message?.commentCount, messageId, onCommentCountChange, t, threadsByMessage],
  )

  const handleToggleBranch = useCallback(
    (comment: MessageComment) => {
      const branch = thread.branches[comment.id]
      if (branch?.isExpanded) {
        setThreadsByMessage((prev) => {
          const tState = prev[messageId]
          if (!tState) return prev
          const bState = tState.branches[comment.id] ?? createEmptyBranchState()
          return {
            ...prev,
            [messageId]: {
              ...tState,
              branches: {
                ...tState.branches,
                [comment.id]: { ...bState, isExpanded: false },
              },
            },
          }
        })
        return
      }
      if (branch?.hasLoadedOnce) {
        setThreadsByMessage((prev) => {
          const tState = prev[messageId]
          if (!tState) return prev
          return {
            ...prev,
            [messageId]: {
              ...tState,
              branches: {
                ...tState.branches,
                [comment.id]: { ...branch, isExpanded: true },
              },
            },
          }
        })
        return
      }
      void loadReplies(comment.id)
    },
    [loadReplies, messageId, thread.branches],
  )

  const handleStartReply = useCallback((comment: MessageComment) => {
    setReplyTarget({
      commentId: comment.id,
      authorName: comment.author.displayName || comment.author.fullName,
    })
    setSubmitError(null)
    requestAnimationFrame(() => {
      inputRef.current?.focus()
    })
  }, [])

  const handleCancelReply = useCallback(() => {
    // Keep draft text intact when cancelling reply target
    setReplyTarget(null)
    requestAnimationFrame(() => {
      inputRef.current?.focus()
    })
  }, [])

  const handleSubmit = useCallback(
    async (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault()
      if (!messageId || !conversationId || isSubmitting || isBlocked) return
      const trimmed = draft.trim()
      if (!trimmed) return
      if (trimmed.length > MAX_COMMENT_LENGTH) {
        setSubmitError(
          t('comments.tooLong', {
            max: MAX_COMMENT_LENGTH,
            defaultValue: `Bình luận không được vượt quá ${MAX_COMMENT_LENGTH} ký tự`,
          }),
        )
        return
      }

      const targetParentId = replyTarget?.commentId || null
      setIsSubmitting(true)
      setSubmitError(null)

      try {
        const res = await createMessageComment(conversationId, messageId, {
          content: trimmed,
          parentCommentId: targetParentId,
        })
        setThreadsByMessage((prev) => {
          const curr = prev[messageId] ?? createEmptyThreadState(res.totalCount)
          return {
            ...prev,
            [messageId]: applyCreatedCommentToState(curr, res.comment, {
              totalCount: res.totalCount,
              parentDirectReplyCount: res.parentDirectReplyCount,
              autoExpandBranch: Boolean(targetParentId),
              fromCurrentUser: true,
            }),
          }
        })
        onCommentCountChange?.(messageId, res.totalCount)
        // Clear draft & reply target only on success
        setDraftByMessage((prev) => ({ ...prev, [messageId]: '' }))
        setReplyTarget(null)
        if (!targetParentId && scrollBodyRef.current) {
          scrollBodyRef.current.scrollTo({ top: 0, behavior: 'smooth' })
        }
      } catch (err) {
        // Preserve draft and replyTarget so user can retry immediately
        setSubmitError(
          err instanceof Error
            ? err.message
            : t('comments.submitError', { defaultValue: 'Không thể gửi bình luận. Vui lòng thử lại.' }),
        )
      } finally {
        setIsSubmitting(false)
      }
    },
    [conversationId, draft, isBlocked, isSubmitting, messageId, onCommentCountChange, replyTarget, t],
  )

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void handleSubmit()
    }
  }

  const handleToggleLike = useCallback(
    async (comment: MessageComment) => {
      if (!messageId || !conversationId || pendingLikeIds[comment.id] || isBlocked) return
      setPendingLikeIds((prev) => ({ ...prev, [comment.id]: true }))
      try {
        const res = await toggleMessageCommentLike(conversationId, messageId, comment.id)
        setThreadsByMessage((prev) => {
          const curr = prev[messageId]
          if (!curr) return prev
          return {
            ...prev,
            [messageId]: applyLikeUpdateToState(curr, res.commentId, res.likesCount, {
              likedByMe: res.likedByMe,
            }),
          }
        })
      } catch (err) {
        setSubmitError(
          err instanceof Error
            ? err.message
            : t('comments.likeError', { defaultValue: 'Không thể cập nhật lượt thích' }),
        )
      } finally {
        setPendingLikeIds((prev) => {
          const next = { ...prev }
          delete next[comment.id]
          return next
        })
      }
    },
    [conversationId, isBlocked, messageId, pendingLikeIds, t],
  )

  const handleDeleteComment = useCallback(
    async (comment: MessageComment) => {
      if (!messageId || !conversationId || pendingDeleteIds[comment.id] || isBlocked) return
      setPendingDeleteIds((prev) => ({ ...prev, [comment.id]: true }))
      try {
        const res = await deleteMessageComment(conversationId, messageId, comment.id)
        setThreadsByMessage((prev) => {
          const curr = prev[messageId]
          if (!curr) return prev
          return {
            ...prev,
            [messageId]: applyDeletedCommentsToState(curr, res.deletedCommentIds, {
              totalCount: res.totalCount,
              parentCommentId: res.parentCommentId,
              parentDirectReplyCount: res.parentDirectReplyCount,
            }),
          }
        })
        onCommentCountChange?.(messageId, res.totalCount)
        if (replyTarget && res.deletedCommentIds.includes(replyTarget.commentId)) {
          setReplyTarget(null)
        }
      } catch (err) {
        setSubmitError(
          err instanceof Error
            ? err.message
            : t('comments.deleteError', { defaultValue: 'Không thể xóa bình luận' }),
        )
      } finally {
        setPendingDeleteIds((prev) => {
          const next = { ...prev }
          delete next[comment.id]
          return next
        })
      }
    },
    [conversationId, isBlocked, messageId, onCommentCountChange, pendingDeleteIds, replyTarget, t],
  )

  const previewText = useMemo(() => {
    if (!message) return ''
    return getMessagePreviewText ? getMessagePreviewText(message) : getPreviewFallback(message, isEnglish)
  }, [getMessagePreviewText, isEnglish, message])

  const handleSaveEditComment = useCallback(async (comment: MessageComment) => {
    const trimmed = editingContent.trim()
    if (!trimmed || !messageId || isSavingEdit) return
    setIsSavingEdit(true)
    try {
      const res = await updateMessageComment(conversationId, messageId, comment.id, trimmed)
      setThreadsByMessage((prev) => {
        const curr = prev[messageId]
        if (!curr) return prev
        const patchComment = (c: MessageComment) =>
          c.id === comment.id ? { ...c, content: res.content, editedAt: res.editedAt } : c
        const nextBranches: Record<string, CommentBranchState> = {}
        for (const [k, b] of Object.entries(curr.branches)) {
          nextBranches[k] = { ...b, items: b.items.map(patchComment) }
        }
        return {
          ...prev,
          [messageId]: {
            ...curr,
            roots: curr.roots.map(patchComment),
            branches: nextBranches,
          },
        }
      })
      setEditingCommentId(null)
      setEditingContent('')
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : t('comments.editError', { defaultValue: 'Không thể sửa bình luận' }))
    } finally {
      setIsSavingEdit(false)
    }
  }, [conversationId, editingContent, isSavingEdit, messageId, t])

  const renderCommentCard = (comment: MessageComment, visualLevel: number) => {
    const showMention = shouldShowReplyMention(comment)
    const isLiking = Boolean(pendingLikeIds[comment.id])
    const isDeleting = Boolean(pendingDeleteIds[comment.id])
    const isEditing = editingCommentId === comment.id
    const timeLabel = formatCommentTime(comment.createdAt, locale)

    return (
      <div className={`mc-comment-core mc-level-${visualLevel}`} data-comment-id={comment.id} data-depth={comment.depth}>
        <AvatarFallback
          className="mc-avatar"
          name={comment.author.displayName || comment.author.fullName}
          src={comment.author.avatarUrl || ''}
        />
        <div className="mc-content-col">
          <div className="mc-bubble">
            <div className="mc-bubble-header">
              <span className="mc-author-name">{comment.author.displayName || comment.author.fullName}</span>
              {comment.author.isMessageAuthor ? (
                <span className="mc-author-badge">
                  <PenLine size={10} aria-hidden="true" />
                  <span>{t('comments.authorBadge', { defaultValue: 'Tác giả' })}</span>
                </span>
              ) : null}
            </div>
            {isEditing ? (
              <div className="mc-edit-inline" style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                <input
                  type="text"
                  value={editingContent}
                  maxLength={MAX_COMMENT_LENGTH}
                  onChange={(e) => setEditingContent(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      void handleSaveEditComment(comment)
                    } else if (e.key === 'Escape') {
                      setEditingCommentId(null)
                      setEditingContent('')
                    }
                  }}
                  disabled={isSavingEdit}
                  autoFocus
                  style={{ flex: 1, fontSize: 13, padding: '4px 8px', borderRadius: 8, border: '1px solid var(--border, #cbd5e1)', background: 'transparent', color: 'inherit' }}
                />
                <button
                  type="button"
                  className="mc-action-link"
                  disabled={!editingContent.trim() || isSavingEdit}
                  onClick={() => void handleSaveEditComment(comment)}
                >
                  {t('comments.saveEdit', { defaultValue: 'Lưu' })}
                </button>
                <button
                  type="button"
                  className="mc-action-link"
                  disabled={isSavingEdit}
                  onClick={() => {
                    setEditingCommentId(null)
                    setEditingContent('')
                  }}
                >
                  {t('comments.cancelReply', { defaultValue: 'Hủy' })}
                </button>
              </div>
            ) : (
              <p className="mc-bubble-text">
                {showMention && comment.replyTo ? (
                  <span className="mc-reply-mention">@{comment.replyTo.fullName} </span>
                ) : null}
                <span>{comment.content}</span>
              </p>
            )}
          </div>
          <div className="mc-actions-row">
            <span className="mc-time">
              {timeLabel}
              {comment.editedAt ? ` · ${t('comments.edited', { defaultValue: 'đã sửa' })}` : ''}
            </span>
            <button
              className={`mc-action-link ${comment.likedByMe ? 'is-liked' : ''}`}
              disabled={isLiking || isBlocked}
              onClick={() => void handleToggleLike(comment)}
              type="button"
            >
              {comment.likedByMe
                ? t('comments.unlike', { defaultValue: 'Bỏ thích' })
                : t('comments.like', { defaultValue: 'Thích' })}
            </button>
            <button
              className="mc-action-link"
              disabled={isBlocked}
              onClick={() => handleStartReply(comment)}
              type="button"
            >
              {t('comments.reply', { defaultValue: 'Phản hồi' })}
            </button>
            {comment.likesCount > 0 ? (
              <span
                className={`mc-like-pill ${comment.likedByMe ? 'is-liked' : ''}`}
                aria-label={t('comments.likesCount', { count: comment.likesCount, defaultValue: `${comment.likesCount} lượt thích` })}
              >
                <span className="mc-like-pill-icon" aria-hidden="true">
                  <ThumbsUp size={10} strokeWidth={2.4} />
                </span>
                <span>{comment.likesCount}</span>
              </span>
            ) : null}
            {(comment.canEdit ?? (Boolean(currentUserId) && String(comment.author.id) === String(currentUserId))) && !isEditing ? (
              <button
                aria-label={t('comments.edit', { defaultValue: 'Chỉnh sửa bình luận' })}
                className="mc-action-link"
                disabled={isBlocked}
                onClick={() => {
                  setEditingCommentId(comment.id)
                  setEditingContent(comment.content)
                }}
                title={t('comments.edit', { defaultValue: 'Chỉnh sửa bình luận' })}
                type="button"
              >
                <PenLine size={12} />
              </button>
            ) : null}
            {comment.canDelete ? (
              <button
                aria-label={t('comments.delete', { defaultValue: 'Xóa bình luận' })}
                className="mc-action-link mc-action-delete"
                disabled={isDeleting || isBlocked}
                onClick={() => void handleDeleteComment(comment)}
                title={t('comments.delete', { defaultValue: 'Xóa bình luận' })}
                type="button"
              >
                {isDeleting ? <Loader2 size={12} className="mc-spin" /> : <Trash2 size={12} />}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    )
  }

  const renderBranchToggle = (comment: MessageComment, branch: CommentBranchState | undefined, compact = false) => {
    const isExpanded = Boolean(branch?.isExpanded)
    const remaining = countUnloadedReplies(comment, branch)
    const showExpandBtn = comment.directReplyCount > 0 && !isExpanded
    const showLoadMoreBtn = isExpanded && (Boolean(branch?.hasMore) || (!branch?.hasLoadedOnce && remaining > 0))
    const showCollapseBtn = isExpanded && comment.directReplyCount > 0

    if (!showExpandBtn && !showLoadMoreBtn && !showCollapseBtn && !branch?.isLoading && !branch?.error) {
      return null
    }

    return (
      <div className={`mc-branch-controls ${compact ? 'is-compact' : ''}`}>
        {branch?.isLoading ? (
          <span className="mc-branch-status">
            <Loader2 size={13} className="mc-spin" />
            <span>{t('comments.loadingReplies', { defaultValue: 'Đang tải phản hồi' })}</span>
          </span>
        ) : null}
        {branch?.error ? (
          <button
            className="mc-branch-btn is-error"
            onClick={() => void loadReplies(comment.id, { loadMore: branch.hasLoadedOnce })}
            type="button"
          >
            <RotateCcw size={12} />
            <span>{t('comments.retry', { defaultValue: 'Thử lại' })}</span>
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
              {t('comments.viewReplies', {
                count: comment.directReplyCount,
                defaultValue: `Xem ${comment.directReplyCount} phản hồi`,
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
                ? t('comments.loadMoreRepliesCount', {
                    count: remaining,
                    defaultValue: `Xem thêm ${remaining} phản hồi`,
                  })
                : t('comments.loadMoreReplies', { defaultValue: 'Xem thêm phản hồi' })}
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
            <span>{t('comments.collapseReplies', { defaultValue: 'Thu gọn' })}</span>
          </button>
        ) : null}
      </div>
    )
  }

  /**
   * Renders a root (depth 0) comment and its tree up to 3 visual levels:
   *  - Level 0: A
   *  - Level 1: B (curved connector from A)
   *  - Level 2: C and all deeper descendants D, E... aligned on the same level 2 margin,
   *             each keeping its own directReplyCount toggle and @parentName mention.
   */
  const renderRootTree = (root: MessageComment) => {
    const branchA = thread.branches[root.id]
    const showBranchA = Boolean(branchA?.isExpanded && branchA.items.length > 0)
    const hasRootFooter =
      root.directReplyCount > 0 || Boolean(branchA?.isLoading) || Boolean(branchA?.error)

    return (
      <article className="mc-root-item" key={root.id}>
        <div className={`mc-root-body ${showBranchA || hasRootFooter ? 'has-children-rail' : ''}`}>
          {renderCommentCard(root, 0)}

          {showBranchA || hasRootFooter ? (
            <div className="mc-children-list mc-children-level-1">
              {showBranchA
                ? branchA!.items.map((level1Item) => {
                    const branchB = thread.branches[level1Item.id]
                    const showBranchB = Boolean(branchB?.isExpanded && branchB.items.length > 0)
                    const hasLevel1Footer =
                      level1Item.directReplyCount > 0 ||
                      Boolean(branchB?.isLoading) ||
                      Boolean(branchB?.error)

                    // Build flat list of level-2 items (C + any expanded descendants D, E...)
                    const level2Rows: FlatCommentRow[] = []
                    if (showBranchB) {
                      for (const level2Item of branchB!.items) {
                        level2Rows.push({ comment: level2Item, level: 2 })
                        const nested: MessageComment[] = []
                        flattenDeepReplies(level2Item, thread.branches, nested)
                        for (const deep of nested) {
                          level2Rows.push({ comment: deep, level: 2 })
                        }
                      }
                    }

                    return (
                      <div className="mc-branch-item" key={level1Item.id}>
                        <div className={`mc-branch-node ${showBranchB || hasLevel1Footer ? 'has-children-rail' : ''}`}>
                          {renderCommentCard(level1Item, 1)}

                          {showBranchB || hasLevel1Footer ? (
                            <div className="mc-children-list mc-children-level-2">
                              {level2Rows.map((row) => {
                                const deepBranch = thread.branches[row.comment.id]
                                const hasDeepToggle =
                                  row.comment.directReplyCount > 0 ||
                                  Boolean(deepBranch?.isLoading) ||
                                  Boolean(deepBranch?.error)
                                return (
                                  <div
                                    className={`mc-branch-item ${row.comment.depth >= 3 ? 'is-deep-sibling' : ''}`}
                                    key={row.comment.id}
                                  >
                                    {renderCommentCard(row.comment, 2)}
                                    {hasDeepToggle ? renderBranchToggle(row.comment, deepBranch, true) : null}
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
      </article>
    )
  }

  return (
    <>
      {isOpen ? (
        <button
          aria-label={t('comments.closeAria', { defaultValue: 'Đóng bình luận' })}
          className="mc-backdrop"
          onClick={onClose}
          type="button"
        />
      ) : null}
      <aside
        aria-hidden={!isOpen}
        aria-label={t('comments.panelTitle', { defaultValue: 'Bình luận' })}
        aria-modal={isOpen ? 'true' : undefined}
        className={`mc-panel ${isOpen ? 'is-open' : ''}`}
        role="complementary"
      >
        <div className="mc-sheet-handle" aria-hidden="true" />
        <header className="mc-header">
          <div className="mc-header-title">
            <span className="mc-header-icon" aria-hidden="true">
              <MessageSquare size={17} />
            </span>
            <div>
              <h3>{t('comments.panelTitle', { defaultValue: 'Bình luận' })}</h3>
              <span className="mc-header-count">
                {t('comments.countLabel', {
                  count: thread.totalCount,
                  defaultValue: `${thread.totalCount} bình luận`,
                })}
              </span>
            </div>
          </div>
          <button
            aria-label={t('comments.closeAria', { defaultValue: 'Đóng bình luận' })}
            className="mc-close-btn"
            data-modal-close="true"
            onClick={onClose}
            type="button"
          >
            <X size={18} />
          </button>
        </header>

        {message ? (
          <div className="mc-original-preview">
            <AvatarFallback
              className="mc-preview-avatar"
              name={message.senderName || conversation.name}
              src={message.senderAvatar || (message.author === 'them' ? conversation.avatar : '')}
            />
            <div className="mc-preview-body">
              <div className="mc-preview-meta">
                <strong>
                  {message.author === 'me'
                    ? currentUserName || t('comments.you', { defaultValue: 'Bạn' })
                    : message.senderName || conversation.name}
                </strong>
                <span>{message.time}</span>
              </div>
              <p className="mc-preview-text">{previewText}</p>
            </div>
          </div>
        ) : null}

        <div className="mc-body" ref={scrollBodyRef}>
          {thread.isLoadingRoots && thread.roots.length === 0 ? (
            <div className="mc-state-box">
              <Loader2 size={20} className="mc-spin" />
              <span>{t('comments.loading', { defaultValue: 'Đang tải bình luận' })}</span>
            </div>
          ) : thread.rootsError && thread.roots.length === 0 ? (
            <div className="mc-state-box is-error">
              <AlertCircle size={20} />
              <span>{thread.rootsError}</span>
              <button
                className="mc-retry-btn"
                onClick={() => void loadRootComments(messageId)}
                type="button"
              >
                <RotateCcw size={13} />
                <span>{t('comments.retry', { defaultValue: 'Thử lại' })}</span>
              </button>
            </div>
          ) : thread.roots.length === 0 ? (
            <div className="mc-state-box mc-empty">
              <MessageSquare size={26} strokeWidth={1.6} />
              <strong>{t('comments.emptyTitle', { defaultValue: 'Chưa có bình luận nào' })}</strong>
              <span>{t('comments.emptyHint', { defaultValue: 'Hãy bắt đầu thảo luận cho tin nhắn này.' })}</span>
            </div>
          ) : (
            <div className="mc-thread-list">
              {thread.rootsError ? (
                <div className="mc-inline-error">
                  <AlertCircle size={14} />
                  <span>{thread.rootsError}</span>
                  <button
                    className="mc-inline-retry"
                    onClick={() => void loadRootComments(messageId, { loadMore: true })}
                    type="button"
                  >
                    {t('comments.retry', { defaultValue: 'Thử lại' })}
                  </button>
                </div>
              ) : null}

              {thread.roots.map((root) => renderRootTree(root))}

              {thread.rootsHasMore ? (
                <button
                  className="mc-load-more-roots"
                  disabled={thread.isLoadingMoreRoots}
                  onClick={() => void loadRootComments(messageId, { loadMore: true })}
                  type="button"
                >
                  {thread.isLoadingMoreRoots ? <Loader2 size={14} className="mc-spin" /> : null}
                  <span>{t('comments.loadMoreRoots', { defaultValue: 'Xem thêm bình luận' })}</span>
                </button>
              ) : null}
            </div>
          )}
        </div>

        <footer className="mc-composer-wrap">
          {replyTarget ? (
            <div className="mc-replying-bar" role="status">
              <span className="mc-replying-text">
                {t('comments.replyingTo', {
                  name: replyTarget.authorName,
                  defaultValue: `Đang trả lời ${replyTarget.authorName}`,
                })}
                <span aria-hidden="true"> · </span>
                <button
                  className="mc-cancel-reply-btn"
                  onClick={handleCancelReply}
                  type="button"
                >
                  {t('comments.cancelReply', { defaultValue: 'Hủy' })}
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
              name={currentUserName || t('comments.you', { defaultValue: 'Bạn' })}
              src={currentUserAvatar || ''}
            />
            <div className={`mc-composer-pill ${isBlocked ? 'is-disabled' : ''}`}>
              <textarea
                ref={inputRef}
                aria-label={
                  replyTarget
                    ? t('comments.replyPlaceholder', { defaultValue: 'Viết phản hồi' })
                    : t('comments.commentPlaceholder', { defaultValue: 'Viết bình luận' })
                }
                disabled={isBlocked || !message}
                maxLength={MAX_COMMENT_LENGTH}
                onChange={(e) => {
                  const val = e.target.value
                  setDraftByMessage((prev) => ({ ...prev, [messageId]: val }))
                  if (submitError) setSubmitError(null)
                }}
                onKeyDown={handleComposerKeyDown}
                placeholder={
                  isBlocked
                    ? t('comments.blockedPlaceholder', { defaultValue: 'Hội thoại đã bị chặn' })
                    : replyTarget
                      ? t('comments.replyPlaceholder', { defaultValue: 'Viết phản hồi' })
                      : t('comments.commentPlaceholder', { defaultValue: 'Viết bình luận' })
                }
                rows={1}
                value={draft}
              />
              <button
                aria-label={t('comments.sendAria', { defaultValue: 'Gửi bình luận' })}
                className="mc-send-btn"
                disabled={!draft.trim() || isSubmitting || isBlocked || !message}
                type="submit"
              >
                {isSubmitting ? <Loader2 size={16} className="mc-spin" /> : <SendHorizontal size={16} />}
              </button>
            </div>
          </form>
        </footer>
      </aside>
    </>
  )
}
