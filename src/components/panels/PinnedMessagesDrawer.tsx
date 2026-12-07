import { useEffect } from 'react'
import type { Message } from '../../types'
import { Search, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export type PinnedMessagesDrawerProps = {
  isPinnedModalOpen: boolean
  setIsPinnedModalOpen: (open: boolean) => void
  pinnedMessages: Message[]
  pinnedSearchQuery: string
  setPinnedSearchQuery: (query: string) => void
  getReplyText: (message: Message) => string
  getReplyAuthorLabel: (message: Message) => string
  handleTogglePin: (messageId: string) => Promise<void>
  onJumpToMessage: (messageId: string) => void
}

export function PinnedMessagesDrawer({
  isPinnedModalOpen,
  setIsPinnedModalOpen,
  pinnedMessages,
  pinnedSearchQuery,
  setPinnedSearchQuery,
  getReplyText,
  getReplyAuthorLabel,
  handleTogglePin,
  onJumpToMessage,
}: PinnedMessagesDrawerProps) {
  const { t, i18n } = useTranslation('panels')

  useEffect(() => {
    if (!isPinnedModalOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsPinnedModalOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isPinnedModalOpen, setIsPinnedModalOpen])

  if (!isPinnedModalOpen) return null

  return (
    <div className="forward-dialog-backdrop" role="presentation" onClick={() => setIsPinnedModalOpen(false)}>
      <section aria-modal="true" className="forward-dialog" role="dialog" onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <strong>{t('pinnedListTitle', { count: pinnedMessages.length })}</strong>
          </div>
          <button
            aria-label={t('closeBtn')}
            onClick={() => setIsPinnedModalOpen(false)}
            title={t('closeBtn')}
            type="button"
          >
            <X size={17} />
          </button>
        </header>
        <label className="forward-search">
          <Search size={16} />
          <input
            autoFocus
            onChange={(event) => setPinnedSearchQuery(event.target.value)}
            placeholder={t('pinnedSearchPlaceholder')}
            value={pinnedSearchQuery}
          />
        </label>
        <div className="forward-targets" style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '16px' }}>
          {pinnedMessages
            .filter(msg => getReplyText(msg).toLowerCase().includes(pinnedSearchQuery.toLowerCase()) || getReplyAuthorLabel(msg).toLowerCase().includes(pinnedSearchQuery.toLowerCase()))
            .map(message => (
            <div key={message.id} style={{ padding: '12px', background: 'var(--surface-soft)', border: '1px solid var(--line)', borderRadius: '10px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '13px', color: 'var(--text)' }}>{getReplyAuthorLabel(message)}</strong>
                <button
                  type="button"
                  onClick={() => handleTogglePin(message.id)} 
                  style={{ background: 'none', border: 'none', color: 'var(--sp-danger, #dc2626)', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}
                >
                  {t('unpinBtn')}
                </button>
              </div>
              {message.pinnedBy && message.pinnedAt && (
                <small style={{ color: 'var(--muted)', fontSize: '11px' }}>
                  {t('pinnedBy', { name: message.pinnedBy, time: new Date(message.pinnedAt).toLocaleTimeString(i18n.language === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' }) })}
                </small>
              )}
              <div style={{ fontSize: '14px', margin: '4px 0', wordBreak: 'break-word', color: 'var(--text)' }}>
                {getReplyText(message)}
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsPinnedModalOpen(false)
                  onJumpToMessage(message.id)
                }} 
                style={{ 
                  alignSelf: 'flex-start',
                  background: 'var(--surface)', 
                  border: '1px solid var(--line)', 
                  borderRadius: '6px', 
                  padding: '5px 10px', 
                  fontSize: '12px', 
                  fontWeight: 600,
                  cursor: 'pointer',
                  marginTop: '4px',
                  color: 'var(--text)'
                }}
              >
                {t('viewInChatBtn')}
              </button>
            </div>
          ))}
          {pinnedMessages.length === 0 && (
            <p style={{ textAlign: 'center', color: 'var(--subtle)', margin: '20px 0' }}>{t('noPinnedMessages')}</p>
          )}
        </div>
      </section>
    </div>
  )
}
