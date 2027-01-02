import { useChatState, useMessageActions, useChatUI } from './ChatContexts'

import { Suspense, lazy, memo, useState, useEffect, useRef, type TouchEvent } from 'react'
import { useTheme } from '../providers/ThemeProvider'
import {
  MoreHorizontal, RefreshCw, Reply, Pencil, Copy, Pin, Trash2, Check, CheckCheck, Clock,
  PinOff, Calendar, X, SendHorizontal, Smile, Download, Flag, CheckSquare, Plus,
  Users, UserPlus, UserMinus, ShieldCheck, ShieldAlert, Info, Lock, BarChart3, MessageSquare,
} from 'lucide-react'
import type { Message } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { VerifiedBadge } from '../ui/VerifiedBadge'
import { LikeIcon, isDefaultLikeEmoji } from '../ui/LikeIcon'
import type { EmojiStyle, Theme } from 'emoji-picker-react'
import { PollMessage } from './PollMessage'
import { ChatFloatingMenu } from '../chat/ChatFloatingMenu'
import { useTranslation } from 'react-i18next'
import { LinkPreview } from '../ui/LinkPreview'
import { StoryReplyCard } from '../chat/StoryReplyCard'
import { isCallSystemText } from '../../utils/callFormatters'
import { extractFirstUrl, toSafeUrl } from '../../utils/urlExtract'
import { classifySystemMessageVisual, isPinNoticeText, type SystemMessageKind } from '../../utils/systemMessageFormatters'
import { MAX_VISIBLE_READ_AVATARS } from '../../utils/messageReceipts'
import {
  recordAttachmentLocal,
  resolveActiveDeviceUserId,
  useLocalAttachmentVersion,
} from '../../hooks/chat/useLocalAttachmentStatus'
import { getLocalAttachmentStatus } from '../../utils/localAttachmentRegistry'
import {
  canRemoveMessageForSelf,
  formatRecalledMessagePlaceholder,
  isMessageRecalled,
} from '../../utils/messageRecall'
import {
  clearE2eeMemoryCache,
  getCachedE2eePlaintext,
  getCachedE2eePlaintextSync,
} from '../../lib/e2ee/e2eePlaintextCache'
import { vault } from '../../lib/e2ee/vault'
import { useVaultState } from '../../hooks/chat/useVaultState'
const EmojiPicker = lazy(() => import('emoji-picker-react'))

export type MessageItemProps = {
  index: number
  message: Message
  previousMessage?: Message
  nextMessage?: Message
  isNearBottom: boolean
  systemGroupCount?: number
}

export function clearE2eePlaintextCache() {
  clearE2eeMemoryCache()
}

const QUICK_REACTIONS = ['❤️', '😆', '😮', '😢', '😠', '👍']

const SYSTEM_ICON_SIZE = 12

function PushpinThumbtackSvg() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      focusable="false"
    >
      {/* Steel needle pointing down-left into the top-right bubble corner */}
      <path
        d="M11.6 12.4L4.2 19.8"
        stroke="#cbd5e1"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M11.6 12.4L4.2 19.8"
        stroke="#64748b"
        strokeWidth="0.9"
        strokeLinecap="round"
        strokeOpacity="0.65"
      />
      {/* Pin collar */}
      <ellipse
        cx="12.6"
        cy="11.4"
        rx="3.2"
        ry="2.2"
        transform="rotate(45 12.6 11.4)"
        fill="#b91c1c"
      />
      {/* Spherical glossy red pinhead */}
      <circle cx="15.2" cy="8.8" r="5.1" fill="#ef4444" />
      <circle cx="15.2" cy="8.8" r="5.1" stroke="#b91c1c" strokeWidth="0.8" strokeOpacity="0.55" />
      <ellipse
        cx="13.6"
        cy="7"
        rx="1.8"
        ry="1.15"
        transform="rotate(-32 13.6 7)"
        fill="#ffffff"
        fillOpacity="0.72"
      />
    </svg>
  )
}

function renderSystemMessageIcon(kind: SystemMessageKind) {
  switch (kind) {
    case 'group-create':
      return <Users size={SYSTEM_ICON_SIZE} strokeWidth={2.1} />
    case 'member-add':
      return <UserPlus size={SYSTEM_ICON_SIZE} strokeWidth={2.1} />
    case 'member-remove':
    case 'declined':
      return <UserMinus size={SYSTEM_ICON_SIZE} strokeWidth={2.1} />
    case 'role-promote':
      return <ShieldCheck size={SYSTEM_ICON_SIZE} strokeWidth={2.1} />
    case 'role-demote':
      return <ShieldAlert size={SYSTEM_ICON_SIZE} strokeWidth={2.1} />
    case 'pin':
      return <Pin size={SYSTEM_ICON_SIZE} strokeWidth={2.1} />
    case 'edit':
      return <Pencil size={SYSTEM_ICON_SIZE} strokeWidth={2.1} />
    case 'poll':
      return <BarChart3 size={SYSTEM_ICON_SIZE} strokeWidth={2.1} />
    case 'security':
      return <Lock size={SYSTEM_ICON_SIZE} strokeWidth={2.1} />
    default:
      return <Info size={SYSTEM_ICON_SIZE} strokeWidth={2.1} />
  }
}

function isJumboEmojiText(text: string): boolean {
  const trimmed = (text || '').trim()
  if (!trimmed || trimmed.length > 24) return false
  if (/[a-zA-Z0-9@#]/.test(trimmed)) return false
  const stripped = trimmed.replace(/\s+/g, '')
  if (!stripped) return false
  // Match 1 to 3 extended pictographic emoji clusters
  const emojiMatches = stripped.match(/(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)/gu)
  if (!emojiMatches || emojiMatches.length < 1 || emojiMatches.length > 3) return false
  return emojiMatches.join('') === stripped
}

export const MessageItem = memo(function MessageItem(props: MessageItemProps) {
  const { t, i18n } = useTranslation('panels')
  const locale = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en') ? 'en-US' : 'vi-VN'
  const isEnglish = locale.startsWith('en')
  const { theme: appTheme } = useTheme()
  const {
    message: originalMessage,
    previousMessage,
    nextMessage,
    isNearBottom,
    systemGroupCount: systemGroupCountProp = 1,
  } = props;
  const { 
    currentUserId, editingMessageId, busyMessageId, editingText, 
    openActionMenuId, openReactionPickerId, searchMatches, 
    activeSearchMessageId, focusedMessageId, activeConversation, members,
    showReadReceipts = true, unreadAnchorMessageId = '', isMultiSelectMode = false,
    selectedMessageIds, canManageGroup = false,
    activeCommentMessageId = '', receiptState,
  } = useChatState()

  const { 
    startReplying, startForwarding, handleDeleteForMe, onRequestRemoveMessage, handleReport, 
    handleTogglePin, onRetryMessage, onDiscardFailedMessage, handleToggleReaction, startEditing, cancelEditing, 
    setEditingText, handleEditSubmit, onVotePoll, onClosePoll, onToggleSelectMessage, onStartMultiSelect, onOpenComments, onResetE2eeSession
  } = useMessageActions()

  const isRecalled = isMessageRecalled(originalMessage)
  const vaultState = useVaultState()
  const localAttachmentVersion = useLocalAttachmentVersion()
  const secretMessage = Boolean(!isRecalled && (originalMessage.isE2ee || activeConversation?.type === 'secret'))
  const vaultOpen = vaultState.status === 'unlocked' && vaultState.accountId === String(currentUserId)
  const lockedText = t('e2eeLockedPlaceholder', {
    defaultValue: '[Mở kho cục bộ để đọc tin nhắn bí mật]',
  })
  const [showFullEmojiPicker, setShowFullEmojiPicker] = useState(false)
  const [isDecryptFailed, setIsDecryptFailed] = useState(false)
  const [decryptRetryKey, setDecryptRetryKey] = useState(0)
  const longPressTimerRef = useRef<number | null>(null)
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null)
  const moreButtonRef = useRef<HTMLButtonElement | null>(null)
  const recalledMoreButtonRef = useRef<HTMLButtonElement | null>(null)
  const reactionButtonRef = useRef<HTMLButtonElement | null>(null)
  const isActionMenuOpen = openActionMenuId === originalMessage.id
  const isReactionPickerOpen = openReactionPickerId === originalMessage.id
  const hasOpenMessageMenu = isActionMenuOpen || isReactionPickerOpen
  const [decryptedText, setDecryptedText] = useState(() =>
    isRecalled
      ? ''
      : originalMessage.isE2ee
        ? (getCachedE2eePlaintextSync(currentUserId, originalMessage.id)
          ?? t('e2eeDecrypting', { defaultValue: 'Đang giải mã' }))
        : originalMessage.text,
  )

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current)
        longPressTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (isRecalled) {
      setIsDecryptFailed(false)
      setDecryptedText('')
      return
    }
    if (secretMessage && !vaultOpen) {
      setIsDecryptFailed(false)
      setDecryptedText(lockedText)
      return
    }
    if (!originalMessage.isE2ee) {
      setIsDecryptFailed(false)
      setDecryptedText(secretMessage
        ? (isEnglish ? '[Unsupported secret message format]' : '[Định dạng tin bí mật chưa được hỗ trợ]')
        : originalMessage.text)
      return
    }

    let cancelled = false
    const snapshot = vault.snapshot()
    setIsDecryptFailed(false)
    setDecryptedText(t('e2eeDecrypting', { defaultValue: 'Đang giải mã' }))

    const memHit = getCachedE2eePlaintextSync(currentUserId, originalMessage.id)
    if (memHit !== undefined) {
      setDecryptedText(memHit)
      return
    }

    void (async () => {
      const persistedHit = await getCachedE2eePlaintext(currentUserId, originalMessage.id)
      if (cancelled) return
      vault.assertSnapshot(snapshot)
      if (persistedHit !== undefined) {
        setDecryptedText(persistedHit)
        return
      }

      if (originalMessage.author === 'them' && originalMessage.senderId && originalMessage.e2eeType !== undefined) {
        try {
          const { e2eeEngine } = await import('../../lib/e2ee/E2EEEngine')
          const plaintext = await e2eeEngine.decryptMessage(
            originalMessage.senderId,
            originalMessage.e2eeType,
            originalMessage.text,
            originalMessage.id,
          )
          vault.assertSnapshot(snapshot)
          if (!cancelled) {
            setIsDecryptFailed(false)
            setDecryptedText(plaintext)
          }
        } catch (err) {
          if (!cancelled && vault.isUnlocked()) {
            setIsDecryptFailed(true)
            setDecryptedText(t('e2eeDecryptFailed', { defaultValue: '[Lỗi giải mã: Khóa không khớp]' }))
          }
        }
        return
      }

      if (originalMessage.author === 'me' && (originalMessage.state === 'sending' || originalMessage.state === 'failed')) {
        setDecryptedText(originalMessage.text)
        return
      }
      setDecryptedText(t('e2eeOwnSecretMessage', { defaultValue: '[Tin nhắn bí mật của bạn]' }))
    })().catch(() => {
      if (!cancelled && vault.isUnlocked()) {
        setIsDecryptFailed(true)
        setDecryptedText(t('e2eeDecryptFailed', { defaultValue: '[Không thể đọc kho bí mật]' }))
      }
    })

    return () => {
      cancelled = true
    }
  }, [originalMessage, currentUserId, decryptRetryKey, t, vaultState, secretMessage, vaultOpen, lockedText, isRecalled])

  // Mask synchronously: effect cleanup alone can render one stale plaintext frame.
  const message = isRecalled
    ? {
        ...originalMessage,
        text: '',
        isRecalled: true,
        replyTo: null,
        attachments: [],
        reactions: [],
        mentions: [],
        metadata: undefined,
        poll: undefined,
      }
    : {
        ...originalMessage,
        text: secretMessage && !vaultOpen ? lockedText : decryptedText,
        replyTo: secretMessage ? undefined : originalMessage.replyTo,
        attachments: secretMessage ? undefined : originalMessage.attachments,
        metadata: secretMessage ? undefined : originalMessage.metadata,
        poll: secretMessage ? undefined : originalMessage.poll,
      }
  const isSecretOrE2ee = Boolean(!isRecalled && (originalMessage.isE2ee || activeConversation?.type === 'secret'))
  const isPlaceholderSecretText =
    !isRecalled &&
    originalMessage.isE2ee &&
    (decryptedText === t('e2eeOwnSecretMessage', { defaultValue: '[Tin nhắn bí mật của bạn]' }) ||
      decryptedText === t('e2eeDecrypting', { defaultValue: 'Đang giải mã' }))
  const canCopyText = !isRecalled && Boolean(message.text) && !isDecryptFailed && !isPlaceholderSecretText && (!secretMessage || vaultOpen)
  
  const canShowRead = showReadReceipts && !activeConversation?.restricted
  const seenByMembers = canShowRead
    ? receiptState?.seenByMessageId.get(message.id) ?? []
    : []
  const receiptStatusToShow = receiptState?.statusToShowByMessageId.get(message.id) ?? null
  const hasSeenReceipts = seenByMembers.length > 0
  const isSelectedForMulti = Boolean(isMultiSelectMode && selectedMessageIds?.has(message.id))
  const isJumboEmoji =
    !isRecalled &&
    message.type !== 'poll' &&
    !message.replyTo &&
    (!message.attachments || message.attachments.length === 0) &&
    isJumboEmojiText(message.text)
  
  const { 
    getDateDividerLabel, isSameMessageGroup, messageRefs, renderCallMessage, 
    renderHighlightedText, shouldRenderMessageText, renderReplyPreview, 
    getMessageStateLabel, formatMessageTime, renderAttachments, renderReactions, 
    setOpenActionMenuId, setOpenReactionPickerId 
  } = useChatUI()
            const dateDividerLabel = getDateDividerLabel(message, previousMessage)
            const myNumericUserId = members?.find((m) => m.id === currentUserId)?.userId
            const isCallMsg = (msg: Message | undefined) => msg?.author === 'system' && isCallSystemText(msg.text)
            const isCallMessage = isCallMsg(message)
            const getEffectiveAuthor = (msg: Message | undefined) => {
              if (!msg) return undefined
              if (isCallMsg(msg)) {
                if (typeof msg.senderId === 'number' && typeof myNumericUserId === 'number') {
                  return msg.senderId === myNumericUserId ? 'me' : 'them'
                }
                const text = msg.text || ''
                const isMyCall = text.includes('Đã hủy') || text.includes('gọi đi')
                return isMyCall ? 'me' : 'them'
              }
              return msg.author
            }
            
            const effectiveAuthor = getEffectiveAuthor(message)
            const prevEffectiveAuthor = getEffectiveAuthor(previousMessage)
            const nextEffectiveAuthor = getEffectiveAuthor(nextMessage)

            const hasVisualSeparatorAbove =
              Boolean(dateDividerLabel) ||
              Boolean(unreadAnchorMessageId && unreadAnchorMessageId === message.id)
            const hasVisualSeparatorBelow = Boolean(
              nextMessage &&
                (Boolean(getDateDividerLabel(nextMessage, message)) ||
                  (unreadAnchorMessageId && unreadAnchorMessageId === nextMessage.id)),
            )

            const isPollOrPrevPoll = message.type === 'poll' || previousMessage?.type === 'poll'
            const isPollOrNextPoll = message.type === 'poll' || nextMessage?.type === 'poll'
            const isGroupedWithPrevious =
              !hasVisualSeparatorAbove &&
              !isPollOrPrevPoll &&
              isSameMessageGroup(message, previousMessage) &&
              effectiveAuthor === prevEffectiveAuthor
            const isGroupedWithNext =
              !hasVisualSeparatorBelow &&
              !isPollOrNextPoll &&
              isSameMessageGroup(message, nextMessage) &&
              effectiveAuthor === nextEffectiveAuthor
            const shouldShowAvatar = effectiveAuthor === 'them' && !isGroupedWithNext

            const isSystem = effectiveAuthor === 'system'
            const systemGroupCount = isSystem ? systemGroupCountProp : 1
            const hasOnlyImageAttachments =
              !isRecalled &&
              Boolean(message.attachments && message.attachments.length > 0) &&
              message.attachments!.every((att) => att.type === 'image' && !att.viewOnce)
            const isImageOnlyMessage =
              !isRecalled &&
              !isCallMessage &&
              !(message.type === 'poll' && Boolean(message.poll)) &&
              !shouldRenderMessageText(message) &&
              editingMessageId !== message.id &&
              hasOnlyImageAttachments
            const shouldShowExternalHeader =
              effectiveAuthor !== 'me' && !isImageOnlyMessage && !isGroupedWithPrevious
            const hasReactions = Boolean(message.reactions && message.reactions.length > 0)
            const showEditedLabel = Boolean(message.isEdited && !isCallMessage && !isImageOnlyMessage)
            const showOutgoingStatus = Boolean(
              effectiveAuthor === 'me' &&
                !isCallMessage &&
                receiptStatusToShow !== null &&
                (!isImageOnlyMessage || receiptStatusToShow === 'sending' || receiptStatusToShow === 'failed'),
            )
            const showFooterRow = !isRecalled && hasReactions
            const showExternalStatus = !isRecalled && (showEditedLabel || showOutgoingStatus)
            const activeDeviceUserId = resolveActiveDeviceUserId(currentUserId)
            void localAttachmentVersion
            const menuDownloadAttachments =
              !isRecalled && message.attachments?.length
                ? message.attachments.filter((att) => {
                    if (att.viewOnce) return false
                    const safeUrl = toSafeUrl(att.url, { allowRelativeUploads: true })
                    if (!safeUrl) return false
                    if (att.type === 'image') return true
                    return !getLocalAttachmentStatus(activeDeviceUserId, att)
                  })
                : []

            const canLongPressRemove =
              !isSystem &&
              !isCallMessage &&
              !isMultiSelectMode &&
              editingMessageId !== message.id &&
              !busyMessageId &&
              canRemoveMessageForSelf(message)

            const cancelLongPress = () => {
              if (longPressTimerRef.current !== null) {
                window.clearTimeout(longPressTimerRef.current)
                longPressTimerRef.current = null
              }
              longPressOriginRef.current = null
            }

            const handleBubbleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
              if (!canLongPressRemove || event.touches.length !== 1) return
              const touch = event.touches[0]
              longPressOriginRef.current = { x: touch.clientX, y: touch.clientY }
              cancelLongPress()
              longPressOriginRef.current = { x: touch.clientX, y: touch.clientY }
              longPressTimerRef.current = window.setTimeout(() => {
                longPressTimerRef.current = null
                longPressOriginRef.current = null
                if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                  navigator.vibrate(15)
                }
                onRequestRemoveMessage(message)
              }, 450)
            }

            const handleBubbleTouchMove = (event: TouchEvent<HTMLDivElement>) => {
              if (!longPressOriginRef.current || longPressTimerRef.current === null) return
              const touch = event.touches[0]
              if (!touch) {
                cancelLongPress()
                return
              }
              const dx = Math.abs(touch.clientX - longPressOriginRef.current.x)
              const dy = Math.abs(touch.clientY - longPressOriginRef.current.y)
              if (dx > 10 || dy > 10) {
                cancelLongPress()
              }
            }

            const recalledPlaceholderText = isRecalled
              ? formatRecalledMessagePlaceholder(
                  {
                    isOwnMessage: effectiveAuthor === 'me',
                    senderName: message.senderName || activeConversation.name,
                  },
                  (key, opts) => t(key, opts),
                )
              : ''

            const systemVisual = isSystem ? classifySystemMessageVisual(message.text) : null
            const isPinnedMessage = Boolean(message.isPinned && !isRecalled)
            const isPinNoticeMessage = Boolean(
              !isRecalled && !message.attachments?.length && isPinNoticeText(message.text),
            )
            const isCompactSpacing = isGroupedWithPrevious || (isSystem && prevEffectiveAuthor === 'system')

            return (
              <div key={message.id} style={{ paddingTop: isCompactSpacing ? '6px' : '14px', display: 'flex', flexDirection: 'column' }}>
                {dateDividerLabel ? (
                  <div className="day-divider message-time-divider">
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Calendar size={14} />
                      {dateDividerLabel}
                    </span>
                  </div>
                ) : null}
                {unreadAnchorMessageId && unreadAnchorMessageId === message.id ? (
                  <div className="unread-messages-divider" role="separator">
                    <span>{t('unreadMessagesSeparator', { defaultValue: 'Tin nhắn chưa đọc' })}</span>
                  </div>
                ) : null}
                <div
                  role={isMultiSelectMode && !isSystem && !isCallMessage ? 'checkbox' : undefined}
                  aria-checked={isMultiSelectMode && !isSystem && !isCallMessage ? isSelectedForMulti : undefined}
                  tabIndex={isMultiSelectMode && !isSystem && !isCallMessage ? 0 : undefined}
                  onClick={() => {
                    if (isMultiSelectMode && !isSystem && !isCallMessage) {
                      onToggleSelectMessage?.(message.id)
                    }
                  }}
                  onKeyDown={(e) => {
                    if (!isMultiSelectMode || isSystem || isCallMessage) return
                    if (e.target !== e.currentTarget) return
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onToggleSelectMessage?.(message.id)
                    }
                  }}
                  className={[
                    effectiveAuthor === 'system'
                      ? 'message-row system-message-row'
                      : effectiveAuthor === 'me'
                        ? 'message-row outgoing'
                        : 'message-row',
                    isGroupedWithPrevious ? 'is-grouped-with-previous' : 'is-group-start',
                    isGroupedWithNext ? 'is-grouped-with-next' : 'is-group-end',
                    searchMatches.some((match) => match.id === message.id) ? 'is-search-match' : '',
                    activeSearchMessageId === message.id ? 'is-search-active' : '',
                    focusedMessageId === message.id ? 'is-focused-message' : '',
                    activeCommentMessageId === message.id ? 'has-active-comments' : '',
                    isSelectedForMulti ? 'is-multi-selected' : '',
                    hasOpenMessageMenu ? 'is-menu-open' : '',
                    isPinnedMessage ? 'is-pinned' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  ref={(node) => {
                    messageRefs.current[message.id] = node
                  }}
                >
                  {effectiveAuthor === 'system' ? (
                      <div className={`system-message is-tone-${systemVisual?.tone ?? 'neutral'} is-kind-${systemVisual?.kind ?? 'info'}`}>
                        <span className="system-message-inner">
                          {systemVisual && (
                            <span className="system-message-icon" aria-hidden="true">
                              {renderSystemMessageIcon(systemVisual.kind)}
                            </span>
                          )}
                          <span className="system-message-text">
                            {renderHighlightedText(message)}
                          </span>
                          {systemGroupCount > 1 && (
                            <span className="system-message-count">
                              x{systemGroupCount}
                            </span>
                          )}
                        </span>
                      </div>
                  ) : (
                    <>
                      {isMultiSelectMode && !isCallMessage ? (
                        <button
                          type="button"
                          className={`message-select-checkbox ${isSelectedForMulti ? 'is-checked' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            onToggleSelectMessage?.(message.id)
                          }}
                          aria-label={t('selectMessageAria', { defaultValue: 'Chọn tin nhắn' })}
                        >
                          {isSelectedForMulti ? <Check size={13} /> : null}
                        </button>
                      ) : null}
                      {effectiveAuthor === 'them' ? (
                        <span className={shouldShowAvatar ? 'avatar-wrap message-avatar-wrap' : 'avatar-wrap message-avatar-wrap is-hidden'}>
                          <AvatarFallback
                            className="message-avatar"
                            name={message.senderName || activeConversation.name}
                            src={message.senderAvatar || activeConversation.avatar}
                          />
                          {((activeConversation.type === 'direct' || activeConversation.type === 'secret')
                            ? activeConversation.presence
                            : activeConversation.members?.find(
                                (m) => m.fullName === (message.senderName || activeConversation.name)
                              )?.presence) === 'online' && (
                            <span 
                              className="presence-dot online" 
                              style={{ bottom: '-1px', right: '-1px', width: '10px', height: '10px', borderWidth: '1.5px' }} 
                            />
                          )}
                        </span>
                      ) : null}
                      <div className="message-bubble-stack">
                        {shouldShowExternalHeader ? (
                          <span className="message-sender-name is-external">
                            <span>{message.senderName || activeConversation.name}</span>
                            <VerifiedBadge
                              verified={message.senderVerifiedBadge}
                              role={activeConversation.type === 'group' ? undefined : activeConversation.userRole}
                              size="xs"
                            />
                            <span className="message-header-time-sep" aria-hidden="true">·</span>
                            <span className="message-header-time">{formatMessageTime(message)}</span>
                          </span>
                        ) : null}
                        {isPinnedMessage ? (
                          <span className={`message-pin-label${effectiveAuthor === 'me' ? ' is-outgoing' : ''}`}>
                            {t('pinnedLabel')}
                          </span>
                        ) : null}
                        <div className="message-bubble-line">
                      <div 
                        className={`message-bubble ${isPinnedMessage ? 'is-pinned' : ''} ${isRecalled ? 'is-recalled' : ''} ${isPinNoticeMessage ? 'is-pin-notice' : ''} ${(!isRecalled && ((!shouldRenderMessageText(message) && message.attachments && message.attachments.length > 0) || isCallMsg(message) || (message.type === 'poll' && Boolean(message.poll)))) ? 'media-only' : ''} ${isImageOnlyMessage ? 'image-only' : ''} ${isCallMsg(message) ? 'call-only' : ''} ${!isRecalled && message.type === 'poll' && Boolean(message.poll) ? 'poll-only' : ''} ${isJumboEmoji ? 'is-jumbo-emoji' : ''}`}
                        style={!isRecalled && (isCallMsg(message) || (message.type === 'poll' && Boolean(message.poll)) || isImageOnlyMessage) ? { padding: 0, background: 'transparent', border: 'none', boxShadow: 'none' } : undefined}
                        title={isImageOnlyMessage || !shouldShowExternalHeader ? formatMessageTime(message) : undefined}
                        onTouchStart={handleBubbleTouchStart}
                        onTouchMove={handleBubbleTouchMove}
                        onTouchEnd={cancelLongPress}
                        onTouchCancel={cancelLongPress}
                      >
                        {isPinnedMessage && editingMessageId !== message.id ? (
                          <span className="message-pin-thumbtack" aria-hidden="true">
                            <PushpinThumbtackSvg />
                          </span>
                        ) : null}
                        {isRecalled ? (
                          <p className="message-recalled-text">{recalledPlaceholderText}</p>
                        ) : editingMessageId === message.id ? (
                          <form
                            className="message-edit-form"
                            onSubmit={(event) => handleEditSubmit(event, message)}
                          >
                            <input
                              aria-label={t('editMessageAria')}
                              autoFocus
                              disabled={busyMessageId === message.id}
                              onChange={(event) => setEditingText(event.target.value)}
                              value={editingText}
                            />
                            <button
                              aria-label={t('saveMessageAria')}
                              className="message-action-button"
                              disabled={!editingText.trim() || busyMessageId === message.id}
                              title={t('saveMessageAria')}
                              type="submit"
                            >
                              <Check size={15} />
                            </button>
                            <button
                              aria-label={t('cancelTitle')}
                              className="message-action-button"
                              disabled={busyMessageId === message.id}
                              onClick={cancelEditing}
                              title={t('cancelTitle')}
                              type="button"
                            >
                              <X size={15} />
                            </button>
                          </form>
                        ) : (
                          <>
                            {message.replyTo ? renderReplyPreview(message.replyTo) : null}
                            <StoryReplyCard message={message} />
                            {message.type === 'poll' && message.poll ? (
                              <PollMessage 
                                message={message}
                                currentUserId={currentUserId || ''}
                                members={members?.length ? members : (activeConversation.members || [])}
                                canClosePoll={message.author === 'me' || Boolean(canManageGroup)}
                                onVote={onVotePoll || (() => {})}
                                onClosePoll={onClosePoll}
                              />
                            ) : isCallMsg(message) ? (
                              renderCallMessage(message)
                            ) : shouldRenderMessageText(message) ? (
                              <>
                                {isJumboEmoji && isDefaultLikeEmoji(message.text) ? (
                                  <span className="message-like-jumbo">
                                    <LikeIcon size={54} variant="message" title={t('quickSendTitle')} />
                                  </span>
                                ) : (
                                  <p>{renderHighlightedText(message)}</p>
                                )}
                                {isDecryptFailed && onResetE2eeSession ? (
                                  <button
                                    className="e2ee-reset-session-inline-btn"
                                    onClick={async (event) => {
                                      event.stopPropagation()
                                      await onResetE2eeSession(originalMessage.senderId)
                                      setDecryptRetryKey((prev) => prev + 1)
                                    }}
                                    type="button"
                                  >
                                    <RefreshCw size={12} aria-hidden="true" />
                                    <span>{t('resetE2eeSessionBtn', { defaultValue: 'Làm mới phiên mã hóa' })}</span>
                                  </button>
                                ) : null}
                                {(() => {
                                  if (!message.text || originalMessage.isE2ee || activeConversation?.type === 'secret') {
                                    return null
                                  }
                                  if (message.metadata?.linkPreviewDisabled === true) {
                                    return null
                                  }
                                  const firstUrl = extractFirstUrl(message.text)
                                  if (!firstUrl) return null
                                  return (
                                    <div className="message-link-previews">
                                      <LinkPreview
                                        key={firstUrl}
                                        url={firstUrl}
                                        initialData={message.metadata?.linkPreview || null}
                                      />
                                    </div>
                                  )
                                })()}
                              </>
                            ) : null}
                            {renderAttachments(message)}
                          </>
                        )}
                        {showFooterRow ? (
                        <div className="message-footer-row">
                          {renderReactions(message)}
                        </div>
                        ) : null}
                      </div>

                      {isRecalled && !isMultiSelectMode && canRemoveMessageForSelf(message) ? (
                        <span className={`message-actions${isActionMenuOpen ? ' is-menu-open' : ''}`}>
                          <button
                            ref={recalledMoreButtonRef}
                            className={`message-more-button${isActionMenuOpen ? ' is-active' : ''}`}
                            aria-haspopup="menu"
                            aria-expanded={isActionMenuOpen}
                            disabled={Boolean(busyMessageId)}
                            onClick={() => {
                              setOpenReactionPickerId('')
                              setOpenActionMenuId((current) =>
                                current === message.id ? '' : message.id,
                              )
                            }}
                            title={t('messageOptionsTitle')}
                            aria-label={t('messageOptionsTitle')}
                            type="button"
                          >
                            <MoreHorizontal size={18} />
                          </button>
                          <ChatFloatingMenu
                            isOpen={isActionMenuOpen}
                            anchorRef={recalledMoreButtonRef}
                            onClose={() => setOpenActionMenuId('')}
                            className="message-action-menu"
                            ariaLabel={t('messageOptionsTitle')}
                            align={effectiveAuthor === 'me' ? 'end' : 'start'}
                            gap={6}
                          >
                            <button
                              className="is-danger"
                              disabled={Boolean(busyMessageId)}
                              onClick={() => onRequestRemoveMessage(message)}
                              type="button"
                            >
                              <Trash2 size={14} />
                              <span>{t('removeForYouTitle', { defaultValue: 'Gỡ ở phía bạn' })}</span>
                            </button>
                          </ChatFloatingMenu>
                        </span>
                      ) : null}

                      {!isRecalled && editingMessageId !== message.id && !['sending', 'failed'].includes(message.state ?? '') && isCallMessage && !isMultiSelectMode ? (
                        <span className={`message-actions message-call-actions${message.reportedByMe ? ' has-reported' : ''}`}>
                          {effectiveAuthor !== 'me' ? (
                            <button
                              className={`message-more-button message-call-report-btn${message.reportedByMe ? ' is-reported' : ''}`}
                              disabled={Boolean(busyMessageId) || Boolean(message.reportedByMe)}
                              aria-disabled={Boolean(message.reportedByMe) || undefined}
                              onClick={() => handleReport(message)}
                              title={
                                message.reportedByMe
                                  ? t('reportCallAlreadyReported', {
                                      defaultValue: 'Bạn đã báo cáo cuộc gọi này trước đó',
                                    })
                                  : t('reportCallBtn', { defaultValue: 'Báo cáo cuộc gọi' })
                              }
                              aria-label={
                                message.reportedByMe
                                  ? t('callReportedBtn', { defaultValue: 'Đã báo cáo cuộc gọi' })
                                  : t('reportCallBtn', { defaultValue: 'Báo cáo cuộc gọi' })
                              }
                              type="button"
                            >
                              {message.reportedByMe ? (
                                <Check size={15} aria-hidden="true" />
                              ) : (
                                <Flag size={15} aria-hidden="true" />
                              )}
                            </button>
                          ) : null}
                          <button
                            className="message-more-button message-call-delete-btn"
                            disabled={Boolean(busyMessageId)}
                            onClick={() => handleDeleteForMe(message)}
                            title={t('deleteForMeBtn')}
                            aria-label={t('deleteForMeBtn')}
                            type="button"
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </span>
                      ) : null}

                      {!isRecalled && editingMessageId !== message.id && !['sending', 'failed'].includes(message.state ?? '') && !isCallMessage ? (
                        <span className={`message-actions${hasOpenMessageMenu ? ' is-menu-open' : ''}`}>
                          <button
                            className="message-more-button"
                            disabled={Boolean(busyMessageId)}
                            onClick={() => startReplying(message)}
                            title={t('replyTitle')}
                            type="button"
                          >
                            <Reply size={17} />
                          </button>
                          {!isSecretOrE2ee ? (
                            <button
                              className="message-more-button"
                              disabled={Boolean(busyMessageId)}
                              onClick={() => startForwarding(message)}
                              title={t('forwardTitle')}
                              type="button"
                            >
                              <SendHorizontal size={17} />
                            </button>
                          ) : null}
                          <button
                            ref={reactionButtonRef}
                            className={`message-more-button${isReactionPickerOpen ? ' is-active' : ''}`}
                            aria-haspopup="dialog"
                            aria-expanded={isReactionPickerOpen}
                            disabled={Boolean(busyMessageId)}
                            onClick={() => {
                              setOpenActionMenuId('')
                              setShowFullEmojiPicker(false)
                              setOpenReactionPickerId((current) =>
                                current === message.id ? '' : message.id,
                              )
                            }}
                            title="Reaction"
                            type="button"
                          >
                            <Smile size={17} />
                          </button>
                          <ChatFloatingMenu
                            isOpen={isReactionPickerOpen}
                            anchorRef={reactionButtonRef}
                            onClose={() => {
                              setShowFullEmojiPicker(false)
                              setOpenReactionPickerId('')
                            }}
                            className={[
                              'reaction-picker',
                              effectiveAuthor !== 'me' ? 'reaction-picker-incoming' : '',
                              isNearBottom ? 'open-upwards' : '',
                            ].filter(Boolean).join(' ')}
                            role="dialog"
                            ariaLabel="Reaction"
                            side={effectiveAuthor === 'me' ? 'inline-start' : 'inline-end'}
                            preferredVertical="center"
                            gap={8}
                            enableMenuKeyboardNav={false}
                          >
                            <span className="quick-reaction-bar">
                              {QUICK_REACTIONS.map((emoji) => (
                                <button
                                  key={emoji}
                                  type="button"
                                  className="quick-reaction-btn"
                                  onClick={() => {
                                    setShowFullEmojiPicker(false)
                                    handleToggleReaction(message.id, emoji)
                                  }}
                                >
                                  {emoji}
                                </button>
                              ))}
                              <button
                                type="button"
                                className="quick-reaction-btn quick-reaction-more"
                                onClick={() => setShowFullEmojiPicker((prev) => !prev)}
                                title={t('moreEmojiTitle', { defaultValue: 'Thêm biểu cảm' })}
                              >
                                <Plus size={15} />
                              </button>
                            </span>
                            {showFullEmojiPicker ? (
                              <Suspense
                                fallback={
                                  <span className="reaction-picker-loading">
                                    {i18n.language?.toLowerCase().startsWith('en') ? 'Loading' : 'Đang tải'}
                                  </span>
                                }
                              >
                                <EmojiPicker
                                  emojiStyle={'native' as EmojiStyle}
                                  height={300}
                                  lazyLoadEmojis
                                  onEmojiClick={(emojiData) => {
                                    setShowFullEmojiPicker(false)
                                    handleToggleReaction(message.id, emojiData.emoji)
                                  }}
                                  previewConfig={{ showPreview: false }}
                                  searchPlaceHolder={t('emojiSearchPlaceholder')}
                                  skinTonesDisabled
                                  theme={appTheme as Theme}
                                  width={typeof window !== 'undefined' ? Math.min(292, window.innerWidth - 24) : 292}
                                />
                              </Suspense>
                            ) : null}
                          </ChatFloatingMenu>
                          <button
                            ref={moreButtonRef}
                            className={`message-more-button${isActionMenuOpen ? ' is-active' : ''}`}
                            aria-haspopup="menu"
                            aria-expanded={isActionMenuOpen}
                            disabled={Boolean(busyMessageId)}
                            onClick={() => {
                              setOpenReactionPickerId('')
                              setOpenActionMenuId((current) =>
                                current === message.id ? '' : message.id,
                              )
                            }}
                            title={t('messageOptionsTitle')}
                            type="button"
                          >
                            <MoreHorizontal size={18} />
                          </button>
                          <ChatFloatingMenu
                            isOpen={isActionMenuOpen}
                            anchorRef={moreButtonRef}
                            onClose={() => setOpenActionMenuId('')}
                            className="message-action-menu"
                            ariaLabel={t('messageOptionsTitle')}
                            align={effectiveAuthor === 'me' ? 'end' : 'start'}
                            gap={6}
                          >
                              {menuDownloadAttachments.length > 0 && (
                                <button
                                  disabled={Boolean(busyMessageId)}
                                  onClick={() => {
                                    menuDownloadAttachments.forEach((attachment) => {
                                      const safeUrl = toSafeUrl(attachment.url, { allowRelativeUploads: true })
                                      if (!safeUrl) return
                                      const a = document.createElement('a')
                                      a.href = safeUrl
                                      a.download = attachment.name || 'download'
                                      a.target = '_blank'
                                      a.rel = 'noopener noreferrer'
                                      a.click()
                                      recordAttachmentLocal(attachment, 'downloaded', currentUserId)
                                    })
                                    setOpenActionMenuId('')
                                  }}
                                  type="button"
                                >
                                  <Download size={14} />
                                  <span>{t('downloadBtn')}</span>
                                </button>
                              )}
                              {canCopyText && (
                                <button
                                  disabled={Boolean(busyMessageId)}
                                  onClick={() => {
                                    navigator.clipboard.writeText(message.text).catch(() => {})
                                    setOpenActionMenuId('')
                                  }}
                                  type="button"
                                >
                                  <Copy size={14} />
                                  <span>{t('copyBtn')}</span>
                                </button>
                              )}
                              <button
                                disabled={Boolean(busyMessageId)}
                                onClick={() => handleTogglePin(message.id)}
                                type="button"
                              >
                                {message.isPinned ? <PinOff size={14} /> : <Pin size={14} />}
                                <span>{message.isPinned ? t('unpinBtn') : t('pinBtn')}</span>
                              </button>
                              {!isSecretOrE2ee && onOpenComments ? (
                                <button
                                  disabled={Boolean(busyMessageId)}
                                  onClick={() => {
                                    setOpenActionMenuId('')
                                    onOpenComments(message)
                                  }}
                                  type="button"
                                >
                                  <MessageSquare size={14} />
                                  <span>{t('comments.menuAction', { defaultValue: 'Bình luận' })}</span>
                                </button>
                              ) : null}
                              {!isSecretOrE2ee ? (
                                <button
                                  disabled={Boolean(busyMessageId)}
                                  onClick={() => startForwarding(message)}
                                  type="button"
                                >
                                  <SendHorizontal size={14} />
                                  <span>{t('forwardTitle')}</span>
                                </button>
                              ) : null}
                              <button
                                disabled={Boolean(busyMessageId)}
                                onClick={() => onStartMultiSelect?.(message.id)}
                                type="button"
                              >
                                <CheckSquare size={14} />
                                <span>{t('selectMultipleBtn', { defaultValue: 'Chọn nhiều tin nhắn' })}</span>
                              </button>
                              {effectiveAuthor === 'me' ? (
                                <>
                                  {!isSecretOrE2ee ? (
                                    <button
                                      disabled={Boolean(busyMessageId)}
                                      onClick={() => startEditing(message)}
                                      type="button"
                                    >
                                      <Pencil size={14} />
                                      <span>{t('editBtn')}</span>
                                    </button>
                                  ) : null}
                                  <button
                                    className="is-danger"
                                    disabled={Boolean(busyMessageId)}
                                    onClick={() => onRequestRemoveMessage(message)}
                                    type="button"
                                  >
                                    <Trash2 size={14} />
                                    <span>{t('removeOrRecallBtn', { defaultValue: 'Gỡ / Thu hồi' })}</span>
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    className={message.reportedByMe ? 'is-reported' : undefined}
                                    disabled={Boolean(busyMessageId) || Boolean(message.reportedByMe)}
                                    aria-disabled={Boolean(message.reportedByMe) || undefined}
                                    title={
                                      message.reportedByMe
                                        ? t('reportMsgAlreadyReported', {
                                            defaultValue: 'Bạn đã báo cáo tin nhắn này trước đó',
                                          })
                                        : t('reportBtn')
                                    }
                                    onClick={() => handleReport(message)}
                                    type="button"
                                  >
                                    {message.reportedByMe ? <Check size={14} /> : <Flag size={14} />}
                                    <span>
                                      {message.reportedByMe
                                        ? t('reportedBtn', { defaultValue: 'Đã báo cáo' })
                                        : t('reportBtn')}
                                    </span>
                                  </button>
                                <button
                                  className="is-danger"
                                  disabled={Boolean(busyMessageId)}
                                  onClick={() => onRequestRemoveMessage(message)}
                                  type="button"
                                >
                                  <Trash2 size={14} />
                                  <span>{t('removeMsgBtn', { defaultValue: 'Gỡ' })}</span>
                                </button>
                                </>
                              )}
                          </ChatFloatingMenu>
                        </span>
                      ) : null}
                        </div>
                        {showExternalStatus ? (
                          <div
                            className={`message-external-status${effectiveAuthor === 'me' ? ' is-outgoing' : ''}`}
                          >
                            {showEditedLabel ? (
                              <span className="message-edited-label">{t('editedLabel')}</span>
                            ) : null}
                            {showOutgoingStatus ? (
                              <span className="message-status-badge" title={getMessageStateLabel(message)}>
                                {receiptStatusToShow === 'sending' ? (
                                  <>
                                    <Clock className="message-status-icon message-status-sending" size={12} aria-label={t('sending')} />
                                    <span>{t('sending')}</span>
                                  </>
                                ) : receiptStatusToShow === 'failed' ? (
                                  <>
                                    <span className="message-status-failed">{t('sendError', { defaultValue: 'Gửi lỗi' })}</span>
                                    <button
                                      className="message-retry-button"
                                      onClick={() => onRetryMessage(message)}
                                      title={t('retryTitle')}
                                      type="button"
                                    >
                                      {t('retryBtn')}
                                    </button>
                                    {onDiscardFailedMessage ? (
                                      <button
                                        className="message-discard-button"
                                        onClick={() => onDiscardFailedMessage(message.id)}
                                        title={t('discardFailedTitle', { defaultValue: 'Xóa tin nhắn lỗi' })}
                                        type="button"
                                      >
                                        <X size={12} />
                                      </button>
                                    ) : null}
                                  </>
                                ) : receiptStatusToShow === 'seen' ? (
                                  <>
                                    <CheckCheck className="message-status-icon message-status-seen" size={14} aria-label={getMessageStateLabel(message)} />
                                    <span className="message-status-seen-label">{t('statusSeen')}</span>
                                  </>
                                ) : receiptStatusToShow === 'delivered' ? (
                                  <>
                                    <CheckCheck className="message-status-icon message-status-delivered" size={14} aria-label={t('statusReceived')} />
                                    <span>{t('statusReceived')}</span>
                                  </>
                                ) : (
                                  <>
                                    <Check className="message-status-icon message-status-sent" size={14} aria-label={t('statusSent')} />
                                    <span>{t('statusSent')}</span>
                                  </>
                                )}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </>
                  )}
                </div>
                {hasSeenReceipts ? (
                  <div
                    className={`message-read-receipts${seenByMembers.length > 1 ? ' is-group-stack' : ''}`}
                    aria-label={seenByMembers
                      .map((m) => m.nickname || m.fullName || m.handle || t('defaultReaderName', { defaultValue: 'Người dùng' }))
                      .join(', ')}
                  >
                    {seenByMembers.slice(0, MAX_VISIBLE_READ_AVATARS).map((m) => {
                      const formattedReadTime = m.lastReadAt
                        ? new Date(m.lastReadAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
                        : ''
                      const readerName =
                        m.nickname || m.fullName || m.handle || t('defaultReaderName', { defaultValue: 'Người dùng' })
                      const seenTitle = formattedReadTime
                        ? t('seenByAt', {
                            name: readerName,
                            time: formattedReadTime,
                            defaultValue: `Đã xem bởi ${readerName} lúc ${formattedReadTime}`,
                          })
                        : t('seenBy', {
                            name: readerName,
                            defaultValue: `Đã xem bởi ${readerName}`,
                          })

                      return (
                        <div key={String(m.userId ?? m.id)} className="message-read-avatar-wrap" title={seenTitle}>
                          <AvatarFallback
                            className="message-read-avatar"
                            name={readerName}
                            src={m.avatarUrl || ''}
                          />
                        </div>
                      )
                    })}
                    {seenByMembers.length > MAX_VISIBLE_READ_AVATARS ? (
                      <span
                        className="message-read-overflow"
                        title={seenByMembers
                          .slice(MAX_VISIBLE_READ_AVATARS)
                          .map((m) => m.nickname || m.fullName || m.handle || (isEnglish ? 'User' : 'Người dùng'))
                          .join(', ')}
                      >
                        +{seenByMembers.length - MAX_VISIBLE_READ_AVATARS}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                {!isSystem && !isRecalled && !isCallMessage && !isSecretOrE2ee && !['sending', 'failed'].includes(message.state ?? '') && (message.commentCount ?? 0) > 0 && onOpenComments ? (
                  <button
                    className={`message-comments-trigger ${effectiveAuthor === 'me' ? 'is-outgoing' : 'is-incoming'} ${activeCommentMessageId === message.id ? 'is-active' : ''}`}
                    onClick={(event) => {
                      event.stopPropagation()
                      onOpenComments(message)
                    }}
                    type="button"
                  >
                    <MessageSquare size={12} aria-hidden="true" />
                    <span>
                      {t('comments.countLabel', {
                        count: message.commentCount ?? 0,
                        defaultValue: `${message.commentCount ?? 0} bình luận`,
                      })}
                    </span>
                  </button>
                ) : null}
              </div>
  )
})
