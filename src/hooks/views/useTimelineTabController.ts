import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import type { TFunction } from 'i18next'
import { timelineApi } from '../../services/api/timelineApi'
import type { AuthUser } from '../../services/api/authApi'
import type { PostPrivacy, TimelinePost } from '../../types/timeline'
import type { ConfirmDialogState } from '../../components/ui/ConfirmDialog'
import {
  buildPostSubmissionContent,
  findPostFeelingById,
  type PostFeelingId,
} from '../../utils/postComposer'
import {
  PROFILE_LIMITS,
  validateCommentContent,
  validateImageFile,
  validatePostContent,
} from '../../utils/profileValidation'

export type ComposerFocusSection = 'default' | 'media' | 'feeling' | 'emoji'

export type PendingMediaItem = {
  file: File
  previewUrl: string
  isVideo: boolean
}

const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime'])
const MAX_VIDEO_SIZE_BYTES = 25 * 1024 * 1024

type UseTimelineTabControllerParams = {
  posts: TimelinePost[]
  currentUser: AuthUser | null
  isOwnProfile: boolean
  highlightedPostId?: string | null
  onCreatePost: (payload: {
    content: string
    mediaUrls: string[]
    files?: File[]
    privacy: PostPrivacy
  }) => Promise<void>
  onUpdatePost?: (
    postId: string,
    updates: {
      content: string
      privacy: PostPrivacy
      mediaUrls: string[]
      newFiles?: File[]
    },
  ) => Promise<void>
  onToggleSavePost?: (postId: string) => Promise<void>
  onSharePost?: (post: TimelinePost) => Promise<boolean | void> | boolean | void
  onAddComment: (postId: string, content: string) => Promise<void>
  onUpdateComment?: (postId: string, commentId: string, content: string) => Promise<void>
  t: TFunction<'profile'>
}

function validatePendingMediaFiles(
  incomingFiles: File[],
  existingCount: number,
  imageLabel: string,
  t: TFunction<'profile'>,
): { items: PendingMediaItem[]; error: string | null } {
  if (existingCount + incomingFiles.length > PROFILE_LIMITS.POST_MAX_MEDIA) {
    return {
      items: [],
      error: t('errors.postMediaTooMany', {
        defaultValue: `Mỗi bài viết chỉ được đính kèm tối đa ${PROFILE_LIMITS.POST_MAX_MEDIA} tệp media!`,
      }),
    }
  }

  const validItems: PendingMediaItem[] = []
  for (const file of incomingFiles) {
    if (file.type.startsWith('video/')) {
      if (!ALLOWED_VIDEO_TYPES.has(file.type)) {
        validItems.forEach((item) => URL.revokeObjectURL(item.previewUrl))
        return {
          items: [],
          error: t('errors.invalidImageType', {
            defaultValue: 'Định dạng tệp không được hỗ trợ (hỗ trợ ảnh JPG/PNG/WebP/GIF hoặc video MP4/WebM/MOV)!',
          }),
        }
      }
      if (file.size > MAX_VIDEO_SIZE_BYTES) {
        validItems.forEach((item) => URL.revokeObjectURL(item.previewUrl))
        return {
          items: [],
          error: t('errors.imageTooLarge', {
            label: 'video',
            maxMb: 25,
            defaultValue: 'Dung lượng video vượt quá 25MB!',
          }),
        }
      }
      validItems.push({ file, previewUrl: URL.createObjectURL(file), isVideo: true })
    } else {
      const validation = validateImageFile(
        file,
        {
          maxSizeBytes: PROFILE_LIMITS.MAX_MEDIA_FILE_SIZE,
          label: imageLabel,
        },
        t,
      )
      if (!validation.isValid) {
        validItems.forEach((item) => URL.revokeObjectURL(item.previewUrl))
        return {
          items: [],
          error: validation.error || t('errors.invalidImageType', { defaultValue: 'Định dạng tệp không được hỗ trợ!' }),
        }
      }
      validItems.push({ file, previewUrl: URL.createObjectURL(file), isVideo: false })
    }
  }

  return { items: validItems, error: null }
}

export function useTimelineTabController({
  posts,
  currentUser,
  isOwnProfile,
  highlightedPostId = null,
  onCreatePost,
  onUpdatePost,
  onToggleSavePost,
  onSharePost,
  onAddComment,
  onUpdateComment,
  t,
}: UseTimelineTabControllerParams) {
  const [content, setContent] = useState('')
  const [selectedMedia, setSelectedMedia] = useState<PendingMediaItem[]>([])
  const selectedMediaRef = useRef<PendingMediaItem[]>([])
  selectedMediaRef.current = selectedMedia
  const [privacy, setPrivacy] = useState<PostPrivacy>('public')
  const [selectedFeelingId, setSelectedFeelingId] = useState<PostFeelingId | null>(null)
  const [isComposerOpen, setIsComposerOpen] = useState(false)
  const [composerSection, setComposerSection] = useState<ComposerFocusSection>('default')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [composerError, setComposerError] = useState<string | null>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)

  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({})
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({})
  const [commentErrors, setCommentErrors] = useState<Record<string, string | null>>({})
  const [submittingCommentPostId, setSubmittingCommentPostId] = useState<string | null>(null)

  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editCommentContent, setEditCommentContent] = useState('')
  const [isUpdatingComment, setIsUpdatingComment] = useState(false)

  const [lightboxState, setLightboxState] = useState<{
    images: string[]
    initialIndex: number
  } | null>(null)

  const [editingPost, setEditingPost] = useState<TimelinePost | null>(null)
  const [editContent, setEditContent] = useState('')
  const [editPrivacy, setEditPrivacy] = useState<PostPrivacy>('public')
  const [editMediaUrls, setEditMediaUrls] = useState<string[]>([])
  const [editNewMedia, setEditNewMedia] = useState<PendingMediaItem[]>([])
  const editNewMediaRef = useRef<PendingMediaItem[]>([])
  editNewMediaRef.current = editNewMedia
  const editImageInputRef = useRef<HTMLInputElement>(null)
  const [isUpdatingPost, setIsUpdatingPost] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const [feedFilter, setFeedFilter] = useState<'all' | 'saved'>('all')
  const [savedPosts, setSavedPosts] = useState<TimelinePost[]>([])
  const [savedHasMore, setSavedHasMore] = useState(false)
  const [isLoadingSaved, setIsLoadingSaved] = useState(false)
  const [isLoadingMoreSaved, setIsLoadingMoreSaved] = useState(false)
  const [copiedPostId, setCopiedPostId] = useState<string | null>(null)

  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [isConfirmWorking, setIsConfirmWorking] = useState(false)

  useEffect(() => {
    return () => {
      selectedMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
      editNewMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    }
  }, [])

  useEffect(() => {
    if (!highlightedPostId) return
    const el = document.getElementById(`post-${highlightedPostId}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [highlightedPostId, posts.length])

  useEffect(() => {
    if (!isOwnProfile || feedFilter !== 'saved' || !currentUser) return
    let active = true
    setIsLoadingSaved(true)
    void timelineApi
      .fetchSavedPostsPage({ limit: 20, offset: 0 })
      .then((res) => {
        if (!active) return
        setSavedPosts(res.posts)
        setSavedHasMore(res.hasMore)
      })
      .catch(() => {
        if (!active) return
        setSavedPosts([])
        setSavedHasMore(false)
      })
      .finally(() => {
        if (active) setIsLoadingSaved(false)
      })
    return () => {
      active = false
    }
  }, [isOwnProfile, feedFilter, currentUser])

  async function handleLoadMoreSaved() {
    if (isLoadingMoreSaved || !savedHasMore) return
    setIsLoadingMoreSaved(true)
    try {
      const res = await timelineApi.fetchSavedPostsPage({
        limit: 20,
        offset: savedPosts.length,
      })
      setSavedPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id))
        return [...prev, ...res.posts.filter((p) => !seen.has(p.id))]
      })
      setSavedHasMore(res.hasMore)
    } finally {
      setIsLoadingMoreSaved(false)
    }
  }

  function startEditingPost(post: TimelinePost) {
    editNewMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    setEditingPost(post)
    setEditContent(post.content)
    setEditPrivacy(post.privacy)
    setEditMediaUrls([...post.mediaUrls])
    setEditNewMedia([])
    setEditError(null)
  }

  function cancelEditingPost() {
    editNewMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    setEditingPost(null)
    setEditContent('')
    setEditMediaUrls([])
    setEditNewMedia([])
    setEditError(null)
  }

  function handleEditMediaSelect(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files
    if (!files || files.length === 0) return
    setEditError(null)
    const { items, error } = validatePendingMediaFiles(
      Array.from(files),
      editMediaUrls.length + editNewMedia.length,
      t('errors.postImageLabel', { defaultValue: 'ảnh bài viết' }),
      t,
    )
    if (error) {
      setEditError(error)
    } else {
      setEditNewMedia((prev) => [...prev, ...items])
    }
    event.target.value = ''
  }

  async function handleSaveEdit(postId: string) {
    setEditError(null)
    const totalMediaCount = editMediaUrls.length + editNewMedia.length
    const validation = validatePostContent(editContent, totalMediaCount, t)
    if (!validation.isValid) {
      setEditError(validation.error || t('errors.postInvalid', { defaultValue: 'Bài viết không hợp lệ!' }))
      return
    }

    if (!onUpdatePost) return
    try {
      setIsUpdatingPost(true)
      const newFiles = editNewMedia.map((m) => m.file)
      await onUpdatePost(postId, {
        content: editContent.trim(),
        privacy: editPrivacy,
        mediaUrls: editMediaUrls,
        newFiles: newFiles.length > 0 ? newFiles : undefined,
      })
      cancelEditingPost()
    } catch {
      setEditError(t('postUpdateFailed', { defaultValue: 'Không thể cập nhật bài viết!' }))
    } finally {
      setIsUpdatingPost(false)
    }
  }

  function handleRemoveEditMedia(index: number) {
    setEditMediaUrls((prev) => prev.filter((_, i) => i !== index))
  }

  function handleRemoveEditNewMedia(index: number) {
    setEditNewMedia((prev) => {
      const target = prev[index]
      if (target) URL.revokeObjectURL(target.previewUrl)
      return prev.filter((_, i) => i !== index)
    })
  }

  async function handleToggleSaveClick(postId: string) {
    if (!onToggleSavePost) return
    await onToggleSavePost(postId)
    if (feedFilter === 'saved') {
      setSavedPosts((prev) => prev.filter((p) => p.id !== postId))
    }
  }

  async function handleShareClick(post: TimelinePost) {
    const result = onSharePost ? await onSharePost(post) : false
    if (result === true) {
      setCopiedPostId(post.id)
      window.setTimeout(() => {
        setCopiedPostId((prev) => (prev === post.id ? null : prev))
      }, 1800)
    }
  }

  const selectedFeelingOption = findPostFeelingById(selectedFeelingId)
  const feelingSubmissionTag = selectedFeelingOption
    ? selectedFeelingOption.category === 'feeling'
      ? t('composerFeelingSubmission', {
          emoji: selectedFeelingOption.emoji,
          label: t(selectedFeelingOption.i18nKey, { defaultValue: selectedFeelingOption.defaultVi }),
          defaultValue: `Đang cảm thấy ${selectedFeelingOption.emoji} ${selectedFeelingOption.defaultVi}`,
        })
      : t('composerActivitySubmission', {
          emoji: selectedFeelingOption.emoji,
          label: t(selectedFeelingOption.i18nKey, { defaultValue: selectedFeelingOption.defaultVi }),
          defaultValue: `${selectedFeelingOption.emoji} ${selectedFeelingOption.defaultVi}`,
        })
    : null

  function openComposer(section: ComposerFocusSection = 'default') {
    setComposerSection(section)
    setComposerError(null)
    setIsComposerOpen(true)
  }

  function closeComposer() {
    if (isSubmitting) return
    setIsComposerOpen(false)
  }

  function addComposerMediaFiles(incomingFiles: File[]) {
    if (incomingFiles.length === 0) return false
    setComposerError(null)
    const { items, error } = validatePendingMediaFiles(
      incomingFiles,
      selectedMediaRef.current.length,
      t('postMediaPhotoLabel', { defaultValue: 'ảnh đính kèm' }),
      t,
    )
    if (error) {
      setComposerError(error)
      return false
    }
    setSelectedMedia((prev) => [...prev, ...items])
    return true
  }

  function handleMediaSelect(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files
    if (!files || files.length === 0) return
    addComposerMediaFiles(Array.from(files))
    event.target.value = ''
  }

  function handleRemoveMedia(index: number) {
    setSelectedMedia((prev) => {
      const target = prev[index]
      if (target) URL.revokeObjectURL(target.previewUrl)
      return prev.filter((_, i) => i !== index)
    })
    setComposerError(null)
  }

  function clearAllComposerMedia() {
    selectedMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    setSelectedMedia([])
    setComposerError(null)
  }

  function clearComposerDraft() {
    selectedMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    setContent('')
    setSelectedMedia([])
    setSelectedFeelingId(null)
    setComposerError(null)
  }

  async function handleComposerSubmit(event?: FormEvent): Promise<boolean> {
    event?.preventDefault()
    setComposerError(null)

    const finalContent = buildPostSubmissionContent(content, feelingSubmissionTag)
    const validation = validatePostContent(finalContent, selectedMedia.length, t)
    if (!validation.isValid) {
      setComposerError(
        validation.error || t('errors.postInvalid', { defaultValue: 'Bài viết không hợp lệ!' }),
      )
      return false
    }

    try {
      setIsSubmitting(true)
      await onCreatePost({
        content: finalContent,
        mediaUrls: [],
        files: selectedMedia.map((item) => item.file),
        privacy,
      })
      selectedMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
      setContent('')
      setSelectedMedia([])
      setSelectedFeelingId(null)
      setIsComposerOpen(false)
      return true
    } catch {
      // Error toast is already displayed by ProfilePage
      return false
    } finally {
      setIsSubmitting(false)
    }
  }

  function toggleComments(postId: string) {
    setExpandedComments((prev) => ({
      ...prev,
      [postId]: !prev[postId],
    }))
  }

  async function handleSendComment(postId: string) {
    const text = commentInputs[postId]?.trim() || ''
    const validation = validateCommentContent(text, t)
    if (!validation.isValid) {
      setCommentErrors((prev) => ({
        ...prev,
        [postId]: validation.error || t('errors.commentEmpty', { defaultValue: 'Nội dung bình luận không hợp lệ!' }),
      }))
      return
    }

    setCommentErrors((prev) => ({ ...prev, [postId]: null }))
    try {
      setSubmittingCommentPostId(postId)
      await onAddComment(postId, text)
      setCommentInputs((prev) => ({ ...prev, [postId]: '' }))
      setExpandedComments((prev) => ({ ...prev, [postId]: true }))
    } catch {
      // Error toast handled by parent
    } finally {
      setSubmittingCommentPostId(null)
    }
  }

  async function handleSaveCommentEdit(postId: string, commentId: string) {
    if (!onUpdateComment) return
    const text = editCommentContent.trim()
    const validation = validateCommentContent(text, t)
    if (!validation.isValid) {
      setCommentErrors((prev) => ({
        ...prev,
        [postId]: validation.error || t('errors.commentEmpty', { defaultValue: 'Nội dung bình luận không hợp lệ!' }),
      }))
      return
    }
    try {
      setIsUpdatingComment(true)
      await onUpdateComment(postId, commentId, text)
      setEditingCommentId(null)
      setEditCommentContent('')
      setCommentErrors((prev) => ({ ...prev, [postId]: null }))
    } finally {
      setIsUpdatingComment(false)
    }
  }

  async function executeConfirmDialog() {
    if (!confirmDialog) return
    try {
      setIsConfirmWorking(true)
      await confirmDialog.onConfirm()
      setConfirmDialog(null)
    } finally {
      setIsConfirmWorking(false)
    }
  }

  function formatRelativeTime(dateStr: string) {
    const time = new Date(dateStr).getTime()
    const diff = Math.max(0, Date.now() - time)
    const minutes = Math.floor(diff / 60000)
    const hours = Math.floor(diff / 3600000)
    const days = Math.floor(diff / 86400000)

    if (minutes < 1) return t('justNow', { defaultValue: 'Vừa xong' })
    if (minutes < 60) return `${minutes} ${t('minutesAgo', { defaultValue: 'phút trước' })}`
    if (hours < 24) return `${hours} ${t('hoursAgo', { defaultValue: 'giờ trước' })}`
    return `${days} ${t('daysAgo', { defaultValue: 'ngày trước' })}`
  }

  return {
    content,
    setContent,
    selectedMedia,
    privacy,
    setPrivacy,
    selectedFeelingId,
    setSelectedFeelingId,
    selectedFeelingOption,
    feelingSubmissionTag,
    isComposerOpen,
    composerSection,
    setComposerSection,
    openComposer,
    closeComposer,
    isSubmitting,
    composerError,
    setComposerError,
    imageInputRef,
    addComposerMediaFiles,
    clearAllComposerMedia,
    clearComposerDraft,
    expandedComments,
    commentInputs,
    setCommentInputs,
    commentErrors,
    setCommentErrors,
    submittingCommentPostId,
    editingCommentId,
    setEditingCommentId,
    editCommentContent,
    setEditCommentContent,
    isUpdatingComment,
    lightboxState,
    setLightboxState,
    editingPost,
    editContent,
    setEditContent,
    editPrivacy,
    setEditPrivacy,
    editMediaUrls,
    editNewMedia,
    editImageInputRef,
    isUpdatingPost,
    editError,
    setEditError,
    feedFilter,
    setFeedFilter,
    savedPosts,
    savedHasMore,
    isLoadingSaved,
    isLoadingMoreSaved,
    copiedPostId,
    confirmDialog,
    setConfirmDialog,
    isConfirmWorking,
    handleLoadMoreSaved,
    startEditingPost,
    cancelEditingPost,
    handleEditMediaSelect,
    handleSaveEdit,
    handleRemoveEditMedia,
    handleRemoveEditNewMedia,
    handleToggleSaveClick,
    handleShareClick,
    handleMediaSelect,
    handleRemoveMedia,
    handleComposerSubmit,
    toggleComments,
    handleSendComment,
    handleSaveCommentEdit,
    executeConfirmDialog,
    formatRelativeTime,
  }
}
