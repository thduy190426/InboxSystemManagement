import { FileText, FolderOpen, Image, Link2, Pin, PinOff } from 'lucide-react'
import type { Conversation, Message } from '../../../types'

type ConversationAttachment = NonNullable<Conversation['attachments']>[number]

type DetailMediaSectionProps = {
  pinnedMessages: Message[]
  attachmentTab: 'image' | 'file' | 'link'
  setAttachmentTab: (tab: 'image' | 'file' | 'link') => void
  imageAttachments: ConversationAttachment[]
  fileAttachments: ConversationAttachment[]
  linkAttachments: ConversationAttachment[]
  currentTabAttachments: ConversationAttachment[]
  isLoadingLinks: boolean
  getPinnedMessageText: (message: Message) => string
  getPinnedMessageAuthor: (message: Message) => string
  onOpenPinnedMessage: (messageId: string) => void
  t: any
}

export function DetailMediaSection({
  pinnedMessages,
  attachmentTab,
  setAttachmentTab,
  imageAttachments,
  fileAttachments,
  linkAttachments,
  currentTabAttachments,
  isLoadingLinks,
  getPinnedMessageText,
  getPinnedMessageAuthor,
  onOpenPinnedMessage,
  t,
}: DetailMediaSectionProps) {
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
          <span>{imageAttachments.length + fileAttachments.length + linkAttachments.length}</span>
        </div>

        <div className="detail-tab-pills" role="tablist">
          <button
            aria-selected={attachmentTab === 'image'}
            className={`detail-tab-pill ${attachmentTab === 'image' ? 'is-active' : ''}`}
            onClick={() => setAttachmentTab('image')}
            role="tab"
            type="button"
          >
            {t('tabImages')} ({imageAttachments.length})
          </button>
          <button
            aria-selected={attachmentTab === 'file'}
            className={`detail-tab-pill ${attachmentTab === 'file' ? 'is-active' : ''}`}
            onClick={() => setAttachmentTab('file')}
            role="tab"
            type="button"
          >
            {t('tabFiles')} ({fileAttachments.length})
          </button>
          <button
            aria-selected={attachmentTab === 'link'}
            className={`detail-tab-pill ${attachmentTab === 'link' ? 'is-active' : ''}`}
            onClick={() => setAttachmentTab('link')}
            role="tab"
            type="button"
          >
            {t('tabLinks')} ({linkAttachments.length})
          </button>
        </div>

        <div key={attachmentTab} className="attachment-list ui-tab-pane-enter" role="tabpanel">
          {currentTabAttachments.map((attachment) => (
            <a
              className="attachment-row"
              download={attachment.type !== 'link' ? attachment.name : undefined}
              href={attachment.url && (/^https?:\/\//i.test(attachment.url) || attachment.url.startsWith('/uploads/')) ? attachment.url : '#'}
              key={`${attachment.name}-${attachment.url || ''}`}
              rel="noopener noreferrer"
              target={attachment.url && (/^https?:\/\//i.test(attachment.url) || attachment.url.startsWith('/uploads/')) ? '_blank' : undefined}
            >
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
                ) : attachment.type === 'link' ? (
                  <Link2 size={18} />
                ) : (
                  <FileText size={18} />
                )}
              </span>
              <span>
                <strong>{attachment.name}</strong>
                <small>{attachment.meta}</small>
              </span>
            </a>
          ))}
          {currentTabAttachments.length === 0 && (
            <div className="detail-empty-state detail-empty-state--compact">
              {attachmentTab === 'link' && isLoadingLinks ? t('loadingTxtShort') : t('noAttachmentsInTab')}
            </div>
          )}
        </div>
      </section>
    </>
  )
}
