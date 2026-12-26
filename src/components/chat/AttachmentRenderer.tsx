import type { MutableRefObject } from 'react'
import type { TFunction } from 'i18next'
import { Download, Eye, EyeOff, FileText } from 'lucide-react'
import type { Message, MessageAttachment } from '../../types'
import { AudioAttachmentPlayer } from '../panels/AudioAttachmentPlayer'
import { toSafeUrl } from '../../utils/urlExtract'

export function isPdfAttachment(attachment: MessageAttachment) {
  return attachment.mimeType === 'application/pdf'
}

export function isVideoAttachment(attachment: MessageAttachment) {
  return attachment.mimeType.startsWith('video/')
}

interface AttachmentDownloadLinkProps {
  attachment: MessageAttachment
  label: string
}

export function AttachmentDownloadLink({ attachment, label }: AttachmentDownloadLinkProps) {
  const safeUrl = toSafeUrl(attachment.url, { allowRelativeUploads: true })
  if (!safeUrl) {
    return null
  }
  return (
    <a
      className="attachment-download-button"
      download={attachment.name}
      href={safeUrl}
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
          <img alt={attachment.name} src={safeImageUrl} decoding="async" />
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

  if (isVideoAttachment(attachment)) {
    const safeVideoUrl = toSafeUrl(attachment.url, { allowRelativeUploads: true }) || ''
    if (!safeVideoUrl) return null
    return (
      <div className="message-video-attachment" key={attachment.url}>
        <video controls preload="metadata" src={safeVideoUrl} />
        <div className="attachment-toolbar">
          <span>{attachment.name}</span>
          <AttachmentDownloadLink attachment={attachment} label={downloadLabel} />
        </div>
      </div>
    )
  }

  if (isPdfAttachment(attachment)) {
    const safeUrl = toSafeUrl(attachment.url, { allowRelativeUploads: true }) || ''
    return (
      <div className="message-pdf-attachment" key={attachment.url}>
        {safeUrl ? (
          <iframe sandbox="allow-same-origin" src={safeUrl} title={attachment.name} />
        ) : null}
        <div className="attachment-toolbar">
          <span>{attachment.name}</span>
          {safeUrl ? (
            <a href={safeUrl} rel="noopener noreferrer" target="_blank">
              Xem PDF
            </a>
          ) : null}
          <AttachmentDownloadLink attachment={attachment} label={downloadLabel} />
        </div>
      </div>
    )
  }

  return (
    <div className="message-file-link" key={attachment.url}>
      <FileText size={17} />
      <span>
        <strong>{attachment.name}</strong>
        <small>{attachment.meta}</small>
      </span>
      <AttachmentDownloadLink attachment={attachment} label={downloadLabel} />
    </div>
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
            <img alt={img.name} src={safeGalleryUrl} decoding="async" />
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
