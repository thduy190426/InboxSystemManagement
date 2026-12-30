import { createContext, useContext } from 'react'
import type { FormEvent, ChangeEvent } from 'react'
import type { Conversation, Message, MessageReply } from '../../types'
import type { ComputedMessageReceipts } from '../../utils/messageReceipts'

export type MessageActionContextType = {
  startReplying: (message: Message) => void
  startForwarding: (message: Message) => void
  handleDeleteForMe: (message: Message) => void
  handleRecall: (message: Message) => void
  onRequestRemoveMessage: (message: Message) => void
  handleReport: (message: Message) => void
  handleTogglePin: (messageId: string) => void
  onRetryMessage: (message: Message) => void
  onDiscardFailedMessage?: (messageId: string) => void
  handleToggleReaction: (messageId: string, emoji: string) => void
  startEditing: (message: Message) => void
  cancelEditing: () => void
  setEditingText: (text: string) => void
  handleEditSubmit: (event: FormEvent<HTMLFormElement>, message: Message) => void
  onVotePoll: ((messageId: string, optionIds: string[]) => void | Promise<void>) | undefined
  onClosePoll?: (messageId: string) => void | Promise<void>
  onToggleSelectMessage?: (messageId: string) => void
  onStartMultiSelect?: (messageId: string) => void
  onOpenReactionDetails?: (message: Message) => void
  onOpenComments?: (message: Message) => void
  onResetE2eeSession?: (peerNumericId?: string | number) => Promise<void> | void
}

export type ChatStateContextType = {
  activeConversation: Conversation
  currentUserId: string | undefined
  members: any[]
  searchMatches: any[]
  activeSearchMessageId: string
  focusedMessageId: string
  editingMessageId: string
  busyMessageId: string
  editingText: string
  openActionMenuId: string
  openReactionPickerId: string
  showReadReceipts?: boolean
  unreadAnchorMessageId?: string
  isMultiSelectMode?: boolean
  selectedMessageIds?: Set<string>
  canManageGroup?: boolean
  systemGroupCountById?: Record<string, number>
  activeCommentMessageId?: string
  receiptState?: ComputedMessageReceipts
}

export type ChatUIContextType = {
  getDateDividerLabel: (message: Message, previousMessage?: Message) => string | null
  isSameMessageGroup: (message: Message, previousMessage?: Message) => boolean
  messageRefs: React.MutableRefObject<Record<string, HTMLDivElement | null>>
  renderCallMessage: (message: Message) => React.ReactNode
  renderHighlightedText: (message: Message) => React.ReactNode
  shouldRenderMessageText: (message: Message) => boolean
  renderReplyPreview: (message: MessageReply) => React.ReactNode
  getMessageStateLabel: (message: Message) => string
  formatMessageTime: (message: Message) => string
  renderAttachments: (message: Message) => React.ReactNode
  renderReactions: (message: Message) => React.ReactNode
  isSameLocalDay: (left: Date | null, right: Date | null) => boolean
  parseMessageDate: (message?: Message) => Date | null
  setOpenActionMenuId: React.Dispatch<React.SetStateAction<string>>
  setOpenReactionPickerId: React.Dispatch<React.SetStateAction<string>>
}

import type { LocationShareState } from './LocationShareBar'
import type { ComposerLinkPreviewState } from '../../hooks/chat/useComposerLinkPreview'

export type ChatInputContextType = {
  onSubmit: (e: FormEvent<HTMLFormElement>) => void
  replyingTo: Message | null
  getReplyAuthorLabel: (m: Message) => string
  getReplyText: (m: Message) => string
  onCancelReply: () => void
  isUploadingAttachment: boolean
  locationError: string
  isBlocked: boolean
  isSendRestrictedByGroup?: boolean
  mentionSuggestions: {
    id: string
    userId: number
    fullName: string
    handle?: string | null
    nickname?: string | null
    avatarUrl: string | null
  }[]
  insertMention: (handle: string) => void
  handleAttachmentChange: (e: ChangeEvent<HTMLInputElement>) => void
  addFilesToPendingAttachments?: (files: FileList | File[], mode?: 'any' | 'image' | 'file') => void | Promise<void>
  handleDraftChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void
  activeConversation: Conversation
  draft: string
  isComposerEmojiOpen: boolean
  setIsGifPickerOpen: React.Dispatch<React.SetStateAction<boolean>>
  setIsComposerEmojiOpen: React.Dispatch<React.SetStateAction<boolean>>
  handleSendComposerEmoji: (data: any, selectionStart?: number | null, selectionEnd?: number | null) => void
  isGifPickerOpen: boolean
  gifQuery: string
  setGifQuery: React.Dispatch<React.SetStateAction<string>>
  gifError: string
  isLoadingGifs: boolean
  gifResults: any[]
  handleSendGif: (gif: any) => void
  isSharingLocation: boolean
  locationState: LocationShareState
  handleShareLocation: () => void
  handleCancelLocationShare: () => void
  handleConfirmSendLocation: () => void
  setIsPollModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  onUploadAttachment: (file: File, options?: { caption?: string; viewOnce?: boolean; signal?: AbortSignal; onProgress?: (percent: number) => void }) => Promise<void> | void
  attachmentError?: string
  onSpawnReaction?: (emoji: string) => void
  onSendQuickEmoji?: (emoji: string) => void
  onSendSticker?: (url: string) => void
  composerLinkPreview?: ComposerLinkPreviewState
}

export const MessageActionContext = createContext<MessageActionContextType | null>(null)
export const ChatStateContext = createContext<ChatStateContextType | null>(null)
export const ChatUIContext = createContext<ChatUIContextType | null>(null)
export const ChatInputContext = createContext<ChatInputContextType | null>(null)

export function useChatInput() {
  const ctx = useContext(ChatInputContext)
  if (!ctx) throw new Error('useChatInput must be used within ChatInputContext.Provider')
  return ctx
}

export function useMessageActions() {
  const ctx = useContext(MessageActionContext)
  if (!ctx) throw new Error('useMessageActions must be used within MessageActionContext.Provider')
  return ctx
}

export function useChatState() {
  const ctx = useContext(ChatStateContext)
  if (!ctx) throw new Error('useChatState must be used within ChatStateContext.Provider')
  return ctx
}

export function useChatUI() {
  const ctx = useContext(ChatUIContext)
  if (!ctx) throw new Error('useChatUI must be used within ChatUIContext.Provider')
  return ctx
}
