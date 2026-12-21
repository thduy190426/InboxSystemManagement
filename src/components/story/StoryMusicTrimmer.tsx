import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, Disc3, Minus, Pause, Play, Plus, Scissors } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { StoryMusicTrack } from './StoryMusicPicker'
import {
  buildFallbackWaveform,
  clampTrimRange,
  decodeAudioFileWaveform,
  DEFAULT_STORY_CLIP_SECONDS,
  formatPreciseAudioTime,
  MAX_STORY_CLIP_SECONDS,
  MIN_STORY_CLIP_SECONDS,
  shiftTrimWindow,
  type TrimRange,
} from '../../utils/audioTrimmer'

interface StoryMusicTrimmerProps {
  track: StoryMusicTrack
  onBack: () => void
  onConfirm: (trimmedTrack: StoryMusicTrack) => void
}

type DragMode = 'move' | 'left' | 'right'

const WAVEFORM_BAR_COUNT = 52
const DURATION_PRESETS = [10, 15, 20, 30, 45]

export function StoryMusicTrimmer({
  track,
  onBack,
  onConfirm,
}: StoryMusicTrimmerProps) {
  const { t } = useTranslation('story')

  const initialEstimatedDuration = useMemo(() => {
    if (track.file && track.durationSeconds && track.durationSeconds > 0) {
      return track.durationSeconds
    }
    if (track.source === 'itunes' || track.source === 'deezer') {
      return 30
    }
    return track.durationSeconds && track.durationSeconds > 0 ? track.durationSeconds : 30
  }, [track])

  const [totalDuration, setTotalDuration] = useState<number>(initialEstimatedDuration)
  const [waveformBars, setWaveformBars] = useState<number[]>(() =>
    buildFallbackWaveform(`${track.id}:${track.title}`, WAVEFORM_BAR_COUNT),
  )
  const [range, setRange] = useState<TrimRange>(() => {
    const start = typeof track.startTime === 'number' && track.startTime >= 0 ? track.startTime : 0
    const len =
      typeof track.duration === 'number' && track.duration >= MIN_STORY_CLIP_SECONDS
        ? track.duration
        : Math.min(DEFAULT_STORY_CLIP_SECONDS, initialEstimatedDuration)
    return clampTrimRange(start, start + len, initialEstimatedDuration)
  })
  const [isPlaying, setIsPlaying] = useState(false)
  const [playheadSec, setPlayheadSec] = useState<number>(range.startTime)
  const [audioError, setAudioError] = useState<string | null>(null)
  const [isDecodingWaveform, setIsDecodingWaveform] = useState<boolean>(Boolean(track.file))

  const timelineRef = useRef<HTMLDivElement | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const rafRef = useRef<number | null>(null)
  const rangeRef = useRef<TrimRange>(range)
  const totalDurationRef = useRef<number>(totalDuration)
  const isPlayingRef = useRef<boolean>(isPlaying)
  const dragStateRef = useRef<{
    mode: DragMode
    pointerX: number
    startRange: TrimRange
  } | null>(null)

  useEffect(() => {
    rangeRef.current = range
  }, [range])

  useEffect(() => {
    totalDurationRef.current = totalDuration
  }, [totalDuration])

  useEffect(() => {
    isPlayingRef.current = isPlaying
  }, [isPlaying])

  // Decode local custom audio file into real peaks & accurate duration
  useEffect(() => {
    if (!track.file) {
      setIsDecodingWaveform(false)
      return
    }
    let cancelled = false
    setIsDecodingWaveform(true)

    decodeAudioFileWaveform(track.file, WAVEFORM_BAR_COUNT)
      .then((decoded) => {
        if (cancelled || !decoded) return
        setWaveformBars(decoded.peaks)
        if (decoded.durationSeconds > 0) {
          setTotalDuration(decoded.durationSeconds)
          setRange((prev) => clampTrimRange(prev.startTime, prev.endTime, decoded.durationSeconds))
        }
      })
      .finally(() => {
        if (!cancelled) setIsDecodingWaveform(false)
      })

    return () => {
      cancelled = true
    }
  }, [track.file])

  // Load <audio> metadata and clean up audio & animation loop on unmount
  useEffect(() => {
    const audio = new Audio()
    audio.preload = 'metadata'
    audio.src = track.url || track.previewUrl || ''
    audioRef.current = audio

    const handleLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        const realDur = Math.round(audio.duration * 10) / 10
        setTotalDuration(realDur)
        setRange((prev) => clampTrimRange(prev.startTime, prev.endTime, realDur))
      }
    }

    const handleEnded = () => {
      const currentRange = rangeRef.current
      audio.currentTime = currentRange.startTime
      setPlayheadSec(currentRange.startTime)
      if (isPlayingRef.current) {
        audio.play().catch(() => setIsPlaying(false))
      }
    }

    const handleError = () => {
      setIsPlaying(false)
      setAudioError(
        t('audioPreviewError', {
          defaultValue: 'Không thể phát bản nhạc này. Vui lòng thử bản khác hoặc tải lên từ thiết bị.',
        }),
      )
    }

    audio.addEventListener('loadedmetadata', handleLoadedMetadata)
    audio.addEventListener('ended', handleEnded)
    audio.addEventListener('error', handleError)

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
      }
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata)
      audio.removeEventListener('ended', handleEnded)
      audio.removeEventListener('error', handleError)
      audio.pause()
      audio.src = ''
      audioRef.current = null
    }
  }, [track.url, track.previewUrl, t])

  // Keep playhead looping smoothly inside [range.startTime, range.endTime]
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      return
    }

    const tick = () => {
      const audio = audioRef.current
      const curRange = rangeRef.current
      if (audio && !audio.paused) {
        const now = audio.currentTime
        if (now >= curRange.endTime - 0.04 || now < curRange.startTime - 0.15) {
          audio.currentTime = curRange.startTime
          setPlayheadSec(curRange.startTime)
        } else {
          setPlayheadSec(now)
        }
      }
      rafRef.current = requestAnimationFrame(tick)
    }

    rafRef.current = requestAnimationFrame(tick)
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }
  }, [isPlaying])

  const seekAudioIfPlaying = (targetTime: number) => {
    setPlayheadSec(targetTime)
    const audio = audioRef.current
    if (audio) {
      try {
        audio.currentTime = targetTime
      } catch {
        // Ignore seek before metadata ready
      }
    }
  }

  const togglePlayTrimmedClip = () => {
    setAudioError(null)
    const audio = audioRef.current
    if (!audio) return

    if (isPlaying) {
      audio.pause()
      setIsPlaying(false)
      return
    }

    const start = range.startTime
    if (audio.currentTime < start || audio.currentTime >= range.endTime - 0.05) {
      try {
        audio.currentTime = start
        setPlayheadSec(start)
      } catch {
        // wait metadata
      }
    }

    audio
      .play()
      .then(() => {
        setIsPlaying(true)
      })
      .catch(() => {
        setIsPlaying(false)
        setAudioError(
          t('audioPreviewError', {
            defaultValue: 'Không thể phát bản nhạc này. Vui lòng thử bản khác hoặc tải lên từ thiết bị.',
          }),
        )
      })
  }

  const startPointerDrag = (mode: DragMode, e: React.PointerEvent) => {
    e.stopPropagation()
    dragStateRef.current = {
      mode,
      pointerX: e.clientX,
      startRange: rangeRef.current,
    }

    const handleMove = (moveEvt: PointerEvent) => {
      const drag = dragStateRef.current
      const el = timelineRef.current
      if (!drag || !el) return
      const width = Math.max(1, el.getBoundingClientRect().width)
      const total = totalDurationRef.current
      const deltaSeconds = ((moveEvt.clientX - drag.pointerX) / width) * total

      let nextRange: TrimRange
      if (drag.mode === 'move') {
        nextRange = shiftTrimWindow(
          drag.startRange.duration,
          drag.startRange.startTime + deltaSeconds,
          total,
        )
      } else if (drag.mode === 'left') {
        const maxAllowedStart = drag.startRange.endTime - Math.min(MIN_STORY_CLIP_SECONDS, total)
        const nextStart = Math.max(
          drag.startRange.endTime - MAX_STORY_CLIP_SECONDS,
          Math.min(maxAllowedStart, drag.startRange.startTime + deltaSeconds),
        )
        nextRange = clampTrimRange(nextStart, drag.startRange.endTime, total)
      } else {
        const minAllowedEnd = drag.startRange.startTime + Math.min(MIN_STORY_CLIP_SECONDS, total)
        const nextEnd = Math.min(
          drag.startRange.startTime + MAX_STORY_CLIP_SECONDS,
          Math.max(minAllowedEnd, drag.startRange.endTime + deltaSeconds),
        )
        nextRange = clampTrimRange(drag.startRange.startTime, nextEnd, total)
      }
      setRange(nextRange)
      if (!isPlayingRef.current) {
        setPlayheadSec(nextRange.startTime)
      }
    }

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
      window.removeEventListener('pointercancel', handleUp)
      dragStateRef.current = null
      seekAudioIfPlaying(rangeRef.current.startTime)
    }

    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleUp)
    window.addEventListener('pointercancel', handleUp)
  }

  const handleTrackJumpClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = timelineRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)))
    const clickSec = ratio * totalDuration
    const nextStart = clickSec - range.duration / 2
    const nextRange = shiftTrimWindow(range.duration, nextStart, totalDuration)
    setRange(nextRange)
    seekAudioIfPlaying(nextRange.startTime)
  }

  const handleApplyDurationPreset = (presetSeconds: number) => {
    const nextRange = clampTrimRange(range.startTime, range.startTime + presetSeconds, totalDuration)
    setRange(nextRange)
    seekAudioIfPlaying(nextRange.startTime)
  }

  const handleNudgeStart = (deltaSec: number) => {
    const nextRange = shiftTrimWindow(range.duration, range.startTime + deltaSec, totalDuration)
    setRange(nextRange)
    seekAudioIfPlaying(nextRange.startTime)
  }

  const handleConfirmTrim = () => {
    if (audioRef.current) {
      audioRef.current.pause()
      setIsPlaying(false)
    }
    onConfirm({
      ...track,
      durationSeconds: Math.round(totalDuration),
      startTime: range.startTime,
      duration: range.duration,
    })
  }

  const safeTotal = Math.max(0.5, totalDuration)
  const leftPercent = Math.max(0, Math.min(100, (range.startTime / safeTotal) * 100))
  const widthPercent = Math.max(2, Math.min(100 - leftPercent, (range.duration / safeTotal) * 100))
  const playheadPercent = Math.max(0, Math.min(100, (playheadSec / safeTotal) * 100))

  const availablePresets = DURATION_PRESETS.filter((sec) => sec < totalDuration - 0.5)
  const fullClipLimit = Math.min(MAX_STORY_CLIP_SECONDS, Math.round(totalDuration))

  return (
    <div className="story-music-trimmer">
      <div className="story-music-trimmer-header">
        <button
          type="button"
          className="story-camera-circle-btn"
          style={{ width: '34px', height: '34px' }}
          onClick={onBack}
          aria-label={t('backToMusicList', { defaultValue: 'Quay lại danh sách nhạc' })}
          title={t('backToMusicList', { defaultValue: 'Quay lại danh sách nhạc' })}
        >
          <ArrowLeft size={16} />
        </button>

        <div className="story-music-trimmer-trackmeta">
          {track.artworkUrl ? (
            <img src={track.artworkUrl} alt="" className="story-music-trimmer-art" loading="lazy" decoding="async" />
          ) : (
            <div className="story-music-trimmer-art story-music-trimmer-art--fallback">
              <Disc3 size={18} />
            </div>
          )}
          <div className="story-music-info">
            <span className="story-music-title">{track.title}</span>
            <span className="story-music-artist">
              {track.artist} • {formatPreciseAudioTime(totalDuration)}
            </span>
          </div>
        </div>

        <button
          type="button"
          className="story-trim-confirm-btn"
          onClick={handleConfirmTrim}
        >
          <Check size={15} />
          <span>{t('applyTrimBtn', { defaultValue: 'Dùng đoạn này' })}</span>
        </button>
      </div>

      <div className="story-trim-summary-bar">
        <span className="story-trim-badge">
          <Scissors size={13} />
          <span>
            {formatPreciseAudioTime(range.startTime)} – {formatPreciseAudioTime(range.endTime)}
          </span>
          <strong>({Math.round(range.duration)}s)</strong>
        </span>
        {isDecodingWaveform && (
          <span className="story-trim-decoding-note">
            {t('analyzingWaveform', { defaultValue: 'Đang phân tích sóng âm...' })}
          </span>
        )}
      </div>

      <div
        ref={timelineRef}
        className="story-waveform-track"
        onClick={handleTrackJumpClick}
        role="group"
        aria-label={t('trimAudioTimelineLabel', { defaultValue: 'Thanh cắt đoạn nhạc Story' })}
      >
        <div className="story-waveform-bars" aria-hidden="true">
          {waveformBars.map((heightRatio, idx) => {
            const barCenterPct = ((idx + 0.5) / waveformBars.length) * 100
            const inWindow = barCenterPct >= leftPercent && barCenterPct <= leftPercent + widthPercent
            return (
              <span
                key={idx}
                className={`story-waveform-bar${inWindow ? ' is-active' : ''}`}
                style={{ height: `${Math.round(heightRatio * 100)}%` }}
              />
            )
          })}
        </div>

        <div
          className="story-trim-selection"
          style={{ left: `${leftPercent}%`, width: `${widthPercent}%` }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => startPointerDrag('move', e)}
          title={t('dragToMoveSegment', { defaultValue: 'Kéo để di chuyển đoạn nhạc' })}
        >
          <button
            type="button"
            className="story-trim-handle story-trim-handle--left"
            onPointerDown={(e) => startPointerDrag('left', e)}
            aria-label={t('adjustTrimStart', { defaultValue: 'Điều chỉnh điểm bắt đầu' })}
          />
          <button
            type="button"
            className="story-trim-handle story-trim-handle--right"
            onPointerDown={(e) => startPointerDrag('right', e)}
            aria-label={t('adjustTrimEnd', { defaultValue: 'Điều chỉnh điểm kết thúc' })}
          />
        </div>

        <div
          className="story-trim-playhead"
          style={{ left: `${playheadPercent}%` }}
          aria-hidden="true"
        />
      </div>

      {audioError && (
        <div role="alert" className="story-music-alert" style={{ marginTop: '10px', marginBottom: 0 }}>
          {audioError}
        </div>
      )}

      <div className="story-trim-controls-row">
        <button
          type="button"
          className={`story-trim-play-btn${isPlaying ? ' is-playing' : ''}`}
          onClick={togglePlayTrimmedClip}
        >
          {isPlaying ? <Pause size={15} /> : <Play size={15} style={{ marginLeft: '1px' }} />}
          <span>
            {isPlaying
              ? t('pausePreview', { defaultValue: 'Dừng phát' })
              : t('previewTrimmedClip', { defaultValue: 'Nghe đoạn cắt' })}
          </span>
        </button>

        <div className="story-trim-nudge-group">
          <button
            type="button"
            className="story-trim-nudge-btn"
            onClick={() => handleNudgeStart(-1)}
            disabled={range.startTime <= 0}
            title={t('nudgeBackward1s', { defaultValue: 'Lùi 1 giây' })}
            aria-label={t('nudgeBackward1s', { defaultValue: 'Lùi 1 giây' })}
          >
            <Minus size={13} />
            <span>1s</span>
          </button>
          <button
            type="button"
            className="story-trim-nudge-btn"
            onClick={() => handleNudgeStart(1)}
            disabled={range.endTime >= totalDuration}
            title={t('nudgeForward1s', { defaultValue: 'Tiến 1 giây' })}
            aria-label={t('nudgeForward1s', { defaultValue: 'Tiến 1 giây' })}
          >
            <Plus size={13} />
            <span>1s</span>
          </button>
        </div>
      </div>

      <div className="story-trim-presets-row">
        {availablePresets.map((sec) => (
          <button
            key={sec}
            type="button"
            className={`story-music-cat-pill${Math.round(range.duration) === sec ? ' is-active' : ''}`}
            onClick={() => handleApplyDurationPreset(sec)}
          >
            {sec}s
          </button>
        ))}
        <button
          type="button"
          className={`story-music-cat-pill${Math.round(range.duration) === fullClipLimit ? ' is-active' : ''}`}
          onClick={() => handleApplyDurationPreset(fullClipLimit)}
        >
          {totalDuration <= MAX_STORY_CLIP_SECONDS
            ? t('trimFullTrack', { defaultValue: 'Toàn bộ' })
            : `${fullClipLimit}s`}
        </button>
      </div>
    </div>
  )
}
