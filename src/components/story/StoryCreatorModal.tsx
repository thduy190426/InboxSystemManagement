import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Camera, Image as ImageIcon, Loader2 } from 'lucide-react'
import imageCompression from 'browser-image-compression'
import { storyApi } from '../../services/api/storyApi'
import { useTranslation } from 'react-i18next'
import { StoryCameraViewfinder } from './StoryCameraViewfinder'
import { StoryStudioEditor } from './StoryStudioEditor'
import type { StoryStudioMetadata } from './StoryStudioEditor'
import { STORY_FILTER_CSS_MAP } from './StoryFilterSelector'

const MAX_IMAGE_SIZE_BYTES = 15 * 1024 * 1024
const MAX_VIDEO_SIZE_BYTES = 50 * 1024 * 1024

async function applyFilterToImageFile(file: File, filterId: string): Promise<File> {
  const cssFilter = STORY_FILTER_CSS_MAP[filterId]
  if (!cssFilter || cssFilter === 'none' || file.type === 'image/gif') {
    return file
  }
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth || img.width
        canvas.height = img.naturalHeight || img.height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          URL.revokeObjectURL(objectUrl)
          resolve(file)
          return
        }
        ctx.filter = cssFilter
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl)
            if (!blob) {
              resolve(file)
              return
            }
            const baseName = file.name.replace(/\.[^/.]+$/, '') || 'story'
            resolve(new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' }))
          },
          'image/jpeg',
          0.92,
        )
      } catch {
        URL.revokeObjectURL(objectUrl)
        resolve(file)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      resolve(file)
    }
    img.src = objectUrl
  })
}

type StoryCreatorModalProps = {
  onClose: () => void
  onSuccess: () => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
  isClosing?: boolean
}

export function StoryCreatorModal({
  onClose,
  onSuccess,
  pushToast,
  isClosing,
}: StoryCreatorModalProps) {
  const { t } = useTranslation('story')
  const [mounted, setMounted] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [showCamera, setShowCamera] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setMounted(true)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isUploading && !showCamera && !file) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      setMounted(false)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isUploading, showCamera, file, onClose])

  const handleSelectFile = (selectedFile: File) => {
    const isVideoFile = selectedFile.type.startsWith('video/')
    const isImageFile = selectedFile.type.startsWith('image/')
    if (!isVideoFile && !isImageFile) {
      pushToast(t('invalidMediaType', { defaultValue: 'Chỉ hỗ trợ tệp ảnh hoặc video hợp lệ!' }), 'error')
      return
    }
    if (isVideoFile && selectedFile.size > MAX_VIDEO_SIZE_BYTES) {
      pushToast(t('videoTooLarge', { defaultValue: 'Video vượt quá giới hạn tối đa 50 MB!' }), 'error')
      return
    }
    if (isImageFile && selectedFile.size > MAX_IMAGE_SIZE_BYTES) {
      pushToast(t('imageTooLarge', { defaultValue: 'Ảnh vượt quá giới hạn tối đa 15 MB!' }), 'error')
      return
    }
    setFile(selectedFile)
    setShowCamera(false)
  }

  const handlePublishStory = async (
    metadata: StoryStudioMetadata,
    privacy: 'public' | 'friends' | 'close_friends' | 'only_me'
  ) => {
    if (!file) return

    setIsUploading(true)
    try {
      let fileToUpload = file
      let burnedInFilter = false

      if (file.type.startsWith('image/') && file.type !== 'image/gif') {
        if (metadata.filter && metadata.filter !== 'normal') {
          const filteredFile = await applyFilterToImageFile(fileToUpload, metadata.filter)
          if (filteredFile !== fileToUpload) {
            fileToUpload = filteredFile
            burnedInFilter = true
          }
        }
        if (fileToUpload.size > 1024 * 1024) {
          try {
            fileToUpload = await imageCompression(fileToUpload, {
              maxSizeMB: 1,
              maxWidthOrHeight: 1920,
              useWebWorker: true,
            })
          } catch (compErr) {
            console.warn('Image compression fallback to original:', compErr)
          }
        }
      }

      const customMusicFile = metadata.music?.file || null
      const serializableMetadata: StoryStudioMetadata = {
        ...metadata,
        filter: burnedInFilter ? 'normal' : metadata.filter,
        music: metadata.music
          ? {
              id: metadata.music.id,
              title: metadata.music.title,
              artist: metadata.music.artist,
              url: metadata.music.url,
            }
          : null,
      }

      const textPayload = JSON.stringify(serializableMetadata)
      await storyApi.createStory(fileToUpload, privacy, textPayload, customMusicFile)

      window.dispatchEvent(new CustomEvent('story:refresh'))
      pushToast(t('postSuccess'), 'info')
      onSuccess()
    } catch (err: any) {
      pushToast(err?.message || t('postError'), 'error')
      setIsUploading(false)
    }
  }

  if (!mounted || typeof document === 'undefined') return null

  
  if (showCamera) {
    return createPortal(
      <StoryCameraViewfinder
        onCapture={handleSelectFile}
        onSelectFile={handleSelectFile}
        onClose={() => setShowCamera(false)}
      />,
      document.body
    )
  }

  
  if (file) {
    return createPortal(
      <>
        <StoryStudioEditor
          mediaFile={file}
          onPublish={handlePublishStory}
          onClose={() => setFile(null)}
        />
        {isUploading && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1300,
              background: 'rgba(0, 0, 0, 0.75)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '16px',
              color: '#fff',
            }}
          >
            <Loader2 size={42} className="cp-spinner" style={{ animation: 'spin 1s linear infinite' }} />
            <p style={{ fontWeight: 600, fontSize: '1rem' }}>
              {t('uploading', { defaultValue: 'Đang tải lên và xuất bản Story...' })}
            </p>
          </div>
        )}
      </>,
      document.body
    )
  }

  
  return createPortal(
    <div
      className={`story-creator-overlay ${isClosing ? 'is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('createStory', { defaultValue: 'Tạo tin mới' })}
    >
      <div className={`story-creator-modal ${isClosing ? 'is-closing' : ''}`}>
        <header>
          <h2>{t('createStory', { defaultValue: 'Tạo tin mới' })}</h2>
          <button
            className="close-btn"
            onClick={onClose}
            disabled={isUploading}
            type="button"
            aria-label={t('close', { defaultValue: 'Đóng' })}
          >
            &times;
          </button>
        </header>

        <div className="story-creator-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))', gap: '16px', padding: '16px 0' }}>
            <button
              type="button"
              className="upload-placeholder"
              style={{ minHeight: '180px', margin: 0, cursor: 'pointer', border: '2px dashed rgba(99, 102, 241, 0.5)' }}
              onClick={() => setShowCamera(true)}
            >
              <div
                style={{
                  width: '56px',
                  height: '56px',
                  borderRadius: '50%',
                  background: 'rgba(99, 102, 241, 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#6366f1',
                  marginBottom: '10px',
                }}
              >
                <Camera size={28} />
              </div>
              <p style={{ fontWeight: 700, margin: '4px 0', color: 'var(--text)' }}>
                {t('openCamera', { defaultValue: 'Chụp / Quay Camera' })}
              </p>
              <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                {t('cameraDesc', { defaultValue: 'Chụp ảnh hoặc quay video 15s trực tiếp' })}
              </span>
            </button>

            <button
              type="button"
              className="upload-placeholder"
              style={{ minHeight: '180px', margin: 0, cursor: 'pointer', border: '2px dashed var(--line)' }}
              onClick={() => fileInputRef.current?.click()}
            >
              <div
                style={{
                  width: '56px',
                  height: '56px',
                  borderRadius: '50%',
                  background: 'var(--surface-soft)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--text)',
                  marginBottom: '10px',
                }}
              >
                <ImageIcon size={28} />
              </div>
              <p style={{ fontWeight: 700, margin: '4px 0', color: 'var(--text)' }}>
                {t('uploadFromDevice', { defaultValue: 'Thư viện thiết bị' })}
              </p>
              <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                {t('uploadDesc', { defaultValue: 'Chọn ảnh hoặc video từ máy tính' })}
              </span>
            </button>
          </div>

          <input
            type="file"
            ref={fileInputRef}
            onChange={e => {
              const selected = e.target.files?.[0]
              e.target.value = ''
              if (selected) handleSelectFile(selected)
            }}
            accept="image/*,video/*"
            hidden
          />
        </div>
      </div>
    </div>,
    document.body
  )
}
