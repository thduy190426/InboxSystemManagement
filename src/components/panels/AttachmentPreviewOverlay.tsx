import { useState, useRef, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { X, Crop, RotateCw, Send, EyeOff, Play, Trash2, Check, FileText, Music } from 'lucide-react'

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
  onClose: () => void
  onRemove: (id: string) => void
  onUpdate: (id: string, updates: Partial<PendingAttachment>) => void
  onSend: (options?: {
    caption?: string
    signal?: AbortSignal
    onProgress?: (index: number, percent: number) => void
  }) => Promise<void> | void
}

type CropPreset = '1:1' | '4:3' | '16:9'

export function AttachmentPreviewOverlay({ attachments, onClose, onRemove, onUpdate, onSend }: Props) {
  const { t } = useTranslation('panels')
  const [activeIndex, setActiveIndex] = useState(0)
  const activeAttachment = attachments[activeIndex]
  const videoRef = useRef<HTMLVideoElement>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [isCropMode, setIsCropMode] = useState(false)
  const [cropPreset, setCropPreset] = useState<CropPreset>('1:1')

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
  }, [activeIndex])

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      if (isCropMode) {
        setIsCropMode(false)
        return
      }
      if (isUploading) {
        abortControllerRef.current?.abort()
        return
      }
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isCropMode, isUploading, onClose])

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

  async function handleApplyCrop() {
    if (activeAttachment.type !== 'image') return
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        el.onload = () => resolve(el)
        el.onerror = reject
        el.src = activeAttachment.url
      })
      const ratioMap: Record<CropPreset, number> = { '1:1': 1, '4:3': 4 / 3, '16:9': 16 / 9 }
      const targetRatio = ratioMap[cropPreset]
      const srcRatio = img.width / img.height
      let cropWidth = img.width
      let cropHeight = img.height
      if (srcRatio > targetRatio) {
        cropWidth = Math.round(img.height * targetRatio)
      } else {
        cropHeight = Math.round(img.width / targetRatio)
      }
      const sx = Math.round((img.width - cropWidth) / 2)
      const sy = Math.round((img.height - cropHeight) / 2)
      const canvas = document.createElement('canvas')
      canvas.width = cropWidth
      canvas.height = cropHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.drawImage(img, sx, sy, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight)
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, activeAttachment.file.type || 'image/jpeg', 0.92),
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
    if (isUploading) return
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

  function handleCancelOrClose() {
    if (isUploading) {
      abortControllerRef.current?.abort()
      return
    }
    onClose()
  }

  return (
    <div
      aria-modal="true"
      className="attachment-preview-overlay"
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
        {activeAttachment.type === 'image' && (
          <img
            src={activeAttachment.url}
            alt={activeAttachment.file.name}
            style={{
              maxWidth: '100%', maxHeight: isCropMode ? '75%' : '100%', objectFit: 'contain',
              transform: `rotate(${activeAttachment.rotation || 0}deg)`,
              transition: 'transform 0.3s ease',
              borderRadius: '8px'
            }}
          />
        )}
        {isCropMode && activeAttachment.type === 'image' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'rgba(255,255,255,0.12)', padding: '8px 14px', borderRadius: '999px' }}>
            {(['1:1', '4:3', '16:9'] as CropPreset[]).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setCropPreset(preset)}
                style={{
                  padding: '6px 12px', borderRadius: '999px', border: 'none', cursor: 'pointer',
                  background: cropPreset === preset ? 'var(--primary)' : 'rgba(255,255,255,0.16)',
                  color: '#fff', fontWeight: 600, fontSize: '13px'
                }}
              >
                {preset}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void handleApplyCrop()}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '6px 14px',
                borderRadius: '999px', border: 'none', cursor: 'pointer',
                background: '#22c55e', color: '#fff', fontWeight: 600, fontSize: '13px'
              }}
            >
              <Check size={14} /> {t('applyCropBtn', { defaultValue: 'Áp dụng' })}
            </button>
          </div>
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
          <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', maxWidth: '420px' }}>
            <div style={{ width: '76px', height: '76px', borderRadius: '18px', background: 'rgba(255,255,255,0.12)', display: 'grid', placeItems: 'center' }}>
              <FileText size={36} />
            </div>
            <h3 style={{ margin: 0, wordBreak: 'break-all', padding: '0 20px', fontSize: '16px' }}>{activeAttachment.file.name}</h3>
            <span style={{ fontSize: '13px', opacity: 0.7 }}>{activeAttachment.file.type || t('attachment', { defaultValue: 'Tệp đính kèm' })}</span>
          </div>
        ) : null}

        <div className="preview-metadata" style={{
          position: 'absolute', top: '20px', right: '20px',
          background: 'rgba(0,0,0,0.6)', padding: '8px 12px', borderRadius: '8px',
          fontSize: '13px'
        }}>
          {formatBytes(activeAttachment.size)}
        </div>
      </div>

      {isUploading && (
        <div style={{ padding: '0 24px 10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '6px', opacity: 0.9 }}>
            <span>{t('uploadingFiles', { defaultValue: 'Đang tải tệp lên...' })}</span>
            <span>{uploadProgress}%</span>
          </div>
          <div style={{ height: '6px', borderRadius: '999px', background: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}>
            <div style={{ width: `${uploadProgress}%`, height: '100%', background: 'var(--primary)', transition: 'width 0.15s ease' }} />
          </div>
        </div>
      )}

      <div className="preview-caption-row" style={{ padding: '0 20px 8px', display: 'flex', justifyContent: 'center' }}>
        <input
          type="text"
          disabled={isUploading}
          value={activeAttachment.caption || ''}
          onChange={(e) => onUpdate(activeAttachment.id, { caption: e.target.value })}
          placeholder={t('captionPlaceholder', { defaultValue: 'Thêm chú thích cho tệp này...' })}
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
