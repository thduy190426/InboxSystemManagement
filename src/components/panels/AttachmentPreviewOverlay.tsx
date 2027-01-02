import { useState, useRef, useEffect, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import Cropper from 'react-easy-crop'
import type { Area } from 'react-easy-crop'
import { X, Crop, RotateCw, Send, Eye, EyeOff, Play, Trash2, Check, FileCode2, FileSpreadsheet, FileText, MonitorOff, Music, ZoomIn } from 'lucide-react'
import { getCroppedImg } from '../../utils/cropImage'
import { MAX_TEXT_PREVIEW_BYTES, getTextPreviewMeta } from '../../utils/textFilePreview'
import { detectDocumentPreviewSupport, getDocumentPreviewMeta } from '../../utils/documentPreview'
import { TextPreviewContent } from '../chat/TextPreviewContent'
import { DocumentFormatIcon, DocumentPreviewBody } from '../chat/DocumentPreviewModal'
import { handlePreventAssetDragStart } from '../../utils/preventAssetDrag'

export type PendingAttachment = {
  id: string
  file: File
  url: string
  type: 'image' | 'video' | 'audio' | 'file'
  size: number
  viewOnce?: boolean
  rotation?: number
  caption?: string
}

type Props = {
  attachments: PendingAttachment[]
  isExiting?: boolean
  onClose: () => void
  onRemove: (id: string) => void
  onUpdate: (id: string, updates: Partial<PendingAttachment>) => void
  onSend: (options?: {
    caption?: string
    signal?: AbortSignal
    onProgress?: (index: number, percent: number) => void
  }) => Promise<void> | void
}

type CropPreset = 'original' | '1:1' | '4:3' | '16:9' | '9:16'
const MAX_CHAT_CROP_DIMENSION = 2048
const CROP_EXIT_MS = 160

export function AttachmentPreviewOverlay({
  attachments,
  isExiting = false,
  onClose,
  onRemove,
  onUpdate,
  onSend,
}: Props) {
  const { t } = useTranslation('panels')
  const [activeIndex, setActiveIndex] = useState(0)
  const activeAttachment = attachments[activeIndex]
  const videoRef = useRef<HTMLVideoElement>(null)
  const captionInputRef = useRef<HTMLInputElement>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const handleConfirmSendRef = useRef<() => Promise<void>>(async () => {})
  const [isPlaying, setIsPlaying] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [textPreviewState, setTextPreviewState] = useState<{
    id: string
    text: string
    truncated: boolean
  } | null>(null)
  const activeTextPreviewMeta =
    activeAttachment?.type === 'file'
      ? getTextPreviewMeta(activeAttachment.file.name, activeAttachment.file.type)
      : null
  const activeDocumentPreviewMeta =
    activeAttachment?.type === 'file' && !activeTextPreviewMeta
      ? getDocumentPreviewMeta(activeAttachment.file.name, activeAttachment.file.type)
      : null
  const activeDocumentSupport = activeDocumentPreviewMeta
    ? detectDocumentPreviewSupport(activeDocumentPreviewMeta.kind)
    : null
  const isShowingInlineFileCard =
    activeAttachment?.type === 'file' &&
    Boolean(
      (activeTextPreviewMeta && textPreviewState?.id === activeAttachment.id) ||
        activeDocumentPreviewMeta,
    )

  useEffect(() => {
    if (!activeAttachment || activeAttachment.type !== 'file' || !activeTextPreviewMeta) {
      setTextPreviewState(null)
      return undefined
    }
    let cancelled = false
    const file = activeAttachment.file
    const isTruncated = file.size > MAX_TEXT_PREVIEW_BYTES
    const slice = isTruncated ? file.slice(0, MAX_TEXT_PREVIEW_BYTES) : file

    slice
      .text()
      .then((raw) => {
        if (!cancelled) {
          setTextPreviewState({
            id: activeAttachment.id,
            text: raw,
            truncated: isTruncated,
          })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTextPreviewState(null)
        }
      })
    return () => {
      cancelled = true
    }
  }, [activeAttachment?.id, activeAttachment?.file, activeAttachment?.type, activeTextPreviewMeta?.kind])
  const [isCropMode, setIsCropMode] = useState(false)
  const [isCropRendered, setIsCropRendered] = useState(false)
  const [isCropExiting, setIsCropExiting] = useState(false)
  const [cropPreset, setCropPreset] = useState<CropPreset>('original')
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [cropRotation, setCropRotation] = useState(0)
  const [naturalAspect, setNaturalAspect] = useState(1)
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null)
  const [isApplyingCrop, setIsApplyingCrop] = useState(false)
  const [isClosing, setIsClosing] = useState(false)
  const isClosingRef = useRef(false)
  const closeTimerRef = useRef<number | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
  }, [])

  const requestClose = useCallback(() => {
    if (isClosingRef.current) return
    isClosingRef.current = true
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (prefersReducedMotion) {
      onCloseRef.current()
      return
    }

    setIsClosing(true)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      onCloseRef.current()
    }, 210)
  }, [])

  const onCropComplete = useCallback((_croppedArea: Area, areaPixels: Area) => {
    setCroppedAreaPixels(areaPixels)
  }, [])

  useEffect(() => {
    if (attachments.length === 0) {
      onClose()
    } else if (activeIndex >= attachments.length) {
      setActiveIndex(attachments.length - 1)
    }
  }, [attachments, activeIndex, onClose])

  useEffect(() => {
    setIsPlaying(false)
    setIsCropMode(false)
    setCrop({ x: 0, y: 0 })
    setZoom(1)
    setCropRotation(0)
    setCroppedAreaPixels(null)
  }, [activeIndex])

  useEffect(() => {
    if (isCropMode) {
      setIsCropRendered(true)
      setIsCropExiting(false)
      setCrop({ x: 0, y: 0 })
      setZoom(1)
      setCropRotation(activeAttachment?.rotation || 0)
      setCropPreset('original')
      return
    }
    if (!isCropRendered) return
    setIsCropExiting(true)
    const timer = window.setTimeout(() => {
      setIsCropRendered(false)
      setIsCropExiting(false)
    }, CROP_EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [isCropMode, isCropRendered, activeAttachment?.id, activeAttachment?.rotation])

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      captionInputRef.current?.focus({ preventScroll: true })
    })
    return () => {
      window.cancelAnimationFrame(rafId)
      abortControllerRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        if (isCropMode) {
          setIsCropMode(false)
          return
        }
        if (isUploading) {
          abortControllerRef.current?.abort()
          return
        }
        requestClose()
        return
      }

      if (event.key !== 'Enter') return
      if (event.isComposing || event.keyCode === 229 || event.repeat) return
      if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
      if (isCropMode || isApplyingCrop || isUploading) return

      const target = event.target as HTMLElement | null
      const isInsideOverlay = Boolean(target?.closest('.attachment-preview-overlay'))
      if (
        isInsideOverlay &&
        target &&
        (target.tagName === 'BUTTON' ||
          target.tagName === 'A' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'SUMMARY' ||
          target.tagName === 'TEXTAREA' ||
          target.getAttribute('role') === 'button')
      ) {
        return
      }

      event.preventDefault()
      event.stopPropagation()
      void handleConfirmSendRef.current()
    }
    document.addEventListener('keydown', handleKeyDown, true)
    return () => document.removeEventListener('keydown', handleKeyDown, true)
  }, [isApplyingCrop, isCropMode, isUploading, onClose])

  if (!activeAttachment) return null

  function formatBytes(bytes: number) {
    if (bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
  }

  function handleRotate() {
    if (activeAttachment.type === 'image') {
      const current = activeAttachment.rotation || 0
      onUpdate(activeAttachment.id, { rotation: (current + 90) % 360 })
    }
  }

  function getCropAspect(): number {
    if (cropPreset === '1:1') return 1
    if (cropPreset === '4:3') return 4 / 3
    if (cropPreset === '16:9') return 16 / 9
    if (cropPreset === '9:16') return 9 / 16
    return naturalAspect > 0 ? naturalAspect : 1
  }

  async function handleApplyCrop() {
    if (activeAttachment.type !== 'image' || !croppedAreaPixels || isApplyingCrop) return
    setIsApplyingCrop(true)
    try {
      const mimeType =
        activeAttachment.file.type === 'image/png' ||
        activeAttachment.file.type === 'image/webp'
          ? activeAttachment.file.type
          : 'image/jpeg'
      const blob = await getCroppedImg(
        activeAttachment.url,
        croppedAreaPixels,
        cropRotation,
        mimeType,
        MAX_CHAT_CROP_DIMENSION,
      )
      if (!blob) return
      const croppedFile = new File([blob], activeAttachment.file.name, { type: blob.type })
      const croppedUrl = URL.createObjectURL(croppedFile)
      onUpdate(activeAttachment.id, {
        file: croppedFile,
        url: croppedUrl,
        size: croppedFile.size,
        rotation: 0,
      })
      setIsCropMode(false)
    } catch {
      setIsCropMode(false)
    } finally {
      setIsApplyingCrop(false)
    }
  }

  function toggleViewOnce() {
    onUpdate(activeAttachment.id, { viewOnce: !activeAttachment.viewOnce })
  }

  function togglePlay() {
    if (videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause()
      } else {
        void videoRef.current.play()
      }
      setIsPlaying(!isPlaying)
    }
  }

  async function handleConfirmSend() {
    if (isUploading || isApplyingCrop || !activeAttachment) return
    const controller = new AbortController()
    abortControllerRef.current = controller
    setIsUploading(true)
    setUploadProgress(0)
    try {
      const total = Math.max(1, attachments.length)
      await onSend({
        caption: activeAttachment.caption,
        signal: controller.signal,
        onProgress: (index, percent) => {
          const overall = Math.round(((index * 100 + percent) / (total * 100)) * 100)
          setUploadProgress(Math.min(100, overall))
        },
      })
    } finally {
      setIsUploading(false)
      setUploadProgress(0)
      abortControllerRef.current = null
    }
  }

  handleConfirmSendRef.current = handleConfirmSend

  function handleCancelOrClose() {
    if (isUploading) {
      abortControllerRef.current?.abort()
      return
    }
    requestClose()
  }

  return (
    <div
      aria-modal="true"
      className={`attachment-preview-overlay${isClosing || isExiting ? ' is-closing' : ''}`}
      onDragStartCapture={handlePreventAssetDragStart}
      role="dialog"
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.95)', zIndex: 9999,
        display: 'flex', flexDirection: 'column', color: 'white'
      }}
    >
      <div className="preview-header" style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '16px', background: 'linear-gradient(to bottom, rgba(0,0,0,0.5), transparent)'
      }}>
        <button onClick={handleCancelOrClose} type="button" title={isUploading ? t('cancelUpload', { defaultValue: 'Hủy tải lên' }) : t('closeBtn')} style={{
          background: 'rgba(255,255,255,0.1)', border: 'none', color: 'white', cursor: 'pointer',
          padding: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center',
          borderRadius: '50%'
        }}>
          <X size={24} />
        </button>
        <div style={{ fontSize: '15px', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span>{t('selectedFiles', { defaultValue: `Đã chọn {{count}} tệp`, count: attachments.length })}</span>
          {activeAttachment.viewOnce && (
            <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '999px', background: 'var(--primary)', color: '#fff', fontWeight: 600 }}>
              {t('viewOnceBadge', { defaultValue: 'Xem 1 lần' })}
            </span>
          )}
        </div>
        <div style={{ width: 40 }} />
      </div>

      <div className="preview-content" style={{
        flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        position: 'relative', padding: '20px', overflow: 'hidden', gap: '12px'
      }}>
        {activeAttachment.type === 'image' && !isCropRendered && (
          <img
            key={activeAttachment.id}
            className="preview-image-stage"
            src={activeAttachment.url}
            alt={activeAttachment.file.name}
            onLoad={(e) => {
              const img = e.currentTarget
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                setNaturalAspect(img.naturalWidth / img.naturalHeight)
              }
            }}
            style={{
              maxWidth: '100%', maxHeight: '100%', objectFit: 'contain',
              transform: `rotate(${activeAttachment.rotation || 0}deg)`,
              transition: 'transform 0.3s ease',
              borderRadius: '8px'
            }}
          />
        )}
        {isCropRendered && activeAttachment.type === 'image' && (
          <>
            <div
              className={`preview-crop-stage${isCropExiting ? ' is-exiting' : ''}`}
              style={{
                position: 'relative',
                width: 'min(92vw, 680px)',
                flex: 1,
                minHeight: '260px',
                maxHeight: '100%',
                backgroundColor: '#111',
                borderRadius: '14px',
                overflow: 'hidden',
                boxShadow: '0 20px 44px rgba(0,0,0,0.45)',
              }}
            >
              <Cropper
                image={activeAttachment.url}
                crop={crop}
                zoom={zoom}
                rotation={cropRotation}
                aspect={getCropAspect()}
                cropShape="rect"
                showGrid
                onCropChange={setCrop}
                onCropComplete={onCropComplete}
                onZoomChange={setZoom}
                onMediaLoaded={({ naturalWidth, naturalHeight }) => {
                  if (naturalWidth > 0 && naturalHeight > 0) {
                    setNaturalAspect(naturalWidth / naturalHeight)
                  }
                }}
              />
            </div>

            <div
              className={`preview-crop-controls${isCropExiting ? ' is-exiting' : ''}`}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '10px',
                background: 'rgba(15, 23, 42, 0.86)',
                border: '1px solid rgba(255,255,255,0.14)',
                padding: '10px 14px',
                borderRadius: '16px',
                width: 'min(92vw, 460px)',
                backdropFilter: 'var(--app-blur)',
                WebkitBackdropFilter: 'var(--app-blur)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%' }}>
                <ZoomIn size={16} color="rgba(255,255,255,0.75)" />
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  aria-label={t('zoomImage', { defaultValue: 'Thu phóng ảnh' })}
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  disabled={isApplyingCrop}
                  onClick={() => setCropRotation((prev) => (prev + 90) % 360)}
                  title={t('rotateImage', { defaultValue: 'Xoay ảnh' })}
                  style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    width: '30px', height: '30px', borderRadius: '50%',
                    border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.1)',
                    color: '#fff', cursor: 'pointer', flexShrink: 0,
                  }}
                >
                  <RotateCw size={14} />
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: '6px', width: '100%' }}>
                {([
                  { id: 'original', label: t('cropOriginal', { defaultValue: 'Gốc' }) },
                  { id: '1:1', label: '1:1' },
                  { id: '4:3', label: '4:3' },
                  { id: '16:9', label: '16:9' },
                  { id: '9:16', label: '9:16' },
                ] as { id: CropPreset; label: string }[]).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isApplyingCrop}
                    onClick={() => setCropPreset(preset.id)}
                    style={{
                      padding: '5px 10px', borderRadius: '999px', border: 'none', cursor: 'pointer',
                      background: cropPreset === preset.id ? 'var(--primary)' : 'rgba(255,255,255,0.14)',
                      color: '#fff', fontWeight: 600, fontSize: '12px',
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={isApplyingCrop}
                  onClick={() => setIsCropMode(false)}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 12px',
                    borderRadius: '999px', border: '1px solid rgba(239,68,68,0.5)', cursor: 'pointer',
                    background: 'rgba(239,68,68,0.18)', color: '#fca5a5', fontWeight: 600, fontSize: '12px',
                  }}
                >
                  <X size={13} /> {t('cancelBtn', { defaultValue: 'Hủy' })}
                </button>
                <button
                  type="button"
                  disabled={isApplyingCrop || !croppedAreaPixels}
                  onClick={() => void handleApplyCrop()}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 12px',
                    borderRadius: '999px', border: 'none', cursor: isApplyingCrop ? 'wait' : 'pointer',
                    background: '#22c55e', color: '#fff', fontWeight: 600, fontSize: '12px',
                    opacity: isApplyingCrop || !croppedAreaPixels ? 0.65 : 1,
                  }}
                >
                  <Check size={13} /> {isApplyingCrop ? t('processing', { defaultValue: 'Đang xử lý' }) : t('applyCropBtn', { defaultValue: 'Áp dụng' })}
                </button>
              </div>
            </div>
          </>
        )}
        {activeAttachment.type === 'video' && (
          <div style={{ position: 'relative', width: '100%', height: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            <video
              ref={videoRef}
              src={activeAttachment.url}
              style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
              onEnded={() => setIsPlaying(false)}
              onClick={togglePlay}
              loop
            />
            <button
              type="button"
              aria-label={isPlaying ? t('pauseVideo', { defaultValue: 'Tạm dừng video' }) : t('playVideo', { defaultValue: 'Phát video' })}
              onClick={togglePlay}
              style={{
                position: 'absolute', background: 'rgba(0,0,0,0.5)', border: 'none', color: 'white',
                width: '64px', height: '64px', borderRadius: '50%', cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                opacity: isPlaying ? 0 : 1, transition: 'opacity 0.2s'
              }}
            >
              <Play size={32} style={{ marginLeft: '4px' }} />
            </button>
          </div>
        )}
        {activeAttachment.type === 'audio' ? (
          <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px', maxWidth: '420px', width: '100%' }}>
            <div style={{ width: '76px', height: '76px', borderRadius: '50%', background: 'rgba(255,255,255,0.12)', display: 'grid', placeItems: 'center' }}>
              <Music size={34} />
            </div>
            <h3 style={{ margin: 0, wordBreak: 'break-all', fontSize: '16px' }}>{activeAttachment.file.name}</h3>
            <audio controls src={activeAttachment.url} style={{ width: '100%' }} />
          </div>
        ) : activeAttachment.type === 'file' ? (
          activeTextPreviewMeta && textPreviewState?.id === activeAttachment.id ? (
            <div className="overlay-text-preview-card">
              <div className="overlay-text-preview-head">
                <span className={`text-file-ext-badge is-with-icon is-${activeTextPreviewMeta.kind}`}>
                  {activeTextPreviewMeta.kind === 'csv' ? (
                    <FileSpreadsheet size={13} aria-hidden="true" />
                  ) : activeTextPreviewMeta.kind === 'json' || activeTextPreviewMeta.kind === 'markdown' ? (
                    <FileCode2 size={13} aria-hidden="true" />
                  ) : (
                    <FileText size={13} aria-hidden="true" />
                  )}
                  <span>{activeTextPreviewMeta.badge}</span>
                </span>
                <div className="overlay-text-preview-title">
                  <strong title={activeAttachment.file.name}>{activeAttachment.file.name}</strong>
                  <small title={activeAttachment.file.type || t('attachment', { defaultValue: 'Tệp đính kèm' })}>
                    {activeAttachment.file.type || t('attachment', { defaultValue: 'Tệp đính kèm' })} · {formatBytes(activeAttachment.size)}
                  </small>
                </div>
                <span className="overlay-preview-status-pill is-supported">
                  <Eye size={13} aria-hidden="true" />
                  <span>{t('previewFileBtn', { defaultValue: 'Xem trước' })}</span>
                </span>
              </div>
              <TextPreviewContent
                text={textPreviewState.text}
                kind={activeTextPreviewMeta.kind}
                truncated={textPreviewState.truncated}
                surface="overlay"
              />
            </div>
          ) : activeDocumentPreviewMeta ? (
            <div className="overlay-text-preview-card overlay-doc-preview-card">
              <div className="overlay-text-preview-head">
                <span className={`text-file-ext-badge is-with-icon is-${activeDocumentPreviewMeta.kind}`}>
                  <DocumentFormatIcon kind={activeDocumentPreviewMeta.kind} size={13} />
                  <span>{activeDocumentPreviewMeta.badge}</span>
                </span>
                <div className="overlay-text-preview-title">
                  <strong title={activeAttachment.file.name}>{activeAttachment.file.name}</strong>
                  <small title={activeAttachment.file.type || t('attachment', { defaultValue: 'Tệp đính kèm' })}>
                    {activeAttachment.file.type || t('attachment', { defaultValue: 'Tệp đính kèm' })} · {formatBytes(activeAttachment.size)}
                  </small>
                </div>
                <span
                  className={`overlay-preview-status-pill ${activeDocumentSupport?.supported ? 'is-supported' : 'is-unsupported'}`}
                  title={
                    activeDocumentSupport?.supported
                      ? t('previewFileBtn', { defaultValue: 'Xem trước' })
                      : t('previewDownloadOnlyBadge', { defaultValue: 'Tải xuống để xem' })
                  }
                >
                  {activeDocumentSupport?.supported ? (
                    <Eye size={13} aria-hidden="true" />
                  ) : (
                    <MonitorOff size={13} aria-hidden="true" />
                  )}
                  <span>
                    {activeDocumentSupport?.supported
                      ? t('previewFileBtn', { defaultValue: 'Xem trước' })
                      : t('previewDownloadOnlyBadge', { defaultValue: 'Tải xuống để xem' })}
                  </span>
                </span>
              </div>
              <div className="overlay-doc-preview-body">
                <DocumentPreviewBody
                  meta={activeDocumentPreviewMeta}
                  fileName={activeAttachment.file.name}
                  file={activeAttachment.file}
                  sizeBytes={activeAttachment.size}
                  surface="overlay"
                />
              </div>
            </div>
          ) : (
            <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', maxWidth: '420px' }}>
              <div style={{ width: '76px', height: '76px', borderRadius: '18px', background: 'rgba(255,255,255,0.12)', display: 'grid', placeItems: 'center' }}>
                <FileText size={36} />
              </div>
              <h3 style={{ margin: 0, wordBreak: 'break-all', padding: '0 20px', fontSize: '16px' }}>{activeAttachment.file.name}</h3>
              <span style={{ fontSize: '13px', opacity: 0.7 }}>{activeAttachment.file.type || t('attachment', { defaultValue: 'Tệp đính kèm' })}</span>
            </div>
          )
        ) : null}

        {!isShowingInlineFileCard ? (
          <div className="preview-metadata" style={{
            position: 'absolute', top: '20px', right: '20px',
            background: 'rgba(0,0,0,0.6)', padding: '8px 12px', borderRadius: '8px',
            fontSize: '13px'
          }}>
            {formatBytes(activeAttachment.size)}
          </div>
        ) : null}
      </div>

      {isUploading && (
        <div style={{ padding: '0 24px 10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '6px', opacity: 0.9 }}>
            <span>{t('uploadingFiles', { defaultValue: 'Đang tải tệp lên' })}</span>
            <span>{uploadProgress}%</span>
          </div>
          <div style={{ height: '6px', borderRadius: '999px', background: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}>
            <div style={{ width: `${uploadProgress}%`, height: '100%', background: 'var(--primary)', transition: 'width 0.15s ease' }} />
          </div>
        </div>
      )}

      <div className="preview-caption-row" style={{ padding: '0 20px 8px', display: 'flex', justifyContent: 'center' }}>
        <input
          ref={captionInputRef}
          type="text"
          disabled={isUploading}
          value={activeAttachment.caption || ''}
          onChange={(e) => onUpdate(activeAttachment.id, { caption: e.target.value })}
          placeholder={t('captionPlaceholder', { defaultValue: 'Thêm chú thích cho tệp này' })}
          style={{
            width: '100%', maxWidth: '560px', padding: '10px 14px', borderRadius: '12px',
            border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.1)',
            color: '#fff', fontSize: '14px', outline: 'none'
          }}
        />
      </div>

      <div className="preview-toolbar" style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '24px', padding: '12px 16px'
      }}>
        {activeAttachment.type === 'image' && (
          <>
            <button type="button" disabled={isUploading} onClick={handleRotate} title={t('rotateImage', { defaultValue: 'Xoay ảnh' })} style={{ background: 'none', border: 'none', color: 'white', cursor: 'pointer' }}>
              <RotateCw size={24} />
            </button>
            <button
              type="button"
              disabled={isUploading}
              onClick={() => setIsCropMode((prev) => !prev)}
              title={t('cropImage', { defaultValue: 'Cắt ảnh' })}
              style={{ background: 'none', border: 'none', color: isCropMode ? 'var(--primary)' : 'white', cursor: 'pointer' }}
            >
              <Crop size={24} />
            </button>
          </>
        )}
        {(activeAttachment.type === 'image' || activeAttachment.type === 'video') && (
          <button
            type="button"
            disabled={isUploading}
            onClick={toggleViewOnce}
            title={t('viewOnce', { defaultValue: 'Xem một lần' })}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              color: activeAttachment.viewOnce ? 'var(--primary)' : 'white'
            }}
          >
            <EyeOff size={24} />
          </button>
        )}
        <button
          type="button"
          disabled={isUploading}
          onClick={() => onRemove(activeAttachment.id)}
          title={t('deleteFile', { defaultValue: 'Xóa tệp này' })}
          style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer' }}
        >
          <Trash2 size={24} />
        </button>
      </div>

      <div className="preview-thumbnails" style={{
        display: 'flex', alignItems: 'center', padding: '16px', gap: '8px',
        overflowX: 'auto', background: '#1a1a1a'
      }}>
        {attachments.map((att, idx) => (
          <button
            key={att.id}
            type="button"
            disabled={isUploading}
            onClick={() => setActiveIndex(idx)}
            style={{
              width: '60px', height: '60px', borderRadius: '8px', border: 'none',
              padding: 0, cursor: 'pointer', overflow: 'hidden', position: 'relative',
              boxShadow: activeIndex === idx ? '0 0 0 2px var(--primary)' : 'none',
              opacity: activeIndex === idx ? 1 : 0.5,
              background: '#333', display: 'flex', alignItems: 'center', justifyContent: 'center',
              flexShrink: 0
            }}
          >
            {att.type === 'image' ? (
              <img
                src={att.url}
                alt=""
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : att.type === 'video' ? (
              <video
                src={att.url}
                muted
                preload="metadata"
                style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }}
              />
            ) : att.type === 'audio' ? (
              <Music size={22} color="#fff" />
            ) : (
              <FileText size={22} color="#fff" />
            )}
            {att.type === 'video' && (
              <div style={{
                position: 'absolute', bottom: '4px', right: '4px',
                background: 'rgba(0,0,0,0.6)', borderRadius: '4px', padding: '2px 4px',
                fontSize: '10px', color: 'white'
              }}>
                <Play size={10} />
              </div>
            )}
          </button>
        ))}
        
        <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px', flexShrink: 0 }}>
          {isUploading && (
            <button
              type="button"
              onClick={() => abortControllerRef.current?.abort()}
              style={{
                background: 'rgba(239,68,68,0.2)', color: '#fca5a5', border: '1px solid rgba(239,68,68,0.4)',
                padding: '12px 18px', borderRadius: '24px', fontSize: '14px', fontWeight: 500, cursor: 'pointer'
              }}
            >
              {t('cancelBtn')}
            </button>
          )}
          <button
            type="button"
            disabled={isUploading}
            onClick={() => void handleConfirmSend()}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px',
              background: 'var(--primary)', color: 'white', border: 'none',
              padding: '12px 24px', borderRadius: '24px', fontSize: '15px',
              fontWeight: 500, cursor: isUploading ? 'wait' : 'pointer',
              opacity: isUploading ? 0.7 : 1
            }}
          >
            <span>
              {isUploading
                ? `${uploadProgress}%`
                : t('sendFiles', { defaultValue: `Gửi {{count}} tệp`, count: attachments.length })}
            </span>
            <Send size={18} />
          </button>
        </div>
      </div>
    </div>
  )
}
