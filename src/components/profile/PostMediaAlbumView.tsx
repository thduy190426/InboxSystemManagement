import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Copy,
  Download,
  Film,
  Flag,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  RefreshCw,
  Share2,
  Tag,
  ThumbsUp,
  X,
} from 'lucide-react'
import type { TFunction } from 'i18next'
import type {
  PostMediaSummaryItem,
  PostReactionType,
  PostTag,
  TimelinePost,
} from '../../types/timeline'
import { isTimelineVideo } from '../../services/api/timelineMediaClient'
import {
  extractTimelineMediaId,
} from '../../utils/postMediaViewer'
import { AvatarFallback } from '../ui/AvatarFallback'
import { VerifiedBadge } from '../ui/VerifiedBadge'
import { POST_REACTION_META_MAP, POST_REACTION_OPTIONS } from './PostReactionButton'
import { resolveTimelineMediaErrorText } from './TimelineProtectedMedia'
import { evictTimelineMediaCache, useTimelineMediaBlob } from './useTimelineMediaBlob'

type AlbumCardProps = {
  mediaUrl: string
  index: number
  total: number
  tags: PostTag[]
  summary?: PostMediaSummaryItem
  canReport: boolean
  isAuthenticated: boolean
  onOpenFullscreen: (index: number, openComments?: boolean) => void
  onReact: (mediaUrl: string, mediaId: number, type: PostReactionType) => void
  onDownload: (mediaUrl: string, index: number) => void
  onCopyLink: (mediaUrl: string) => void
  onShare: (mediaUrl: string) => void
  onReport: (mediaId: number) => void
  t: TFunction<'profile'>
}

function AlbumPhotoCard({
  mediaUrl,
  index,
  total,
  tags,
  summary,
  canReport,
  isAuthenticated,
  onOpenFullscreen,
  onReact,
  onDownload,
  onCopyLink,
  onShare,
  onReport,
  t,
}: AlbumCardProps) {
  const [retryKey, setRetryKey] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const media = useTimelineMediaBlob(mediaUrl, true, retryKey)
  const isVideo = isTimelineVideo(mediaUrl)
  const mediaId = extractTimelineMediaId(mediaUrl)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onOutside = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('pointerdown', onOutside)
    return () => document.removeEventListener('pointerdown', onOutside)
  }, [menuOpen])

  const myMeta = summary?.myReaction ? POST_REACTION_META_MAP.get(summary.myReaction) : null
  const reactionsCount = summary?.reactionsCount ?? 0
  const commentsCount = summary?.commentsCount ?? 0

  const handleRetry = () => {
    evictTimelineMediaCache(mediaUrl)
    setRetryKey((k) => k + 1)
  }

  return (
    <article className="pmv-album-item" data-album-index={index}>
      <div className="pmv-album-item-head">
        <span>
          {index + 1} / {total}
          {tags.length > 0 ? ` · ${tags.length} ${t('tagCountShort', { defaultValue: 'thẻ' })}` : ''}
        </span>
        <div className="pmv-menu-anchor" ref={menuRef}>
          <button
            type="button"
            className="pmv-album-action-btn"
            aria-label={t('mediaViewer.moreOptions', { defaultValue: 'Tùy chọn khác' })}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <MoreHorizontal size={18} />
          </button>
          {menuOpen && (
            <div className="pmv-menu-popover" role="menu">
              <button
                type="button"
                className="pmv-menu-item"
                role="menuitem"
                disabled={!media?.src}
                onClick={() => {
                  setMenuOpen(false)
                  onDownload(mediaUrl, index)
                }}
              >
                <Download size={15} />
                <span>
                  {isVideo
                    ? t('mediaViewer.saveVideo', { defaultValue: 'Lưu video về máy' })
                    : t('mediaViewer.savePhoto', { defaultValue: 'Lưu ảnh về máy' })}
                </span>
              </button>
              <button
                type="button"
                className="pmv-menu-item"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false)
                  onCopyLink(mediaUrl)
                }}
              >
                <Copy size={15} />
                <span>
                  {isVideo
                    ? t('mediaViewer.copyVideoLink', { defaultValue: 'Sao chép liên kết video' })
                    : t('mediaViewer.copyPhotoLink', { defaultValue: 'Sao chép liên kết ảnh' })}
                </span>
              </button>
              {canReport && mediaId && (
                <button
                  type="button"
                  className="pmv-menu-item is-danger"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onReport(mediaId)
                  }}
                >
                  <Flag size={15} />
                  <span>
                    {isVideo
                      ? t('mediaViewer.reportVideo', { defaultValue: 'Báo cáo video' })
                      : t('mediaViewer.reportPhoto', { defaultValue: 'Báo cáo ảnh' })}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {media?.src ? (
        <button
          type="button"
          className="pmv-album-media-trigger"
          onClick={() => onOpenFullscreen(index, false)}
          aria-label={t('mediaViewer.openFullscreen', { defaultValue: 'Xem ảnh toàn màn hình' })}
        >
          {isVideo ? (
            <video
              className="pmv-album-media-video"
              src={media.src}
              muted
              playsInline
              preload="metadata"
            />
          ) : (
            <img className="pmv-album-media-img" src={media.src} alt="" loading="lazy" />
          )}
          {isVideo && (
            <span className="post-media-video-badge" aria-hidden="true">
              <Film size={14} />
            </span>
          )}
          {tags.length > 0 && (
            <span className="post-media-tag-badge">
              <Tag size={11} />
              <span>{tags.length}</span>
            </span>
          )}
        </button>
      ) : media?.error || media?.errorCode ? (
        <div className="pmv-album-media-error" role="alert">
          <AlertTriangle size={22} color="#f87171" />
          <span>{resolveTimelineMediaErrorText(t, media.errorCode, media.error)}</span>
          <button type="button" className="pmv-primary-btn" onClick={handleRetry}>
            <RefreshCw size={14} />
            <span>{t('mediaViewer.retryLoad', { defaultValue: 'Thử tải lại' })}</span>
          </button>
        </div>
      ) : (
        <div className="pmv-album-media-placeholder" role="status">
          <Loader2 size={22} className="animate-spin" />
          <span>{t('loadingMedia', { defaultValue: 'Đang tải media' })}</span>
        </div>
      )}

      <div className="pmv-album-item-bar">
        <div className="pmv-album-item-actions">
          <div className="pmv-action-wrap">
            {pickerOpen && mediaId && isAuthenticated && (
              <div className="pmv-reaction-picker" role="menu">
                {POST_REACTION_OPTIONS.map((opt) => (
                  <button
                    key={opt.type}
                    type="button"
                    className={`pmv-reaction-emoji-btn${summary?.myReaction === opt.type ? ' is-selected' : ''}`}
                    title={t(opt.labelKey, { defaultValue: opt.defaultLabel })}
                    onClick={() => {
                      setPickerOpen(false)
                      onReact(mediaUrl, mediaId, opt.type)
                    }}
                  >
                    {opt.emoji}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              className={`pmv-album-action-btn${myMeta ? ' is-active' : ''}`}
              disabled={!mediaId || !isAuthenticated}
              onClick={() => {
                if (!mediaId || !isAuthenticated) return
                onReact(mediaUrl, mediaId, summary?.myReaction || 'like')
              }}
              onContextMenu={(e) => {
                if (!mediaId || !isAuthenticated) return
                e.preventDefault()
                setPickerOpen((o) => !o)
              }}
            >
              {myMeta ? <span>{myMeta.emoji}</span> : <ThumbsUp size={15} />}
              <span>
                {reactionsCount > 0
                  ? reactionsCount
                  : t('reactions.like', { defaultValue: 'Thích' })}
              </span>
            </button>
          </div>

          <button
            type="button"
            className="pmv-album-action-btn"
            onClick={() => onOpenFullscreen(index, true)}
          >
            <MessageCircle size={15} />
            <span>
              {commentsCount > 0
                ? commentsCount
                : t('comment', { defaultValue: 'Bình luận' })}
            </span>
          </button>

          <button
            type="button"
            className="pmv-album-action-btn"
            onClick={() => onShare(mediaUrl)}
          >
            <Share2 size={15} />
            <span>{t('share', { defaultValue: 'Chia sẻ' })}</span>
          </button>
        </div>

        <button
          type="button"
          className="pmv-album-action-btn"
          onClick={() => onOpenFullscreen(index, false)}
        >
          {t('mediaViewer.viewPhoto', { defaultValue: 'Xem ảnh' })}
        </button>
      </div>
    </article>
  )
}

type PostMediaAlbumViewProps = {
  images: string[]
  initialIndex: number
  post?: TimelinePost
  tagsByUrl?: Map<string, PostTag[]>
  summaryByMediaId: Record<string, PostMediaSummaryItem>
  canReport: boolean
  isAuthenticated: boolean
  onOpenFullscreen: (index: number, openComments?: boolean) => void
  onReact: (mediaUrl: string, mediaId: number, type: PostReactionType) => void
  onDownload: (mediaUrl: string, index: number) => void
  onCopyLink: (mediaUrl: string) => void
  onShare: (mediaUrl: string) => void
  onReport: (mediaId: number) => void
  onOpenProfile?: (slug: string) => void
  onClose: () => void
  t: TFunction<'profile'>
}

export function PostMediaAlbumView({
  images,
  initialIndex,
  post,
  tagsByUrl,
  summaryByMediaId,
  canReport,
  isAuthenticated,
  onOpenFullscreen,
  onReact,
  onDownload,
  onCopyLink,
  onShare,
  onReport,
  onOpenProfile,
  onClose,
  t,
}: PostMediaAlbumViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = scrollRef.current
    if (!container || initialIndex <= 0) return
    const target = container.querySelector<HTMLElement>(`[data-album-index="${initialIndex}"]`)
    if (target) {
      target.scrollIntoView({ behavior: 'auto', block: 'start' })
    }
  }, [initialIndex])

  return (
    <div className="pmv-album">
      <header className="pmv-album-header">
        <button type="button" className="pmv-album-back" onClick={onClose}>
          <ArrowLeft size={19} />
        </button>
        <div className="pmv-album-title-wrap">
          <span className="pmv-album-title">
            {post?.authorName || t('mediaViewer.albumTitle', { defaultValue: 'Danh sách hình ảnh' })}
          </span>
          <span className="pmv-album-subtitle">
            {t('mediaViewer.photoCount', {
              count: images.length,
              defaultValue: `${images.length} ảnh/video`,
            })}
          </span>
        </div>
        <button
          type="button"
          className="pmv-album-back"
          onClick={onClose}
          aria-label={t('lightboxClose', { defaultValue: 'Đóng' })}
        >
          <X size={19} />
        </button>
      </header>

      <div className="pmv-album-scroll" ref={scrollRef}>
        {post && (
          <div className="pmv-album-post-card">
            <button
              type="button"
              className="pmv-author-btn"
              onClick={() => {
                if (onOpenProfile) {
                  onClose()
                  onOpenProfile(post.authorHandle || post.userId)
                }
              }}
            >
              <AvatarFallback
                src={post.authorAvatar}
                name={post.authorName}
                style={{ width: 38, height: 38, flexShrink: 0 }}
              />
              <div className="pmv-author-meta">
                <span className="pmv-author-name">
                  {post.authorName}
                  <VerifiedBadge verified={post.authorVerifiedBadge} role={post.authorRole} size="sm" />
                </span>
                <span className="pmv-author-sub">
                  {new Date(post.createdAt).toLocaleDateString()}
                </span>
              </div>
            </button>
            {post.content ? <p className="pmv-album-post-caption">{post.content}</p> : null}
          </div>
        )}

        {images.map((url, idx) => {
          const mediaId = extractTimelineMediaId(url)
          return (
            <AlbumPhotoCard
              key={`${url}-${idx}`}
              mediaUrl={url}
              index={idx}
              total={images.length}
              tags={tagsByUrl?.get(url) || []}
              summary={mediaId ? summaryByMediaId[String(mediaId)] : undefined}
              canReport={canReport}
              isAuthenticated={isAuthenticated}
              onOpenFullscreen={onOpenFullscreen}
              onReact={onReact}
              onDownload={onDownload}
              onCopyLink={onCopyLink}
              onShare={onShare}
              onReport={onReport}
              t={t}
            />
          )
        })}
      </div>
    </div>
  )
}
