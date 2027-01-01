import '../../styles/core/floating-chat-heads.css'
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Lock, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Conversation, ConversationMember, Message, TypingUser } from '../../types'
import { handlePreventAssetDragStart } from '../../utils/preventAssetDrag'
import { AvatarFallback } from '../ui/AvatarFallback'
import { MiniChatPopup } from './MiniChatPopup'
import {
  clampLiveDragPosition,
  getBubbleMetrics,
  isWithinDismissDropZone,
  resolveDockFromDragEnd,
  type BubbleDockPosition,
} from '../../utils/floatingChatHeads'

export type FloatingChatHeadsProps = {
  conversations: Conversation[]
  currentUserId?: string
  currentUserName?: string
  currentUserAvatar?: string | null
  bubbleIds: string[]
  activeBubbleId: string | null
  dockPosition: BubbleDockPosition
  messagesByConversation: Record<string, Message[]>
  membersByConversation: Record<string, ConversationMember[]>
  typingUsersByConversation: Record<string, TypingUser[]>
  isVaultUnlocked: boolean
  isSending: boolean
  hasActiveCall: boolean
  onToggleBubble: (conversationId: string) => void
  onCloseBubble: (conversationId: string) => void
  onCloseAllBubbles: () => void
  onMinimizePopup: () => void
  onSetDockPosition: (next: BubbleDockPosition) => void
  onSendMessage: (conversationId: string, text: string) => Promise<boolean>
  onExpandConversation: (conversationId: string) => void
  onMarkRead: (conversationId: string) => void
}

type DragSession = {
  pointerId: number
  captureTarget: HTMLElement | null
  conversationId: string
  startX: number
  startY: number
  originLeft: number
  originTop: number
  liveLeft: number
  liveTop: number
  hasMoved: boolean
  isOverDismissZone: boolean
}

type DragVisualState = {
  left: number
  top: number
  hasMoved: boolean
  isOverDismissZone: boolean
}

export function FloatingChatHeads({
  conversations,
  currentUserId,
  currentUserName,
  currentUserAvatar,
  bubbleIds,
  activeBubbleId,
  dockPosition,
  messagesByConversation,
  membersByConversation,
  typingUsersByConversation,
  isVaultUnlocked,
  isSending,
  hasActiveCall,
  onToggleBubble,
  onCloseBubble,
  onCloseAllBubbles,
  onMinimizePopup,
  onSetDockPosition,
  onSendMessage,
  onExpandConversation,
  onMarkRead,
}: FloatingChatHeadsProps) {
  const { t } = useTranslation(['chatapp', 'panels'])
  const [isTrackingDrag, setIsTrackingDrag] = useState(false)
  const [dragVisual, setDragVisual] = useState<DragVisualState | null>(null)
  const dragSessionRef = useRef<DragSession | null>(null)
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }))
  const suppressNextClickRef = useRef(false)
  const bubbleCountRef = useRef(0)
  const onCloseBubbleRef = useRef(onCloseBubble)
  onCloseBubbleRef.current = onCloseBubble
  const onSetDockPositionRef = useRef(onSetDockPosition)
  onSetDockPositionRef.current = onSetDockPosition

  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight })
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  const bubbleConversations = useMemo(
    () =>
      bubbleIds
        .map((id) => conversations.find((conv) => conv.id === id))
        .filter((conv): conv is Conversation => Boolean(conv)),
    [bubbleIds, conversations],
  )
  bubbleCountRef.current = bubbleConversations.length

  const activeBubbleConversation = useMemo(
    () =>
      activeBubbleId
        ? bubbleConversations.find((conv) => conv.id === activeBubbleId) || null
        : null,
    [activeBubbleId, bubbleConversations],
  )

  useEffect(() => {
    if (!isTrackingDrag) return

    const handlePointerMove = (event: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session || event.pointerId !== session.pointerId) return

      const dx = event.clientX - session.startX
      const dy = event.clientY - session.startY
      const hasMoved = session.hasMoved || dx * dx + dy * dy > 16
      if (!hasMoved) return

      const clamped = clampLiveDragPosition(
        session.originLeft + dx,
        session.originTop + dy,
        window.innerWidth,
        window.innerHeight,
        Math.max(1, bubbleCountRef.current),
      )
      const isOverDismissZone = isWithinDismissDropZone(
        event.clientX,
        event.clientY,
        window.innerWidth,
        window.innerHeight,
      )

      session.hasMoved = true
      session.liveLeft = clamped.left
      session.liveTop = clamped.top
      session.isOverDismissZone = isOverDismissZone

      setDragVisual({
        left: clamped.left,
        top: clamped.top,
        hasMoved: true,
        isOverDismissZone,
      })
    }

    const finishDrag = (event: PointerEvent, cancelled: boolean) => {
      const session = dragSessionRef.current
      if (!session || event.pointerId !== session.pointerId) return

      if (session.captureTarget?.hasPointerCapture?.(session.pointerId)) {
        try {
          session.captureTarget.releasePointerCapture(session.pointerId)
        } catch {
          // Ignore release errors when element unmounted
        }
      }

      if (session.hasMoved) {
        suppressNextClickRef.current = true
        window.setTimeout(() => {
          suppressNextClickRef.current = false
        }, 120)

        const { bubbleSize } = getBubbleMetrics(window.innerWidth)
        const dropOnDismiss =
          !cancelled &&
          isWithinDismissDropZone(
            event.clientX,
            event.clientY,
            window.innerWidth,
            window.innerHeight,
          )

        if (dropOnDismiss) {
          onCloseBubbleRef.current(session.conversationId)
        } else {
          const snapped = resolveDockFromDragEnd(
            session.liveLeft + bubbleSize / 2,
            session.liveTop,
            window.innerWidth,
            window.innerHeight,
            Math.max(1, bubbleCountRef.current),
          )
          onSetDockPositionRef.current(snapped)
        }
      }

      dragSessionRef.current = null
      setDragVisual(null)
      setIsTrackingDrag(false)
    }

    const handlePointerUp = (event: PointerEvent) => finishDrag(event, false)
    const handlePointerCancel = (event: PointerEvent) => finishDrag(event, true)

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerCancel)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerCancel)
    }
  }, [isTrackingDrag])

  if (typeof document === 'undefined' || bubbleConversations.length === 0 || hasActiveCall) {
    return null
  }

  const metrics = getBubbleMetrics(viewport.width)
  const dockLeftPx =
    dockPosition.edge === 'left'
      ? metrics.edgePadding
      : Math.max(metrics.edgePadding, viewport.width - metrics.edgePadding - metrics.bubbleSize)

  const liveDockStyle: CSSProperties =
    dragVisual && dragVisual.hasMoved
      ? {
          left: `${dragVisual.left}px`,
          top: `${dragVisual.top}px`,
        }
      : {
          left: `${dockLeftPx}px`,
          top: `${dockPosition.top}px`,
        }

  const isMobileViewport = viewport.width <= 640
  const popupStyle: CSSProperties = isMobileViewport
    ? {
        left: '12px',
        right: '12px',
        bottom: `calc(${metrics.bottomClearance}px + env(safe-area-inset-bottom, 0px))`,
      }
    : (() => {
        const popupWidth = 340
        const popupHeight = Math.min(448, Math.max(320, viewport.height - 48))
        const preferredTop = Math.min(
          Math.max(16, dockPosition.top - 120),
          Math.max(16, viewport.height - metrics.bottomClearance - popupHeight),
        )
        const horizontalGap = metrics.edgePadding + metrics.bubbleSize + 12
        return dockPosition.edge === 'left'
          ? {
              left: `${Math.min(horizontalGap, Math.max(16, viewport.width - popupWidth - 16))}px`,
              top: `${Math.round(preferredTop)}px`,
            }
          : {
              right: `${Math.min(horizontalGap, Math.max(16, viewport.width - popupWidth - 16))}px`,
              top: `${Math.round(preferredTop)}px`,
            }
      })()

  return createPortal(
    <div
      className="fch-root"
      aria-live="polite"
      onDragStartCapture={handlePreventAssetDragStart}
    >
      {dragVisual?.hasMoved ? (
        <div
          className={`fch-dismiss-dropzone ${dragVisual.isOverDismissZone ? 'is-hovered' : ''}`}
          style={{ bottom: `calc(${metrics.bottomClearance - 2}px + env(safe-area-inset-bottom, 0px))` }}
        >
          <span className="fch-dismiss-dropzone-circle">
            <X size={20} />
          </span>
          <span className="fch-dismiss-dropzone-label">
            {t('dropToCloseBubble', { defaultValue: 'Thả để đóng' })}
          </span>
        </div>
      ) : null}

      <div
        className={`fch-dock ${dragVisual?.hasMoved ? 'is-dragging' : ''} is-edge-${dockPosition.edge}`}
        style={liveDockStyle}
        role="region"
        aria-label={t('floatingChatHeadsRegionLabel', { defaultValue: 'Bong bóng hội thoại' })}
      >
        {bubbleConversations.map((conv) => {
          const unreadCount = conv.unread ?? (conv.markedUnread ? 1 : 0)
          const isActive = activeBubbleConversation?.id === conv.id
          const isGroup = conv.type === 'group'

          return (
            <div key={conv.id} className="fch-bubble-item">
              <button
                type="button"
                draggable={false}
                className={`fch-bubble-btn ${isActive ? 'is-active' : ''} ${
                  unreadCount > 0 ? 'has-unread' : ''
                }`}
                onDragStart={handlePreventAssetDragStart}
                onPointerDown={(event) => {
                  if (event.pointerType === 'mouse' && event.button !== 0) return
                  event.preventDefault()
                  try {
                    event.currentTarget.setPointerCapture?.(event.pointerId)
                  } catch {
                    // Ignore capture errors on synthetic pointer events
                  }
                  dragSessionRef.current = {
                    pointerId: event.pointerId,
                    captureTarget: event.currentTarget,
                    conversationId: conv.id,
                    startX: event.clientX,
                    startY: event.clientY,
                    originLeft: dockLeftPx,
                    originTop: dockPosition.top,
                    liveLeft: dockLeftPx,
                    liveTop: dockPosition.top,
                    hasMoved: false,
                    isOverDismissZone: false,
                  }
                  setIsTrackingDrag(true)
                }}
                onClick={() => {
                  if (suppressNextClickRef.current) return
                  onToggleBubble(conv.id)
                }}
                title={conv.name}
                aria-label={
                  unreadCount > 0
                    ? `${conv.name} (${unreadCount})`
                    : conv.name
                }
                aria-expanded={isActive}
              >
                <span className="fch-bubble-avatar">
                  <AvatarFallback name={conv.name} src={conv.avatar} />
                </span>
                {!isGroup && !conv.restricted && conv.presence === 'online' ? (
                  <span className="fch-bubble-presence is-online" aria-hidden="true" />
                ) : null}
                {conv.type === 'secret' ? (
                  <span className="fch-bubble-secret-badge" aria-hidden="true">
                    <Lock size={9} />
                  </span>
                ) : null}
                {unreadCount > 0 ? (
                  <span className="fch-bubble-unread">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                ) : null}
              </button>

              <button
                type="button"
                className="fch-bubble-close-btn"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation()
                  onCloseBubble(conv.id)
                }}
                aria-label={t('closeChatBubbleBtn', { defaultValue: 'Đóng bong bóng chat' })}
                title={t('closeChatBubbleBtn', { defaultValue: 'Đóng bong bóng chat' })}
              >
                <X size={11} />
              </button>
            </div>
          )
        })}

        {bubbleConversations.length > 1 ? (
          <button
            type="button"
            className="fch-dock-clear-btn"
            onClick={onCloseAllBubbles}
            title={t('closeAllBubblesBtn', { defaultValue: 'Đóng tất cả bong bóng' })}
            aria-label={t('closeAllBubblesBtn', { defaultValue: 'Đóng tất cả bong bóng' })}
          >
            <X size={13} />
          </button>
        ) : null}
      </div>

      {activeBubbleConversation ? (
        <MiniChatPopup
          conversation={activeBubbleConversation}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          currentUserAvatar={currentUserAvatar}
          messages={messagesByConversation[activeBubbleConversation.id] ?? []}
          members={membersByConversation[activeBubbleConversation.id] ?? []}
          typingUsers={typingUsersByConversation[activeBubbleConversation.id] ?? []}
          isVaultUnlocked={isVaultUnlocked}
          isSending={isSending}
          dockStyle={popupStyle}
          onSendMessage={onSendMessage}
          onExpandConversation={onExpandConversation}
          onMinimize={onMinimizePopup}
          onCloseBubble={onCloseBubble}
          onMarkRead={onMarkRead}
        />
      ) : null}
    </div>,
    document.body,
  )
}
