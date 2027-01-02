import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { EyeOff, RotateCcw, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Message } from '../../types'
import { useFocusTrap } from '../../hooks/ui/useFocusTrap'
import { canRecallMessageForEveryone } from '../../utils/messageRecall'

const EXIT_ANIMATION_MS = 160

export type MessageRemoveModalProps = {
  message: Message | null
  busyMessageId?: string
  onClose: () => void
  onRecallForEveryone: (message: Message) => void
  onRemoveForYou: (message: Message) => void
}

export function MessageRemoveModal({
  message,
  busyMessageId = '',
  onClose,
  onRecallForEveryone,
  onRemoveForYou,
}: MessageRemoveModalProps) {
  const { t } = useTranslation('panels')
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const isOpen = Boolean(message)

  const [renderedMessage, setRenderedMessage] = useState<Message | null>(message)
  const [isClosing, setIsClosing] = useState(false)

  useEffect(() => {
    if (message) {
      setRenderedMessage(message)
      setIsClosing(false)
      return
    }
    if (!renderedMessage) return
    setIsClosing(true)
    const timer = window.setTimeout(() => {
      setRenderedMessage(null)
      setIsClosing(false)
    }, EXIT_ANIMATION_MS)
    return () => window.clearTimeout(timer)
  }, [message, renderedMessage])

  const isBusy = Boolean(renderedMessage && busyMessageId === renderedMessage.id)

  useFocusTrap(dialogRef, Boolean(isOpen && renderedMessage), {
    onEscape: () => {
      if (!isBusy) onClose()
    },
  })

  if (!renderedMessage) return null

  const canRecall = canRecallMessageForEveryone(renderedMessage)

  const handleSelectRecall = () => {
    if (!canRecall || isBusy) return
    const target = renderedMessage
    onClose()
    onRecallForEveryone(target)
  }

  const handleSelectRemoveForYou = () => {
    if (isBusy) return
    const target = renderedMessage
    onClose()
    onRemoveForYou(target)
  }

  return createPortal(
    <div
      className={`message-remove-backdrop ${isClosing ? 'is-closing' : ''}`}
      role="presentation"
      onClick={() => {
        if (!isBusy) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className={`message-remove-modal ${isClosing ? 'is-closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="message-remove-drag-handle" aria-hidden="true" />
        <header className="message-remove-header">
          <h3 id={titleId} className="message-remove-title">
            {canRecall
              ? t('removeMsgModalTitle', { defaultValue: 'Bạn muốn gỡ tin nhắn này ở phía ai?' })
              : t('removeMsgModalTitleSelfOnly', { defaultValue: 'Gỡ tin nhắn ở phía bạn?' })}
          </h3>
          <button
            type="button"
            className="message-remove-close"
            data-modal-close="true"
            onClick={onClose}
            disabled={isBusy}
            aria-label={t('closeBtn', { defaultValue: 'Đóng' })}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="message-remove-options" role="group" aria-labelledby={titleId}>
          {canRecall ? (
            <button
              type="button"
              className="message-remove-option is-recall"
              data-modal-confirm="true"
              onClick={handleSelectRecall}
              disabled={isBusy}
            >
              <span className="message-remove-option-icon is-danger" aria-hidden="true">
                <RotateCcw size={18} />
              </span>
              <span className="message-remove-option-copy">
                <strong>{t('recallForEveryoneTitle', { defaultValue: 'Thu hồi với mọi người' })}</strong>
                <small>
                  {t('recallForEveryoneDesc', {
                    defaultValue:
                      'Tin nhắn này sẽ bị thu hồi với tất cả mọi người trong đoạn chat. Mọi người có thể thấy bạn đã thu hồi một tin nhắn.',
                  })}
                </small>
              </span>
            </button>
          ) : null}

          <button
            type="button"
            className="message-remove-option is-self"
            data-modal-confirm={!canRecall ? 'true' : undefined}
            onClick={handleSelectRemoveForYou}
            disabled={isBusy}
          >
            <span className="message-remove-option-icon" aria-hidden="true">
              <EyeOff size={18} />
            </span>
            <span className="message-remove-option-copy">
              <strong>{t('removeForYouTitle', { defaultValue: 'Gỡ ở phía bạn' })}</strong>
              <small>
                {t('removeForYouDesc', {
                  defaultValue:
                    'Tin nhắn này sẽ bị gỡ khỏi thiết bị của bạn, nhưng các thành viên khác trong đoạn chat vẫn có thể nhìn thấy.',
                })}
              </small>
            </span>
          </button>
        </div>

        <footer className="message-remove-footer">
          <button
            type="button"
            className="message-remove-cancel"
            onClick={onClose}
            disabled={isBusy}
          >
            {t('cancelBtn', { defaultValue: 'Hủy' })}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
