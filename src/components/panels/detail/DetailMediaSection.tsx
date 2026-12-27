import { useEffect, useState } from 'react'
import { ArrowUpRight, FileText, FolderOpen, Image, Link2, Pin, PinOff } from 'lucide-react'
import type { Conversation, Message } from '../../../types'
import { toSafeUrl } from '../../../utils/urlExtract'

const MAX_RECENT_MEDIA_PREVIEW = 3

type ConversationAttachment = NonNullable<Conversation['attachments']>[number]

function LinkThumbnail({
  thumbnailUrl,
  faviconUrl,
  alt,
}: {
  thumbnailUrl?: string | null
  faviconUrl?: string | null
  alt: string
}) {
  const safeThumb = toSafeUrl(thumbnailUrl)
  const safeFavicon = toSafeUrl(faviconUrl)
  const [thumbFailed, setThumbFailed] = useState(false)
  const [faviconFailed, setFaviconFailed] = useState(false)

  useEffect(() => {
    setThumbFailed(false)
    setFaviconFailed(false)
  }, [safeThumb, safeFavicon])

  if (safeThumb && !thumbFailed) {
    return (
      <span className="attachment-icon attachment-thumb attachment-link-thumb-wrap">
        <img
          alt={alt}
          decoding="async"
          loading="lazy"
          referrerPolicy="no-referrer"
          src={safeThumb}
          onError={() => setThumbFailed(true)}
        />
        <Link2 size={18} aria-hidden="true" />
      </span>
    )
  }

  if (safeFavicon && !faviconFailed) {
    return (
      <span className="attachment-icon attachment-link-favicon-wrap">
        <img
          alt=""
          className="attachment-link-favicon"
          decoding="async"
          loading="lazy"
          referrerPolicy="no-referrer"
          src={safeFavicon}
          onError={() => setFaviconFailed(true)}
        />
      </span>
    )
  }

  return (
    <span className="attachment-icon">
      <Link2 size={18} aria-hidden="true" />
    </span>
  )
}

type DetailMediaSectionProps = {
  pinnedMessages: Message[]
  attachmentTab: 'image' | 'file' | 'link'
  setAttachmentTab: (tab: 'image' | 'file' | 'link') => void
  imageAttachments: ConversationAttachment[]
  fileAttachments: ConversationAttachment[]
  linkAttachments: ConversationAttachment[]
  imageCount?: number
  fileCount?: number
  linkCount?: number
  currentTabAttachments: ConversationAttachment[]
  isLoadingLinks: boolean
  getPinnedMessageText: (message: Message) => string
  getPinnedMessageAuthor: (message: Message) => string
  onOpenPinnedMessage: (messageId: string) => void
  onOpenAllMedia?: (tab: 'image' | 'file' | 'link') => void
  t: any
}

function formatAttachmentMeta(attachment: ConversationAttachment): string {
  const bytes = (attachment as { sizeBytes?: number }).sizeBytes
  if (typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0) {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  }
  return attachment.meta
}

export function DetailMediaSection({
  pinnedMessages,
  attachmentTab,
  setAttachmentTab,
  imageAttachments,
  fileAttachments,
  linkAttachments,
  imageCount,
  fileCount,
  linkCount,
  currentTabAttachments,
  isLoadingLinks,
  getPinnedMessageText,
  getPinnedMessageAuthor,
  onOpenPinnedMessage,
  onOpenAllMedia,
  t,
}: DetailMediaSectionProps) {
  const resolvedImageCount = imageCount ?? imageAttachments.length
  const resolvedFileCount = fileCount ?? fileAttachments.length
  const resolvedLinkCount = linkCount ?? linkAttachments.length
  const totalMediaCount = resolvedImageCount + resolvedFileCount + resolvedLinkCount
  const currentTabTotal =
    attachmentTab === 'image'
      ? resolvedImageCount
      : attachmentTab === 'file'
        ? resolvedFileCount
        : resolvedLinkCount
  const visibleAttachments = currentTabAttachments.slice(0, MAX_RECENT_MEDIA_PREVIEW)
  const hiddenInCurrentTab = Math.max(0, currentTabTotal - visibleAttachments.length)
  return (
    <>
      <section className="detail-section pinned-messages-section">
        <div className="detail-section-title">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Pin size={16} /> {t('pinnedSectionTitle')}
          </h3>
          <span>{pinnedMessages.length}</span>
        </div>
        <div className="pinned-message-list">
          {pinnedMessages.map((message) => (
            <button
              className="pinned-message-row"
              key={message.id}
              onClick={() => onOpenPinnedMessage(message.id)}
              type="button"
            >
              <Pin size={15} />
              <span>
                <strong>{getPinnedMessageText(message)}</strong>
                <small>
                  {getPinnedMessageAuthor(message)}
                  {message.time ? ` · ${message.time}` : ''}
                </small>
              </span>
            </button>
          ))}
          {pinnedMessages.length === 0 ? (
            <div className="detail-empty-state">
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                <PinOff size={24} strokeWidth={1.5} style={{ opacity: 0.5 }} />
                <span>{t('noPinnedMessages')}</span>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <section className="detail-section">
        <div className="detail-section-title">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <FolderOpen size={16} /> {t('recentFilesTitle')}
          </h3>
          <span>{totalMediaCount}</span>
        </div>

        <div className="detail-tab-pills" role="tablist">
          <button
            aria-selected={attachmentTab === 'image'}
            className={`detail-tab-pill ${attachmentTab === 'image' ? 'is-active' : ''}`}
            onClick={() => setAttachmentTab('image')}
            role="tab"
            type="button"
          >
            {t('tabImages')} ({resolvedImageCount})
          </button>
          <button
            aria-selected={attachmentTab === 'file'}
            className={`detail-tab-pill ${attachmentTab === 'file' ? 'is-active' : ''}`}
            onClick={() => setAttachmentTab('file')}
            role="tab"
            type="button"
          >
            {t('tabFiles')} ({resolvedFileCount})
          </button>
          <button
            aria-selected={attachmentTab === 'link'}
            className={`detail-tab-pill ${attachmentTab === 'link' ? 'is-active' : ''}`}
            onClick={() => setAttachmentTab('link')}
            role="tab"
            type="button"
          >
            {t('tabLinks')} ({resolvedLinkCount})
          </button>
        </div>

        <div key={attachmentTab} className="attachment-list ui-tab-pane-enter" role="tabpanel">
          {visibleAttachments.map((attachment) => {
            const safeUrl = toSafeUrl(attachment.url, { allowRelativeUploads: true })
            return (
              <a
                className="attachment-row"
                download={attachment.type !== 'link' ? attachment.name : undefined}
                href={safeUrl || '#'}
                key={`${attachment.name}-${attachment.url || ''}`}
                rel="noopener noreferrer"
                target={safeUrl ? '_blank' : undefined}
              >
                {attachment.type === 'link' ? (
                  <LinkThumbnail
                    thumbnailUrl={attachment.thumbnailUrl}
                    faviconUrl={attachment.faviconUrl}
                    alt={attachment.name}
                  />
                ) : (
                  <span className={attachment.type === 'image' || attachment.type === 'video' ? 'attachment-icon attachment-thumb' : 'attachment-icon'}>
                    {attachment.type === 'image' || attachment.type === 'video' ? (
                      <>
                        {attachment.url ? (
                          <img
                            alt={attachment.name}
                            decoding="async"
                            loading="lazy"
                            onError={(event) => {
                              event.currentTarget.style.display = 'none'
                            }}
                            src={attachment.url}
                          />
                        ) : null}
                        <Image size={18} />
                      </>
                    ) : (
                      <FileText size={18} />
                    )}
                  </span>
                )}
                <span>
                  <strong title={attachment.name}>{attachment.name}</strong>
                  <small>{formatAttachmentMeta(attachment)}</small>
                </span>
              </a>
            )
          })}
          {visibleAttachments.length === 0 && (
            <div className="detail-empty-state detail-empty-state--compact">
              {attachmentTab === 'link' && isLoadingLinks ? t('loadingTxtShort') : t('noAttachmentsInTab')}
            </div>
          )}
          {onOpenAllMedia && totalMediaCount > 0 ? (
            <button
              type="button"
              className="detail-call-history-toggle detail-media-view-all-btn"
              onClick={() => onOpenAllMedia(attachmentTab)}
            >
              <span>
                {hiddenInCurrentTab > 0
                  ? t('viewAllMediaMoreBtn', {
                      count: currentTabTotal,
                      defaultValue: `Xem tất cả (${currentTabTotal})`,
                    })
                  : t('viewAllMediaBtn', { defaultValue: 'Xem tất cả tệp, ảnh & liên kết' })}
              </span>
              <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </section>
    </>
  )
}
