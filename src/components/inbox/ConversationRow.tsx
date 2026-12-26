import { memo, type CSSProperties } from 'react'
import { ArchiveRestore, BellOff, Check, Lock, Pin } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Conversation, Message } from '../../types'
import type { ConversationFilter } from '../../hooks/views/useInboxController'
import {
  formatConversationLastTime,
  getConversationPreview,
  getResolvedConversationName,
} from '../../utils/inboxFormatters'
import { AvatarFallback } from '../ui/AvatarFallback'
import { OnlineDurationBadge } from '../ui/OnlineDurationBadge'
import { VerifiedBadge } from '../ui/VerifiedBadge'

export type ConversationRowProps = {
  conversation: Conversation
  isActive: boolean
  activeFilter: ConversationFilter
  messagesByConversation?: Record<string, Message[]>
  onSelect: (conversationId: string) => void
  onRestore: (conversationId: string) => Promise<void> | void
  onOpenMenu: (conversationId: string, x: number, y: number) => void
  onStartLongPress: (conversationId: string, x: number, y: number) => void
  onClearLongPress: () => void
}

export const ConversationRow = memo(function ConversationRow({
  conversation,
  isActive,
  activeFilter,
  messagesByConversation,
  onSelect,
  onRestore,
  onOpenMenu,
  onStartLongPress,
  onClearLongPress,
}: ConversationRowProps) {
  const { t, i18n } = useTranslation('panels')
  const localeLanguage = i18n.resolvedLanguage || i18n.language || 'vi'
  const dateLocale = localeLanguage.startsWith('en') ? 'en-US' : 'vi-VN'
  const resolvedName = getResolvedConversationName(conversation, t)

  return (
    <div style={{ paddingBottom: '10px' }}>
      <button
        className={
          isActive
            ? `conversation-row is-active${conversation.unread ? ' is-unread' : ''}`
            : `conversation-row${conversation.unread ? ' is-unread' : ''}`
        }
        onContextMenu={(event) => {
          event.preventDefault()
          onOpenMenu(conversation.id, event.clientX, event.clientY)
        }}
        onClick={() =>
          activeFilter === 'archived'
            ? onRestore(conversation.id)
            : onSelect(conversation.id)
        }
        onMouseDown={(event) => {
          if (event.button !== 0) {
            return
          }
          onStartLongPress(conversation.id, event.clientX, event.clientY)
        }}
        onMouseLeave={onClearLongPress}
        onMouseUp={onClearLongPress}
        onTouchCancel={onClearLongPress}
        onTouchEnd={onClearLongPress}
        onTouchStart={(event) => {
          const touch = event.touches[0]
          if (touch) {
            onStartLongPress(conversation.id, touch.clientX, touch.clientY)
          }
        }}
        style={{ '--conversation-accent': conversation.themeColor || conversation.accent } as CSSProperties}
        type="button"
      >
        <span className="avatar-wrap">
          <AvatarFallback name={resolvedName} src={conversation.avatar} />
          <span className={`presence-dot ${conversation.presence}`} />
          <OnlineDurationBadge
            compact
            lastSeenAt={conversation.lastSeenAt}
            onlineSince={conversation.onlineSince}
            status={conversation.status}
            presence={conversation.presence}
          />
        </span>
        <span className="conversation-copy">
          <span className="conversation-topline">
            <span className="conversation-title-group">
              {conversation.type === 'secret' ? (
                <Lock
                  size={13}
                  aria-label={t('secretChatBadge', { defaultValue: 'Hội thoại bí mật' })}
                  className="conversation-secret-icon"
                />
              ) : null}
              <strong>{resolvedName}</strong>
              {conversation.type !== 'group' && conversation.type !== 'support' ? (
                <VerifiedBadge
                  verified={conversation.isVerifiedBadge}
                  role={conversation.userRole}
                  size="xs"
                />
              ) : null}
              {conversation.muted ? (
                <BellOff size={13} aria-label={t('mutedAria')} className="conversation-muted-icon" />
              ) : null}
            </span>
            {activeFilter !== 'archived' ? (
              <span className="conversation-time">
                {formatConversationLastTime(conversation, dateLocale)}
              </span>
            ) : (
              <span className="restore-chip">
                <ArchiveRestore size={14} />
                <span>{t('restoreBtn')}</span>
              </span>
            )}
          </span>
          <span className="conversation-bottomline">
            <span className="conversation-preview">{getConversationPreview(conversation, t, localeLanguage)}</span>
            {conversation.pinned || (conversation.unread > 0 && activeFilter !== 'archived') || (conversation.lastMessageByMe && conversation.lastMessageType !== 'system') ? (
              <span className="conversation-meta">
                {conversation.pinned ? <Pin size={13} aria-label={t('pinnedAria')} className="conversation-pin-icon" /> : null}
                {conversation.unread > 0 && activeFilter !== 'archived' ? (
                  <span className="conversation-unread-badge">
                    {conversation.unread > 99 ? '99+' : conversation.unread}
                  </span>
                ) : conversation.lastMessageByMe && conversation.lastMessageType !== 'system' ? (
                  messagesByConversation?.[conversation.id]?.at(-1)?.state === 'seen' ? (
                    <AvatarFallback
                      className="conversation-seen-avatar"
                      name={resolvedName}
                      src={conversation.avatar}
                    />
                  ) : (
                    <Check size={14} className="conversation-sent-icon" />
                  )
                ) : null}
              </span>
            ) : null}
          </span>
        </span>
      </button>
    </div>
  )
})
