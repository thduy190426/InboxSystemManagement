import type { FormEvent } from 'react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'

import {
  Check,
  ChevronDown,
  ChevronUp,
  Info,
  Lock,
  Menu,
  MessageSquare,
  Phone,
  Pin,
  SendHorizontal,
  Trash2,
  UploadCloud,
  Video,
  WifiOff,
  X,
} from 'lucide-react'
import type { Conversation, Message, TypingUser } from '../../types'
import type { MessageSearchFilters } from '../../services/api/chatApi'
import { type GifSearchResult } from '../../services/api/gifApi'
import { AttachmentPreviewOverlay } from './AttachmentPreviewOverlay'
const CreatePollModal = lazy(() => import('./CreatePollModal').then(m => ({ default: m.CreatePollModal })))
import { MessageInput } from './MessageInput'
import { ChatStateContext, MessageActionContext, ChatUIContext, ChatInputContext } from './ChatContexts'
const GalleryViewer = lazy(() => import('./GalleryViewer').then(m => ({ default: m.GalleryViewer })))
const ForwardMessageModal = lazy(() => import('./ForwardMessageModal').then(m => ({ default: m.ForwardMessageModal })))
const PinnedMessagesDrawer = lazy(() => import('./PinnedMessagesDrawer').then(m => ({ default: m.PinnedMessagesDrawer })))
import { MessageSearchUi } from './MessageSearchUi'

import { MessageItem } from './MessageItem'


import { AvatarFallback } from '../ui/AvatarFallback'
const ConfirmDialog = lazy(() => import('../ui/ConfirmDialog').then(m => ({ default: m.ConfirmDialog })))
import { OnlineDurationBadge } from '../ui/OnlineDurationBadge'
import { formatConversationActivityStatus } from '../../utils/presenceFormatters'



import { Virtuoso } from 'react-virtuoso'

export function parseMessageDate(message?: Message) {
  const value = message?.createdAt || message?.updatedAt

  if (!value) {
    return null
  }

  const date = new Date(value)

  return Number.isNaN(date.getTime()) ? null : date
}

export function isSameLocalDay(left: Date | null, right: Date | null) {
  if (!left || !right) {
    return false
  }

  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  )
}


function formatMessageTime(message: Message, t: any, locale = 'vi-VN') {
  if (message.time === t('now') || message.time === t('sending')) {
    return message.time
  }

  const date = parseMessageDate(message)
  
  if (date) {
    return date.toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  return message.time
}

type ThreadVirtuosoContext = {
  hasOlderMessages: boolean
  isLoadingOlderMessages: boolean
  onLoadOlderMessages: () => Promise<void> | void
  loadingOlderText: string
  loadOlderText: string
  showEmptyState: boolean
  emptySuggestText: string
  hasBackgroundImage: boolean
  showTypingIndicator: boolean
  typingLabel: string
}

function ThreadVirtuosoHeader({ context }: { context?: ThreadVirtuosoContext }) {
  if (!context) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {context.hasOlderMessages ? (
        <button
          className="load-older-messages-button"
          disabled={context.isLoadingOlderMessages}
          onClick={context.onLoadOlderMessages}
          type="button"
        >
          {context.isLoadingOlderMessages ? context.loadingOlderText : context.loadOlderText}
        </button>
      ) : null}

      {context.showEmptyState ? (
        <div
          className="thread-empty-state"
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            height: '100%',
            padding: '40px 16px',
            textAlign: 'center',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
            <MessageSquare
              size={48}
              strokeWidth={1.5}
              style={{ opacity: 0.45, color: context.hasBackgroundImage ? '#ffffff' : 'var(--muted)' }}
            />
            <span style={{ color: context.hasBackgroundImage ? 'rgba(255, 255, 255, 0.9)' : 'var(--muted)' }}>
              {context.emptySuggestText}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function ThreadVirtuosoFooter({ context }: { context?: ThreadVirtuosoContext }) {
  return (
    <div style={{ paddingBottom: '32px' }}>
      {context?.showTypingIndicator ? (
        <div className="typing-indicator" aria-live="polite">
          <span className="typing-dot" />
          <span className="typing-dot" />
          <span className="typing-dot" />
          <strong>{context.typingLabel}</strong>
        </div>
      ) : null}
    </div>
  )
}

const THREAD_VIRTUOSO_COMPONENTS = {
  Header: ThreadVirtuosoHeader,
  Footer: ThreadVirtuosoFooter,
}

export type ChatPanelProps = {
  activeConversation: Conversation
  busyMessageId?: string
  draft: string
  isBlocked?: boolean
  isDetailOpen?: boolean
  isSending?: boolean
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
  onDeleteMessage: (messageId: string) => Promise<void> | void
  onRecallMessage: (messageId: string) => Promise<void> | void
  onDraftChange: (draft: string) => void
  onEditMessage: (messageId: string, text: string) => Promise<void> | void
  onForwardMessage: (messageId: string, targetConversationId: string) => Promise<void> | void
  onReportMessage: (messageId: string) => Promise<void> | void
  onReplyMessage: (message: Message) => void
  onRemoveReaction: (messageId: string, emoji: string) => Promise<void> | void
  onRetryMessage: (message: Message) => Promise<void> | void
  onDiscardFailedMessage?: (messageId: string) => Promise<void> | void
  onSendGif: (gif: GifSearchResult) => Promise<void> | void
  onSendSticker?: (url: string) => Promise<void> | void
  onLoadOlderMessages: () => Promise<void> | void
  onSendQuickMessage: (text: string) => Promise<void> | void
  onAutoScrollComplete: () => void
  onToggleMessagePin: (messageId: string) => Promise<void> | void
  onToggleReaction: (messageId: string, emoji: string) => Promise<void> | void
  onUploadAttachment: (file: File, options?: { caption?: string; viewOnce?: boolean; signal?: AbortSignal; onProgress?: (percent: number) => void }) => Promise<void> | void
  onSearchMessages: (filters: MessageSearchFilters) => Promise<Message[]>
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
  onSendPoll?: (poll: Omit<import('../../types').MessagePoll, 'id' | 'totalVotes' | 'isClosed'>) => Promise<void> | void
  onVotePoll?: (messageId: string, optionIds: string[]) => Promise<void> | void
  onClosePoll?: (messageId: string) => Promise<void> | void
  onMarkAttachmentViewedOnce?: (messageId: string) => Promise<string | null>
  onAcceptMessageRequest?: (conversationId: string) => Promise<void> | void
  onDeclineMessageRequest?: (conversationId: string) => Promise<void> | void
  onAtBottomChange?: (atBottom: boolean) => void
  onOpenMemberProfile?: (mention: { id: string; fullName: string; handle?: string | null; avatarUrl?: string | null }) => void
  onResetE2eeSession?: (peerNumericId?: string | number) => Promise<void> | void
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
    unreadBelowCount,
    setUnreadBelowCount,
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
    handleSpawnReaction,
    handleTogglePin,
    handleToggleReaction,
    handleUpdatePendingAttachment,
    hasSearchFilters,
    insertMention,
    isAtFirstMessage,
    isAtLatestMessage,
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
    runAdvancedSearch,
    scrollToFirstMessage,
    scrollToLatestMessage,
    searchDateFrom,
    searchDateTo,
    searchMatches,
    searchSenderId,
    searchType,
    setConfirmDialog,
    setEditingText,
    setForwardQuery,
    setGalleryImage,
    setGifQuery,
    setIsAtFirstMessage,
    setIsAtLatestMessage,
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
    setSearchResults,
    setSearchSenderId,
    setSearchType,
    shouldRenderMessageText,
    startEditing,
    startForwarding,
    startReplying,
    i18n,
    t,
    virtuosoRef
  } = useChatPanelController(props)

  const {
    activeConversation, busyMessageId, draft, isBlocked, isDetailOpen, hasOlderMessages, isTyping, typingUsers = [], socketStatus = 'connected', unreadAnchorMessageId = '', canManageGroup = false, isLoadingOlderMessages, isUploadingAttachment, focusedMessageId, pinnedMessages, members, replyingTo, onCancelReply, onRetryMessage, onDiscardFailedMessage, onLoadOlderMessages, onUploadAttachment, onJumpToMessage, onToggleDetails, onOpenContactProfile, onOpenConversationList, onStartCall, hasActiveCall = false, activeConversationCall = null, onJoinActiveCall, onSubmit, currentUserId, onSendPoll, onVotePoll, onClosePoll, onAcceptMessageRequest, onDeclineMessageRequest, onSendSticker, onResetE2eeSession, showReadReceipts = true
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
  const onlineMembersCount = groupMembers.filter((m) => m.presence === 'online').length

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
      return `${otherTypingUsers[0].userName}, ${otherTypingUsers[1].userName} ${t('typingMultipleSuffix', { defaultValue: 'đang nhập...' })}`
    }
    return `${otherTypingUsers[0].userName}, ${otherTypingUsers[1].userName} +${otherTypingUsers.length - 2} ${t('typingMultipleSuffix', { defaultValue: 'đang nhập...' })}`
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
    const ids = Array.from(selectedMessageIds)
    if (ids.length === 0) return
    ids.forEach((id) => {
      const msg = displayMessages.find((m) => m.id === id)
      if (msg) handleDeleteForMe(msg)
    })
    setSelectedMessageIds(new Set())
    setIsMultiSelectMode(false)
  }

  const handleBulkForwardSelected = () => {
    const firstId = Array.from(selectedMessageIds)[0]
    const firstMsg = displayMessages.find((m) => m.id === firstId)
    if (firstMsg) {
      startForwarding(firstMsg)
    }
  }

  const resolvedUnreadAnchorId =
    unreadAnchorMessageId ? (collapsedToLeaderId[unreadAnchorMessageId] ?? unreadAnchorMessageId) : ''

  const chatStateValue = useMemo(() => ({
    activeConversation, currentUserId, members: members as any, searchMatches,
    activeSearchMessageId: activeSearchMessageId as string, focusedMessageId: focusedMessageId as string,
    editingMessageId: editingMessageId as string, busyMessageId: busyMessageId as string,
    editingText, openActionMenuId, openReactionPickerId, showReadReceipts,
    unreadAnchorMessageId: resolvedUnreadAnchorId, isMultiSelectMode, selectedMessageIds, canManageGroup,
    systemGroupCountById,
  }), [
    activeConversation, currentUserId, members, searchMatches,
    activeSearchMessageId, focusedMessageId, editingMessageId, busyMessageId,
    editingText, openActionMenuId, openReactionPickerId, showReadReceipts,
    resolvedUnreadAnchorId, isMultiSelectMode, selectedMessageIds, canManageGroup,
    systemGroupCountById,
  ])

  const boundFormatMessageTime = useCallback(
    (msg: Message) => formatMessageTime(msg, t, locale),
    [t, locale],
  )

  const messageActionValue = useMemo(() => ({
    startReplying, startForwarding, handleDeleteForMe, handleRecall, handleReport,
    handleTogglePin, onRetryMessage, onDiscardFailedMessage, handleToggleReaction, startEditing, cancelEditing,
    setEditingText, handleEditSubmit, onVotePoll, onClosePoll,
    onToggleSelectMessage: handleToggleSelectMessage,
    onStartMultiSelect: handleStartMultiSelect,
    onOpenReactionDetails: setReactionDetailsMessage,
    onResetE2eeSession,
  }), [
    startReplying, startForwarding, handleDeleteForMe, handleRecall, handleReport,
    handleTogglePin, onRetryMessage, onDiscardFailedMessage, handleToggleReaction, startEditing, cancelEditing,
    setEditingText, handleEditSubmit, onVotePoll, onClosePoll, handleToggleSelectMessage, handleStartMultiSelect,
    setReactionDetailsMessage, onResetE2eeSession,
  ])

  const chatUIValue = useMemo(() => ({
    getDateDividerLabel, isSameMessageGroup, messageRefs, renderCallMessage,
    renderHighlightedText, shouldRenderMessageText, renderReplyPreview,
    getMessageStateLabel, formatMessageTime: boundFormatMessageTime, renderAttachments, renderReactions,
    isSameLocalDay, parseMessageDate, setOpenActionMenuId, setOpenReactionPickerId,
  }), [
    getDateDividerLabel, isSameMessageGroup, messageRefs, renderCallMessage,
    renderHighlightedText, shouldRenderMessageText, renderReplyPreview,
    getMessageStateLabel, boundFormatMessageTime, renderAttachments, renderReactions,
    isSameLocalDay, parseMessageDate, setOpenActionMenuId, setOpenReactionPickerId,
  ])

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
    isSharingLocation, handleShareLocation, setIsPollModalOpen,
    onUploadAttachment, onSpawnReaction: handleSpawnReaction,
    onSendQuickEmoji: handleSendQuickEmoji, onSendSticker,
  }), [
    onSubmit, replyingTo, getReplyAuthorLabel, getReplyText, onCancelReply,
    isUploadingAttachment, locationError, attachmentError, isBlocked, isSendRestrictedByGroup,
    mentionSuggestions, insertMention, handleAttachmentChange, addFilesToPendingAttachments, handleDraftChange,
    activeConversation, draft, isComposerEmojiOpen, setIsGifPickerOpen,
    setIsComposerEmojiOpen, handleSendComposerEmoji, isGifPickerOpen,
    gifQuery, setGifQuery, gifError, isLoadingGifs, gifResults, handleSendGif,
    isSharingLocation, handleShareLocation, setIsPollModalOpen,
    onUploadAttachment, handleSpawnReaction, handleSendQuickEmoji, onSendSticker,
  ])

  const chatSectionStyle: React.CSSProperties = {
    ...(activeConversation.backgroundImage
      ? {
          backgroundImage: `linear-gradient(rgba(0, 0, 0, 0.5), rgba(0, 0, 0, 0.5)), url("${activeConversation.backgroundImage}")`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
        }
      : {}),
    ...(activeConversation.themeColor
      ? ({ '--chat-theme-color': activeConversation.themeColor } as React.CSSProperties)
      : {}),
  }

  return (
    <ChatStateContext.Provider value={chatStateValue}>
      <MessageActionContext.Provider value={messageActionValue}>
        <ChatUIContext.Provider value={chatUIValue}>
    <section
      className={`chat-panel ui-view-enter ${activeConversation.backgroundImage ? 'has-custom-bg' : ''} ${activeConversation.themeColor ? 'has-custom-theme' : ''}`}
      aria-label={t('chatAriaLabel', { name: activeConversation.name })}
      style={chatSectionStyle}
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
      <header className="chat-header">
        <div key={activeConversation.id} className="chat-identity ui-chat-switch-enter">
          <button
            className="mobile-menu icon-button"
            onClick={onOpenConversationList}
            title={t('openListTitle')}
            type="button"
          >
            <Menu size={20} />
          </button>
          <button
            className="chat-profile-trigger"
            onClick={isGroup ? onToggleDetails : onOpenContactProfile}
            title={isGroup ? t('chatInfoBtn') : t('viewProfileTitle')}
            type="button"
          >
            <span className="avatar-wrap compact">
              <AvatarFallback name={activeConversation.name} src={activeConversation.avatar} />
              {!isGroup && !activeConversation.restricted ? (
                <>
                  <span className={`presence-dot ${activeConversation.presence}`} />
                  <OnlineDurationBadge
                    compact
                    lastSeenAt={activeConversation.lastSeenAt}
                    onlineSince={activeConversation.onlineSince}
                    status={activeConversation.status}
                    presence={activeConversation.presence}
                  />
                </>
              ) : null}
            </span>
            <span className="chat-profile-copy">
              <h2 className="chat-profile-title-row">
                {activeConversation.type === 'secret' ? (
                  <Lock
                    size={15}
                    className="chat-secret-badge-icon"
                    aria-label={t('secretChatBadge', { defaultValue: 'Hội thoại bí mật' })}
                  />
                ) : null}
                <span>{activeConversation.name}</span>
              </h2>
              {isGroup ? (
                <p>
                  {onlineMembersCount > 0
                    ? t('groupMembersSubtitle', { total: groupMembers.length, online: onlineMembersCount })
                    : t('membersCount', { count: groupMembers.length })}
                </p>
              ) : activeConversation.type === 'secret' ? (
                <p className="chat-secret-subtitle">
                  {t('secretChatSubtitle', { defaultValue: 'Mã hóa đầu cuối (E2EE)' })}
                </p>
              ) : (() => {
                const activityStatus = formatConversationActivityStatus(activeConversation, t)
                return activityStatus ? <p>{activityStatus}</p> : null
              })()}
            </span>
          </button>
        </div>

        <MessageSearchUi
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
          members={members as any}
          hasSearchFilters={hasSearchFilters}
          isSearchingMessages={isSearchingMessages}
          runAdvancedSearch={runAdvancedSearch}
          searchMatchesLength={searchMatches.length}
          activeSearchIndex={activeSearchIndex}
          moveSearchResult={moveSearchResult}
          clearSearch={() => {
            setMessageSearch('')
            setSearchDateFrom('')
            setSearchDateTo('')
            setSearchSenderId('')
            setSearchType('all')
            setSearchResults([])
          }}
        />

        <div className="header-actions" data-tour="chat-header-actions">
          <button
            className="icon-button"
            disabled={!canInitiateCall}
            onClick={() => onStartCall('video')}
            title={t('callVideoBtn')}
            type="button"
          >
            <Video size={20} />
          </button>
          {activeConversation.type !== 'group' && (
            <button
              className="icon-button"
              disabled={!canInitiateCall}
              onClick={() => onStartCall('audio')}
              title={t('callAudioBtn')}
              type="button"
            >
              <Phone size={20} />
            </button>
          )}

          <button
            className={isDetailOpen ? 'icon-button is-active' : 'icon-button'}
            onClick={onToggleDetails}
            title={t('chatInfoBtn')}
            type="button"
          >
            <Info size={20} />
          </button>
        </div>
      </header>

      {socketStatus !== 'connected' || isBrowserOffline ? (
        <div className="chat-connection-banner" role="status" aria-live="polite">
          <WifiOff size={15} />
          <span>
            {socketStatus === 'reconnecting' && !isBrowserOffline
              ? t('socketReconnecting', { defaultValue: 'Đang kết nối lại máy chủ tin nhắn...' })
              : t('socketDisconnected', { defaultValue: 'Mất kết nối thời gian thực. Tin nhắn sẽ tự đồng bộ khi có mạng.' })}
          </span>
        </div>
      ) : null}

      {activeConversationCall && !hasActiveCall && activeConversation.type === 'group' && !activeConversation.restricted ? (
        <div className="chat-active-call-banner" role="region">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            {activeConversationCall.type === 'video' ? <Video size={16} /> : <Phone size={16} />}
            <span style={{ fontWeight: 600, fontSize: '13.5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {t('ongoingGroupCallBanner', {
                count: activeConversationCall.activeParticipants?.length || 1,
                defaultValue: `Cuộc gọi nhóm đang diễn ra (${activeConversationCall.activeParticipants?.length || 1} người)`,
              })}
            </span>
          </div>
          <button
            type="button"
            className="chat-active-call-join-btn"
            onClick={() => onJoinActiveCall?.()}
          >
            {t('joinCallBtn', { defaultValue: 'Tham gia' })}
          </button>
        </div>
      ) : null}

      {activeConversation.messageRequestStatus === 'pending' ? (
        <div className="chat-request-banner" role="region">
          <div className="chat-request-banner-copy">
            <strong>{t('messageRequestTitle', { defaultValue: 'Tin nhắn chờ từ người lạ' })}</strong>
            <span>{t('messageRequestDesc', { defaultValue: 'Bạn có muốn chấp nhận cuộc trò chuyện này? Người gửi sẽ không biết bạn đã xem cho đến khi bạn chấp nhận.' })}</span>
          </div>
          <div className="chat-request-banner-actions">
            <button
              type="button"
              className="chat-request-accept-btn"
              onClick={() => onAcceptMessageRequest?.(activeConversation.id)}
            >
              <Check size={15} />
              <span>{t('acceptRequestBtn', { defaultValue: 'Chấp nhận' })}</span>
            </button>
            <button
              type="button"
              className="chat-request-decline-btn"
              onClick={() => onDeclineMessageRequest?.(activeConversation.id)}
            >
              <X size={15} />
              <span>{t('declineRequestBtn', { defaultValue: 'Từ chối' })}</span>
            </button>
          </div>
        </div>
      ) : null}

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

      {(pinnedMessages || []).length > 0 ? (
        <div className="chat-pinned-messages" aria-label={t('pinnedMessagesAria')}>
          {(pinnedMessages || []).slice(0, 3).map((message) => (
            <button
              className="chat-pinned-message"
              disabled={Boolean(busyMessageId)}
              key={message.id}
              onClick={() => onJumpToMessage(message.id)}
              title={t('openPinnedMsg')}
              type="button"
            >
              <Pin size={14} />
              <span>
                <strong>{getReplyAuthorLabel(message)}</strong>
                <small>
                  {getReplyText(message)}
                  {message.pinnedBy && message.pinnedAt && (
                    <span style={{ display: 'block', color: activeConversation.backgroundImage ? 'rgba(255, 255, 255, 0.8)' : 'var(--muted)', fontSize: '0.85em', marginTop: '2px' }}>
                      {t('pinnedBy', { name: message.pinnedBy, time: new Date(message.pinnedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) })}
                    </span>
                  )}
                </small>
              </span>
            </button>
          ))}
          {(pinnedMessages || []).length > 3 ? (
            <button
              className="chat-pinned-more"
              onClick={() => setIsPinnedModalOpen(true)}
              title={t('viewAllPinned')}
              type="button"
            >
              +{(pinnedMessages || []).length - 3}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="thread" style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
        <Virtuoso
          ref={virtuosoRef}
          className="thread-virtuoso"
          data={displayMessages}
          computeItemKey={(_vIndex, message) => message.id}
          defaultItemHeight={72}
          increaseViewportBy={{ top: 480, bottom: 320 }}
          firstItemIndex={firstItemIndex}
          initialTopMostItemIndex={displayMessages.length > 0 ? displayMessages.length - 1 : 0}
          followOutput={(isAtBottom) => {
            const lastMessage = displayMessages[displayMessages.length - 1]
            if (lastMessage?.author === 'me') {
              return 'smooth'
            }
            return isAtBottom ? 'smooth' : false
          }}
          alignToBottom
          atTopStateChange={(atTop) => setIsAtFirstMessage(atTop)}
          atTopThreshold={120}
          atBottomStateChange={(atBottom) => setIsAtLatestMessage(atBottom)}
          atBottomThreshold={100}
          startReached={onLoadOlderMessages}
          context={virtuosoContext}
          components={THREAD_VIRTUOSO_COMPONENTS}
          itemContent={(vIndex, message) => (
            <MessageItem index={vIndex - firstItemIndex} message={message} displayMessages={displayMessages} />
          )}
        />
      </div>

      {displayMessages.length > 0 && (!isAtFirstMessage || !isAtLatestMessage) ? (
        <div className="thread-scroll-controls">
          {!isAtFirstMessage ? (
            <button
              aria-label={t('scrollToFirst', { defaultValue: 'Cuộn lên tin nhắn đầu tiên' })}
              className="scroll-to-top-button"
              onClick={() => scrollToFirstMessage()}
              title={t('scrollToFirst', { defaultValue: 'Cuộn lên tin nhắn đầu tiên' })}
              type="button"
            >
              <ChevronUp size={20} />
            </button>
          ) : null}
          {!isAtLatestMessage ? (
            <button
              aria-label={t('scrollToLatest')}
              className="scroll-to-latest-button"
              onClick={() => {
                setUnreadBelowCount(0)
                scrollToLatestMessage('smooth')
              }}
              title={t('scrollToLatest')}
              type="button"
            >
              {unreadBelowCount > 0 ? (
                <span className="scroll-unread-badge">{unreadBelowCount > 99 ? '99+' : unreadBelowCount}</span>
              ) : null}
              <ChevronDown size={20} />
            </button>
          ) : null}
        </div>
      ) : null}

      {pendingAttachments.length > 0 && (
        <AttachmentPreviewOverlay
          attachments={pendingAttachments}
          onClose={clearPendingAttachments}
          onRemove={handleRemovePendingAttachment}
          onUpdate={handleUpdatePendingAttachment}
          onSend={handleSendPendingAttachments}
        />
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
          {reaction.emoji}
        </span>
      ))}

      {forwardingMessage && (
        <Suspense fallback={null}>
          <ForwardMessageModal
            forwardingMessage={forwardingMessage}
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
      {isPinnedModalOpen && (
        <Suspense fallback={null}>
          <PinnedMessagesDrawer
            isPinnedModalOpen={isPinnedModalOpen}
            setIsPinnedModalOpen={setIsPinnedModalOpen}
            pinnedMessages={pinnedMessages || []}
            pinnedSearchQuery={pinnedSearchQuery}
            setPinnedSearchQuery={setPinnedSearchQuery}
            getReplyText={getReplyText}
            getReplyAuthorLabel={getReplyAuthorLabel}
            handleTogglePin={handleTogglePin}
            onJumpToMessage={onJumpToMessage}
          />
        </Suspense>
      )}
      {confirmDialog && (
        <Suspense fallback={null}>
          <ConfirmDialog
            dialog={confirmDialog}
            isWorking={isConfirming}
            onCancel={() => setConfirmDialog(null)}
            onConfirm={handleConfirmDialog}
          />
        </Suspense>
      )}
      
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
              <button type="button" className="icon-button" onClick={() => setReactionDetailsMessage(null)}>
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
          </section>
        </ChatUIContext.Provider>
      </MessageActionContext.Provider>
    </ChatStateContext.Provider>
  )
}
