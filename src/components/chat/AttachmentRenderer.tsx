import { useState, type MutableRefObject } from 'react'
import type { TFunction } from 'i18next'
import { CheckCircle2, Download, Eye, EyeOff } from 'lucide-react'
import type { Message, MessageAttachment } from '../../types'
import { AudioAttachmentPlayer } from '../panels/AudioAttachmentPlayer'
import { toSafeUrl } from '../../utils/urlExtract'
import { isTextPreviewableFile } from '../../utils/textFilePreview'
import {
  detectDocumentPreviewSupport,
  getDocumentPreviewMeta,
} from '../../utils/documentPreview'
import {
  recordAttachmentLocal,
  useLocalAttachmentStatus,
} from '../../hooks/chat/useLocalAttachmentStatus'
import { handlePreventAssetDragStart } from '../../utils/preventAssetDrag'
import { FileExtensionIconBadge, TextFilePreviewModal } from './TextFilePreviewModal'
import { DocumentPreviewModal } from './DocumentPreviewModal'

export function isPdfAttachment(attachment: MessageAttachment) {
  return getDocumentPreviewMeta(attachment.name, attachment.mimeType)?.isPdf === true
}

export function isVideoAttachment(attachment: MessageAttachment) {
  return attachment.mimeType.startsWith('video/')
}

interface AttachmentDownloadLinkProps {
  attachment: MessageAttachment
  label: string
}

export function AttachmentDownloadLink({
  attachment,
  label,
  savedLabel,
  savedTitle,
}: AttachmentDownloadLinkProps & { savedLabel?: string; savedTitle?: string }) {
  const safeUrl = toSafeUrl(attachment.url, { allowRelativeUploads: true })
  const localOrigin = useLocalAttachmentStatus(attachment)
  if (!safeUrl) {
    return null
  }
  if (localOrigin) {
    return (
      <span
        className="attachment-saved-badge"
        title={savedTitle || savedLabel || label}
      >
        <CheckCircle2 size={14} aria-hidden="true" />
        <span>{savedLabel || 'Đã lưu'}</span>
      </span>
    )
  }
  return (
    <a
      className="attachment-download-button"
      download={attachment.name}
      draggable={false}
      href={safeUrl}
      onClick={() => recordAttachmentLocal(attachment, 'downloaded')}
      onDragStart={(e) => e.preventDefault()}
      rel="noopener noreferrer"
      target="_blank"
      title={label}
    >
      <Download size={15} />
      <span>{label}</span>
    </a>
  )
}

interface AttachmentPreviewItemProps {
  attachment: MessageAttachment
  messageId?: string
  t: TFunction
  activeAudioElRef: MutableRefObject<HTMLAudioElement | null>
  playingAudioId: string | null
  onPlayAudioInstance: (instanceKey: string | null) => void
  onSelectGalleryImage: (attachment: MessageAttachment) => void
  onMarkAttachmentViewedOnce?: (messageId: string) => Promise<string | null>
}

export function AttachmentPreviewItem({
  attachment,
  messageId,
  t,
  activeAudioElRef,
  playingAudioId,
  onPlayAudioInstance,
  onSelectGalleryImage,
  onMarkAttachmentViewedOnce,
}: AttachmentPreviewItemProps) {
  const [isTextPreviewOpen, setIsTextPreviewOpen] = useState(false)
  const [isDocumentPreviewOpen, setIsDocumentPreviewOpen] = useState(false)
  if (attachment.viewOnce) {
    const isOpened = Boolean(attachment.viewedAt)
    return (
      <div
        className={`message-view-once-card ${isOpened ? 'is-opened' : ''}`}
        key={attachment.id || `${messageId}-view-once`}
      >
        <button
          type="button"
          disabled={isOpened || !messageId || !onMarkAttachmentViewedOnce}
          onClick={async () => {
            if (!messageId || !onMarkAttachmentViewedOnce) return
            const revealedUrl = await onMarkAttachmentViewedOnce(messageId)
            if (revealedUrl) {
              onSelectGalleryImage({
                ...attachment,
                url: revealedUrl,
                viewOnce: true,
              })
            }
          }}
        >
          {isOpened ? <EyeOff size={18} /> : <Eye size={18} />}
          <span>
            <strong>
              {isOpened
                ? t('viewOnceOpened', { defaultValue: 'Đã xem nội dung một lần' })
                : t('viewOnceTapToOpen', { defaultValue: 'Ảnh xem một lần · Nhấn để mở' })}
            </strong>
            <small>{attachment.meta}</small>
          </span>
        </button>
      </div>
    )
  }

  if (attachment.type === 'image') {
    const safeImageUrl = toSafeUrl(attachment.url, { allowRelativeUploads: true }) || ''
    if (!safeImageUrl) return null
    return (
      <div className="message-image-attachment" key={attachment.url}>
        <button
          className="message-image-link"
          onClick={() => onSelectGalleryImage(attachment)}
          title={attachment.name}
          type="button"
        >
          <img alt={attachment.name} src={safeImageUrl} loading="eager" decoding="async" draggable={false} />
        </button>
      </div>
    )
  }

  if (attachment.type === 'audio') {
    const instanceKey = `${messageId || 'msg'}:${attachment.url}`
    return (
      <AudioAttachmentPlayer
        key={instanceKey}
        attachment={attachment}
        activeAudioElRef={activeAudioElRef}
        activeInstanceKey={playingAudioId}
        instanceKey={instanceKey}
        onPlayInstance={onPlayAudioInstance}
      />
    )
  }

  const downloadLabel = t('downloadBtn')
  const savedLabel = t('savedOnDeviceLabel', { defaultValue: 'Đã lưu' })
  const savedTitle = t('savedOnDeviceTitle', { defaultValue: 'Tệp đã có sẵn trên thiết bị này' })

  if (isVideoAttachment(attachment)) {
    const safeVideoUrl = toSafeUrl(attachment.url, { allowRelativeUploads: true }) || ''
    if (!safeVideoUrl) return null
    return (
      <div className="message-video-attachment" key={attachment.url}>
        <video controls preload="metadata" src={safeVideoUrl} draggable={false} />
        <div className="attachment-toolbar">
          <span>{attachment.name}</span>
          <AttachmentDownloadLink
            attachment={attachment}
            label={downloadLabel}
            savedLabel={savedLabel}
            savedTitle={savedTitle}
          />
        </div>
      </div>
    )
  }

  if (isPdfAttachment(attachment)) {
    const safeUrl = toSafeUrl(attachment.url, { allowRelativeUploads: true }) || ''
    const pdfSupport = detectDocumentPreviewSupport('pdf')
    const previewLabel = t('previewFileBtn', { defaultValue: 'Xem trước' })
    const pdfHint = pdfSupport.supported
      ? previewLabel
      : t('previewDownloadOnlyBadge', { defaultValue: 'Tải xuống để xem' })
    return (
      <>
        <div className="message-pdf-attachment message-doc-attachment" key={attachment.url}>
          <button
            aria-label={`${attachment.name} · ${pdfHint}`}
            className="message-file-link is-clickable is-previewable"
            draggable={false}
            onClick={(event) => {
              if (event.currentTarget.closest('[role="checkbox"]')) return
              setIsDocumentPreviewOpen(true)
            }}
            onDragStart={handlePreventAssetDragStart}
            title={`${attachment.name} · ${pdfHint}`}
            type="button"
          >
            <FileExtensionIconBadge fileName={attachment.name} mimeType={attachment.mimeType} />
            <span className="message-file-meta">
              <strong>{attachment.name}</strong>
              <small>
                {attachment.meta}
                {' · '}
                {pdfHint}
              </small>
            </span>
          </button>
          <div className="attachment-toolbar">
            {safeUrl ? (
              <button
                className="attachment-preview-button"
                onClick={(event) => {
                  if (event.currentTarget.closest('[role="checkbox"]')) return
                  setIsDocumentPreviewOpen(true)
                }}
                type="button"
              >
                <Eye size={14} />
                <span>{previewLabel}</span>
              </button>
            ) : null}
            <AttachmentDownloadLink
              attachment={attachment}
              label={downloadLabel}
              savedLabel={savedLabel}
              savedTitle={savedTitle}
            />
          </div>
        </div>
        {isDocumentPreviewOpen ? (
          <DocumentPreviewModal
            attachment={attachment}
            onClose={() => setIsDocumentPreviewOpen(false)}
          />
        ) : null}
      </>
    )
  }

  const canPreviewText = isTextPreviewableFile(attachment.name, attachment.mimeType)
  const docPreviewMeta = getDocumentPreviewMeta(attachment.name, attachment.mimeType)
  const docSupport = docPreviewMeta ? detectDocumentPreviewSupport(docPreviewMeta.kind) : null
  const previewLabel = t('previewFileBtn', { defaultValue: 'Xem trước' })
  const downloadOnlyLabel = t('previewDownloadOnlyBadge', { defaultValue: 'Tải xuống để xem' })
  const safeFileUrl = toSafeUrl(attachment.url, { allowRelativeUploads: true })
  const isLocalFileAvailable = Boolean(useLocalAttachmentStatus(attachment))
  const fileTooltip = canPreviewText
    ? `${attachment.name} · ${previewLabel}`
    : docPreviewMeta
      ? `${attachment.name} · ${docSupport?.supported ? previewLabel : downloadOnlyLabel}`
      : isLocalFileAvailable
        ? `${attachment.name} · ${savedTitle}`
        : `${attachment.name} · ${downloadLabel}`

  return (
    <>
      {canPreviewText ? (
        <button
          aria-label={fileTooltip}
          className="message-file-link is-clickable is-previewable"
          draggable={false}
          key={attachment.url}
          onClick={(event) => {
            if (event.currentTarget.closest('[role="checkbox"]')) return
            setIsTextPreviewOpen(true)
          }}
          onDragStart={handlePreventAssetDragStart}
          title={fileTooltip}
          type="button"
        >
          <FileExtensionIconBadge fileName={attachment.name} mimeType={attachment.mimeType} />
          <span className="message-file-meta">
            <strong>{attachment.name}</strong>
            <small>{attachment.meta}</small>
          </span>
        </button>
      ) : docPreviewMeta ? (
        <button
          aria-label={fileTooltip}
          className={`message-file-link is-clickable ${docSupport?.supported ? 'is-previewable' : 'is-download-only'}`}
          draggable={false}
          key={attachment.url}
          onClick={(event) => {
            if (event.currentTarget.closest('[role="checkbox"]')) return
            setIsDocumentPreviewOpen(true)
          }}
          onDragStart={handlePreventAssetDragStart}
          title={fileTooltip}
          type="button"
        >
          <FileExtensionIconBadge fileName={attachment.name} mimeType={attachment.mimeType} />
          <span className="message-file-meta">
            <strong>{attachment.name}</strong>
            <small>
              {attachment.meta}
              {' · '}
              {docSupport?.supported ? previewLabel : downloadOnlyLabel}
            </small>
          </span>
        </button>
      ) : safeFileUrl ? (
        <a
          aria-label={fileTooltip}
          className="message-file-link is-clickable"
          download={attachment.name}
          draggable={false}
          href={safeFileUrl}
          key={attachment.url}
          onClick={(event) => {
            if (event.currentTarget.closest('[role="checkbox"]')) {
              event.preventDefault()
              return
            }
            recordAttachmentLocal(attachment, 'downloaded')
          }}
          onDragStart={handlePreventAssetDragStart}
          rel="noopener noreferrer"
          target="_blank"
          title={fileTooltip}
        >
          <FileExtensionIconBadge fileName={attachment.name} mimeType={attachment.mimeType} />
          <span className="message-file-meta">
            <strong>{attachment.name}</strong>
            <small>{attachment.meta}</small>
          </span>
        </a>
      ) : (
        <div className="message-file-link" key={attachment.url}>
          <FileExtensionIconBadge fileName={attachment.name} mimeType={attachment.mimeType} />
          <span className="message-file-meta">
            <strong>{attachment.name}</strong>
            <small>{attachment.meta}</small>
          </span>
        </div>
      )}
      {isTextPreviewOpen ? (
        <TextFilePreviewModal
          attachment={attachment}
          onClose={() => setIsTextPreviewOpen(false)}
        />
      ) : null}
      {isDocumentPreviewOpen ? (
        <DocumentPreviewModal
          attachment={attachment}
          onClose={() => setIsDocumentPreviewOpen(false)}
        />
      ) : null}
    </>
  )
}

interface AttachmentGalleryProps {
  images: MessageAttachment[]
  messageId?: string
  t: TFunction
  activeAudioElRef: MutableRefObject<HTMLAudioElement | null>
  playingAudioId: string | null
  onPlayAudioInstance: (instanceKey: string | null) => void
  onSelectGalleryImage: (attachment: MessageAttachment) => void
  onMarkAttachmentViewedOnce?: (messageId: string) => Promise<string | null>
}

export function AttachmentGallery({
  images,
  messageId,
  t,
  activeAudioElRef,
  playingAudioId,
  onPlayAudioInstance,
  onSelectGalleryImage,
  onMarkAttachmentViewedOnce,
}: AttachmentGalleryProps) {
  if (images.length === 1) {
    return (
      <AttachmentPreviewItem
        attachment={images[0]}
        messageId={messageId}
        t={t}
        activeAudioElRef={activeAudioElRef}
        playingAudioId={playingAudioId}
        onPlayAudioInstance={onPlayAudioInstance}
        onSelectGalleryImage={onSelectGalleryImage}
        onMarkAttachmentViewedOnce={onMarkAttachmentViewedOnce}
      />
    )
  }

  const gridClass = `message-image-gallery gallery-count-${images.length > 4 ? 'many' : images.length}`

  return (
    <div className={gridClass}>
      {images.map((img) => {
        const safeGalleryUrl = toSafeUrl(img.url, { allowRelativeUploads: true }) || ''
        if (!safeGalleryUrl) return null
        return (
          <button
            key={img.url}
            className="gallery-image-link"
            onClick={() => onSelectGalleryImage(img)}
            title={img.name}
            type="button"
          >
            <img alt={img.name} src={safeGalleryUrl} loading="eager" decoding="async" draggable={false} />
          </button>
        )
      })}
    </div>
  )
}

interface MessageAttachmentsProps {
  message: Message
  t: TFunction
  activeAudioElRef: MutableRefObject<HTMLAudioElement | null>
  playingAudioId: string | null
  onPlayAudioInstance: (instanceKey: string | null) => void
  onSelectGalleryImage: (attachment: MessageAttachment) => void
  onMarkAttachmentViewedOnce?: (messageId: string) => Promise<string | null>
}

export function MessageAttachments({
  message,
  t,
  activeAudioElRef,
  playingAudioId,
  onPlayAudioInstance,
  onSelectGalleryImage,
  onMarkAttachmentViewedOnce,
}: MessageAttachmentsProps) {
  if (!message.attachments?.length) {
    return null
  }

  const isGif = (a: MessageAttachment) =>
    a.mimeType === 'image/gif' ||
    a.name.toLowerCase().endsWith('.gif') ||
    a.url.toLowerCase().includes('.gif')

  const imageAttachments = message.attachments.filter((a) => a.type === 'image' && !isGif(a) && !a.viewOnce)
  const otherAttachments = message.attachments.filter((a) => !(a.type === 'image' && !isGif(a) && !a.viewOnce))

  return (
    <div className="message-attachments">
      {imageAttachments.length > 0 ? (
        <AttachmentGallery
          images={imageAttachments}
          messageId={message.id}
          t={t}
          activeAudioElRef={activeAudioElRef}
          playingAudioId={playingAudioId}
          onPlayAudioInstance={onPlayAudioInstance}
          onSelectGalleryImage={onSelectGalleryImage}
          onMarkAttachmentViewedOnce={onMarkAttachmentViewedOnce}
        />
      ) : null}
      {otherAttachments.map((attachment) => (
        <AttachmentPreviewItem
          key={attachment.id || attachment.url}
          attachment={attachment}
          messageId={message.id}
          t={t}
          activeAudioElRef={activeAudioElRef}
          playingAudioId={playingAudioId}
          onPlayAudioInstance={onPlayAudioInstance}
          onSelectGalleryImage={onSelectGalleryImage}
          onMarkAttachmentViewedOnce={onMarkAttachmentViewedOnce}
        />
      ))}
    </div>
  )
}
