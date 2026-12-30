import { useEffect, useState, useCallback, useRef } from 'react'
import { X, ChevronLeft, ChevronRight, Download, ZoomIn, ZoomOut, Loader2, ShieldAlert, Tag } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PostTag } from '../../types/timeline'
import { buildProfileHrefFromTag } from '../../utils/postTagsAndLocation'
import { apiFetch } from '../../services/api/apiClient'
import { getStoredRefreshToken } from '../../services/storage/authStorage'
import {
  isTimelineVideo,
  loadTimelineMediaBlob,
  TimelineMediaError,
} from '../../services/api/timelineMediaClient'
import { resolveTimelineMediaErrorText } from './TimelineProtectedMedia'
import { useTimelineMediaBlob } from './useTimelineMediaBlob'
import {
  acquireExternalVideoPause,
  getVideoPlaybackState,
  markVideoPlaybackCompleted,
  resetVideoPlaybackState,
  saveVideoPlaybackProgress,
} from './timelineVideoPlaybackStore'

export type PostMediaLightboxProps = {
  images: string[]
  initialIndex?: number
  tagsByUrl?: Map<string, PostTag[]>
  onClose: () => void
}

export function PostMediaLightbox({
  images,
  initialIndex = 0,
  tagsByUrl,
  onClose,
}: PostMediaLightboxProps) {
  const { t } = useTranslation('profile')
  const [currentIndex, setCurrentIndex] = useState(
    Math.max(0, Math.min(initialIndex, images.length - 1)),
  )
  const [zoomed, setZoomed] = useState(false)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const media = useTimelineMediaBlob(images[currentIndex] || '')
  const currentMediaUrl = images[currentIndex] || ''
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const downloadAbort = useRef<AbortController | null>(null)

  useEffect(() => {
    return acquireExternalVideoPause()
  }, [])

  useEffect(() => {
    setDownloadError(null)
    return () => { downloadAbort.current?.abort() }
  }, [images, currentIndex])

  useEffect(() => {
    setCurrentIndex(Math.max(0, Math.min(initialIndex, Math.max(0, images.length - 1))))
    setZoomed(false)
  }, [initialIndex, images])

  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevOverflow
    }
  }, [])

  const handlePrev = useCallback(() => {
    setZoomed(false)
    setCurrentIndex((prev) => (prev > 0 ? prev - 1 : images.length - 1))
  }, [images.length])

  const handleNext = useCallback(() => {
    setZoomed(false)
    setCurrentIndex((prev) => (prev < images.length - 1 ? prev + 1 : 0))
  }, [images.length])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        handlePrev()
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        handleNext()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, handlePrev, handleNext, images.length])

  if (!images || images.length === 0) return null

  const currentMedia = images[currentIndex]
  const isVideo = isTimelineVideo(currentMedia)
  const currentMediaTags = tagsByUrl?.get(currentMedia) || []

  const handleDownload = async () => {
    downloadAbort.current?.abort()
    const abort = new AbortController()
    downloadAbort.current = abort
    let blobUrl: string | null = null
    try {
      setDownloadError(null)
      const blob = await loadTimelineMediaBlob(currentMedia, {
        fetchMedia: apiFetch, readSessionToken: getStoredRefreshToken,
      }, abort.signal)
      const extFromType = blob.type.split('/')[1]?.split('+')[0] || (isVideo ? 'mp4' : 'jpg')
      blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = `timeline-media-${currentIndex + 1}.${extFromType}`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
    } catch (error) {
      if (!abort.signal.aborted) {
        if (error instanceof TimelineMediaError) {
          setDownloadError(resolveTimelineMediaErrorText(t, error.code, error.message))
        } else {
          setDownloadError(t('downloadFailed', { defaultValue: 'Không thể tải xuống media' }))
        }
      }
    } finally {
      if (blobUrl) URL.revokeObjectURL(blobUrl)
    }
  }

  return (
    <div
      aria-label={t('lightboxTitle', { defaultValue: 'Xem ảnh phóng to' })}
      aria-modal="true"
      className="post-lightbox-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose()
        }
      }}
      role="dialog"
    >
      <div className="post-lightbox-header">
        <div className="post-lightbox-counter">
          {images.length > 1 && (
            <span>
              {currentIndex + 1} / {images.length}
            </span>
          )}
        </div>

        <div className="post-lightbox-actions">
          {!isVideo && (
            <button
              aria-label={zoomed ? t('zoomOut', { defaultValue: 'Thu nhỏ' }) : t('zoomIn', { defaultValue: 'Phóng to' })}
              className="post-lightbox-btn"
              onClick={() => setZoomed((z) => !z)}
              title={zoomed ? t('zoomOut', { defaultValue: 'Thu nhỏ' }) : t('zoomIn', { defaultValue: 'Phóng to' })}
              type="button"
            >
              {zoomed ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
            </button>
          )}
          <button
            aria-label={t('lightboxDownload', { defaultValue: 'Tải xuống' })}
            className="post-lightbox-btn"
            disabled={!media?.src}
            onClick={handleDownload}
            title={t('lightboxDownload', { defaultValue: 'Tải xuống' })}
            type="button"
          >
            <Download size={18} />
          </button>
          <button
            aria-label={t('lightboxClose', { defaultValue: 'Đóng' })}
            className="post-lightbox-btn"
            onClick={onClose}
            title={t('lightboxClose', { defaultValue: 'Đóng' })}
            type="button"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {downloadError && <div role="alert">{downloadError}</div>}
      <div className="post-lightbox-body">
        {images.length > 1 && (
          <button
            aria-label={t('previous', { defaultValue: 'Ảnh trước' })}
            className="post-lightbox-nav-btn post-lightbox-nav-prev"
            onClick={handlePrev}
            type="button"
          >
            <ChevronLeft size={28} />
          </button>
        )}

        <div className="post-lightbox-img-wrapper">
          {!media?.src ? (
            <div
              className={`timeline-media-status-box timeline-media-status-box--lightbox${media?.error || media?.errorCode ? ' is-error' : ''}`}
              role="status"
            >
              {media?.error || media?.errorCode ? (
                <ShieldAlert size={24} className="timeline-media-status-icon" aria-hidden="true" />
              ) : (
                <Loader2 size={24} className="animate-spin timeline-media-status-icon" aria-hidden="true" />
              )}
              <span className="timeline-media-status-text">
                {media?.error || media?.errorCode
                  ? resolveTimelineMediaErrorText(t, media?.errorCode, media?.error)
                  : t('loadingMedia', { defaultValue: 'Đang tải media' })}
              </span>
            </div>
          ) : isVideo ? (
            <video
              ref={videoRef}
              className="post-lightbox-img"
              controls
              autoPlay
              playsInline
              key={currentMedia}
              src={media.src}
              onLoadedMetadata={(event) => {
                const el = event.currentTarget
                const saved = getVideoPlaybackState(currentMediaUrl)
                if (!saved.ended && saved.currentTime > 0 && Number.isFinite(el.duration) && el.duration > 0) {
                  el.currentTime = Math.min(saved.currentTime, Math.max(0, el.duration - 0.1))
                }
              }}
              onTimeUpdate={(event) => {
                const el = event.currentTarget
                if (el.ended || el.currentTime <= 0) return
                saveVideoPlaybackProgress(currentMediaUrl, el.currentTime, el.duration)
              }}
              onPlay={(event) => {
                const el = event.currentTarget
                if (el.currentTime < 0.5 && getVideoPlaybackState(currentMediaUrl).ended) {
                  resetVideoPlaybackState(currentMediaUrl)
                }
              }}
              onEnded={() => {
                markVideoPlaybackCompleted(currentMediaUrl)
              }}
            />
          ) : (
            <img
              alt=""
              className="post-lightbox-img"
              decoding="async"
              key={currentMedia}
              onClick={() => setZoomed((z) => !z)}
              src={media.src}
              style={{
                transform: zoomed ? 'scale(1.75)' : 'scale(1)',
                transition: 'transform 0.2s ease',
                cursor: zoomed ? 'zoom-out' : 'zoom-in',
              }}
            />
          )}
        </div>

        {images.length > 1 && (
          <button
            aria-label={t('next', { defaultValue: 'Ảnh kế tiếp' })}
            className="post-lightbox-nav-btn post-lightbox-nav-next"
            onClick={handleNext}
            type="button"
          >
            <ChevronRight size={28} />
          </button>
        )}
      </div>

      {currentMediaTags.length > 0 && (
        <div className="post-lightbox-tags-bar">
          <Tag size={14} aria-hidden="true" />
          <div className="post-lightbox-tags-list">
            {currentMediaTags.map((tag) => {
              const href = buildProfileHrefFromTag(tag)
              return (
                <a
                  className="post-lightbox-tag-pill"
                  href={href}
                  key={tag.id}
                  onClick={(event) => {
                    if (
                      !href ||
                      event.defaultPrevented ||
                      event.button !== 0 ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    ) {
                      return
                    }
                    event.preventDefault()
                    onClose()
                    window.history.pushState(null, '', href)
                    window.dispatchEvent(new PopStateEvent('popstate'))
                  }}
                >
                  {tag.userName}
                </a>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
