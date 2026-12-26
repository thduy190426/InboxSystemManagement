import { lazy, Suspense, useMemo, useState } from 'react'
import { Film, Image as ImageIcon, Images } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { TimelinePost } from '../../types/timeline'
import { isTimelineVideo } from '../../services/api/timelineMediaClient'
import { TimelineProtectedMedia } from './TimelineProtectedMedia'

const PostMediaLightbox = lazy(() =>
  import('./PostMediaLightbox').then((m) => ({ default: m.PostMediaLightbox })),
)

type MediaTabProps = {
  posts: TimelinePost[]
  isLoading: boolean
}

type MediaItemEntry = {
  key: string
  url: string
  isVideo: boolean
  postId: string
  createdAt: string
}

export function MediaTab({ posts, isLoading }: MediaTabProps) {
  const { t } = useTranslation('profile')
  const [filter, setFilter] = useState<'all' | 'photos' | 'videos'>('all')
  const [lightboxState, setLightboxState] = useState<{
    images: string[]
    initialIndex: number
  } | null>(null)

  const mediaItems = useMemo<MediaItemEntry[]>(() => {
    const items: MediaItemEntry[] = []
    for (const post of posts) {
      if (!Array.isArray(post.mediaUrls)) continue
      post.mediaUrls.forEach((url, index) => {
        if (!url) return
        items.push({
          key: `${post.id}-${index}`,
          url,
          isVideo: isTimelineVideo(url),
          postId: post.id,
          createdAt: post.createdAt,
        })
      })
    }
    return items
  }, [posts])

  const filteredItems = useMemo(() => {
    if (filter === 'photos') return mediaItems.filter((item) => !item.isVideo)
    if (filter === 'videos') return mediaItems.filter((item) => item.isVideo)
    return mediaItems
  }, [filter, mediaItems])

  const allUrls = useMemo(() => filteredItems.map((item) => item.url), [filteredItems])

  const photoCount = mediaItems.filter((item) => !item.isVideo).length
  const videoCount = mediaItems.length - photoCount

  return (
    <div className="profile-tab-content profile-media-tab">
      <div className="timeline-feed-filter" role="tablist">
        <button
          aria-selected={filter === 'all'}
          className={`timeline-filter-pill${filter === 'all' ? ' is-active' : ''}`}
          onClick={() => setFilter('all')}
          role="tab"
          type="button"
        >
          <Images size={14} />
          <span>{t('mediaFilterAll', { count: mediaItems.length, defaultValue: `Tất cả (${mediaItems.length})` })}</span>
        </button>
        <button
          aria-selected={filter === 'photos'}
          className={`timeline-filter-pill${filter === 'photos' ? ' is-active' : ''}`}
          onClick={() => setFilter('photos')}
          role="tab"
          type="button"
        >
          <ImageIcon size={14} />
          <span>{t('mediaFilterPhotos', { count: photoCount, defaultValue: `Ảnh (${photoCount})` })}</span>
        </button>
        <button
          aria-selected={filter === 'videos'}
          className={`timeline-filter-pill${filter === 'videos' ? ' is-active' : ''}`}
          onClick={() => setFilter('videos')}
          role="tab"
          type="button"
        >
          <Film size={14} />
          <span>{t('mediaFilterVideos', { count: videoCount, defaultValue: `Video (${videoCount})` })}</span>
        </button>
      </div>

      {isLoading && mediaItems.length === 0 ? (
        <div
          className="media-skeleton-grid"
          role="status"
          aria-busy="true"
          aria-label={t('loadingMedia', { defaultValue: 'Đang tải ảnh và video...' })}
        >
          {Array.from({ length: 6 }).map((_, idx) => (
            <span className="skeleton-loader media-skeleton-tile" key={idx} />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="empty-tab-state">
          <Images size={28} strokeWidth={1.5} style={{ opacity: 0.45 }} />
          <p>{t('noMediaYet', { defaultValue: 'Chưa có ảnh hoặc video nào được đăng.' })}</p>
        </div>
      ) : (
        <div className="profile-media-grid">
          {filteredItems.map((item, idx) => (
            <button
              key={item.key}
              type="button"
              className="profile-media-tile"
              onClick={() => setLightboxState({ images: allUrls, initialIndex: idx })}
              aria-label={
                item.isVideo
                  ? t('openVideoAria', { defaultValue: 'Xem video' })
                  : t('openPhotoAria', { defaultValue: 'Xem ảnh' })
              }
            >
              <TimelineProtectedMedia
                mediaUrl={item.url}
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
              {item.isVideo ? (
                <span className="profile-media-tile__badge" aria-hidden="true">
                  <Film size={13} />
                </span>
              ) : null}
            </button>
          ))}
        </div>
      )}

      {lightboxState ? (
        <Suspense fallback={null}>
          <PostMediaLightbox
            images={lightboxState.images}
            initialIndex={lightboxState.initialIndex}
            onClose={() => setLightboxState(null)}
          />
        </Suspense>
      ) : null}
    </div>
  )
}
