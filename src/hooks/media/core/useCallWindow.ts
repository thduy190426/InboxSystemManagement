import { useState, useRef, useEffect } from 'react'
import type { RefObject } from 'react'

export function useCallWindow(callShellRef: RefObject<HTMLDivElement | null>, canShowVideo: boolean) {
  const [dragPosition, setDragPosition] = useState<{ x: number; y: number } | null>(null)
  const [overlaySize, setOverlaySize] = useState<{ width: number; height: number } | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [isResizing, setIsResizing] = useState(false)
  const [isPiPMode, setIsPiPMode] = useState(false)
  const [pipContainer, setPipContainer] = useState<HTMLDivElement | null>(null)
  const pipWindowRef = useRef<any>(null)

  const dragStateRef = useRef<{
    pointerId: number
    offsetX: number
    offsetY: number
    width: number
    height: number
  } | null>(null)

  const resizeStateRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    startWidth: number
    startHeight: number
    left: number
    top: number
  } | null>(null)

  function isDesktopDragAvailable() {
    return window.matchMedia('(min-width: 769px) and (pointer: fine)').matches
  }

  function getOverlaySizeLimits(isVideoCall: boolean) {
    const padding = 12
    const minWidth = isVideoCall ? 640 : 460
    let minHeight = isVideoCall ? 560 : 460

    const windowEl = callShellRef.current?.querySelector('.call-window')
    if (windowEl) {
      const headerEl = windowEl.querySelector('.call-header') as HTMLElement | null
      const deviceDrawerEl = windowEl.querySelector('.call-device-drawer.is-open') as HTMLElement | null
      const controlsEl = windowEl.querySelector('.call-controls') as HTMLElement | null
      const groupStripEl = windowEl.querySelector('.call-group-status-strip') as HTMLElement | null
      const stageMinHeight = isVideoCall ? 240 : 180
      const chromeHeight =
        (headerEl?.offsetHeight ?? 64) +
        (groupStripEl?.offsetHeight ?? 0) +
        (deviceDrawerEl?.offsetHeight ?? 0) +
        (controlsEl?.offsetHeight ?? 84) +
        16
      minHeight = Math.max(minHeight, chromeHeight + stageMinHeight)
    }

    const maxWidth = Math.max(280, window.innerWidth - padding * 2)
    const maxHeight = Math.max(320, window.innerHeight - padding * 2)

    return {
      minWidth: Math.min(minWidth, maxWidth),
      minHeight: Math.min(minHeight, maxHeight),
      maxWidth,
      maxHeight,
    }
  }

  function clampOverlaySize(width: number, height: number, isVideoCall: boolean) {
    const limits = getOverlaySizeLimits(isVideoCall)

    return {
      width: Math.min(Math.max(limits.minWidth, width), limits.maxWidth),
      height: Math.min(Math.max(limits.minHeight, height), limits.maxHeight),
    }
  }

  function clampOverlayPosition(x: number, y: number, width: number, height: number) {
    const padding = 12

    return {
      x: Math.min(Math.max(padding, x), Math.max(padding, window.innerWidth - width - padding)),
      y: Math.min(Math.max(padding, y), Math.max(padding, window.innerHeight - height - padding)),
    }
  }

  const dragPositionRef = useRef(dragPosition)
  dragPositionRef.current = dragPosition

  useEffect(() => {
    function keepOverlayInsideViewport() {
      const currentPos = dragPositionRef.current
      if (!currentPos || !callShellRef.current) {
        return
      }

      const { width, height } = callShellRef.current.getBoundingClientRect()
      setDragPosition(clampOverlayPosition(currentPos.x, currentPos.y, width, height))
      setOverlaySize((current) => (current ? clampOverlaySize(current.width, current.height, canShowVideo) : current))
    }

    window.addEventListener('resize', keepOverlayInsideViewport)
    return () => window.removeEventListener('resize', keepOverlayInsideViewport)
  }, [canShowVideo, callShellRef])

  function startDraggingOverlay(event: React.PointerEvent<HTMLElement>) {
    if (!isDesktopDragAvailable() || event.button !== 0 || !callShellRef.current) {
      return
    }

    const target = event.target as HTMLElement
    if (target.closest('button, select, input, textarea, a')) {
      return
    }

    const rect = callShellRef.current.getBoundingClientRect()
    dragStateRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    }
    setDragPosition({ x: rect.left, y: rect.top })
    setOverlaySize((current) => current || { width: rect.width, height: rect.height })
    setIsDragging(true)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function dragOverlay(event: React.PointerEvent<HTMLElement>) {
    const dragState = dragStateRef.current
    if (!dragState || dragState.pointerId !== event.pointerId) {
      return
    }

    setDragPosition(
      clampOverlayPosition(
        event.clientX - dragState.offsetX,
        event.clientY - dragState.offsetY,
        dragState.width,
        dragState.height,
      ),
    )
  }

  function stopDraggingOverlay(event: React.PointerEvent<HTMLElement>) {
    if (dragStateRef.current?.pointerId !== event.pointerId) {
      return
    }

    dragStateRef.current = null
    setIsDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  function startResizingOverlay(event: React.PointerEvent<HTMLButtonElement>) {
    if (!isDesktopDragAvailable() || event.button !== 0 || !callShellRef.current) {
      return
    }

    const rect = callShellRef.current.getBoundingClientRect()
    resizeStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startWidth: rect.width,
      startHeight: rect.height,
      left: rect.left,
      top: rect.top,
    }
    setDragPosition({ x: rect.left, y: rect.top })
    setOverlaySize({ width: rect.width, height: rect.height })
    setIsResizing(true)
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
  }

  function resizeOverlay(event: React.PointerEvent<HTMLButtonElement>) {
    const resizeState = resizeStateRef.current
    if (!resizeState || resizeState.pointerId !== event.pointerId) {
      return
    }

    const nextSize = clampOverlaySize(
      Math.min(resizeState.startWidth + event.clientX - resizeState.startX, window.innerWidth - resizeState.left - 12),
      Math.min(resizeState.startHeight + event.clientY - resizeState.startY, window.innerHeight - resizeState.top - 12),
      canShowVideo,
    )

    setOverlaySize(nextSize)
    setDragPosition(clampOverlayPosition(resizeState.left, resizeState.top, nextSize.width, nextSize.height))
  }

  function stopResizingOverlay(event: React.PointerEvent<HTMLButtonElement>) {
    if (resizeStateRef.current?.pointerId !== event.pointerId) {
      return
    }

    resizeStateRef.current = null
    setIsResizing(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  function closePiP() {
    if (pipWindowRef.current) {
      pipWindowRef.current.close()
      pipWindowRef.current = null
      setPipContainer(null)
      setIsPiPMode(false)
    }
  }

  useEffect(() => {
    return () => {
      if (pipWindowRef.current) {
        pipWindowRef.current.close()
        pipWindowRef.current = null
      }
    }
  }, [])

  async function togglePiP(onError: (msg: string) => void, t: any) {
    if (!('documentPictureInPicture' in window)) {
      onError(t('pipNotSupported', { defaultValue: 'Trình duyệt không hỗ trợ Document Picture-in-Picture!' }))
      return
    }

    if (pipWindowRef.current) {
      pipWindowRef.current.close()
      return
    }

    try {
      const pipMinWidth = canShowVideo ? 360 : 320
      const pipMinHeight = canShowVideo ? 420 : 360
      const pipWindow = await (window as any).documentPictureInPicture.requestWindow({
        width: canShowVideo ? 480 : 400,
        height: canShowVideo ? 560 : 440,
      })
      pipWindowRef.current = pipWindow

      let pipResizeRaf = 0
      const enforcePipMinSize = () => {
        if (pipResizeRaf) {
          pipWindow.cancelAnimationFrame(pipResizeRaf)
        }
        pipResizeRaf = pipWindow.requestAnimationFrame(() => {
          pipResizeRaf = 0
          try {
            const currentW = pipWindow.outerWidth || pipWindow.innerWidth
            const currentH = pipWindow.outerHeight || pipWindow.innerHeight
            const nextW = Math.max(pipMinWidth, currentW)
            const nextH = Math.max(pipMinHeight, currentH)
            if (nextW > currentW + 2 || nextH > currentH + 2) {
              pipWindow.resizeTo(nextW, nextH)
            }
          } catch {
            // Some browsers restrict programmatic resizeTo; CSS container rules still prevent broken UI.
          }
        })
      }
      pipWindow.addEventListener('resize', enforcePipMinSize)

      // Sync theme classes, data-theme, and CSS custom properties from the opener document
      const srcRoot = document.documentElement
      const dstRoot = pipWindow.document.documentElement
      dstRoot.className = srcRoot.className
      const srcTheme = srcRoot.getAttribute('data-theme')
      if (srcTheme) dstRoot.setAttribute('data-theme', srcTheme)
      if (srcRoot.style.cssText) {
        dstRoot.style.cssText = srcRoot.style.cssText
      }
      pipWindow.document.body.className = document.body.className
      if (document.body.style.cssText) {
        pipWindow.document.body.style.cssText = document.body.style.cssText
      }

      // Copy stylesheets (dev <style> & prod <link> tags)
      Array.from(document.styleSheets).forEach((styleSheet) => {
        try {
          if (styleSheet.cssRules && styleSheet.cssRules.length > 0) {
            const style = pipWindow.document.createElement('style')
            style.textContent = Array.from(styleSheet.cssRules).map((r) => r.cssText).join('\n')
            pipWindow.document.head.append(style)
          } else if (styleSheet.href) {
            const link = pipWindow.document.createElement('link')
            link.rel = 'stylesheet'
            link.href = styleSheet.href
            pipWindow.document.head.append(link)
          }
        } catch {
          if (styleSheet.href) {
            const link = pipWindow.document.createElement('link')
            link.rel = 'stylesheet'
            link.href = styleSheet.href
            pipWindow.document.head.append(link)
          }
        }
      })

      // Ensure the moved call shell fills the entire PiP window cleanly (never pushed off-screen)
      const pipResetStyle = pipWindow.document.createElement('style')
      pipResetStyle.textContent = `
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          width: 100% !important;
          height: 100% !important;
          overflow: hidden !important;
          background: var(--call-window-bg, #0f172a) !important;
        }
        .call-overlay.is-pip-host {
          position: fixed !important;
          inset: 0 !important;
          width: 100% !important;
          height: 100% !important;
          padding: 0 !important;
          background: var(--call-window-bg, #0f172a) !important;
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
          display: flex !important;
          align-items: stretch !important;
          justify-content: stretch !important;
        }
        .call-window-shell {
          position: relative !important;
          inset: auto !important;
          left: auto !important;
          top: auto !important;
          right: auto !important;
          bottom: auto !important;
          width: 100% !important;
          height: 100% !important;
          max-width: 100% !important;
          max-height: 100% !important;
          transform: none !important;
          margin: 0 !important;
        }
        .call-window {
          width: 100% !important;
          max-width: 100% !important;
          min-width: 0 !important;
          height: 100% !important;
          min-height: 100% !important;
          grid-template-columns: minmax(0, 1fr) !important;
          box-sizing: border-box !important;
          border-radius: 0 !important;
          border: none !important;
          box-shadow: none !important;
        }
        .call-resize-handle {
          display: none !important;
        }
      `
      pipWindow.document.head.append(pipResetStyle)

      // Mount via React portal into a dedicated host so React event delegation & --call-* CSS vars stay active
      const host = pipWindow.document.createElement('div')
      host.className = 'call-overlay is-pip-host'
      pipWindow.document.body.append(host)
      setPipContainer(host)
      setIsPiPMode(true)

      pipWindow.addEventListener('pagehide', () => {
        pipWindow.removeEventListener('resize', enforcePipMinSize)
        if (pipResizeRaf) {
          pipWindow.cancelAnimationFrame(pipResizeRaf)
          pipResizeRaf = 0
        }
        setPipContainer(null)
        setIsPiPMode(false)
        pipWindowRef.current = null
      })
    } catch (error) {
      onError(t('pipFailed', { defaultValue: 'Không thể mở Picture-in-Picture!' }))
    }
  }

  return {
    dragPosition,
    setDragPosition,
    overlaySize,
    setOverlaySize,
    isDragging,
    setIsDragging,
    isResizing,
    setIsResizing,
    isPiPMode,
    setIsPiPMode,
    pipContainer,
    pipWindowRef,
    dragStateRef,
    resizeStateRef,
    isDesktopDragAvailable,
    getOverlaySizeLimits,
    clampOverlaySize,
    clampOverlayPosition,
    startDraggingOverlay,
    dragOverlay,
    stopDraggingOverlay,
    startResizingOverlay,
    resizeOverlay,
    stopResizingOverlay,
    togglePiP,
    closePiP
  }
}
