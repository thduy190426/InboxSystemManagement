export type ChatAutoScrollBehavior = 'auto' | 'smooth'

export type ChatAutoScrollRequest = {
  seq: number
  behavior: ChatAutoScrollBehavior
}

export interface MessagesScrollSnapshot {
  conversationId: string
  firstId: string | null
  lastId: string | null
  count: number
  lastAuthor?: string | null
}

/**
 * Downgrades smooth scrolling to instant when the user has enabled
 * reduced motion at the OS/browser level.
 */
export function resolveScrollBehavior(
  requested: ChatAutoScrollBehavior,
  prefersReducedMotion: boolean,
): ChatAutoScrollBehavior {
  if (prefersReducedMotion) return 'auto'
  return requested
}

/**
 * Produces a monotonically increasing scroll request token so rapid
 * back-to-back sends (e.g., multiple attachments) never drop a scroll trigger.
 */
export function createAutoScrollRequest(
  previous: ChatAutoScrollRequest | null | undefined,
  behavior: ChatAutoScrollBehavior = 'smooth',
): ChatAutoScrollRequest {
  return {
    seq: (previous?.seq ?? 0) + 1,
    behavior,
  }
}

/**
 * Detects whether a new outbound message authored by the current user was
 * appended to the end of the active conversation (defense-in-depth for any
 * send path). Never triggers on conversation switch, older-message prepend,
 * in-place edits/reactions, or optimistic ID replacement.
 */
export function detectOutboundMessageAppend(
  previous: MessagesScrollSnapshot | null,
  next: MessagesScrollSnapshot,
): ChatAutoScrollBehavior | null {
  if (!previous) return null
  if (!next.conversationId || previous.conversationId !== next.conversationId) {
    return null
  }
  if (next.count <= previous.count) {
    return null
  }
  if (!next.lastId || next.lastId === previous.lastId) {
    return null
  }
  // Ignore prepending older messages at the top of the list.
  if (previous.count > 0 && previous.firstId && next.firstId !== previous.firstId) {
    return null
  }
  if (next.lastAuthor !== 'me') {
    return null
  }
  return 'smooth'
}

/**
 * Returns true when the scroll container is already within tolerancePx of its
 * bottom edge.
 */
export function isNearScrollBottom(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  tolerancePx = 12,
): boolean {
  if (scrollHeight <= clientHeight) return true
  const remaining = scrollHeight - (scrollTop + clientHeight)
  return remaining <= tolerancePx
}

/**
 * Keeps the post-send height-settle observer alive long enough for newly sent
 * images/videos/audio cards to finish fetching and decoding, while still
 * cancelling immediately on any manual user scroll input.
 */
export function computeAutoScrollSettleWindowMs(hasPendingMedia: boolean): number {
  return hasPendingMedia ? 4500 : 2500
}

export interface SmoothScrollStepInput {
  currentScrollTop: number
  targetScrollTop: number
  deltaMs: number
  elapsedMs: number
}

export interface SmoothScrollStepResult {
  nextScrollTop: number
  done: boolean
}

/**
 * Computes one frame-rate-independent smooth glide step toward a dynamic bottom
 * target. Adapts smoothly if scrollHeight grows mid-flight (e.g. tall media
 * mounting or decoding) without ever resetting velocity to zero.
 */
export function computeSmoothScrollStep({
  currentScrollTop,
  targetScrollTop,
  deltaMs,
  elapsedMs,
}: SmoothScrollStepInput): SmoothScrollStepResult {
  const remaining = targetScrollTop - currentScrollTop
  if (remaining <= 1.25) {
    return { nextScrollTop: targetScrollTop, done: true }
  }

  const dt = Math.min(34, Math.max(4, Number.isFinite(deltaMs) ? deltaMs : 16.67))
  const ramp = Math.min(1, Math.max(0, elapsedMs) / 55)
  const easeIn = 0.35 + 0.65 * ramp
  const tauMs = remaining > 1600 ? 68 : remaining > 600 ? 82 : 96
  const alpha = 1 - Math.exp(-dt / tauMs)
  const rawStep = remaining * alpha * easeIn
  const step = Math.min(remaining, Math.max(0.85, rawStep))
  const nextScrollTop = currentScrollTop + step

  if (targetScrollTop - nextScrollTop <= 1.25) {
    return { nextScrollTop: targetScrollTop, done: true }
  }
  return { nextScrollTop, done: false }
}
