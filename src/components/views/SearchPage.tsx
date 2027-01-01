import '../../styles/core/search-redesign.css'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from 'react'
import {
  AlertCircle,
  ArrowUpRight,
  ChevronRight,
  FileText,
  LayoutGrid,
  Loader2,
  MessageCircle,
  RotateCcw,
  Search,
  Users,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Virtuoso } from 'react-virtuoso'
import { VerifiedBadge } from '../ui/VerifiedBadge'
import type { AuthUser } from '../../services/api/authApi'
import {
  fetchSearchResults,
  globalSearch,
  type GlobalSearchConversation,
  type GlobalSearchMessage,
  type SearchPersonResult,
  type SearchSuggestionUser,
} from '../../services/api/searchApi'
import { timelineApi } from '../../services/api/timelineApi'
import { useInfiniteScroll } from '../../hooks/useInfiniteScroll'
import type { PendingMediaItem } from '../../hooks/views/useTimelineTabController'
import type { PostLocation, PostPrivacy, PostReactionType, PostTag, PostTagDraft, TimelinePost } from '../../types/timeline'
import {
  buildDraftTagsFromPost,
  haveSamePostLocation,
  haveSamePostTags,
} from '../../utils/postTagsAndLocation'
import { buildPostShareUrl } from '../../utils/postShare'
import {
  buildPostSubmissionContent,
  findPostFeelingById,
  parsePostFeelingFromContent,
  type PostFeelingId,
} from '../../utils/postComposer'
import { buildProfileSlug } from '../../utils/profileSlug'
import {
  PROFILE_LIMITS,
  validateCommentContent,
  validateImageFile,
  validatePostContent,
} from '../../utils/profileValidation'
import {
  SEARCH_ALL_PEOPLE_LIMIT,
  SEARCH_ALL_POSTS_LIMIT,
  SEARCH_PAGE_SIZE,
  mergeUniqueById,
  normalizeSearchQuery,
  type SearchTab,
} from '../../utils/searchUtils'
import { GlobalSearchBar } from '../search/GlobalSearchBar'
import { PostCard } from '../profile/PostCard'
import { AvatarFallback } from '../ui/AvatarFallback'
import type { ConfirmDialogState } from '../ui/ConfirmDialog'

const ConfirmDialog = lazy(() => import('../ui/ConfirmDialog').then((m) => ({ default: m.ConfirmDialog })))
const PostEditModal = lazy(() => import('../profile/PostEditModal').then((m) => ({ default: m.PostEditModal })))
const PostMediaLightbox = lazy(() => import('../profile/PostMediaLightbox').then((m) => ({ default: m.PostMediaLightbox })))
const SharePostModal = lazy(() => import('../profile/SharePostModal').then((m) => ({ default: m.SharePostModal })))

type SearchPageProps = {
  currentUser: AuthUser | null
  query: string
  tab: SearchTab
  onChangeTab: (tab: SearchTab) => void
  onSubmitSearch: (query: string) => void
  onOpenUserProfile: (user: SearchSuggestionUser | SearchPersonResult) => void
  onOpenPost: (profileSlug: string, postId: string) => void
  onOpenConversation?: (conversationId: string) => void
  onOpenMessage?: (conversationId: string, messageId: string) => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime'])
const MAX_VIDEO_SIZE_BYTES = 25 * 1024 * 1024

export function SearchPage({
  currentUser,
  query,
  tab,
  onChangeTab,
  onSubmitSearch,
  onOpenUserProfile,
  onOpenPost,
  onOpenConversation,
  onOpenMessage,
  pushToast,
}: SearchPageProps) {
  const { t: tCommon } = useTranslation('common')
  const { t: tProfile } = useTranslation('profile')
  const normalizedQuery = normalizeSearchQuery(query)

  const [people, setPeople] = useState<SearchPersonResult[]>([])
  const [peopleHasMore, setPeopleHasMore] = useState(false)
  const [peopleNextOffset, setPeopleNextOffset] = useState<number | null>(null)
  const [peopleError, setPeopleError] = useState<string | null>(null)

  const [posts, setPosts] = useState<TimelinePost[]>([])
  const [postsHasMore, setPostsHasMore] = useState(false)
  const [postsNextOffset, setPostsNextOffset] = useState<number | null>(null)
  const [postsError, setPostsError] = useState<string | null>(null)
  const [matchedConversations, setMatchedConversations] = useState<GlobalSearchConversation[]>([])
  const [matchedMessages, setMatchedMessages] = useState<GlobalSearchMessage[]>([])
  const [chatsError, setChatsError] = useState<string | null>(null)

  const [isLoading, setIsLoading] = useState(false)
  const [isLoadingMorePeople, setIsLoadingMorePeople] = useState(false)
  const [isLoadingMorePosts, setIsLoadingMorePosts] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadMorePeopleError, setLoadMorePeopleError] = useState<string | null>(null)
  const [loadMorePostsError, setLoadMorePostsError] = useState<string | null>(null)

  const [reloadNonce, setReloadNonce] = useState(0)

  // Post interaction state (reusing PostCard + modals)
  const [expandedCommentPostIds, setExpandedCommentPostIds] = useState<Record<string, boolean>>({})
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({})
  const [commentErrors, setCommentErrors] = useState<Record<string, string | null>>({})
  const [submittingCommentPostId, setSubmittingCommentPostId] = useState<string | null>(null)
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editCommentContent, setEditCommentContent] = useState('')
  const [isUpdatingComment, setIsUpdatingComment] = useState(false)
  const [lightboxState, setLightboxState] = useState<{
    images: string[]
    initialIndex: number
    tagsByUrl?: Map<string, PostTag[]>
    post?: TimelinePost
    initialMode?: 'album' | 'viewer'
  } | null>(null)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [isConfirming, setIsConfirming] = useState(false)
  const [sharePost, setSharePost] = useState<TimelinePost | null>(null)
  const [hasOpenedShareModal, setHasOpenedShareModal] = useState(false)

  useEffect(() => {
    if (sharePost && !hasOpenedShareModal) setHasOpenedShareModal(true)
  }, [sharePost, hasOpenedShareModal])

  // Edit post modal state
  const [editingPost, setEditingPost] = useState<TimelinePost | null>(null)
  const [editContent, setEditContent] = useState('')
  const [editFeelingId, setEditFeelingId] = useState<PostFeelingId | null>(null)
  const [editPrivacy, setEditPrivacy] = useState<PostPrivacy>('public')
  const [editMediaUrls, setEditMediaUrls] = useState<string[]>([])
  const [editNewMedia, setEditNewMedia] = useState<PendingMediaItem[]>([])
  const [editTags, setEditTags] = useState<PostTagDraft[]>([])
  const [editLocation, setEditLocation] = useState<PostLocation | null>(null)
  const [isUpdatingPost, setIsUpdatingPost] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const editImageInputRef = useRef<HTMLInputElement | null>(null)
  const editNewMediaRef = useRef<PendingMediaItem[]>([])
  editNewMediaRef.current = editNewMedia

  const activeAbortRef = useRef<AbortController | null>(null)
  const loadMoreAbortRef = useRef<AbortController | null>(null)
  const requestSeqRef = useRef(0)
  const scrollContainerRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort()
      loadMoreAbortRef.current?.abort()
      editNewMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    }
  }, [])

  // Clear all cached results when account changes
  useEffect(() => {
    activeAbortRef.current?.abort()
    loadMoreAbortRef.current?.abort()
    requestSeqRef.current += 1
    setPeople([])
    setPeopleHasMore(false)
    setPeopleNextOffset(null)
    setPeopleError(null)
    setPosts([])
    setPostsHasMore(false)
    setPostsNextOffset(null)
    setPostsError(null)
    setMatchedConversations([])
    setMatchedMessages([])
    setChatsError(null)
    setLoadError(null)
    setLoadMorePeopleError(null)
    setLoadMorePostsError(null)
    setExpandedCommentPostIds({})
    setCommentInputs({})
    setCommentErrors({})
    setEditingCommentId(null)
    setEditCommentContent('')
    editNewMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    setEditingPost(null)
    setEditContent('')
    setEditFeelingId(null)
    setEditMediaUrls([])
    setEditNewMedia([])
    setEditError(null)
    setSharePost(null)
    setLightboxState(null)
    setConfirmDialog(null)
  }, [currentUser?.id])

  // Initial fetch on query/tab/account/retry changes
  useEffect(() => {
    activeAbortRef.current?.abort()
    loadMoreAbortRef.current?.abort()
    requestSeqRef.current += 1
    const seq = requestSeqRef.current

    setLoadError(null)
    setPeopleError(null)
    setPostsError(null)
    setChatsError(null)
    setLoadMorePeopleError(null)
    setLoadMorePostsError(null)
    setIsLoadingMorePeople(false)
    setIsLoadingMorePosts(false)

    if (!normalizedQuery) {
      setPeople([])
      setPeopleHasMore(false)
      setPeopleNextOffset(null)
      setPosts([])
      setPostsHasMore(false)
      setPostsNextOffset(null)
      setMatchedConversations([])
      setMatchedMessages([])
      setIsLoading(false)
      return
    }

    const controller = new AbortController()
    activeAbortRef.current = controller
    setIsLoading(true)

    const shouldFetchChats = tab === 'all' || tab === 'chats'
    const chatsPromise =
      shouldFetchChats && normalizedQuery.length >= 2
        ? globalSearch(normalizedQuery, controller.signal)
            .then((chatRes) => {
              if (controller.signal.aborted || requestSeqRef.current !== seq) return
              setMatchedConversations(Array.isArray(chatRes.conversations) ? chatRes.conversations : [])
              setMatchedMessages(Array.isArray(chatRes.messages) ? chatRes.messages : [])
              setChatsError(null)
            })
            .catch(() => {
              if (controller.signal.aborted || requestSeqRef.current !== seq) return
              setMatchedConversations([])
              setMatchedMessages([])
              setChatsError(
                tCommon('search.chatsLoadErr', { defaultValue: 'Không thể tải kết quả tin nhắn.' }),
              )
            })
        : Promise.resolve().then(() => {
            if (controller.signal.aborted || requestSeqRef.current !== seq) return
            setMatchedConversations([])
            setMatchedMessages([])
          })

    if (tab === 'chats') {
      setPeople([])
      setPeopleHasMore(false)
      setPeopleNextOffset(null)
      setPosts([])
      setPostsHasMore(false)
      setPostsNextOffset(null)
      void chatsPromise.finally(() => {
        if (requestSeqRef.current === seq) {
          setIsLoading(false)
        }
      })
      return () => {
        controller.abort()
      }
    }

    const limit = tab === 'all' ? undefined : SEARCH_PAGE_SIZE

    const mainPromise = fetchSearchResults({
      q: normalizedQuery,
      tab,
      offset: 0,
      limit,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted || requestSeqRef.current !== seq) return
        setPeople(Array.isArray(res.people?.items) ? res.people.items : [])
        setPeopleHasMore(Boolean(res.people?.hasMore))
        setPeopleNextOffset(res.people?.nextOffset ?? null)
        setPeopleError(res.errors?.people || null)

        setPosts(Array.isArray(res.posts?.items) ? res.posts.items : [])
        setPostsHasMore(Boolean(res.posts?.hasMore))
        setPostsNextOffset(res.posts?.nextOffset ?? null)
        setPostsError(res.errors?.posts || null)
        setLoadError(null)
      })
      .catch((err) => {
        if (controller.signal.aborted || requestSeqRef.current !== seq) return
        if (err?.name === 'AbortError') return
        setLoadError(
          err instanceof Error && err.message
            ? err.message
            : tCommon('search.errorGeneric', {
                defaultValue: 'Không thể tải kết quả tìm kiếm. Vui lòng thử lại.',
              }),
        )
      })

    void Promise.all([mainPromise, chatsPromise]).finally(() => {
      if (requestSeqRef.current === seq) {
        setIsLoading(false)
      }
    })

    return () => {
      controller.abort()
    }
  }, [normalizedQuery, tab, currentUser?.id, reloadNonce, tCommon])

  const handleRetryAll = useCallback(() => {
    setReloadNonce((n) => n + 1)
  }, [])

  const handleRetrySection = useCallback(
    async (section: 'people' | 'posts') => {
      if (!normalizedQuery) return
      const seq = requestSeqRef.current
      const controller = new AbortController()
      activeAbortRef.current = controller
      if (section === 'people') {
        setPeopleError(null)
      } else {
        setPostsError(null)
      }
      try {
        const res = await fetchSearchResults({
          q: normalizedQuery,
          tab: section,
          offset: 0,
          limit: tab === 'all' ? (section === 'people' ? SEARCH_ALL_PEOPLE_LIMIT : SEARCH_ALL_POSTS_LIMIT) : SEARCH_PAGE_SIZE,
          signal: controller.signal,
        })
        if (requestSeqRef.current !== seq) return
        if (section === 'people') {
          setPeople(Array.isArray(res.people?.items) ? res.people.items : [])
          setPeopleHasMore(Boolean(res.people?.hasMore))
          setPeopleNextOffset(res.people?.nextOffset ?? null)
          setPeopleError(res.errors?.people || null)
        } else {
          setPosts(Array.isArray(res.posts?.items) ? res.posts.items : [])
          setPostsHasMore(Boolean(res.posts?.hasMore))
          setPostsNextOffset(res.posts?.nextOffset ?? null)
          setPostsError(res.errors?.posts || null)
        }
      } catch (err) {
        if (requestSeqRef.current !== seq) return
        const msg =
          err instanceof Error && err.message
            ? err.message
            : tCommon('search.errorGeneric', {
                defaultValue: 'Không thể tải kết quả tìm kiếm. Vui lòng thử lại.',
              })
        if (section === 'people') {
          setPeopleError(msg)
        } else {
          setPostsError(msg)
        }
      }
    },
    [normalizedQuery, tab, tCommon],
  )

  const handleLoadMorePeople = useCallback(async () => {
    if (!normalizedQuery || isLoadingMorePeople || !peopleHasMore) return
    const nextOffset = peopleNextOffset ?? people.length
    const seq = requestSeqRef.current
    const controller = new AbortController()
    loadMoreAbortRef.current?.abort()
    loadMoreAbortRef.current = controller

    setIsLoadingMorePeople(true)
    setLoadMorePeopleError(null)

    try {
      const res = await fetchSearchResults({
        q: normalizedQuery,
        tab: 'people',
        offset: nextOffset,
        limit: SEARCH_PAGE_SIZE,
        signal: controller.signal,
      })
      if (controller.signal.aborted || requestSeqRef.current !== seq) return
      const incoming = Array.isArray(res.people?.items) ? res.people.items : []
      setPeople((prev) => mergeUniqueById(prev, incoming))
      setPeopleHasMore(Boolean(res.people?.hasMore))
      setPeopleNextOffset(res.people?.nextOffset ?? null)
      if (res.errors?.people) {
        setLoadMorePeopleError(res.errors.people)
      }
    } catch (err) {
      if (controller.signal.aborted || requestSeqRef.current !== seq) return
      if (err instanceof Error && err.name === 'AbortError') return
      setLoadMorePeopleError(
        err instanceof Error && err.message
          ? err.message
          : tCommon('search.loadMoreError', {
              defaultValue: 'Không thể tải thêm kết quả. Vui lòng thử lại.',
            }),
      )
    } finally {
      if (requestSeqRef.current === seq) {
        setIsLoadingMorePeople(false)
      }
    }
  }, [normalizedQuery, isLoadingMorePeople, peopleHasMore, peopleNextOffset, people.length, tCommon])

  const handleLoadMorePosts = useCallback(async () => {
    if (!normalizedQuery || isLoadingMorePosts || !postsHasMore) return
    const nextOffset = postsNextOffset ?? posts.length
    const seq = requestSeqRef.current
    const controller = new AbortController()
    loadMoreAbortRef.current?.abort()
    loadMoreAbortRef.current = controller

    setIsLoadingMorePosts(true)
    setLoadMorePostsError(null)

    try {
      const res = await fetchSearchResults({
        q: normalizedQuery,
        tab: 'posts',
        offset: nextOffset,
        limit: SEARCH_PAGE_SIZE,
        signal: controller.signal,
      })
      if (controller.signal.aborted || requestSeqRef.current !== seq) return
      const incoming = Array.isArray(res.posts?.items) ? res.posts.items : []
      setPosts((prev) => mergeUniqueById(prev, incoming))
      setPostsHasMore(Boolean(res.posts?.hasMore))
      setPostsNextOffset(res.posts?.nextOffset ?? null)
      if (res.errors?.posts) {
        setLoadMorePostsError(res.errors.posts)
      }
    } catch (err) {
      if (controller.signal.aborted || requestSeqRef.current !== seq) return
      if (err instanceof Error && err.name === 'AbortError') return
      setLoadMorePostsError(
        err instanceof Error && err.message
          ? err.message
          : tCommon('search.loadMoreError', {
              defaultValue: 'Không thể tải thêm kết quả. Vui lòng thử lại.',
            }),
      )
    } finally {
      if (requestSeqRef.current === seq) {
        setIsLoadingMorePosts(false)
      }
    }
  }, [normalizedQuery, isLoadingMorePosts, postsHasMore, postsNextOffset, posts.length, tCommon])

  // Relative time formatter matching Profile/Timeline style
  const formatRelativeTime = useCallback(
    (dateStr: string) => {
      const date = new Date(dateStr)
      if (Number.isNaN(date.getTime())) return ''
      const diffMs = Date.now() - date.getTime()
      const diffMins = Math.floor(diffMs / 60000)
      if (diffMins < 1) return tProfile('justNow', { defaultValue: 'Vừa xong' })
      if (diffMins < 60) return tProfile('minutesAgo', { count: diffMins, defaultValue: `${diffMins} phút trước` })
      const diffHours = Math.floor(diffMins / 60)
      if (diffHours < 24) return tProfile('hoursAgo', { count: diffHours, defaultValue: `${diffHours} giờ trước` })
      const diffDays = Math.floor(diffHours / 24)
      if (diffDays < 7) return tProfile('daysAgo', { count: diffDays, defaultValue: `${diffDays} ngày trước` })
      return date.toLocaleDateString()
    },
    [tProfile],
  )

  const getPostProfileSlug = useCallback((post: TimelinePost) => {
    return buildProfileSlug({
      id: post.userId,
      handle: post.authorHandle,
      fullName: post.authorName,
    })
  }, [])

  // PostCard handlers backed by real timelineApi
  const handleToggleReaction = async (postId: string, type: PostReactionType) => {
    if (!currentUser) return
    try {
      const updated = await timelineApi.toggleReaction(postId, currentUser, type)
      setPosts((prev) => prev.map((p) => (p.id === postId ? updated : p)))
    } catch (err) {
      pushToast?.(err instanceof Error ? err.message : tCommon('api.error'), 'error')
    }
  }

  const handleToggleSaveClick = async (postId: string) => {
    try {
      const res = await timelineApi.toggleSavePost(postId)
      setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, isSaved: res.saved } : p)))
    } catch (err) {
      pushToast?.(err instanceof Error ? err.message : tCommon('api.error'), 'error')
    }
  }

  const handleDeletePost = async (postId: string) => {
    try {
      await timelineApi.deletePost(postId, currentUser?.id)
      setPosts((prev) => prev.filter((p) => p.id !== postId))
      pushToast?.(tProfile('postDeleted', { defaultValue: 'Đã xóa bài viết.' }))
    } catch (err) {
      pushToast?.(err instanceof Error ? err.message : tCommon('api.error'), 'error')
    }
  }

  const handleSendComment = async (postId: string) => {
    if (!currentUser) return
    const text = (commentInputs[postId] || '').trim()
    const validation = validateCommentContent(text, tProfile)
    if (!validation.isValid) {
      setCommentErrors((prev) => ({ ...prev, [postId]: validation.error || null }))
      return
    }
    setSubmittingCommentPostId(postId)
    setCommentErrors((prev) => ({ ...prev, [postId]: null }))
    try {
      const created = await timelineApi.addComment(postId, currentUser, text)
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, comments: [...p.comments, created] } : p)),
      )
      setCommentInputs((prev) => ({ ...prev, [postId]: '' }))
    } catch (err) {
      setCommentErrors((prev) => ({
        ...prev,
        [postId]: err instanceof Error ? err.message : tCommon('api.error'),
      }))
    } finally {
      setSubmittingCommentPostId(null)
    }
  }

  const handleSaveCommentEdit = async (postId: string, commentId: string) => {
    const trimmed = editCommentContent.trim()
    const validation = validateCommentContent(trimmed, tProfile)
    if (!validation.isValid) {
      pushToast?.(validation.error || tCommon('api.error'), 'error')
      return
    }
    setIsUpdatingComment(true)
    try {
      const updated = await timelineApi.updateComment(postId, commentId, trimmed)
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                comments: p.comments.map((c) => (c.id === commentId ? updated : c)),
              }
            : p,
        ),
      )
      setEditingCommentId(null)
      setEditCommentContent('')
    } catch (err) {
      pushToast?.(err instanceof Error ? err.message : tCommon('api.error'), 'error')
    } finally {
      setIsUpdatingComment(false)
    }
  }

  const handleDeleteComment = async (postId: string, commentId: string) => {
    try {
      await timelineApi.deleteComment(postId, commentId)
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, comments: p.comments.filter((c) => c.id !== commentId) }
            : p,
        ),
      )
    } catch (err) {
      pushToast?.(err instanceof Error ? err.message : tCommon('api.error'), 'error')
    }
  }

  const buildFeelingSubmissionTag = (feelingId: PostFeelingId | null) => {
    const option = findPostFeelingById(feelingId)
    if (!option) return null
    return option.category === 'feeling'
      ? tProfile('composerFeelingSubmission', {
          emoji: option.emoji,
          label: tProfile(option.i18nKey, { defaultValue: option.defaultVi }),
          defaultValue: `Đang cảm thấy ${option.emoji} ${option.defaultVi}`,
        })
      : tProfile('composerActivitySubmission', {
          emoji: option.emoji,
          label: tProfile(option.i18nKey, { defaultValue: option.defaultVi }),
          defaultValue: `${option.emoji} ${option.defaultVi}`,
        })
  }

  const editFeelingOption = findPostFeelingById(editFeelingId)
  const editFeelingSubmissionTag = buildFeelingSubmissionTag(editFeelingId)

  const startEditingPost = (post: TimelinePost) => {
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
  }

  const cancelEditingPost = () => {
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

  const handleResetEdit = () => {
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

  const handleAddEditMediaFiles = (incoming: File[]): boolean => {
    if (incoming.length === 0) return false
    setEditError(null)
    const existingCount = editMediaUrls.length + editNewMedia.length
    if (existingCount + incoming.length > PROFILE_LIMITS.POST_MAX_MEDIA) {
      setEditError(
        tProfile('errors.postMediaTooMany', {
          defaultValue: `Mỗi bài viết chỉ được đính kèm tối đa ${PROFILE_LIMITS.POST_MAX_MEDIA} tệp media`,
        }),
      )
      return false
    }
    const items: PendingMediaItem[] = []
    for (const file of incoming) {
      if (file.type.startsWith('video/')) {
        if (!ALLOWED_VIDEO_TYPES.has(file.type)) {
          items.forEach((it) => URL.revokeObjectURL(it.previewUrl))
          setEditError(tProfile('errors.invalidImageType', { defaultValue: 'Định dạng tệp không được hỗ trợ' }))
          return false
        }
        if (file.size > MAX_VIDEO_SIZE_BYTES) {
          items.forEach((it) => URL.revokeObjectURL(it.previewUrl))
          setEditError(tProfile('errors.imageTooLarge', { label: 'video', maxMb: 25, defaultValue: 'Dung lượng video vượt quá 25MB' }))
          return false
        }
        items.push({ file, previewUrl: URL.createObjectURL(file), isVideo: true })
      } else {
        const validation = validateImageFile(
          file,
          { maxSizeBytes: PROFILE_LIMITS.MAX_MEDIA_FILE_SIZE, label: 'media' },
          tProfile,
        )
        if (!validation.isValid) {
          items.forEach((it) => URL.revokeObjectURL(it.previewUrl))
          setEditError(validation.error || tProfile('errors.invalidImageType', { defaultValue: 'Định dạng tệp không được hỗ trợ' }))
          return false
        }
        items.push({ file, previewUrl: URL.createObjectURL(file), isVideo: false })
      }
    }
    setEditNewMedia((prev) => [...prev, ...items])
    return true
  }

  const handleEditMediaSelect = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files
    if (!files || files.length === 0) return
    handleAddEditMediaFiles(Array.from(files))
    event.target.value = ''
  }

  const handleRestoreEditMedia = (url: string) => {
    if (!editingPost) return
    setEditError(null)
    setEditMediaUrls((prev) => {
      if (prev.includes(url)) return prev
      const nextSet = new Set([...prev, url])
      return editingPost.mediaUrls.filter((item) => nextSet.has(item))
    })
  }

  const handleSaveEdit = async (postId: string) => {
    if (!currentUser) return
    const totalMedia = editMediaUrls.length + editNewMedia.length
    const finalContent = buildPostSubmissionContent(editContent, editFeelingSubmissionTag)
    const validation = validatePostContent(finalContent, totalMedia, tProfile)
    if (!validation.isValid) {
      setEditError(validation.error || null)
      return
    }
    setIsUpdatingPost(true)
    setEditError(null)
    try {
      const locationChanged = !haveSamePostLocation(editLocation, editingPost?.location)
      const tagsChanged = !haveSamePostTags(editTags, buildDraftTagsFromPost(editingPost))
      const updated = await timelineApi.updatePost(postId, currentUser.id, {
        content: finalContent,
        privacy: editPrivacy,
        mediaUrls: editMediaUrls,
        newFiles: editNewMedia.map((m) => m.file),
        ...(locationChanged ? { location: editLocation } : {}),
        ...(tagsChanged ? { tags: editTags } : {}),
      })
      setPosts((prev) => prev.map((p) => (p.id === postId ? updated : p)))
      cancelEditingPost()
      pushToast?.(tProfile('postUpdated', { defaultValue: 'Đã cập nhật bài viết.' }))
    } catch (err) {
      setEditError(err instanceof Error ? err.message : tCommon('api.error'))
    } finally {
      setIsUpdatingPost(false)
    }
  }

  const handleConfirmDialogAction = async () => {
    if (!confirmDialog) return
    setIsConfirming(true)
    try {
      await confirmDialog.onConfirm()
      setConfirmDialog(null)
    } finally {
      setIsConfirming(false)
    }
  }

  const showPeopleSection =
    (tab === 'all' || tab === 'people') &&
    (people.length > 0 || Boolean(peopleError))

  const showPostsSection =
    (tab === 'all' || tab === 'posts') &&
    (posts.length > 0 || Boolean(postsError))

  const showChatsSection =
    (tab === 'all' || tab === 'chats') &&
    (matchedConversations.length > 0 || matchedMessages.length > 0 || Boolean(chatsError))

  const hasAnyResults =
    tab === 'all'
      ? people.length > 0 ||
        posts.length > 0 ||
        matchedConversations.length > 0 ||
        matchedMessages.length > 0 ||
        Boolean(peopleError) ||
        Boolean(postsError) ||
        Boolean(chatsError)
      : tab === 'people'
        ? people.length > 0 || Boolean(peopleError)
        : tab === 'chats'
          ? matchedConversations.length > 0 || matchedMessages.length > 0 || Boolean(chatsError)
          : posts.length > 0 || Boolean(postsError)

  const tabs: Array<{ id: SearchTab; label: string; icon: typeof LayoutGrid }> = [
    { id: 'all', label: tCommon('search.tabAll', { defaultValue: 'Tất cả' }), icon: LayoutGrid },
    { id: 'people', label: tCommon('search.tabPeople', { defaultValue: 'Mọi người' }), icon: Users },
    { id: 'posts', label: tCommon('search.tabPosts', { defaultValue: 'Bài viết' }), icon: FileText },
    { id: 'chats', label: tCommon('search.tabChats', { defaultValue: 'Cuộc trò chuyện' }), icon: MessageCircle },
  ]

  function renderPersonRow(person: SearchPersonResult) {
    const displayName = person.displayName || person.fullName
    return (
      <button
        key={person.id}
        type="button"
        className="search-person-card"
        onClick={() => onOpenUserProfile(person)}
      >
        <AvatarFallback
          className="search-person-card__avatar"
          name={displayName}
          src={person.avatarUrl}
        />
        <span className="search-person-card__meta">
          <strong>
            <span>{displayName}</span>
            <VerifiedBadge verified={person.isVerifiedBadge} role={person.role} size="sm" />
          </strong>
          {person.handle ? <small>@{person.handle}</small> : null}
        </span>
        <ChevronRight size={17} className="search-person-card__chevron" aria-hidden="true" />
      </button>
    )
  }

  function renderPostItem(post: TimelinePost) {
    const slug = getPostProfileSlug(post)
    return (
      <div key={post.id} className="search-post-item">
        <PostCard
          commentError={commentErrors[post.id] ?? null}
          commentInput={commentInputs[post.id] ?? ''}
          copiedPostId={null}
          currentUser={currentUser}
          editCommentContent={editCommentContent}
          editingCommentId={editingCommentId}
          feedFilter="all"
          formatRelativeTime={formatRelativeTime}
          handleSaveCommentEdit={handleSaveCommentEdit}
          handleSendComment={handleSendComment}
          handleShareClick={async (target) => setSharePost(target)}
          handleToggleSaveClick={handleToggleSaveClick}
          isCommentsOpen={Boolean(expandedCommentPostIds[post.id])}
          isHighlighted={false}
          isOwnProfile={false}
          isUpdatingComment={isUpdatingComment}
          onDeleteComment={handleDeleteComment}
          onDeletePost={handleDeletePost}
          onToggleReaction={handleToggleReaction}
          onToggleSavePost={handleToggleSaveClick}
          onUpdateComment={async (pId, cId, content) => {
            const updated = await timelineApi.updateComment(pId, cId, content)
            setPosts((prev) =>
              prev.map((p) =>
                p.id === pId
                  ? { ...p, comments: p.comments.map((c) => (c.id === cId ? updated : c)) }
                  : p,
              ),
            )
          }}
          post={post}
          setCommentErrors={setCommentErrors}
          setCommentInputs={setCommentInputs}
          setConfirmDialog={setConfirmDialog}
          setEditCommentContent={setEditCommentContent}
          setEditingCommentId={setEditingCommentId}
          setLightboxState={setLightboxState}
          startEditingPost={startEditingPost}
          submittingCommentPostId={submittingCommentPostId}
          t={tProfile}
          toggleComments={(pId) =>
            setExpandedCommentPostIds((prev) => ({ ...prev, [pId]: !prev[pId] }))
          }
        />
        {slug ? (
          <button
            type="button"
            className="search-post-item__open-link"
            onClick={() => onOpenPost(slug, post.id)}
          >
            <span>
              {tCommon('search.openPostOnProfile', {
                defaultValue: 'Xem bài viết trên trang cá nhân',
              })}
            </span>
            <ArrowUpRight size={14} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    )
  }

  const peopleSentinelRef = useInfiniteScroll<HTMLDivElement>({
    rootRef: scrollContainerRef,
    enabled: tab === 'people' && !peopleError && !isLoading,
    hasMore: peopleHasMore,
    isLoading: isLoadingMorePeople,
    hasError: Boolean(loadMorePeopleError),
    itemCount: people.length,
    onLoadMore: handleLoadMorePeople,
  })

  const postsSentinelRef = useInfiniteScroll<HTMLDivElement>({
    rootRef: scrollContainerRef,
    enabled: tab === 'posts' && !postsError && !isLoading,
    hasMore: postsHasMore,
    isLoading: isLoadingMorePosts,
    hasError: Boolean(loadMorePostsError),
    itemCount: posts.length,
    onLoadMore: handleLoadMorePosts,
  })

  return (
    <section
      ref={scrollContainerRef}
      className="search-page ui-view-enter"
      aria-label={tCommon('search.pageTitle', { defaultValue: 'Tìm kiếm' })}
    >
      <header className="search-page__header">
        <div className="search-page__header-inner">
          <div className="search-page__title-block">
            <span className="search-page__eyebrow">
              <Search size={13} aria-hidden="true" />
              <span>{tCommon('search.eyebrow', { defaultValue: 'TÌM KIẾM' })}</span>
            </span>
            <h1>
              {normalizedQuery
                ? tCommon('search.resultsFor', {
                    query: normalizedQuery,
                    defaultValue: `Kết quả cho “${normalizedQuery}”`,
                  })
                : tCommon('search.pageTitle', { defaultValue: 'Tìm kiếm' })}
            </h1>
          </div>

          <div className="search-page__bar-wrap">
            <GlobalSearchBar
              currentUserId={currentUser?.id}
              initialQuery={normalizedQuery}
              onSelectPerson={onOpenUserProfile}
              onSubmitSearch={onSubmitSearch}
              syncQuery={normalizedQuery}
              variant="page"
            />
          </div>

          <nav
            className="search-tabs-mobile"
            aria-label={tCommon('search.tabsAria', { defaultValue: 'Danh mục kết quả tìm kiếm' })}
          >
            {tabs.map((item) => {
              const Icon = item.icon
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`search-tab-btn${active ? ' is-active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onChangeTab(item.id)}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </nav>
        </div>
      </header>

      <div className="search-page__body">
        <aside className="search-page__sidebar" aria-label={tCommon('search.tabsAria', { defaultValue: 'Danh mục kết quả tìm kiếm' })}>
          <div className="search-sidebar-card">
            <h2 className="search-sidebar-card__title">
              {tCommon('search.filtersTitle', { defaultValue: 'Bộ lọc' })}
            </h2>
            <div className="search-sidebar-list">
              {tabs.map((item) => {
                const Icon = item.icon
                const active = tab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`search-sidebar-btn${active ? ' is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onChangeTab(item.id)}
                  >
                    <span className="search-sidebar-btn__icon">
                      <Icon size={17} aria-hidden="true" />
                    </span>
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </aside>

        <div className="search-page__main">
          {!normalizedQuery ? (
            <div className="search-state-card">
              <div className="search-state-card__icon" aria-hidden="true">
                <Search size={24} />
              </div>
              <h2>
                {tCommon('search.emptyPromptTitle', {
                  defaultValue: 'Nhập tên hoặc nội dung bài viết để tìm kiếm',
                })}
              </h2>
              <p>
                {tCommon('search.emptyPromptDesc', {
                  defaultValue: 'Tìm bạn bè bằng tên, username hoặc tìm lại bài viết bằng vài từ khóa.',
                })}
              </p>
            </div>
          ) : isLoading ? (
            <div className="search-skeleton-stack" aria-busy="true">
              <div className="search-skeleton-card" />
              <div className="search-skeleton-card is-tall" />
              <div className="search-skeleton-card is-tall" />
            </div>
          ) : loadError ? (
            <div className="search-state-card is-error" role="alert">
              <div className="search-state-card__icon is-error" aria-hidden="true">
                <AlertCircle size={24} />
              </div>
              <h2>{tCommon('search.errorTitle', { defaultValue: 'Đã xảy ra lỗi khi tìm kiếm' })}</h2>
              <p>{loadError}</p>
              <button type="button" className="search-retry-btn" onClick={handleRetryAll}>
                <RotateCcw size={15} aria-hidden="true" />
                <span>{tCommon('search.retry', { defaultValue: 'Thử lại' })}</span>
              </button>
            </div>
          ) : !hasAnyResults ? (
            <div className="search-state-card">
              <div className="search-state-card__icon" aria-hidden="true">
                <Search size={24} />
              </div>
              <h2>
                {tCommon('search.noResultsFor', {
                  query: normalizedQuery,
                  defaultValue: `Không tìm thấy kết quả cho ‘${normalizedQuery}’`,
                })}
              </h2>
              <p>
                {tCommon('search.noResultsHint', {
                  defaultValue: 'Hãy thử cụm từ ngắn hơn hoặc kiểm tra lại chính tả.',
                })}
              </p>
            </div>
          ) : (
            <div className="search-results-stack">
              {showChatsSection ? (
                <section className="search-group-card">
                  <div className="search-group-card__header">
                    <h2>
                      <MessageCircle size={18} aria-hidden="true" />
                      <span>{tCommon('search.tabChats', { defaultValue: 'Cuộc trò chuyện & Tin nhắn' })}</span>
                    </h2>
                    {tab === 'all' && matchedConversations.length + matchedMessages.length > 3 ? (
                      <button
                        type="button"
                        className="search-see-all-btn"
                        onClick={() => onChangeTab('chats')}
                      >
                        {tCommon('search.seeAll', { defaultValue: 'Xem tất cả' })}
                      </button>
                    ) : null}
                  </div>
                  {chatsError ? (
                    <div className="search-inline-error" role="alert">
                      <span>{chatsError}</span>
                    </div>
                  ) : (
                    <div className="search-chats-list">
                      {(tab === 'all' ? matchedConversations.slice(0, 3) : matchedConversations).map((conv) => (
                        <button
                          key={`conv-${conv.id}`}
                          type="button"
                          className="search-person-card"
                          onClick={() => onOpenConversation?.(conv.id)}
                        >
                          <AvatarFallback
                            className="search-person-card__avatar"
                            name={conv.name}
                            src={conv.avatar}
                          />
                          <span className="search-person-card__meta">
                            <strong>{conv.name}</strong>
                            {conv.lastMessage ? <small>{conv.lastMessage}</small> : null}
                          </span>
                          <ChevronRight size={17} className="search-person-card__chevron" aria-hidden="true" />
                        </button>
                      ))}
                      {(tab === 'all' ? matchedMessages.slice(0, 3) : matchedMessages).map((msg) => (
                        <button
                          key={`msg-${msg.id}`}
                          type="button"
                          className="search-person-card search-message-hit"
                          onClick={() => {
                            if (onOpenMessage) {
                              onOpenMessage(msg.conversationId, msg.id)
                            } else {
                              onOpenConversation?.(msg.conversationId)
                            }
                          }}
                        >
                          <span className="search-message-hit__icon" aria-hidden="true">
                            <MessageCircle size={16} />
                          </span>
                          <span className="search-person-card__meta">
                            <strong>
                              {msg.conversationName}
                              {msg.time ? <span className="search-message-hit__time">{msg.time}</span> : null}
                            </strong>
                            <small>
                              {msg.senderName}: {msg.text}
                            </small>
                          </span>
                          <ChevronRight size={17} className="search-person-card__chevron" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              ) : null}

              {showPeopleSection ? (
                <section className="search-group-card">
                  <div className="search-group-card__header">
                    <h2>
                      <Users size={18} aria-hidden="true" />
                      <span>{tCommon('search.tabPeople', { defaultValue: 'Mọi người' })}</span>
                    </h2>
                    {tab === 'all' && peopleHasMore && !peopleError ? (
                      <button
                        type="button"
                        className="search-see-all-btn"
                        onClick={() => onChangeTab('people')}
                      >
                        <span>{tCommon('search.seeAll', { defaultValue: 'Xem tất cả' })}</span>
                        <ChevronRight size={15} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>

                  {peopleError ? (
                    <div className="search-inline-error" role="alert">
                      <span>{peopleError}</span>
                      <button
                        type="button"
                        className="search-retry-btn is-sm"
                        onClick={() => void handleRetrySection('people')}
                      >
                        <RotateCcw size={13} aria-hidden="true" />
                        <span>{tCommon('search.retry', { defaultValue: 'Thử lại' })}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="search-people-list">
                      {people.map(renderPersonRow)}
                    </div>
                  )}

                  {tab === 'people' && !peopleError && loadMorePeopleError ? (
                    <div className="search-inline-error" role="alert">
                      <span>{loadMorePeopleError}</span>
                      <button
                        type="button"
                        className="search-retry-btn is-sm"
                        onClick={() => void handleLoadMorePeople()}
                      >
                        <RotateCcw size={13} aria-hidden="true" />
                        <span>{tCommon('search.retry', { defaultValue: 'Thử lại' })}</span>
                      </button>
                    </div>
                  ) : null}

                  {tab === 'people' && !peopleError && peopleHasMore ? (
                    <div ref={peopleSentinelRef} className="search-load-more-wrap">
                      <button
                        type="button"
                        className="search-load-more-btn"
                        disabled={isLoadingMorePeople}
                        onClick={() => void handleLoadMorePeople()}
                      >
                        {isLoadingMorePeople ? (
                          <>
                            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                            <span>{tCommon('search.loadingMore', { defaultValue: 'Đang tải thêm' })}</span>
                          </>
                        ) : (
                          <span>{tCommon('search.loadMore', { defaultValue: 'Xem thêm' })}</span>
                        )}
                      </button>
                    </div>
                  ) : tab === 'people' && !peopleError && people.length > 0 && !isLoading ? (
                    <p className="infinite-scroll-end">
                      {tCommon('search.allResultsLoaded', { defaultValue: 'Đã hiển thị tất cả kết quả.' })}
                    </p>
                  ) : null}
                </section>
              ) : null}

              {showPostsSection ? (
                <section className="search-group-card search-group-card--posts">
                  <div className="search-group-card__header">
                    <h2>
                      <FileText size={18} aria-hidden="true" />
                      <span>{tCommon('search.tabPosts', { defaultValue: 'Bài viết' })}</span>
                    </h2>
                    {tab === 'all' && postsHasMore && !postsError ? (
                      <button
                        type="button"
                        className="search-see-all-btn"
                        onClick={() => onChangeTab('posts')}
                      >
                        <span>{tCommon('search.seeAll', { defaultValue: 'Xem tất cả' })}</span>
                        <ChevronRight size={15} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>

                  {postsError ? (
                    <div className="search-inline-error" role="alert">
                      <span>{postsError}</span>
                      <button
                        type="button"
                        className="search-retry-btn is-sm"
                        onClick={() => void handleRetrySection('posts')}
                      >
                        <RotateCcw size={13} aria-hidden="true" />
                        <span>{tCommon('search.retry', { defaultValue: 'Thử lại' })}</span>
                      </button>
                    </div>
                  ) : tab === 'posts' && posts.length >= 8 && scrollContainerRef.current ? (
                    <div className="search-posts-list">
                      <Virtuoso
                        data={posts}
                        customScrollParent={scrollContainerRef.current}
                        computeItemKey={(_index, post) => post.id}
                        overscan={600}
                        increaseViewportBy={{ top: 400, bottom: 600 }}
                        itemContent={(_index, post) => (
                          <div style={{ paddingBottom: '16px' }}>{renderPostItem(post)}</div>
                        )}
                      />
                    </div>
                  ) : (
                    <div className="search-posts-list">
                      {posts.map(renderPostItem)}
                    </div>
                  )}

                  {tab === 'posts' && !postsError && loadMorePostsError ? (
                    <div className="search-inline-error" role="alert">
                      <span>{loadMorePostsError}</span>
                      <button
                        type="button"
                        className="search-retry-btn is-sm"
                        onClick={() => void handleLoadMorePosts()}
                      >
                        <RotateCcw size={13} aria-hidden="true" />
                        <span>{tCommon('search.retry', { defaultValue: 'Thử lại' })}</span>
                      </button>
                    </div>
                  ) : null}

                  {tab === 'posts' && !postsError && postsHasMore ? (
                    <div ref={postsSentinelRef} className="search-load-more-wrap">
                      <button
                        type="button"
                        className="search-load-more-btn"
                        disabled={isLoadingMorePosts}
                        onClick={() => void handleLoadMorePosts()}
                      >
                        {isLoadingMorePosts ? (
                          <>
                            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                            <span>{tCommon('search.loadingMore', { defaultValue: 'Đang tải thêm' })}</span>
                          </>
                        ) : (
                          <span>{tCommon('search.loadMore', { defaultValue: 'Xem thêm' })}</span>
                        )}
                      </button>
                    </div>
                  ) : tab === 'posts' && !postsError && posts.length > 0 && !isLoading ? (
                    <p className="infinite-scroll-end">
                      {tCommon('search.allResultsLoaded', { defaultValue: 'Đã hiển thị tất cả kết quả.' })}
                    </p>
                  ) : null}
                </section>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {lightboxState ? (
        <Suspense fallback={null}>
          <PostMediaLightbox
            images={lightboxState.images}
            initialIndex={lightboxState.initialIndex}
            tagsByUrl={lightboxState.tagsByUrl}
            post={lightboxState.post}
            initialMode={lightboxState.initialMode}
            currentUser={currentUser}
            onTogglePostReaction={handleToggleReaction}
            onSharePost={(target) => setSharePost(target)}
            onPostUpdated={(updated) =>
              setPosts((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
            }
            onOpenProfile={(slug) => {
              window.history.pushState(null, '', `/profile/${encodeURIComponent(slug)}`)
              window.dispatchEvent(new PopStateEvent('popstate'))
            }}
            pushToast={pushToast}
            onClose={() => setLightboxState(null)}
          />
        </Suspense>
      ) : null}

      {confirmDialog ? (
        <Suspense fallback={null}>
          <ConfirmDialog
            dialog={confirmDialog}
            isWorking={isConfirming}
            onCancel={() => setConfirmDialog(null)}
            onConfirm={() => void handleConfirmDialogAction()}
          />
        </Suspense>
      ) : null}

      {editingPost ? (
        <Suspense fallback={null}>
          <PostEditModal
            cancelEditingPost={cancelEditingPost}
            editContent={editContent}
            editError={editError}
            editFeelingId={editFeelingId}
            editFeelingOption={editFeelingOption}
            editFeelingSubmissionTag={editFeelingSubmissionTag}
            editImageInputRef={editImageInputRef}
            editMediaUrls={editMediaUrls}
            editNewMedia={editNewMedia}
            editTags={editTags}
            setEditTags={setEditTags}
            editLocation={editLocation}
            setEditLocation={setEditLocation}
            editPrivacy={editPrivacy}
            editingPost={editingPost}
            handleAddEditMediaFiles={handleAddEditMediaFiles}
            handleEditMediaSelect={handleEditMediaSelect}
            handleRemoveEditMedia={(idx) =>
              setEditMediaUrls((prev) => prev.filter((_, i) => i !== idx))
            }
            handleRemoveEditNewMedia={(idx) => {
              setEditNewMedia((prev) => {
                const removed = prev[idx]
                if (removed) URL.revokeObjectURL(removed.previewUrl)
                return prev.filter((_, i) => i !== idx)
              })
            }}
            handleResetEdit={handleResetEdit}
            handleRestoreEditMedia={handleRestoreEditMedia}
            handleSaveEdit={handleSaveEdit}
            isUpdatingPost={isUpdatingPost}
            setEditContent={setEditContent}
            setEditError={setEditError}
            setEditFeelingId={setEditFeelingId}
            setEditPrivacy={setEditPrivacy}
            t={tProfile}
          />
        </Suspense>
      ) : null}

      {(hasOpenedShareModal || Boolean(sharePost)) && (
        <Suspense fallback={null}>
          <SharePostModal
            isAuthenticated={Boolean(currentUser)}
            isOpen={Boolean(sharePost)}
            onClose={() => setSharePost(null)}
            post={sharePost}
            pushToast={(text, tone) => pushToast?.(text, tone)}
            shareUrl={
              sharePost && typeof window !== 'undefined'
                ? buildPostShareUrl(window.location.origin, getPostProfileSlug(sharePost), sharePost.id)
                : ''
            }
          />
        </Suspense>
      )}
    </section>
  )
}
