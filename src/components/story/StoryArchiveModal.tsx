import '../../styles/story.css'
import '../../styles/story/studio-creator.css'
import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  Archive,
  ChevronDown,
  Eye,
  Globe,
  LayoutGrid,
  Loader2,
  Lock,
  Play,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react'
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
const MODAL_EXIT_MS = 180

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export function StoryArchiveModal({
  isOpen,
  onClose,
  onCreateHighlightFromStory,
}: StoryArchiveModalProps) {
  const { t, i18n } = useTranslation('story')
  const currentUser = getStoredAuthSession()?.user
  const [isMounted, setIsMounted] = useState(isOpen)
  const [isClosing, setIsClosing] = useState(false)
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
      if (e.key === 'Escape' && !previewGroup) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, previewGroup, onClose])

  if (!isMounted || typeof document === 'undefined') return null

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

  const filterOptions: Array<{
    id: typeof privacyFilter
    label: string
    icon: typeof LayoutGrid
  }> = [
    { id: 'all', label: t('allTab', { defaultValue: 'Tất cả' }), icon: LayoutGrid },
    { id: 'public', label: t('privacyPublic', { defaultValue: 'Công khai' }), icon: Globe },
    { id: 'friends', label: t('privacyFriends', { defaultValue: 'Bạn bè' }), icon: Users },
    { id: 'close_friends', label: t('privacyCloseFriends', { defaultValue: 'Bạn thân' }), icon: Star },
    { id: 'only_me', label: t('privacyOnlyMe', { defaultValue: 'Chỉ mình tôi' }), icon: Lock },
  ]

  return createPortal(
    <>
      <div
        className={`story-highlight-modal-backdrop${isClosing ? ' is-closing' : ''}`}
        onClick={() => {
          if (!isDeletingStory) onClose()
        }}
      >
        <div
          className={`story-highlight-modal-dialog${isClosing ? ' is-closing' : ''}`}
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
            <div className="story-archive-filters">
              {filterOptions.map(opt => {
                const Icon = opt.icon
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`drawer-tab-btn story-archive-filter-btn ${privacyFilter === opt.id ? 'is-active' : ''}`}
                    onClick={() => setPrivacyFilter(opt.id)}
                  >
                    <Icon size={14} aria-hidden="true" />
                    <span>{opt.label}</span>
                  </button>
                )
              })}
            </div>

            {errorMsg && (
              <div className="story-archive-error" role="alert">
                <AlertCircle size={16} aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            {isLoading ? (
              <div className="story-archive-state">
                <Loader2 size={20} className="animate-spin" aria-hidden="true" />
                <span>{t('loadingArchive', { defaultValue: 'Đang tải tin lưu trữ...' })}</span>
              </div>
            ) : stories.length === 0 ? (
              <div key={privacyFilter} className="story-archive-empty">
                <span className="story-archive-empty__icon" aria-hidden="true">
                  <Archive size={22} />
                </span>
                <p>{t('noArchivedStories', { defaultValue: 'Bạn chưa có tin nào trong kho lưu trữ.' })}</p>
              </div>
            ) : (
              <>
                <div key={privacyFilter} className="story-archive-picker-grid story-archive-content-in">
                  {stories.map(story => (
                    <div
                      key={story.id}
                      role="button"
                      tabIndex={0}
                      className="story-archive-card"
                      onClick={() => openStoryPreview(story)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          openStoryPreview(story)
                        }
                      }}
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
                      className="cp-btn cp-btn--secondary story-hl-btn"
                      disabled={isLoadingMore}
                      onClick={() => loadArchive(stories.length, true)}
                    >
                      {isLoadingMore ? (
                        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <ChevronDown size={14} aria-hidden="true" />
                      )}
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
