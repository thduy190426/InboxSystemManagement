import '../../styles/core/forward-modal-redesign.css'
import { useEffect, useState } from 'react'
import type { Conversation, Message } from '../../types'
import { Check, Loader2, MessageCircle, Search, SearchX, Send, SendHorizontal, Users, X } from 'lucide-react'
import { AvatarFallback } from '../ui/AvatarFallback'
import { OnlineDurationBadge } from '../ui/OnlineDurationBadge'
import { useTranslation } from 'react-i18next'

export type ForwardMessageModalProps = {
  forwardingMessage: Message | null
  forwardingCount?: number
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
  forwardingCount = 1,
  isForwardDialogClosing,
  closeForwardDialog,
  getReplyText,
  forwardQuery,
  setForwardQuery,
  forwardTargets,
  handleForward,
}: ForwardMessageModalProps) {
  const { t } = useTranslation('panels')
  const [sendingId, setSendingId] = useState<string | null>(null)
  const [sentIds, setSentIds] = useState<string[]>([])

  useEffect(() => {
    if (!forwardingMessage) {
      setSendingId(null)
      setSentIds([])
      return
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sendingId) closeForwardDialog()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [forwardingMessage, sendingId, closeForwardDialog])

  if (!forwardingMessage) return null

  const previewText =
    forwardingCount > 1
      ? t('forwardMultiPreview', {
          count: forwardingCount,
          defaultValue: `Đang chuyển tiếp ${forwardingCount} tin nhắn đã chọn`,
        })
      : getReplyText(forwardingMessage)

  async function onForwardClick(conversationId: string) {
    if (sendingId) return
    setSendingId(conversationId)
    try {
      await handleForward(conversationId)
      setSentIds((prev) => (prev.includes(conversationId) ? prev : [...prev, conversationId]))
    } finally {
      setSendingId(null)
    }
  }

  return (
    <div
      className={`forward-dialog-backdrop${isForwardDialogClosing ? ' is-exiting' : ''}`}
      role="presentation"
      onClick={() => {
        if (!sendingId) closeForwardDialog()
      }}
    >
      <section
        aria-labelledby="forward-dialog-title"
        aria-modal="true"
        className="forward-dialog forward-msg-dialog"
        role="dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="forward-msg-header">
          <div className="forward-msg-title-group">
            <span className="forward-msg-icon-badge" aria-hidden="true">
              <SendHorizontal size={17} />
            </span>
            <div className="forward-msg-heading-copy">
              <strong id="forward-dialog-title">{t('forwardMessageTitle')}</strong>
              <span className="forward-msg-subtitle">
                {t('forwardModalCount', {
                  count: forwardTargets.length,
                  defaultValue: `${forwardTargets.length} cuộc trò chuyện`,
                })}
              </span>
            </div>
          </div>
          <button
            aria-label={t('closeBtn')}
            className="forward-msg-close"
            disabled={Boolean(sendingId)}
            onClick={closeForwardDialog}
            title={t('closeBtn')}
            type="button"
          >
            <X size={18} />
          </button>
        </header>

        {previewText ? (
          <div className="forward-msg-preview" title={previewText}>
            <span className="forward-msg-preview-bar" aria-hidden="true" />
            <span className="forward-msg-preview-text">{previewText}</span>
          </div>
        ) : null}

        <div className="forward-msg-search-wrap">
          <label className="forward-search forward-msg-search">
            <Search size={16} aria-hidden="true" />
            <input
              autoFocus
              onChange={(event) => setForwardQuery(event.target.value)}
              placeholder={t('forwardSearchPlaceholder')}
              value={forwardQuery}
            />
            {forwardQuery ? (
              <button
                aria-label={t('forwardSearchClear', { defaultValue: 'Xóa từ khóa' })}
                className="forward-msg-search-clear"
                onClick={() => setForwardQuery('')}
                type="button"
              >
                <X size={14} />
              </button>
            ) : null}
          </label>
        </div>

        <div className="forward-targets forward-msg-list">
          {forwardTargets.map((conversation) => {
            const isGroup = conversation.type === 'group'
            const isSending = sendingId === conversation.id
            const isSent = sentIds.includes(conversation.id)
            return (
              <button
                key={conversation.id}
                className={`forward-target forward-msg-row${isSent ? ' is-sent' : ''}`}
                disabled={Boolean(sendingId)}
                onClick={() => void onForwardClick(conversation.id)}
                type="button"
              >
                <span className="forward-target-avatar forward-msg-avatar">
                  {conversation.avatar ? (
                    <img alt={conversation.name} decoding="async" loading="lazy" src={conversation.avatar} />
                  ) : (
                    <AvatarFallback name={conversation.name} />
                  )}
                  <OnlineDurationBadge presence={conversation.presence} onlineSince={conversation.onlineSince} />
                </span>
                <span className="forward-target-info forward-msg-info">
                  <strong className="forward-msg-name">{conversation.name}</strong>
                  <span className={`forward-msg-type-badge${isGroup ? ' is-group' : ''}`}>
                    {isGroup ? <Users size={11} aria-hidden="true" /> : <MessageCircle size={11} aria-hidden="true" />}
                    <span>{isGroup ? t('groupConversationType') : t('directConversationType')}</span>
                  </span>
                </span>
                <span className={`forward-msg-send-pill${isSent ? ' is-sent' : ''}`}>
                  {isSending ? (
                    <>
                      <Loader2 size={13} className="forward-msg-spin" aria-hidden="true" />
                      <span>{t('forwardSendingBtn', { defaultValue: 'Đang gửi' })}</span>
                    </>
                  ) : isSent ? (
                    <>
                      <Check size={13} aria-hidden="true" />
                      <span>{t('forwardSentBtn', { defaultValue: 'Đã gửi' })}</span>
                    </>
                  ) : (
                    <>
                      <Send size={13} aria-hidden="true" />
                      <span>{t('forwardSendBtn', { defaultValue: 'Gửi' })}</span>
                    </>
                  )}
                </span>
              </button>
            )
          })}

          {forwardTargets.length === 0 ? (
            <div className="forward-target-empty forward-msg-empty" role="status">
              <span className="forward-msg-empty-icon" aria-hidden="true">
                <SearchX size={24} strokeWidth={1.7} />
              </span>
              <strong>{t('noForwardTargets')}</strong>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  )
}
