import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Music, Smile, Trash2, Loader2, Users, Star, Clock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AvatarFallback } from '../ui/AvatarFallback'
import { noteApi } from '../../services/api/noteApi'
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
  '🎧 Listening...',
  '🔥 Busy day',
  '🌙 Night owl',
]

const CURATED_NOTE_TRACKS: NoteMusicMeta[] = [
  { id: 'lo-fi-night', title: 'Night Owl Beats', artist: 'Chill Lo-Fi Vibes', emoji: '🎧' },
  { id: 'coffee-morning', title: 'Morning Espresso', artist: 'Acoustic Breeze', emoji: '☕' },
  { id: 'cyber-drive', title: 'Midnight Neon', artist: 'Synthwave Pulse', emoji: '🌆' },
  { id: 'rainy-day', title: 'Soft Rain & Piano', artist: 'Quiet Hours', emoji: '🌧️' },
  { id: 'sunny-walk', title: 'Golden Hour', artist: 'Indie Sunshine', emoji: '☀️' },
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
  const [activeTray, setActiveTray] = useState<'none' | 'music' | 'gif' | 'emoji'>('none')
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isRendered, setIsRendered] = useState(isOpen)
  const [isClosing, setIsClosing] = useState(false)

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
  }, [isOpen, existingNote])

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
    setIsSaving(true)
    try {
      const res = await noteApi.saveNote({
        content: trimmedContent,
        music,
        privacy,
      })
      if (res.success && res.note) {
        onSaved(res.note)
        pushToast?.(t('noteSavedToast', { defaultValue: 'Đã chia sẻ ghi chú!' }), 'info')
        onClose()
      }
    } catch (err: any) {
      pushToast?.(err?.message || t('noteSaveError', { defaultValue: 'Không thể lưu ghi chú!' }), 'error')
    } finally {
      setIsSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!existingNote || isDeleting || isSaving) return
    setIsDeleting(true)
    try {
      await noteApi.deleteMyNote()
      onDeleted()
      pushToast?.(t('noteDeletedToast', { defaultValue: 'Đã gỡ ghi chú!' }), 'info')
      onClose()
    } catch (err: any) {
      pushToast?.(err?.message || t('noteDeleteError', { defaultValue: 'Không thể gỡ ghi chú!' }), 'error')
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
            disabled={!canShare || isSaving || isDeleting}
            onClick={handleShare}
          >
            {isSaving ? <Loader2 size={15} className="animate-spin" /> : null}
            <span>{t('shareNoteBtn', { defaultValue: 'Chia sẻ' })}</span>
          </button>
        </header>

        <div className="note-creator-stage">
          <div className="note-editor-bubble-wrap">
            <div className="note-editor-bubble">
              {music && (
                <div className="note-music-chip">
                  <Music size={12} />
                  <span>{music.title} • {music.artist}</span>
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
                autoFocus
                className="note-editor-textarea"
                maxLength={MAX_NOTE_LENGTH}
                placeholder={t('shareThoughtPlaceholder', { defaultValue: 'Chia sẻ suy nghĩ...' })}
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
              className={`note-tool-circle-btn${activeTray === 'gif' ? ' is-active' : ''}`}
              title={t('noteQuickVibeBtn', { defaultValue: 'Trạng thái nhanh' })}
              aria-label={t('noteQuickVibeBtn', { defaultValue: 'Trạng thái nhanh' })}
              onClick={() => setActiveTray((prev) => (prev === 'gif' ? 'none' : 'gif'))}
            >
              <span className="note-gif-badge">GIF</span>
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
            <div className="note-subpicker-card">
              {CURATED_NOTE_TRACKS.map((track) => {
                const isSelected = music?.id === track.id
                return (
                  <button
                    key={track.id}
                    type="button"
                    className={`note-track-row${isSelected ? ' is-selected' : ''}`}
                    onClick={() => {
                      setMusic(isSelected ? null : track)
                      setActiveTray('none')
                    }}
                  >
                    <span className="note-track-emoji">{track.emoji || '🎵'}</span>
                    <div className="note-track-meta">
                      <strong>{track.title}</strong>
                      <small>{track.artist}</small>
                    </div>
                  </button>
                )
              })}
            </div>
          )}

          {activeTray === 'gif' && (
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
