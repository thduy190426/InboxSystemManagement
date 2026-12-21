import '../../styles/story.css'
import '../../styles/story/studio-creator.css'
import { useState, useEffect, useCallback } from 'react'
import { Plus, Loader2, Bookmark, Archive, Pencil, Trash2 } from 'lucide-react'
import { storyApi } from '../../services/api/storyApi'
import type { StoryHighlightSummary, UserStoryGroup } from '../../types'
import { StoryHighlightModal } from './StoryHighlightModal'
import { StoryArchiveModal } from './StoryArchiveModal'
import { StoryViewerOverlay } from './StoryViewerOverlay'
import { ConfirmDialog, type ConfirmDialogState } from '../ui/ConfirmDialog'
import { useTranslation } from 'react-i18next'

interface StoryHighlightBarProps {
  userId?: number
  isOwnProfile?: boolean
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

function isVideoCoverUrl(url?: string | null): boolean {
  if (!url) return false
  return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url)
}

export function StoryHighlightBar({
  userId,
  isOwnProfile = true,
  pushToast,
}: StoryHighlightBarProps) {
  const { t } = useTranslation('story')
  const [highlights, setHighlights] = useState<StoryHighlightSummary[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isArchiveOpen, setIsArchiveOpen] = useState(false)
  const [editingHighlight, setEditingHighlight] = useState<StoryHighlightSummary | null>(null)
  const [initialModalStoryIds, setInitialModalStoryIds] = useState<string[] | undefined>(undefined)
  const [activeStoryGroup, setActiveStoryGroup] = useState<UserStoryGroup | null>(null)
  const [loadingHighlightId, setLoadingHighlightId] = useState<string | null>(null)
  const [confirmDeleteDialog, setConfirmDeleteDialog] = useState<ConfirmDialogState | null>(null)
  const [isDeletingHighlight, setIsDeletingHighlight] = useState(false)

  const loadHighlights = useCallback(async () => {
    setIsLoading(true)
    try {
      const res = await storyApi.getHighlights(userId)
      if (res.success && res.data) {
        setHighlights(res.data)
      }
    } catch (err) {
      console.warn('[StoryHighlightBar] Error loading highlights:', err)
    } finally {
      setIsLoading(false)
    }
  }, [userId])

  useEffect(() => {
    loadHighlights()
  }, [loadHighlights])

  const handleOpenHighlight = async (highlight: StoryHighlightSummary) => {
    setLoadingHighlightId(highlight.id)
    try {
      const res = await storyApi.getHighlightById(highlight.id)
      if (res.success && res.data?.storyGroup && res.data.storyGroup.items?.length > 0) {
        setActiveStoryGroup(res.data.storyGroup)
      } else if (pushToast) {
        pushToast(t('highlightEmptyNotice', { defaultValue: 'Tin nổi bật này hiện không có nội dung khả dụng.' }), 'info')
      }
    } catch (err: any) {
      console.warn('[StoryHighlightBar] Failed to play highlight:', err)
      if (pushToast) {
        pushToast(err?.message || t('highlightLoadError', { defaultValue: 'Không thể mở Tin nổi bật này.' }), 'error')
      }
    } finally {
      setLoadingHighlightId(null)
    }
  }

  const handleEditHighlight = async (e: React.MouseEvent, highlight: StoryHighlightSummary) => {
    e.stopPropagation()
    setLoadingHighlightId(highlight.id)
    try {
      const res = await storyApi.getHighlightById(highlight.id)
      const existingIds = res.data?.storyGroup?.items?.map(i => i.id) || []
      setEditingHighlight(highlight)
      setInitialModalStoryIds(existingIds)
      setIsModalOpen(true)
    } catch (err: any) {
      if (pushToast) {
        pushToast(err?.message || t('highlightLoadError', { defaultValue: 'Không thể tải Tin nổi bật để chỉnh sửa.' }), 'error')
      }
    } finally {
      setLoadingHighlightId(null)
    }
  }

  const handleRequestDeleteHighlight = (e: React.MouseEvent, highlight: StoryHighlightSummary) => {
    e.stopPropagation()
    setConfirmDeleteDialog({
      title: t('deleteHighlightTitle', { defaultValue: 'Xóa Tin nổi bật' }),
      description: t('deleteHighlightConfirm', {
        title: highlight.title,
        defaultValue: `Bạn có chắc chắn muốn xóa bộ sưu tập "${highlight.title}"? Các tin gốc vẫn được giữ lại trong Kho lưu trữ.`,
      }),
      confirmLabel: t('deleteAction', { defaultValue: 'Xóa' }),
      cancelLabel: t('cancel', { defaultValue: 'Hủy' }),
      tone: 'danger',
      onConfirm: async () => {
        setIsDeletingHighlight(true)
        try {
          await storyApi.deleteHighlight(highlight.id)
          setHighlights(prev => prev.filter(h => h.id !== highlight.id))
          if (pushToast) {
            pushToast(t('deleteHighlightSuccess', { defaultValue: 'Đã xóa Tin nổi bật!' }), 'info')
          }
          setConfirmDeleteDialog(null)
        } catch (err: any) {
          if (pushToast) {
            pushToast(err?.message || t('deleteHighlightError', { defaultValue: 'Không thể xóa Tin nổi bật!' }), 'error')
          }
        } finally {
          setIsDeletingHighlight(false)
        }
      },
    })
  }

  if (!isOwnProfile && highlights.length === 0 && !isLoading) {
    return null
  }

  return (
    <div className="story-highlights-bar-container">
      <div className="story-highlights-bar">
        {isOwnProfile && (
          <>
            <button
              type="button"
              className="story-highlight-bubble-wrap"
              onClick={() => {
                setEditingHighlight(null)
                setInitialModalStoryIds(undefined)
                setIsModalOpen(true)
              }}
              title={t('addNewHighlight', { defaultValue: 'Thêm Tin nổi bật mới' })}
            >
              <div className="story-highlight-add-ring">
                <Plus size={24} />
              </div>
              <span className="story-highlight-title">
                {t('newHighlight', { defaultValue: 'Mới' })}
              </span>
            </button>

            <button
              type="button"
              className="story-highlight-bubble-wrap"
              onClick={() => setIsArchiveOpen(true)}
              title={t('archiveTitle', { defaultValue: 'Kho lưu trữ Tin 24h' })}
            >
              <div className="story-highlight-add-ring">
                <Archive size={20} />
              </div>
              <span className="story-highlight-title">
                {t('archiveShort', { defaultValue: 'Lưu trữ' })}
              </span>
            </button>
          </>
        )}

        {highlights.map(hl => {
          const isLoadingThis = loadingHighlightId === hl.id
          const isVideoCover = isVideoCoverUrl(hl.cover_url)
          return (
            <div key={hl.id} className="story-highlight-item-slot">
              <button
                type="button"
                className="story-highlight-bubble-wrap"
                onClick={() => handleOpenHighlight(hl)}
                disabled={isLoadingThis}
                title={`${hl.title} (${hl.story_count} ${t('storiesCount', { defaultValue: 'tin' })})`}
              >
                <div className="story-highlight-ring">
                  {isLoadingThis ? (
                    <div className="story-highlight-icon-fallback">
                      <Loader2 size={20} className="animate-spin" />
                    </div>
                  ) : hl.cover_url ? (
                    isVideoCover ? (
                      <video
                        src={hl.cover_url}
                        className="story-highlight-cover"
                        muted
                        playsInline
                        preload="metadata"
                      />
                    ) : (
                      <img
                        src={hl.cover_url}
                        alt={hl.title}
                        className="story-highlight-cover"
                        decoding="async"
                        loading="lazy"
                      />
                    )
                  ) : (
                    <div className="story-highlight-icon-fallback">
                      <Bookmark size={20} />
                    </div>
                  )}
                </div>
                <span className="story-highlight-title">{hl.title}</span>
              </button>

              {isOwnProfile && (
                <div className="story-highlight-owner-actions">
                  <button
                    type="button"
                    className="story-highlight-mini-btn"
                    onClick={e => handleEditHighlight(e, hl)}
                    title={t('editHighlightTitle', { defaultValue: 'Chỉnh sửa Tin Nổi Bật' })}
                    aria-label={t('editHighlightTitle', { defaultValue: 'Chỉnh sửa Tin Nổi Bật' })}
                  >
                    <Pencil size={11} />
                  </button>
                  <button
                    type="button"
                    className="story-highlight-mini-btn is-danger"
                    onClick={e => handleRequestDeleteHighlight(e, hl)}
                    title={t('deleteHighlightTitle', { defaultValue: 'Xóa Tin nổi bật' })}
                    aria-label={t('deleteHighlightTitle', { defaultValue: 'Xóa Tin nổi bật' })}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              )}
            </div>
          )
        })}

        {isLoading && highlights.length === 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '16px 8px', color: 'var(--muted)', fontSize: '0.82rem' }}>
            <Loader2 size={16} className="animate-spin" />
            <span>{t('loadingHighlights', { defaultValue: 'Đang tải tin nổi bật...' })}</span>
          </div>
        )}
      </div>

      <StoryHighlightModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false)
          setEditingHighlight(null)
          setInitialModalStoryIds(undefined)
        }}
        onSuccess={loadHighlights}
        editingHighlight={editingHighlight}
        initialStoryIds={initialModalStoryIds}
      />

      {isOwnProfile && (
        <StoryArchiveModal
          isOpen={isArchiveOpen}
          onClose={() => setIsArchiveOpen(false)}
          onCreateHighlightFromStory={storyId => {
            setIsArchiveOpen(false)
            setEditingHighlight(null)
            setInitialModalStoryIds([storyId])
            setIsModalOpen(true)
          }}
        />
      )}

      {activeStoryGroup && (
        <StoryViewerOverlay
          initialGroup={activeStoryGroup}
          allGroups={[activeStoryGroup]}
          onClose={() => setActiveStoryGroup(null)}
          pushToast={pushToast}
          onStoryDeleted={deletedId => {
            setActiveStoryGroup(prev =>
              prev ? { ...prev, items: prev.items.filter(i => i.id !== deletedId) } : null,
            )
            loadHighlights()
          }}
        />
      )}

      <ConfirmDialog
        dialog={confirmDeleteDialog}
        isWorking={isDeletingHighlight}
        onCancel={() => setConfirmDeleteDialog(null)}
        onConfirm={() => {
          void confirmDeleteDialog?.onConfirm()
        }}
      />
    </div>
  )
}
