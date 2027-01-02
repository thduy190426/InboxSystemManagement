import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { StoryHighlightSummary, UserStoryGroup } from '../../types'
import { storyApi } from '../../services/api/storyApi'
import { getRealtimeSocket } from '../../services/realtime/realtime'
import { getStoredAuthSession } from '../../services/storage/authStorage'
import type { StoryStudioMetadata } from '../../components/story/StoryStudioEditor'
import { STORY_FILTERS } from '../../components/story/StoryFilterSelector'

export function parseStoryMetadata(textContent?: string | null): StoryStudioMetadata | null {
  if (!textContent) return null
  const trimmed = textContent.trim()
  if (!trimmed.startsWith('{')) return null
  try {
    const data = JSON.parse(trimmed)
    if (data && data.version === 2) return data
  } catch {
    return null
  }
  return null
}

type UseStoryPlaybackParams = {
  initialGroup: UserStoryGroup
  allGroups: UserStoryGroup[]
  onClose: () => void
  onReply?: (userId: string | number, text: string, storyId?: string) => void
  onStoryDeleted?: (storyId: string) => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
  isClosing?: boolean
}

export function useStoryPlayback({
  initialGroup,
  allGroups,
  onClose,
  onReply,
  onStoryDeleted,
  pushToast,
  isClosing,
}: UseStoryPlaybackParams) {
  const currentUser = getStoredAuthSession()?.user
  const { t, i18n } = useTranslation('story')

  const [currentGroupIndex, setCurrentGroupIndex] = useState(() => {
    const idx = allGroups.findIndex((g) => String(g.user_id) === String(initialGroup.user_id))
    return idx >= 0 ? idx : 0
  })
  const [currentItemIndex, setCurrentItemIndex] = useState(0)
  const [progress, setProgress] = useState(0)
  const [isPaused, setIsPaused] = useState(false)
  const [isPointerHolding, setIsPointerHolding] = useState(false)
  const [isMediaBuffering, setIsMediaBuffering] = useState(true)
  const [mediaError, setMediaError] = useState(false)
  const [mediaDurationMs, setMediaDurationMs] = useState(5000)
  const [replyText, setReplyText] = useState('')
  const [showReactions, setShowReactions] = useState(false)
  const [reactions, setReactions] = useState<Record<string, string | null>>({})
  const [liveViewsMap, setLiveViewsMap] = useState<Record<string, number>>({})
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const [mounted, setMounted] = useState(false)

  const [showHighlightPicker, setShowHighlightPicker] = useState(false)
  const [myHighlights, setMyHighlights] = useState<StoryHighlightSummary[]>([])
  const [loadingHighlights, setLoadingHighlights] = useState(false)
  const [addingHighlightId, setAddingHighlightId] = useState<string | null>(null)

  const imgRef = useRef<HTMLImageElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const activeProgressFillRef = useRef<HTMLDivElement>(null)
  const audioMusicRef = useRef<HTMLAudioElement | null>(null)
  const progressStartTimeRef = useRef<number>(performance.now())
  const elapsedBeforePauseRef = useRef<number>(0)
  const animationFrameRef = useRef<number | null>(null)
  const completionTimeoutRef = useRef<number | null>(null)
  const viewRecordedRef = useRef<Record<string, boolean>>({})
  const pointerDownRef = useRef<{ time: number; x: number; y: number } | null>(null)
  const suppressClickRef = useRef(false)
  const handleNextRef = useRef<() => void>(() => {})
  const onCloseRef = useRef<() => void>(onClose)
  onCloseRef.current = onClose

  const safeGroupIndex = Math.min(currentGroupIndex, Math.max(0, allGroups.length - 1))
  const currentGroup = allGroups[safeGroupIndex]
  const safeItemIndex = currentGroup
    ? Math.min(currentItemIndex, Math.max(0, currentGroup.items.length - 1))
    : 0
  const currentItem = currentGroup?.items[safeItemIndex]
  const isAuthor = Boolean(
    currentUser?.id &&
      (String(currentUser.id) === String(currentGroup?.user_id ?? '') ||
        (currentItem?.user_id && String(currentUser.id) === String(currentItem.user_id))),
  )
  const isExpired = currentItem?.expires_at
    ? new Date(currentItem.expires_at).getTime() <= Date.now()
    : false

  const currentReaction = currentItem
    ? (reactions[currentItem.id] !== undefined ? reactions[currentItem.id] : (currentItem.my_reaction ?? null))
    : null
  const displayViewsCount = currentItem
    ? (liveViewsMap[currentItem.id] ?? currentItem.views_count ?? 0)
    : 0

  const storyMetadata = parseStoryMetadata(currentItem?.text_content)
  const currentFilterClass = storyMetadata?.filter
    ? STORY_FILTERS.find((f) => f.id === storyMetadata.filter)?.className || 'story-filter-normal'
    : 'story-filter-normal'

  useEffect(() => {
    if (isClosing) return
    if (allGroups.length === 0) {
      onCloseRef.current()
      return
    }
    if (currentGroupIndex >= allGroups.length) {
      setCurrentGroupIndex(allGroups.length - 1)
      setCurrentItemIndex(0)
      return
    }
    const grp = allGroups[currentGroupIndex]
    if (!grp || grp.items.length === 0) {
      onCloseRef.current()
      return
    }
    if (currentItemIndex >= grp.items.length) {
      setCurrentItemIndex(grp.items.length - 1)
    }
  }, [allGroups, currentGroupIndex, currentItemIndex, isClosing])

  useEffect(() => {
    setMounted(true)
    return () => {
      setMounted(false)
      if (audioMusicRef.current) {
        audioMusicRef.current.pause()
        audioMusicRef.current.src = ''
      }
    }
  }, [])

  useEffect(() => {
    if (!currentItem) return
    setProgress(0)
    elapsedBeforePauseRef.current = 0
    progressStartTimeRef.current = performance.now()
    if (activeProgressFillRef.current) {
      activeProgressFillRef.current.style.transform = 'scaleX(0)'
    }
    setMediaError(false)
    setShowReactions(false)
    setShowHighlightPicker(false)

    if (currentItem.media_type === 'video') {
      const videoEl = videoRef.current
      const alreadyReady = Boolean(videoEl && videoEl.readyState >= 3)
      setIsMediaBuffering(!alreadyReady)
      const dur = videoEl && Number.isFinite(videoEl.duration) && videoEl.duration > 0
        ? videoEl.duration * 1000
        : 15000
      setMediaDurationMs(dur)
    } else {
      const imgEl = imgRef.current
      const alreadyLoaded = Boolean(imgEl && imgEl.complete && imgEl.naturalWidth > 0)
      setIsMediaBuffering(!alreadyLoaded)
      setMediaDurationMs(5000)
    }
  }, [currentItem?.id, currentItem?.media_type])

  useEffect(() => {
    const socket = getRealtimeSocket()
    if (!socket) return

    const handleViewed = (payload: { storyId?: string; views_count?: number }) => {
      if (!payload?.storyId) return
      setLiveViewsMap((prev) => ({
        ...prev,
        [payload.storyId!]:
          typeof payload.views_count === 'number'
            ? payload.views_count
            : (prev[payload.storyId!] ?? 0) + 1,
      }))
    }

    socket.on('story:viewed', handleViewed)
    return () => {
      socket.off('story:viewed', handleViewed)
    }
  }, [])

  const musicStartTime =
    typeof storyMetadata?.music?.startTime === 'number' && storyMetadata.music.startTime >= 0
      ? storyMetadata.music.startTime
      : 0
  const musicClipDuration =
    typeof storyMetadata?.music?.duration === 'number' && storyMetadata.music.duration > 0
      ? storyMetadata.music.duration
      : 0
  const musicEndTime = musicClipDuration > 0 ? musicStartTime + musicClipDuration : 0

  useEffect(() => {
    const musicUrl = storyMetadata?.music?.url

    if (!musicUrl) {
      if (audioMusicRef.current) {
        audioMusicRef.current.pause()
        audioMusicRef.current.src = ''
      }
      return
    }

    if (!audioMusicRef.current) {
      audioMusicRef.current = new Audio()
    }

    const audio = audioMusicRef.current
    audio.src = musicUrl
    audio.loop = musicEndTime <= 0
    audio.muted = isMuted

    const seekToSegmentStart = () => {
      if (musicStartTime <= 0) return
      if (Number.isFinite(audio.duration) && audio.duration > musicStartTime) {
        try {
          audio.currentTime = musicStartTime
        } catch {
          // Ignore seek errors before ready
        }
      }
    }

    const handleLoadedMetadata = () => {
      seekToSegmentStart()
    }

    const handleTimeUpdate = () => {
      if (musicEndTime > 0 && audio.currentTime >= musicEndTime - 0.08) {
        try {
          audio.currentTime = musicStartTime
        } catch {
          // Ignore seek error
        }
      }
    }

    const handleEnded = () => {
      if (musicEndTime > 0) {
        try {
          audio.currentTime = musicStartTime
          if (!audio.paused) {
            audio.play().catch(() => {})
          }
        } catch {
          // Ignore seek error
        }
      }
    }

    audio.addEventListener('loadedmetadata', handleLoadedMetadata)
    audio.addEventListener('timeupdate', handleTimeUpdate)
    audio.addEventListener('ended', handleEnded)

    if (audio.readyState >= 1) {
      seekToSegmentStart()
    }

    return () => {
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata)
      audio.removeEventListener('timeupdate', handleTimeUpdate)
      audio.removeEventListener('ended', handleEnded)
      audio.pause()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentItem?.id, storyMetadata?.music?.url, musicStartTime, musicEndTime])

  useEffect(() => {
    if (audioMusicRef.current) {
      audioMusicRef.current.muted = isMuted
    }
  }, [isMuted])

  useEffect(() => {
    const audio = audioMusicRef.current
    if (!audio || !storyMetadata?.music?.url) return
    if (isClosing || isPaused || isDrawerOpen || showHighlightPicker || isMediaBuffering || mediaError) {
      audio.pause()
    } else {
      if (
        musicStartTime > 0 &&
        (audio.currentTime < musicStartTime - 0.1 || (musicEndTime > 0 && audio.currentTime >= musicEndTime - 0.08))
      ) {
        try {
          if (Number.isFinite(audio.duration) && audio.duration > musicStartTime) {
            audio.currentTime = musicStartTime
          }
        } catch {
          // Ignore if metadata not loaded yet
        }
      }
      audio.play().catch((err: unknown) => {
        const name = (err as { name?: string })?.name
        if (name !== 'AbortError') {
          console.warn('Story music playback error:', err)
        }
      })
    }
  }, [isClosing, isPaused, isDrawerOpen, showHighlightPicker, isMediaBuffering, mediaError, storyMetadata?.music?.url, musicStartTime, musicEndTime])

  useEffect(() => {
    if (!currentGroup) return
    let nextItem = currentGroup.items[safeItemIndex + 1]
    if (!nextItem && safeGroupIndex < allGroups.length - 1) {
      nextItem = allGroups[safeGroupIndex + 1]?.items[0]
    }
    if (nextItem?.media_url && nextItem.media_type === 'image') {
      const img = new Image()
      img.src = nextItem.media_url
    }
  }, [safeGroupIndex, safeItemIndex, currentGroup, allGroups])

  useEffect(() => {
    if (!currentItem || isAuthor || isExpired || viewRecordedRef.current[currentItem.id]) return

    const timer = window.setTimeout(() => {
      viewRecordedRef.current[currentItem.id] = true
      storyApi.recordView(currentItem.id).catch((err) => {
        console.warn('Failed to record story view:', err)
      })
    }, 800)

    return () => window.clearTimeout(timer)
  }, [currentItem?.id, isAuthor, isExpired])

  const handleNext = useCallback(() => {
    if (!currentGroup || isClosing) return
    if (safeItemIndex < currentGroup.items.length - 1) {
      setCurrentItemIndex(safeItemIndex + 1)
      setProgress(0)
      elapsedBeforePauseRef.current = 0
    } else if (safeGroupIndex < allGroups.length - 1) {
      setCurrentGroupIndex(safeGroupIndex + 1)
      setCurrentItemIndex(0)
      setProgress(0)
      elapsedBeforePauseRef.current = 0
    } else {
      onCloseRef.current()
    }
  }, [safeItemIndex, currentGroup, safeGroupIndex, allGroups.length, isClosing])

  handleNextRef.current = handleNext

  const handlePrev = useCallback(() => {
    if (safeItemIndex > 0) {
      setCurrentItemIndex(safeItemIndex - 1)
      setProgress(0)
      elapsedBeforePauseRef.current = 0
    } else if (safeGroupIndex > 0) {
      const prevGroup = allGroups[safeGroupIndex - 1]
      setCurrentGroupIndex(safeGroupIndex - 1)
      setCurrentItemIndex(Math.max(0, prevGroup.items.length - 1))
      setProgress(0)
      elapsedBeforePauseRef.current = 0
    }
  }, [safeItemIndex, safeGroupIndex, allGroups])

  const handleNextGroup = useCallback(() => {
    if (safeGroupIndex < allGroups.length - 1) {
      setCurrentGroupIndex(safeGroupIndex + 1)
      setCurrentItemIndex(0)
      setProgress(0)
      elapsedBeforePauseRef.current = 0
    } else {
      onCloseRef.current()
    }
  }, [safeGroupIndex, allGroups.length])

  const handlePrevGroup = useCallback(() => {
    if (safeGroupIndex > 0) {
      setCurrentGroupIndex(safeGroupIndex - 1)
      setCurrentItemIndex(0)
      setProgress(0)
      elapsedBeforePauseRef.current = 0
    }
  }, [safeGroupIndex])

  const effectivePaused = Boolean(
    isClosing || isPaused || isDrawerOpen || showHighlightPicker || showDeleteConfirm || isMediaBuffering || mediaError,
  )
  const currentItemId = currentItem?.id
  const currentMediaType = currentItem?.media_type

  useEffect(() => {
    if (!currentItemId || effectivePaused) {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current)
        animationFrameRef.current = null
      }
      if (completionTimeoutRef.current) {
        window.clearTimeout(completionTimeoutRef.current)
        completionTimeoutRef.current = null
      }
      const duration = Math.max(1000, mediaDurationMs)
      const pausedRatio = Math.min(1, Math.max(0, elapsedBeforePauseRef.current / duration))
      setProgress(pausedRatio * 100)
      if (activeProgressFillRef.current) {
        activeProgressFillRef.current.style.transform = `scaleX(${pausedRatio})`
      }
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause()
      }
      return
    }

    if (videoRef.current && videoRef.current.paused) {
      videoRef.current.play().catch(() => {})
    }

    const duration = Math.max(1000, mediaDurationMs)
    const remainingMs = Math.max(50, duration - elapsedBeforePauseRef.current)
    progressStartTimeRef.current = performance.now() - elapsedBeforePauseRef.current
    let completed = false

    const finishItem = () => {
      if (completed) return
      completed = true
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current)
        animationFrameRef.current = null
      }
      if (completionTimeoutRef.current) {
        window.clearTimeout(completionTimeoutRef.current)
        completionTimeoutRef.current = null
      }
      elapsedBeforePauseRef.current = duration
      if (activeProgressFillRef.current) {
        activeProgressFillRef.current.style.transform = 'scaleX(1)'
      }
      setProgress(100)
      handleNextRef.current()
    }

    if (currentMediaType !== 'video') {
      completionTimeoutRef.current = window.setTimeout(finishItem, remainingMs)
    }

    const tick = () => {
      if (completed) return

      if (
        currentMediaType === 'video' &&
        videoRef.current &&
        Number.isFinite(videoRef.current.duration) &&
        videoRef.current.duration > 0
      ) {
        const videoRatio = Math.min(1, Math.max(0, videoRef.current.currentTime / videoRef.current.duration))
        elapsedBeforePauseRef.current = videoRef.current.currentTime * 1000
        if (activeProgressFillRef.current) {
          activeProgressFillRef.current.style.transform = `scaleX(${videoRatio})`
        }
        if (videoRatio >= 1 || videoRef.current.ended) {
          finishItem()
        } else {
          animationFrameRef.current = requestAnimationFrame(tick)
        }
        return
      }

      const elapsed = performance.now() - progressStartTimeRef.current
      elapsedBeforePauseRef.current = elapsed

      if (elapsed >= duration) {
        finishItem()
      } else {
        const ratio = Math.min(1, Math.max(0, elapsed / duration))
        if (activeProgressFillRef.current) {
          activeProgressFillRef.current.style.transform = `scaleX(${ratio})`
        }
        animationFrameRef.current = requestAnimationFrame(tick)
      }
    }

    animationFrameRef.current = requestAnimationFrame(tick)

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current)
        animationFrameRef.current = null
      }
      if (completionTimeoutRef.current) {
        window.clearTimeout(completionTimeoutRef.current)
        completionTimeoutRef.current = null
      }
    }
  }, [currentItemId, currentMediaType, effectivePaused, mediaDurationMs])

  useEffect(() => {
    if (!isPointerHolding) return
    const releaseHold = () => {
      setIsPointerHolding(false)
      setIsPaused(false)
    }
    window.addEventListener('pointerup', releaseHold)
    window.addEventListener('pointercancel', releaseHold)
    window.addEventListener('blur', releaseHold)
    return () => {
      window.removeEventListener('pointerup', releaseHold)
      window.removeEventListener('pointercancel', releaseHold)
      window.removeEventListener('blur', releaseHold)
    }
  }, [isPointerHolding])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return
      if (isDrawerOpen) return
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return

      if (e.key === 'ArrowRight') {
        handleNext()
      } else if (e.key === 'ArrowLeft') {
        handlePrev()
      } else if (e.key === ' ') {
        e.preventDefault()
        setIsPaused((prev) => !prev)
      } else if (e.key === 'Escape') {
        if (document.querySelector('.story-delete-confirm-modal, .profile-modal-backdrop, .confirm-dialog-backdrop')) {
          return
        }
        e.preventDefault()
        if (showHighlightPicker) {
          setShowHighlightPicker(false)
        } else {
          onClose()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleNext, handlePrev, isDrawerOpen, showHighlightPicker, onClose])

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input, a, .story-poll-widget, .story-slider-widget')) {
      return
    }
    pointerDownRef.current = { time: Date.now(), x: e.clientX, y: e.clientY }
    suppressClickRef.current = false
    setIsPointerHolding(true)
    setIsPaused(true)
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsPointerHolding(false)
    setIsPaused(false)
    const down = pointerDownRef.current
    pointerDownRef.current = null
    if (!down) return

    const elapsed = Date.now() - down.time
    const dx = e.clientX - down.x
    const dy = e.clientY - down.y

    if (dy > 80 && Math.abs(dy) > Math.abs(dx) * 1.4) {
      suppressClickRef.current = true
      onClose()
      return
    }

    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      suppressClickRef.current = true
      if (dx < 0) handleNextGroup()
      else handlePrevGroup()
      return
    }

    if (elapsed > 180) {
      suppressClickRef.current = true
    }
  }

  const handlePointerCancel = () => {
    setIsPointerHolding(false)
    setIsPaused(false)
    pointerDownRef.current = null
    suppressClickRef.current = true
  }

  const handleMediaAreaClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input, a, .story-poll-widget, .story-slider-widget')) {
      return
    }
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const clickX = e.clientX - rect.left
    if (clickX < rect.width * 0.35) {
      handlePrev()
    } else {
      handleNext()
    }
  }

  const handleReact = async (emoji: string) => {
    if (!currentItem || isExpired) return
    const previousReaction = currentReaction
    const isRemoving = previousReaction === emoji
    const nextEmoji = isRemoving ? null : emoji

    setReactions((prev) => ({ ...prev, [currentItem.id]: nextEmoji }))
    setShowReactions(false)

    try {
      await storyApi.reactToStory(currentItem.id, emoji)
      if (pushToast) {
        pushToast(isRemoving ? t('removeReactSuccess') : t('reactSent', { emoji }), 'info')
      }

      if (!previousReaction && !isRemoving && !isAuthor) {
        storyApi.replyToStory(currentItem.id, '', emoji).catch((err) => {
          console.warn('Failed to bridge reaction to chat:', err)
        })
      }
    } catch (err: any) {
      console.error('Failed to react:', err)
      setReactions((prev) => ({ ...prev, [currentItem.id]: previousReaction }))
      if (pushToast) {
        pushToast(err?.message || t('reactError', { defaultValue: 'Không thể gửi cảm xúc' }), 'error')
      }
    }
  }

  const handleSendReply = async () => {
    if (!currentItem || !replyText.trim()) return
    const textToSend = replyText.trim()
    setReplyText('')

    try {
      if (onReply) {
        onReply(currentGroup.user_id, textToSend, currentItem.id)
      }
      await storyApi.replyToStory(currentItem.id, textToSend)
      if (pushToast) pushToast(t('replySent'), 'info')
    } catch (err: any) {
      console.error('Failed to send reply:', err)
      if (pushToast) pushToast(err?.message || t('replyError'), 'error')
    }
  }

  const handleDeleteStory = async () => {
    if (!currentItem) return
    const deletedId = currentItem.id
    const wasLastInGroup = currentGroup.items.length <= 1
    setIsDeleting(true)
    try {
      await storyApi.deleteStory(deletedId)
      window.dispatchEvent(new CustomEvent('story:refresh'))
      if (pushToast) pushToast(t('deleteStorySuccess'), 'info')
      setIsDrawerOpen(false)
      setShowDeleteConfirm(false)
      if (onStoryDeleted) onStoryDeleted(deletedId)
      if (wasLastInGroup) {
        onClose()
      } else {
        setProgress(0)
        elapsedBeforePauseRef.current = 0
      }
    } catch (err: any) {
      console.error('Failed to delete story:', err)
      if (pushToast) pushToast(err?.message || t('deleteStoryError'), 'error')
    } finally {
      setIsDeleting(false)
    }
  }

  const handleOpenHighlightPicker = async () => {
    if (showHighlightPicker) {
      setShowHighlightPicker(false)
      return
    }
    setShowHighlightPicker(true)
    setLoadingHighlights(true)
    try {
      const res = await storyApi.getHighlights()
      if (res.success && Array.isArray(res.data)) {
        setMyHighlights(res.data)
      }
    } catch (err) {
      console.warn('Failed to load highlights for picker:', err)
    } finally {
      setLoadingHighlights(false)
    }
  }

  const handleAddCurrentToHighlight = async (highlightId: string) => {
    if (!currentItem || addingHighlightId) return
    setAddingHighlightId(highlightId)
    try {
      const res = await storyApi.addStoryToHighlight(highlightId, currentItem.id)
      if (pushToast) {
        pushToast(
          res.added
            ? t('addedToHighlight', { defaultValue: 'Đã thêm vào Tin nổi bật' })
            : t('alreadyInHighlight', { defaultValue: 'Story này đã có trong Tin nổi bật đó' }),
          'info',
        )
      }
      setShowHighlightPicker(false)
    } catch (err: any) {
      if (pushToast) {
        pushToast(
          err?.message || t('addToHighlightError', { defaultValue: 'Không thể thêm vào Tin nổi bật' }),
          'error',
        )
      }
    } finally {
      setAddingHighlightId(null)
    }
  }

  return {
    t,
    i18n,
    mounted,
    safeGroupIndex,
    currentGroup,
    safeItemIndex,
    currentItem,
    isAuthor,
    isExpired,
    currentReaction,
    displayViewsCount,
    storyMetadata,
    currentFilterClass,
    progress,
    isPaused,
    setIsPaused,
    isMediaBuffering,
    setIsMediaBuffering,
    mediaError,
    setMediaError,
    setMediaDurationMs,
    replyText,
    setReplyText,
    showReactions,
    setShowReactions,
    isDrawerOpen,
    setIsDrawerOpen,
    showDeleteConfirm,
    setShowDeleteConfirm,
    isDeleting,
    isMuted,
    setIsMuted,
    showHighlightPicker,
    setShowHighlightPicker,
    myHighlights,
    loadingHighlights,
    addingHighlightId,
    imgRef,
    videoRef,
    activeProgressFillRef,
    handleNext,
    handlePrev,
    handlePointerDown,
    handlePointerUp,
    handlePointerCancel,
    handleMediaAreaClick,
    handleReact,
    handleSendReply,
    handleDeleteStory,
    handleOpenHighlightPicker,
    handleAddCurrentToHighlight,
  }
}
