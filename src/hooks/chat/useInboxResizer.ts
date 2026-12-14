import type { MouseEvent as ReactMouseEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import {
  getInitialInboxWidth,
  getInitialSidebarState,
  INBOX_WIDTH_KEY,
  SIDEBAR_STATE_KEY,
} from '../../services/core/offlineQueue'

export function useInboxResizer() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(getInitialSidebarState)
  const [inboxWidth, setInboxWidth] = useState(getInitialInboxWidth)
  const [isResizing, setIsResizing] = useState(false)
  const inboxWidthRef = useRef(inboxWidth)
  inboxWidthRef.current = inboxWidth
  const resizerCleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    localStorage.setItem(SIDEBAR_STATE_KEY, String(isSidebarOpen))
  }, [isSidebarOpen])

  useEffect(() => {
    return () => {
      resizerCleanupRef.current?.()
    }
  }, [])

  function handleResizerMouseDown(e: ReactMouseEvent) {
    e.preventDefault()
    resizerCleanupRef.current?.()
    const startX = e.clientX
    const startWidth = inboxWidthRef.current
    let latestWidth = startWidth
    let rafId: number | null = null
    setIsResizing(true)

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX
      let newWidth = startWidth + deltaX

      if (newWidth < 350) {
        newWidth = 350
      } else if (newWidth > 600) {
        newWidth = 600
      }
      latestWidth = newWidth
      if (rafId === null) {
        rafId = window.requestAnimationFrame(() => {
          rafId = null
          setInboxWidth(latestWidth)
        })
      }
    }

    const cleanup = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      resizerCleanupRef.current = null
    }

    const handleMouseUp = () => {
      cleanup()
      setIsResizing(false)
      setInboxWidth(latestWidth)
      try {
        localStorage.setItem(INBOX_WIDTH_KEY, String(latestWidth))
      } catch {}
    }

    resizerCleanupRef.current = cleanup
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }

  return {
    handleResizerMouseDown,
    inboxWidth,
    isResizing,
    isSidebarOpen,
    setInboxWidth,
    setIsResizing,
    setIsSidebarOpen,
  }
}
