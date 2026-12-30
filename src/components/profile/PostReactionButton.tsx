import { useEffect, useMemo, useRef, useState } from 'react'
import { ThumbsUp } from 'lucide-react'
import type { TFunction } from 'i18next'
import type { PostReaction, PostReactionType } from '../../types/timeline'
import { normalizePostReactionType } from '../../utils/postReactions'

export type PostReactionMeta = {
  type: PostReactionType
  emoji: string
  labelKey: string
  defaultLabel: string
  colorClass: string
}

export const POST_REACTION_OPTIONS: PostReactionMeta[] = [
  { type: 'like', emoji: '👍', labelKey: 'reactions.like', defaultLabel: 'Thích', colorClass: 'is-like' },
  { type: 'love', emoji: '❤️', labelKey: 'reactions.love', defaultLabel: 'Yêu thích', colorClass: 'is-love' },
  { type: 'haha', emoji: '😆', labelKey: 'reactions.haha', defaultLabel: 'Haha', colorClass: 'is-haha' },
  { type: 'wow', emoji: '😮', labelKey: 'reactions.wow', defaultLabel: 'Wow', colorClass: 'is-wow' },
  { type: 'sad', emoji: '😢', labelKey: 'reactions.sad', defaultLabel: 'Buồn', colorClass: 'is-sad' },
  { type: 'angry', emoji: '😠', labelKey: 'reactions.angry', defaultLabel: 'Phẫn nộ', colorClass: 'is-angry' },
]

export const POST_REACTION_META_MAP = new Map<PostReactionType, PostReactionMeta>(
  POST_REACTION_OPTIONS.map((item) => [item.type, item]),
)

type PostReactionButtonProps = {
  postId: string
  reactions: PostReaction[]
  totalCount: number
  currentUserId?: string | number | null
  onToggleReaction: (postId: string, type: PostReactionType) => Promise<void>
  t: TFunction<'profile'>
}

export function PostReactionButton({
  postId,
  reactions,
  totalCount,
  currentUserId,
  onToggleReaction,
  t,
}: PostReactionButtonProps) {
  const [isOpen, setIsOpen] = useState(false)
  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const longPressTimerRef = useRef<number | null>(null)
  const didLongPressRef = useRef(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  const myReaction = useMemo(() => {
    if (currentUserId === undefined || currentUserId === null) return null
    return reactions.find((r) => String(r.userId) === String(currentUserId)) ?? null
  }, [reactions, currentUserId])

  const myType = myReaction ? normalizePostReactionType(myReaction.type) : null
  const myMeta = myType ? POST_REACTION_META_MAP.get(myType) ?? POST_REACTION_OPTIONS[0] : null

  const clearTimers = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }

  useEffect(() => clearTimers, [])

  useEffect(() => {
    if (!isOpen) return
    const handleOutside = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
    }
    document.addEventListener('pointerdown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('pointerdown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [isOpen])

  const scheduleOpen = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (isOpen || openTimerRef.current !== null) return
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null
      setIsOpen(true)
    }, 180)
  }

  const scheduleClose = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setIsOpen(false)
    }, 240)
  }

  const handleSelectReaction = (type: PostReactionType) => {
    clearTimers()
    setIsOpen(false)
    void onToggleReaction(postId, type)
  }

  const handleTouchStart = () => {
    didLongPressRef.current = false
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
    }
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null
      didLongPressRef.current = true
      setIsOpen(true)
    }, 400)
  }

  const handleTouchEnd = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }

  return (
    <div
      ref={wrapRef}
      className="post-reaction-wrap"
      onMouseEnter={scheduleOpen}
      onMouseLeave={scheduleClose}
    >
      <div
        className={`post-reaction-tray${isOpen ? ' is-open' : ''}`}
        role="toolbar"
        aria-label={t('reactions.pickerLabel', { defaultValue: 'Chọn cảm xúc' })}
        aria-hidden={!isOpen}
        onMouseEnter={scheduleOpen}
        onMouseLeave={scheduleClose}
      >
        {POST_REACTION_OPTIONS.map((option, idx) => {
          const label = t(option.labelKey, { defaultValue: option.defaultLabel })
          const isSelected = myReaction?.type === option.type
          return (
            <button
              key={option.type}
              type="button"
              className={`post-reaction-emoji-btn${isSelected ? ' is-selected' : ''}`}
              style={{ transitionDelay: isOpen ? `${idx * 22}ms` : '0ms' }}
              title={label}
              aria-label={label}
              aria-pressed={isSelected}
              onClick={(event) => {
                event.stopPropagation()
                handleSelectReaction(option.type)
              }}
            >
              <span className="post-reaction-emoji" aria-hidden="true">
                {option.emoji}
              </span>
              <span className="post-reaction-tooltip" aria-hidden="true">
                {label}
              </span>
            </button>
          )
        })}
      </div>

      <button
        type="button"
        className={`post-action-btn post-reaction-trigger${myMeta ? ` is-reacted ${myMeta.colorClass}` : ''}`}
        aria-label={
          myMeta
            ? `${t(myMeta.labelKey, { defaultValue: myMeta.defaultLabel })}${totalCount > 0 ? `, ${totalCount}` : ''}`
            : `${t('likeBtn', { defaultValue: 'Thích' })}${totalCount > 0 ? `, ${totalCount}` : ''}`
        }
        aria-pressed={Boolean(myMeta)}
        aria-expanded={isOpen}
        title={myMeta ? t(myMeta.labelKey, { defaultValue: myMeta.defaultLabel }) : t('likeBtn', { defaultValue: 'Thích' })}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onClick={() => {
          if (didLongPressRef.current) {
            didLongPressRef.current = false
            return
          }
          clearTimers()
          setIsOpen(false)
          void onToggleReaction(postId, myType ?? 'like')
        }}
      >
        {myMeta ? (
          <span className="post-reaction-active-emoji" aria-hidden="true">
            {myMeta.emoji}
          </span>
        ) : (
          <ThumbsUp size={19} strokeWidth={1.75} aria-hidden="true" />
        )}
        {totalCount > 0 && <span className="post-action-count">{totalCount}</span>}
      </button>
    </div>
  )
}
