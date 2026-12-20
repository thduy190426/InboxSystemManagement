import { Users } from 'lucide-react'
import type { TFunction } from 'i18next'
import type { Message } from '../../types'

interface ReactionBarProps {
  message: Message
  busyMessageId: string | null
  t: TFunction
  onBadgeClick: (message: Message, emoji: string, reactedByMe: boolean) => void
  onOpenReactionDetails: (message: Message) => void
}

export function ReactionBar({
  message,
  busyMessageId,
  t,
  onBadgeClick,
  onOpenReactionDetails,
}: ReactionBarProps) {
  if (!message.reactions?.length) {
    return null
  }

  const totalReactorNames = message.reactions
    .flatMap((r) => (r.reactors || []).map((u) => u.fullName))
    .filter(Boolean)

  return (
    <div className="message-reactions">
      {message.reactions.map((reaction) => {
        const namesTitle = reaction.reactors?.length
          ? `${reaction.emoji} ${reaction.reactors.map((r) => r.fullName).join(', ')}`
          : reaction.reactedByMe
            ? t('revokeReaction')
            : t('reactionTitle')
        return (
          <button
            className={reaction.reactedByMe ? 'message-reaction is-mine' : 'message-reaction'}
            disabled={busyMessageId === message.id}
            key={reaction.emoji}
            onClick={() => onBadgeClick(message, reaction.emoji, Boolean(reaction.reactedByMe))}
            title={namesTitle}
            type="button"
          >
            <span>{reaction.emoji}</span>
            <strong>{reaction.count}</strong>
          </button>
        )
      })}
      {totalReactorNames.length > 0 ? (
        <button
          type="button"
          className="message-reaction message-reaction-info-btn"
          onClick={() => onOpenReactionDetails(message)}
          title={t('whoReactedTitle', { defaultValue: 'Xem ai đã thả cảm xúc' })}
          aria-label={t('whoReactedTitle', { defaultValue: 'Xem ai đã thả cảm xúc' })}
        >
          <Users size={13} strokeWidth={2.2} />
        </button>
      ) : null}
    </div>
  )
}
