import { useEffect } from 'react'
import type { Conversation, Message } from '../../types'
import { X, Search } from 'lucide-react'
import { AvatarFallback } from '../ui/AvatarFallback'
import { OnlineDurationBadge } from '../ui/OnlineDurationBadge'
import { useTranslation } from 'react-i18next'

export type ForwardMessageModalProps = {
  forwardingMessage: Message | null
  isForwardDialogClosing: boolean
  closeForwardDialog: () => void
  getReplyText: (message: Message) => string
  forwardQuery: string
  setForwardQuery: (query: string) => void
  forwardTargets: Conversation[]
  handleForward: (targetConversationId: string) => Promise<void>
}

export function ForwardMessageModal({
  forwardingMessage,
  isForwardDialogClosing,
  closeForwardDialog,
  getReplyText,
  forwardQuery,
  setForwardQuery,
  forwardTargets,
  handleForward,
}: ForwardMessageModalProps) {
  const { t } = useTranslation('panels')

  useEffect(() => {
    if (!forwardingMessage) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeForwardDialog()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [forwardingMessage, closeForwardDialog])

  if (!forwardingMessage) return null

  return (
    <div
      className={isForwardDialogClosing ? 'forward-dialog-backdrop is-exiting' : 'forward-dialog-backdrop'}
      role="presentation"
      onClick={closeForwardDialog}
    >
      <section aria-modal="true" className="forward-dialog" role="dialog" onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <strong>{t('forwardMessageTitle')}</strong>
            <span>{getReplyText(forwardingMessage)}</span>
          </div>
          <button aria-label={t('closeBtn')} onClick={closeForwardDialog} title={t('closeBtn')} type="button">
            <X size={20} />
          </button>
        </header>

        <label className="forward-search">
          <Search size={16} />
          <input
            autoFocus
            onChange={(event) => setForwardQuery(event.target.value)}
            placeholder={t('forwardSearchPlaceholder')}
            value={forwardQuery}
          />
        </label>

        <div className="forward-targets">
          {forwardTargets.map((conversation) => (
            <button
              key={conversation.id}
              className="forward-target"
              onClick={() => handleForward(conversation.id)}
              type="button"
            >
              <div className="forward-target-avatar">
                {conversation.avatar ? (
                  <img alt={conversation.name} decoding="async" loading="lazy" src={conversation.avatar} />
                ) : (
                  <AvatarFallback name={conversation.name} />
                )}
                <OnlineDurationBadge presence={conversation.presence} onlineSince={conversation.onlineSince} />
              </div>
              <div className="forward-target-info">
                <strong>{conversation.name}</strong>
                <span>{conversation.type === 'group' ? t('groupConversationType') : t('directConversationType')}</span>
              </div>
            </button>
          ))}

          {forwardTargets.length === 0 ? (
            <div className="forward-target-empty">{t('noForwardTargets')}</div>
          ) : null}
        </div>
      </section>
    </div>
  )
}
