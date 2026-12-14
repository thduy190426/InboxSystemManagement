import { useTranslation } from 'react-i18next'
import type { Conversation } from '../../types'
import { getResolvedConversationName } from '../../utils/inboxFormatters'
import type { ConversationFilter } from '../../hooks/views/useInboxController'
import { AvatarFallback } from '../ui/AvatarFallback'
import { OnlineDurationBadge } from '../ui/OnlineDurationBadge'

export type FriendStatusStripProps = {
  stripConversations: Conversation[]
  activeConversationId?: string
  activeFilter: ConversationFilter
  getStripLabel: (conversation: Conversation) => string
  onSelectConversation: (conversationId: string) => void
  onRestoreConversation: (conversationId: string) => Promise<void> | void
}

export function FriendStatusStrip({
  stripConversations,
  activeConversationId,
  activeFilter,
  getStripLabel,
  onSelectConversation,
  onRestoreConversation,
}: FriendStatusStripProps) {
  const { t } = useTranslation('panels')

  function renderStripAvatar(conversation: Conversation) {
    const unreadSenders = conversation.unreadSenders ?? []

    if ((activeFilter === 'unread' || conversation.type === 'group') && unreadSenders.length > 0) {
      return (
        <span className="friend-avatar-stack">
          {unreadSenders.slice(0, 3).map((sender) => (
            <AvatarFallback
              className="friend-stack-avatar"
              key={sender.id}
              name={sender.fullName}
              src={sender.avatarUrl}
            />
          ))}
          {unreadSenders.length > 3 ? <span>+{unreadSenders.length - 3}</span> : null}
        </span>
      )
    }

    return (
      <>
        <AvatarFallback name={getResolvedConversationName(conversation, t)} src={conversation.avatar} />
        <span className={`friend-presence-dot ${conversation.presence}`} />
        <OnlineDurationBadge
          compact
          lastSeenAt={conversation.lastSeenAt}
          onlineSince={conversation.onlineSince}
          status={conversation.status}
          presence={conversation.presence}
        />
      </>
    )
  }

  return (
    <div className="friend-status-strip" aria-label={t('friendStatusLabel')}>
      {stripConversations.map((conversation) => (
        <button
          className={
            conversation.id === activeConversationId
              ? `friend-status-card is-active${conversation.unread ? ' is-unread' : ''}`
              : `friend-status-card${conversation.unread ? ' is-unread' : ''}`
          }
          key={conversation.id}
          onClick={() =>
            activeFilter === 'archived'
              ? onRestoreConversation(conversation.id)
              : onSelectConversation(conversation.id)
          }
          type="button"
        >
          <span className="friend-avatar-frame">{renderStripAvatar(conversation)}</span>
          <span>{getStripLabel(conversation)}</span>
        </button>
      ))}
    </div>
  )
}
