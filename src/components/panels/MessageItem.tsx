import { useChatState, useMessageActions, useChatUI } from './ChatContexts'

import { Suspense, lazy, memo, useState, useEffect } from 'react'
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
import { useTranslation } from 'react-i18next'
import { LinkPreview } from '../ui/LinkPreview'
import { StoryReplyCard } from '../chat/StoryReplyCard'
import { isCallSystemText } from '../../utils/callFormatters'
import { extractFirstUrl } from '../../utils/urlExtract'
import { classifySystemMessageVisual, type SystemMessageKind } from '../../utils/systemMessageFormatters'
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
    activeCommentMessageId = '',
  } = useChatState()

  const { 
    startReplying, startForwarding, handleDeleteForMe, handleRecall, handleReport, 
    handleTogglePin, onRetryMessage, onDiscardFailedMessage, handleToggleReaction, startEditing, cancelEditing, 
    setEditingText, handleEditSubmit, onVotePoll, onClosePoll, onToggleSelectMessage, onStartMultiSelect, onOpenComments, onResetE2eeSession
  } = useMessageActions()

  const vaultState = useVaultState()
  const secretMessage = Boolean(originalMessage.isE2ee || activeConversation?.type === 'secret')
  const vaultOpen = vaultState.status === 'unlocked' && vaultState.accountId === String(currentUserId)
  const lockedText = t('e2eeLockedPlaceholder', {
    defaultValue: '[Mở kho cục bộ để đọc tin nhắn bí mật]',
  })
  const [showFullEmojiPicker, setShowFullEmojiPicker] = useState(false)
  const [isDecryptFailed, setIsDecryptFailed] = useState(false)
  const [decryptRetryKey, setDecryptRetryKey] = useState(0)
  const [decryptedText, setDecryptedText] = useState(() =>
    originalMessage.isE2ee
      ? (getCachedE2eePlaintextSync(currentUserId, originalMessage.id)
        ?? t('e2eeDecrypting', { defaultValue: 'Đang giải mã...' }))
      : originalMessage.text,
  )

  useEffect(() => {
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
    setDecryptedText(t('e2eeDecrypting', { defaultValue: 'Đang giải mã...' }))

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
  }, [originalMessage, currentUserId, decryptRetryKey, t, vaultState, secretMessage, vaultOpen, lockedText])

  // Mask synchronously: effect cleanup alone can render one stale plaintext frame.
  const message = { ...originalMessage,
    text: secretMessage && !vaultOpen ? lockedText : decryptedText,
    replyTo: secretMessage ? undefined : originalMessage.replyTo,
    attachments: secretMessage ? undefined : originalMessage.attachments,
    metadata: secretMessage ? undefined : originalMessage.metadata,
    poll: secretMessage ? undefined : originalMessage.poll,
  }
  const isSecretOrE2ee = Boolean(originalMessage.isE2ee || activeConversation?.type === 'secret')
  const isPlaceholderSecretText =
    originalMessage.isE2ee &&
    (decryptedText === t('e2eeOwnSecretMessage', { defaultValue: '[Tin nhắn bí mật của bạn]' }) ||
      decryptedText === t('e2eeDecrypting', { defaultValue: 'Đang giải mã...' }))
  const canCopyText = Boolean(message.text) && !isDecryptFailed && !isPlaceholderSecretText && (!secretMessage || vaultOpen)
  
  const canShowRead = showReadReceipts && !activeConversation?.restricted
  const seenByMembers = (canShowRead ? (members || []) : []).filter(
    (m) => String(m.lastReadMessageId) === String(message.id) && String(m.userId) !== String(currentUserId) && m.id !== currentUserId
  )
  const hasSeenReceipts = seenByMembers.length > 0
  const isSelectedForMulti = Boolean(isMultiSelectMode && selectedMessageIds?.has(message.id))
  const isJumboEmoji =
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

            const isPollOrPrevPoll = message.type === 'poll' || previousMessage?.type === 'poll'
            const isPollOrNextPoll = message.type === 'poll' || nextMessage?.type === 'poll'
            const isGroupedWithPrevious =
              !isPollOrPrevPoll &&
              isSameMessageGroup(message, previousMessage) &&
              effectiveAuthor === prevEffectiveAuthor
            const isGroupedWithNext =
              !isPollOrNextPoll &&
              isSameMessageGroup(message, nextMessage) &&
              effectiveAuthor === nextEffectiveAuthor
            const shouldShowAvatar = effectiveAuthor === 'them' && !isGroupedWithNext
            const shouldShowSenderName = effectiveAuthor === 'them' && !isGroupedWithPrevious

            const isSystem = effectiveAuthor === 'system'
            const systemGroupCount = isSystem ? systemGroupCountProp : 1

            const systemVisual = isSystem ? classifySystemMessageVisual(message.text) : null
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
                      <div 
                        className={`message-bubble ${((!shouldRenderMessageText(message) && message.attachments && message.attachments.length > 0) || isCallMsg(message) || (message.type === 'poll' && Boolean(message.poll))) ? 'media-only' : ''} ${isCallMsg(message) ? 'call-only' : ''} ${message.type === 'poll' && Boolean(message.poll) ? 'poll-only' : ''} ${isJumboEmoji ? 'is-jumbo-emoji' : ''}`}
                        style={isCallMsg(message) || (message.type === 'poll' && Boolean(message.poll)) ? { padding: 0, background: 'transparent', border: 'none', boxShadow: 'none' } : undefined}
                      >
                        {shouldShowSenderName ? (
                          <span className="message-sender-name">
                            <span>{message.senderName || activeConversation.name}</span>
                            <VerifiedBadge
                              verified={message.senderVerifiedBadge}
                              role={activeConversation.type === 'group' ? undefined : activeConversation.userRole}
                              size="xs"
                            />
                          </span>
                        ) : null}
                        {editingMessageId === message.id ? (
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
                            {message.isPinned ? (
                              <span className="message-pin-badge">
                                <Pin size={12} />
                                <span>{t('pinnedLabel')}</span>
                              </span>
                            ) : null}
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
                        <div className="message-footer-row">
                          {renderReactions(message)}
                          {!isCallMessage ? (
                            <span className="message-time">
                              {!(effectiveAuthor === 'me' && message.state === 'seen' && canShowRead)
                                ? formatMessageTime(message)
                                : null}
                            {message.isEdited ? <span>{t('editedLabel')}</span> : null}
                            {effectiveAuthor === 'me' ? (
                              <span className="message-status-badge" title={getMessageStateLabel(message)}>
                                {message.state === 'sending' ? (
                                  <>
                                    <Clock className="message-status-icon message-status-sending" size={12} aria-label={t('sending')} />
                                    <span>{t('sending')}</span>
                                  </>
                                ) : message.state === 'failed' ? (
                                  <>
                                    <span className="message-status-failed">{t('sendError', { defaultValue: 'Gửi lỗi!' })}</span>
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
                                ) : message.state === 'seen' && canShowRead ? (
                                  <>
                                    <CheckCheck className="message-status-icon message-status-seen" size={14} aria-label={getMessageStateLabel(message)} />
                                    <span className="message-status-seen-label">{getMessageStateLabel(message)}</span>
                                  </>
                                ) : message.state === 'seen' || message.state === 'delivered' ? (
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
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {editingMessageId !== message.id && !['sending', 'failed'].includes(message.state ?? '') && isCallMessage && effectiveAuthor === 'me' && !isMultiSelectMode ? (
                        <span className="message-actions message-call-actions">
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

                      {editingMessageId !== message.id && !['sending', 'failed'].includes(message.state ?? '') && !isCallMessage ? (
                        <span className="message-actions">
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
                            className="message-more-button"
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
                          {openReactionPickerId === message.id ? (
                            <span
                              className={[
                                'reaction-picker',
                                message.author !== 'me' ? 'reaction-picker-incoming' : '',
                                isNearBottom ? 'open-upwards' : ''
                              ].filter(Boolean).join(' ')}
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
                                <Suspense fallback={<span className="reaction-picker-loading">...</span>}>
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
                                    width={292}
                                  />
                                </Suspense>
                              ) : null}
                            </span>
                          ) : null}
                          <button
                            className="message-more-button"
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
                          {openActionMenuId === message.id ? (
                            <span className={`message-action-menu ${isNearBottom ? 'open-upwards' : ''}`}>
                              {message.attachments && message.attachments.some(a => a.type === 'image') && (
                                <button
                                  disabled={Boolean(busyMessageId)}
                                  onClick={() => {
                                    message.attachments?.forEach(attachment => {
                                      if (attachment.type === 'image') {
                                        const a = document.createElement('a')
                                        a.href = attachment.url
                                        a.download = attachment.name || 'image'
                                        a.target = '_blank'
                                        a.rel = 'noreferrer'
                                        a.click()
                                      }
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
                                    onClick={() => handleDeleteForMe(message)}
                                    type="button"
                                  >
                                    <Trash2 size={14} />
                                    <span>{t('deleteForMeBtn')}</span>
                                  </button>
                                  <button
                                    className="is-danger"
                                    disabled={Boolean(busyMessageId)}
                                    onClick={() => handleRecall(message)}
                                    type="button"
                                  >
                                    <Trash2 size={14} />
                                    <span>{t('recallBtn')}</span>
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
                                            defaultValue: 'Bạn đã báo cáo tin nhắn này trước đó!',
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
                                  onClick={() => handleDeleteForMe(message)}
                                  type="button"
                                >
                                  <Trash2 size={14} />
                                  <span>{t('deleteForMeBtn')}</span>
                                </button>
                                </>
                              )}
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </>
                  )}
                </div>
                {hasSeenReceipts && effectiveAuthor === 'me' ? (
                  <div className="message-read-receipts">
                    {seenByMembers.slice(0, 4).map((m) => {
                      const formattedReadTime = m.lastReadAt
                        ? new Date(m.lastReadAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
                        : ''
                      const readerName =
                        m.fullName || m.handle || t('defaultReaderName', { defaultValue: 'Người dùng' })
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
                        <div key={m.userId} className="message-read-avatar-wrap" title={seenTitle}>
                          <AvatarFallback
                            className="message-read-avatar"
                            name={m.fullName || m.handle || ''}
                            src={m.avatarUrl || ''}
                          />
                        </div>
                      )
                    })}
                    {seenByMembers.length > 4 ? (
                      <span
                        className="message-read-overflow"
                        title={seenByMembers.slice(4).map((m) => m.fullName || m.handle || (isEnglish ? 'User' : 'Người dùng')).join(', ')}
                      >
                        +{seenByMembers.length - 4}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                {!isSystem && !isCallMessage && !isSecretOrE2ee && !['sending', 'failed'].includes(message.state ?? '') && (message.commentCount ?? 0) > 0 && onOpenComments ? (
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
