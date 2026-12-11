import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X, Archive, Loader2, Play, Sparkles, Eye, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { storyApi } from '../../services/api/storyApi'
import { getStoredAuthSession } from '../../services/storage/authStorage'
import { StoryViewerOverlay } from './StoryViewerOverlay'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import type { Story, UserStoryGroup } from '../../types'

interface StoryArchiveModalProps {
  isOpen: boolean
  onClose: () => void
  onCreateHighlightFromStory?: (storyId: string) => void
}

const PAGE_SIZE = 24

export function StoryArchiveModal({
  isOpen,
  onClose,
  onCreateHighlightFromStory,
}: StoryArchiveModalProps) {
  const { t, i18n } = useTranslation('story')
  const currentUser = getStoredAuthSession()?.user
  const [stories, setStories] = useState<Story[]>([])
  const [total, setTotal] = useState(0)
  const [privacyFilter, setPrivacyFilter] = useState<'all' | 'public' | 'friends' | 'close_friends' | 'only_me'>('all')
  const [isLoading, setIsLoading] = useState(false)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [previewGroup, setPreviewGroup] = useState<UserStoryGroup | null>(null)
  const [pendingDeleteStory, setPendingDeleteStory] = useState<Story | null>(null)
  const [isDeletingStory, setIsDeletingStory] = useState(false)

  const loadSeqRef = useRef(0)
  const isMountedRef = useRef(true)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      loadSeqRef.current += 1
    }
  }, [])

  const loadArchive = useCallback(async (offset = 0, append = false) => {
    const seq = ++loadSeqRef.current
    if (append) setIsLoadingMore(true)
    else setIsLoading(true)
    setErrorMsg(null)
    try {
      const res = await storyApi.getStoryArchive({
        limit: PAGE_SIZE,
        offset,
        privacy: privacyFilter,
      })
      if (!isMountedRef.current || seq !== loadSeqRef.current) return
      if (res.success && Array.isArray(res.data)) {
        setStories(prev => (append ? [...prev, ...res.data] : res.data))
        setTotal(typeof res.total === 'number' ? res.total : res.data.length)
      }
    } catch (err: any) {
      if (!isMountedRef.current || seq !== loadSeqRef.current) return
      setErrorMsg(err?.message || t('loadArchiveError', { defaultValue: 'Không thể tải kho lưu trữ story.' }))
    } finally {
      if (isMountedRef.current && seq === loadSeqRef.current) {
        setIsLoading(false)
        setIsLoadingMore(false)
      }
    }
  }, [privacyFilter, t])

  useEffect(() => {
    if (!isOpen) {
      loadSeqRef.current += 1
      return
    }
    loadArchive(0, false)
  }, [isOpen, loadArchive])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !previewGroup) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, previewGroup, onClose])

  if (!isOpen || typeof document === 'undefined') return null

  const openStoryPreview = (story: Story) => {
    const startIdx = stories.findIndex(s => s.id === story.id)
    const ordered = startIdx > 0 ? [...stories.slice(startIdx), ...stories.slice(0, startIdx)] : stories
    setPreviewGroup({
      user_id: currentUser?.id || '',
      public_id: '',
      full_name: currentUser?.fullName || t('yourStory'),
      display_name: currentUser?.displayName || currentUser?.fullName || t('yourStory'),
      avatar_url: currentUser?.avatarUrl || '',
      items: ordered,
    })
  }

  const formatDate = (dateStr: string) => {
    try {
      return new Date(dateStr).toLocaleDateString(i18n.language || undefined, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    } catch {
      return ''
    }
  }

  const handleConfirmDeleteArchivedStory = async () => {
    if (!pendingDeleteStory || isDeletingStory) return
    const targetId = pendingDeleteStory.id
    setIsDeletingStory(true)
    setErrorMsg(null)
    try {
      await storyApi.deleteStory(targetId)
      setStories(prev => prev.filter(s => s.id !== targetId))
      setTotal(prev => Math.max(0, prev - 1))
      setPreviewGroup(prev =>
        prev
          ? { ...prev, items: prev.items.filter(i => i.id !== targetId) }
          : null,
      )
      window.dispatchEvent(new CustomEvent('story:refresh'))
      setPendingDeleteStory(null)
    } catch (err: any) {
      setErrorMsg(err?.message || t('deleteStoryError'))
    } finally {
      setIsDeletingStory(false)
    }
  }

  const filterOptions: Array<{ id: typeof privacyFilter; label: string }> = [
    { id: 'all', label: t('allTab', { defaultValue: 'Tất cả' }) },
    { id: 'public', label: t('privacyPublic', { defaultValue: 'Công khai' }) },
    { id: 'friends', label: t('privacyFriends', { defaultValue: 'Bạn bè' }) },
    { id: 'close_friends', label: t('privacyCloseFriends', { defaultValue: 'Bạn thân' }) },
    { id: 'only_me', label: t('privacyOnlyMe', { defaultValue: 'Chỉ mình tôi' }) },
  ]

  return createPortal(
    <>
      <div className="story-highlight-modal-backdrop" onClick={onClose}>
        <div
          className="story-highlight-modal-dialog"
          style={{ maxWidth: '640px' }}
          onClick={e => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="story-archive-modal-title"
        >
          <div className="story-highlight-modal-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Archive size={18} color="var(--primary)" />
              <h3 id="story-archive-modal-title">
                {t('archiveTitle', { defaultValue: 'Kho lưu trữ Tin 24h' })} ({total})
              </h3>
            </div>
            <button
              type="button"
              className="icon-button"
              style={{ width: '32px', height: '32px' }}
              onClick={onClose}
              aria-label={t('close', { defaultValue: 'Đóng' })}
            >
              <X size={16} />
            </button>
          </div>

          <div className="story-highlight-modal-body">
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {filterOptions.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  className={`drawer-tab-btn ${privacyFilter === opt.id ? 'is-active' : ''}`}
                  onClick={() => setPrivacyFilter(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {errorMsg && (
              <div style={{ padding: '8px 12px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '10px', color: 'var(--sp-danger, #dc2626)', fontSize: '0.85rem' }}>
                {errorMsg}
              </div>
            )}

            {isLoading ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '42px', gap: '8px', color: 'var(--muted)' }}>
                <Loader2 size={20} className="animate-spin" />
                <span>{t('loadingArchive', { defaultValue: 'Đang tải tin lưu trữ...' })}</span>
              </div>
            ) : stories.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '36px 16px', background: 'var(--surface-soft)', border: '1px solid var(--line)', borderRadius: '14px', color: 'var(--muted)', fontSize: '0.88rem' }}>
                {t('noArchivedStories', { defaultValue: 'Bạn chưa có tin nào trong kho lưu trữ.' })}
              </div>
            ) : (
              <>
                <div className="story-archive-picker-grid">
                  {stories.map(story => (
                    <div
                      key={story.id}
                      className="story-archive-card"
                      onClick={() => openStoryPreview(story)}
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
                              width: '22px',
                              height: '22px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Play size={11} fill="#fff" />
                          </span>
                        </>
                      ) : (
                        <img
                          src={story.media_url}
                          alt="Archived story"
                          className="story-archive-thumb"
                          decoding="async"
                          loading="lazy"
                        />
                      )}

                      {onCreateHighlightFromStory && (
                        <button
                          type="button"
                          className="story-archive-highlight-btn"
                          title={t('addToHighlight', { defaultValue: 'Thêm vào Tin nổi bật' })}
                          aria-label={t('addToHighlight', { defaultValue: 'Thêm vào Tin nổi bật' })}
                          onClick={e => {
                            e.stopPropagation()
                            onCreateHighlightFromStory(story.id)
                          }}
                        >
                          <Sparkles size={13} />
                        </button>
                      )}

                      <button
                        type="button"
                        className="story-archive-delete-btn"
                        style={!onCreateHighlightFromStory ? { right: '6px' } : undefined}
                        title={t('removeStory', { defaultValue: 'Gỡ tin' })}
                        aria-label={t('removeStory', { defaultValue: 'Gỡ tin' })}
                        onClick={e => {
                          e.stopPropagation()
                          setPendingDeleteStory(story)
                        }}
                      >
                        <Trash2 size={13} />
                      </button>

                      <span className="story-archive-date">
                        {formatDate(story.created_at)}
                      </span>
                      <span
                        style={{
                          position: 'absolute',
                          bottom: '6px',
                          right: '6px',
                          background: 'rgba(0,0,0,0.58)',
                          color: '#fff',
                          fontSize: '0.68rem',
                          padding: '2px 5px',
                          borderRadius: '6px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '3px',
                        }}
                      >
                        <Eye size={10} />
                        {story.views_count ?? 0}
                      </span>
                    </div>
                  ))}
                </div>

                {stories.length < total && (
                  <div style={{ textAlign: 'center', marginTop: '8px' }}>
                    <button
                      type="button"
                      className="cp-btn cp-btn--secondary"
                      disabled={isLoadingMore}
                      onClick={() => loadArchive(stories.length, true)}
                    >
                      {isLoadingMore && <Loader2 size={14} className="animate-spin" />}
                      <span>{t('loadMore', { defaultValue: 'Tải thêm' })}</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {previewGroup && (
        <StoryViewerOverlay
          initialGroup={previewGroup}
          allGroups={[previewGroup]}
          onClose={() => setPreviewGroup(null)}
          onStoryDeleted={deletedId => {
            setStories(prev => prev.filter(s => s.id !== deletedId))
            setTotal(prev => Math.max(0, prev - 1))
            setPreviewGroup(prev =>
              prev
                ? { ...prev, items: prev.items.filter(i => i.id !== deletedId) }
                : null,
            )
          }}
        />
      )}

      <ConfirmDialog
        dialog={
          pendingDeleteStory
            ? {
                title: t('removeStory', { defaultValue: 'Gỡ tin' }),
                description: t('deleteStoryConfirm'),
                confirmLabel: t('removeStory', { defaultValue: 'Gỡ tin' }),
                cancelLabel: t('cancel', { defaultValue: 'Hủy' }),
                tone: 'danger',
                onConfirm: handleConfirmDeleteArchivedStory,
              }
            : null
        }
        isWorking={isDeletingStory}
        onCancel={() => {
          if (!isDeletingStory) setPendingDeleteStory(null)
        }}
        onConfirm={handleConfirmDeleteArchivedStory}
      />
    </>,
    document.body,
  )
}
