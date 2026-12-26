import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Message } from '../../types'
import { ArrowUpRight, Pin, PinOff, Search, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { foldVietnamese } from '../../utils/searchUtils'

export type PinnedMessagesDrawerProps = {
  isPinnedModalOpen: boolean
  setIsPinnedModalOpen: (open: boolean) => void
  pinnedMessages: Message[]
  pinnedSearchQuery: string
  setPinnedSearchQuery: (query: string) => void
  getReplyText: (message: Message) => string
  getReplyAuthorLabel: (message: Message) => string
  handleTogglePin: (messageId: string) => Promise<void>
  canUnpin?: boolean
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
  canUnpin = true,
  onJumpToMessage,
}: PinnedMessagesDrawerProps) {
  const { t, i18n } = useTranslation('panels')
  const [rendered, setRendered] = useState(isPinnedModalOpen)
  const [isClosing, setIsClosing] = useState(false)
  const closeTimerRef = useRef<number | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (isPinnedModalOpen) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
      setIsClosing(false)
      setRendered(true)
    } else if (rendered) {
      setIsClosing(true)
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      const delay = prefersReducedMotion ? 0 : 190
      if (delay === 0) {
        setRendered(false)
        setIsClosing(false)
        return
      }
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null
        setRendered(false)
        setIsClosing(false)
      }, delay)
    }
  }, [isPinnedModalOpen, rendered])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  const requestClose = useCallback(() => {
    setIsPinnedModalOpen(false)
  }, [setIsPinnedModalOpen])

  useEffect(() => {
    if (!isPinnedModalOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') requestClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isPinnedModalOpen, requestClose])

  const filteredMessages = useMemo(() => {
    const normalized = foldVietnamese(pinnedSearchQuery)
    if (!normalized) return pinnedMessages
    return pinnedMessages.filter(
      (msg) =>
        foldVietnamese(getReplyText(msg)).includes(normalized) ||
        foldVietnamese(getReplyAuthorLabel(msg)).includes(normalized),
    )
  }, [pinnedMessages, pinnedSearchQuery, getReplyText, getReplyAuthorLabel])

  if (!rendered) return null

  const locale = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en') ? 'en-US' : 'vi-VN'

  return (
    <div
      className={`pinned-modal-backdrop${isClosing ? ' is-closing' : ''}`}
      role="presentation"
      onClick={requestClose}
    >
      <section
        aria-modal="true"
        aria-label={t('pinnedListTitle', { count: pinnedMessages.length })}
        className={`pinned-modal${isClosing ? ' is-closing' : ''}`}
        role="dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="pinned-modal-header">
          <div className="pinned-modal-title-group">
            <span className="pinned-modal-badge" aria-hidden="true">
              <Pin size={15} />
            </span>
            <strong>{t('pinnedListTitle', { count: pinnedMessages.length })}</strong>
          </div>
          <button
            className="pinned-modal-close"
            aria-label={t('closeBtn')}
            onClick={requestClose}
            title={t('closeBtn')}
            type="button"
          >
            <X size={17} />
          </button>
        </header>

        <div className="pinned-modal-search-wrap">
          <div className="pinned-modal-search">
            <Search size={15} className="pinned-modal-search-icon" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              onChange={(event) => setPinnedSearchQuery(event.target.value)}
              placeholder={t('pinnedSearchPlaceholder')}
              value={pinnedSearchQuery}
            />
            {pinnedSearchQuery ? (
              <button
                type="button"
                className="pinned-modal-search-clear"
                aria-label={t('closeBtn')}
                onClick={() => {
                  setPinnedSearchQuery('')
                  inputRef.current?.focus()
                }}
              >
                <X size={13} />
              </button>
            ) : null}
          </div>
        </div>

        <div className="pinned-modal-list">
          {filteredMessages.map((message) => {
            const pinnedTimeText = message.pinnedAt
              ? new Date(message.pinnedAt).toLocaleTimeString(locale, {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : ''

            return (
              <article key={message.id} className="pinned-modal-card">
                <div className="pinned-modal-card-head">
                  <strong className="pinned-modal-author">{getReplyAuthorLabel(message)}</strong>
                  {message.pinnedBy && pinnedTimeText ? (
                    <span className="pinned-modal-meta">
                      {t('pinnedBy', { name: message.pinnedBy, time: pinnedTimeText })}
                    </span>
                  ) : null}
                </div>

                <p className="pinned-modal-content">{getReplyText(message)}</p>

                <div className="pinned-modal-card-actions">
                  {canUnpin ? (
                    <button
                      type="button"
                      className="pinned-modal-btn pinned-modal-btn--unpin"
                      onClick={() => void handleTogglePin(message.id)}
                    >
                      <PinOff size={14} aria-hidden="true" />
                      <span>{t('unpinBtn')}</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="pinned-modal-btn pinned-modal-btn--jump"
                    onClick={() => {
                      requestClose()
                      onJumpToMessage(message.id)
                    }}
                  >
                    <span>{t('viewInChatBtn')}</span>
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </button>
                </div>
              </article>
            )
          })}

          {pinnedMessages.length === 0 ? (
            <div className="pinned-modal-empty">
              <Pin size={24} aria-hidden="true" />
              <p>{t('noPinnedMessages')}</p>
            </div>
          ) : filteredMessages.length === 0 ? (
            <div className="pinned-modal-empty">
              <Search size={22} aria-hidden="true" />
              <p>{t('pinnedSearchEmpty', { defaultValue: 'Không tìm thấy tin nhắn đã ghim phù hợp.' })}</p>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  )
}
