import { useState, useCallback, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import Cropper from 'react-easy-crop'
import type { Area } from 'react-easy-crop'
import { getCroppedImg } from '../../utils/cropImage'
import { X, Check, RotateCw, ZoomIn } from 'lucide-react'

type AvatarCropperProps = {
  imageSrc: string
  onCancel: () => void
  onCropped: (croppedBlob: Blob) => void
}

export function AvatarCropper({ imageSrc, onCancel, onCropped }: AvatarCropperProps) {
  const { t } = useTranslation('profile')
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [isClosing, setIsClosing] = useState(false)
  const [cropError, setCropError] = useState<string | null>(null)

  const requestClose = useCallback(() => {
    if (isClosing || isProcessing) return
    setIsClosing(true)
    window.setTimeout(() => onCancel(), 180)
  }, [isClosing, isProcessing, onCancel])

  const onCropComplete = useCallback((_croppedArea: Area, croppedAreaPixels: Area) => {
    setCroppedAreaPixels(croppedAreaPixels)
  }, [])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return
      if (e.key === 'Escape' && !isProcessing) {
        e.preventDefault()
        requestClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isProcessing, requestClose])

  const handleCrop = async () => {
    if (!croppedAreaPixels) return
    setCropError(null)
    try {
      setIsProcessing(true)
      const isTransparentSource = /^data:image\/(png|webp)/i.test(imageSrc)
      const croppedBlob = await getCroppedImg(
        imageSrc,
        croppedAreaPixels,
        rotation,
        isTransparentSource ? 'image/png' : 'image/jpeg',
      )
      if (croppedBlob) {
        onCropped(croppedBlob)
      } else {
        setCropError(t('errorCropping', { defaultValue: 'Không thể cắt ảnh, vui lòng thử lại' }))
      }
    } catch (e) {
      console.error('Error cropping avatar:', e)
      setCropError(t('errorCropping', { defaultValue: 'Không thể cắt ảnh, vui lòng thử lại' }))
    } finally {
      setIsProcessing(false)
    }
  }

  return (
    <div
      className={`avatar-cropper-backdrop${isClosing ? ' is-exiting' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('changeAvatar', { defaultValue: 'Cắt ảnh đại diện' })}
      onClick={() => !isProcessing && requestClose()}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(5, 7, 11, 0.48)',
        zIndex: 99999,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        backdropFilter: 'var(--app-blur)',
        WebkitBackdropFilter: 'var(--app-blur)',
      }}
    >
      <div
        className={`avatar-cropper-panel${isClosing ? ' is-exiting' : ''}`}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          width: '90%',
          maxWidth: '500px',
          height: '50vh',
          minHeight: '360px',
          backgroundColor: '#111',
          borderRadius: '16px',
          overflow: 'hidden',
          boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
        }}
      >
        <Cropper
          image={imageSrc}
          crop={crop}
          zoom={zoom}
          rotation={rotation}
          aspect={1}
          cropShape="round"
          showGrid={false}
          onCropChange={setCrop}
          onCropComplete={onCropComplete}
          onZoomChange={setZoom}
        />
      </div>

      {cropError && (
        <div
          role="alert"
          onClick={(e) => e.stopPropagation()}
          style={{
            marginTop: '12px',
            padding: '8px 14px',
            borderRadius: '10px',
            background: 'rgba(239, 68, 68, 0.2)',
            color: '#fecaca',
            fontSize: '0.85rem',
          }}
        >
          {cropError}
        </div>
      )}

      <div
        className={`avatar-cropper-controls${isClosing ? ' is-exiting' : ''}`}
        onClick={(e) => e.stopPropagation()}
        style={{
          marginTop: '18px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '12px',
          zIndex: 100000,
          backgroundColor: 'var(--surface)',
          border: '1px solid var(--line)',
          padding: '14px 22px',
          borderRadius: '20px',
          boxShadow: 'var(--shadow)',
          width: 'min(90%, 420px)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%' }}>
          <ZoomIn size={16} color="var(--muted)" />
          <input
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            aria-label={t('zoomAvatar', { defaultValue: 'Thu phóng ảnh' })}
            style={{ flex: 1 }}
          />
          <button
            type="button"
            onClick={() => setRotation((prev) => (prev + 90) % 360)}
            disabled={isProcessing}
            aria-label={t('rotateAvatar', { defaultValue: 'Xoay ảnh 90 độ' })}
            title={t('rotateAvatar', { defaultValue: 'Xoay ảnh 90 độ' })}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              border: '1px solid var(--line)',
              backgroundColor: 'var(--surface-soft)',
              color: 'var(--text)',
              cursor: 'pointer',
            }}
          >
            <RotateCw size={15} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: '12px' }}>
          <button
            type="button"
            data-modal-close="true"
            onClick={requestClose}
            disabled={isProcessing}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              padding: '10px 20px',
              borderRadius: '20px',
              border: '1px solid var(--line)',
              backgroundColor: 'var(--surface-soft)',
              color: 'var(--text)',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '14px',
              transition: 'background-color 0.2s',
            }}
          >
            <X size={18} />
            <span>{t('cancel', { defaultValue: 'Hủy bỏ' })}</span>
          </button>
          <button
            type="button"
            data-modal-confirm="true"
            onClick={handleCrop}
            disabled={isProcessing}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              padding: '10px 20px',
              borderRadius: '20px',
              border: 'none',
              backgroundColor: 'var(--primary)',
              color: '#fff',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '14px',
              transition: 'background-color 0.2s',
              opacity: isProcessing ? 0.7 : 1,
            }}
          >
            <Check size={18} />
            <span>{isProcessing ? t('processing', { defaultValue: 'Đang xử lý' }) : t('applyAvatar', { defaultValue: 'Áp dụng ảnh' })}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
