import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react'
import type { TFunction } from 'i18next'
import {
  clampSeekTime,
  formatVideoTime,
  resolveSafeVideoDuration,
} from '../../utils/videoPlayer'
import {
  getVideoPlaybackState,
  markVideoPlaybackCompleted,
  resetVideoPlaybackState,
  saveVideoPlaybackProgress,
} from './timelineVideoPlaybackStore'

const VOLUME_STORAGE_KEY = 'pmv_video_volume'
const MUTED_STORAGE_KEY = 'pmv_video_muted'
const SKIP_SECONDS = 5
const CONTROLS_HIDE_MS = 2500

function readStoredVolume(): number {
  try {
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY)
    const parsed = raw === null ? NaN : Number(raw)
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) return parsed
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
  return 0.85
}

function readStoredMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTED_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function persistAudioPref(volume: number, muted: boolean): void {
  try {
    window.localStorage.setItem(VOLUME_STORAGE_KEY, String(volume))
    window.localStorage.setItem(MUTED_STORAGE_KEY, muted ? '1' : '0')
  } catch {
    // Ignore storage errors.
  }
}

type FeedbackState = {
  id: number
  kind: 'play' | 'pause' | 'back' | 'forward'
}

type PostVideoPlayerProps = {
  src: string
  mediaKey: string
  externalVideoRef?: MutableRefObject<HTMLVideoElement | null>
  allowArrowSeek: boolean
  t: TFunction<'profile'>
}

export function PostVideoPlayer({
  src,
  mediaKey,
  externalVideoRef,
  allowArrowSeek,
  t,
}: PostVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const hideTimerRef = useRef<number | null>(null)
  const feedbackTimerRef = useRef<number | null>(null)
  const lastNonZeroVolumeRef = useRef<number>(Math.max(0.2, readStoredVolume() || 0.85))
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null)
  const didProbeDurationRef = useRef(false)
  const isScrubbingRef = useRef(false)

  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [bufferedEnd, setBufferedEnd] = useState(0)
  const [volume, setVolume] = useState<number>(() => readStoredVolume())
  const [isMuted, setIsMuted] = useState<boolean>(() => readStoredMuted())
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [isHoveringControls, setIsHoveringControls] = useState(false)
  const [hoverTime, setHoverTime] = useState<{ ratio: number; seconds: number } | null>(null)
  const [feedback, setFeedback] = useState<FeedbackState | null>(null)
  const [scrubRatio, setScrubRatio] = useState<number | null>(null)

  const assignVideoRef = useCallback(
    (node: HTMLVideoElement | null) => {
      videoRef.current = node
      if (externalVideoRef) externalVideoRef.current = node
    },
    [externalVideoRef],
  )

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
  }, [])

  const scheduleHideControls = useCallback(() => {
    clearHideTimer()
    if (!isPlaying || isHoveringControls || isScrubbingRef.current) return
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null
      setControlsVisible(false)
    }, CONTROLS_HIDE_MS)
  }, [clearHideTimer, isHoveringControls, isPlaying])

  const revealControls = useCallback(() => {
    setControlsVisible(true)
    scheduleHideControls()
  }, [scheduleHideControls])

  useEffect(() => {
    if (!isPlaying || isHoveringControls) {
      clearHideTimer()
      setControlsVisible(true)
      return
    }
    scheduleHideControls()
    return clearHideTimer
  }, [clearHideTimer, isHoveringControls, isPlaying, scheduleHideControls])

  useEffect(() => {
    return () => {
      clearHideTimer()
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current)
      }
    }
  }, [clearHideTimer])

  const triggerFeedback = useCallback((kind: FeedbackState['kind']) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current)
    }
    setFeedback({ id: Date.now(), kind })
    feedbackTimerRef.current = window.setTimeout(() => {
      feedbackTimerRef.current = null
      setFeedback(null)
    }, 520)
  }, [])

  // Sync audio volume/muted state onto the HTMLVideoElement
  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    el.volume = volume
    el.muted = isMuted || volume === 0
  }, [isMuted, volume, src])

  // Reset per-video state when src changes
  useEffect(() => {
    didProbeDurationRef.current = false
    setCurrentTime(0)
    setDuration(0)
    setBufferedEnd(0)
    setScrubRatio(null)
    setHoverTime(null)
    setControlsVisible(true)
  }, [src])

  // Track fullscreen changes cleanly
  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current)
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [])

  const readBufferedEnd = useCallback((el: HTMLVideoElement): number => {
    if (el.buffered.length === 0) return 0
    return el.buffered.end(el.buffered.length - 1)
  }, [])

  const getEffectiveDuration = useCallback((el: HTMLVideoElement): number => {
    const seekableEnd = el.seekable.length > 0 ? el.seekable.end(el.seekable.length - 1) : 0
    return resolveSafeVideoDuration(el.duration, seekableEnd)
  }, [])

  const handleTogglePlay = useCallback(() => {
    const el = videoRef.current
    if (!el) return
    if (el.paused || el.ended) {
      if (el.ended) {
        resetVideoPlaybackState(mediaKey)
        el.currentTime = 0
      }
      void el.play().catch(() => undefined)
      triggerFeedback('play')
    } else {
      el.pause()
      triggerFeedback('pause')
    }
    revealControls()
  }, [mediaKey, revealControls, triggerFeedback])

  const handleSkip = useCallback(
    (deltaSeconds: number) => {
      const el = videoRef.current
      if (!el) return
      const dur = getEffectiveDuration(el) || duration
      const next = clampSeekTime(el.currentTime + deltaSeconds, dur)
      el.currentTime = next
      setCurrentTime(next)
      if (dur > 0) saveVideoPlaybackProgress(mediaKey, next, dur)
      triggerFeedback(deltaSeconds < 0 ? 'back' : 'forward')
      revealControls()
    },
    [duration, getEffectiveDuration, mediaKey, revealControls, triggerFeedback],
  )

  const handleToggleMute = useCallback(() => {
    setIsMuted((prevMuted) => {
      const currentlySilent = prevMuted || volume === 0
      if (currentlySilent) {
        const restored = Math.max(0.15, lastNonZeroVolumeRef.current || 0.85)
        setVolume(restored)
        persistAudioPref(restored, false)
        return false
      }
      lastNonZeroVolumeRef.current = volume
      persistAudioPref(volume, true)
      return true
    })
    revealControls()
  }, [revealControls, volume])

  const handleVolumeChange = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(1, Math.round(nextVol * 100) / 100))
      setVolume(clamped)
      if (clamped > 0) {
        lastNonZeroVolumeRef.current = clamped
        setIsMuted(false)
        persistAudioPref(clamped, false)
      } else {
        setIsMuted(true)
        persistAudioPref(0, true)
      }
      revealControls()
    },
    [revealControls],
  )

  const handleToggleFullscreen = useCallback(() => {
    const container = containerRef.current
    if (!container) return
    if (document.fullscreenElement === container) {
      void document.exitFullscreen?.().catch(() => undefined)
    } else if (typeof container.requestFullscreen === 'function') {
      void container.requestFullscreen().catch(() => undefined)
    }
    revealControls()
  }, [revealControls])

  // Keyboard shortcuts while viewing video (ignore inputs/textareas/contenteditable)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable)
      ) {
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return

      const key = event.key
      const isSliderFocused = target === trackRef.current
      if (key === ' ' || key === 'k' || key === 'K') {
        event.preventDefault()
        handleTogglePlay()
      } else if (key === 'j' || key === 'J' || (key === 'ArrowLeft' && (event.shiftKey || allowArrowSeek || isSliderFocused))) {
        event.preventDefault()
        event.stopPropagation()
        handleSkip(-SKIP_SECONDS)
      } else if (key === 'l' || key === 'L' || (key === 'ArrowRight' && (event.shiftKey || allowArrowSeek || isSliderFocused))) {
        event.preventDefault()
        event.stopPropagation()
        handleSkip(SKIP_SECONDS)
      } else if (key === 'm' || key === 'M') {
        event.preventDefault()
        handleToggleMute()
      } else if (key === 'f' || key === 'F') {
        event.preventDefault()
        handleToggleFullscreen()
      } else if (key === 'ArrowUp') {
        event.preventDefault()
        handleVolumeChange(volume + 0.1)
      } else if (key === 'ArrowDown') {
        event.preventDefault()
        handleVolumeChange(volume - 0.1)
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [
    allowArrowSeek,
    handleSkip,
    handleToggleFullscreen,
    handleToggleMute,
    handleTogglePlay,
    handleVolumeChange,
    volume,
  ])

  const ratioFromClientX = useCallback((clientX: number): number => {
    const track = trackRef.current
    if (!track) return 0
    const rect = track.getBoundingClientRect()
    if (rect.width <= 0) return 0
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  }, [])

  const commitSeekByRatio = useCallback(
    (ratio: number) => {
      const el = videoRef.current
      if (!el) return
      const dur = getEffectiveDuration(el) || duration
      if (dur <= 0) return
      const nextTime = clampSeekTime(ratio * dur, dur)
      el.currentTime = nextTime
      setCurrentTime(nextTime)
      saveVideoPlaybackProgress(mediaKey, nextTime, dur)
    },
    [duration, getEffectiveDuration, mediaKey],
  )

  const handleTrackPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (duration <= 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    isScrubbingRef.current = true
    clearHideTimer()
    setControlsVisible(true)
    const ratio = ratioFromClientX(event.clientX)
    setScrubRatio(ratio)
    setHoverTime({ ratio, seconds: ratio * duration })
    commitSeekByRatio(ratio)
  }

  const handleTrackPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return
    const ratio = ratioFromClientX(event.clientX)
    setHoverTime({ ratio, seconds: ratio * duration })
    if (isScrubbingRef.current) {
      setScrubRatio(ratio)
      commitSeekByRatio(ratio)
    }
  }

  const handleTrackPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (!isScrubbingRef.current) return
    isScrubbingRef.current = false
    setScrubRatio(null)
    scheduleHideControls()
  }

  const handleSurfaceClick = (event: React.MouseEvent<HTMLDivElement>) => {
    event.stopPropagation()
    const now = Date.now()
    const rect = event.currentTarget.getBoundingClientRect()
    const relX = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5
    const side: 'left' | 'right' = relX < 0.5 ? 'left' : 'right'
    if (
      event.detail === 2 ||
      (lastTapRef.current && now - lastTapRef.current.time < 260 && lastTapRef.current.side === side && (relX < 0.32 || relX > 0.68))
    ) {
      lastTapRef.current = null
      handleSkip(side === 'left' ? -SKIP_SECONDS : SKIP_SECONDS)
      return
    }
    lastTapRef.current = { time: now, side }
    handleTogglePlay()
  }

  const playedRatio =
    scrubRatio !== null
      ? scrubRatio
      : duration > 0
        ? Math.max(0, Math.min(1, currentTime / duration))
        : 0
  const bufferedRatio =
    duration > 0 ? Math.max(0, Math.min(1, bufferedEnd / duration)) : 0
  const effectiveVolume = isMuted ? 0 : volume
  const VolumeIcon = effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2

  return (
    <div
      ref={containerRef}
      className={`pvp-shell${controlsVisible ? ' is-controls-visible' : ''}${isFullscreen ? ' is-fullscreen' : ''}`}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseMove={revealControls}
      onMouseLeave={() => {
        if (isPlaying && !isScrubbingRef.current) setControlsVisible(false)
      }}
    >
      <div className="pvp-stage-hit" onClick={handleSurfaceClick}>
        <video
          ref={assignVideoRef}
          className="pmv-stage-video pvp-video"
          autoPlay
          playsInline
          preload="metadata"
          key={src}
          src={src}
          onLoadedMetadata={(event) => {
            const el = event.currentTarget
            el.volume = volume
            el.muted = isMuted || volume === 0

            const applyDurationAndResume = () => {
              const dur = getEffectiveDuration(el)
              setDuration(dur)
              setBufferedEnd(readBufferedEnd(el))
              const saved = getVideoPlaybackState(mediaKey)
              if (!saved.ended && saved.currentTime > 0 && dur > 0) {
                const target = Math.min(saved.currentTime, Math.max(0, dur - 0.1))
                el.currentTime = target
                setCurrentTime(target)
              }
            }

            if (Number.isFinite(el.duration) && el.duration > 0) {
              applyDurationAndResume()
              return
            }

            // MediaRecorder WebM clips often report Infinity until probed near the end.
            if (!didProbeDurationRef.current) {
              didProbeDurationRef.current = true
              const saved = getVideoPlaybackState(mediaKey)
              const restoreTarget = !saved.ended && saved.currentTime > 0 ? saved.currentTime : 0
              const onProbeDone = () => {
                el.removeEventListener('timeupdate', onProbeDone)
                const dur = getEffectiveDuration(el)
                setDuration(dur)
                el.currentTime = dur > 0 ? Math.min(restoreTarget, Math.max(0, dur - 0.1)) : 0
                setCurrentTime(el.currentTime)
                void el.play().catch(() => undefined)
              }
              el.addEventListener('timeupdate', onProbeDone, { once: true })
              el.currentTime = 1e101
            } else {
              applyDurationAndResume()
            }
          }}
          onDurationChange={(event) => {
            const el = event.currentTarget
            const dur = getEffectiveDuration(el)
            if (dur > 0) setDuration(dur)
          }}
          onProgress={(event) => {
            setBufferedEnd(readBufferedEnd(event.currentTarget))
          }}
          onTimeUpdate={(event) => {
            const el = event.currentTarget
            if (isScrubbingRef.current) return
            const dur = getEffectiveDuration(el)
            if (dur > 0 && dur !== duration) setDuration(dur)
            setCurrentTime(el.currentTime)
            if (!el.ended && el.currentTime > 0) {
              saveVideoPlaybackProgress(mediaKey, el.currentTime, dur || undefined)
            }
          }}
          onPlay={(event) => {
            const el = event.currentTarget
            setIsPlaying(true)
            if (el.currentTime < 0.5 && getVideoPlaybackState(mediaKey).ended) {
              resetVideoPlaybackState(mediaKey)
            }
          }}
          onPause={() => {
            setIsPlaying(false)
            setControlsVisible(true)
          }}
          onEnded={() => {
            setIsPlaying(false)
            setControlsVisible(true)
            markVideoPlaybackCompleted(mediaKey)
          }}
        />

        {feedback && (
          <div
            key={feedback.id}
            className={`pvp-feedback pvp-feedback--${feedback.kind}`}
            aria-hidden="true"
          >
            {feedback.kind === 'play' && <Play size={26} fill="currentColor" />}
            {feedback.kind === 'pause' && <Pause size={26} fill="currentColor" />}
            {feedback.kind === 'back' && (
              <>
                <RotateCcw size={22} />
                <span>-{SKIP_SECONDS}s</span>
              </>
            )}
            {feedback.kind === 'forward' && (
              <>
                <RotateCw size={22} />
                <span>+{SKIP_SECONDS}s</span>
              </>
            )}
          </div>
        )}
      </div>

      <div
        className="pvp-controls"
        onMouseEnter={() => {
          setIsHoveringControls(true)
          clearHideTimer()
          setControlsVisible(true)
        }}
        onMouseLeave={() => {
          setIsHoveringControls(false)
        }}
      >
        <div
          ref={trackRef}
          className={`pvp-seek-wrap${scrubRatio !== null ? ' is-scrubbing' : ''}`}
          role="slider"
          tabIndex={0}
          aria-label={t('mediaViewer.seekVideo', { defaultValue: 'Tua vị trí video' })}
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={`${formatVideoTime(currentTime)} / ${formatVideoTime(duration)}`}
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={handleTrackPointerEnd}
          onPointerCancel={handleTrackPointerEnd}
          onPointerLeave={() => {
            if (!isScrubbingRef.current) setHoverTime(null)
          }}
        >
          {hoverTime && duration > 0 && (
            <div
              className="pvp-seek-tooltip"
              style={{ left: `${Math.max(4, Math.min(96, hoverTime.ratio * 100))}%` }}
            >
              {formatVideoTime(hoverTime.seconds)}
            </div>
          )}
          <div className="pvp-seek-track">
            <div className="pvp-seek-buffer" style={{ width: `${bufferedRatio * 100}%` }} />
            <div className="pvp-seek-progress" style={{ width: `${playedRatio * 100}%` }} />
            <div className="pvp-seek-thumb" style={{ left: `${playedRatio * 100}%` }} />
          </div>
        </div>

        <div className="pvp-bar-row">
          <div className="pvp-bar-group">
            <button
              type="button"
              className="pvp-ctrl-btn"
              onClick={handleTogglePlay}
              aria-label={
                isPlaying
                  ? t('mediaViewer.pauseVideo', { defaultValue: 'Tạm dừng' })
                  : t('mediaViewer.playVideo', { defaultValue: 'Phát video' })
              }
              title={
                isPlaying
                  ? t('mediaViewer.pauseVideo', { defaultValue: 'Tạm dừng' })
                  : t('mediaViewer.playVideo', { defaultValue: 'Phát video' })
              }
            >
              {isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            </button>

            <button
              type="button"
              className="pvp-ctrl-btn pvp-skip-btn"
              onClick={() => handleSkip(-SKIP_SECONDS)}
              aria-label={t('mediaViewer.seekBack5s', { defaultValue: 'Tua lùi 5 giây' })}
              title={t('mediaViewer.seekBack5s', { defaultValue: 'Tua lùi 5 giây' })}
            >
              <RotateCcw size={20} strokeWidth={1.8} />
              <span className="pvp-skip-num">{SKIP_SECONDS}</span>
            </button>

            <button
              type="button"
              className="pvp-ctrl-btn pvp-skip-btn"
              onClick={() => handleSkip(SKIP_SECONDS)}
              aria-label={t('mediaViewer.seekForward5s', { defaultValue: 'Tua tiến 5 giây' })}
              title={t('mediaViewer.seekForward5s', { defaultValue: 'Tua tiến 5 giây' })}
            >
              <RotateCw size={20} strokeWidth={1.8} />
              <span className="pvp-skip-num">{SKIP_SECONDS}</span>
            </button>

            <span className="pvp-time-label">
              {formatVideoTime(currentTime)}
              <span className="pvp-time-sep">/</span>
              {formatVideoTime(duration)}
            </span>
          </div>

          <div className="pvp-bar-group">
            <div className="pvp-volume-wrap">
              <button
                type="button"
                className="pvp-ctrl-btn"
                onClick={handleToggleMute}
                aria-label={
                  effectiveVolume === 0
                    ? t('mediaViewer.unmuteVideo', { defaultValue: 'Bật âm lượng' })
                    : t('mediaViewer.muteVideo', { defaultValue: 'Tắt tiếng' })
                }
                title={
                  effectiveVolume === 0
                    ? t('mediaViewer.unmuteVideo', { defaultValue: 'Bật âm lượng' })
                    : t('mediaViewer.muteVideo', { defaultValue: 'Tắt tiếng' })
                }
              >
                <VolumeIcon size={18} />
              </button>
              <input
                type="range"
                className="pvp-volume-slider"
                min={0}
                max={1}
                step={0.05}
                value={effectiveVolume}
                aria-label={t('mediaViewer.volumeControl', { defaultValue: 'Âm lượng video' })}
                aria-valuetext={`${Math.round(effectiveVolume * 100)}%`}
                style={{
                  background: `linear-gradient(to right, var(--accent, #14b8a6) 0%, var(--accent, #14b8a6) ${effectiveVolume * 100}%, rgba(255, 255, 255, 0.24) ${effectiveVolume * 100}%, rgba(255, 255, 255, 0.24) 100%)`,
                }}
                onChange={(event) => handleVolumeChange(Number(event.target.value))}
              />
            </div>

            <button
              type="button"
              className="pvp-ctrl-btn"
              onClick={handleToggleFullscreen}
              aria-label={
                isFullscreen
                  ? t('mediaViewer.exitFullscreen', { defaultValue: 'Thoát toàn màn hình' })
                  : t('mediaViewer.enterFullscreen', { defaultValue: 'Toàn màn hình' })
              }
              title={
                isFullscreen
                  ? t('mediaViewer.exitFullscreen', { defaultValue: 'Thoát toàn màn hình' })
                  : t('mediaViewer.enterFullscreen', { defaultValue: 'Toàn màn hình' })
              }
            >
              {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
