import { useState, useRef, useEffect } from 'react'
import { X, Play, Pause, Music, Upload, Check, Trash2, Search, RotateCw, Disc3, Scissors } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useMusicCatalogSearch } from '../../hooks/useMusicCatalogSearch'
import { MUSIC_CATEGORIES, formatMusicDuration } from '../../services/api/musicApi'
import { StoryMusicTrimmer } from './StoryMusicTrimmer'
import { formatPreciseAudioTime } from '../../utils/audioTrimmer'
import type { MusicProviderSource } from '../../types'

const MAX_SOURCE_AUDIO_BYTES = 30 * 1024 * 1024

export interface StoryMusicTrack {
  id: string
  title: string
  artist: string
  url: string
  previewUrl?: string
  artworkUrl?: string | null
  durationSeconds?: number | null
  source?: MusicProviderSource
  file?: File
  startTime?: number
  duration?: number
}

interface StoryMusicPickerProps {
  selectedMusic: StoryMusicTrack | null
  initialTrimTrack?: StoryMusicTrack | null
  onSelectMusic: (music: StoryMusicTrack | null) => void
  onClose: () => void
}

export function StoryMusicPicker({
  selectedMusic,
  initialTrimTrack = null,
  onSelectMusic,
  onClose,
}: StoryMusicPickerProps) {
  const { t } = useTranslation('story')
  const [customTracks, setCustomTracks] = useState<StoryMusicTrack[]>([])
  const [localError, setLocalError] = useState<string | null>(null)
  const [trimmingTrack, setTrimmingTrack] = useState<StoryMusicTrack | null>(initialTrimTrack)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const createdBlobUrlsRef = useRef<string[]>([])
  const selectedUrlRef = useRef<string | null>(selectedMusic?.url || null)

  const {
    query,
    setQuery,
    category,
    setCategory,
    tracks: remoteTracks,
    isLoading,
    error: searchError,
    reload,
    playingTrackId,
    audioError,
    setAudioError,
    togglePreview,
    stopPreview,
  } = useMusicCatalogSearch({ enabled: !trimmingTrack })

  useEffect(() => {
    selectedUrlRef.current = selectedMusic?.url || null
  }, [selectedMusic?.url])

  useEffect(() => {
    return () => {
      createdBlobUrlsRef.current.forEach((url) => {
        if (url !== selectedUrlRef.current) {
          URL.revokeObjectURL(url)
        }
      })
      createdBlobUrlsRef.current = []
    }
  }, [])

  const fallbackAudioMsg = t('audioPreviewError', {
    defaultValue: 'Không thể phát bản nhạc này. Vui lòng thử bản khác hoặc tải lên từ thiết bị.',
  })

  const handleTogglePlayPreview = (e: React.MouseEvent, track: StoryMusicTrack) => {
    e.stopPropagation()
    setLocalError(null)
    togglePreview(track.id, track.url || track.previewUrl, fallbackAudioMsg)
  }

  const handleSelectTrack = (track: StoryMusicTrack) => {
    setLocalError(null)
    setAudioError(null)
    stopPreview()
    const baseTrack =
      selectedMusic?.id === track.id
        ? { ...track, startTime: selectedMusic.startTime, duration: selectedMusic.duration }
        : track
    setTrimmingTrack(baseTrack)
  }

  const handleConfirmTrim = (trimmedTrack: StoryMusicTrack) => {
    if (trimmedTrack.source === 'custom') {
      setCustomTracks(prev => {
        const exists = prev.some(item => item.id === trimmedTrack.id)
        return exists
          ? prev.map(item => (item.id === trimmedTrack.id ? trimmedTrack : item))
          : [trimmedTrack, ...prev]
      })
    }
    onSelectMusic(trimmedTrack)
    setTrimmingTrack(null)
    onClose()
  }

  const handleUploadAudio = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    if (file.size > MAX_SOURCE_AUDIO_BYTES) {
      setLocalError(t('audioSourceTooLarge', { defaultValue: 'Tệp âm thanh vượt quá giới hạn tối đa 30 MB!' }))
      return
    }

    setLocalError(null)
    setAudioError(null)
    stopPreview()
    const trackUrl = URL.createObjectURL(file)
    createdBlobUrlsRef.current.push(trackUrl)
    const newTrack: StoryMusicTrack = {
      id: `custom-${Date.now()}`,
      title: file.name.replace(/\.[^/.]+$/, ''),
      artist: t('uploadedFromDevice', { defaultValue: 'Tải lên từ thiết bị' }),
      url: trackUrl,
      source: 'custom',
      file,
    }

    setCustomTracks(prev => [newTrack, ...prev])
    onSelectMusic(newTrack)
    setTrimmingTrack(newTrack)
  }

  const normalizedRemoteTracks: StoryMusicTrack[] = remoteTracks.map((item) => ({
    id: item.id,
    title: item.title,
    artist: item.artist,
    url: item.previewUrl || item.url,
    previewUrl: item.previewUrl || item.url,
    artworkUrl: item.artworkUrl || null,
    durationSeconds: item.durationSeconds ?? null,
    source: item.source,
  }))

  const persistedCustomTracks =
    selectedMusic?.source === 'custom' && !customTracks.some(item => item.id === selectedMusic.id)
      ? [selectedMusic, ...customTracks]
      : customTracks

  const visibleTracks = query.trim()
    ? normalizedRemoteTracks
    : [...persistedCustomTracks, ...normalizedRemoteTracks]

  const bannerError = localError || audioError

  if (trimmingTrack) {
    return (
      <div className="story-picker-drawer">
        <div className="story-picker-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Scissors size={19} style={{ color: 'var(--chat-theme-color, var(--primary, #6366f1))' }} />
            <h3>{t('trimMusicTitle', { defaultValue: 'Cắt đoạn nhạc Story' })}</h3>
          </div>
          <button
            type="button"
            className="story-camera-circle-btn"
            style={{ width: '36px', height: '36px' }}
            onClick={() => {
              setTrimmingTrack(null)
              onClose()
            }}
            aria-label={t('close', { defaultValue: 'Đóng' })}
          >
            <X size={18} />
          </button>
        </div>

        <StoryMusicTrimmer
          track={trimmingTrack}
          onBack={() => setTrimmingTrack(null)}
          onConfirm={handleConfirmTrim}
        />
      </div>
    )
  }

  return (
    <div className="story-picker-drawer">
      <div className="story-picker-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Music size={20} style={{ color: 'var(--chat-theme-color, var(--primary, #6366f1))' }} />
          <h3>{t('musicTitle', { defaultValue: 'Nhạc nền Story' })}</h3>
        </div>
        <button
          type="button"
          className="story-camera-circle-btn"
          style={{ width: '36px', height: '36px' }}
          onClick={() => {
            stopPreview()
            onClose()
          }}
          aria-label={t('close', { defaultValue: 'Đóng' })}
        >
          <X size={18} />
        </button>
      </div>

      <div className="story-music-search-row">
        <div className="story-music-search-box">
          <Search size={15} className="story-music-search-icon" />
          <input
            type="text"
            className="story-music-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('musicSearchPlaceholder', { defaultValue: 'Tìm tên bài hát, ca sĩ...' })}
            aria-label={t('musicSearchPlaceholder', { defaultValue: 'Tìm tên bài hát, ca sĩ...' })}
          />
          {query && (
            <button
              type="button"
              className="story-music-search-clear"
              onClick={() => setQuery('')}
              aria-label={t('clearSearch', { defaultValue: 'Xóa từ khóa' })}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {!query.trim() && (
        <div className="story-music-categories" role="tablist">
          {MUSIC_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={category === cat.id}
              className={`story-music-cat-pill${category === cat.id ? ' is-active' : ''}`}
              onClick={() => setCategory(cat.id)}
            >
              {t(cat.labelKey, { defaultValue: cat.defaultLabel })}
            </button>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
        <button
          type="button"
          className="cp-btn cp-btn--secondary"
          onClick={() => fileInputRef.current?.click()}
          style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '8px 12px', fontSize: '0.84rem' }}
        >
          <Upload size={15} />
          <span>{t('uploadAudio', { defaultValue: 'Tải nhạc từ máy' })}</span>
        </button>

        {selectedMusic && (
          <button
            type="button"
            className="cp-btn cp-btn--danger"
            onClick={() => onSelectMusic(null)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 12px', fontSize: '0.84rem' }}
            title={t('removeMusic', { defaultValue: 'Gỡ nhạc' })}
          >
            <Trash2 size={15} />
            <span>{t('removeMusic', { defaultValue: 'Gỡ nhạc' })}</span>
          </button>
        )}
      </div>

      {bannerError && (
        <div role="alert" className="story-music-alert">
          {bannerError}
        </div>
      )}

      <input
        type="file"
        ref={fileInputRef}
        onChange={handleUploadAudio}
        accept="audio/mp3,audio/wav,audio/mpeg,audio/mp4,audio/*"
        hidden
      />

      <div className="story-music-list">
        {isLoading && visibleTracks.length === 0 ? (
          Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="story-music-skeleton" aria-hidden="true">
              <div className="story-music-skeleton-thumb" />
              <div className="story-music-skeleton-lines">
                <span />
                <span />
              </div>
            </div>
          ))
        ) : searchError && visibleTracks.length === 0 ? (
          <div className="story-music-empty-state">
            <p>{t('musicLoadError', { defaultValue: 'Không thể tải danh sách nhạc trực tuyến lúc này.' })}</p>
            <button type="button" className="story-music-retry-btn" onClick={reload}>
              <RotateCw size={14} />
              <span>{t('retryMusicSearch', { defaultValue: 'Thử lại' })}</span>
            </button>
          </div>
        ) : visibleTracks.length === 0 ? (
          <div className="story-music-empty-state">
            <p>{t('musicNoResults', { defaultValue: 'Không tìm thấy bài hát phù hợp. Hãy thử từ khóa khác!' })}</p>
          </div>
        ) : (
          visibleTracks.map(track => {
            const isSelected = selectedMusic?.id === track.id
            const isPlaying = playingTrackId === track.id
            const formattedDur = formatMusicDuration(track.durationSeconds)

            return (
              <div
                key={track.id}
                className={`story-music-item ${isSelected ? 'is-selected' : ''}`}
                onClick={() => handleSelectTrack(track)}
              >
                <div className="story-music-item-left">
                  <div className="story-music-cover-wrap">
                    {track.artworkUrl ? (
                      <img
                        src={track.artworkUrl}
                        alt=""
                        className="story-music-cover-img"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div className="story-music-cover-fallback">
                        <Disc3 size={18} />
                      </div>
                    )}
                    <button
                      type="button"
                      className={`story-music-play-overlay${isPlaying ? ' is-playing' : ''}`}
                      onClick={e => handleTogglePlayPreview(e, track)}
                      title={isPlaying ? t('pausePreview', { defaultValue: 'Dừng phát' }) : t('playPreview', { defaultValue: 'Nghe thử' })}
                      aria-label={isPlaying ? t('pausePreview', { defaultValue: 'Dừng phát' }) : t('playPreview', { defaultValue: 'Nghe thử' })}
                    >
                      {isPlaying ? <Pause size={15} /> : <Play size={15} style={{ marginLeft: '2px' }} />}
                    </button>
                  </div>

                  <div className="story-music-info">
                    <span className="story-music-title">{track.title}</span>
                    <span className="story-music-artist">
                      {track.artist}
                      {isSelected && selectedMusic?.duration
                        ? ` • ${formatPreciseAudioTime(selectedMusic.startTime || 0)}–${formatPreciseAudioTime((selectedMusic.startTime || 0) + selectedMusic.duration)}`
                        : formattedDur
                          ? ` • ${formattedDur}`
                          : ''}
                    </span>
                  </div>
                </div>

                <div className="story-music-actions">
                  {isPlaying && (
                    <div className="story-sound-waves" aria-hidden="true">
                      <span className="story-sound-bar" />
                      <span className="story-sound-bar" />
                      <span className="story-sound-bar" />
                      <span className="story-sound-bar" />
                    </div>
                  )}
                  <button
                    type="button"
                    className="story-music-trim-action-btn"
                    onClick={e => {
                      e.stopPropagation()
                      handleSelectTrack(track)
                    }}
                    title={t('trimMusicAction', { defaultValue: 'Cắt đoạn' })}
                    aria-label={t('trimMusicAction', { defaultValue: 'Cắt đoạn' })}
                  >
                    <Scissors size={14} />
                  </button>
                  {isSelected && (
                    <div className="story-music-selected-badge">
                      <Check size={15} />
                    </div>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
