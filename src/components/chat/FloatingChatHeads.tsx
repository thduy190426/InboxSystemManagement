import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Lock, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Conversation, ConversationMember, Message, TypingUser } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { MiniChatPopup } from './MiniChatPopup'
import {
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
  conversationId: string
  startX: number
  startY: number
  currentX: number
  currentY: number
  originLeft: number
  originTop: number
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
  const [dragState, setDragState] = useState<DragSession | null>(null)
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }))
  const suppressNextClickRef = useRef(false)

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

  const activeBubbleConversation = useMemo(
    () =>
      activeBubbleId
        ? bubbleConversations.find((conv) => conv.id === activeBubbleId) || null
        : null,
    [activeBubbleId, bubbleConversations],
  )

  useEffect(() => {
    if (!dragState) return

    const handlePointerMove = (event: PointerEvent) => {
      const dx = event.clientX - dragState.startX
      const dy = event.clientY - dragState.startY
      const distanceSq = dx * dx + dy * dy
      const hasMoved = dragState.hasMoved || distanceSq > 36
      const isOverDismissZone = hasMoved
        ? isWithinDismissDropZone(
            event.clientX,
            event.clientY,
            window.innerWidth,
            window.innerHeight,
          )
        : false

      setDragState((prev) =>
        prev
          ? {
              ...prev,
              currentX: event.clientX,
              currentY: event.clientY,
              hasMoved,
              isOverDismissZone,
            }
          : null,
      )
    }

    const handlePointerUp = (event: PointerEvent) => {
      if (dragState.hasMoved) {
        suppressNextClickRef.current = true
        window.setTimeout(() => {
          suppressNextClickRef.current = false
        }, 80)

        const { bubbleSize } = getBubbleMetrics(window.innerWidth)
        const nextTop = dragState.originTop + (event.clientY - dragState.startY)
        const nextLeft = dragState.originLeft + (event.clientX - dragState.startX)
        const dropOnDismiss = isWithinDismissDropZone(
          event.clientX,
          event.clientY,
          window.innerWidth,
          window.innerHeight,
        )

        if (dropOnDismiss) {
          onCloseBubble(dragState.conversationId)
        } else {
          const snapped = resolveDockFromDragEnd(
            nextLeft + bubbleSize / 2,
            nextTop,
            window.innerWidth,
            window.innerHeight,
            bubbleConversations.length,
          )
          onSetDockPosition(snapped)
        }
      }
      setDragState(null)
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerUp)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerUp)
    }
  }, [bubbleConversations.length, dragState, onCloseBubble, onSetDockPosition])

  if (typeof document === 'undefined' || bubbleConversations.length === 0 || hasActiveCall) {
    return null
  }

  const metrics = getBubbleMetrics(viewport.width)
  const dockLeftPx =
    dockPosition.edge === 'left'
      ? metrics.edgePadding
      : Math.max(metrics.edgePadding, viewport.width - metrics.edgePadding - metrics.bubbleSize)

  const liveDockStyle: CSSProperties =
    dragState && dragState.hasMoved
      ? {
          left: `${Math.round(dragState.originLeft + (dragState.currentX - dragState.startX))}px`,
          top: `${Math.round(dragState.originTop + (dragState.currentY - dragState.startY))}px`,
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
    <div className="fch-root" aria-live="polite">
      {dragState?.hasMoved ? (
        <div
          className={`fch-dismiss-dropzone ${dragState.isOverDismissZone ? 'is-hovered' : ''}`}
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
        className={`fch-dock ${dragState?.hasMoved ? 'is-dragging' : ''} is-edge-${dockPosition.edge}`}
        style={liveDockStyle}
        role="region"
        aria-label={t('floatingChatHeadsRegionLabel', { defaultValue: 'Bong bóng hội thoại' })}
      >
        {bubbleConversations.map((conv) => {
          const unreadCount = conv.unread ?? (conv.markedUnread ? 1 : 0)
          const isActive = activeBubbleConversation?.id === conv.id
          const isGroup = conv.type === 'group'
          const bubbleStyle: CSSProperties = conv.themeColor
            ? ({ '--bubble-accent': conv.themeColor } as CSSProperties)
            : {}

          return (
            <div key={conv.id} className="fch-bubble-item" style={bubbleStyle}>
              <button
                type="button"
                className={`fch-bubble-btn ${isActive ? 'is-active' : ''} ${
                  unreadCount > 0 ? 'has-unread' : ''
                }`}
                onPointerDown={(event) => {
                  if (event.button !== 0) return
                  setDragState({
                    conversationId: conv.id,
                    startX: event.clientX,
                    startY: event.clientY,
                    currentX: event.clientX,
                    currentY: event.clientY,
                    originLeft: dockLeftPx,
                    originTop: dockPosition.top,
                    hasMoved: false,
                    isOverDismissZone: false,
                  })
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
