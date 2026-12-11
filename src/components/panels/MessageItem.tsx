import { useChatState, useMessageActions, useChatUI } from './ChatContexts'

import { Suspense, lazy, memo, useState, useEffect } from 'react'
import { useTheme } from '../providers/ThemeProvider'
import { MoreHorizontal, RefreshCw, Reply, Pencil, Copy, Pin, Trash2, Check, CheckCheck, Clock, PinOff, Calendar, X, SendHorizontal, Smile, Download, Flag, CheckSquare, Plus } from 'lucide-react'
import type { Message } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import type { EmojiStyle, Theme } from 'emoji-picker-react'
import { PollMessage } from './PollMessage'
import { useTranslation } from 'react-i18next'
import { LinkPreview } from '../ui/LinkPreview'
import { StoryReplyCard } from '../chat/StoryReplyCard'
import { isCallSystemText } from '../../utils/callFormatters'
import { extractUrlsFromText } from '../../utils/urlExtract'
import {
  clearE2eeMemoryCache,
  getCachedE2eePlaintext,
  getCachedE2eePlaintextSync,
  saveE2eePlaintext,
} from '../../lib/e2ee/e2eePlaintextCache'
const EmojiPicker = lazy(() => import('emoji-picker-react'))

export type MessageItemProps = {
  index: number
  message: Message
  displayMessages: Message[]
}

export function clearE2eePlaintextCache() {
  clearE2eeMemoryCache()
}

const QUICK_REACTIONS = ['❤️', '😆', '😮', '😢', '😠', '👍']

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
  const { index, message: originalMessage, displayMessages } = props;
  const { 
    currentUserId, editingMessageId, busyMessageId, editingText, 
    openActionMenuId, openReactionPickerId, searchMatches, 
    activeSearchMessageId, focusedMessageId, activeConversation, members,
    showReadReceipts = true, unreadAnchorMessageId = '', isMultiSelectMode = false,
    selectedMessageIds, canManageGroup = false,
  } = useChatState()

  const { 
    startReplying, startForwarding, handleDeleteForMe, handleRecall, handleReport, 
    handleTogglePin, onRetryMessage, onDiscardFailedMessage, handleToggleReaction, startEditing, cancelEditing, 
    setEditingText, handleEditSubmit, onVotePoll, onClosePoll, onToggleSelectMessage, onStartMultiSelect, onResetE2eeSession
  } = useMessageActions()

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
    if (!originalMessage.isE2ee) {
      setIsDecryptFailed(false)
      setDecryptedText(originalMessage.text)
      return
    }

    let cancelled = false
    setIsDecryptFailed(false)

    const memHit = getCachedE2eePlaintextSync(currentUserId, originalMessage.id)
    if (memHit !== undefined) {
      setDecryptedText(memHit)
      return
    }

    void (async () => {
      const persistedHit = await getCachedE2eePlaintext(currentUserId, originalMessage.id)
      if (cancelled) return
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
          )
          await saveE2eePlaintext(currentUserId, originalMessage.id, plaintext)
          if (!cancelled) {
            setIsDecryptFailed(false)
            setDecryptedText(plaintext)
          }
        } catch (err) {
          console.error('Failed to decrypt message:', err)
          if (!cancelled) {
            setIsDecryptFailed(true)
            setDecryptedText(t('e2eeDecryptFailed', { defaultValue: '[Lỗi giải mã: Khóa không khớp]' }))
          }
        }
        return
      }

      if (originalMessage.author === 'me') {
        if (originalMessage.text && originalMessage.text.length >= 8 && !originalMessage.text.includes(' ')) {
          setDecryptedText(t('e2eeOwnSecretMessage', { defaultValue: '[Tin nhắn bí mật của bạn]' }))
        } else {
          setDecryptedText(originalMessage.text)
        }
        return
      }

      setDecryptedText(originalMessage.text)
    })()

    return () => {
      cancelled = true
    }
  }, [originalMessage, currentUserId, decryptRetryKey, t])

  const message = { ...originalMessage, text: decryptedText }
  const isSecretOrE2ee = Boolean(originalMessage.isE2ee || activeConversation?.type === 'secret')
  const isPlaceholderSecretText =
    originalMessage.isE2ee &&
    (decryptedText === t('e2eeOwnSecretMessage', { defaultValue: '[Tin nhắn bí mật của bạn]' }) ||
      decryptedText === t('e2eeDecrypting', { defaultValue: 'Đang giải mã...' }))
  const canCopyText = Boolean(message.text) && !isDecryptFailed && !isPlaceholderSecretText
  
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
    isSameLocalDay, parseMessageDate, setOpenActionMenuId, setOpenReactionPickerId 
  } = useChatUI()
            const previousMessage = displayMessages[index - 1]
            const nextMessage = displayMessages[index + 1]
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
            const isNearBottom = index >= displayMessages.length - 4;

            const isSystem = effectiveAuthor === 'system'
            let systemGroupCount = 1
            let isHiddenSystemMessage = false

            if (isSystem) {
              const messageActorKey = message.senderName || ''
              const isSameAsPrev =
                prevEffectiveAuthor === 'system' &&
                previousMessage?.text === message.text &&
                (previousMessage?.senderName || '') === messageActorKey &&
                isSameLocalDay(parseMessageDate(message), parseMessageDate(previousMessage))

              if (isSameAsPrev) {
                isHiddenSystemMessage = true
              } else {
                for (let i = index + 1; i < displayMessages.length; i++) {
                  if (
                    displayMessages[i].author === 'system' &&
                    displayMessages[i].text === message.text &&
                    (displayMessages[i].senderName || '') === messageActorKey &&
                    isSameLocalDay(parseMessageDate(displayMessages[i]), parseMessageDate(message))
                  ) {
                    systemGroupCount++
                  } else {
                    break
                  }
                }
              }
            }

            if (isHiddenSystemMessage) {
              return <div key={message.id} ref={(node) => { messageRefs.current[message.id] = node }} style={{ display: 'none' }} />
            }

            return (
              <div key={message.id} style={{ paddingTop: isGroupedWithPrevious ? '4px' : '14px', display: 'flex', flexDirection: 'column' }}>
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
                  onClick={() => {
                    if (isMultiSelectMode && !isSystem && !isCallMessage) {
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
                    isSelectedForMulti ? 'is-multi-selected' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  ref={(node) => {
                    messageRefs.current[message.id] = node
                  }}
                >
                  {effectiveAuthor === 'system' ? (
                      <div className="system-message">
                        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {renderHighlightedText(message)}
                          {systemGroupCount > 1 && (
                            <span style={{ 
                              fontSize: '11px', 
                              backgroundColor: 'var(--surface-soft)', 
                              color: 'var(--text)',
                              border: '1px solid var(--line)',
                              padding: '2px 6px', 
                              borderRadius: '10px', 
                              marginLeft: '4px',
                              fontWeight: 'bold'
                            }}>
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
                        className={`message-bubble ${(!shouldRenderMessageText(message) && message.attachments && message.attachments.length > 0) || isCallMsg(message) ? 'media-only' : ''} ${isJumboEmoji ? 'is-jumbo-emoji' : ''}`}
                        style={isCallMsg(message) ? { padding: 0, background: 'transparent' } : undefined}
                      >
                        {shouldShowSenderName ? (
                          <span className="message-sender-name">
                            {message.senderName || activeConversation.name}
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
                              className="message-action-button"
                              disabled={!editingText.trim() || busyMessageId === message.id}
                              title={t('saveMessageAria')}
                              type="submit"
                            >
                              <Check size={15} />
                            </button>
                            <button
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
                                members={members || []}
                                canClosePoll={message.author === 'me' || Boolean(canManageGroup)}
                                onVote={onVotePoll || (() => {})}
                                onClosePoll={onClosePoll}
                              />
                            ) : isCallMsg(message) ? (
                              renderCallMessage(message)
                            ) : shouldRenderMessageText(message) ? (
                              <>
                                <p>{renderHighlightedText(message)}</p>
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
                                  const uniqueUrls = extractUrlsFromText(message.text).slice(0, 3)
                                  if (uniqueUrls.length === 0) return null
                                  return (
                                    <div className="message-link-previews" style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
                                      {uniqueUrls.map((url) => (
                                        <LinkPreview key={url} url={url} />
                                      ))}
                                    </div>
                                  )
                                })()}
                              </>
                            ) : null}
                            {renderAttachments(message)}
                          </>
                        )}
                        <span className="message-time">
                          {formatMessageTime(message)}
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
                        {renderReactions(message)}
                      </div>
                      
                      {hasSeenReceipts && effectiveAuthor === 'me' ? (
                        <div className="message-read-receipts" style={{
                          display: 'flex',
                          justifyContent: 'flex-end',
                          alignItems: 'center',
                          gap: '3px',
                          marginTop: '3px',
                          paddingRight: '2px'
                        }}>
                          {seenByMembers.slice(0, 4).map(m => {
                            const formattedReadTime = m.lastReadAt
                              ? new Date(m.lastReadAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
                              : ''
                            const readerName = m.fullName || m.handle || (isEnglish ? 'User' : 'Người dùng')
                            const seenTitle = formattedReadTime
                              ? (isEnglish ? `Seen by ${readerName} at ${formattedReadTime}` : `Đã xem bởi ${readerName} lúc ${formattedReadTime}`)
                              : (isEnglish ? `Seen by ${readerName}` : `Đã xem bởi ${readerName}`)

                            return (
                              <div key={m.userId} title={seenTitle}>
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
                              title={seenByMembers.slice(4).map((m) => m.fullName || m.handle || 'Người dùng').join(', ')}
                            >
                              +{seenByMembers.length - 4}
                            </span>
                          ) : null}
                        </div>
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
                                    disabled={Boolean(busyMessageId)}
                                    onClick={() => handleReport(message)}
                                    type="button"
                                  >
                                    <Flag size={14} />
                                    <span>{t('reportBtn')}</span>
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
              </div>
  )
})
