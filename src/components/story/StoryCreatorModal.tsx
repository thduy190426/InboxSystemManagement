import '../../styles/story.css'
import '../../styles/story/studio-creator.css'
import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Camera, Image as ImageIcon, Loader2 } from 'lucide-react'
import { storyApi } from '../../services/api/storyApi'
import { useTranslation } from 'react-i18next'
import { StoryCameraViewfinder } from './StoryCameraViewfinder'
import { StoryStudioEditor } from './StoryStudioEditor'
import type { StoryStudioMetadata } from './StoryStudioEditor'
import { STORY_FILTER_CSS_MAP } from './StoryFilterSelector'
import { trimAudioFileToWav } from '../../utils/audioTrimmer'

const MAX_IMAGE_SIZE_BYTES = 15 * 1024 * 1024
const MAX_VIDEO_SIZE_BYTES = 50 * 1024 * 1024
const STANDARD_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
])
const STORY_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/pjpeg': '.jpg',
  'image/jfif': '.jpg',
  'image/png': '.png',
  'image/x-png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'video/mp4': '.mp4',
  'video/x-m4v': '.mp4',
  'video/m4v': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
}

function resolveStoryMediaExt(mime: string, originalName: string): string {
  const normalizedMime = mime.split(';')[0].trim().toLowerCase()
  if (STORY_MIME_TO_EXT[normalizedMime]) {
    return STORY_MIME_TO_EXT[normalizedMime]
  }
  const match = originalName.toLowerCase().match(/\.(jpe?g|png|gif|webp|avif|mp4|webm|mov|m4v)$/)
  if (match) {
    return match[0] === '.m4v' ? '.mp4' : match[0]
  }
  return '.jpg'
}

function ensureNamedStoryMediaFile(rawFile: Blob, originalName: string, fallbackMime = 'image/jpeg'): File {
  const rawName = rawFile instanceof File && rawFile.name && rawFile.name !== 'blob' ? rawFile.name : originalName
  const baseMime = (rawFile.type || fallbackMime).split(';')[0].trim().toLowerCase()
  const canonicalMime =
    baseMime === 'image/pjpeg' || baseMime === 'image/jfif'
      ? 'image/jpeg'
      : baseMime === 'image/x-png'
        ? 'image/png'
        : baseMime === 'video/x-m4v' || baseMime === 'video/m4v'
          ? 'video/mp4'
          : baseMime || fallbackMime
  const ext = resolveStoryMediaExt(canonicalMime, rawName)
  const strippedBase = rawName.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_') || `story_${Date.now()}`
  const targetName = `${strippedBase}${ext}`

  if (rawFile instanceof File && rawFile.name === targetName && rawFile.type === canonicalMime) {
    return rawFile
  }
  return new File([rawFile], targetName, { type: canonicalMime, lastModified: Date.now() })
}

async function renderImageToJpegFile(file: File, cssFilter = 'none'): Promise<File> {
  if ((cssFilter === 'none' || !cssFilter) && STANDARD_IMAGE_MIMES.has(file.type.toLowerCase())) {
    return file
  }
  if (file.type === 'image/gif') {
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
        ctx.filter = cssFilter || 'none'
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
    const mimeLower = selectedFile.type.toLowerCase()
    const isVideoExt = /\.(mp4|webm|mov|m4v)$/i.test(selectedFile.name)
    const isImageExt = /\.(jpe?g|jfif|png|gif|webp|avif)$/i.test(selectedFile.name)
    const isVideoFile = mimeLower.startsWith('video/') || (!mimeLower && isVideoExt)
    const isImageFile =
      (mimeLower.startsWith('image/') && mimeLower !== 'image/svg+xml') || (!mimeLower && isImageExt)
    if (!isVideoFile && !isImageFile) {
      pushToast(t('invalidMediaType', { defaultValue: 'Chỉ hỗ trợ tệp ảnh hoặc video hợp lệ' }), 'error')
      return
    }
    if (isVideoFile && selectedFile.size > MAX_VIDEO_SIZE_BYTES) {
      pushToast(t('videoTooLarge', { defaultValue: 'Video vượt quá giới hạn tối đa 50 MB' }), 'error')
      return
    }
    if (isImageFile && selectedFile.size > MAX_IMAGE_SIZE_BYTES) {
      pushToast(t('imageTooLarge', { defaultValue: 'Ảnh vượt quá giới hạn tối đa 15 MB' }), 'error')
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
      let fileToUpload: Blob = file
      let burnedInFilter = false
      const isImageMedia =
        file.type.startsWith('image/') || /\.(jpe?g|jfif|png|gif|webp|avif)$/i.test(file.name)

      if (isImageMedia && file.type !== 'image/gif') {
        const cssFilter = metadata.filter ? STORY_FILTER_CSS_MAP[metadata.filter] || 'none' : 'none'
        const normalizedImage = await renderImageToJpegFile(file, cssFilter)
        if (normalizedImage !== file && cssFilter !== 'none') {
          burnedInFilter = true
        }
        fileToUpload = normalizedImage

        if (fileToUpload.size > 1024 * 1024) {
          try {
            const { default: imageCompression } = await import('browser-image-compression')
            fileToUpload = await imageCompression(fileToUpload as File, {
              maxSizeMB: 1,
              maxWidthOrHeight: 1920,
              useWebWorker: true,
            })
          } catch (compErr) {
            console.warn('Image compression fallback to original:', compErr)
          }
        }
      }

      const finalUploadFile = ensureNamedStoryMediaFile(
        fileToUpload,
        file.name,
        isImageMedia ? 'image/jpeg' : file.type || 'video/mp4',
      )

      let customMusicFile: File | null = metadata.music?.file || null
      let musicStartTime = typeof metadata.music?.startTime === 'number' ? metadata.music.startTime : undefined
      let musicDuration = typeof metadata.music?.duration === 'number' ? metadata.music.duration : undefined

      if (customMusicFile && metadata.music) {
        const shouldPhysicalTrim =
          (typeof musicStartTime === 'number' && musicStartTime > 0) ||
          (typeof musicDuration === 'number' &&
            musicDuration > 0 &&
            (!metadata.music.durationSeconds || musicDuration < metadata.music.durationSeconds - 0.5)) ||
          customMusicFile.size > 9.5 * 1024 * 1024

        if (shouldPhysicalTrim) {
          const trimStart = typeof musicStartTime === 'number' ? musicStartTime : 0
          const trimDur = typeof musicDuration === 'number' && musicDuration > 0 ? musicDuration : 15
          const trimmedResult = await trimAudioFileToWav(customMusicFile, trimStart, trimDur)
          customMusicFile = trimmedResult.file
          musicStartTime = trimmedResult.startTime
          musicDuration = trimmedResult.duration
        }

        if (customMusicFile.size > 10 * 1024 * 1024) {
          pushToast(t('audioTooLarge', { defaultValue: 'Tệp âm thanh vượt quá giới hạn tối đa 10 MB' }), 'error')
          setIsUploading(false)
          return
        }
      }

      const serializableMetadata: StoryStudioMetadata = {
        ...metadata,
        filter: burnedInFilter ? 'normal' : metadata.filter,
        music: metadata.music
          ? {
              id: metadata.music.id,
              title: metadata.music.title,
              artist: metadata.music.artist,
              url: metadata.music.url,
              ...(metadata.music.artworkUrl ? { artworkUrl: metadata.music.artworkUrl } : {}),
              ...(metadata.music.durationSeconds ? { durationSeconds: metadata.music.durationSeconds } : {}),
              ...(metadata.music.source ? { source: metadata.music.source } : {}),
              ...(musicStartTime !== undefined ? { startTime: musicStartTime } : {}),
              ...(musicDuration !== undefined ? { duration: musicDuration } : {}),
            }
          : null,
      }

      const textPayload = JSON.stringify(serializableMetadata)
      await storyApi.createStory(finalUploadFile, privacy, textPayload, customMusicFile)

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
              backdropFilter: 'var(--app-blur)',
              WebkitBackdropFilter: 'var(--app-blur)',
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
              {t('uploading', { defaultValue: 'Đang tải lên và xuất bản Story' })}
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
          <div className="story-source-grid">
            <button
              type="button"
              className="story-source-card story-source-card--camera"
              onClick={() => setShowCamera(true)}
            >
              <div className="story-source-icon story-source-icon--camera">
                <Camera size={26} />
              </div>
              <p className="story-source-title">
                {t('openCamera', { defaultValue: 'Chụp / Quay Camera' })}
              </p>
              <span className="story-source-desc">
                {t('cameraDesc', { defaultValue: 'Chụp ảnh hoặc quay video 15s trực tiếp' })}
              </span>
            </button>

            <button
              type="button"
              className="story-source-card story-source-card--gallery"
              onClick={() => fileInputRef.current?.click()}
            >
              <div className="story-source-icon story-source-icon--gallery">
                <ImageIcon size={26} />
              </div>
              <p className="story-source-title">
                {t('uploadFromDevice', { defaultValue: 'Thư viện thiết bị' })}
              </p>
              <span className="story-source-desc">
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
