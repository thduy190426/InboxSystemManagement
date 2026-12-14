import type { Message } from '../../types'

interface ReplyPreviewProps {
  replyTo: NonNullable<Message['replyTo']>
  authorLabel: string
  previewText: string
  title: string
  onScrollToMessage: (messageId: string) => void
}

export function ReplyPreview({
  replyTo,
  authorLabel,
  previewText,
  title,
  onScrollToMessage,
}: ReplyPreviewProps) {
  return (
    <button
      className="message-reply-preview"
      onClick={() => onScrollToMessage(replyTo.id)}
      title={title}
      type="button"
    >
      <strong>{authorLabel}</strong>
      <span>{previewText}</span>
    </button>
  )
}
