export const DETAIL_EDGE_HOTZONE_PX = 28

export type DetailDragMetrics = {
  clampedOffset: number
  progress: number
}

/** Checks whether a pointer start coordinate falls within the left-edge drag zone of DetailPanel. */
export function isWithinLeftDragEdge(
  clientX: number,
  panelLeft: number,
  hotzonePx = DETAIL_EDGE_HOTZONE_PX,
): boolean {
  const relativeX = clientX - panelLeft
  return relativeX >= -4 && relativeX <= hotzonePx
}

/** Computes bounded horizontal drag distance and normalized [0..1] close progress. */
export function computeDetailDragProgress(
  deltaX: number,
  panelWidth: number,
): DetailDragMetrics {
  const safeWidth = Math.max(240, panelWidth || 400)
  const clampedOffset = Math.max(0, Math.min(safeWidth, deltaX))
  const progress = Math.min(1, Math.max(0, clampedOffset / safeWidth))
  return { clampedOffset, progress }
}

/** Determines whether releasing a rightward drag should close DetailPanel (by distance or flick velocity). */
export function shouldDismissDetailPanel(
  deltaX: number,
  panelWidth: number,
  elapsedMs: number,
): boolean {
  if (deltaX <= 0) return false
  const safeWidth = Math.max(240, panelWidth || 400)
  const distanceThreshold = Math.max(76, safeWidth * 0.28)
  if (deltaX >= distanceThreshold) {
    return true
  }
  const safeElapsed = Math.max(16, elapsedMs)
  const velocityPxPerMs = deltaX / safeElapsed
  return deltaX >= 32 && velocityPxPerMs >= 0.45
}
