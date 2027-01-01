import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Loader2, ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { isTimelineVideo, type TimelineMediaErrorCode } from '../../services/api/timelineMediaClient'
import { getCachedTimelineMediaSrc, useTimelineMediaBlob } from './useTimelineMediaBlob'
import {
  getVideoPlaybackState,
  markVideoPlaybackCompleted,
  notifyAutoPlayVideoCompleted,
  registerAutoPlayVideo,
  saveVideoPlaybackProgress,
  unregisterAutoPlayVideo,
  updateAutoPlayVideoRatio,
} from './timelineVideoPlaybackStore'

// Shared module-level observers avoid allocating 1-2 native IntersectionObservers per timeline media card.
const visibilityCallbacks = new WeakMap<Element, () => void>()
let sharedVisibilityObserver: IntersectionObserver | null = null

function observeTimelineVisibility(el: Element, onVisible: () => void): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    onVisible()
    return () => undefined
  }
  if (!sharedVisibilityObserver) {
    sharedVisibilityObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const cb = visibilityCallbacks.get(entry.target)
          if (cb) {
            visibilityCallbacks.delete(entry.target)
            sharedVisibilityObserver?.unobserve(entry.target)
            cb()
          }
        }
      },
      { rootMargin: '200px' },
    )
  }
  visibilityCallbacks.set(el, onVisible)
  sharedVisibilityObserver.observe(el)
  return () => {
    visibilityCallbacks.delete(el)
    sharedVisibilityObserver?.unobserve(el)
  }
}

const autoPlayCallbacks = new WeakMap<Element, (ratio: number) => void>()
let sharedAutoPlayObserver: IntersectionObserver | null = null

function observeAutoPlayRatio(el: Element, onRatio: (ratio: number) => void): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => undefined
  if (!sharedAutoPlayObserver) {
    sharedAutoPlayObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const cb = autoPlayCallbacks.get(entry.target)
          if (cb) cb(entry.isIntersecting ? entry.intersectionRatio : 0)
        }
      },
      {
        threshold: [0, 0.25, 0.35, 0.55, 0.75, 1],
        rootMargin: '0px',
      },
    )
  }
  autoPlayCallbacks.set(el, onRatio)
  sharedAutoPlayObserver.observe(el)
  return () => {
    autoPlayCallbacks.delete(el)
    sharedAutoPlayObserver?.unobserve(el)
  }
}

export function resolveTimelineMediaErrorText(
  t: TFunction<'profile'>,
  errorCode?: TimelineMediaErrorCode,
  fallbackMessage?: string,
): string {
  switch (errorCode) {
    case 'TIMELINE_MEDIA_ROLLOUT_BLOCKED':
      return t('mediaErrors.rolloutBlocked', {
        defaultValue:
          'Media cũ chưa được xác minh thu hồi quyền truy cập công khai. Tạm chặn hiển thị; không thay đổi hoặc xóa tệp gốc.',
      })
    case 'TIMELINE_MEDIA_BLOCKED_URL':
      return t('mediaErrors.blockedUrl', {
        defaultValue: 'Media cũ bị chặn; cần tải lại bài viết và xác minh quyền truy cập.',
      })
    case 'TIMELINE_MEDIA_SESSION_CHANGED':
      return t('mediaErrors.sessionChanged', {
        defaultValue: 'Phiên truy cập media đã thay đổi.',
      })
    case 'TIMELINE_MEDIA_TOO_LARGE':
      return t('mediaErrors.tooLarge', {
        defaultValue: 'Media vượt quá dung lượng cho phép.',
      })
    case 'TIMELINE_MEDIA_INVALID_TYPE':
      return t('mediaErrors.invalidType', {
        defaultValue: 'Nội dung media không hợp lệ.',
      })
    case 'TIMELINE_MEDIA_LOAD_FAILED':
    default:
      return t('mediaErrors.loadFailed', {
        defaultValue: fallbackMessage || 'Không thể tải media bài viết',
      })
  }
}

export function TimelineProtectedMedia({
  mediaUrl,
  style,
  autoPlayInView = false,
}: {
  mediaUrl: string
  style?: CSSProperties
  autoPlayInView?: boolean
}) {
  const { t } = useTranslation('profile')
  const ref = useRef<HTMLSpanElement>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const progressTrackRef = useRef<HTMLSpanElement | null>(null)
  const progressFillRef = useRef<HTMLSpanElement | null>(null)
  const pendingSeekRef = useRef<number | null>(null)
  const instanceId = useId()
  const isVideo = isTimelineVideo(mediaUrl)
  const shouldAutoPlay = autoPlayInView && isVideo

  const [visible, setVisible] = useState(() => Boolean(getCachedTimelineMediaSrc(mediaUrl)))
  const [isCompleted, setIsCompleted] = useState(() => getVideoPlaybackState(mediaUrl).ended)
  const result = useTimelineMediaBlob(mediaUrl, visible)

  const updateProgressBarDom = useCallback((ratio: number) => {
    const clamped = Math.max(0, Math.min(1, ratio))
    if (progressTrackRef.current) {
      progressTrackRef.current.style.opacity = clamped > 0 ? '1' : '0'
    }
    if (progressFillRef.current) {
      progressFillRef.current.style.width = `${Math.round(clamped * 100)}%`
    }
  }, [])

  const saveCurrentVideoProgress = useCallback(() => {
    const el = videoRef.current
    if (!el || !shouldAutoPlay) return
    if (el.ended) {
      markVideoPlaybackCompleted(mediaUrl)
      setIsCompleted(true)
      updateProgressBarDom(1)
      return
    }
    if (el.currentTime > 0) {
      const saved = saveVideoPlaybackProgress(mediaUrl, el.currentTime, el.duration)
      if (saved.ended) {
        setIsCompleted(true)
        updateProgressBarDom(1)
      } else if (Number.isFinite(el.duration) && el.duration > 0) {
        updateProgressBarDom(saved.currentTime / el.duration)
      }
    }
  }, [mediaUrl, shouldAutoPlay, updateProgressBarDom])

  useEffect(() => {
    if (visible) return
    const target = ref.current
    if (!target) {
      setVisible(true)
      return
    }
    return observeTimelineVisibility(target, () => setVisible(true))
  }, [visible])

  useEffect(() => {
    if (!shouldAutoPlay || !result?.src) return
    const targetEl = ref.current
    if (!targetEl) return

    const restoreSavedTime = (el: HTMLVideoElement) => {
      const saved = getVideoPlaybackState(mediaUrl)
      if (saved.ended) {
        setIsCompleted(true)
        updateProgressBarDom(1)
        return false
      }
      if (saved.currentTime > 0) {
        if (el.readyState >= 1) {
          const maxTime = Number.isFinite(el.duration) && el.duration > 0 ? Math.max(0, el.duration - 0.1) : saved.currentTime
          if (Math.abs(el.currentTime - Math.min(saved.currentTime, maxTime)) > 0.25) {
            el.currentTime = Math.min(saved.currentTime, maxTime)
          }
          pendingSeekRef.current = null
        } else {
          pendingSeekRef.current = saved.currentTime
        }
      }
      return true
    }

    registerAutoPlayVideo(instanceId, {
      canAutoPlay: () => {
        const el = videoRef.current
        if (!el) return false
        const saved = getVideoPlaybackState(mediaUrl)
        return !saved.ended && !el.ended
      },
      play: () => {
        const el = videoRef.current
        if (!el) return
        if (!restoreSavedTime(el)) return
        const playPromise = el.play()
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => undefined)
        }
      },
      pause: () => {
        const el = videoRef.current
        if (!el) return
        saveCurrentVideoProgress()
        if (!el.paused) {
          el.pause()
        }
      },
    })

    const stopObservingAutoPlay = observeAutoPlayRatio(targetEl, (ratio) => {
      updateAutoPlayVideoRatio(instanceId, ratio)
    })

    const handleVisibilityChange = () => {
      if (document.hidden) {
        saveCurrentVideoProgress()
        videoRef.current?.pause()
        updateAutoPlayVideoRatio(instanceId, 0)
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      stopObservingAutoPlay()
      saveCurrentVideoProgress()
      videoRef.current?.pause()
      unregisterAutoPlayVideo(instanceId)
    }
  }, [instanceId, mediaUrl, result?.src, saveCurrentVideoProgress, shouldAutoPlay])

  const handleLoadedMetadata = () => {
    const el = videoRef.current
    if (!el || !shouldAutoPlay) return
    const pending = pendingSeekRef.current
    if (pending !== null && pending > 0) {
      const maxTime = Number.isFinite(el.duration) && el.duration > 0 ? Math.max(0, el.duration - 0.1) : pending
      el.currentTime = Math.min(pending, maxTime)
      pendingSeekRef.current = null
      if (Number.isFinite(el.duration) && el.duration > 0) {
        updateProgressBarDom(el.currentTime / el.duration)
      }
    } else {
      const saved = getVideoPlaybackState(mediaUrl)
      if (!saved.ended && saved.currentTime > 0 && Number.isFinite(el.duration) && el.duration > 0) {
        updateProgressBarDom(saved.currentTime / el.duration)
      }
    }
  }

  const handleTimeUpdate = () => {
    const el = videoRef.current
    if (!el || !shouldAutoPlay || el.ended) return
    if (el.currentTime > 0) {
      saveVideoPlaybackProgress(mediaUrl, el.currentTime, el.duration)
      if (Number.isFinite(el.duration) && el.duration > 0) {
        updateProgressBarDom(el.currentTime / el.duration)
      }
    }
  }

  const handleEnded = () => {
    if (!shouldAutoPlay) return
    markVideoPlaybackCompleted(mediaUrl)
    setIsCompleted(true)
    updateProgressBarDom(1)
    notifyAutoPlayVideoCompleted(instanceId)
  }

  if (result?.src) {
    return (
      <span ref={ref} style={{ position: 'relative', display: 'block', width: '100%', height: '100%' }}>
        {isVideo ? (
          <>
            <video
              ref={videoRef}
              muted
              playsInline
              preload="metadata"
              src={result.src}
              style={style}
              onLoadedMetadata={handleLoadedMetadata}
              onTimeUpdate={handleTimeUpdate}
              onEnded={handleEnded}
            />
            {shouldAutoPlay && !isCompleted ? (
              <span
                ref={progressTrackRef}
                className="timeline-video-progress-track"
                style={{ opacity: 0 }}
                aria-hidden="true"
              >
                <span
                  ref={progressFillRef}
                  className="timeline-video-progress-fill"
                  style={{ width: '0%' }}
                />
              </span>
            ) : null}
          </>
        ) : (
          <img alt="" decoding="async" loading="lazy" src={result.src} style={style} />
        )}
      </span>
    )
  }

  const hasError = Boolean(result?.error || result?.errorCode)

  return (
    <span ref={ref} className={`timeline-media-status-box${hasError ? ' is-error' : ''}`} role="status">
      {hasError ? (
        <ShieldAlert size={20} className="timeline-media-status-icon" aria-hidden="true" />
      ) : (
        <Loader2 size={20} className="animate-spin timeline-media-status-icon" aria-hidden="true" />
      )}
      <span className="timeline-media-status-text">
        {hasError
          ? resolveTimelineMediaErrorText(t, result?.errorCode, result?.error)
          : t('loadingMedia', { defaultValue: 'Đang tải media' })}
      </span>
    </span>
  )
}
