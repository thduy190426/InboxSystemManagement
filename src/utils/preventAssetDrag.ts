export const PROTECTED_CHAT_ASSET_SELECTOR = [
  'img',
  'video',
  'a',
  '.message-image-link',
  '.gallery-image-link',
  '.message-file-link',
  '.message-video-attachment',
  '.message-pdf-attachment',
  '.attachment-download-button',
  '.gallery-file-thumb',
].join(', ')

type DragTargetLike = {
  closest?: (selector: string) => unknown
} | null

/**
 * Returns true when a dragstart event originates from an image, video, file
 * card, or download/link anchor inside a conversation view so dragging it out
 * to another browser tab is blocked without breaking normal text selection.
 */
export function isProtectedChatAssetTarget(target: EventTarget | DragTargetLike | null): boolean {
  if (!target || typeof target !== 'object') return false
  const candidate = target as DragTargetLike
  if (typeof candidate?.closest !== 'function') return false
  return Boolean(candidate.closest(PROTECTED_CHAT_ASSET_SELECTOR))
}

export function handlePreventAssetDragStart(event: {
  target: EventTarget | null
  preventDefault: () => void
  stopPropagation?: () => void
}) {
  if (!isProtectedChatAssetTarget(event.target)) return
  event.preventDefault()
  event.stopPropagation?.()
}
