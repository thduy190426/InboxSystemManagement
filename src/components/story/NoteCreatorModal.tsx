import '../../styles/story/studio-creator.css'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Music, Smile, Sparkles, Trash2, Loader2, Users, Star, Clock, Search, Play, Pause, Check, Disc3, RotateCw, Send } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AvatarFallback } from '../ui/AvatarFallback'
import { noteApi } from '../../services/api/noteApi'
import { useMusicCatalogSearch } from '../../hooks/useMusicCatalogSearch'
import { MUSIC_CATEGORIES, formatMusicDuration } from '../../services/api/musicApi'
import type { NoteMusicMeta, UserNoteItem } from '../../types'
import type { AuthUser } from '../../services/api/authApi'

interface NoteCreatorModalProps {
  isOpen: boolean
  currentUser?: AuthUser | null
  existingNote: UserNoteItem | null
  onClose: () => void
  onSaved: (note: UserNoteItem) => void
  onDeleted: () => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

const MAX_NOTE_LENGTH = 60

const QUICK_EMOJIS = ['😊', '😂', '❤️', '🔥', '☕', '🎧', '✨', '🌙', '💻', '🥳', '😴', '🫶']

const QUICK_VIBE_TAGS = [
  '✨ Chill vibes',
  '☕ Coffee time',
  '💻 Deep focus',
  '🎧 Listening',
  '🔥 Busy day',
  '🌙 Night owl',
]

export function NoteCreatorModal({
  isOpen,
  currentUser,
  existingNote,
  onClose,
  onSaved,
  onDeleted,
  pushToast,
}: NoteCreatorModalProps) {
  const { t } = useTranslation('story')
  const [content, setContent] = useState('')
  const [music, setMusic] = useState<NoteMusicMeta | null>(null)
  const [privacy, setPrivacy] = useState<'friends' | 'close_friends'>('friends')
  const [activeTray, setActiveTray] = useState<'none' | 'music' | 'vibe' | 'emoji'>('none')
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isRendered, setIsRendered] = useState(isOpen)
  const [isClosing, setIsClosing] = useState(false)

  const {
    query: musicQuery,
    setQuery: setMusicQuery,
    category: musicCategory,
    setCategory: setMusicCategory,
    tracks: remoteMusicTracks,
    isLoading: isMusicLoading,
    error: musicLoadError,
    reload: reloadMusic,
    playingTrackId,
    audioError: musicAudioError,
    setAudioError: setMusicAudioError,
    togglePreview,
    stopPreview,
  } = useMusicCatalogSearch({
    enabled: isOpen && activeTray === 'music',
    limit: 15,
  })

  useEffect(() => {
    if (isOpen) {
      setIsRendered(true)
      setIsClosing(false)
      return
    }
    if (isRendered) {
      setIsClosing(true)
      const timer = window.setTimeout(() => {
        setIsRendered(false)
        setIsClosing(false)
      }, 180)
      return () => window.clearTimeout(timer)
    }
  }, [isOpen, isRendered])

  useEffect(() => {
    if (!isOpen) return
    setContent(existingNote?.content || '')
    setMusic(existingNote?.music || null)
    setPrivacy(existingNote?.privacy === 'close_friends' ? 'close_friends' : 'friends')
    setActiveTray('none')
    setMusicQuery('')
    setMusicAudioError(null)
  }, [isOpen, existingNote, setMusicQuery, setMusicAudioError])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving && !isDeleting) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isSaving, isDeleting, onClose])

  if (!isRendered || typeof document === 'undefined') return null

  const trimmedContent = content.trim()
  const canShare = Boolean(trimmedContent || music)

  const handleShare = async () => {
    if (!canShare || isSaving || isDeleting) return
    stopPreview()
    setIsSaving(true)
    try {
      const res = await noteApi.saveNote({
        content: trimmedContent,
        music,
        privacy,
      })
      if (res.success && res.note) {
        onSaved(res.note)
        pushToast?.(t('noteSavedToast', { defaultValue: 'Đã chia sẻ ghi chú' }), 'info')
        onClose()
      }
    } catch (err: any) {
      pushToast?.(err?.message || t('noteSaveError', { defaultValue: 'Không thể lưu ghi chú' }), 'error')
    } finally {
      setIsSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!existingNote || isDeleting || isSaving) return
    stopPreview()
    setIsDeleting(true)
    try {
      await noteApi.deleteMyNote()
      onDeleted()
      pushToast?.(t('noteDeletedToast', { defaultValue: 'Đã gỡ ghi chú' }), 'info')
      onClose()
    } catch (err: any) {
      pushToast?.(err?.message || t('noteDeleteError', { defaultValue: 'Không thể gỡ ghi chú' }), 'error')
    } finally {
      setIsDeleting(false)
    }
  }

  const appendToken = (token: string) => {
    setContent((prev) => {
      const next = prev ? `${prev} ${token}` : token
      return next.slice(0, MAX_NOTE_LENGTH)
    })
  }

  return createPortal(
    <div
      className={`note-modal-backdrop${isClosing ? ' is-exiting' : ''}`}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving && !isDeleting) onClose()
      }}
    >
      <div
        className={`note-creator-dialog${isClosing ? ' is-exiting' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="note-creator-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="note-creator-header">
          <button
            type="button"
            className="note-header-close-btn"
            data-modal-close="true"
            onClick={onClose}
            disabled={isSaving || isDeleting}
            aria-label={t('close', { defaultValue: 'Đóng' })}
          >
            <X size={22} />
          </button>
          <h3 id="note-creator-title">{t('newNoteTitle', { defaultValue: 'Ghi chú mới' })}</h3>
          <button
            type="button"
            className={`note-share-btn${canShare ? ' is-ready' : ''}`}
            data-modal-confirm="true"
            disabled={!canShare || isSaving || isDeleting}
            onClick={handleShare}
          >
            {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Send size={14} />}
            <span>{t('shareNoteBtn', { defaultValue: 'Chia sẻ' })}</span>
          </button>
        </header>

        <div className="note-creator-stage">
          <div className="note-editor-bubble-wrap">
            <div className="note-editor-bubble">
              {music && (
                <div className="note-music-chip">
                  {music.artworkUrl ? (
                    <img src={music.artworkUrl} alt="" className="note-music-chip-art" loading="lazy" decoding="async" />
                  ) : (
                    <Music size={12} />
                  )}
                  <span>{music.title}{music.artist ? ` • ${music.artist}` : ''}</span>
                  <button
                    type="button"
                    className="note-music-clear-btn"
                    onClick={() => setMusic(null)}
                    aria-label={t('removeMusic', { defaultValue: 'Gỡ nhạc' })}
                  >
                    <X size={11} />
                  </button>
                </div>
              )}
              <textarea
                className="note-editor-textarea"
                maxLength={MAX_NOTE_LENGTH}
                placeholder={t('shareThoughtPlaceholder', { defaultValue: 'Chia sẻ suy nghĩ' })}
                rows={2}
                value={content}
                onChange={(e) => setContent(e.target.value.slice(0, MAX_NOTE_LENGTH))}
              />
              <span className="note-char-counter">
                {content.length}/{MAX_NOTE_LENGTH}
              </span>
            </div>
            <span className="note-bubble-dot note-bubble-dot--lg" aria-hidden="true" />
            <span className="note-bubble-dot note-bubble-dot--sm" aria-hidden="true" />
          </div>

          <div className="note-creator-avatar-wrap">
            <AvatarFallback
              className="note-creator-avatar"
              name={currentUser?.fullName || t('yourStory')}
              src={currentUser?.avatarUrl || ''}
            />
          </div>

          <div className="note-creator-tools">
            <button
              type="button"
              className={`note-tool-circle-btn${activeTray === 'music' || music ? ' is-active' : ''}`}
              title={t('musicTitle', { defaultValue: 'Nhạc nền' })}
              aria-label={t('musicTitle', { defaultValue: 'Nhạc nền' })}
              onClick={() => setActiveTray((prev) => (prev === 'music' ? 'none' : 'music'))}
            >
              <Music size={19} />
            </button>
            <button
              type="button"
              className={`note-tool-circle-btn${activeTray === 'vibe' ? ' is-active' : ''}`}
              title={t('noteQuickVibeBtn', { defaultValue: 'Trạng thái nhanh' })}
              aria-label={t('noteQuickVibeBtn', { defaultValue: 'Trạng thái nhanh' })}
              onClick={() => setActiveTray((prev) => (prev === 'vibe' ? 'none' : 'vibe'))}
            >
              <Sparkles size={19} />
            </button>
            <button
              type="button"
              className={`note-tool-circle-btn${activeTray === 'emoji' ? ' is-active' : ''}`}
              title={t('noteEmojiBtn', { defaultValue: 'Biểu tượng cảm xúc' })}
              aria-label={t('noteEmojiBtn', { defaultValue: 'Biểu tượng cảm xúc' })}
              onClick={() => setActiveTray((prev) => (prev === 'emoji' ? 'none' : 'emoji'))}
            >
              <Smile size={19} />
            </button>
          </div>

          {activeTray === 'music' && (
            <div className="note-subpicker-card note-music-picker">
              <div className="note-music-search-box">
                <Search size={14} className="note-music-search-icon" />
                <input
                  type="text"
                  className="note-music-search-input"
                  value={musicQuery}
                  onChange={(e) => setMusicQuery(e.target.value)}
                  placeholder={t('musicSearchPlaceholder', { defaultValue: 'Tìm tên bài hát, ca sĩ' })}
                  aria-label={t('musicSearchPlaceholder', { defaultValue: 'Tìm tên bài hát, ca sĩ' })}
                />
                {musicQuery && (
                  <button
                    type="button"
                    className="note-music-search-clear"
                    onClick={() => setMusicQuery('')}
                    aria-label={t('clearSearch', { defaultValue: 'Xóa từ khóa' })}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              {!musicQuery.trim() && (
                <div className="note-music-categories" role="tablist">
                  {MUSIC_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      role="tab"
                      aria-selected={musicCategory === cat.id}
                      className={`note-music-cat-pill${musicCategory === cat.id ? ' is-active' : ''}`}
                      onClick={() => setMusicCategory(cat.id)}
                    >
                      {t(cat.labelKey, { defaultValue: cat.defaultLabel })}
                    </button>
                  ))}
                </div>
              )}

              {musicAudioError && (
                <div className="note-music-error" role="alert">
                  {musicAudioError}
                </div>
              )}

              <div className="note-music-list">
                {isMusicLoading && remoteMusicTracks.length === 0 ? (
                  Array.from({ length: 3 }).map((_, idx) => (
                    <div key={idx} className="note-music-skeleton" aria-hidden="true">
                      <div className="note-music-skeleton-art" />
                      <div className="note-music-skeleton-text">
                        <span />
                        <span />
                      </div>
                    </div>
                  ))
                ) : musicLoadError && remoteMusicTracks.length === 0 ? (
                  <div className="note-music-empty">
                    <p>{t('musicLoadError', { defaultValue: 'Không thể tải danh sách nhạc trực tuyến lúc này.' })}</p>
                    <button type="button" className="note-music-retry-btn" onClick={reloadMusic}>
                      <RotateCw size={13} />
                      <span>{t('retryMusicSearch', { defaultValue: 'Thử lại' })}</span>
                    </button>
                  </div>
                ) : remoteMusicTracks.length === 0 ? (
                  <div className="note-music-empty">
                    <p>{t('musicNoResults', { defaultValue: 'Không tìm thấy bài hát phù hợp. Hãy thử từ khóa khác.' })}</p>
                  </div>
                ) : (
                  remoteMusicTracks.map((track) => {
                    const isSelected = music?.id === track.id
                    const isPlaying = playingTrackId === track.id
                    const dur = formatMusicDuration(track.durationSeconds)
                    return (
                      <div
                        key={track.id}
                        role="button"
                        tabIndex={0}
                        className={`note-track-row${isSelected ? ' is-selected' : ''}`}
                        onClick={() => {
                          stopPreview()
                          setMusic(
                            isSelected
                              ? null
                              : {
                                  id: track.id,
                                  title: track.title,
                                  artist: track.artist,
                                  emoji: '🎵',
                                  previewUrl: track.previewUrl,
                                  artworkUrl: track.artworkUrl ?? undefined,
                                  durationSeconds: track.durationSeconds ?? undefined,
                                  source: track.source,
                                },
                          )
                          setActiveTray('none')
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            e.currentTarget.click()
                          }
                        }}
                      >
                        <div className="note-track-cover-wrap">
                          {track.artworkUrl ? (
                            <img src={track.artworkUrl} alt="" className="note-track-cover-img" loading="lazy" decoding="async" />
                          ) : (
                            <div className="note-track-cover-fallback">
                              <Disc3 size={15} />
                            </div>
                          )}
                          <button
                            type="button"
                            className={`note-track-preview-btn${isPlaying ? ' is-playing' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              togglePreview(
                                track.id,
                                track.previewUrl,
                                t('audioPreviewError', { defaultValue: 'Không thể phát bản nhạc này. Vui lòng thử bản khác hoặc tải lên từ thiết bị.' }),
                              )
                            }}
                            aria-label={isPlaying ? t('pausePreview', { defaultValue: 'Dừng phát' }) : t('playPreview', { defaultValue: 'Nghe thử' })}
                            title={isPlaying ? t('pausePreview', { defaultValue: 'Dừng phát' }) : t('playPreview', { defaultValue: 'Nghe thử' })}
                          >
                            {isPlaying ? <Pause size={12} /> : <Play size={12} style={{ marginLeft: '1px' }} />}
                          </button>
                        </div>

                        <div className="note-track-meta">
                          <strong>{track.title}</strong>
                          <small>
                            {track.artist}
                            {dur ? ` • ${dur}` : ''}
                          </small>
                        </div>

                        <div className="note-track-trailing">
                          {isPlaying && (
                            <div className="story-sound-waves" aria-hidden="true">
                              <span className="story-sound-bar" />
                              <span className="story-sound-bar" />
                              <span className="story-sound-bar" />
                            </div>
                          )}
                          {isSelected && <Check size={15} className="note-track-check" />}
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          )}

          {activeTray === 'vibe' && (
            <div className="note-subpicker-chips">
              {QUICK_VIBE_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className="note-vibe-chip"
                  onClick={() => {
                    setContent(tag.slice(0, MAX_NOTE_LENGTH))
                    setActiveTray('none')
                  }}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}

          {activeTray === 'emoji' && (
            <div className="note-subpicker-emojis">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="note-emoji-btn"
                  onClick={() => appendToken(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>

        <footer className="note-creator-footer">
          <div className="note-footer-meta">
            <button
              type="button"
              className="note-privacy-pill"
              onClick={() =>
                setPrivacy((prev) => (prev === 'friends' ? 'close_friends' : 'friends'))
              }
            >
              {privacy === 'close_friends' ? (
                <>
                  <Star size={13} color="#10b981" fill="#10b981" />
                  <span>{t('privacyCloseFriends', { defaultValue: 'Bạn thân' })}</span>
                </>
              ) : (
                <>
                  <Users size={13} />
                  <span>{t('privacyFriends', { defaultValue: 'Bạn bè' })}</span>
                </>
              )}
            </button>
            <span className="note-ttl-hint">
              <Clock size={12} />
              <span>{t('noteVisible24h', { defaultValue: 'Hiển thị trong 24 giờ' })}</span>
            </span>
          </div>

          {existingNote && (
            <button
              type="button"
              className="note-delete-btn"
              disabled={isDeleting || isSaving}
              onClick={handleDelete}
            >
              {isDeleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
              <span>{t('deleteNoteBtn', { defaultValue: 'Xóa ghi chú' })}</span>
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  )
}
