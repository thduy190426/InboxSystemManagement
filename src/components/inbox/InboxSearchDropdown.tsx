import type { RefObject } from 'react'
import { MessageSquare, SearchX, UserRound, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { GlobalSearchResponse } from '../../services/api/searchApi'
import { getResolvedConversationName, translateConversationPreviewText } from '../../utils/inboxFormatters'
import { AvatarFallback } from '../ui/AvatarFallback'

function HighlightText({ text, query }: { text: string; query: string }) {
  const trimmed = query.trim()
  if (!text || trimmed.length < 2) {
    return <>{text}</>
  }
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'))
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <mark className="global-search-highlight" key={index}>
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  )
}

export type InboxSearchDropdownProps = {
  panelRef: RefObject<HTMLElement | null>
  query: string
  globalResults: GlobalSearchResponse | null
  isSearchingGlobally: boolean
  globalSearchError: string
  hasGlobalResults: boolean
  activeSearchIndex: number
  onClose: () => void
  onOpenConversation: (conversationId: string) => void
  onOpenMessage: (conversationId: string, messageId: string) => void
  onOpenUser: (user: NonNullable<GlobalSearchResponse['users']>[number]) => Promise<void>
}

export function InboxSearchDropdown({
  panelRef,
  query,
  globalResults,
  isSearchingGlobally,
  globalSearchError,
  hasGlobalResults,
  activeSearchIndex,
  onClose,
  onOpenConversation,
  onOpenMessage,
  onOpenUser,
}: InboxSearchDropdownProps) {
  const { t, i18n } = useTranslation('panels')
  const localeLanguage = i18n.resolvedLanguage || i18n.language

  return (
    <section
      aria-label={t('globalSearchTitle')}
      aria-live="polite"
      className="global-search-panel"
      id="global-search-panel"
      ref={panelRef}
    >
      <header>
        <strong>{t('globalSearchHeader')}</strong>
        <button
          aria-label={t('closeBtn')}
          onClick={onClose}
          title={t('closeBtn')}
          type="button"
        >
          <X size={16} />
        </button>
      </header>

      {isSearchingGlobally ? <div className="global-search-state">{t('searchingTxt')}</div> : null}
      {globalSearchError ? (
        <div className="global-search-state is-error">{globalSearchError}</div>
      ) : null}
      {!isSearchingGlobally && !globalSearchError && !hasGlobalResults ? (
        <div className="global-search-state">
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
            <SearchX size={24} strokeWidth={1.5} style={{ opacity: 0.5 }} />
            <span>{t('noResults')}</span>
          </div>
        </div>
      ) : null}

      {globalResults?.conversations.length ? (
        <div className="global-search-section">
          <span>{t('tabConversations')}</span>
          {globalResults.conversations.map((conversation, idx) => (
            <button
              className={activeSearchIndex === idx ? 'is-kbd-active' : ''}
              key={conversation.id}
              onClick={() => onOpenConversation(conversation.id)}
              type="button"
            >
              <AvatarFallback name={getResolvedConversationName(conversation, t)} src={conversation.avatar} />
              <span>
                <strong>
                  <HighlightText query={query} text={getResolvedConversationName(conversation, t)} />
                </strong>
                <small>
                  {conversation.lastMessage ? (
                    <HighlightText
                      query={query}
                      text={translateConversationPreviewText(conversation.lastMessage, t, localeLanguage)}
                    />
                  ) : (
                    conversation.time
                  )}
                </small>
              </span>
              <MessageSquare size={16} />
            </button>
          ))}
        </div>
      ) : null}

      {globalResults?.messages.length ? (
        <div className="global-search-section">
          <span>{t('tabMessages')}</span>
          {globalResults.messages.map((message, idx) => {
            const flatIndex = (globalResults.conversations.length || 0) + idx
            return (
              <button
                className={activeSearchIndex === flatIndex ? 'is-kbd-active' : ''}
                key={message.id}
                onClick={() => onOpenMessage(message.conversationId, message.id)}
                type="button"
              >
                <MessageSquare size={18} />
                <span>
                  <strong>
                    {message.text ? (
                      <HighlightText query={query} text={message.text} />
                    ) : (
                      t('attachmentMsg')
                    )}
                  </strong>
                  <small>
                    {message.conversationName} - {message.senderName}
                    {message.time ? ` - ${message.time}` : ''}
                  </small>
                </span>
              </button>
            )
          })}
        </div>
      ) : null}

      {globalResults?.users.length ? (
        <div className="global-search-section">
          <span>{t('tabUsers')}</span>
          {globalResults.users.map((user, idx) => {
            const flatIndex =
              (globalResults.conversations.length || 0) +
              (globalResults.messages.length || 0) +
              idx
            const subtitle = user.handle ? `@${user.handle}` : user.email || ''
            return (
              <button
                className={activeSearchIndex === flatIndex ? 'is-kbd-active' : ''}
                disabled={user.friendshipStatus === 'blocked'}
                key={user.id}
                onClick={() => {
                  void onOpenUser(user)
                }}
                type="button"
              >
                <AvatarFallback name={user.fullName} src={user.avatarUrl} />
                <span>
                  <strong>
                    <HighlightText query={query} text={user.fullName} />
                  </strong>
                  {subtitle ? (
                    <small>
                      <HighlightText query={query} text={subtitle} />
                    </small>
                  ) : null}
                </span>
                <UserRound size={16} />
              </button>
            )
          })}
        </div>
      ) : null}

      {!isSearchingGlobally && !globalSearchError ? (
        <div className="global-search-e2ee-note">
          {t('globalSearchE2eeHint', {
            defaultValue: 'Tin nhắn mã hóa đầu cuối (E2EE) không được lập chỉ mục tìm kiếm trên máy chủ.',
          })}
        </div>
      ) : null}
    </section>
  )
}
