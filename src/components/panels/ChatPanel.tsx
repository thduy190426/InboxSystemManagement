import type { FormEvent } from 'react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronRight,
  List,
  MessageSquare,
  Pin,
  SendHorizontal,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react'
import type { Conversation, Message, TypingUser } from '../../types'
import type { MessageSearchFilters, MessageSearchResponse } from '../../services/api/chatApi'
import { type GifSearchResult } from '../../services/api/gifApi'
const AttachmentPreviewOverlay = lazy(() => import('./AttachmentPreviewOverlay').then((m) => ({ default: m.AttachmentPreviewOverlay })))
import { MessageInput } from './MessageInput'
import { LikeIcon, isDefaultLikeEmoji } from '../ui/LikeIcon'
import { ChatStateContext, MessageActionContext, ChatUIContext, ChatInputContext } from './ChatContexts'
import { MessageItem } from './MessageItem'
import { ChatHeader } from '../chat/ChatHeader'
import { ChatOverlays } from '../chat/ChatOverlays'
import type { MessageReportPayload } from '../../utils/messageReportValidation'
import { THREAD_VIRTUOSO_COMPONENTS, type ThreadVirtuosoContext } from '../chat/ThreadVirtuosoSlots'
import { useHasOpenChatDropdown } from '../../hooks/chat/useChatDropdownScrollLock'
import { computeGroupMemberCounts } from '../../utils/groupPresence'
import { computeMessageReceipts } from '../../utils/messageReceipts'
import { handlePreventAssetDragStart } from '../../utils/preventAssetDrag'
import { Virtuoso } from 'react-virtuoso'
import {
  formatMessageTime,
  isSameLocalDay,
  parseMessageDate,
} from '../../utils/messageDateFormatters'

export { isSameLocalDay, parseMessageDate }

export type ChatPanelProps = {
  activeConversation: Conversation
  busyMessageId?: string
  draft: string
  isBlocked?: boolean
  isDetailOpen?: boolean
  isSending?: boolean
  autoScrollRequest?: import('../../utils/chatAutoScroll').ChatAutoScrollRequest | null
  shouldAutoScrollToLatest?: boolean
  hasOlderMessages?: boolean
  isTyping?: boolean
  typingUsers?: TypingUser[]
  socketStatus?: 'connected' | 'reconnecting' | 'disconnected'
  unreadAnchorMessageId?: string
  canManageGroup?: boolean
  isLoadingOlderMessages?: boolean
  isUploadingAttachment?: boolean
  focusedMessageId?: string
  messages: Message[]
  pinnedMessages?: Message[]
  conversations: Conversation[]
  members?: {
    id: string
    userId: number
    fullName: string
    handle?: string | null
    nickname?: string | null
    avatarUrl: string | null
    role?: string
  }[]
  replyingTo?: Message | null
  onCancelReply: () => void
  onDeleteMessage: (
    messageId: string,
    options?: { skipBusyGuard?: boolean; skipRefresh?: boolean },
  ) => Promise<void> | void
  onRecallMessage: (messageId: string) => Promise<void> | void
  onDraftChange: (draft: string) => void
  onEditMessage: (messageId: string, text: string) => Promise<void> | void
  onForwardMessage: (
    messageId: string,
    targetConversationId: string,
    options?: { skipBusyGuard?: boolean },
  ) => Promise<void> | void
  onReportMessage: (messageId: string, payload: MessageReportPayload) => Promise<void> | void
  onReplyMessage: (message: Message) => void
  onRemoveReaction: (messageId: string, emoji: string) => Promise<void> | void
  onRetryMessage: (message: Message) => Promise<void> | void
  onDiscardFailedMessage?: (messageId: string) => Promise<void> | void
  onSendGif: (gif: GifSearchResult) => Promise<void> | void
  onSendSticker?: (url: string) => Promise<void> | void
  composerLinkPreview?: import('../../hooks/chat/useComposerLinkPreview').ComposerLinkPreviewState
  onLoadOlderMessages: () => Promise<void> | void
  onSendQuickMessage: (text: string) => Promise<void> | void
  onAutoScrollComplete: () => void
  onToggleMessagePin: (messageId: string) => Promise<Message | undefined> | Promise<void> | void
  onToggleReaction: (messageId: string, emoji: string) => Promise<void> | void
  onUploadAttachment: (file: File, options?: { caption?: string; viewOnce?: boolean; signal?: AbortSignal; onProgress?: (percent: number) => void }) => Promise<void> | void
  onSearchMessages: (filters: MessageSearchFilters) => Promise<Message[] | MessageSearchResponse>
  onJumpToMessage: (messageId: string) => Promise<void> | void
  onToggleDetails: () => void
  onOpenContactProfile: () => void
  onOpenConversationList: () => void
  onStartCall: (type: 'audio' | 'video') => void
  hasActiveCall?: boolean
  activeConversationCall?: import('../../types').CallSession | null
  onJoinActiveCall?: () => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  showReadReceipts?: boolean
  currentUserId?: string
  hasCustomTheme?: boolean
  onSendPoll?: (poll: Omit<import('../../types').MessagePoll, 'id' | 'totalVotes' | 'isClosed'>) => Promise<void> | void
  onVotePoll?: (messageId: string, optionIds: string[]) => Promise<void> | void
  onClosePoll?: (messageId: string) => Promise<void> | void
  onMarkAttachmentViewedOnce?: (messageId: string) => Promise<string | null>
  onAcceptMessageRequest?: (conversationId: string) => Promise<void> | void
  onDeclineMessageRequest?: (conversationId: string) => Promise<void> | void
  onAtBottomChange?: (atBottom: boolean) => void
  onOpenMemberProfile?: (mention: { id: string; fullName: string; handle?: string | null; avatarUrl?: string | null }) => void
  onResetE2eeSession?: (peerNumericId?: string | number) => Promise<void> | void
  onOpenChatBubble?: (conversationId: string) => void
  activeCommentMessageId?: string
  onOpenComments?: (message: Message) => void
}


import { useChatPanelController } from '../../hooks/chat/useChatPanelController'

export function ChatPanel(props: ChatPanelProps) {
  const {
    addFilesToPendingAttachments,
    allConversationImages,
    clearPendingAttachments,
    dragDepthRef,
    firstItemIndex,
    isDraggingFiles,
    setIsDraggingFiles,
    isMultiSelectMode,
    setIsMultiSelectMode,
    selectedMessageIds,
    setSelectedMessageIds,
    reactionDetailsMessage,
    setReactionDetailsMessage,
    reportingMessage,
    setReportingMessage,
    handleSubmitReport,
    removingMessage,
    setRemovingMessage,
    openRemoveMessageModal,
    activeSearchIndex,
    activeSearchMessageId,
    attachmentError,
    cancelEditing,
    closeForwardDialog,
    confirmDialog,
    collapsedToLeaderId,
    displayMessages,
    systemGroupCountById,
    editingMessageId,
    editingText,
    floatingReactions,
    forwardQuery,
    forwardTargets,
    forwardingMessage,
    forwardingMessages,
    performBulkDeleteForMe,
    galleryImage,
    getDateDividerLabel,
    getMessageStateLabel,
    getReplyAuthorLabel,
    getReplyText,
    gifError,
    gifQuery,
    gifResults,
    handleAttachmentChange,
    handleConfirmDialog,
    handleDeleteForMe,
    handleDraftChange,
    handleEditSubmit,
    handleForward,
    handleRecall,
    handleRemovePendingAttachment,
    handleReport,
    handleSendComposerEmoji,
    handleSendGif,
    handleSendPendingAttachments,
    handleSendQuickEmoji,
    handleShareLocation,
    handleCancelLocationShare,
    handleConfirmSendLocation,
    handleSpawnReaction,
    handleTogglePin,
    handleToggleReaction,
    handleUpdatePendingAttachment,
    hasSearchFilters,
    hasPendingSearch,
    hasCompletedSearch,
    insertMention,
    isComposerEmojiOpen,
    isConfirming,
    isForwardDialogClosing,
    isGifPickerOpen,
    isLoadingGifs,
    isPinnedModalOpen,
    isPollModalOpen,
    isSameMessageGroup,
    isSearchFilterOpen,
    isSearchingMessages,
    isSharingLocation,
    locationError,
    locationState,
    mentionSuggestions,
    messageRefs,
    messageSearch,
    moveSearchResult,
    openActionMenuId,
    openReactionPickerId,
    pendingAttachments,
    pinnedSearchQuery,
    renderAttachments,
    renderCallMessage,
    renderDownloadLink,
    renderHighlightedText,
    renderReactions,
    renderReplyPreview,
    resetSearchState,
    runAdvancedSearch,
    searchDateFrom,
    searchDateTo,
    searchMatches,
    searchSenderId,
    searchTotal,
    searchType,
    setConfirmDialog,
    setEditingText,
    setForwardQuery,
    setGalleryImage,
    setGifQuery,
    handleAtBottomStateChange,
    setIsComposerEmojiOpen,
    setIsGifPickerOpen,
    setIsPinnedModalOpen,
    setIsPollModalOpen,
    setIsSearchFilterOpen,
    setMessageSearch,
    setOpenActionMenuId,
    setOpenReactionPickerId,
    setPinnedSearchQuery,
    setSearchDateFrom,
    setSearchDateTo,
    setSearchSenderId,
    setSearchType,
    shouldRenderMessageText,
    startEditing,
    startForwarding,
    startReplying,
    i18n,
    t,
    virtuosoRef,
    handleVirtuosoScrollerRef
  } = useChatPanelController(props)

  const hasOpenDropdown = useHasOpenChatDropdown()
  const {
    activeConversation, busyMessageId, draft, isBlocked, isDetailOpen, hasOlderMessages, isTyping, typingUsers = [], socketStatus = 'connected', unreadAnchorMessageId = '', canManageGroup = false, isLoadingOlderMessages, isUploadingAttachment, focusedMessageId, pinnedMessages, members, replyingTo, onCancelReply, onRetryMessage, onDiscardFailedMessage, onLoadOlderMessages, onUploadAttachment, onJumpToMessage, onToggleDetails, onOpenContactProfile, onOpenConversationList, onStartCall, hasActiveCall = false, activeConversationCall = null, onJoinActiveCall, onSubmit, currentUserId, onSendPoll, onVotePoll, onClosePoll, onAcceptMessageRequest, onDeclineMessageRequest, onSendSticker, composerLinkPreview, onResetE2eeSession, showReadReceipts = true
  } = props
  const [isBrowserOffline, setIsBrowserOffline] = useState(
    () => typeof navigator !== 'undefined' && !navigator.onLine,
  )
  useEffect(() => {
    const handleOffline = () => setIsBrowserOffline(true)
    const handleOnline = () => setIsBrowserOffline(false)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)
    return () => {
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
    }
  }, [])

  const [activePinnedIndex, setActivePinnedIndex] = useState(0)
  useEffect(() => {
    setActivePinnedIndex(0)
  }, [activeConversation.id])

  const lastPendingAttachmentsRef = useRef(pendingAttachments)
  const skipNextPreviewExitRef = useRef(false)
  const [exitingPreviewAttachments, setExitingPreviewAttachments] = useState<typeof pendingAttachments | null>(null)
  const previewExitTimerRef = useRef<number | null>(null)

  useEffect(() => {
    if (pendingAttachments.length > 0) {
      if (previewExitTimerRef.current !== null) {
        window.clearTimeout(previewExitTimerRef.current)
        previewExitTimerRef.current = null
      }
      lastPendingAttachmentsRef.current = pendingAttachments
      setExitingPreviewAttachments(null)
      return
    }
    if (skipNextPreviewExitRef.current) {
      skipNextPreviewExitRef.current = false
      lastPendingAttachmentsRef.current = []
      setExitingPreviewAttachments(null)
      return
    }
    if (lastPendingAttachmentsRef.current.length === 0) return
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReducedMotion) {
      lastPendingAttachmentsRef.current = []
      setExitingPreviewAttachments(null)
      return
    }
    const snapshot = lastPendingAttachmentsRef.current
    lastPendingAttachmentsRef.current = []
    setExitingPreviewAttachments(snapshot)
    previewExitTimerRef.current = window.setTimeout(() => {
      previewExitTimerRef.current = null
      setExitingPreviewAttachments(null)
    }, 210)
  }, [pendingAttachments])

  useEffect(() => {
    return () => {
      if (previewExitTimerRef.current !== null) {
        window.clearTimeout(previewExitTimerRef.current)
        previewExitTimerRef.current = null
      }
    }
  }, [])

  const handleCloseAttachmentPreview = useCallback(() => {
    skipNextPreviewExitRef.current = true
    clearPendingAttachments()
  }, [clearPendingAttachments])

  const canInitiateCall =
    !isBlocked &&
    !activeConversation.restricted &&
    activeConversation.messageRequestStatus !== 'pending' &&
    socketStatus === 'connected' &&
    !isBrowserOffline &&
    !hasActiveCall

  const locale = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en') ? 'en-US' : 'vi-VN'
  const isGroup = activeConversation.type === 'group'
  const isSendRestrictedByGroup = isGroup && Boolean(activeConversation.onlyAdminsCanSend) && !canManageGroup
  const groupMembers = (members as any[]) || []
  const { total: totalMembersCount, online: onlineMembersCount } = computeGroupMemberCounts(
    groupMembers,
    activeConversation.memberCount,
  )

  const otherTypingUsers = useMemo(
    () =>
      typingUsers.filter(
        (u) => !currentUserId || String(u.userId) !== String(currentUserId),
      ),
    [typingUsers, currentUserId],
  )

  const typingLabel = useMemo(() => {
    if (otherTypingUsers.length === 0) {
      return t('typingIndicator', { name: activeConversation.name })
    }
    if (otherTypingUsers.length === 1) {
      return t('typingIndicator', { name: otherTypingUsers[0].userName })
    }
    if (otherTypingUsers.length === 2) {
      return `${otherTypingUsers[0].userName}, ${otherTypingUsers[1].userName} ${t('typingMultipleSuffix', { defaultValue: 'đang nhập' })}`
    }
    return `${otherTypingUsers[0].userName}, ${otherTypingUsers[1].userName} +${otherTypingUsers.length - 2} ${t('typingMultipleSuffix', { defaultValue: 'đang nhập' })}`
  }, [otherTypingUsers, activeConversation.name, t])

  const handleToggleSelectMessage = useCallback(
    (messageId: string) => {
      setSelectedMessageIds((prev) => {
        const next = new Set(prev)
        if (next.has(messageId)) {
          next.delete(messageId)
        } else {
          next.add(messageId)
        }
        if (next.size === 0) {
          setIsMultiSelectMode(false)
        }
        return next
      })
    },
    [setIsMultiSelectMode, setSelectedMessageIds],
  )

  const handleStartMultiSelect = useCallback(
    (messageId: string) => {
      setIsMultiSelectMode(true)
      setSelectedMessageIds(new Set([messageId]))
      setOpenActionMenuId('')
    },
    [setIsMultiSelectMode, setOpenActionMenuId, setSelectedMessageIds],
  )

  const handleBulkDeleteSelected = () => {
    const selectedOrdered = displayMessages.filter((m) => selectedMessageIds.has(m.id))
    if (selectedOrdered.length === 0) return
    setSelectedMessageIds(new Set())
    setIsMultiSelectMode(false)
    void performBulkDeleteForMe(selectedOrdered)
  }

  const handleBulkForwardSelected = () => {
    const selectedOrdered = displayMessages.filter((m) => selectedMessageIds.has(m.id))
    if (selectedOrdered.length > 0) {
      startForwarding(selectedOrdered)
    }
  }

  const resolvedUnreadAnchorId =
    unreadAnchorMessageId ? (collapsedToLeaderId[unreadAnchorMessageId] ?? unreadAnchorMessageId) : ''

  // Keep a referentially stable conversation slice for MessageItem so updating
  // lastMessage/lastTime when sending does not invalidate React.memo on every bubble.
  const stableMessageConversation = useMemo(
    () => activeConversation,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      activeConversation.id,
      activeConversation.type,
      activeConversation.name,
      activeConversation.avatar,
      activeConversation.presence,
      activeConversation.restricted,
      activeConversation.userRole,
      activeConversation.members,
    ],
  )

  const receiptState = useMemo(
    () =>
      computeMessageReceipts({
        messages: displayMessages,
        members: members as any,
        currentUserId,
        showReadReceipts,
        restricted: Boolean(activeConversation.restricted),
      }),
    [displayMessages, members, currentUserId, showReadReceipts, activeConversation.restricted],
  )

  const chatStateValue = useMemo(() => ({
    activeConversation: stableMessageConversation, currentUserId, members: members as any, searchMatches,
    activeSearchMessageId: activeSearchMessageId as string, focusedMessageId: focusedMessageId as string,
    editingMessageId: editingMessageId as string, busyMessageId: busyMessageId as string,
    editingText, openActionMenuId, openReactionPickerId, showReadReceipts,
    unreadAnchorMessageId: resolvedUnreadAnchorId, isMultiSelectMode, selectedMessageIds, canManageGroup,
    activeCommentMessageId: props.activeCommentMessageId || '',
    receiptState,
  }), [
    stableMessageConversation, currentUserId, members, searchMatches,
    activeSearchMessageId, focusedMessageId, editingMessageId, busyMessageId,
    editingText, openActionMenuId, openReactionPickerId, showReadReceipts,
    resolvedUnreadAnchorId, isMultiSelectMode, selectedMessageIds, canManageGroup,
    props.activeCommentMessageId,
    receiptState,
  ])

  const boundFormatMessageTime = useCallback(
    (msg: Message) => formatMessageTime(msg, t, locale),
    [t, locale],
  )

  const actionHandlersRef = useRef({
    startReplying,
    startForwarding,
    handleDeleteForMe,
    handleRecall,
    onRequestRemoveMessage: openRemoveMessageModal,
    handleReport,
    handleTogglePin,
    onRetryMessage,
    onDiscardFailedMessage,
    handleToggleReaction,
    startEditing,
    cancelEditing,
    setEditingText,
    handleEditSubmit,
    onVotePoll,
    onClosePoll,
    handleToggleSelectMessage,
    handleStartMultiSelect,
    setReactionDetailsMessage,
    onOpenComments: props.onOpenComments,
    onResetE2eeSession,
  })
  actionHandlersRef.current = {
    startReplying,
    startForwarding,
    handleDeleteForMe,
    handleRecall,
    onRequestRemoveMessage: openRemoveMessageModal,
    handleReport,
    handleTogglePin,
    onRetryMessage,
    onDiscardFailedMessage,
    handleToggleReaction,
    startEditing,
    cancelEditing,
    setEditingText,
    handleEditSubmit,
    onVotePoll,
    onClosePoll,
    handleToggleSelectMessage,
    handleStartMultiSelect,
    setReactionDetailsMessage,
    onOpenComments: props.onOpenComments,
    onResetE2eeSession,
  }

  const messageActionValue = useMemo(() => ({
    startReplying: (...args: Parameters<typeof startReplying>) => actionHandlersRef.current.startReplying(...args),
    startForwarding: (...args: Parameters<typeof startForwarding>) => actionHandlersRef.current.startForwarding(...args),
    handleDeleteForMe: (...args: Parameters<typeof handleDeleteForMe>) => actionHandlersRef.current.handleDeleteForMe(...args),
    handleRecall: (...args: Parameters<typeof handleRecall>) => actionHandlersRef.current.handleRecall(...args),
    onRequestRemoveMessage: (...args: Parameters<typeof openRemoveMessageModal>) => actionHandlersRef.current.onRequestRemoveMessage(...args),
    handleReport: (...args: Parameters<typeof handleReport>) => actionHandlersRef.current.handleReport(...args),
    handleTogglePin: (...args: Parameters<typeof handleTogglePin>) => actionHandlersRef.current.handleTogglePin(...args),
    onRetryMessage: (...args: Parameters<NonNullable<typeof onRetryMessage>>) => actionHandlersRef.current.onRetryMessage?.(...args),
    onDiscardFailedMessage: (...args: Parameters<NonNullable<typeof onDiscardFailedMessage>>) => actionHandlersRef.current.onDiscardFailedMessage?.(...args),
    handleToggleReaction: (...args: Parameters<typeof handleToggleReaction>) => actionHandlersRef.current.handleToggleReaction(...args),
    startEditing: (...args: Parameters<typeof startEditing>) => actionHandlersRef.current.startEditing(...args),
    cancelEditing: (...args: Parameters<typeof cancelEditing>) => actionHandlersRef.current.cancelEditing(...args),
    setEditingText: (...args: Parameters<typeof setEditingText>) => actionHandlersRef.current.setEditingText(...args),
    handleEditSubmit: (...args: Parameters<typeof handleEditSubmit>) => actionHandlersRef.current.handleEditSubmit(...args),
    onVotePoll: (...args: Parameters<NonNullable<typeof onVotePoll>>) => actionHandlersRef.current.onVotePoll?.(...args),
    onClosePoll: (...args: Parameters<NonNullable<typeof onClosePoll>>) => actionHandlersRef.current.onClosePoll?.(...args),
    onToggleSelectMessage: (...args: Parameters<typeof handleToggleSelectMessage>) => actionHandlersRef.current.handleToggleSelectMessage(...args),
    onStartMultiSelect: (...args: Parameters<typeof handleStartMultiSelect>) => actionHandlersRef.current.handleStartMultiSelect(...args),
    onOpenReactionDetails: (...args: Parameters<typeof setReactionDetailsMessage>) => actionHandlersRef.current.setReactionDetailsMessage(...args),
    onOpenComments: (...args: Parameters<NonNullable<typeof props.onOpenComments>>) => actionHandlersRef.current.onOpenComments?.(...args),
    onResetE2eeSession: (...args: Parameters<NonNullable<typeof onResetE2eeSession>>) => actionHandlersRef.current.onResetE2eeSession?.(...args),
  }), [])

  const uiRenderersRef = useRef({
    getDateDividerLabel,
    isSameMessageGroup,
    renderCallMessage,
    renderHighlightedText,
    shouldRenderMessageText,
    renderReplyPreview,
    getMessageStateLabel,
    renderAttachments,
    renderReactions,
    setOpenActionMenuId,
    setOpenReactionPickerId,
  })
  uiRenderersRef.current = {
    getDateDividerLabel,
    isSameMessageGroup,
    renderCallMessage,
    renderHighlightedText,
    shouldRenderMessageText,
    renderReplyPreview,
    getMessageStateLabel,
    renderAttachments,
    renderReactions,
    setOpenActionMenuId,
    setOpenReactionPickerId,
  }

  const chatUIValue = useMemo(() => ({
    getDateDividerLabel: (...args: Parameters<typeof getDateDividerLabel>) => uiRenderersRef.current.getDateDividerLabel(...args),
    isSameMessageGroup: (...args: Parameters<typeof isSameMessageGroup>) => uiRenderersRef.current.isSameMessageGroup(...args),
    messageRefs,
    renderCallMessage: (...args: Parameters<typeof renderCallMessage>) => uiRenderersRef.current.renderCallMessage(...args),
    renderHighlightedText: (...args: Parameters<typeof renderHighlightedText>) => uiRenderersRef.current.renderHighlightedText(...args),
    shouldRenderMessageText: (...args: Parameters<typeof shouldRenderMessageText>) => uiRenderersRef.current.shouldRenderMessageText(...args),
    renderReplyPreview: (...args: Parameters<typeof renderReplyPreview>) => uiRenderersRef.current.renderReplyPreview(...args),
    getMessageStateLabel: (...args: Parameters<typeof getMessageStateLabel>) => uiRenderersRef.current.getMessageStateLabel(...args),
    formatMessageTime: boundFormatMessageTime,
    renderAttachments: (...args: Parameters<typeof renderAttachments>) => uiRenderersRef.current.renderAttachments(...args),
    renderReactions: (...args: Parameters<typeof renderReactions>) => uiRenderersRef.current.renderReactions(...args),
    isSameLocalDay,
    parseMessageDate,
    setOpenActionMenuId: (...args: Parameters<typeof setOpenActionMenuId>) => uiRenderersRef.current.setOpenActionMenuId(...args),
    setOpenReactionPickerId: (...args: Parameters<typeof setOpenReactionPickerId>) => uiRenderersRef.current.setOpenReactionPickerId(...args),
  }), [boundFormatMessageTime, messageRefs])

  const virtuosoContext = useMemo<ThreadVirtuosoContext>(
    () => ({
      hasOlderMessages: Boolean(hasOlderMessages),
      isLoadingOlderMessages: Boolean(isLoadingOlderMessages),
      onLoadOlderMessages,
      loadingOlderText: t('loadingOlderMsgs'),
      loadOlderText: t('loadOlderMsgs'),
      showEmptyState: displayMessages.length === 0 && activeConversation.type !== 'group',
      emptySuggestText: t('startChatSuggest', { name: activeConversation.name }),
      hasBackgroundImage: Boolean(activeConversation.backgroundImage),
      showTypingIndicator: otherTypingUsers.length > 0 || (Boolean(isTyping) && typingUsers.length === 0),
      typingLabel,
    }),
    [
      hasOlderMessages,
      isLoadingOlderMessages,
      onLoadOlderMessages,
      t,
      displayMessages.length,
      activeConversation.type,
      activeConversation.name,
      activeConversation.backgroundImage,
      otherTypingUsers.length,
      isTyping,
      typingUsers.length,
      typingLabel,
    ],
  )

  const chatInputValue = useMemo(() => ({
    onSubmit, replyingTo: replyingTo ?? null, getReplyAuthorLabel, getReplyText,
    onCancelReply, isUploadingAttachment: isUploadingAttachment ?? false,
    locationError, attachmentError, isBlocked: isBlocked ?? false,
    isSendRestrictedByGroup,
    mentionSuggestions, insertMention, handleAttachmentChange, addFilesToPendingAttachments, handleDraftChange,
    activeConversation, draft, isComposerEmojiOpen, setIsGifPickerOpen,
    setIsComposerEmojiOpen, handleSendComposerEmoji, isGifPickerOpen,
    gifQuery, setGifQuery, gifError, isLoadingGifs, gifResults, handleSendGif,
    isSharingLocation, locationState, handleShareLocation, handleCancelLocationShare, handleConfirmSendLocation, setIsPollModalOpen,
    onUploadAttachment, onSpawnReaction: handleSpawnReaction,
    onSendQuickEmoji: handleSendQuickEmoji, onSendSticker, composerLinkPreview,
  }), [
    onSubmit, replyingTo, getReplyAuthorLabel, getReplyText, onCancelReply,
    isUploadingAttachment, locationError, attachmentError, isBlocked, isSendRestrictedByGroup,
    mentionSuggestions, insertMention, handleAttachmentChange, addFilesToPendingAttachments, handleDraftChange,
    activeConversation, draft, isComposerEmojiOpen, setIsGifPickerOpen,
    setIsComposerEmojiOpen, handleSendComposerEmoji, isGifPickerOpen,
    gifQuery, setGifQuery, gifError, isLoadingGifs, gifResults, handleSendGif,
    isSharingLocation, locationState, handleShareLocation, handleCancelLocationShare, handleConfirmSendLocation, setIsPollModalOpen,
    onUploadAttachment, handleSpawnReaction, handleSendQuickEmoji, onSendSticker, composerLinkPreview,
  ])

  const chatSectionStyle = useMemo<React.CSSProperties>(
    () => ({
      ...(activeConversation.backgroundImage
        ? {
            backgroundImage: `linear-gradient(rgba(0, 0, 0, 0.5), rgba(0, 0, 0, 0.5)), url("${activeConversation.backgroundImage}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            backgroundRepeat: 'no-repeat',
          }
        : {}),
    }),
    [activeConversation.backgroundImage],
  )

  const computeVirtuosoItemKey = useCallback((_vIndex: number, message: Message) => message.id, [])

  // Outbound sends ('me') are smoothly driven by scrollToLatestMessage's unified rAF glide
  // engine; followOutput only gently tracks incoming messages while already at the bottom.
  const handleVirtuosoFollowOutput = useCallback(
    (isAtBottom: boolean) => {
      const lastMessage = displayMessages[displayMessages.length - 1]
      if (lastMessage?.author === 'me') {
        return false
      }
      if (!isAtBottom) return false
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      return prefersReducedMotion ? 'auto' : 'smooth'
    },
    [displayMessages],
  )

  const renderVirtuosoMessageItem = useCallback(
    (vIndex: number, message: Message) => {
      const idx = vIndex - firstItemIndex
      return (
        <MessageItem
          index={idx}
          message={message}
          previousMessage={displayMessages[idx - 1]}
          nextMessage={displayMessages[idx + 1]}
          isNearBottom={idx >= displayMessages.length - 4}
          systemGroupCount={systemGroupCountById[message.id] ?? 1}
        />
      )
    },
    [displayMessages, firstItemIndex, systemGroupCountById],
  )

  return (
    <ChatStateContext.Provider value={chatStateValue}>
      <MessageActionContext.Provider value={messageActionValue}>
        <ChatUIContext.Provider value={chatUIValue}>
    <section
      className={`chat-panel ui-view-enter ${activeConversation.backgroundImage ? 'has-custom-bg' : ''} ${props.hasCustomTheme ? 'has-custom-theme' : ''} ${hasOpenDropdown ? 'has-open-dropdown' : ''}`}
      data-chat-dropdown-open={hasOpenDropdown ? 'true' : undefined}
      aria-label={t('chatAriaLabel', { name: activeConversation.name })}
      style={chatSectionStyle}
      onDragStartCapture={handlePreventAssetDragStart}
      onDragEnter={(e) => {
        if (isBlocked || isSendRestrictedByGroup || activeConversation.type === 'secret') return
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault()
          dragDepthRef.current += 1
          setIsDraggingFiles(true)
        }
      }}
      onDragOver={(e) => {
        if (isBlocked || isSendRestrictedByGroup || activeConversation.type === 'secret') return
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault()
        }
      }}
      onDragLeave={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault()
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
          if (dragDepthRef.current === 0) {
            setIsDraggingFiles(false)
          }
        }
      }}
      onDrop={(e) => {
        if (isBlocked || isSendRestrictedByGroup) return
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          e.preventDefault()
          dragDepthRef.current = 0
          setIsDraggingFiles(false)
          addFilesToPendingAttachments(e.dataTransfer.files)
        }
      }}
    >
      {isDraggingFiles ? (
        <div className="chat-dropzone-overlay" aria-live="polite">
          <div className="chat-dropzone-card">
            <UploadCloud size={44} />
            <strong>{t('dropFilesTitle', { defaultValue: 'Thả tệp hoặc ảnh vào đây để gửi' })}</strong>
            <span>{t('dropFilesDesc', { defaultValue: 'Hỗ trợ ảnh, video, âm thanh, PDF, Word, Excel, ZIP (tối đa 10 MB)' })}</span>
          </div>
        </div>
      ) : null}
      <ChatHeader
        activeConversation={activeConversation}
        isGroup={isGroup}
        groupMembers={groupMembers}
        totalMembersCount={totalMembersCount}
        onlineMembersCount={onlineMembersCount}
        isDetailOpen={isDetailOpen}
        canInitiateCall={canInitiateCall}
        socketStatus={socketStatus}
        isBrowserOffline={isBrowserOffline}
        activeConversationCall={activeConversationCall}
        hasActiveCall={hasActiveCall}
        onOpenConversationList={onOpenConversationList}
        onOpenContactProfile={onOpenContactProfile}
        onToggleDetails={onToggleDetails}
        onStartCall={onStartCall}
        onJoinActiveCall={onJoinActiveCall}
        onOpenChatBubble={props.onOpenChatBubble}
        onAcceptMessageRequest={onAcceptMessageRequest}
        onDeclineMessageRequest={onDeclineMessageRequest}
        messageSearch={messageSearch}
        setMessageSearch={setMessageSearch}
        isSearchFilterOpen={isSearchFilterOpen}
        setIsSearchFilterOpen={setIsSearchFilterOpen}
        searchDateFrom={searchDateFrom}
        setSearchDateFrom={setSearchDateFrom}
        searchDateTo={searchDateTo}
        setSearchDateTo={setSearchDateTo}
        searchSenderId={searchSenderId}
        setSearchSenderId={setSearchSenderId}
        searchType={searchType}
        setSearchType={setSearchType}
        hasSearchFilters={hasSearchFilters}
        isSearchingMessages={isSearchingMessages}
        hasPendingSearch={hasPendingSearch}
        hasCompletedSearch={hasCompletedSearch}
        runAdvancedSearch={runAdvancedSearch}
        searchMatchesLength={searchMatches.length}
        searchTotalCount={searchTotal}
        activeSearchIndex={activeSearchIndex}
        moveSearchResult={moveSearchResult}
        onClearSearch={resetSearchState}
      />

      {isMultiSelectMode ? (
        <div className="chat-multiselect-bar" role="toolbar">
          <strong>{t('selectedMessagesCount', { count: selectedMessageIds.size, defaultValue: `Đã chọn ${selectedMessageIds.size} tin nhắn` })}</strong>
          <div className="chat-multiselect-actions">
            {activeConversation.type !== 'secret' ? (
              <button
                type="button"
                disabled={selectedMessageIds.size === 0}
                onClick={handleBulkForwardSelected}
              >
                <SendHorizontal size={15} />
                <span>{t('forwardTitle')}</span>
              </button>
            ) : null}
            <button
              type="button"
              className="is-danger"
              disabled={selectedMessageIds.size === 0}
              onClick={handleBulkDeleteSelected}
            >
              <Trash2 size={15} />
              <span>{t('deleteForMeBtn')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsMultiSelectMode(false)
                setSelectedMessageIds(new Set())
              }}
            >
              <X size={15} />
              <span>{t('cancelBtn')}</span>
            </button>
          </div>
        </div>
      ) : null}

      {(() => {
        const pinnedList = pinnedMessages || []
        if (pinnedList.length === 0) return null
        const safeIndex = activePinnedIndex % pinnedList.length
        const currentPinned = pinnedList[safeIndex]
        const pinnedTimeText = currentPinned.pinnedAt
          ? new Date(currentPinned.pinnedAt).toLocaleTimeString(locale, {
              hour: '2-digit',
              minute: '2-digit',
            })
          : ''

        return (
          <div className="chat-pinned-messages" aria-label={t('pinnedMessagesAria')}>
            <button
              className="chat-pinned-message"
              disabled={Boolean(busyMessageId)}
              onClick={() => onJumpToMessage(currentPinned.id)}
              title={t('openPinnedMsg')}
              type="button"
            >
              <span className="chat-pinned-icon-badge" aria-hidden="true">
                <Pin size={14} />
              </span>
              <span className="chat-pinned-copy">
                <span className="chat-pinned-head">
                  <strong>{getReplyAuthorLabel(currentPinned)}</strong>
                  {currentPinned.pinnedBy && pinnedTimeText ? (
                    <span className="chat-pinned-meta">
                      {t('pinnedBy', { name: currentPinned.pinnedBy, time: pinnedTimeText })}
                    </span>
                  ) : null}
                </span>
                <small>{getReplyText(currentPinned)}</small>
              </span>
            </button>

            <div className="chat-pinned-actions">
              {pinnedList.length > 1 ? (
                <button
                  className="chat-pinned-cycle"
                  onClick={() => setActivePinnedIndex((prev) => (prev + 1) % pinnedList.length)}
                  title={t('openPinnedMsg')}
                  type="button"
                  aria-label={`${safeIndex + 1} / ${pinnedList.length}`}
                >
                  <span>{safeIndex + 1}/{pinnedList.length}</span>
                  <ChevronRight size={13} aria-hidden="true" />
                </button>
              ) : null}
              <button
                className="chat-pinned-more"
                onClick={() => setIsPinnedModalOpen(true)}
                title={t('viewAllPinned')}
                aria-label={t('viewAllPinned')}
                type="button"
              >
                <List size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        )
      })()}

      <div className="thread" style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', position: 'relative' }}>
        {virtuosoContext.showEmptyState ? (
          <div className="thread-empty-state">
            <div className="thread-empty-state-inner">
              <MessageSquare
                size={48}
                strokeWidth={1.5}
                style={{ opacity: 0.45, color: virtuosoContext.hasBackgroundImage ? '#ffffff' : 'var(--muted)' }}
              />
              <span style={{ color: virtuosoContext.hasBackgroundImage ? 'rgba(255, 255, 255, 0.9)' : 'var(--muted)' }}>
                {virtuosoContext.emptySuggestText}
              </span>
            </div>
          </div>
        ) : null}
        <Virtuoso
          key={activeConversation.id}
          ref={virtuosoRef}
          scrollerRef={handleVirtuosoScrollerRef}
          className="thread-virtuoso"
          data={displayMessages}
          computeItemKey={computeVirtuosoItemKey}
          defaultItemHeight={72}
          increaseViewportBy={{ top: 600, bottom: 900 }}
          firstItemIndex={firstItemIndex}
          initialTopMostItemIndex={displayMessages.length > 0 ? displayMessages.length - 1 : 0}
          followOutput={handleVirtuosoFollowOutput}
          alignToBottom
          atBottomStateChange={handleAtBottomStateChange}
          atBottomThreshold={100}
          startReached={onLoadOlderMessages}
          context={virtuosoContext}
          components={THREAD_VIRTUOSO_COMPONENTS}
          itemContent={renderVirtuosoMessageItem}
        />
      </div>

      {(pendingAttachments.length > 0 || (exitingPreviewAttachments && exitingPreviewAttachments.length > 0)) && (
        <Suspense fallback={null}>
          <AttachmentPreviewOverlay
            attachments={
              pendingAttachments.length > 0
                ? pendingAttachments
                : (exitingPreviewAttachments ?? [])
            }
            isExiting={pendingAttachments.length === 0}
            onClose={handleCloseAttachmentPreview}
            onRemove={handleRemovePendingAttachment}
            onUpdate={handleUpdatePendingAttachment}
            onSend={handleSendPendingAttachments}
          />
        </Suspense>
      )}

      <ChatInputContext.Provider value={chatInputValue}>
        <MessageInput />
      </ChatInputContext.Provider>

      {floatingReactions.map(reaction => (
        <span
          key={reaction.id}
          className="floating-reaction"
          style={{
            '--end-x': `${reaction.x}px`,
            '--end-rot': `${reaction.rotation}deg`
          } as React.CSSProperties}
        >
          {isDefaultLikeEmoji(reaction.emoji) ? (
            <LikeIcon size={34} variant="floating" />
          ) : (
            reaction.emoji
          )}
        </span>
      ))}

      <ChatOverlays
        forwardingMessage={forwardingMessage}
        forwardingCount={forwardingMessages.length}
        isForwardDialogClosing={isForwardDialogClosing}
        closeForwardDialog={closeForwardDialog}
        getReplyText={getReplyText}
        getReplyAuthorLabel={getReplyAuthorLabel}
        forwardQuery={forwardQuery}
        setForwardQuery={setForwardQuery}
        forwardTargets={forwardTargets}
        handleForward={handleForward}
        galleryImage={galleryImage}
        allConversationImages={allConversationImages}
        setGalleryImage={setGalleryImage}
        renderDownloadLink={renderDownloadLink}
        isPinnedModalOpen={isPinnedModalOpen}
        setIsPinnedModalOpen={setIsPinnedModalOpen}
        pinnedMessages={pinnedMessages || []}
        pinnedSearchQuery={pinnedSearchQuery}
        setPinnedSearchQuery={setPinnedSearchQuery}
        handleTogglePin={handleTogglePin}
        canUnpin={Boolean(
          props.activeConversation &&
          !props.activeConversation.blocked &&
          (props.activeConversation.type !== 'group' ||
            props.members?.some(
              (m) =>
                (String(m.id) === String(props.currentUserId) ||
                  String(m.userId) === String(props.currentUserId)) &&
                (m.role === 'owner' || m.role === 'admin' || m.role === 'moderator'),
            )),
        )}
        onJumpToMessage={onJumpToMessage}
        confirmDialog={confirmDialog}
        isConfirming={isConfirming}
        setConfirmDialog={setConfirmDialog}
        handleConfirmDialog={handleConfirmDialog}
        isPollModalOpen={isPollModalOpen}
        setIsPollModalOpen={setIsPollModalOpen}
        onSendPoll={onSendPoll}
        reactionDetailsMessage={reactionDetailsMessage}
        setReactionDetailsMessage={setReactionDetailsMessage}
        reportingMessage={reportingMessage}
        setReportingMessage={setReportingMessage}
        handleSubmitReport={handleSubmitReport}
        removingMessage={removingMessage}
        setRemovingMessage={setRemovingMessage}
        busyMessageId={busyMessageId}
        handleRecall={handleRecall}
        handleDeleteForMe={handleDeleteForMe}
      />
          </section>
        </ChatUIContext.Provider>
      </MessageActionContext.Provider>
    </ChatStateContext.Provider>
  )
}
