import { useEffect, useMemo, useState } from 'react'
import type { MessageAttachment } from '../../types'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react'

export type GalleryViewerProps = {
  galleryImage: MessageAttachment | null
  images?: MessageAttachment[]
  setGalleryImage: (image: MessageAttachment | null) => void
  renderDownloadLink: (attachment: MessageAttachment) => React.ReactNode
}

export function GalleryViewer({
  galleryImage,
  images = [],
  setGalleryImage,
  renderDownloadLink,
}: GalleryViewerProps) {
  const { t } = useTranslation()
  const [zoom, setZoom] = useState(1)

  const galleryList = useMemo(() => {
    if (!galleryImage) return []
    const valid = images.filter((img) => img.url && !img.viewOnce)
    if (galleryImage.viewOnce || !valid.some((img) => img.url === galleryImage.url)) {
      return [galleryImage]
    }
    return valid
  }, [galleryImage, images])

  const currentIndex = useMemo(() => {
    if (!galleryImage) return -1
    return galleryList.findIndex((img) => img.url === galleryImage.url)
  }, [galleryImage, galleryList])

  const hasMultiple = galleryList.length > 1

  const showPrev = () => {
    if (!hasMultiple || currentIndex < 0) return
    const nextIdx = (currentIndex - 1 + galleryList.length) % galleryList.length
    setZoom(1)
    setGalleryImage(galleryList[nextIdx])
  }

  const showNext = () => {
    if (!hasMultiple || currentIndex < 0) return
    const nextIdx = (currentIndex + 1) % galleryList.length
    setZoom(1)
    setGalleryImage(galleryList[nextIdx])
  }

  useEffect(() => {
    setZoom(1)
  }, [galleryImage?.url])

  useEffect(() => {
    if (!galleryImage) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGalleryImage(null)
      if (e.key === 'ArrowLeft') showPrev()
      if (e.key === 'ArrowRight') showNext()
      if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))
      if (e.key === '-') setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))
      if (e.key === '0') setZoom(1)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [galleryImage, currentIndex, galleryList])

  if (!galleryImage) return null

  return (
    <div className="gallery-backdrop" role="presentation" onClick={() => setGalleryImage(null)}>
      <section aria-label={t('image', { defaultValue: 'Hình ảnh' })} aria-modal="true" className="gallery-viewer" role="dialog" onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <strong>
              {galleryImage.name}
              {hasMultiple ? ` (${currentIndex + 1}/${galleryList.length})` : ''}
            </strong>
            <small>
              {galleryImage.meta} &bull; {galleryImage.mimeType}
            </small>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              aria-label={t('zoomOut', { defaultValue: 'Thu nhỏ' })}
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
              disabled={zoom <= 1}
              title={t('zoomOut', { defaultValue: 'Thu nhỏ' })}
            >
              <ZoomOut size={18} />
            </button>
            <button
              type="button"
              aria-label={t('zoomIn', { defaultValue: 'Phóng to' })}
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
              disabled={zoom >= 3}
              title={t('zoomIn', { defaultValue: 'Phóng to' })}
            >
              <ZoomIn size={18} />
            </button>
            <button aria-label={t('close', { defaultValue: 'Đóng' })} onClick={() => setGalleryImage(null)} title={t('close', { defaultValue: 'Đóng' })} type="button">
              <X size={20} />
            </button>
          </div>
        </header>

        <figure style={{ position: 'relative' }}>
          {hasMultiple && (
            <button
              type="button"
              className="gallery-nav-btn is-prev"
              onClick={showPrev}
              aria-label={t('prevImage', { defaultValue: 'Ảnh trước' })}
            >
              <ChevronLeft size={26} />
            </button>
          )}
          <div style={{ overflow: 'auto', maxWidth: '100%', maxHeight: '72vh', display: 'grid', placeItems: 'center' }}>
            <img
              alt={galleryImage.name}
              src={galleryImage.url}
              decoding="async"
              style={{
                transform: `scale(${zoom})`,
                transformOrigin: 'center center',
                transition: 'transform 0.2s ease',
                cursor: zoom > 1 ? 'zoom-out' : 'zoom-in',
              }}
              onClick={() => setZoom((z) => (z > 1 ? 1 : 2))}
            />
          </div>
          {hasMultiple && (
            <button
              type="button"
              className="gallery-nav-btn is-next"
              onClick={showNext}
              aria-label={t('nextImage', { defaultValue: 'Ảnh tiếp theo' })}
            >
              <ChevronRight size={26} />
            </button>
          )}
          <footer>
            {!galleryImage.viewOnce ? renderDownloadLink(galleryImage) : (
              <span style={{ fontSize: '13px', opacity: 0.8 }}>
                {t('viewOnceProtected', { defaultValue: 'Ảnh xem một lần — không hỗ trợ tải xuống' })}
              </span>
            )}
          </footer>
        </figure>
      </section>
    </div>
  )
}
