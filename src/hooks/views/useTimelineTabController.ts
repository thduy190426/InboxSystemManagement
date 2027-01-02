import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import type { TFunction } from 'i18next'
import { timelineApi } from '../../services/api/timelineApi'
import type { AuthUser } from '../../services/api/authApi'
import type {
  PostLightboxState,
  PostLocation,
  PostPrivacy,
  PostTagDraft,
  TimelinePost,
} from '../../types/timeline'
import {
  buildDraftTagsFromPost,
  haveSamePostLocation,
  haveSamePostTags,
} from '../../utils/postTagsAndLocation'
import type { ConfirmDialogState } from '../../components/ui/ConfirmDialog'
import {
  buildPostSubmissionContent,
  findPostFeelingById,
  parsePostFeelingFromContent,
  type PostFeelingId,
} from '../../utils/postComposer'
import {
  PROFILE_LIMITS,
  validateCommentContent,
  validateImageFile,
  validatePostContent,
} from '../../utils/profileValidation'
import { useSubscription } from '../../components/providers/SubscriptionProvider'

export type ComposerFocusSection = 'default' | 'media' | 'feeling' | 'emoji' | 'tag' | 'location'

export type PendingMediaItem = {
  file: File
  previewUrl: string
  isVideo: boolean
}

const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime'])
const VIDEO_EXTENSION_TO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  qt: 'video/quicktime',
}

function resolveVideoMimeType(file: File): string | null {
  const mime = String(file.type || '').toLowerCase()
  if (mime.startsWith('video/')) {
    return mime
  }
  const ext = file.name.split('.').pop()?.toLowerCase() || ''
  return VIDEO_EXTENSION_TO_MIME[ext] ?? null
}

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
    location?: PostLocation | null
    tags?: PostTagDraft[]
  }) => Promise<void>
  onUpdatePost?: (
    postId: string,
    updates: {
      content: string
      privacy: PostPrivacy
      mediaUrls: string[]
      newFiles?: File[]
      location?: PostLocation | null
      tags?: PostTagDraft[]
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
  limits: {
    maxPostMedia: number
    maxAttachmentSizeMB: number
  },
): { items: PendingMediaItem[]; error: string | null } {
  const maxPostMedia = Math.min(PROFILE_LIMITS.POST_MAX_MEDIA, Math.max(1, limits.maxPostMedia))
  const maxVideoMB = Math.min(50, Math.max(1, limits.maxAttachmentSizeMB))
  const maxImageMB = Math.min(10, Math.max(1, limits.maxAttachmentSizeMB))
  const maxVideoBytes = maxVideoMB * 1024 * 1024
  const maxImageBytes = maxImageMB * 1024 * 1024

  if (existingCount + incomingFiles.length > maxPostMedia) {
    return {
      items: [],
      error: t('errors.postMediaTooManyWithLimit', {
        max: maxPostMedia,
        defaultValue: `Gói hiện tại chỉ cho phép đính kèm tối đa ${maxPostMedia} ảnh/video mỗi bài`,
      }),
    }
  }

  const validItems: PendingMediaItem[] = []
  for (const file of incomingFiles) {
    if (!file || file.size <= 0) {
      validItems.forEach((item) => URL.revokeObjectURL(item.previewUrl))
      return {
        items: [],
        error: t('errors.emptyMediaFile', {
          defaultValue: 'Tệp media rỗng hoặc không đọc được. Vui lòng chọn tệp khác.',
        }),
      }
    }

    const videoMime = resolveVideoMimeType(file)
    if (videoMime !== null) {
      if (!ALLOWED_VIDEO_TYPES.has(videoMime)) {
        validItems.forEach((item) => URL.revokeObjectURL(item.previewUrl))
        return {
          items: [],
          error: t('errors.invalidVideoType', {
            defaultValue: 'Định dạng video không được hỗ trợ. Vui lòng chọn video MP4, WebM hoặc MOV.',
          }),
        }
      }
      if (file.size > maxVideoBytes) {
        validItems.forEach((item) => URL.revokeObjectURL(item.previewUrl))
        return {
          items: [],
          error: t('errors.videoTooLarge', {
            maxMb: maxVideoMB,
            defaultValue: `Dung lượng video vượt quá ${maxVideoMB}MB theo gói hiện tại`,
          }),
        }
      }
      const normalizedFile =
        file.type === videoMime
          ? file
          : new File([file], file.name, { type: videoMime, lastModified: file.lastModified })
      validItems.push({ file: normalizedFile, previewUrl: URL.createObjectURL(normalizedFile), isVideo: true })
    } else {
      const validation = validateImageFile(
        file,
        {
          maxSizeBytes: maxImageBytes,
          label: imageLabel,
        },
        t,
      )
      if (!validation.isValid) {
        validItems.forEach((item) => URL.revokeObjectURL(item.previewUrl))
        return {
          items: [],
          error: validation.error || t('errors.invalidImageType', { defaultValue: 'Định dạng tệp không được hỗ trợ' }),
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
  const { entitlements } = useSubscription()
  const maxPostMedia = Math.min(PROFILE_LIMITS.POST_MAX_MEDIA, entitlements.maxPostMedia)
  const mediaLimits = {
    maxPostMedia,
    maxAttachmentSizeMB: entitlements.maxAttachmentSizeMB,
  }
  const [content, setContent] = useState('')
  const [selectedMedia, setSelectedMedia] = useState<PendingMediaItem[]>([])
  const selectedMediaRef = useRef<PendingMediaItem[]>([])
  selectedMediaRef.current = selectedMedia
  const [privacy, setPrivacy] = useState<PostPrivacy>('public')
  const [selectedFeelingId, setSelectedFeelingId] = useState<PostFeelingId | null>(null)
  const [selectedTags, setSelectedTags] = useState<PostTagDraft[]>([])
  const [selectedLocation, setSelectedLocation] = useState<PostLocation | null>(null)
  const [isComposerOpen, setIsComposerOpen] = useState(false)
  const [composerSection, setComposerSection] = useState<ComposerFocusSection>('default')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [composerError, setComposerError] = useState<string | null>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)

  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({})
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({})
  const commentInputsRef = useRef(commentInputs)
  commentInputsRef.current = commentInputs
  const [commentErrors, setCommentErrors] = useState<Record<string, string | null>>({})
  const [submittingCommentPostId, setSubmittingCommentPostId] = useState<string | null>(null)

  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editCommentContent, setEditCommentContent] = useState('')
  const editCommentContentRef = useRef(editCommentContent)
  editCommentContentRef.current = editCommentContent
  const [isUpdatingComment, setIsUpdatingComment] = useState(false)

  const [lightboxState, setLightboxState] = useState<PostLightboxState | null>(null)

  const [editingPost, setEditingPost] = useState<TimelinePost | null>(null)
  const [editContent, setEditContent] = useState('')
  const [editFeelingId, setEditFeelingId] = useState<PostFeelingId | null>(null)
  const [editPrivacy, setEditPrivacy] = useState<PostPrivacy>('public')
  const [editMediaUrls, setEditMediaUrls] = useState<string[]>([])
  const [editNewMedia, setEditNewMedia] = useState<PendingMediaItem[]>([])
  const [editTags, setEditTags] = useState<PostTagDraft[]>([])
  const [editLocation, setEditLocation] = useState<PostLocation | null>(null)
  const editNewMediaRef = useRef<PendingMediaItem[]>([])
  editNewMediaRef.current = editNewMedia
  const editImageInputRef = useRef<HTMLInputElement>(null)
  const [isUpdatingPost, setIsUpdatingPost] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const [feedFilter, setFeedFilter] = useState<'all' | 'saved' | 'tagged'>('all')
  const feedFilterRef = useRef(feedFilter)
  feedFilterRef.current = feedFilter
  const onToggleSavePostRef = useRef(onToggleSavePost)
  onToggleSavePostRef.current = onToggleSavePost
  const onSharePostRef = useRef(onSharePost)
  onSharePostRef.current = onSharePost
  const onAddCommentRef = useRef(onAddComment)
  onAddCommentRef.current = onAddComment
  const onUpdateCommentRef = useRef(onUpdateComment)
  onUpdateCommentRef.current = onUpdateComment
  const [savedPosts, setSavedPosts] = useState<TimelinePost[]>([])
  const [savedHasMore, setSavedHasMore] = useState(false)
  const [isLoadingSaved, setIsLoadingSaved] = useState(false)
  const [isLoadingMoreSaved, setIsLoadingMoreSaved] = useState(false)
  const [savedLoadMoreError, setSavedLoadMoreError] = useState<string | null>(null)
  const [taggedPosts, setTaggedPosts] = useState<TimelinePost[]>([])
  const [taggedHasMore, setTaggedHasMore] = useState(false)
  const [pendingTagsCount, setPendingTagsCount] = useState(0)
  const [isLoadingTagged, setIsLoadingTagged] = useState(false)
  const [isLoadingMoreTagged, setIsLoadingMoreTagged] = useState(false)
  const [taggedLoadMoreError, setTaggedLoadMoreError] = useState<string | null>(null)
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
    setSavedLoadMoreError(null)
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

  useEffect(() => {
    if (!isOwnProfile || !currentUser) return
    let active = true
    void timelineApi
      .fetchMyTaggedPosts({ status: 'all', limit: 20, offset: 0 })
      .then((res) => {
        if (!active) return
        setPendingTagsCount(Number(res.pendingCount || 0))
        if (feedFilter === 'tagged') {
          setTaggedPosts(Array.isArray(res.posts) ? res.posts : [])
          setTaggedHasMore(Boolean(res.hasMore))
        }
      })
      .catch(() => {
        if (!active) return
        if (feedFilter === 'tagged') {
          setTaggedPosts([])
          setTaggedHasMore(false)
        }
      })
    return () => {
      active = false
    }
  }, [isOwnProfile, currentUser?.id, feedFilter])

  useEffect(() => {
    if (!isOwnProfile || feedFilter !== 'tagged' || !currentUser) return
    let active = true
    setIsLoadingTagged(true)
    setTaggedLoadMoreError(null)
    void timelineApi
      .fetchMyTaggedPosts({ status: 'all', limit: 20, offset: 0 })
      .then((res) => {
        if (!active) return
        setTaggedPosts(Array.isArray(res.posts) ? res.posts : [])
        setTaggedHasMore(Boolean(res.hasMore))
        setPendingTagsCount(Number(res.pendingCount || 0))
      })
      .catch(() => {
        if (!active) return
        setTaggedPosts([])
        setTaggedHasMore(false)
      })
      .finally(() => {
        if (active) setIsLoadingTagged(false)
      })
    return () => {
      active = false
    }
  }, [isOwnProfile, feedFilter, currentUser])

  async function handleLoadMoreTagged() {
    if (isLoadingMoreTagged || !taggedHasMore) return
    setIsLoadingMoreTagged(true)
    setTaggedLoadMoreError(null)
    try {
      const res = await timelineApi.fetchMyTaggedPosts({
        status: 'all',
        limit: 20,
        offset: taggedPosts.length,
      })
      setTaggedPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id))
        return [...prev, ...res.posts.filter((p) => !seen.has(p.id))]
      })
      setTaggedHasMore(Boolean(res.hasMore))
      setPendingTagsCount(Number(res.pendingCount || 0))
    } catch (err) {
      setTaggedLoadMoreError(
        err instanceof Error
          ? err.message
          : t('loadMorePostsFailed', { defaultValue: 'Không thể tải thêm bài viết. Vui lòng thử lại.' }),
      )
    } finally {
      setIsLoadingMoreTagged(false)
    }
  }

  async function handleManageMyTag(
    postId: string,
    action: 'approve' | 'reject' | 'hide' | 'unhide',
  ): Promise<TimelinePost | null> {
    const res = await timelineApi.manageMyPostTag(postId, action)
    const updatedPost = res.post
    setTaggedPosts((prev) => {
      if (action === 'reject') {
        return prev.filter((item) => item.id !== postId)
      }
      if (!updatedPost) return prev
      return prev.map((item) => (item.id === postId ? updatedPost : item))
    })
    if (action === 'approve' || action === 'reject') {
      setPendingTagsCount((prev) => Math.max(0, prev - 1))
    }
    return updatedPost
  }

  async function handleRemoveMyTag(postId: string): Promise<TimelinePost | null> {
    const res = await timelineApi.removeMyPostTag(postId)
    const prevTarget = taggedPosts.find((item) => item.id === postId)
    setTaggedPosts((prev) => prev.filter((item) => item.id !== postId))
    if (prevTarget?.myTag?.status === 'pending') {
      setPendingTagsCount((prev) => Math.max(0, prev - 1))
    }
    return res.post
  }

  async function handleLoadMoreSaved() {
    if (isLoadingMoreSaved || !savedHasMore) return
    setIsLoadingMoreSaved(true)
    setSavedLoadMoreError(null)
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
    } catch (err) {
      setSavedLoadMoreError(
        err instanceof Error
          ? err.message
          : t('loadMorePostsFailed', { defaultValue: 'Không thể tải thêm bài viết. Vui lòng thử lại.' }),
      )
    } finally {
      setIsLoadingMoreSaved(false)
    }
  }

  function buildFeelingSubmissionTag(feelingId: PostFeelingId | null) {
    const option = findPostFeelingById(feelingId)
    if (!option) return null
    return option.category === 'feeling'
      ? t('composerFeelingSubmission', {
          emoji: option.emoji,
          label: t(option.i18nKey, { defaultValue: option.defaultVi }),
          defaultValue: `Đang cảm thấy ${option.emoji} ${option.defaultVi}`,
        })
      : t('composerActivitySubmission', {
          emoji: option.emoji,
          label: t(option.i18nKey, { defaultValue: option.defaultVi }),
          defaultValue: `${option.emoji} ${option.defaultVi}`,
        })
  }

  const startEditingPost = useCallback((post: TimelinePost) => {
    editNewMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    const parsed = parsePostFeelingFromContent(post.content)
    setEditingPost(post)
    setEditContent(parsed.body)
    setEditFeelingId(parsed.feelingId)
    setEditPrivacy(post.privacy)
    setEditMediaUrls([...post.mediaUrls])
    setEditNewMedia([])
    setEditTags(buildDraftTagsFromPost(post))
    setEditLocation(post.location ? { ...post.location } : null)
    setEditError(null)
  }, [])

  function cancelEditingPost() {
    editNewMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    setEditingPost(null)
    setEditContent('')
    setEditFeelingId(null)
    setEditMediaUrls([])
    setEditNewMedia([])
    setEditTags([])
    setEditLocation(null)
    setEditError(null)
  }

  function handleResetEdit() {
    if (!editingPost) return
    editNewMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    const parsed = parsePostFeelingFromContent(editingPost.content)
    setEditContent(parsed.body)
    setEditFeelingId(parsed.feelingId)
    setEditPrivacy(editingPost.privacy)
    setEditMediaUrls([...editingPost.mediaUrls])
    setEditNewMedia([])
    setEditTags(buildDraftTagsFromPost(editingPost))
    setEditLocation(editingPost.location ? { ...editingPost.location } : null)
    setEditError(null)
  }

  function handleAddEditMediaFiles(incomingFiles: File[]): boolean {
    if (incomingFiles.length === 0) return false
    setEditError(null)
    const { items, error } = validatePendingMediaFiles(
      incomingFiles,
      editMediaUrls.length + editNewMedia.length,
      t('errors.postImageLabel', { defaultValue: 'ảnh bài viết' }),
      t,
      mediaLimits,
    )
    if (error) {
      setEditError(error)
      return false
    }
    setEditNewMedia((prev) => [...prev, ...items])
    return true
  }

  function handleEditMediaSelect(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files
    if (!files || files.length === 0) return
    handleAddEditMediaFiles(Array.from(files))
    event.target.value = ''
  }

  function handleRestoreEditMedia(url: string) {
    if (!editingPost) return
    if (editMediaUrls.includes(url)) return
    if (editMediaUrls.length + editNewMedia.length >= maxPostMedia) {
      setEditError(
        t('errors.postMediaTooManyWithLimit', {
          max: maxPostMedia,
          defaultValue: `Gói hiện tại chỉ cho phép đính kèm tối đa ${maxPostMedia} ảnh/video mỗi bài`,
        }),
      )
      return
    }
    setEditError(null)
    setEditMediaUrls((prev) => {
      if (prev.includes(url)) return prev
      const nextSet = new Set([...prev, url])
      return editingPost.mediaUrls.filter((item) => nextSet.has(item))
    })
  }

  async function handleSaveEdit(postId: string) {
    setEditError(null)
    const totalMediaCount = editMediaUrls.length + editNewMedia.length
    const finalContent = buildPostSubmissionContent(editContent, buildFeelingSubmissionTag(editFeelingId))
    const validation = validatePostContent(finalContent, totalMediaCount, t)
    if (!validation.isValid) {
      setEditError(validation.error || t('errors.postInvalid', { defaultValue: 'Bài viết không hợp lệ' }))
      return
    }

    if (!onUpdatePost) return
    try {
      setIsUpdatingPost(true)
      const newFiles = editNewMedia.map((m) => m.file)
      const locationChanged = !haveSamePostLocation(editLocation, editingPost?.location)
      const tagsChanged = !haveSamePostTags(editTags, buildDraftTagsFromPost(editingPost))
      await onUpdatePost(postId, {
        content: finalContent,
        privacy: editPrivacy,
        mediaUrls: editMediaUrls,
        newFiles: newFiles.length > 0 ? newFiles : undefined,
        ...(locationChanged ? { location: editLocation } : {}),
        ...(tagsChanged ? { tags: editTags } : {}),
      })
      cancelEditingPost()
    } catch {
      setEditError(t('postUpdateFailed', { defaultValue: 'Không thể cập nhật bài viết' }))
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

  const handleToggleSaveClick = useCallback(async (postId: string) => {
    const toggleSave = onToggleSavePostRef.current
    if (!toggleSave) return
    await toggleSave(postId)
    if (feedFilterRef.current === 'saved') {
      setSavedPosts((prev) => prev.filter((p) => p.id !== postId))
    }
  }, [])

  const handleShareClick = useCallback(async (post: TimelinePost) => {
    const shareFn = onSharePostRef.current
    const result = shareFn ? await shareFn(post) : false
    if (result === true) {
      setCopiedPostId(post.id)
      window.setTimeout(() => {
        setCopiedPostId((prev) => (prev === post.id ? null : prev))
      }, 1800)
    }
  }, [])

  const selectedFeelingOption = findPostFeelingById(selectedFeelingId)
  const feelingSubmissionTag = buildFeelingSubmissionTag(selectedFeelingId)
  const editFeelingOption = findPostFeelingById(editFeelingId)
  const editFeelingSubmissionTag = buildFeelingSubmissionTag(editFeelingId)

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
      mediaLimits,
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
    setSelectedTags([])
    setSelectedLocation(null)
    setComposerError(null)
  }

  async function handleComposerSubmit(event?: FormEvent): Promise<boolean> {
    event?.preventDefault()
    setComposerError(null)

    const finalContent = buildPostSubmissionContent(content, feelingSubmissionTag)
    const validation = validatePostContent(finalContent, selectedMedia.length, t)
    if (!validation.isValid) {
      setComposerError(
        validation.error || t('errors.postInvalid', { defaultValue: 'Bài viết không hợp lệ' }),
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
        location: selectedLocation,
        tags: selectedTags,
      })
      selectedMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
      setContent('')
      setSelectedMedia([])
      setSelectedFeelingId(null)
      setSelectedTags([])
      setSelectedLocation(null)
      setIsComposerOpen(false)
      return true
    } catch {
      // Error toast is already displayed by ProfilePage
      return false
    } finally {
      setIsSubmitting(false)
    }
  }

  const toggleComments = useCallback((postId: string) => {
    setExpandedComments((prev) => ({
      ...prev,
      [postId]: !prev[postId],
    }))
  }, [])

  const handleSendComment = useCallback(async (postId: string) => {
    const text = commentInputsRef.current[postId]?.trim() || ''
    const validation = validateCommentContent(text, t)
    if (!validation.isValid) {
      setCommentErrors((prev) => ({
        ...prev,
        [postId]: validation.error || t('errors.commentEmpty', { defaultValue: 'Nội dung bình luận không hợp lệ' }),
      }))
      return
    }

    setCommentErrors((prev) => ({ ...prev, [postId]: null }))
    try {
      setSubmittingCommentPostId(postId)
      await onAddCommentRef.current(postId, text)
      setCommentInputs((prev) => ({ ...prev, [postId]: '' }))
      setExpandedComments((prev) => ({ ...prev, [postId]: true }))
    } catch {
      // Error toast handled by parent
    } finally {
      setSubmittingCommentPostId(null)
    }
  }, [t])

  const handleSaveCommentEdit = useCallback(async (postId: string, commentId: string) => {
    const updateComment = onUpdateCommentRef.current
    if (!updateComment) return
    const text = editCommentContentRef.current.trim()
    const validation = validateCommentContent(text, t)
    if (!validation.isValid) {
      setCommentErrors((prev) => ({
        ...prev,
        [postId]: validation.error || t('errors.commentEmpty', { defaultValue: 'Nội dung bình luận không hợp lệ' }),
      }))
      return
    }
    try {
      setIsUpdatingComment(true)
      await updateComment(postId, commentId, text)
      setEditingCommentId(null)
      setEditCommentContent('')
      setCommentErrors((prev) => ({ ...prev, [postId]: null }))
    } finally {
      setIsUpdatingComment(false)
    }
  }, [t])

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

  const formatRelativeTime = useCallback((dateStr: string) => {
    const time = new Date(dateStr).getTime()
    const diff = Math.max(0, Date.now() - time)
    const minutes = Math.floor(diff / 60000)
    const hours = Math.floor(diff / 3600000)
    const days = Math.floor(diff / 86400000)

    if (minutes < 1) return t('justNow', { defaultValue: 'Vừa xong' })
    if (minutes < 60) return `${minutes} ${t('minutesAgo', { defaultValue: 'phút trước' })}`
    if (hours < 24) return `${hours} ${t('hoursAgo', { defaultValue: 'giờ trước' })}`
    return `${days} ${t('daysAgo', { defaultValue: 'ngày trước' })}`
  }, [t])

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
    selectedTags,
    setSelectedTags,
    selectedLocation,
    setSelectedLocation,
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
    editFeelingId,
    setEditFeelingId,
    editFeelingOption,
    editFeelingSubmissionTag,
    editPrivacy,
    setEditPrivacy,
    editMediaUrls,
    editNewMedia,
    editTags,
    setEditTags,
    editLocation,
    setEditLocation,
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
    savedLoadMoreError,
    taggedPosts,
    taggedHasMore,
    pendingTagsCount,
    isLoadingTagged,
    isLoadingMoreTagged,
    taggedLoadMoreError,
    copiedPostId,
    confirmDialog,
    setConfirmDialog,
    isConfirmWorking,
    handleLoadMoreSaved,
    handleLoadMoreTagged,
    handleManageMyTag,
    handleRemoveMyTag,
    startEditingPost,
    cancelEditingPost,
    handleResetEdit,
    handleAddEditMediaFiles,
    handleRestoreEditMedia,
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
