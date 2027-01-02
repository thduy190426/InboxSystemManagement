import '../../styles/core/post-composer-redesign.css'
import '../../styles/core/post-comments-threaded.css'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { TFunction } from 'i18next'
import { MessageCircle, X } from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import type { TimelinePost } from '../../types/timeline'
import type { ConfirmDialogState } from '../ui/ConfirmDialog'
import { PostCommentsSection } from './PostCommentsSection'
import { isImeComposingEvent, isTopmostActiveModal } from '../../utils/modalKeyboard'

type PostCommentsModalProps = {
  isOpen: boolean
  post: TimelinePost
  currentUser: AuthUser | null
  locale: string
  liveCommentsCount: number
  focusComposerSignal: number
  isNestedModalOpen: boolean
  formatRelativeTime: (dateStr: string) => string
  onClose: () => void
  onTotalCountChange: (totalCount: number) => void
  setConfirmDialog: (dialog: ConfirmDialogState | null) => void
  renderPostContent: () => ReactNode
  t: TFunction<'profile'>
}

const EXIT_DURATION_MS = 200

export function PostCommentsModal({
  isOpen,
  post,
  currentUser,
  locale,
  liveCommentsCount,
  focusComposerSignal,
  isNestedModalOpen,
  formatRelativeTime,
  onClose,
  onTotalCountChange,
  setConfirmDialog,
  renderPostContent,
  t,
}: PostCommentsModalProps) {
  const [shouldRender, setShouldRender] = useState(isOpen)
  const [isExiting, setIsExiting] = useState(false)
  const dialogRef = useRef<HTMLElement | null>(null)
  const pressedOutsideRef = useRef(false)

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true)
      setIsExiting(false)
      return undefined
    }
    if (shouldRender) {
      setIsExiting(true)
      const timer = window.setTimeout(() => {
        setShouldRender(false)
        setIsExiting(false)
      }, EXIT_DURATION_MS)
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [isOpen, shouldRender])

  useEffect(() => {
    if (!shouldRender || isExiting) return undefined
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || isImeComposingEvent(event) || isNestedModalOpen) return
      if (!isTopmostActiveModal(dialogRef.current)) return
      event.preventDefault()
      onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [shouldRender, isExiting, isNestedModalOpen, onClose])

  if (!shouldRender || typeof document === 'undefined') return null

  const titleId = `post-comments-modal-title-${post.id}`
  const subtitleText =
    liveCommentsCount > 0
      ? t('postComments.countLabel', {
          count: liveCommentsCount,
          defaultValue: `${liveCommentsCount} bình luận`,
        })
      : formatRelativeTime(post.createdAt)

  return createPortal(
    <div
      className={`forward-dialog-backdrop share-post-backdrop post-composer-backdrop post-comments-backdrop${isExiting ? ' is-exiting' : ''}`}
      onPointerDown={(event) => {
        pressedOutsideRef.current = event.target === event.currentTarget
      }}
      onPointerUp={(event) => {
        const shouldClose = pressedOutsideRef.current && event.target === event.currentTarget
        pressedOutsideRef.current = false
        if (shouldClose) onClose()
      }}
      role="presentation"
    >
      <section
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-modal="true"
        className="forward-dialog edit-post-dialog post-composer-dialog post-comments-dialog"
        role="dialog"
      >
        <header className="edit-post-dialog__header post-composer-dialog__header post-comments-dialog__header">
          <div className="edit-post-dialog__title-group post-composer-dialog__title-group">
            <span aria-hidden="true" className="edit-post-dialog__icon post-composer-dialog__icon">
              <MessageCircle size={18} />
            </span>
            <div className="post-composer-dialog__heading-copy">
              <h2 className="post-composer-dialog__title" id={titleId}>
                {t('postModalTitle', {
                  name: post.authorName,
                  defaultValue: `Bài viết của ${post.authorName}`,
                })}
              </h2>
              <span className="post-composer-dialog__subtitle">{subtitleText}</span>
            </div>
          </div>
          <button
            aria-label={t('postModalCloseAria', { defaultValue: 'Đóng hộp thoại bình luận' })}
            className="post-composer-dialog__close"
            data-modal-close="true"
            onClick={onClose}
            type="button"
          >
            <X size={18} />
          </button>
        </header>

        <div className="post-comments-dialog__body">
          <div className="post-comments-dialog__post">{renderPostContent()}</div>
          <PostCommentsSection
            currentUser={currentUser}
            focusComposerSignal={focusComposerSignal}
            initialTotalCount={liveCommentsCount}
            locale={locale}
            onTotalCountChange={onTotalCountChange}
            postAuthorId={String(post.userId)}
            postId={post.id}
            setConfirmDialog={setConfirmDialog}
            t={t}
            variant="modal"
          />
        </div>
      </section>
    </div>,
    document.body,
  )
}
