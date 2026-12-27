export type FloatingRect = {
  top: number
  left: number
  right: number
  bottom: number
  width: number
  height: number
}

export type FloatingMenuOptions = {
  anchorRect: FloatingRect
  menuWidth: number
  menuHeight: number
  viewportWidth: number
  viewportHeight: number
  gap?: number
  margin?: number
  preferredVertical?: 'bottom' | 'top' | 'center'
  align?: 'start' | 'end'
  side?: 'vertical' | 'inline-start' | 'inline-end'
}

export type FloatingMenuPosition = {
  top: number
  left: number
  maxHeight: number
  placement: 'top' | 'bottom' | 'inline-start' | 'inline-end'
}

/**
 * Computes viewport-safe fixed coordinates for a portaled dropdown menu so it
 * never clips off-screen or sits trapped under sibling Virtuoso message rows.
 */
export function computeFloatingMenuPosition(options: FloatingMenuOptions): FloatingMenuPosition {
  const {
    anchorRect,
    menuWidth,
    menuHeight,
    viewportWidth,
    viewportHeight,
    gap = 6,
    margin = 8,
    preferredVertical = 'bottom',
    align = 'end',
    side = 'vertical',
  } = options

  const safeViewportW = Math.max(240, viewportWidth)
  const safeViewportH = Math.max(200, viewportHeight)
  const availableViewportH = Math.max(120, safeViewportH - margin * 2)

  if (side === 'inline-start' || side === 'inline-end') {
    const spaceLeft = anchorRect.left - gap - margin
    const spaceRight = safeViewportW - anchorRect.right - gap - margin
    let placement: 'inline-start' | 'inline-end' = side

    if (side === 'inline-start' && spaceLeft < menuWidth && spaceRight > spaceLeft) {
      placement = 'inline-end'
    } else if (side === 'inline-end' && spaceRight < menuWidth && spaceLeft > spaceRight) {
      placement = 'inline-start'
    }

    const rawLeft =
      placement === 'inline-start'
        ? anchorRect.left - gap - menuWidth
        : anchorRect.right + gap
    const maxLeft = Math.max(margin, safeViewportW - menuWidth - margin)
    const left = Math.min(Math.max(rawLeft, margin), maxLeft)

    const effectiveHeight = Math.min(menuHeight, availableViewportH)
    const rawTop =
      preferredVertical === 'center'
        ? anchorRect.top + anchorRect.height / 2 - effectiveHeight / 2
        : preferredVertical === 'top'
          ? anchorRect.bottom - effectiveHeight
          : anchorRect.top
    const maxTop = Math.max(margin, safeViewportH - effectiveHeight - margin)
    const top = Math.min(Math.max(rawTop, margin), maxTop)

    return {
      top: Math.round(top),
      left: Math.round(left),
      maxHeight: Math.round(availableViewportH),
      placement,
    }
  }

  const spaceBelow = safeViewportH - anchorRect.bottom - gap - margin
  const spaceAbove = anchorRect.top - gap - margin

  let placement: 'top' | 'bottom' = preferredVertical === 'top' ? 'top' : 'bottom'
  if (placement === 'bottom' && menuHeight > spaceBelow && spaceAbove > spaceBelow) {
    placement = 'top'
  } else if (placement === 'top' && menuHeight > spaceAbove && spaceBelow > spaceAbove) {
    placement = 'bottom'
  }

  const spaceOnChosenSide = placement === 'bottom' ? spaceBelow : spaceAbove
  const maxHeight = Math.max(
    120,
    Math.min(
      availableViewportH,
      spaceOnChosenSide >= Math.min(menuHeight, 180) ? spaceOnChosenSide : availableViewportH,
    ),
  )
  const clampedHeight = Math.min(menuHeight, maxHeight)

  const rawTop =
    placement === 'bottom'
      ? anchorRect.bottom + gap
      : anchorRect.top - gap - clampedHeight
  const maxTop = Math.max(margin, safeViewportH - clampedHeight - margin)
  const top = Math.min(Math.max(rawTop, margin), maxTop)

  const rawLeft =
    align === 'end' ? anchorRect.right - menuWidth : anchorRect.left
  const maxLeft = Math.max(margin, safeViewportW - menuWidth - margin)
  const left = Math.min(Math.max(rawLeft, margin), maxLeft)

  return {
    top: Math.round(top),
    left: Math.round(left),
    maxHeight: Math.round(maxHeight),
    placement,
  }
}

export type ScrollContainerSnapshot = {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

/**
 * Returns true when a wheel/touch delta can be consumed inside a dropdown
 * container without chaining scroll to the underlying chat thread or page.
 */
export function canScrollContainerConsumeDelta(
  snapshot: ScrollContainerSnapshot,
  deltaY: number,
  tolerance = 1,
): boolean {
  const { scrollTop, scrollHeight, clientHeight } = snapshot
  const canScroll = scrollHeight > clientHeight + tolerance
  if (!canScroll) return false
  if (deltaY === 0) return true
  if (deltaY < 0) return scrollTop > tolerance
  return scrollTop + clientHeight < scrollHeight - tolerance
}
