import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Conversation, Message, MessageAttachment, MessagePoll } from '../../types'
import type { MessageReportPayload } from '../../utils/messageReportValidation'
import { AvatarFallback } from '../ui/AvatarFallback'
import type { ConfirmDialogState } from '../ui/ConfirmDialog'

const CreatePollModal = lazy(() => import('../panels/CreatePollModal').then((m) => ({ default: m.CreatePollModal })))
const GalleryViewer = lazy(() => import('../panels/GalleryViewer').then((m) => ({ default: m.GalleryViewer })))
const ForwardMessageModal = lazy(() => import('../panels/ForwardMessageModal').then((m) => ({ default: m.ForwardMessageModal })))
const PinnedMessagesDrawer = lazy(() => import('../panels/PinnedMessagesDrawer').then((m) => ({ default: m.PinnedMessagesDrawer })))
const ReportMessageModal = lazy(() => import('../panels/ReportMessageModal').then((m) => ({ default: m.ReportMessageModal })))
const MessageRemoveModal = lazy(() => import('../panels/MessageRemoveModal').then((m) => ({ default: m.MessageRemoveModal })))
const ConfirmDialog = lazy(() => import('../ui/ConfirmDialog').then((m) => ({ default: m.ConfirmDialog })))

export type ChatOverlaysProps = {
  forwardingMessage: Message | null
  forwardingCount?: number
  isForwardDialogClosing: boolean
  closeForwardDialog: () => void
  getReplyText: (message: Message) => string
  getReplyAuthorLabel: (message: Message) => string
  forwardQuery: string
  setForwardQuery: (query: string) => void
  forwardTargets: Conversation[]
  handleForward: (targetConversationId: string) => Promise<void>
  galleryImage: MessageAttachment | null
  allConversationImages: MessageAttachment[]
  setGalleryImage: (image: MessageAttachment | null) => void
  renderDownloadLink: (attachment: MessageAttachment) => ReactNode
  isPinnedModalOpen: boolean
  setIsPinnedModalOpen: (open: boolean) => void
  pinnedMessages: Message[]
  pinnedSearchQuery: string
  setPinnedSearchQuery: (query: string) => void
  handleTogglePin: (messageId: string) => Promise<void>
  canUnpin?: boolean
  onJumpToMessage: (messageId: string) => Promise<void> | void
  confirmDialog: ConfirmDialogState | null
  isConfirming: boolean
  setConfirmDialog: (dialog: ConfirmDialogState | null) => void
  handleConfirmDialog: () => void
  isPollModalOpen: boolean
  setIsPollModalOpen: (open: boolean) => void
  onSendPoll?: (poll: Omit<MessagePoll, 'id' | 'totalVotes' | 'isClosed'>) => Promise<void> | void
  reactionDetailsMessage: Message | null
  setReactionDetailsMessage: (message: Message | null) => void
  reportingMessage: Message | null
  setReportingMessage: (message: Message | null) => void
  handleSubmitReport: (messageId: string, payload: MessageReportPayload) => Promise<void>
  removingMessage: Message | null
  setRemovingMessage: (message: Message | null) => void
  busyMessageId?: string
  handleRecall: (message: Message) => void
  handleDeleteForMe: (message: Message) => void
}

export function ChatOverlays({
  forwardingMessage,
  forwardingCount = 1,
  isForwardDialogClosing,
  closeForwardDialog,
  getReplyText,
  getReplyAuthorLabel,
  forwardQuery,
  setForwardQuery,
  forwardTargets,
  handleForward,
  galleryImage,
  allConversationImages,
  setGalleryImage,
  renderDownloadLink,
  isPinnedModalOpen,
  setIsPinnedModalOpen,
  pinnedMessages,
  pinnedSearchQuery,
  setPinnedSearchQuery,
  handleTogglePin,
  canUnpin = true,
  onJumpToMessage,
  confirmDialog,
  isConfirming,
  setConfirmDialog,
  handleConfirmDialog,
  isPollModalOpen,
  setIsPollModalOpen,
  onSendPoll,
  reactionDetailsMessage,
  setReactionDetailsMessage,
  reportingMessage,
  setReportingMessage,
  handleSubmitReport,
  removingMessage,
  setRemovingMessage,
  busyMessageId,
  handleRecall,
  handleDeleteForMe,
}: ChatOverlaysProps) {
  const { t } = useTranslation('panels')

  const [hasOpenedPinned, setHasOpenedPinned] = useState(isPinnedModalOpen)

  useEffect(() => {
    if (isPinnedModalOpen) {
      setHasOpenedPinned(true)
    }
  }, [isPinnedModalOpen])

  return (
    <>
      {forwardingMessage && (
        <Suspense fallback={null}>
          <ForwardMessageModal
            forwardingMessage={forwardingMessage}
            forwardingCount={forwardingCount}
            isForwardDialogClosing={isForwardDialogClosing}
            closeForwardDialog={closeForwardDialog}
            getReplyText={getReplyText}
            forwardQuery={forwardQuery}
            setForwardQuery={setForwardQuery}
            forwardTargets={forwardTargets}
            handleForward={handleForward}
          />
        </Suspense>
      )}
      {galleryImage && (
        <Suspense fallback={null}>
          <GalleryViewer
            galleryImage={galleryImage}
            images={allConversationImages}
            setGalleryImage={setGalleryImage}
            renderDownloadLink={renderDownloadLink}
          />
        </Suspense>
      )}
      {(hasOpenedPinned || isPinnedModalOpen) && (
        <Suspense fallback={null}>
          <PinnedMessagesDrawer
            isPinnedModalOpen={isPinnedModalOpen}
            setIsPinnedModalOpen={setIsPinnedModalOpen}
            pinnedMessages={pinnedMessages}
            pinnedSearchQuery={pinnedSearchQuery}
            setPinnedSearchQuery={setPinnedSearchQuery}
            getReplyText={getReplyText}
            getReplyAuthorLabel={getReplyAuthorLabel}
            handleTogglePin={handleTogglePin}
            canUnpin={canUnpin}
            onJumpToMessage={onJumpToMessage}
          />
        </Suspense>
      )}
      <Suspense fallback={null}>
        <ReportMessageModal
          message={reportingMessage}
          messagePreview={reportingMessage ? getReplyText(reportingMessage) : ''}
          senderLabel={reportingMessage ? getReplyAuthorLabel(reportingMessage) : ''}
          onClose={() => setReportingMessage(null)}
          onSubmit={handleSubmitReport}
        />
      </Suspense>
      <Suspense fallback={null}>
        <MessageRemoveModal
          message={removingMessage}
          busyMessageId={busyMessageId}
          onClose={() => setRemovingMessage(null)}
          onRecallForEveryone={handleRecall}
          onRemoveForYou={handleDeleteForMe}
        />
      </Suspense>
      <ConfirmDialog
        dialog={confirmDialog}
        isWorking={isConfirming}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={handleConfirmDialog}
      />
      {isPollModalOpen && (
        <Suspense fallback={null}>
          <CreatePollModal
            onClose={() => setIsPollModalOpen(false)}
            onSubmit={(pollData) => {
              setIsPollModalOpen(false)
              if (onSendPoll) {
                void onSendPoll(pollData)
              }
            }}
          />
        </Suspense>
      )}
      {reactionDetailsMessage && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setReactionDetailsMessage(null)}
          style={{ zIndex: 120 }}
        >
          <div
            className="reaction-details-modal"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="reaction-details-header">
              <strong>{t('reactionsModalTitle', { defaultValue: 'Cảm xúc tin nhắn' })}</strong>
              <button
                type="button"
                className="icon-button"
                data-modal-close="true"
                aria-label={t('closeBtn', { defaultValue: 'Đóng' })}
                onClick={() => setReactionDetailsMessage(null)}
              >
                <X size={18} />
              </button>
            </header>
            <div className="reaction-details-list">
              {(reactionDetailsMessage.reactions || []).map((reaction) => (
                <div key={reaction.emoji} className="reaction-details-group">
                  <div className="reaction-details-emoji-row">
                    <span>{reaction.emoji}</span>
                    <strong>{reaction.count}</strong>
                  </div>
                  {(reaction.reactors || []).map((reactor) => (
                    <div key={`${reaction.emoji}-${reactor.id}`} className="reaction-details-user">
                      <AvatarFallback name={reactor.fullName} src={reactor.avatarUrl} />
                      <span>{reactor.fullName}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
