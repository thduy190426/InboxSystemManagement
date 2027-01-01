import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import { handlePreventAssetDragStart } from '../../utils/preventAssetDrag'
import {
  ArrowDown,
  Ban,
  Check,
  CheckCheck,
  Clock,
  FileText,
  Lock,
  Maximize2,
  Minus,
  Phone,
  SendHorizontal,
  Smile,
  Users,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Conversation, ConversationMember, Message, TypingUser } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { VerifiedBadge } from '../ui/VerifiedBadge'
import { formatConversationActivityStatus } from '../../utils/presenceFormatters'
import { formatRecalledMessagePlaceholder, isMessageRecalled } from '../../utils/messageRecall'
import { isPinNoticeText } from '../../utils/systemMessageFormatters'
import { formatMiniChatSystemOrCallText } from '../../utils/floatingChatHeads'
import {
  getCachedE2eePlaintext,
  getCachedE2eePlaintextSync,
} from '../../lib/e2ee/e2eePlaintextCache'
import { vault } from '../../lib/e2ee/vault'

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥', '🎉', '🙏']

export type MiniChatPopupProps = {
  conversation: Conversation
  currentUserId?: string
  currentUserName?: string
  currentUserAvatar?: string | null
  messages: Message[]
  members: ConversationMember[]
  typingUsers: TypingUser[]
  isVaultUnlocked: boolean
  isSending: boolean
  dockStyle: CSSProperties
  onSendMessage: (conversationId: string, text: string) => Promise<boolean>
  onExpandConversation: (conversationId: string) => void
  onMinimize: () => void
  onCloseBubble: (conversationId: string) => void
  onMarkRead: (conversationId: string) => void
}

function getCompactMessagePreview(
  message: Message,
  t: (key: string, opts?: any) => string,
  localeLanguage: string,
  fallbackSenderName?: string,
): { text: string; isCall: boolean } {
  const translatePanel = (key: string, opts?: Record<string, unknown>) => t(`panels:${key}`, opts)

  if (isMessageRecalled(message) || message.metadata?.recalled) {
    return {
      isCall: false,
      text: formatRecalledMessagePlaceholder(
        {
          isOwnMessage: message.author === 'me',
          senderName: message.senderName || fallbackSenderName,
        },
        translatePanel,
      ),
    }
  }
  if (message.text?.trim()) {
    const formatted = formatMiniChatSystemOrCallText(message.text, translatePanel, {
      localeLanguage,
      actorName: message.senderName || fallbackSenderName,
    })
    if (formatted.isCall) {
      return formatted
    }
    return { isCall: false, text: message.text }
  }
  if (message.type === 'poll' || message.poll) {
    return {
      isCall: false,
      text: `📊 ${message.poll?.question || t('pollLabel', { defaultValue: 'Bình chọn' })}`,
    }
  }
  if (message.metadata?.callId || message.metadata?.callType) {
    return {
      isCall: true,
      text: t('callMessagePreview', { defaultValue: 'Cuộc gọi' }),
    }
  }
  const att = message.attachments?.[0]
  if (att) {
    if (att.mimeType === 'image/gif') return { isCall: false, text: 'GIF' }
    if (att.type === 'image') return { isCall: false, text: `📷 ${t('photoAttachment', { defaultValue: 'Hình ảnh' })}` }
    if (att.type === 'video') return { isCall: false, text: `🎬 ${t('videoAttachment', { defaultValue: 'Video' })}` }
    if (att.type === 'audio') return { isCall: false, text: `🎵 ${t('audioAttachment', { defaultValue: 'Âm thanh' })}` }
    return { isCall: false, text: `📎 ${att.name || t('fileAttachment', { defaultValue: 'Tệp đính kèm' })}` }
  }
  return { isCall: false, text: '' }
}

function MiniChatMessageBubble({
  msg,
  isSecretUnlocked,
  currentUserId,
  showSenderName,
  resolvedSenderName,
  senderAvatarUrl,
  showAvatar,
  isMe,
  showStatusMeta,
  localeLanguage,
  t,
}: {
  msg: Message
  isSecretUnlocked: boolean
  currentUserId?: string
  showSenderName: boolean
  resolvedSenderName: string
  senderAvatarUrl?: string | null
  showAvatar: boolean
  isMe: boolean
  showStatusMeta: boolean
  localeLanguage: string
  t: (key: string, opts?: any) => string
}) {
  const recalled = isMessageRecalled(msg) || Boolean(msg.metadata?.recalled)
  const lockedLabel = t('translation:e2eeLocked', { defaultValue: '[Tin nhắn được mã hóa]' })
  const [resolvedText, setResolvedText] = useState<string>(() => {
    if (recalled) return ''
    if (!msg.isE2ee) return msg.text
    if (!isSecretUnlocked) return lockedLabel
    return (
      getCachedE2eePlaintextSync(currentUserId, msg.id) ??
      t('panels:e2eeDecrypting', { defaultValue: 'Đang giải mã' })
    )
  })

  useEffect(() => {
    if (recalled) {
      setResolvedText('')
      return
    }
    if (!msg.isE2ee) {
      setResolvedText(msg.text)
      return
    }
    if (!isSecretUnlocked) {
      setResolvedText(lockedLabel)
      return
    }

    let cancelled = false
    const snapshot = vault.snapshot()
    const memHit = getCachedE2eePlaintextSync(currentUserId, msg.id)
    if (memHit !== undefined) {
      setResolvedText(memHit)
      return
    }

    setResolvedText(t('panels:e2eeDecrypting', { defaultValue: 'Đang giải mã' }))

    void (async () => {
      const persistedHit = await getCachedE2eePlaintext(currentUserId, msg.id)
      if (cancelled) return
      vault.assertSnapshot(snapshot)
      if (persistedHit !== undefined) {
        setResolvedText(persistedHit)
        return
      }
      if (msg.author === 'them' && msg.senderId && msg.e2eeType !== undefined) {
        try {
          const { e2eeEngine } = await import('../../lib/e2ee/E2EEEngine')
          const plaintext = await e2eeEngine.decryptMessage(
            msg.senderId,
            msg.e2eeType,
            msg.text,
            msg.id,
          )
          vault.assertSnapshot(snapshot)
          if (!cancelled) {
            setResolvedText(plaintext)
          }
        } catch {
          if (!cancelled && vault.isUnlocked()) {
            setResolvedText(t('panels:e2eeDecryptFailed', { defaultValue: '[Không thể giải mã]' }))
          }
        }
        return
      }
      if (msg.author === 'me' && (msg.state === 'sending' || msg.state === 'failed')) {
        setResolvedText(msg.text)
        return
      }
      setResolvedText(t('panels:e2eeOwnSecretMessage', { defaultValue: '[Tin nhắn bí mật của bạn]' }))
    })().catch(() => {
      if (!cancelled && vault.isUnlocked()) {
        setResolvedText(t('panels:e2eeDecryptFailed', { defaultValue: '[Không thể đọc kho bí mật]' }))
      }
    })

    return () => {
      cancelled = true
    }
  }, [msg, currentUserId, isSecretUnlocked, lockedLabel, t])

  const effectiveMessage = recalled
    ? { ...msg, text: '', isRecalled: true, attachments: [] }
    : msg.isE2ee
      ? { ...msg, text: isSecretUnlocked ? resolvedText : lockedLabel }
      : msg
  const preview = getCompactMessagePreview(effectiveMessage, t, localeLanguage, resolvedSenderName)
  const content = preview.text
  const isCall =
    !recalled &&
    Boolean(preview.isCall || effectiveMessage.metadata?.callId || effectiveMessage.metadata?.callType)
  const hasAttachment = !recalled && Boolean(effectiveMessage.attachments && effectiveMessage.attachments.length > 0)
  const isPinNotice = !recalled && !hasAttachment && !isCall && isPinNoticeText(effectiveMessage.text)

  return (
    <div
      className={`fch-msg-row ${isMe ? 'is-me' : 'is-them'} ${
        msg.state === 'failed' ? 'is-failed' : ''
      }`}
    >
      {showSenderName && resolvedSenderName ? (
        <span className="fch-msg-sender">{resolvedSenderName}</span>
      ) : null}
      <div className="fch-msg-body-row">
        {!isMe ? (
          <span className="fch-msg-avatar-slot" aria-hidden={!showAvatar}>
            {showAvatar ? (
              <AvatarFallback
                name={resolvedSenderName || '?'}
                src={senderAvatarUrl || ''}
              />
            ) : null}
          </span>
        ) : null}
        <div
          className={`fch-msg-bubble ${recalled ? 'is-recalled' : ''} ${isPinNotice ? 'is-pin-notice' : ''} ${isCall ? 'is-call' : ''}`}
          title={msg.time}
        >
          {isCall ? (
            <Phone size={13} className="fch-msg-inline-icon" />
          ) : null}
          {hasAttachment && !effectiveMessage.text?.trim() ? (
            <FileText size={13} className="fch-msg-inline-icon" />
          ) : null}
          <span>{content}</span>
        </div>
        {isMe ? (
          <span className="fch-msg-avatar-slot" aria-hidden={!showAvatar}>
            {showAvatar ? (
              <AvatarFallback
                name={resolvedSenderName || 'Me'}
                src={senderAvatarUrl || ''}
              />
            ) : null}
          </span>
        ) : null}
      </div>
      {isMe && showStatusMeta ? (
        <span className="fch-msg-meta">
          {msg.state === 'sending' ? (
            <Clock size={11} />
          ) : msg.state === 'seen' ? (
            <CheckCheck size={12} />
          ) : (
            <Check size={12} />
          )}
          <span>{msg.time}</span>
        </span>
      ) : null}
    </div>
  )
}

export function MiniChatPopup({
  conversation,
  currentUserId,
  currentUserName,
  currentUserAvatar,
  messages,
  members,
  typingUsers,
  isVaultUnlocked,
  isSending,
  dockStyle,
  onSendMessage,
  onExpandConversation,
  onMinimize,
  onCloseBubble,
  onMarkRead,
}: MiniChatPopupProps) {
  const { t, i18n } = useTranslation(['chatapp', 'panels'])
  const localeLanguage = i18n.language || 'vi'
  const [draft, setDraft] = useState('')
  const [isEmojiOpen, setIsEmojiOpen] = useState(false)
  const [isAtBottom, setIsAtBottom] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const bodyRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const emojiPopoverRef = useRef<HTMLDivElement | null>(null)
  const prevMessageCountRef = useRef<number>(messages.length)

  const isGroup = conversation.type === 'group'
  const isSecretLocked = conversation.type === 'secret' && !isVaultUnlocked
  const isBlocked = Boolean(conversation.blocked)
  const isRestricted = Boolean(conversation.restricted)
  const isPendingRequest = conversation.messageRequestStatus === 'pending'
  const isComposerLocked = isSecretLocked || isBlocked || isRestricted || isPendingRequest

  const recentMessages = useMemo(() => {
    if (messages.length <= 40) return messages
    return messages.slice(-40)
  }, [messages])

  const onlineMembersCount = useMemo(
    () => members.filter((member) => member.presence === 'online').length,
    [members],
  )

  const memberNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const member of members) {
      const displayName = member.nickname || member.fullName
      if (member.id) map.set(String(member.id), displayName)
      if (member.userId) map.set(String(member.userId), displayName)
    }
    return map
  }, [members])

  const memberAvatarById = useMemo(() => {
    const map = new Map<string, string>()
    for (const member of members) {
      if (!member.avatarUrl) continue
      if (member.id) map.set(String(member.id), member.avatarUrl)
      if (member.userId) map.set(String(member.userId), member.avatarUrl)
    }
    return map
  }, [members])

  const subtitle = useMemo(() => {
    if (conversation.type === 'secret') {
      return t('panels:secretChatSubtitle', { defaultValue: 'Mã hóa đầu cuối (E2EE)' })
    }
    if (isGroup) {
      return onlineMembersCount > 0
        ? t('panels:groupMembersSubtitle', {
            total: members.length || conversation.members?.length || 0,
            online: onlineMembersCount,
          })
        : t('panels:membersCount', { count: members.length || conversation.members?.length || 0 })
    }
    return (
      formatConversationActivityStatus(conversation, t) ||
      (conversation.presence === 'online'
        ? t('onlineNow', { defaultValue: 'Đang hoạt động' })
        : '')
    )
  }, [conversation, isGroup, members.length, onlineMembersCount, t])

  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
    setIsAtBottom(true)
    prevMessageCountRef.current = recentMessages.length
  }, [conversation.id])

  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const grew = recentMessages.length > prevMessageCountRef.current
    prevMessageCountRef.current = recentMessages.length
    if (grew && isAtBottom) {
      el.scrollTop = el.scrollHeight
    }
  }, [recentMessages, isAtBottom, typingUsers.length])

  useEffect(() => {
    if (!isComposerLocked) {
      const raf = window.requestAnimationFrame(() => {
        inputRef.current?.focus({ preventScroll: true })
      })
      return () => window.cancelAnimationFrame(raf)
    }
  }, [conversation.id, isComposerLocked])

  useEffect(() => {
    if (!isEmojiOpen) return
    const handlePointerDown = (event: PointerEvent) => {
      if (
        emojiPopoverRef.current &&
        !emojiPopoverRef.current.contains(event.target as Node)
      ) {
        setIsEmojiOpen(false)
      }
    }
    window.addEventListener('pointerdown', handlePointerDown)
    return () => window.removeEventListener('pointerdown', handlePointerDown)
  }, [isEmojiOpen])

  const handleScroll = () => {
    const el = bodyRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    setIsAtBottom(distanceFromBottom <= 36)
  }

  const scrollToLatest = () => {
    const el = bodyRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    setIsAtBottom(true)
  }

  const handleSubmit = async () => {
    const trimmed = draft.trim()
    if (!trimmed || submitting || isSending || isComposerLocked) return
    setDraft('')
    if (inputRef.current) {
      inputRef.current.style.height = 'auto'
    }
    setIsEmojiOpen(false)
    setSubmitting(true)
    try {
      const sent = await onSendMessage(conversation.id, trimmed)
      if (!sent) {
        setDraft(trimmed)
      } else {
        scrollToLatest()
      }
    } finally {
      setSubmitting(false)
    }
  }

  const popupThemeStyle: CSSProperties = {
    ...dockStyle,
  }

  return (
    <section
      className="fch-popup"
      style={popupThemeStyle}
      role="dialog"
      onDragStartCapture={handlePreventAssetDragStart}
      aria-label={t('miniChatDialogLabel', {
        name: conversation.name,
        defaultValue: `Trò chuyện nhanh với ${conversation.name}`,
      })}
    >
      {/* Header */}
      <header className="fch-popup-header">
        <button
          type="button"
          className="fch-popup-identity"
          onClick={() => onExpandConversation(conversation.id)}
          title={t('openFullChatBtn', { defaultValue: 'Mở khung chat đầy đủ' })}
        >
          <span className="fch-popup-avatar-wrap">
            <AvatarFallback name={conversation.name} src={conversation.avatar} />
            {!isGroup && !isRestricted && conversation.presence === 'online' ? (
              <span className="fch-presence-dot is-online" aria-hidden="true" />
            ) : null}
          </span>
          <span className="fch-popup-title-group">
            <strong className="fch-popup-name">
              {conversation.type === 'secret' ? (
                <Lock size={13} className="fch-inline-lock" aria-hidden="true" />
              ) : null}
              <span>{conversation.name}</span>
              {!isGroup ? (
                <VerifiedBadge
                  verified={conversation.isVerifiedBadge}
                  role={conversation.userRole}
                  size="xs"
                />
              ) : null}
            </strong>
            {subtitle ? <span className="fch-popup-subtitle">{subtitle}</span> : null}
          </span>
        </button>

        <div className="fch-popup-actions">
          <button
            type="button"
            className="fch-icon-btn"
            onClick={() => onExpandConversation(conversation.id)}
            title={t('openFullChatBtn', { defaultValue: 'Mở toàn màn hình' })}
            aria-label={t('openFullChatBtn', { defaultValue: 'Mở toàn màn hình' })}
          >
            <Maximize2 size={15} />
          </button>
          <button
            type="button"
            className="fch-icon-btn"
            onClick={onMinimize}
            title={t('minimizeBubbleBtn', { defaultValue: 'Thu gọn thành bong bóng' })}
            aria-label={t('minimizeBubbleBtn', { defaultValue: 'Thu gọn thành bong bóng' })}
          >
            <Minus size={15} />
          </button>
          <button
            type="button"
            className="fch-icon-btn is-danger"
            onClick={() => onCloseBubble(conversation.id)}
            title={t('closeChatBubbleBtn', { defaultValue: 'Đóng bong bóng chat' })}
            aria-label={t('closeChatBubbleBtn', { defaultValue: 'Đóng bong bóng chat' })}
          >
            <X size={15} />
          </button>
        </div>
      </header>

      {/* Body */}
      <div ref={bodyRef} className="fch-popup-body" onScroll={handleScroll}>
        {isSecretLocked ? (
          <div className="fch-state-card">
            <span className="fch-state-icon">
              <Lock size={22} />
            </span>
            <strong>{t('secretVaultLockedTitle', { defaultValue: 'Kho mã hóa E2EE đang khóa' })}</strong>
            <p>
              {t('secretVaultLockedMiniDesc', {
                defaultValue:
                  'Vì bảo mật đầu cuối, tin nhắn bí mật chỉ hiển thị khi bạn mở khóa kho bảo mật trong khung chat chính.',
              })}
            </p>
            <button
              type="button"
              className="fch-primary-action-btn"
              onClick={() => onExpandConversation(conversation.id)}
            >
              {t('openFullChatToUnlock', { defaultValue: 'Mở chat bí mật để mở khóa' })}
            </button>
          </div>
        ) : recentMessages.length === 0 ? (
          <div className="fch-empty-messages">
            <Users size={22} />
            <span>
              {t('miniChatEmptyMessages', {
                defaultValue: 'Chưa có tin nhắn nào. Hãy gửi lời chào đầu tiên.',
              })}
            </span>
          </div>
        ) : (
          <div className="fch-message-list">
            {recentMessages.map((msg, idx) => {
              const prevMsg = idx > 0 ? recentMessages[idx - 1] : null
              const isSystem = msg.type === 'system' || msg.author === 'system'
              const isMe = msg.author === 'me'
              if (isSystem) {
                const sysFormatted = formatMiniChatSystemOrCallText(
                  msg.text,
                  (key, opts) => t(`panels:${key}`, opts),
                  { localeLanguage, actorName: msg.senderName },
                )
                return (
                  <div key={msg.id} className="fch-msg-system">
                    {sysFormatted.isCall ? <Phone size={12} className="fch-msg-inline-icon" /> : null}
                    <span>{sysFormatted.text}</span>
                  </div>
                )
              }

              const nextMsg = idx < recentMessages.length - 1 ? recentMessages[idx + 1] : null
              const isNextSameSender = Boolean(
                nextMsg &&
                  nextMsg.type !== 'system' &&
                  nextMsg.author !== 'system' &&
                  nextMsg.author === msg.author &&
                  (isMe || nextMsg.senderId === msg.senderId),
              )
              const showAvatar = !isNextSameSender

              const showSenderName =
                isGroup &&
                !isMe &&
                (!prevMsg || prevMsg.author !== 'them' || prevMsg.senderId !== msg.senderId)
              const resolvedSenderName = isMe
                ? currentUserName || t('translation:you', { defaultValue: 'Bạn' })
                : msg.senderName ||
                  (msg.senderId ? memberNameById.get(String(msg.senderId)) : '') ||
                  (!isGroup ? conversation.name : '')
              const senderAvatarUrl = isMe
                ? currentUserAvatar ||
                  (currentUserId ? memberAvatarById.get(String(currentUserId)) : '') ||
                  ''
                : (msg.senderId ? memberAvatarById.get(String(msg.senderId)) : '') ||
                  (!isGroup ? conversation.avatar : '') ||
                  ''

              return (
                <MiniChatMessageBubble
                  key={msg.id}
                  msg={msg}
                  isSecretUnlocked={isVaultUnlocked}
                  currentUserId={currentUserId}
                  showSenderName={Boolean(showSenderName)}
                  resolvedSenderName={resolvedSenderName}
                  senderAvatarUrl={senderAvatarUrl}
                  showAvatar={showAvatar}
                  isMe={isMe}
                  showStatusMeta={idx === recentMessages.length - 1}
                  localeLanguage={localeLanguage}
                  t={t}
                />
              )
            })}

            {typingUsers.length > 0 ? (
              <div className="fch-typing-indicator" aria-live="polite">
                <span className="fch-typing-dots">
                  <i />
                  <i />
                  <i />
                </span>
                <span>
                  {t('typingOne', {
                    name: typingUsers[0]?.userName || conversation.name,
                    defaultValue: `${typingUsers[0]?.userName || conversation.name} đang nhập`,
                  })}
                </span>
              </div>
            ) : null}
          </div>
        )}

        {!isAtBottom && !isSecretLocked ? (
          <button
            type="button"
            className="fch-scroll-bottom-btn"
            onClick={scrollToLatest}
            aria-label={t('scrollToLatestBtn', { defaultValue: 'Cuộn xuống tin mới nhất' })}
          >
            <ArrowDown size={14} />
          </button>
        ) : null}
      </div>

      {/* Footer */}
      {isBlocked || isRestricted || isPendingRequest ? (
        <div className="fch-popup-guard-footer">
          <div className="fch-guard-text">
            <Ban size={14} />
            <span>
              {isPendingRequest
                ? t('miniChatPendingRequestNotice', {
                    defaultValue: 'Tin nhắn chờ — mở khung chat chính để chấp nhận hoặc từ chối.',
                  })
                : t('miniChatRestrictedNotice', {
                    defaultValue: 'Hội thoại đang bị chặn hoặc hạn chế gửi tin nhắn.',
                  })}
            </span>
          </div>
          <button
            type="button"
            className="fch-guard-link-btn"
            onClick={() => onExpandConversation(conversation.id)}
          >
            {t('openFullChatShortBtn', { defaultValue: 'Mở chat' })}
          </button>
        </div>
      ) : !isSecretLocked ? (
        <footer className="fch-popup-footer">
          {isEmojiOpen ? (
            <div ref={emojiPopoverRef} className="fch-emoji-popover" role="listbox">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="fch-emoji-btn"
                  onClick={() => {
                    setDraft((prev) => `${prev}${emoji}`)
                    setIsEmojiOpen(false)
                    inputRef.current?.focus()
                  }}
                >
                  {emoji}
                </button>
              ))}
            </div>
          ) : null}

          <div className="fch-composer-shell">
            <button
              type="button"
              className={`fch-composer-icon-btn ${isEmojiOpen ? 'is-active' : ''}`}
              onClick={() => setIsEmojiOpen((prev) => !prev)}
              aria-label={t('emojiPickerBtn', { defaultValue: 'Chọn biểu tượng cảm xúc' })}
              title={t('emojiPickerBtn', { defaultValue: 'Biểu tượng cảm xúc' })}
            >
              <Smile size={17} />
            </button>

            <textarea
              ref={inputRef}
              className="fch-composer-input"
              rows={1}
              value={draft}
              placeholder={t('miniChatInputPlaceholder', {
                name: conversation.name,
                defaultValue: `Nhắn tới ${conversation.name}`,
              })}
              onFocus={() => {
                if ((conversation.unread ?? 0) > 0 && !conversation.markedUnread) {
                  onMarkRead(conversation.id)
                }
              }}
              onChange={(event) => {
                setDraft(event.target.value)
                event.target.style.height = 'auto'
                event.target.style.height = `${Math.min(event.target.scrollHeight, 84)}px`
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  void handleSubmit()
                }
              }}
            />

            <button
              type="button"
              className="fch-composer-send-btn"
              disabled={!draft.trim() || submitting || isSending}
              onClick={() => void handleSubmit()}
              aria-label={t('sendBtn', { defaultValue: 'Gửi tin nhắn' })}
              title={t('sendBtn', { defaultValue: 'Gửi' })}
            >
              <SendHorizontal size={16} />
            </button>
          </div>
        </footer>
      ) : null}
    </section>
  )
}
