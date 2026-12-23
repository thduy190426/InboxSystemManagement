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
