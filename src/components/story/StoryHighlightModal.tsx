import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X, Sparkles, Check, Image as ImageIcon, Loader2, Play } from 'lucide-react'
import { storyApi } from '../../services/api/storyApi'
import type { Story, StoryHighlightSummary } from '../../types'
import { useTranslation } from 'react-i18next'
import { localizeServerMessage } from '../../utils/localizeServerMessage'

interface StoryHighlightModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
  editingHighlight?: StoryHighlightSummary | null
  initialStoryIds?: string[]
}

function isVideoCoverUrl(url?: string | null): boolean {
  if (!url) return false
  return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url)
}

const MODAL_EXIT_MS = 180

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export function StoryHighlightModal({
  isOpen,
  onClose,
  onSuccess,
  editingHighlight = null,
  initialStoryIds,
}: StoryHighlightModalProps) {
  const { t } = useTranslation('story')
  const isEditMode = Boolean(editingHighlight)
  const [isMounted, setIsMounted] = useState(isOpen)
  const [isClosing, setIsClosing] = useState(false)
  const [title, setTitle] = useState('')
  const [selectedStoryIds, setSelectedStoryIds] = useState<string[]>([])
  const [selectedCoverUrl, setSelectedCoverUrl] = useState<string | null>(null)
  const [archiveStories, setArchiveStories] = useState<Story[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen) {
      setIsMounted(true)
      setIsClosing(false)
      return
    }
    if (!isMounted) return
    if (prefersReducedMotion()) {
      setIsMounted(false)
      setIsClosing(false)
      return
    }
    setIsClosing(true)
    const timer = window.setTimeout(() => {
      setIsMounted(false)
      setIsClosing(false)
    }, MODAL_EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [isOpen, isMounted])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  useEffect(() => {
    if (!isOpen) return
    setTitle(editingHighlight?.title || '')
    setSelectedStoryIds(initialStoryIds || [])
    setSelectedCoverUrl(editingHighlight?.cover_url || null)
    setErrorMsg(null)
    setIsLoading(true)

    storyApi.getStoryArchive({ limit: 100 })
      .then(res => {
        if (res.success && Array.isArray(res.data)) {
          setArchiveStories(res.data)
          if (!editingHighlight && initialStoryIds && initialStoryIds.length > 0) {
            const firstMatch = res.data.find(s => initialStoryIds.includes(s.id))
            if (firstMatch?.media_url) {
              setSelectedCoverUrl(prev => prev || firstMatch.media_url)
            }
          }
        }
      })
      .catch(err => {
        console.warn('[StoryHighlightModal] Error loading archive:', err)
        setErrorMsg(t('loadArchiveError', { defaultValue: 'Không thể tải kho lưu trữ story.' }))
      })
      .finally(() => {
        setIsLoading(false)
      })
  }, [isOpen, editingHighlight, initialStoryIds, t])

  if (!isMounted || typeof document === 'undefined') return null

  const handleToggleStory = (story: Story) => {
    const isSelected = selectedStoryIds.includes(story.id)
    if (isSelected) {
      const next = selectedStoryIds.filter(id => id !== story.id)
      setSelectedStoryIds(next)
      if (selectedCoverUrl === story.media_url) {
        const remainingImage = archiveStories.find(s => next.includes(s.id) && s.media_type === 'image')
        const remainingAny = archiveStories.find(s => next.includes(s.id))
        setSelectedCoverUrl(remainingImage?.media_url || remainingAny?.media_url || null)
      }
    } else {
      const next = [...selectedStoryIds, story.id]
      setSelectedStoryIds(next)
      if (!selectedCoverUrl || (isVideoCoverUrl(selectedCoverUrl) && story.media_type === 'image')) {
        setSelectedCoverUrl(story.media_url || null)
      }
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanTitle = title.trim()
    if (!cleanTitle || selectedStoryIds.length === 0) return

    setIsSubmitting(true)
    setErrorMsg(null)

    try {
      if (isEditMode && editingHighlight) {
        const res = await storyApi.updateHighlight(editingHighlight.id, {
          title: cleanTitle,
          coverUrl: selectedCoverUrl,
          storyIds: selectedStoryIds,
        })
        if (res.success) {
          onSuccess()
          onClose()
        } else {
          setErrorMsg(localizeServerMessage((res as any).message) || t('updateHighlightError', { defaultValue: 'Không thể cập nhật Tin nổi bật.' }))
        }
      } else {
        const res = await storyApi.createHighlight({
          title: cleanTitle,
          coverUrl: selectedCoverUrl || undefined,
          storyIds: selectedStoryIds,
        })
        if (res.success) {
          onSuccess()
          onClose()
        } else {
          setErrorMsg(localizeServerMessage((res as any).message) || t('createHighlightError', { defaultValue: 'Không thể tạo Tin nổi bật.' }))
        }
      }
    } catch (err: any) {
      console.warn('[StoryHighlightModal] Save error:', err)
      setErrorMsg(localizeServerMessage(err?.message) || t('saveHighlightNetworkError', { defaultValue: 'Lỗi kết nối khi lưu Tin nổi bật.' }))
    } finally {
      setIsSubmitting(false)
    }
  }

  const formatDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr)
      return `${d.getDate()}/${d.getMonth() + 1}`
    } catch {
      return ''
    }
  }

  const coverIsVideo = isVideoCoverUrl(selectedCoverUrl)

  return createPortal(
    <div
      className={`story-highlight-modal-backdrop${isClosing ? ' is-closing' : ''}`}
      onClick={() => {
        if (!isSubmitting) onClose()
      }}
    >
      <div
        className={`story-highlight-modal-dialog${isClosing ? ' is-closing' : ''}`}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="highlight-modal-title"
      >
        <div className="story-highlight-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sparkles size={18} color="#ec4899" />
            <h3 id="highlight-modal-title">
              {isEditMode
                ? t('editHighlightTitle', { defaultValue: 'Chỉnh sửa Tin Nổi Bật' })
                : t('createHighlightTitle', { defaultValue: 'Tạo Tin Nổi Bật Mới' })}
            </h3>
          </div>
          <button
            type="button"
            className="icon-button"
            data-modal-close="true"
            style={{ width: '32px', height: '32px' }}
            onClick={onClose}
            aria-label={t('close', { defaultValue: 'Đóng' })}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
          <div className="story-highlight-modal-body">
            {errorMsg && (
              <div style={{ padding: '8px 12px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '10px', color: 'var(--sp-danger, #dc2626)', fontSize: '0.85rem' }}>
                {errorMsg}
              </div>
            )}

            <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
              <div
                style={{
                  width: '56px',
                  height: '56px',
                  borderRadius: '50%',
                  background: !coverIsVideo && selectedCoverUrl ? `url(${selectedCoverUrl}) center / cover no-repeat` : 'var(--surface-soft)',
                  border: '2px solid var(--line)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  overflow: 'hidden',
                  position: 'relative',
                }}
              >
                {coverIsVideo && selectedCoverUrl ? (
                  <video
                    src={selectedCoverUrl}
                    muted
                    playsInline
                    preload="metadata"
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : !selectedCoverUrl ? (
                  <ImageIcon size={22} color="var(--muted)" />
                ) : null}
              </div>

              <div style={{ flex: 1 }}>
                <label style={{ fontSize: '0.8rem', color: 'var(--muted)', display: 'block', marginBottom: '4px' }}>
                  {t('highlightNameLabel', { defaultValue: 'Tên Tin nổi bật:' })}
                </label>
                <input
                  type="text"
                  className="cp-input"
                  placeholder={t('highlightNamePlaceholder', { defaultValue: 'Nhập tên bộ sưu tập (ví dụ: Du lịch, Kỷ niệm)' })}
                  value={title}
                  maxLength={30}
                  onChange={e => setTitle(e.target.value)}
                  autoFocus
                  required
                />
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text)' }}>
                  {t('selectArchivedStories', { defaultValue: 'Chọn Story từ kho lưu trữ:' })}
                </span>
                <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                  {selectedStoryIds.length} {t('selected', { defaultValue: 'đã chọn' })}
                </span>
              </div>

              {isLoading ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '36px', gap: '8px', color: 'var(--muted)' }}>
                  <Loader2 size={20} className="animate-spin" />
                  <span>{t('loadingArchive', { defaultValue: 'Đang tải tin lưu trữ' })}</span>
                </div>
              ) : archiveStories.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '30px 16px', background: 'var(--surface-soft)', border: '1px solid var(--line)', borderRadius: '14px', color: 'var(--muted)', fontSize: '0.88rem' }}>
                  {t('noArchivedStories', { defaultValue: 'Bạn chưa có tin nào trong kho lưu trữ để tạo Tin nổi bật.' })}
                </div>
              ) : (
                <div className="story-archive-picker-grid">
                  {archiveStories.map(story => {
                    const isSelected = selectedStoryIds.includes(story.id)
                    const isCover = selectedCoverUrl === story.media_url
                    const thumb = story.media_url
                    return (
                      <div
                        key={story.id}
                        className={`story-archive-card ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => handleToggleStory(story)}
                      >
                        {story.media_type === 'video' ? (
                          <>
                            <video
                              src={story.media_url}
                              className="story-archive-thumb"
                              muted
                              playsInline
                              preload="metadata"
                            />
                            <span
                              style={{
                                position: 'absolute',
                                top: '6px',
                                left: '6px',
                                background: 'rgba(0,0,0,0.6)',
                                color: '#fff',
                                borderRadius: '999px',
                                width: '20px',
                                height: '20px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <Play size={10} fill="#fff" />
                            </span>
                          </>
                        ) : thumb ? (
                          <img
                            src={thumb}
                            alt="Story thumbnail"
                            className="story-archive-thumb"
                            decoding="async"
                            loading="lazy"
                          />
                        ) : (
                          <div
                            className="story-archive-thumb"
                            style={{
                              background: '#6366f1',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              padding: '8px',
                              color: '#fff',
                              fontSize: '0.72rem',
                              textAlign: 'center',
                            }}
                          >
                            Story
                          </div>
                        )}

                        <div className="story-archive-check">
                          <Check size={14} />
                        </div>

                        {isSelected && thumb && (
                          <button
                            type="button"
                            className={`story-cover-pill ${isCover ? 'is-cover' : ''}`}
                            onClick={e => {
                              e.stopPropagation()
                              setSelectedCoverUrl(thumb)
                            }}
                          >
                            {isCover
                              ? t('highlightCoverBadge', { defaultValue: 'Ảnh bìa' })
                              : t('setAsCover', { defaultValue: 'Đặt bìa' })}
                          </button>
                        )}

                        <span className="story-archive-date">
                          {formatDate(story.created_at)}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="story-highlight-modal-footer">
            <button
              type="button"
              className="cp-btn story-hl-btn story-hl-btn--cancel"
              onClick={onClose}
              disabled={isSubmitting}
            >
              <X size={15} aria-hidden="true" />
              <span>{t('cancel', { defaultValue: 'Hủy' })}</span>
            </button>
            <button
              type="submit"
              className="cp-btn cp-btn--primary story-hl-btn"
              data-modal-confirm="true"
              disabled={isSubmitting || !title.trim() || selectedStoryIds.length === 0}
            >
              {isSubmitting ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : isEditMode ? (
                <Check size={15} aria-hidden="true" />
              ) : (
                <Sparkles size={15} aria-hidden="true" />
              )}
              <span>
                {isEditMode
                  ? t('saveHighlightAction', { defaultValue: 'Lưu thay đổi' })
                  : t('createHighlightAction', { defaultValue: 'Tạo Tin Nổi Bật' })}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}
