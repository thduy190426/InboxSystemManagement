import '../../styles/core/post-media-viewer.css'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Film,
  Flag,
  LayoutGrid,
  Loader2,
  Lock,
  MessageCircle,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  RotateCcw,
  Share2,
  Tag,
  ThumbsUp,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AuthUser } from '../../services/api/authApi'
import { apiFetch } from '../../services/api/apiClient'
import { timelineApi } from '../../services/api/timelineApi'
import {
  isTimelineVideo,
  loadTimelineMediaBlob,
  TimelineMediaError,
} from '../../services/api/timelineMediaClient'
import { getStoredRefreshToken } from '../../services/storage/authStorage'
import type {
  PostMediaInteractionsResponse,
  PostMediaSummaryItem,
  PostReactionType,
  PostTag,
  TimelinePost,
} from '../../types/timeline'
import {
  buildPostMediaShareUrl,
  clampViewerZoom,
  detectSwipeDirection,
  extractTimelineMediaId,
  isWholePostUnavailableError,
  resolveInitialViewerMode,
  shouldCloseViewerOnPopState,
  stepViewerZoom,
  type ViewerDisplayMode,
} from '../../utils/postMediaViewer'
import { copyTextWithFallback } from '../../utils/postShare'
import { buildProfileHrefFromTag } from '../../utils/postTagsAndLocation'
import { extractVideoExtensionFromMime } from '../../utils/videoPlayer'
import { PostMediaAlbumView } from './PostMediaAlbumView'
import {
  PostMediaInteractionPanel,
  type ViewerInteractionScope,
} from './PostMediaInteractionPanel'
import { PostMediaReportModal } from './PostMediaReportModal'
import { PostVideoPlayer } from './PostVideoPlayer'
import { POST_REACTION_META_MAP } from './PostReactionButton'
import { resolveTimelineMediaErrorText } from './TimelineProtectedMedia'
import { acquireExternalVideoPause } from './timelineVideoPlaybackStore'
import { evictTimelineMediaCache, useTimelineMediaBlob } from './useTimelineMediaBlob'

export type PostMediaLightboxProps = {
  images: string[]
  initialIndex?: number
  tagsByUrl?: Map<string, PostTag[]>
  post?: TimelinePost
  initialMode?: ViewerDisplayMode
  currentUser?: AuthUser | null
  onTogglePostReaction?: (postId: string, type: PostReactionType) => Promise<void>
  onSharePost?: (post: TimelinePost) => void
  onPostUpdated?: (updatedPost: TimelinePost) => void
  onOpenProfile?: (slug: string) => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
  onClose: () => void
}

function FilmstripThumb({
  mediaUrl,
  index,
  isActive,
  onSelect,
}: {
  mediaUrl: string
  index: number
  isActive: boolean
  onSelect: (index: number) => void
}) {
  const blob = useTimelineMediaBlob(mediaUrl, true)
  const isVideo = isTimelineVideo(mediaUrl)

  return (
    <button
      type="button"
      className={`pmv-thumb-btn${isActive ? ' is-active' : ''}`}
      aria-label={`#${index + 1}`}
      aria-current={isActive ? 'true' : undefined}
      onClick={() => onSelect(index)}
    >
      {blob?.src ? (
        isVideo ? (
          <video src={blob.src} muted playsInline preload="metadata" />
        ) : (
          <img src={blob.src} alt="" loading="lazy" />
        )
      ) : null}
      {isVideo && (
        <span className="pmv-thumb-video-badge" aria-hidden="true">
          <Film size={10} />
        </span>
      )}
    </button>
  )
}

export function PostMediaLightbox({
  images,
  initialIndex = 0,
  tagsByUrl,
  post,
  initialMode,
  currentUser = null,
  onTogglePostReaction,
  onSharePost,
  onPostUpdated,
  onOpenProfile,
  pushToast,
  onClose,
}: PostMediaLightboxProps) {
  const { t, i18n } = useTranslation('profile')
  const safeInitialIndex = Math.max(0, Math.min(initialIndex, Math.max(0, images.length - 1)))

  const [displayMode, setDisplayMode] = useState<ViewerDisplayMode>(() =>
    resolveInitialViewerMode(
      typeof window !== 'undefined' ? window.innerWidth : 1280,
      images.length,
      Boolean(post),
      initialMode,
    ),
  )
  const [enteredFromAlbum, setEnteredFromAlbum] = useState(false)
  const [currentIndex, setCurrentIndex] = useState(safeInitialIndex)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [isDragging, setIsDragging] = useState(false)
  const [retryKey, setRetryKey] = useState(0)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const [isUnavailable, setIsUnavailable] = useState(false)
  const [showSidebar, setShowSidebar] = useState(true)
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false)
  const [interactionScope, setInteractionScope] = useState<ViewerInteractionScope>('photo')
  const [menuOpen, setMenuOpen] = useState(false)
  const [reportMediaId, setReportMediaId] = useState<number | null>(null)
  const [isClosing, setIsClosing] = useState(false)

  const [localPost, setLocalPost] = useState<TimelinePost | undefined>(post)
  const [summaryByMediaId, setSummaryByMediaId] = useState<Record<string, PostMediaSummaryItem>>({})
  const [mediaInteractions, setMediaInteractions] = useState<PostMediaInteractionsResponse | null>(
    null,
  )
  const [isLoadingInteractions, setIsLoadingInteractions] = useState(false)
  const [interactionsError, setInteractionsError] = useState<string | null>(null)
  const [isLoadingMoreComments, setIsLoadingMoreComments] = useState(false)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const downloadAbort = useRef<AbortController | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const pointerStartRef = useRef<{ x: number; y: number; panX: number; panY: number; id: number } | null>(
    null,
  )
  const closedByPopStateRef = useRef(false)
  const closeTimerRef = useRef<number | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
  }, [])

  const requestClose = useCallback(() => {
    if (closedByPopStateRef.current) return
    closedByPopStateRef.current = true
    const hasViewerEntry =
      typeof window !== 'undefined' && window.history.state?.__pmvOpen === true
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const finalizeClose = () => {
      closeTimerRef.current = null
      onCloseRef.current()
      if (hasViewerEntry) {
        window.history.back()
      }
    }

    if (prefersReducedMotion) {
      finalizeClose()
      return
    }

    setIsClosing(true)
    closeTimerRef.current = window.setTimeout(finalizeClose, 210)
  }, [])

  const closeForNavigation = useCallback((href: string) => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    closedByPopStateRef.current = true
    onCloseRef.current()
    if (typeof window === 'undefined') return
    if (window.history.state?.__pmvOpen === true) {
      window.history.replaceState(null, '', href)
    } else {
      window.history.pushState(null, '', href)
    }
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, [])

  const activePost = localPost || post
  const currentMediaUrl = images[currentIndex] || ''
  const currentMediaId = extractTimelineMediaId(currentMediaUrl)
  const isVideo = isTimelineVideo(currentMediaUrl)
  const currentMediaTags = tagsByUrl?.get(currentMediaUrl) || []
  const isOwnPost = Boolean(
    activePost && currentUser && String(activePost.userId) === String(currentUser.id),
  )
  const canReport = Boolean(activePost && currentUser && !isOwnPost && !isUnavailable)

  const media = useTimelineMediaBlob(currentMediaUrl, displayMode === 'viewer', retryKey)

  useEffect(() => {
    setLocalPost(post)
    setIsUnavailable(false)
  }, [post?.id])

  useEffect(() => {
    setLocalPost(post)
  }, [post])

  useEffect(() => {
    return acquireExternalVideoPause()
  }, [])

  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevOverflow
    }
  }, [])

  // Push one history entry per open viewer without calling history.back() in effect cleanup
  // (avoids React StrictMode double-mount async popstate closing the viewer immediately).
  useEffect(() => {
    if (typeof window === 'undefined') return
    closedByPopStateRef.current = false
    if (window.history.state?.__pmvOpen !== true) {
      window.history.pushState({ ...(window.history.state || {}), __pmvOpen: true }, '')
    }

    const handlePopState = (event: PopStateEvent) => {
      if (!shouldCloseViewerOnPopState(event.state, closedByPopStateRef.current)) return
      closedByPopStateRef.current = true
      onCloseRef.current()
    }
    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
    }
  }, [])

  useEffect(() => {
    setDownloadError(null)
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setMenuOpen(false)
    return () => {
      downloadAbort.current?.abort()
    }
  }, [images, currentIndex])

  useEffect(() => {
    if (!menuOpen) return
    const handleOutside = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('pointerdown', handleOutside)
    return () => document.removeEventListener('pointerdown', handleOutside)
  }, [menuOpen])

  // Load summary counts across all photos of the post (used by Mobile Album View & quick badges)
  useEffect(() => {
    if (!activePost || !currentUser || images.length === 0) return
    const controller = new AbortController()
    timelineApi
      .fetchPostMediaSummary(activePost.id, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted && res?.byMediaId) {
          setSummaryByMediaId(res.byMediaId)
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        if (isWholePostUnavailableError(err)) {
          setIsUnavailable(true)
        }
      })
    return () => controller.abort()
  }, [activePost?.id, currentUser, images.length])

  // Load per-photo interactions for the active slide in viewer mode
  const loadCurrentPhotoInteractions = useCallback(
    async (signal?: AbortSignal) => {
      if (!activePost || !currentMediaId || !currentUser || displayMode !== 'viewer') {
        setMediaInteractions(null)
        return
      }
      setIsLoadingInteractions(true)
      setInteractionsError(null)
      try {
        const res = await timelineApi.fetchPostMediaInteractions(activePost.id, currentMediaId, {
          limit: 20,
          offset: 0,
          signal,
        })
        if (signal?.aborted) return
        setMediaInteractions(res)
        setSummaryByMediaId((prev) => ({
          ...prev,
          [String(currentMediaId)]: {
            mediaId: currentMediaId,
            reactionsCount: res.reactionsCount,
            commentsCount: res.commentsCount,
            myReaction: res.myReaction,
            reactionSummary: res.reactionSummary,
          },
        }))
      } catch (err) {
        if (signal?.aborted) return
        if (isWholePostUnavailableError(err)) {
          setIsUnavailable(true)
        } else {
          setInteractionsError(
            err instanceof Error
              ? err.message
              : isVideo
                ? t('mediaViewer.videoInteractionsLoadError', {
                    defaultValue: 'Không thể tải tương tác của video này',
                  })
                : t('mediaViewer.interactionsLoadError', {
                    defaultValue: 'Không thể tải tương tác của ảnh này',
                  }),
          )
        }
      } finally {
        if (!signal?.aborted) setIsLoadingInteractions(false)
      }
    },
    [activePost, currentMediaId, currentUser, displayMode, isVideo, t],
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadCurrentPhotoInteractions(controller.signal)
    return () => controller.abort()
  }, [loadCurrentPhotoInteractions])

  const handlePrev = useCallback(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setCurrentIndex((prev) => (prev > 0 ? prev - 1 : images.length - 1))
  }, [images.length])

  const handleNext = useCallback(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setCurrentIndex((prev) => (prev < images.length - 1 ? prev + 1 : 0))
  }, [images.length])

  const handleZoomIn = useCallback(() => {
    setZoom((z) => stepViewerZoom(z, 'in'))
  }, [])

  const handleZoomOut = useCallback(() => {
    setZoom((z) => {
      const next = stepViewerZoom(z, 'out')
      if (next <= 1) setPan({ x: 0, y: 0 })
      return next
    })
  }, [])

  const handleZoomReset = useCallback(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase()
      const isTyping = tag === 'input' || tag === 'textarea'

      if (e.key === 'Escape') {
        if (reportMediaId !== null) {
          e.preventDefault()
          setReportMediaId(null)
        } else if (mobileSheetOpen) {
          e.preventDefault()
          setMobileSheetOpen(false)
        } else if (menuOpen) {
          e.preventDefault()
          setMenuOpen(false)
        } else if (displayMode === 'viewer' && enteredFromAlbum) {
          e.preventDefault()
          setDisplayMode('album')
          setEnteredFromAlbum(false)
        } else {
          e.preventDefault()
          requestClose()
        }
        return
      }

      if (isTyping || displayMode !== 'viewer' || isUnavailable) return
      if (e.key === 'ArrowLeft' && images.length > 1) {
        e.preventDefault()
        handlePrev()
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        e.preventDefault()
        handleNext()
      } else if ((e.key === '+' || e.key === '=') && !isVideo) {
        e.preventDefault()
        handleZoomIn()
      } else if (e.key === '-' && !isVideo) {
        e.preventDefault()
        handleZoomOut()
      } else if (e.key === '0' && !isVideo) {
        e.preventDefault()
        handleZoomReset()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    displayMode,
    enteredFromAlbum,
    handleNext,
    handlePrev,
    handleZoomIn,
    handleZoomOut,
    handleZoomReset,
    images.length,
    isUnavailable,
    isVideo,
    menuOpen,
    mobileSheetOpen,
    requestClose,
    reportMediaId,
  ])

  if (!images || images.length === 0) return null

  const notify = (msg: string, tone: 'info' | 'error' = 'info') => {
    if (pushToast) pushToast(msg, tone)
  }

  const handleDownloadMedia = async (targetUrl: string, index: number) => {
    if (isUnavailable) return
    downloadAbort.current?.abort()
    const abort = new AbortController()
    downloadAbort.current = abort
    let blobUrl: string | null = null
    try {
      setDownloadError(null)
      const blob = await loadTimelineMediaBlob(
        targetUrl,
        {
          fetchMedia: apiFetch,
          readSessionToken: getStoredRefreshToken,
        },
        abort.signal,
      )
      const videoFlag = isTimelineVideo(targetUrl)
      const extFromType = extractVideoExtensionFromMime(blob.type, videoFlag)
      blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = `timeline-${videoFlag ? 'video' : 'photo'}-${index + 1}.${extFromType}`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      notify(
        videoFlag
          ? t('mediaViewer.videoSaved', { defaultValue: 'Đã lưu video về thiết bị' })
          : t('mediaViewer.photoSaved', { defaultValue: 'Đã lưu ảnh về thiết bị' }),
        'info',
      )
    } catch (error) {
      if (!abort.signal.aborted) {
        if (error instanceof TimelineMediaError) {
          setDownloadError(resolveTimelineMediaErrorText(t, error.code, error.message))
        } else {
          setDownloadError(t('downloadFailed', { defaultValue: 'Không thể tải xuống media' }))
        }
      }
    } finally {
      if (blobUrl) URL.revokeObjectURL(blobUrl)
    }
  }

  const handleCopyPhotoLink = async (targetUrl: string) => {
    if (!activePost) return
    const targetMediaId = extractTimelineMediaId(targetUrl)
    const shareUrl = buildPostMediaShareUrl(
      typeof window !== 'undefined' ? window.location.origin : '',
      activePost.id,
      targetMediaId,
    )
    const ok = await copyTextWithFallback(shareUrl)
    const videoFlag = isTimelineVideo(targetUrl)
    if (ok) {
      notify(
        videoFlag
          ? t('mediaViewer.videoLinkCopied', { defaultValue: 'Đã sao chép liên kết video' })
          : t('mediaViewer.photoLinkCopied', { defaultValue: 'Đã sao chép liên kết hình ảnh' }),
        'info',
      )
    } else {
      notify(
        t('mediaViewer.photoLinkCopyFailed', { defaultValue: 'Không thể sao chép liên kết' }),
        'error',
      )
    }
  }

  const handleSharePhoto = async (targetUrl: string) => {
    if (!activePost) return
    if (onSharePost && interactionScope === 'post') {
      onSharePost(activePost)
      return
    }
    const targetMediaId = extractTimelineMediaId(targetUrl)
    const shareUrl = buildPostMediaShareUrl(
      typeof window !== 'undefined' ? window.location.origin : '',
      activePost.id,
      targetMediaId,
    )
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: activePost.authorName,
          text: activePost.content || activePost.authorName,
          url: shareUrl,
        })
        return
      } catch {
        // User cancelled native share or unsupported; fall back to copy
      }
    }
    await handleCopyPhotoLink(targetUrl)
  }

  const handleRetryCurrentMedia = () => {
    evictTimelineMediaCache(currentMediaUrl)
    setRetryKey((k) => k + 1)
  }

  const handleReactToMediaId = async (mediaId: number, type: PostReactionType) => {
    if (!activePost || !currentUser) return
    try {
      const res = await timelineApi.togglePostMediaReaction(activePost.id, mediaId, type)
      setSummaryByMediaId((prev) => ({
        ...prev,
        [String(mediaId)]: {
          mediaId,
          reactionsCount: res.reactionsCount,
          commentsCount: prev[String(mediaId)]?.commentsCount ?? 0,
          myReaction: res.myReaction,
          reactionSummary: res.reactionSummary,
        },
      }))
      if (currentMediaId === mediaId) {
        setMediaInteractions((prev) =>
          prev
            ? {
                ...prev,
                reactionsCount: res.reactionsCount,
                reactionSummary: res.reactionSummary,
                myReaction: res.myReaction,
                reactions: res.reactions,
              }
            : null,
        )
      }
    } catch (err) {
      if (isWholePostUnavailableError(err)) {
        setIsUnavailable(true)
      } else {
        notify(err instanceof Error ? err.message : t('apiError', { defaultValue: 'Có lỗi xảy ra' }), 'error')
      }
    }
  }

  const handleSubmitPhotoComment = async (content: string) => {
    if (!activePost || !currentMediaId) return
    try {
      const res = await timelineApi.addPostMediaComment(activePost.id, currentMediaId, content)
      setMediaInteractions((prev) =>
        prev
          ? {
              ...prev,
              comments: res.comment ? [...prev.comments, res.comment] : prev.comments,
              commentsCount: res.commentsCount,
            }
          : null,
      )
      setSummaryByMediaId((prev) => ({
        ...prev,
        [String(currentMediaId)]: {
          mediaId: currentMediaId,
          reactionsCount: prev[String(currentMediaId)]?.reactionsCount ?? 0,
          commentsCount: res.commentsCount,
          myReaction: prev[String(currentMediaId)]?.myReaction ?? null,
          reactionSummary: prev[String(currentMediaId)]?.reactionSummary ?? {},
        },
      }))
    } catch (err) {
      if (isWholePostUnavailableError(err)) {
        setIsUnavailable(true)
      } else {
        notify(err instanceof Error ? err.message : t('apiError', { defaultValue: 'Có lỗi xảy ra' }), 'error')
      }
    }
  }

  const handleDeletePhotoComment = async (commentId: string) => {
    if (!activePost || !currentMediaId) return
    try {
      const res = await timelineApi.deletePostMediaComment(
        activePost.id,
        currentMediaId,
        commentId,
      )
      setMediaInteractions((prev) =>
        prev
          ? {
              ...prev,
              comments: prev.comments.filter((c) => c.id !== commentId),
              commentsCount: res.commentsCount,
            }
          : null,
      )
      setSummaryByMediaId((prev) => ({
        ...prev,
        [String(currentMediaId)]: {
          mediaId: currentMediaId,
          reactionsCount: prev[String(currentMediaId)]?.reactionsCount ?? 0,
          commentsCount: res.commentsCount,
          myReaction: prev[String(currentMediaId)]?.myReaction ?? null,
          reactionSummary: prev[String(currentMediaId)]?.reactionSummary ?? {},
        },
      }))
    } catch (err) {
      if (isWholePostUnavailableError(err)) {
        setIsUnavailable(true)
      } else {
        notify(err instanceof Error ? err.message : t('apiError', { defaultValue: 'Có lỗi xảy ra' }), 'error')
      }
    }
  }

  const handleLoadMorePhotoComments = async () => {
    if (!activePost || !currentMediaId || !mediaInteractions?.hasMoreComments) return
    setIsLoadingMoreComments(true)
    try {
      const res = await timelineApi.fetchPostMediaInteractions(activePost.id, currentMediaId, {
        limit: 20,
        offset: mediaInteractions.comments.length,
      })
      setMediaInteractions((prev) =>
        prev
          ? {
              ...prev,
              comments: [...prev.comments, ...res.comments],
              commentsCount: res.commentsCount,
              hasMoreComments: res.hasMoreComments,
            }
          : res,
      )
    } catch (err) {
      if (isWholePostUnavailableError(err)) {
        setIsUnavailable(true)
      }
    } finally {
      setIsLoadingMoreComments(false)
    }
  }

  const handleToggleWholePostReaction = async (postId: string, type: PostReactionType) => {
    if (!currentUser) return
    if (onTogglePostReaction) {
      await onTogglePostReaction(postId, type)
    }
    try {
      const refreshed = await timelineApi.fetchPostById(postId)
      setLocalPost(refreshed)
      onPostUpdated?.(refreshed)
    } catch (err) {
      if (isWholePostUnavailableError(err)) {
        setIsUnavailable(true)
      }
    }
  }

  // Pointer gestures on stage: swipe left/right when zoom === 1, pan when zoom > 1
  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isVideo || isUnavailable || !media?.src) return
    if ((e.target as HTMLElement).closest('button, a, video')) return
    pointerStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
      id: e.pointerId,
    }
    if (zoom > 1) {
      setIsDragging(true)
      e.currentTarget.setPointerCapture?.(e.pointerId)
    }
  }

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current
    if (!start || start.id !== e.pointerId) return
    if (zoom > 1) {
      const maxOffset = Math.round((zoom - 1) * 280)
      const nextX = Math.max(-maxOffset, Math.min(maxOffset, start.panX + (e.clientX - start.x)))
      const nextY = Math.max(-maxOffset, Math.min(maxOffset, start.panY + (e.clientY - start.y)))
      setPan({ x: nextX, y: nextY })
    }
  }

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current
    if (!start || start.id !== e.pointerId) return
    pointerStartRef.current = null
    setIsDragging(false)
    if (zoom === 1 && images.length > 1) {
      const dir = detectSwipeDirection(e.clientX - start.x, e.clientY - start.y)
      if (dir === 'prev') handlePrev()
      else if (dir === 'next') handleNext()
    }
  }

  const handleStageWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (isVideo || isUnavailable || !media?.src) return
    if (!e.ctrlKey && zoom === 1) return
    e.preventDefault()
    const next = clampViewerZoom(zoom + (e.deltaY < 0 ? 0.25 : -0.25))
    setZoom(next)
    if (next <= 1) setPan({ x: 0, y: 0 })
  }

  const handleDoubleClickImage = () => {
    if (isVideo) return
    if (zoom > 1) {
      handleZoomReset()
    } else {
      setZoom(2)
      setPan({ x: 0, y: 0 })
    }
  }

  const currentSummary = currentMediaId ? summaryByMediaId[String(currentMediaId)] : undefined
  const activeMyReaction = mediaInteractions?.myReaction ?? currentSummary?.myReaction ?? null
  const activeMyMeta = activeMyReaction ? POST_REACTION_META_MAP.get(activeMyReaction) : null
  const activeReactionsCount =
    mediaInteractions?.reactionsCount ?? currentSummary?.reactionsCount ?? 0
  const activeCommentsCount =
    mediaInteractions?.commentsCount ?? currentSummary?.commentsCount ?? 0

  if (isUnavailable) {
    return (
      <div
        className={`pmv-overlay${isClosing ? ' is-closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={t('mediaViewer.unavailableTitle', {
          defaultValue: 'Nội dung không còn khả dụng',
        })}
      >
        <div className="pmv-topbar">
          <div className="pmv-topbar-left" />
          <div className="pmv-topbar-right">
            <button
              type="button"
              className="pmv-icon-btn"
              onClick={requestClose}
              aria-label={t('lightboxClose', { defaultValue: 'Đóng' })}
            >
              <X size={20} />
            </button>
          </div>
        </div>
        <div className="pmv-stage">
          <div className="pmv-unavailable-card" role="alert">
            <div className="pmv-error-icon">
              <Lock size={24} />
            </div>
            <h3 className="pmv-error-title">
              {t('mediaViewer.unavailableTitle', {
                defaultValue: 'Nội dung không còn khả dụng',
              })}
            </h3>
            <p className="pmv-error-desc">
              {t('mediaViewer.unavailableDesc', {
                defaultValue:
                  'Bài viết hoặc hình ảnh này có thể đã bị xóa hoặc quyền riêng tư đã thay đổi nên bạn không còn quyền xem.',
              })}
            </p>
            <button type="button" className="pmv-primary-btn" onClick={requestClose}>
              <ArrowLeft size={16} />
              <span>
                {t('mediaViewer.backToFeed', { defaultValue: 'Quay lại Bảng tin' })}
              </span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      className={`pmv-overlay${isClosing ? ' is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('lightboxTitle', { defaultValue: 'Xem ảnh phóng to' })}
    >
      {displayMode === 'album' ? (
        <PostMediaAlbumView
          images={images}
          initialIndex={currentIndex}
          post={activePost}
          tagsByUrl={tagsByUrl}
          summaryByMediaId={summaryByMediaId}
          canReport={canReport}
          isAuthenticated={Boolean(currentUser)}
          onOpenFullscreen={(index, openComments) => {
            setCurrentIndex(index)
            setEnteredFromAlbum(true)
            setDisplayMode('viewer')
            if (openComments) {
              setInteractionScope('photo')
              setMobileSheetOpen(true)
            }
          }}
          onReact={(_url, mediaId, type) => void handleReactToMediaId(mediaId, type)}
          onDownload={(url, idx) => void handleDownloadMedia(url, idx)}
          onCopyLink={(url) => void handleCopyPhotoLink(url)}
          onShare={(url) => void handleSharePhoto(url)}
          onReport={(mediaId) => setReportMediaId(mediaId)}
          onOpenProfile={onOpenProfile}
          onClose={requestClose}
          t={t}
        />
      ) : (
        <div className="pmv-theater">
          <div className="pmv-stage-col">
            <div className="pmv-topbar">
              <div className="pmv-topbar-left">
                {enteredFromAlbum ? (
                  <button
                    type="button"
                    className="pmv-icon-btn is-pill"
                    onClick={() => {
                      setDisplayMode('album')
                      setEnteredFromAlbum(false)
                    }}
                  >
                    <ArrowLeft size={16} />
                    <span>{t('mediaViewer.backToAlbum', { defaultValue: 'Danh sách ảnh' })}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="pmv-icon-btn"
                    onClick={requestClose}
                    aria-label={t('lightboxClose', { defaultValue: 'Đóng' })}
                    title={t('lightboxClose', { defaultValue: 'Đóng' })}
                  >
                    <X size={20} />
                  </button>
                )}
                {images.length > 1 && (
                  <span className="pmv-counter-pill">
                    {currentIndex + 1} / {images.length}
                  </span>
                )}
              </div>

              <div className="pmv-topbar-right">
                {!isVideo && media?.src && (
                  <div className="pmv-zoom-pill">
                    <button
                      type="button"
                      className="pmv-icon-btn"
                      disabled={zoom <= 1}
                      onClick={handleZoomOut}
                      aria-label={t('zoomOut', { defaultValue: 'Thu nhỏ' })}
                      title={t('zoomOut', { defaultValue: 'Thu nhỏ' })}
                    >
                      <ZoomOut size={16} />
                    </button>
                    <button
                      type="button"
                      className="pmv-zoom-value"
                      onClick={handleZoomReset}
                      title={t('mediaViewer.resetZoom', { defaultValue: 'Đặt lại phóng to' })}
                    >
                      {Math.round(zoom * 100)}%
                    </button>
                    <button
                      type="button"
                      className="pmv-icon-btn"
                      disabled={zoom >= 3}
                      onClick={handleZoomIn}
                      aria-label={t('zoomIn', { defaultValue: 'Phóng to' })}
                      title={t('zoomIn', { defaultValue: 'Phóng to' })}
                    >
                      <ZoomIn size={16} />
                    </button>
                    {zoom > 1 && (
                      <button
                        type="button"
                        className="pmv-icon-btn"
                        onClick={handleZoomReset}
                        aria-label={t('mediaViewer.resetZoom', { defaultValue: 'Đặt lại phóng to' })}
                      >
                        <RotateCcw size={15} />
                      </button>
                    )}
                  </div>
                )}

                {activePost && (
                  <button
                    type="button"
                    className="pmv-icon-btn"
                    onClick={() => setShowSidebar((s) => !s)}
                    aria-label={
                      showSidebar
                        ? t('mediaViewer.hidePanel', { defaultValue: 'Ẩn khung tương tác' })
                        : t('mediaViewer.showPanel', { defaultValue: 'Hiện khung tương tác' })
                    }
                    title={
                      showSidebar
                        ? t('mediaViewer.hidePanel', { defaultValue: 'Ẩn khung tương tác' })
                        : t('mediaViewer.showPanel', { defaultValue: 'Hiện khung tương tác' })
                    }
                  >
                    {showSidebar ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
                  </button>
                )}

                <div className="pmv-menu-anchor" ref={menuRef}>
                  <button
                    type="button"
                    className="pmv-icon-btn"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    aria-label={t('mediaViewer.moreOptions', { defaultValue: 'Tùy chọn khác' })}
                    title={t('mediaViewer.moreOptions', { defaultValue: 'Tùy chọn khác' })}
                    onClick={() => setMenuOpen((o) => !o)}
                  >
                    <MoreHorizontal size={19} />
                  </button>
                  {menuOpen && (
                    <div className="pmv-menu-popover" role="menu">
                      <button
                        type="button"
                        className="pmv-menu-item"
                        role="menuitem"
                        disabled={!media?.src}
                        onClick={() => {
                          setMenuOpen(false)
                          void handleDownloadMedia(currentMediaUrl, currentIndex)
                        }}
                      >
                        <Download size={15} />
                        <span>
                          {isVideo
                            ? t('mediaViewer.saveVideo', { defaultValue: 'Lưu video về máy' })
                            : t('mediaViewer.savePhoto', { defaultValue: 'Lưu ảnh về máy' })}
                        </span>
                      </button>
                      {activePost && (
                        <button
                          type="button"
                          className="pmv-menu-item"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false)
                            void handleCopyPhotoLink(currentMediaUrl)
                          }}
                        >
                          <Copy size={15} />
                          <span>
                            {isVideo
                              ? t('mediaViewer.copyVideoLink', {
                                  defaultValue: 'Sao chép liên kết video',
                                })
                              : t('mediaViewer.copyPhotoLink', {
                                  defaultValue: 'Sao chép liên kết ảnh',
                                })}
                          </span>
                        </button>
                      )}
                      {activePost && images.length > 1 && (
                        <button
                          type="button"
                          className="pmv-menu-item"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false)
                            setDisplayMode('album')
                          }}
                        >
                          <LayoutGrid size={15} />
                          <span>
                            {t('mediaViewer.viewAlbumList', {
                              defaultValue: 'Xem danh sách tất cả ảnh',
                            })}
                          </span>
                        </button>
                      )}
                      {canReport && currentMediaId && (
                        <button
                          type="button"
                          className="pmv-menu-item is-danger"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false)
                            setReportMediaId(currentMediaId)
                          }}
                        >
                          <Flag size={15} />
                          <span>
                            {isVideo
                              ? t('mediaViewer.reportVideo', { defaultValue: 'Báo cáo video' })
                              : t('mediaViewer.reportPhoto', { defaultValue: 'Báo cáo ảnh' })}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {enteredFromAlbum && (
                  <button
                    type="button"
                    className="pmv-icon-btn"
                    onClick={requestClose}
                    aria-label={t('lightboxClose', { defaultValue: 'Đóng' })}
                    title={t('lightboxClose', { defaultValue: 'Đóng' })}
                  >
                    <X size={20} />
                  </button>
                )}
              </div>
            </div>

            {downloadError && (
              <div className="pmv-inline-alert" role="alert">
                <span>{downloadError}</span>
                <button
                  type="button"
                  className="pmv-icon-btn"
                  style={{ width: 28, height: 28 }}
                  onClick={() => setDownloadError(null)}
                >
                  <X size={14} />
                </button>
              </div>
            )}

            <div
              className={`pmv-stage${zoom > 1 ? ' is-zoomed' : ''}${isDragging ? ' is-dragging' : ''}`}
              onPointerDown={handleStagePointerDown}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerUp}
              onPointerCancel={() => {
                pointerStartRef.current = null
                setIsDragging(false)
              }}
              onWheel={handleStageWheel}
              onClick={(e) => {
                if (e.target === e.currentTarget && zoom === 1) {
                  requestClose()
                }
              }}
            >
              {images.length > 1 && (
                <button
                  type="button"
                  aria-label={t('previous', { defaultValue: 'Ảnh trước' })}
                  className="pmv-nav-btn pmv-nav-prev"
                  onClick={(e) => {
                    e.stopPropagation()
                    handlePrev()
                  }}
                >
                  <ChevronLeft size={26} />
                </button>
              )}

              <div className="pmv-stage-media-wrap">
                {!media?.src ? (
                  media?.error || media?.errorCode ? (
                    <div className="pmv-error-card" role="alert">
                      <div className="pmv-error-icon">
                        <AlertTriangle size={24} />
                      </div>
                      <h3 className="pmv-error-title">
                        {isVideo
                          ? t('mediaViewer.videoLoadFailedTitle', {
                              defaultValue: 'Không thể tải video',
                            })
                          : t('mediaViewer.loadFailedTitle', {
                              defaultValue: 'Không thể tải hình ảnh',
                            })}
                      </h3>
                      <p className="pmv-error-desc">
                        {resolveTimelineMediaErrorText(t, media.errorCode, media.error)}
                      </p>
                      <button
                        type="button"
                        className="pmv-primary-btn"
                        onClick={handleRetryCurrentMedia}
                      >
                        <RefreshCw size={15} />
                        <span>
                          {t('mediaViewer.retryLoad', { defaultValue: 'Thử tải lại' })}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <div className="pmv-loading-card" role="status">
                      <Loader2 size={26} className="animate-spin" />
                      <span>{t('loadingMedia', { defaultValue: 'Đang tải media' })}</span>
                    </div>
                  )
                ) : isVideo ? (
                  <PostVideoPlayer
                    src={media.src}
                    mediaKey={currentMediaUrl}
                    externalVideoRef={videoRef}
                    allowArrowSeek={images.length <= 1}
                    t={t}
                  />
                ) : (
                  <img
                    alt=""
                    className={`pmv-stage-img${isDragging ? ' is-dragging' : ''}`}
                    decoding="async"
                    draggable={false}
                    key={currentMediaUrl}
                    src={media.src}
                    onDoubleClick={handleDoubleClickImage}
                    style={{
                      transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                      cursor: zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'zoom-in',
                    }}
                  />
                )}
              </div>

              {images.length > 1 && (
                <button
                  type="button"
                  aria-label={t('next', { defaultValue: 'Ảnh kế tiếp' })}
                  className="pmv-nav-btn pmv-nav-next"
                  onClick={(e) => {
                    e.stopPropagation()
                    handleNext()
                  }}
                >
                  <ChevronRight size={26} />
                </button>
              )}
            </div>

            {(currentMediaTags.length > 0 || images.length > 1) && (
              <div className="pmv-stage-footer">
                {currentMediaTags.length > 0 && (
                  <div className="pmv-tags-row">
                    <Tag size={13} aria-hidden="true" />
                    {currentMediaTags.map((tag) => {
                      const href = buildProfileHrefFromTag(tag)
                      return (
                        <a
                          key={tag.id}
                          className="pmv-tag-pill"
                          href={href}
                          onClick={(event) => {
                            if (
                              !href ||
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
                            closeForNavigation(href)
                          }}
                        >
                          {tag.userName}
                        </a>
                      )
                    })}
                  </div>
                )}

                {images.length > 1 && (
                  <div className="pmv-filmstrip">
                    {images.map((url, idx) => (
                      <FilmstripThumb
                        key={`${url}-${idx}`}
                        mediaUrl={url}
                        index={idx}
                        isActive={idx === currentIndex}
                        onSelect={(nextIdx) => {
                          setZoom(1)
                          setPan({ x: 0, y: 0 })
                          setCurrentIndex(nextIdx)
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {activePost && (
              <div className="pmv-mobile-bottom-bar">
                <button
                  type="button"
                  className={`pmv-mobile-bar-btn${activeMyMeta ? ' is-active' : ''}`}
                  disabled={!currentMediaId || !currentUser}
                  onClick={() => {
                    if (currentMediaId) {
                      void handleReactToMediaId(currentMediaId, activeMyReaction || 'like')
                    }
                  }}
                >
                  {activeMyMeta ? <span>{activeMyMeta.emoji}</span> : <ThumbsUp size={15} />}
                  <span>
                    {activeReactionsCount > 0
                      ? activeReactionsCount
                      : t('reactions.like', { defaultValue: 'Thích' })}
                  </span>
                </button>
                <button
                  type="button"
                  className="pmv-mobile-bar-btn"
                  onClick={() => {
                    setInteractionScope('photo')
                    setMobileSheetOpen(true)
                  }}
                >
                  <MessageCircle size={15} />
                  <span>
                    {activeCommentsCount > 0
                      ? activeCommentsCount
                      : t('comment', { defaultValue: 'Bình luận' })}
                  </span>
                </button>
                <button
                  type="button"
                  className="pmv-mobile-bar-btn"
                  onClick={() => void handleSharePhoto(currentMediaUrl)}
                >
                  <Share2 size={15} />
                  <span>{t('share', { defaultValue: 'Chia sẻ' })}</span>
                </button>
              </div>
            )}
          </div>

          {activePost && showSidebar && (
            <aside className="pmv-sidebar">
              <PostMediaInteractionPanel
                post={activePost}
                mediaId={currentMediaId}
                mediaIndex={currentIndex}
                mediaCount={images.length}
                isVideo={isVideo}
                scope={interactionScope}
                onChangeScope={setInteractionScope}
                currentUser={currentUser}
                locale={i18n.language || 'vi'}
                mediaData={mediaInteractions}
                isLoadingMediaData={isLoadingInteractions}
                mediaDataError={interactionsError}
                onRetryMediaData={() => void loadCurrentPhotoInteractions()}
                onReactToPhoto={async (type) => {
                  if (currentMediaId) await handleReactToMediaId(currentMediaId, type)
                }}
                onSubmitPhotoComment={handleSubmitPhotoComment}
                onDeletePhotoComment={handleDeletePhotoComment}
                onLoadMorePhotoComments={handleLoadMorePhotoComments}
                isLoadingMoreComments={isLoadingMoreComments}
                onTogglePostReaction={handleToggleWholePostReaction}
                onSharePhoto={() => void handleSharePhoto(currentMediaUrl)}
                onSharePost={onSharePost}
                onOpenProfile={onOpenProfile}
                onPostCommentCountChange={(totalCount) => {
                  setLocalPost((prev) => (prev ? { ...prev, commentsCount: totalCount } : prev))
                }}
                onCloseViewer={requestClose}
                onNavigateHref={closeForNavigation}
                t={t}
              />
            </aside>
          )}
        </div>
      )}

      {activePost && mobileSheetOpen && (
        <div
          className="pmv-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileSheetOpen(false)
          }}
        >
          <div className="pmv-sheet">
            <div className="pmv-sheet-handle-bar">
              <span className="pmv-sheet-title">
                {t('mediaViewer.interactionsTitle', { defaultValue: 'Tương tác & bình luận' })}
              </span>
              <button
                type="button"
                className="pmv-secondary-btn"
                style={{ padding: '4px 6px', border: 'none' }}
                onClick={() => setMobileSheetOpen(false)}
                aria-label={t('lightboxClose', { defaultValue: 'Đóng' })}
              >
                <X size={18} />
              </button>
            </div>
            <div style={{ flex: 1, minHeight: 0 }}>
              <PostMediaInteractionPanel
                post={activePost}
                mediaId={currentMediaId}
                mediaIndex={currentIndex}
                mediaCount={images.length}
                isVideo={isVideo}
                scope={interactionScope}
                onChangeScope={setInteractionScope}
                currentUser={currentUser}
                locale={i18n.language || 'vi'}
                mediaData={mediaInteractions}
                isLoadingMediaData={isLoadingInteractions}
                mediaDataError={interactionsError}
                onRetryMediaData={() => void loadCurrentPhotoInteractions()}
                onReactToPhoto={async (type) => {
                  if (currentMediaId) await handleReactToMediaId(currentMediaId, type)
                }}
                onSubmitPhotoComment={handleSubmitPhotoComment}
                onDeletePhotoComment={handleDeletePhotoComment}
                onLoadMorePhotoComments={handleLoadMorePhotoComments}
                isLoadingMoreComments={isLoadingMoreComments}
                onTogglePostReaction={handleToggleWholePostReaction}
                onSharePhoto={() => void handleSharePhoto(currentMediaUrl)}
                onSharePost={onSharePost}
                onOpenProfile={onOpenProfile}
                onPostCommentCountChange={(totalCount) => {
                  setLocalPost((prev) => (prev ? { ...prev, commentsCount: totalCount } : prev))
                }}
                onCloseViewer={requestClose}
                onNavigateHref={closeForNavigation}
                t={t}
              />
            </div>
          </div>
        </div>
      )}

      {activePost && reportMediaId !== null && (
        <PostMediaReportModal
          isOpen
          postId={activePost.id}
          mediaId={reportMediaId}
          isVideo={isTimelineVideo(
            images.find((u) => extractTimelineMediaId(u) === reportMediaId) || '',
          )}
          onClose={() => setReportMediaId(null)}
          onReported={(msg) => notify(msg, 'info')}
          onError={(msg) => notify(msg, 'error')}
          t={t}
        />
      )}
    </div>
  )
}
