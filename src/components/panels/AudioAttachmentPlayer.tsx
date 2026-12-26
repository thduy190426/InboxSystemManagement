import type { MutableRefObject } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MessageAttachment } from '../../types'

const WAVEFORM_HEIGHTS = [25, 45, 70, 35, 85, 55, 95, 75, 45, 65, 35, 85, 55, 92, 70, 45, 65, 35, 25, 40]

function formatAudioTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins}:${String(secs).padStart(2, '0')}`
}

type AudioAttachmentPlayerProps = {
  attachment: MessageAttachment
  activeAudioElRef: MutableRefObject<HTMLAudioElement | null>
  activeInstanceKey: string | null
  instanceKey: string
  onPlayInstance: (key: string | null) => void
}

export function AudioAttachmentPlayer({
  attachment,
  activeAudioElRef,
  activeInstanceKey,
  instanceKey,
  onPlayInstance,
}: AudioAttachmentPlayerProps) {
  const { t } = useTranslation('panels')
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 1.5 | 2>(1)

  const isPlayingThis = activeInstanceKey === instanceKey
  const progressRatio = duration > 0 ? Math.min(1, current / duration) : 0

  useEffect(() => {
    const el = audioRef.current
    return () => {
      if (el && activeAudioElRef.current === el) {
        el.pause()
        activeAudioElRef.current = null
      }
    }
  }, [activeAudioElRef])

  return (
    <div className="message-audio-attachment custom-audio-player">
      <button
        className="audio-play-btn"
        onClick={() => {
          const audio = audioRef.current
          if (!audio) return
          if (audio.paused) {
            if (activeAudioElRef.current && activeAudioElRef.current !== audio) {
              activeAudioElRef.current.pause()
            }
            audio.playbackRate = playbackSpeed
            activeAudioElRef.current = audio
            void audio.play()
            onPlayInstance(instanceKey)
          } else {
            audio.pause()
            onPlayInstance(null)
          }
        }}
        type="button"
        aria-label={isPlayingThis ? t('pauseAudio', { defaultValue: 'Tạm dừng' }) : t('playAudio', { defaultValue: 'Phát âm thanh' })}
      >
        {isPlayingThis ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
      </button>
      <div
        className="audio-waveform is-seekable"
        role="slider"
        aria-label={t('audioSeek', { defaultValue: 'Tua tin nhắn thoại' })}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration || 100)}
        aria-valuenow={Math.round(current)}
        tabIndex={0}
        onClick={(e) => {
          const audio = audioRef.current
          if (!audio || !audio.duration || !Number.isFinite(audio.duration)) return
          const rect = e.currentTarget.getBoundingClientRect()
          const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
          audio.currentTime = ratio * audio.duration
          setCurrent(audio.currentTime)
          setDuration(audio.duration)
        }}
        onKeyDown={(e) => {
          const audio = audioRef.current
          if (!audio || !audio.duration || !Number.isFinite(audio.duration)) return
          let nextTime: number | null = null
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            nextTime = Math.min(audio.duration, audio.currentTime + 5)
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            nextTime = Math.max(0, audio.currentTime - 5)
          } else if (e.key === 'PageUp') {
            nextTime = Math.min(audio.duration, audio.currentTime + 15)
          } else if (e.key === 'PageDown') {
            nextTime = Math.max(0, audio.currentTime - 15)
          } else if (e.key === 'Home') {
            nextTime = 0
          } else if (e.key === 'End') {
            nextTime = audio.duration
          }
          if (nextTime !== null) {
            e.preventDefault()
            audio.currentTime = nextTime
            setCurrent(nextTime)
            setDuration(audio.duration)
          }
        }}
      >
        {WAVEFORM_HEIGHTS.map((h, i) => {
          const barProgress = (i + 1) / WAVEFORM_HEIGHTS.length
          const isPlayed = barProgress <= progressRatio
          return (
            <div
              key={i}
              className={`waveform-bar ${isPlayed ? 'is-played' : ''}`}
              style={{ height: `${h}%` }}
            />
          )
        })}
      </div>
      <span className="audio-duration">
        {duration > 0 ? `${formatAudioTime(current)} / ${formatAudioTime(duration)}` : attachment.meta || '0:00'}
      </span>
      <button
        type="button"
        className="audio-speed-btn"
        onClick={() => {
          const nextSpeed: 1 | 1.5 | 2 = playbackSpeed === 1 ? 1.5 : playbackSpeed === 1.5 ? 2 : 1
          setPlaybackSpeed(nextSpeed)
          if (audioRef.current) {
            audioRef.current.playbackRate = nextSpeed
          }
        }}
        title={t('playbackSpeed', { defaultValue: 'Tốc độ phát' })}
      >
        {playbackSpeed}x
      </button>
      <audio
        ref={audioRef}
        src={attachment.url}
        preload="metadata"
        style={{ display: 'none' }}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget
          if (Number.isFinite(el.duration)) {
            setDuration(el.duration)
            setCurrent(el.currentTime)
          }
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget
          setCurrent(el.currentTime)
          if (Number.isFinite(el.duration)) {
            setDuration(el.duration)
          }
        }}
        onEnded={() => {
          if (activeInstanceKey === instanceKey) {
            onPlayInstance(null)
          }
          setCurrent(0)
        }}
      />
    </div>
  )
}
