import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'

const SWIPE_DELETE_THRESHOLD = 88
const SWIPE_START_SLOP = 8

export function SwipeableNotificationRow({
  disabled = false,
  deleteLabel,
  onDelete,
  children,
}: {
  disabled?: boolean
  deleteLabel: string
  onDelete?: () => Promise<void> | void
  children: ReactNode
}) {
  const [offsetX, setOffsetX] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const [isRemoving, setIsRemoving] = useState(false)

  const gestureRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    startTime: number
    locked: 'none' | 'horizontal' | 'vertical'
  } | null>(null)
  const didSwipeRef = useRef(false)
  const dismissTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current) {
        window.clearTimeout(dismissTimerRef.current)
      }
    }
  }, [])

  function computeDampedOffset(dx: number): number {
    if (dx >= 0) return 0
    const abs = Math.abs(dx)
    if (abs <= 116) return -abs
    return -(116 + (abs - 116) * 0.32)
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || !onDelete || isRemoving) return
    if (event.pointerType === 'mouse' && event.button !== 0) return

    const targetEl = event.target as HTMLElement | null
    if (targetEl?.closest('.np-row-actions, .np-row-action-btn, .np-row-delete-btn, .np-inline-req-btn')) {
      return
    }

    didSwipeRef.current = false
    gestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startTime: performance.now(),
      locked: 'none',
    }
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId || isRemoving) return

    const dx = event.clientX - gesture.startX
    const dy = event.clientY - gesture.startY

    if (gesture.locked === 'vertical') return

    if (gesture.locked === 'none') {
      if (Math.abs(dy) > SWIPE_START_SLOP && Math.abs(dy) > Math.abs(dx)) {
        gesture.locked = 'vertical'
        gestureRef.current = null
        return
      }
      if (dx < -SWIPE_START_SLOP && Math.abs(dx) >= Math.abs(dy)) {
        gesture.locked = 'horizontal'
        didSwipeRef.current = true
        setIsDragging(true)
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Ignore browsers rejecting synthetic capture
        }
      } else {
        return
      }
    }

    setOffsetX(computeDampedOffset(dx))
  }

  function finishSwipe(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    gestureRef.current = null

    if (gesture.locked !== 'horizontal') {
      setIsDragging(false)
      setOffsetX(0)
      return
    }

    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // Ignore release errors
    }

    const dx = event.clientX - gesture.startX
    const finalOffset = computeDampedOffset(dx)
    const elapsed = Math.max(16, performance.now() - gesture.startTime)
    const velocityX = dx / elapsed
    const shouldDelete =
      finalOffset <= -SWIPE_DELETE_THRESHOLD || (velocityX < -0.55 && finalOffset <= -42)

    setIsDragging(false)

    if (shouldDelete && onDelete) {
      setIsRemoving(true)
      setOffsetX(-420)
      dismissTimerRef.current = window.setTimeout(() => {
        Promise.resolve(onDelete()).catch(() => {
          setIsRemoving(false)
          setOffsetX(0)
        })
      }, 210)
    } else {
      setOffsetX(0)
    }
  }

  const progress = Math.min(1, Math.abs(offsetX) / SWIPE_DELETE_THRESHOLD)
  const isArmed = Math.abs(offsetX) >= SWIPE_DELETE_THRESHOLD || isRemoving
  const showBackdrop = offsetX < -2 || isRemoving

  return (
    <div className={`np-swipe-shell${isRemoving ? ' is-removing' : ''}`}>
      {showBackdrop && (
        <div
          aria-hidden="true"
          className={`np-swipe-backdrop${isArmed ? ' is-armed' : ''}`}
          style={{ opacity: isRemoving ? 1 : Math.max(0.25, progress) }}
        >
          <div
            className="np-swipe-backdrop-content"
            style={{
              transform: `scale(${isArmed ? 1.06 : 0.9 + progress * 0.14})`,
            }}
          >
            <Trash2 size={18} />
            <span>{deleteLabel}</span>
          </div>
        </div>
      )}

      <div
        className={`np-swipe-card${isDragging ? ' is-dragging' : ''}`}
        onClickCapture={(event) => {
          if (didSwipeRef.current) {
            didSwipeRef.current = false
            event.preventDefault()
            event.stopPropagation()
          }
        }}
        onPointerCancel={finishSwipe}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishSwipe}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          opacity: isRemoving ? 0 : 1,
        }}
      >
        {children}
      </div>
    </div>
  )
}
