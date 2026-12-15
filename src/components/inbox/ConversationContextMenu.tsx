import {
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  Mail,
  MailOpen,
  MessageCircle,
  Pin,
  Trash2,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Conversation } from '../../types'
import type { ConversationFilter } from '../../hooks/views/useInboxController'

export type ConversationContextMenuProps = {
  conversationMenu: { conversationId: string; x: number; y: number }
  targetConversation?: Conversation
  activeFilter: ConversationFilter
  onCloseMenu: () => void
  onTogglePinConversation: (conversationId: string, pinned: boolean) => void
  onToggleChatBubble?: (conversationId: string) => void
  isBubbleOpen?: boolean
  onToggleMuteConversation?: (conversationId: string) => void
  onToggleMarkUnread?: (conversationId: string) => void
  onArchiveConversation?: (conversationId: string) => void
  onRestoreConversation: (conversationId: string) => Promise<void> | void
  onDeleteConversation: (conversationId: string) => void
}

export function ConversationContextMenu({
  conversationMenu,
  targetConversation,
  activeFilter,
  onCloseMenu,
  onTogglePinConversation,
  onToggleChatBubble,
  isBubbleOpen,
  onToggleMuteConversation,
  onToggleMarkUnread,
  onArchiveConversation,
  onRestoreConversation,
  onDeleteConversation,
}: ConversationContextMenuProps) {
  const { t } = useTranslation('panels')

  return (
    <div
      className="conversation-context-menu"
      onClick={(event) => event.stopPropagation()}
      style={{ left: conversationMenu.x, top: conversationMenu.y }}
    >
      {activeFilter !== 'archived' ? (
        <>
          <button
            onClick={() => {
              if (targetConversation) {
                onTogglePinConversation(targetConversation.id, !targetConversation.pinned)
                onCloseMenu()
              }
            }}
            type="button"
          >
            <Pin size={16} />
            <span>{targetConversation?.pinned ? t('unpinBtn') : t('pinBtn')}</span>
          </button>
          {onToggleChatBubble && targetConversation ? (
            <button
              onClick={() => {
                onToggleChatBubble(targetConversation.id)
                onCloseMenu()
              }}
              type="button"
            >
              <MessageCircle size={16} />
              <span>
                {isBubbleOpen
                  ? t('closeBubbleMenuBtn', { defaultValue: 'Đóng bong bóng chat' })
                  : t('openBubbleMenuBtn', { defaultValue: 'Mở bong bóng chat' })}
              </span>
            </button>
          ) : null}
          {onToggleMuteConversation && targetConversation ? (
            <button
              onClick={() => {
                onToggleMuteConversation(targetConversation.id)
                onCloseMenu()
              }}
              type="button"
            >
              {targetConversation.muted ? <Bell size={16} /> : <BellOff size={16} />}
              <span>{targetConversation.muted ? t('unmuteBtn') : t('muteBtn')}</span>
            </button>
          ) : null}
          {onToggleMarkUnread && targetConversation ? (
            <button
              onClick={() => {
                onToggleMarkUnread(targetConversation.id)
                onCloseMenu()
              }}
              type="button"
            >
              {targetConversation.unread > 0 ? <MailOpen size={16} /> : <Mail size={16} />}
              <span>
                {targetConversation.unread > 0
                  ? t('markAsReadBtn', { defaultValue: 'Đánh dấu đã đọc' })
                  : t('markAsUnreadBtn', { defaultValue: 'Đánh dấu chưa đọc' })}
              </span>
            </button>
          ) : null}
          {onArchiveConversation && targetConversation ? (
            <button
              onClick={() => {
                onArchiveConversation(targetConversation.id)
                onCloseMenu()
              }}
              type="button"
            >
              <Archive size={16} />
              <span>{t('archiveBtn')}</span>
            </button>
          ) : null}
        </>
      ) : (
        <button
          onClick={() => {
            onRestoreConversation(conversationMenu.conversationId)
            onCloseMenu()
          }}
          type="button"
        >
          <ArchiveRestore size={16} />
          <span>{t('restoreBtn')}</span>
        </button>
      )}
      <button
        className="is-danger"
        onClick={() => onDeleteConversation(conversationMenu.conversationId)}
        type="button"
      >
        <Trash2 size={16} />
        <span>{t('deleteBtn')}</span>
      </button>
    </div>
  )
}
