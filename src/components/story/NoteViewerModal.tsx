import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X, Music, Send, Loader2, Clock, Play, Pause } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AvatarFallback } from '../ui/AvatarFallback'
import { noteApi } from '../../services/api/noteApi'
import type { UserNoteItem } from '../../types'

interface NoteViewerModalProps {
  note: UserNoteItem | null
  onClose: () => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

export function NoteViewerModal({ note, onClose, pushToast }: NoteViewerModalProps) {
  const { t } = useTranslation('story')
  const [replyText, setReplyText] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [visibleNote, setVisibleNote] = useState<UserNoteItem | null>(note)
  const [isClosing, setIsClosing] = useState(false)
  const [isPlayingMusic, setIsPlayingMusic] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.onended = null
      audioRef.current.onerror = null
    }
    setIsPlayingMusic(false)
  }

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.src = ''
      }
    }
  }, [])

  useEffect(() => {
    stopAudio()
  }, [note?.id])

  useEffect(() => {
    if (note) {
      setVisibleNote(note)
      setIsClosing(false)
      setReplyText('')
      return
    }
    if (visibleNote) {
      setIsClosing(true)
      const timer = window.setTimeout(() => {
        setVisibleNote(null)
        setIsClosing(false)
      }, 180)
      return () => window.clearTimeout(timer)
    }
  }, [note, visibleNote])

  useEffect(() => {
    if (!note) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSending) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [note, isSending, onClose])

  if (!visibleNote || typeof document === 'undefined') return null

  const activeNote = visibleNote
  const authorName = activeNote.display_name || activeNote.full_name
  const remainingMs = new Date(activeNote.expires_at).getTime() - Date.now()
  const remainingHours = Math.max(1, Math.floor(remainingMs / (60 * 60 * 1000)))

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = replyText.trim()
    if (!trimmed || isSending) return
    setIsSending(true)
    try {
      await noteApi.replyToNote(activeNote.id, trimmed)
      pushToast?.(t('noteReplySent', { defaultValue: 'Đã gửi phản hồi ghi chú!' }), 'info')
      onClose()
    } catch (err: any) {
      pushToast?.(err?.message || t('replyError', { defaultValue: 'Không thể gửi phản hồi' }), 'error')
    } finally {
      setIsSending(false)
    }
  }

  return createPortal(
    <div
      className={`note-modal-backdrop${isClosing ? ' is-exiting' : ''}`}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSending) onClose()
      }}
    >
      <div
        className={`note-viewer-dialog${isClosing ? ' is-exiting' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="note-viewer-author"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="note-header-close-btn note-viewer-close-btn"
          onClick={onClose}
          aria-label={t('close', { defaultValue: 'Đóng' })}
        >
          <X size={20} />
        </button>

        <div className="note-viewer-body">
          <div className="note-editor-bubble-wrap">
            <div className="note-editor-bubble note-viewer-bubble">
              {activeNote.music && (
                <div className={`note-music-chip${activeNote.music.previewUrl ? ' is-playable' : ''}`}>
                  {activeNote.music.artworkUrl ? (
                    <img src={activeNote.music.artworkUrl} alt="" className="note-music-chip-art" loading="lazy" decoding="async" />
                  ) : (
                    <Music size={12} />
                  )}
                  <span>
                    {activeNote.music.title}
                    {activeNote.music.artist ? ` • ${activeNote.music.artist}` : ''}
                  </span>
                  {activeNote.music.previewUrl && (
                    <button
                      type="button"
                      className="note-music-play-btn"
                      onClick={() => {
                        const previewUrl = activeNote.music?.previewUrl
                        if (!previewUrl) return
                        if (isPlayingMusic) {
                          stopAudio()
                          return
                        }
                        if (!audioRef.current) {
                          audioRef.current = new Audio()
                        }
                        const audio = audioRef.current
                        audio.pause()
                        audio.src = previewUrl
                        audio.onended = () => setIsPlayingMusic(false)
                        audio.onerror = () => {
                          setIsPlayingMusic(false)
                          pushToast?.(
                            t('audioPreviewError', { defaultValue: 'Không thể phát bản nhạc này. Vui lòng thử bản khác hoặc tải lên từ thiết bị.' }),
                            'error',
                          )
                        }
                        audio
                          .play()
                          .then(() => setIsPlayingMusic(true))
                          .catch(() => setIsPlayingMusic(false))
                      }}
                      aria-label={isPlayingMusic ? t('pausePreview', { defaultValue: 'Dừng phát' }) : t('playPreview', { defaultValue: 'Nghe thử' })}
                      title={isPlayingMusic ? t('pausePreview', { defaultValue: 'Dừng phát' }) : t('playPreview', { defaultValue: 'Nghe thử' })}
                    >
                      {isPlayingMusic ? <Pause size={11} /> : <Play size={11} style={{ marginLeft: '1px' }} />}
                    </button>
                  )}
                </div>
              )}
              {activeNote.content && <p className="note-viewer-text">{activeNote.content}</p>}
            </div>
            <span className="note-bubble-dot note-bubble-dot--lg" aria-hidden="true" />
            <span className="note-bubble-dot note-bubble-dot--sm" aria-hidden="true" />
          </div>

          <div className="note-creator-avatar-wrap">
            <AvatarFallback
              className="note-creator-avatar"
              name={authorName}
              src={activeNote.avatar_url || ''}
            />
          </div>

          <strong id="note-viewer-author" className="note-viewer-name">{authorName}</strong>
          <small className="note-viewer-meta">
            <Clock size={12} />
            <span>{t('expiresInHours', { hours: remainingHours, defaultValue: `Còn ${remainingHours}g` })}</span>
          </small>

          <form className="note-reply-form" onSubmit={handleSendReply}>
            <input
              type="text"
              className="note-reply-input"
              placeholder={t('noteReplyPlaceholder', { defaultValue: 'Gửi tin nhắn trả lời ghi chú...' })}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
            />
            <button
              type="submit"
              className="note-reply-send-btn"
              disabled={!replyText.trim() || isSending}
              aria-label={t('send', { defaultValue: 'Gửi' })}
            >
              {isSending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            </button>
          </form>
        </div>
      </div>
    </div>,
    document.body,
  )
}
