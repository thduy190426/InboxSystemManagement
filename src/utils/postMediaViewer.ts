const TIMELINE_MEDIA_URL_RE =
  /^\/api\/users\/posts\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/media\/([1-9][0-9]{0,19})\/(image|video)$/i

export const VIEWER_MOBILE_BREAKPOINT = 768
export const VIEWER_MIN_ZOOM = 1
export const VIEWER_MAX_ZOOM = 3
export const VIEWER_ZOOM_STEP = 0.5

export type ViewerDisplayMode = 'album' | 'viewer'

export function extractTimelineMediaId(mediaUrl: string): number | null {
  const match = TIMELINE_MEDIA_URL_RE.exec(String(mediaUrl || '').trim())
  if (!match) return null
  const num = Number(match[2])
  return Number.isSafeInteger(num) && num > 0 ? num : null
}

export function extractTimelinePostId(mediaUrl: string): string | null {
  const match = TIMELINE_MEDIA_URL_RE.exec(String(mediaUrl || '').trim())
  return match ? match[1] : null
}

export function clampViewerZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return VIEWER_MIN_ZOOM
  const clamped = Math.max(VIEWER_MIN_ZOOM, Math.min(VIEWER_MAX_ZOOM, zoom))
  return Math.round(clamped * 100) / 100
}

export function stepViewerZoom(current: number, direction: 'in' | 'out'): number {
  const base = clampViewerZoom(current)
  const delta = direction === 'in' ? VIEWER_ZOOM_STEP : -VIEWER_ZOOM_STEP
  return clampViewerZoom(base + delta)
}

export function detectSwipeDirection(
  dx: number,
  dy: number,
  threshold = 48,
): 'prev' | 'next' | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null
  const absX = Math.abs(dx)
  const absY = Math.abs(dy)
  if (absX < threshold) return null
  // Require predominantly horizontal gesture so vertical scrolling does not trigger swipe.
  if (absY > absX * 0.75) return null
  return dx > 0 ? 'prev' : 'next'
}

export function resolveInitialViewerMode(
  viewportWidth: number,
  mediaCount: number,
  hasPostContext: boolean,
  requestedMode?: ViewerDisplayMode,
): ViewerDisplayMode {
  if (requestedMode === 'viewer') return 'viewer'
  if (requestedMode === 'album' && mediaCount > 1) return 'album'
  if (viewportWidth <= VIEWER_MOBILE_BREAKPOINT && mediaCount > 1 && hasPostContext) {
    return 'album'
  }
  return 'viewer'
}

export function buildPostMediaShareUrl(
  origin: string,
  postId: string,
  mediaId: number | null,
): string {
  const cleanOrigin = String(origin || '').replace(/\/+$/, '')
  const cleanPostId = encodeURIComponent(String(postId || '').trim())
  const query = mediaId && Number.isSafeInteger(mediaId) && mediaId > 0 ? `?media=${mediaId}` : ''
  const path = `/post/${cleanPostId}${query}`
  return cleanOrigin ? `${cleanOrigin}${path}` : path
}

export function isUnavailableMediaStatus(status?: number | null): boolean {
  return status === 403 || status === 404
}

export function isUnavailableContentError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const rec = error as { status?: number; code?: string }
  if (isUnavailableMediaStatus(rec.status)) return true
  if (
    rec.code === 'POST_NOT_FOUND' ||
    rec.code === 'POST_ACCESS_DENIED' ||
    rec.code === 'MEDIA_NOT_FOUND'
  ) {
    return true
  }
  return false
}

export function isWholePostUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const rec = error as { code?: string }
  return rec.code === 'POST_NOT_FOUND' || rec.code === 'POST_ACCESS_DENIED'
}

export function shouldCloseViewerOnPopState(
  eventState: unknown,
  isAlreadyClosing: boolean,
): boolean {
  if (isAlreadyClosing) return false
  if (eventState && typeof eventState === 'object' && (eventState as { __pmvOpen?: boolean }).__pmvOpen === true) {
    return false
  }
  return true
}
