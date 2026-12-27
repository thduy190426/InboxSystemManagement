import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { computeFloatingMenuPosition } from '../../utils/floatingMenuPosition'
import { useChatDropdownScrollLock } from '../../hooks/chat/useChatDropdownScrollLock'

export type ChatFloatingMenuProps = {
  isOpen: boolean
  anchorRef: RefObject<HTMLElement | null>
  onClose: () => void
  className?: string
  role?: 'menu' | 'dialog' | 'group'
  ariaLabel?: string
  gap?: number
  margin?: number
  align?: 'start' | 'end'
  preferredVertical?: 'bottom' | 'top' | 'center'
  side?: 'vertical' | 'inline-start' | 'inline-end'
  restoreFocusOnEscape?: boolean
  enableMenuKeyboardNav?: boolean
  children: ReactNode
}

/**
 * Renders ChatPanel action menus and reaction pickers in a document.body portal
 * so they always sit above sibling Virtuoso messages, images, and files,
 * flip cleanly at viewport edges, dismiss on outside click/Escape, and lock
 * thread/page scrolling while open.
 */
export function ChatFloatingMenu({
  isOpen,
  anchorRef,
  onClose,
  className = '',
  role = 'menu',
  ariaLabel,
  gap = 6,
  margin = 8,
  align = 'end',
  preferredVertical = 'bottom',
  side = 'vertical',
  restoreFocusOnEscape = true,
  enableMenuKeyboardNav = true,
  children,
}: ChatFloatingMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [positionStyle, setPositionStyle] = useState<CSSProperties | null>(null)
  const [placement, setPlacement] = useState<'top' | 'bottom' | 'inline-start' | 'inline-end'>('bottom')
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useChatDropdownScrollLock(isOpen)

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current
    const menu = menuRef.current
    if (!anchor || !menu) return

    const anchorRect = anchor.getBoundingClientRect()
    const menuRect = menu.getBoundingClientRect()
    const measuredW = menu.offsetWidth || menuRect.width || 190
    const measuredH = menu.scrollHeight || menu.offsetHeight || menuRect.height || 180

    const next = computeFloatingMenuPosition({
      anchorRect,
      menuWidth: measuredW,
      menuHeight: measuredH,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      gap,
      margin,
      align,
      preferredVertical,
      side,
    })

    setPlacement(next.placement)
    setPositionStyle({
      position: 'fixed',
      top: `${next.top}px`,
      left: `${next.left}px`,
      maxHeight: `${next.maxHeight}px`,
    })
  }, [anchorRef, gap, margin, align, preferredVertical, side])

  useLayoutEffect(() => {
    if (!isOpen) {
      setPositionStyle(null)
      return undefined
    }

    updatePosition()
    const rafId = window.requestAnimationFrame(updatePosition)
    const menu = menuRef.current
    let resizeObserver: ResizeObserver | null = null

    if (typeof ResizeObserver !== 'undefined' && menu) {
      resizeObserver = new ResizeObserver(() => {
        updatePosition()
      })
      resizeObserver.observe(menu)
    }

    window.addEventListener('resize', updatePosition)
    return () => {
      window.cancelAnimationFrame(rafId)
      resizeObserver?.disconnect()
      window.removeEventListener('resize', updatePosition)
    }
  }, [isOpen, updatePosition])

  useEffect(() => {
    if (!isOpen) return undefined

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (menuRef.current?.contains(target)) return
      if (anchorRef.current?.contains(target)) return
      onCloseRef.current()
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onCloseRef.current()
        if (restoreFocusOnEscape) {
          anchorRef.current?.focus({ preventScroll: true })
        }
        return
      }

      if (!enableMenuKeyboardNav || role !== 'menu') return
      const menu = menuRef.current
      if (!menu) return

      const items = Array.from(
        menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
      )
      if (items.length === 0) return

      const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement)
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        const nextIndex = activeIndex < 0 ? 0 : (activeIndex + 1) % items.length
        items[nextIndex]?.focus({ preventScroll: true })
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        const nextIndex =
          activeIndex <= 0 ? items.length - 1 : activeIndex - 1
        items[nextIndex]?.focus({ preventScroll: true })
      } else if (event.key === 'Home') {
        event.preventDefault()
        items[0]?.focus({ preventScroll: true })
      } else if (event.key === 'End') {
        event.preventDefault()
        items[items.length - 1]?.focus({ preventScroll: true })
      } else if (event.key === 'Tab') {
        onCloseRef.current()
      }
    }

    document.addEventListener('mousedown', handlePointerDown, true)
    document.addEventListener('touchstart', handlePointerDown, true)
    document.addEventListener('keydown', handleKeyDown, true)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown, true)
      document.removeEventListener('touchstart', handlePointerDown, true)
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [isOpen, anchorRef, restoreFocusOnEscape, enableMenuKeyboardNav, role])

  if (!isOpen || typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <div
      ref={menuRef}
      role={role}
      aria-label={ariaLabel}
      data-chat-dropdown-scroll="true"
      data-placement={placement}
      className={[className, 'is-portal', positionStyle ? 'is-positioned' : 'is-measuring']
        .filter(Boolean)
        .join(' ')}
      style={
        positionStyle ?? {
          position: 'fixed',
          top: '-9999px',
          left: '-9999px',
          visibility: 'hidden',
        }
      }
      onClick={(event) => event.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  )
}
