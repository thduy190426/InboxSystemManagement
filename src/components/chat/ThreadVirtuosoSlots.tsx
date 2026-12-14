import { MessageSquare } from 'lucide-react'

export type ThreadVirtuosoContext = {
  hasOlderMessages: boolean
  isLoadingOlderMessages: boolean
  onLoadOlderMessages: () => Promise<void> | void
  loadingOlderText: string
  loadOlderText: string
  showEmptyState: boolean
  emptySuggestText: string
  hasBackgroundImage: boolean
  showTypingIndicator: boolean
  typingLabel: string
}

export function ThreadVirtuosoHeader({ context }: { context?: ThreadVirtuosoContext }) {
  if (!context) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {context.hasOlderMessages ? (
        <button
          className="load-older-messages-button"
          disabled={context.isLoadingOlderMessages}
          onClick={context.onLoadOlderMessages}
          type="button"
        >
          {context.isLoadingOlderMessages ? context.loadingOlderText : context.loadOlderText}
        </button>
      ) : null}

      {context.showEmptyState ? (
        <div
          className="thread-empty-state"
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            height: '100%',
            padding: '40px 16px',
            textAlign: 'center',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
            <MessageSquare
              size={48}
              strokeWidth={1.5}
              style={{ opacity: 0.45, color: context.hasBackgroundImage ? '#ffffff' : 'var(--muted)' }}
            />
            <span style={{ color: context.hasBackgroundImage ? 'rgba(255, 255, 255, 0.9)' : 'var(--muted)' }}>
              {context.emptySuggestText}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function ThreadVirtuosoFooter({ context }: { context?: ThreadVirtuosoContext }) {
  return (
    <div style={{ paddingBottom: '32px' }}>
      {context?.showTypingIndicator ? (
        <div className="typing-indicator" aria-live="polite">
          <span className="typing-dot" />
          <span className="typing-dot" />
          <span className="typing-dot" />
          <strong>{context.typingLabel}</strong>
        </div>
      ) : null}
    </div>
  )
}

export const THREAD_VIRTUOSO_COMPONENTS = {
  Header: ThreadVirtuosoHeader,
  Footer: ThreadVirtuosoFooter,
}
