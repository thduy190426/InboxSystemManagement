import type { Conversation } from '../types'
import type { TimelinePost } from '../types/timeline'

/** Builds an absolute (or root-relative) URL pointing to a specific timeline post. */
export function buildPostShareUrl(origin: string, profileSlug: string, postId: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '')
  const cleanSlug = encodeURIComponent(profileSlug.trim())
  const cleanPostId = encodeURIComponent(postId.trim())
  const path = `/profile/${cleanSlug}?post=${cleanPostId}`
  return cleanOrigin ? `${cleanOrigin}${path}` : path
}

/** Formats a timeline post preview and deep link for sending inside a conversation. */
export function formatSharedPostMessage(
  post: Pick<TimelinePost, 'authorName' | 'content' | 'mediaUrls'>,
  shareUrl: string,
  note?: string,
  mediaSummaryFallback?: string,
): string {
  const lines: string[] = []
  const cleanNote = (note || '').trim()
  if (cleanNote) {
    lines.push(cleanNote)
  }

  const cleanContent = (post.content || '').replace(/\s+/g, ' ').trim()
  const excerpt =
    cleanContent.length > 110
      ? `${cleanContent.slice(0, 107).trimEnd()}...`
      : cleanContent

  const author = (post.authorName || '').trim()
  if (excerpt) {
    lines.push(author ? `${author}: "${excerpt}"` : `"${excerpt}"`)
  } else if (mediaSummaryFallback && (post.mediaUrls?.length ?? 0) > 0) {
    lines.push(author ? `${author} • ${mediaSummaryFallback}` : mediaSummaryFallback)
  }

  lines.push(shareUrl)
  return lines.join('\n')
}

/** Filters non-blocked, non-secret conversations suitable for sharing a post link. */
export function filterShareableConversations(
  conversations: Conversation[],
  query: string,
): Conversation[] {
  const normalizedQuery = query.trim().toLocaleLowerCase('vi-VN')
  return conversations
    .filter((conversation) => !conversation.blocked && conversation.type !== 'secret')
    .filter((conversation) =>
      normalizedQuery
        ? conversation.name.toLocaleLowerCase('vi-VN').includes(normalizedQuery)
        : true,
    )
}

/** Copies text using the async Clipboard API with a DOM textarea fallback. */
export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (!text) return false

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to execCommand fallback
  }

  if (typeof document === 'undefined' || !document.body) {
    return false
  }

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  textarea.style.top = '-9999px'
  textarea.style.opacity = '0'

  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null
  document.body.appendChild(textarea)
  try {
    textarea.focus()
    textarea.select()
    textarea.setSelectionRange(0, textarea.value.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    document.body.removeChild(textarea)
    previousFocus?.focus?.({ preventScroll: true })
  }
}

/** Reports whether the current runtime exposes the Web Share API. */
export function canUseWebShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function'
}
