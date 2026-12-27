import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { MessageAttachment } from '../../types'
import { useTranslation } from 'react-i18next'
import { handlePreventAssetDragStart } from '../../utils/preventAssetDrag'
import {
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  RotateCw,
  ShieldAlert,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import './gallery-viewer.css'

export type GalleryViewerProps = {
  galleryImage: MessageAttachment | null
  images?: MessageAttachment[]
  setGalleryImage: (image: MessageAttachment | null) => void
  renderDownloadLink: (attachment: MessageAttachment) => React.ReactNode
}

const MIN_ZOOM = 1
const MAX_ZOOM = 4
const ZOOM_STEP = 0.5

let cachedDisplayTransitionSupport: boolean | undefined

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport
  if (
    typeof window === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false
  }
  const probe = document.createElement('div')
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;'
  document.body.appendChild(probe)
  void getComputedStyle(probe).display
  probe.style.display = 'none'
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block'
  probe.remove()
  return cachedDisplayTransitionSupport
}

function supportsTopLayerExit(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.CSS?.supports?.('overlay', 'auto')) &&
    canTransitionDisplay()
  )
}

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(value.toFixed(2))))
}

export function GalleryViewer({
  galleryImage,
  images = [],
  setGalleryImage,
  renderDownloadLink,
}: GalleryViewerProps) {
  const { t } = useTranslation('panels')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const activeThumbRef = useRef<HTMLButtonElement>(null)
  const isClosingRef = useRef(false)
  const dragRef = useRef<{
    startX: number
    startY: number
    originX: number
    originY: number
    moved: boolean
    pointerId: number
  } | null>(null)
  const swipeRef = useRef<{ startX: number; startY: number } | null>(null)
  const suppressNextClickRef = useRef(false)

  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [isDragging, setIsDragging] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [thumbFailed, setThumbFailed] = useState(false)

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

  const resetTransform = useCallback(() => {
    setZoom(1)
    setRotation(0)
    setPan({ x: 0, y: 0 })
    setIsDragging(false)
  }, [])

  useEffect(() => {
    resetTransform()
    setThumbFailed(false)
  }, [galleryImage?.url, resetTransform])

  useEffect(() => {
    activeThumbRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    })
  }, [currentIndex])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || !galleryImage) return
    if (!dialog.open) {
      dialog.removeAttribute('data-closing')
      dialog.showModal()
    }
  }, [galleryImage])

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', handleFsChange)
    return () => document.removeEventListener('fullscreenchange', handleFsChange)
  }, [])

  const closeAnimated = useCallback(async () => {
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      try {
        await document.exitFullscreen()
      } catch {
        // Ignore fullscreen exit rejection
      }
    }

    const dialog = dialogRef.current
    if (!dialog || !dialog.open || isClosingRef.current) {
      if (!dialog?.open) setGalleryImage(null)
      return
    }
    isClosingRef.current = true

    if (!supportsTopLayerExit()) {
      dialog.setAttribute('data-closing', '')
      const animations =
        typeof dialog.getAnimations === 'function' ? dialog.getAnimations({ subtree: true }) : []
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((resolve) => window.setTimeout(resolve, 420)),
        ])
      }
      if (!dialog.hasAttribute('data-closing')) {
        isClosingRef.current = false
        return
      }
      dialog.removeAttribute('data-closing')
    }

    if (dialog.open) {
      dialog.close()
    }
    isClosingRef.current = false
  }, [setGalleryImage])

  const handleNativeClose = useCallback(() => {
    const dialog = dialogRef.current
    if (dialog) {
      dialog.returnValue = ''
      dialog.removeAttribute('data-closing')
    }
    isClosingRef.current = false
    setGalleryImage(null)
  }, [setGalleryImage])

  const showPrev = useCallback(() => {
    if (!hasMultiple || currentIndex < 0) return
    const nextIdx = (currentIndex - 1 + galleryList.length) % galleryList.length
    resetTransform()
    setGalleryImage(galleryList[nextIdx])
  }, [currentIndex, galleryList, hasMultiple, resetTransform, setGalleryImage])

  const showNext = useCallback(() => {
    if (!hasMultiple || currentIndex < 0) return
    const nextIdx = (currentIndex + 1) % galleryList.length
    resetTransform()
    setGalleryImage(galleryList[nextIdx])
  }, [currentIndex, galleryList, hasMultiple, resetTransform, setGalleryImage])

  const handleZoomIn = useCallback(() => {
    setZoom((z) => clampZoom(z + ZOOM_STEP))
  }, [])

  const handleZoomOut = useCallback(() => {
    setZoom((z) => {
      const next = clampZoom(z - ZOOM_STEP)
      if (next <= 1) setPan({ x: 0, y: 0 })
      return next
    })
  }, [])

  const handleResetZoom = useCallback(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [])

  const handleRotate = useCallback(() => {
    setRotation((deg) => (deg + 90) % 360)
  }, [])

  const handleToggleFullscreen = useCallback(async () => {
    const target = dialogRef.current
    if (!target || typeof target.requestFullscreen !== 'function') return
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await target.requestFullscreen()
      }
    } catch {
      // Ignore fullscreen API rejection on restricted browsers
    }
  }, [])

  useEffect(() => {
    if (!galleryImage) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        showPrev()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        showNext()
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        handleZoomIn()
      } else if (e.key === '-') {
        e.preventDefault()
        handleZoomOut()
      } else if (e.key === '0') {
        e.preventDefault()
        handleResetZoom()
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault()
        handleRotate()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [galleryImage, handleResetZoom, handleRotate, handleZoomIn, handleZoomOut, showNext, showPrev])

  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (e.deltaY === 0) return
    e.preventDefault()
    const delta = e.deltaY < 0 ? 0.25 : -0.25
    setZoom((z) => {
      const next = clampZoom(z + delta)
      if (next <= 1) setPan({ x: 0, y: 0 })
      return next
    })
  }, [])

  const handleImagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLImageElement>) => {
      if (e.button !== 0 || zoom <= 1) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        originX: pan.x,
        originY: pan.y,
        moved: false,
        pointerId: e.pointerId,
      }
      setIsDragging(true)
    },
    [pan.x, pan.y, zoom],
  )

  const handleImagePointerMove = useCallback((e: React.PointerEvent<HTMLImageElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true
    }
    setPan({ x: drag.originX + dx, y: drag.originY + dy })
  }, [])

  const handleImagePointerUp = useCallback((e: React.PointerEvent<HTMLImageElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    if (drag.moved) {
      suppressNextClickRef.current = true
    }
    dragRef.current = null
    setIsDragging(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }, [])

  const handleImageClick = useCallback(
    (e: React.MouseEvent<HTMLImageElement>) => {
      e.stopPropagation()
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false
        return
      }
      if (zoom > 1) {
        handleResetZoom()
      } else {
        setZoom(2)
      }
    },
    [handleResetZoom, zoom],
  )

  const handleStageTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (zoom > 1 || e.touches.length !== 1) return
      swipeRef.current = { startX: e.touches[0].clientX, startY: e.touches[0].clientY }
    },
    [zoom],
  )

  const handleStageTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const swipe = swipeRef.current
      swipeRef.current = null
      if (!swipe || zoom > 1 || !hasMultiple || e.changedTouches.length !== 1) return
      const dx = e.changedTouches[0].clientX - swipe.startX
      const dy = e.changedTouches[0].clientY - swipe.startY
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0) showNext()
        else showPrev()
      }
    },
    [hasMultiple, showNext, showPrev, zoom],
  )

  if (!galleryImage || typeof document === 'undefined') return null

  const zoomPercent = Math.round(zoom * 100)
  const canUseFullscreen =
    typeof document !== 'undefined' && Boolean(document.fullscreenEnabled)
  const metaParts = [galleryImage.meta, galleryImage.mimeType].filter(Boolean)

  return createPortal(
    <dialog
      ref={dialogRef}
      className="gallery-dialog"
      aria-label={t('gallery.imageLabel', { defaultValue: 'Trình xem ảnh' })}
      onDragStartCapture={handlePreventAssetDragStart}
      onCancel={(e) => {
        e.preventDefault()
        void closeAnimated()
      }}
      onClose={handleNativeClose}
    >
      <div className="gallery-shell">
        <header className="gallery-topbar">
          <div className="gallery-meta-group">
            <span className="gallery-file-icon" aria-hidden="true">
              {galleryImage.url && !thumbFailed ? (
                <img
                  src={galleryImage.url}
                  alt=""
                  className="gallery-file-thumb"
                  decoding="async"
                  draggable={false}
                  onError={() => setThumbFailed(true)}
                />
              ) : (
                <ImageIcon size={18} />
              )}
            </span>
            <div className="gallery-file-info">
              <div className="gallery-title-line">
                <strong className="gallery-filename" title={galleryImage.name}>
                  {galleryImage.name}
                </strong>
                {hasMultiple && currentIndex >= 0 ? (
                  <span className="gallery-counter-pill">
                    {currentIndex + 1} / {galleryList.length}
                  </span>
                ) : null}
              </div>
              {metaParts.length > 0 ? (
                <small className="gallery-submeta">{metaParts.join(' • ')}</small>
              ) : null}
            </div>
          </div>

          <div className="gallery-actions">
            <button
              type="button"
              className="gallery-action-btn"
              onClick={handleZoomOut}
              disabled={zoom <= MIN_ZOOM}
              aria-label={t('gallery.zoomOut', { defaultValue: 'Thu nhỏ' })}
              title={t('gallery.zoomOut', { defaultValue: 'Thu nhỏ' })}
            >
              <ZoomOut size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="gallery-zoom-pill"
              onClick={handleResetZoom}
              aria-label={t('gallery.resetZoom', { defaultValue: 'Đặt lại thu phóng' })}
              title={t('gallery.resetZoom', { defaultValue: 'Đặt lại thu phóng' })}
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              className="gallery-action-btn"
              onClick={handleZoomIn}
              disabled={zoom >= MAX_ZOOM}
              aria-label={t('gallery.zoomIn', { defaultValue: 'Phóng to' })}
              title={t('gallery.zoomIn', { defaultValue: 'Phóng to' })}
            >
              <ZoomIn size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="gallery-action-btn"
              onClick={handleRotate}
              aria-label={t('gallery.rotate', { defaultValue: 'Xoay 90°' })}
              title={t('gallery.rotate', { defaultValue: 'Xoay 90°' })}
            >
              <RotateCw size={16} aria-hidden="true" />
            </button>
            {canUseFullscreen ? (
              <button
                type="button"
                className="gallery-action-btn"
                onClick={() => void handleToggleFullscreen()}
                aria-label={
                  isFullscreen
                    ? t('gallery.fullscreenExit', { defaultValue: 'Thoát toàn màn hình' })
                    : t('gallery.fullscreenEnter', { defaultValue: 'Toàn màn hình' })
                }
                title={
                  isFullscreen
                    ? t('gallery.fullscreenExit', { defaultValue: 'Thoát toàn màn hình' })
                    : t('gallery.fullscreenEnter', { defaultValue: 'Toàn màn hình' })
                }
              >
                {isFullscreen ? (
                  <Minimize2 size={16} aria-hidden="true" />
                ) : (
                  <Maximize2 size={16} aria-hidden="true" />
                )}
              </button>
            ) : null}

            {!galleryImage.viewOnce ? (
              <>
                <span className="gallery-divider" aria-hidden="true" />
                <span className="gallery-download-slot">{renderDownloadLink(galleryImage)}</span>
              </>
            ) : null}

            <button
              type="button"
              className="gallery-action-btn gallery-action-btn--close"
              onClick={() => void closeAnimated()}
              aria-label={t('gallery.close', { defaultValue: 'Đóng' })}
              title={t('gallery.close', { defaultValue: 'Đóng' })}
            >
              <X size={19} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div
          ref={stageRef}
          className="gallery-stage"
          onClick={(e) => {
            if (e.target === e.currentTarget) void closeAnimated()
          }}
          onWheel={handleWheel}
          onTouchStart={handleStageTouchStart}
          onTouchEnd={handleStageTouchEnd}
        >
          {hasMultiple ? (
            <button
              type="button"
              className="gallery-arrow-btn is-prev"
              onClick={(e) => {
                e.stopPropagation()
                showPrev()
              }}
              aria-label={t('gallery.prevImage', { defaultValue: 'Ảnh trước' })}
              title={t('gallery.prevImage', { defaultValue: 'Ảnh trước' })}
            >
              <ChevronLeft size={26} aria-hidden="true" />
            </button>
          ) : null}

          <div
            className="gallery-canvas"
            onClick={(e) => {
              if (e.target === e.currentTarget) void closeAnimated()
            }}
          >
            <img
              key={galleryImage.url}
              className={`gallery-image${isDragging ? ' is-dragging' : ''}`}
              alt={galleryImage.name}
              src={galleryImage.url}
              decoding="async"
              draggable={false}
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom}) rotate(${rotation}deg)`,
                transition: isDragging ? 'none' : 'transform 0.2s cubic-bezier(0.22, 1, 0.36, 1)',
                cursor: zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'zoom-in',
              }}
              onPointerDown={handleImagePointerDown}
              onPointerMove={handleImagePointerMove}
              onPointerUp={handleImagePointerUp}
              onPointerCancel={handleImagePointerUp}
              onClick={handleImageClick}
            />
          </div>

          {hasMultiple ? (
            <button
              type="button"
              className="gallery-arrow-btn is-next"
              onClick={(e) => {
                e.stopPropagation()
                showNext()
              }}
              aria-label={t('gallery.nextImage', { defaultValue: 'Ảnh tiếp theo' })}
              title={t('gallery.nextImage', { defaultValue: 'Ảnh tiếp theo' })}
            >
              <ChevronRight size={26} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {galleryImage.viewOnce ? (
          <footer className="gallery-protected-footer">
            <span className="gallery-protected-pill">
              <ShieldAlert size={14} aria-hidden="true" />
              <span>
                {t('gallery.viewOnceProtected', {
                  defaultValue: 'Ảnh xem một lần — không hỗ trợ tải xuống',
                })}
              </span>
            </span>
          </footer>
        ) : hasMultiple ? (
          <footer className="gallery-filmstrip-wrap">
            <nav
              className="gallery-filmstrip"
              aria-label={t('gallery.thumbnailsLabel', {
                defaultValue: 'Danh sách ảnh trong hội thoại',
              })}
            >
              {galleryList.map((img, idx) => {
                const isActive = idx === currentIndex
                return (
                  <button
                    key={`${img.url}-${idx}`}
                    ref={isActive ? activeThumbRef : undefined}
                    type="button"
                    className={`gallery-thumb-btn${isActive ? ' is-active' : ''}`}
                    onClick={() => {
                      if (!isActive) {
                        resetTransform()
                        setGalleryImage(img)
                      }
                    }}
                    aria-label={`${idx + 1} / ${galleryList.length}: ${img.name}`}
                    aria-current={isActive ? 'true' : undefined}
                  >
                    <img src={img.url} alt="" decoding="async" loading="lazy" draggable={false} />
                  </button>
                )
              })}
            </nav>
          </footer>
        ) : null}
      </div>
    </dialog>,
    document.body,
  )
}
