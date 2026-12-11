import { useEffect, useState, useCallback } from 'react'
import { X, ChevronLeft, ChevronRight, Download, ZoomIn, ZoomOut } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export type PostMediaLightboxProps = {
  images: string[]
  initialIndex?: number
  onClose: () => void
}

function isVideoMediaUrl(url: string): boolean {
  return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url)
}

export function PostMediaLightbox({
  images,
  initialIndex = 0,
  onClose,
}: PostMediaLightboxProps) {
  const { t } = useTranslation('profile')
  const [currentIndex, setCurrentIndex] = useState(
    Math.max(0, Math.min(initialIndex, images.length - 1)),
  )
  const [zoomed, setZoomed] = useState(false)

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
  const isVideo = isVideoMediaUrl(currentMedia)

  const handleDownload = async () => {
    try {
      const res = await fetch(currentMedia)
      const blob = await res.blob()
      const extFromType = blob.type.split('/')[1]?.split('+')[0] || (isVideo ? 'mp4' : 'jpg')
      const blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = `timeline-media-${currentIndex + 1}.${extFromType}`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(blobUrl)
    } catch {
      window.open(currentMedia, '_blank', 'noopener,noreferrer')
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
          {isVideo ? (
            <video
              className="post-lightbox-img"
              controls
              autoPlay
              playsInline
              key={currentMedia}
              src={currentMedia}
            />
          ) : (
            <img
              alt=""
              className="post-lightbox-img"
              decoding="async"
              key={currentMedia}
              onClick={() => setZoomed((z) => !z)}
              src={currentMedia}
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
    </div>
  )
}
