export const CHAT_MEDIA_CHANGED_EVENT = 'chat:media-changed'

export type ChatMediaChangedDetail = {
  conversationId: string
  eventType?: string
}

export function emitChatMediaChanged(conversationId: string | null | undefined, eventType?: string) {
  if (typeof window === 'undefined' || !conversationId) return
  window.dispatchEvent(
    new CustomEvent<ChatMediaChangedDetail>(CHAT_MEDIA_CHANGED_EVENT, {
      detail: {
        conversationId: String(conversationId),
        eventType,
      },
    }),
  )
}
