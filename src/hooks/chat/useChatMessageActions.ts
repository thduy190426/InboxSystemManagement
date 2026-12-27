import { useTranslation } from 'react-i18next'
import { getErrorMessage } from '../../utils/errorMessage'
import { localizeServerMessage } from '../../utils/localizeServerMessage'
import { isCallSystemText } from '../../utils/callFormatters'
import {
  RECALLED_MESSAGE_SENTINEL,
  applyMessageRecalledToList,
  isMessageRecalled,
} from '../../utils/messageRecall'
import { removeE2eePlaintext } from '../../lib/e2ee/e2eePlaintextCache'
import { emitChatMediaChanged } from '../../utils/chatEvents'
import { recordAttachmentLocal } from './useLocalAttachmentStatus'
import {
  removeMessageFromPinnedList,
  upsertPinnedMessage,
} from '../../utils/messagePinSync'
import {
  fetchConversations,
  fetchConversationMembers,
  fetchMessagesPage,
  markAttachmentViewedOnce,
  searchConversationMessagesPage,
  sendMessage,
  uploadMessageAttachment,
  sendGifMessage,
  updateMessage,
  deleteMessage,
  recallMessage,
  toggleMessagePin,
  forwardMessage,
  reportMessage,
  toggleMessageReaction,
  removeMessageReaction,
  updateTypingStatus,
  type MessageSearchFilters,
} from '../../services/api/chatApi'
import { usePollActions } from './usePollActions'
import type { Conversation, Message } from '../../types'
import type { MessageReportPayload } from '../../utils/messageReportValidation'
import { ApiRequestError } from '../../services/api/apiClient'
import {
  dedupeMessagesById,
  upsertQueuedMessage,
  removeQueuedMessage,
  isQueueItemFlushing,
  markQueueItemFlushing,
  prependOlderMessages,
  mergeLatestMessages,
  MESSAGE_PAGE_LIMIT,
  type QueuedMessage,
} from '../../services/core/offlineQueue'
import type { AuthUser } from '../../services/api/authApi'
import type { GifSearchResult } from '../../services/api/gifApi'
import { emitTypingStop } from '../../services/realtime/realtime'
import { vault } from '../../lib/e2ee/vault'
import {
  deliverSecretOutbox,
  discardSecretOutbox,
  getSecretOutboxEntry,
  type SecretOutboxSnapshot,
} from '../../lib/e2ee/secretOutbox'

function getAttachmentPreview(message: Message | undefined, t: any) {
  if (isMessageRecalled(message)) {
    return RECALLED_MESSAGE_SENTINEL
  }

  const attachment = message?.attachments?.[0]
  const attachmentType = attachment?.type

  if (attachment?.mimeType === 'image/gif') {
    return t('gifSent')
  }

  if (attachmentType === 'image') {
    return t('imageSent')
  }

  if (attachmentType === 'audio') {
    return t('audioSent')
  }

  if (attachmentType === 'video') {
    return t('videoSent')
  }

  if (attachmentType === 'file') {
    return t('fileSent')
  }

  return message?.text ?? t('noMessage')
}

interface UseChatMessageActionsProps {
  activeConversation?: Conversation
  activeId: string
  activeMessagePagination: any
  busyMessageId: string
  currentUser: AuthUser | null
  currentUserIdRef: React.MutableRefObject<string>
  isUploadingAttachment: boolean
  lastSentTypingRef: React.MutableRefObject<{ conversationId: string; isTyping: boolean } | null>
  membersByConversation: any
  messagesByConversation: any
  replyingTo: Message | null
  typingStopTimerRef: React.MutableRefObject<number | null>
  t: any
  applyModerationToText: (text: string) => { modified: string; isBlocked: boolean }
  isFileBlocked: (name: string) => boolean
  pushToast: (text: string, tone?: 'info' | 'error') => void
  setBusyMessageId: (id: string) => void
  setConversations: (updater: any) => void
  setDraft: (draft: string) => void
  setFocusedMessageId: (id: string) => void
  setIsSending: (isSending: boolean) => void
  setIsUploadingAttachment: (isUploading: boolean) => void
  setMessagesByConversation: (updater: any) => void
  setPinnedMessagesByConversation?: React.Dispatch<React.SetStateAction<Record<string, Message[]>>>
  setMessagePaginationByConversation: (updater: any) => void
  setReplyingTo: (updater: any) => void
  requestAutoScrollToLatest: (behavior?: import('../../utils/chatAutoScroll').ChatAutoScrollBehavior) => void
}

export function useChatMessageActions({
  activeConversation,
  activeId,
  activeMessagePagination,
  busyMessageId,
  currentUser,
  currentUserIdRef,
  isUploadingAttachment,
  lastSentTypingRef,
  membersByConversation,
  messagesByConversation,
  replyingTo,
  typingStopTimerRef,
  t,
  applyModerationToText,
  isFileBlocked,
  pushToast,
  setBusyMessageId,
  setConversations,
  setDraft,
  setFocusedMessageId,
  setIsSending,
  setIsUploadingAttachment,
  setMessagesByConversation,
  setPinnedMessagesByConversation,
  setMessagePaginationByConversation,
  setReplyingTo,
  requestAutoScrollToLatest,
}: UseChatMessageActionsProps) {
  const { i18n } = useTranslation('chatapp')


  function setErrorMessage(message: string) {
    if (message) {
      pushToast(message)
    }
  }

  async function handleLoadOlderMessages() {
    if (!activeId || !activeMessagePagination?.hasMore || activeMessagePagination.isLoadingOlder) {
      return
    }

    try {
      setMessagePaginationByConversation((current: any) => ({
        ...current,
        [activeId]: {
          ...current[activeId],
          hasMore: current[activeId]?.hasMore ?? true,
          isLoadingOlder: true,
          nextCursor: current[activeId]?.nextCursor ?? null,
        },
      }))

      const messagePage = await fetchMessagesPage(activeId, {
        before: activeMessagePagination.nextCursor,
        limit: MESSAGE_PAGE_LIMIT,
      })

      setMessagesByConversation((current: any) => ({
        ...current,
        [activeId]: prependOlderMessages(current[activeId] ?? [], messagePage.messages),
      }))
      setMessagePaginationByConversation((current: any) => ({
        ...current,
        [activeId]: {
          hasMore: messagePage.hasMore,
          isLoadingOlder: false,
          nextCursor: messagePage.nextCursor,
        },
      }))
    } catch (error) {
      setMessagePaginationByConversation((current: any) => ({
        ...current,
        [activeId]: {
          ...current[activeId],
          hasMore: current[activeId]?.hasMore ?? true,
          isLoadingOlder: false,
          nextCursor: current[activeId]?.nextCursor ?? null,
        },
      }))
      pushToast(getErrorMessage(error, t('loadOlderErr')))
    }
  }

  async function handleSearchMessages(filters: MessageSearchFilters) {
    if (!activeConversation) {
      return { messages: [], total: 0 }
    }

    return searchConversationMessagesPage(activeConversation.id, filters)
  }

  async function handleJumpToMessage(messageId: string, overrideConversationId?: string) {
    const targetConversationId = overrideConversationId || activeConversation?.id
    if (!targetConversationId) {
      return
    }

    const messagePage = await fetchMessagesPage(targetConversationId, {
      around: messageId,
      limit: MESSAGE_PAGE_LIMIT,
    })

    setMessagesByConversation((current: any) => ({
      ...current,
      [targetConversationId]: mergeLatestMessages(
        current[targetConversationId] ?? [],
        messagePage.messages,
      ).sort((left: any, right: any) => Number(left.id) - Number(right.id)),
    }))
    setFocusedMessageId(messageId)
    window.setTimeout(() => setFocusedMessageId(''), 1600)
  }

  async function sendConversationMessage(
    targetConversation: Conversation,
    textValue: string,
    options: {
      clearDraft?: boolean
      retryMessage?: Message
      useReplyContext?: boolean
      scrollMainToLatest?: boolean
      metadata?: Record<string, unknown> | null
    } = {},
  ): Promise<boolean> {
    const {
      clearDraft = false,
      retryMessage,
      useReplyContext = false,
      scrollMainToLatest = false,
      metadata = null,
    } = options

    if (!targetConversation) return false

    if (targetConversation.blocked) {
      pushToast(t('blockedUser'))
      return false
    }

    if (targetConversation.restricted || targetConversation.messageRequestStatus === 'pending') {
      pushToast(t('restrictedOrPendingSendErr', { defaultValue: 'Không thể gửi tin nhắn trong hội thoại này lúc này.' }), 'error')
      return false
    }

    let text = textValue.trim()

    if (!text) return false

    const { modified: moderatedText, isBlocked } = applyModerationToText(text)
    if (isBlocked) {
      pushToast(t('moderationBlocked'), 'error')
      return false
    }
    text = moderatedText

    const activeReply = useReplyContext ? replyingTo : null
    const rawParentId = retryMessage?.replyTo?.id ?? activeReply?.id ?? undefined
    const parentMessageId =
      rawParentId && !String(rawParentId).startsWith('temp-') ? rawParentId : undefined

    if (retryMessage && isQueueItemFlushing(retryMessage.id)) {
      return false
    }

    const isSecret = targetConversation.type === 'secret'
    const outboundMetadata = !isSecret ? (metadata ?? retryMessage?.metadata ?? null) : null
    const temporaryMessage: Message =
      retryMessage ?? {
        id: `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        author: 'me',
        text,
        ...(outboundMetadata ? { metadata: outboundMetadata } : {}),
        time: t('now'),
        createdAt: new Date().toISOString(),
        type: 'text',
        state: 'sending',
        isE2ee: targetConversation.type === 'secret',
        replyTo: activeReply
          ? {
            id: activeReply.id,
            author: activeReply.author,
            text: activeReply.text,
            type: activeReply.type,
            senderName: activeReply.senderName,
          }
          : null,
        mentions: [],
        reactions: [],
        attachments: [],
      }
    const accountId = currentUser?.id
    if (!accountId || currentUserIdRef.current !== accountId) return false
    let secretSnapshot: SecretOutboxSnapshot | undefined
    let secretPrepared = false
    const isCurrentOperation = () => {
      if (currentUserIdRef.current !== accountId) return false
      if (!isSecret) return true
      if (!secretSnapshot) return false
      try {
        vault.assertSnapshot(secretSnapshot)
        return true
      } catch {
        return false
      }
    }
    const updateOperationMessages = (updater: (current: any) => any) => {
      setMessagesByConversation((current: any) => isCurrentOperation() ? updater(current) : current)
    }
    const queuedMessage: QueuedMessage = {
      conversationId: targetConversation.id,
      conversationType: targetConversation.type,
      message: temporaryMessage,
      parentMessageId,
      userId: accountId,
    }

    try {
      if (isSecret) {
        secretSnapshot = vault.snapshot()
        if (secretSnapshot.accountId !== accountId) throw new Error('Vault account changed')
      }
      setIsSending(true)
      if (isSecret) {
        markQueueItemFlushing(temporaryMessage.id, true)
        if (retryMessage) {
          const pending = await getSecretOutboxEntry(vault, secretSnapshot!, temporaryMessage.id)
          if (!pending || pending.conversationId !== targetConversation.id) {
            throw new Error('Encrypted outbox record is missing')
          }
        } else {
          let targetMembers = membersByConversation[targetConversation.id] || []
          if (targetMembers.length === 0) {
            targetMembers = await fetchConversationMembers(targetConversation.id)
          }
          vault.assertSnapshot(secretSnapshot!)
          const remoteUser = targetMembers.find((member: any) => String(member.id ?? '') !== accountId)
          if (!remoteUser?.userId) throw new Error('Secret conversation peer is missing')
          const { e2eeEngine } = await import('../../lib/e2ee/E2EEEngine')
          vault.assertSnapshot(secretSnapshot!)
          await e2eeEngine.encryptMessage(remoteUser.userId, text, {
            clientMessageId: temporaryMessage.id,
            conversationId: targetConversation.id,
            outbox: { ...queuedMessage, createdAt: temporaryMessage.createdAt },
          })
        }
        vault.assertSnapshot(secretSnapshot!)
        secretPrepared = true
      } else {
        await upsertQueuedMessage(
          { ...queuedMessage, message: { ...temporaryMessage, state: 'sending' } },
          { scheduleBackgroundSync: false },
        )
      }
      if (!isCurrentOperation()) return false

      updateOperationMessages((current: any) => ({
        ...current,
        [targetConversation.id]: retryMessage
          ? (current[targetConversation.id] ?? []).map((message: Message) =>
            message.id === retryMessage.id
              ? { ...message, createdAt: message.createdAt || new Date().toISOString(), state: 'sending', time: t('now') }
              : message,
          )
          : [...(current[targetConversation.id] ?? []), temporaryMessage],
      }))
      if (scrollMainToLatest) {
        setFocusedMessageId('')
        requestAutoScrollToLatest('smooth')
      }

      setConversations((current: Conversation[] = []) =>
        isCurrentOperation() ? current.map((conversation) =>
          conversation.id === targetConversation.id
            ? {
              ...conversation,
              lastMessage:
                isSecret
                  ? t('e2eeEncryptedPreview', { defaultValue: 'Tin nhắn được mã hóa đầu cuối' })
                  : text,
              lastMessageByMe: true,
              lastMessageIsAttachment: false,
              lastMessageAt: temporaryMessage.createdAt,
              lastTime: t('now'),
            }
            : conversation,
        ) : current,
      )

      if (clearDraft) {
        setDraft('')
      }
      if (useReplyContext) {
        setReplyingTo(null)
      }

      const createdMessage = isSecret
        ? await deliverSecretOutbox(vault, secretSnapshot!, temporaryMessage.id, (entry) =>
          sendMessage(entry.conversationId, entry.ciphertext, entry.parentMessageId, true, entry.type, entry.clientMessageId),
        )
        : await sendMessage(targetConversation.id, text, parentMessageId, false, undefined, temporaryMessage.id, outboundMetadata)
      if (!isCurrentOperation()) return false
      if (!isSecret) await removeQueuedMessage(temporaryMessage.id, accountId)
      if (!isCurrentOperation()) return false
      emitTypingStop(targetConversation.id)
      updateTypingStatus(targetConversation.id, false).catch(() => undefined)
      lastSentTypingRef.current = {
        conversationId: targetConversation.id,
        isTyping: false,
      }

      if (typingStopTimerRef.current) {
        window.clearTimeout(typingStopTimerRef.current)
        typingStopTimerRef.current = null
      }

      updateOperationMessages((current: any) => ({
        ...current,
        [targetConversation.id]: dedupeMessagesById(
          (current[targetConversation.id] ?? []).map((message: Message) =>
            message.id === temporaryMessage.id ? createdMessage : message,
          ),
        ),
      }))
      if (!isSecret && /https?:\/\//i.test(String(createdMessage?.text || text || ''))) {
        emitChatMediaChanged(targetConversation.id, 'message:created')
      }
      return true
    } catch (error) {
      if (isSecret) {
        if (!secretSnapshot && currentUserIdRef.current === accountId) {
          const isEnglish = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en')
          pushToast(t('vaultUnlockRequired', {
            defaultValue: isEnglish
              ? 'Unlock your encrypted vault to send secret messages.'
              : 'Mở khóa kho mã hóa để gửi tin nhắn bí mật.',
          }), 'error')
          return false
        }
        if (!isCurrentOperation()) return false
        if (secretPrepared) {
          setMessagesByConversation((current: any) => isCurrentOperation() ? ({
            ...current,
            [targetConversation.id]: (current[targetConversation.id] ?? []).map((message: Message) =>
              message.id === temporaryMessage.id ? { ...message, state: 'failed' } : message,
            ),
          }) : current)
        }
        pushToast(t(secretPrepared ? 'sendRetainedErr' : 'secretChatEncryptErr'), 'error')
        return false
      }
      if (!isCurrentOperation()) return false
      const isPermanentError =
        error instanceof ApiRequestError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 401 &&
        error.status !== 408 &&
        error.status !== 429

      updateOperationMessages((current: any) => ({
        ...current,
        [targetConversation.id]: (current[targetConversation.id] ?? []).map((message: Message) =>
          message.id === temporaryMessage.id ? { ...message, state: 'failed' } : message,
        ),
      }))

      if (isPermanentError) {
        await removeQueuedMessage(temporaryMessage.id, accountId).catch(() => undefined)
        pushToast(localizeServerMessage(error.message) || t('sendRetainedErr'), 'error')
      } else {
        await upsertQueuedMessage(
          {
            ...queuedMessage,
            message: { ...temporaryMessage, state: 'failed' },
          },
          { scheduleBackgroundSync: !(error instanceof ApiRequestError && error.status === 401) },
        ).catch(() => undefined)
        pushToast(
          error instanceof Error
            ? `${localizeServerMessage(error.message)} ${t('sendRetainedSuffix')}`
            : t('sendRetainedErr'),
        )
      }
      return false
    } finally {
      if (isSecret) markQueueItemFlushing(temporaryMessage.id, false)
      if (currentUserIdRef.current === accountId) setIsSending(false)
    }
  }

  async function sendActiveConversationMessage(
    textValue: string,
    clearDraft = false,
    retryMessage?: Message,
    metadata?: Record<string, unknown> | null,
  ) {
    if (!activeConversation) return
    await sendConversationMessage(activeConversation, textValue, {
      clearDraft,
      retryMessage,
      useReplyContext: true,
      scrollMainToLatest: true,
      metadata,
    })
  }

  async function handleSendQuickMessage(text: string) {
    await sendActiveConversationMessage(text)
  }

  const {
    handleSendPoll,
    handleVotePoll,
    handleClosePoll,
  } = usePollActions({
    activeConversation,
    currentUserIdRef,
    replyingTo,
    t,
    applyModerationToText,
    pushToast,
    setConversations,
    setMessagesByConversation,
    setReplyingTo,
    setFocusedMessageId,
    requestAutoScrollToLatest,
  })

  async function handleMarkAttachmentViewedOnce(messageId: string): Promise<string | null> {
    if (!activeConversation) return null
    try {
      const result = await markAttachmentViewedOnce(activeConversation.id, messageId)
      if (result.message) {
        setMessagesByConversation((current: any) => ({
          ...current,
          [activeConversation.id]: (current[activeConversation.id] ?? []).map((msg: Message) =>
            msg.id === messageId ? result.message : msg,
          ),
        }))
      }
      return result.url || null
    } catch (error) {
      pushToast(getErrorMessage(error, t('viewOnceExpired', { defaultValue: 'Nội dung xem một lần không còn khả dụng!' })))
      return null
    }
  }

  async function handleRetryMessage(message: Message) {
    await sendActiveConversationMessage(message.text, false, message)
  }

  async function handleDiscardFailedMessage(messageId: string) {
    if (!activeConversation || isQueueItemFlushing(messageId)) return
    const accountId = currentUserIdRef.current
    const isSecret = activeConversation.type === 'secret'
    let snapshot: SecretOutboxSnapshot | undefined
    try {
      if (isSecret) {
        snapshot = vault.snapshot()
        if (snapshot.accountId !== accountId) return
        await discardSecretOutbox(vault, snapshot, messageId)
        vault.assertSnapshot(snapshot)
      } else {
        await removeQueuedMessage(messageId, accountId)
      }
      if (currentUserIdRef.current !== accountId) return
      setMessagesByConversation((current: any) => {
        if (currentUserIdRef.current !== accountId) return current
        if (snapshot) {
          try { vault.assertSnapshot(snapshot) } catch { return current }
        }
        return {
          ...current,
          [activeConversation.id]: (current[activeConversation.id] ?? []).filter(
            (msg: Message) => msg.id !== messageId,
          ),
        }
      })
    } catch {
      if (currentUserIdRef.current === accountId) pushToast(t('sendRetainedErr'), 'error')
    }
  }

  async function handleUploadAttachment(
    file: File,
    options?: { caption?: string; viewOnce?: boolean; signal?: AbortSignal; onProgress?: (percent: number) => void },
  ) {
    if (!activeConversation) return

    if (activeConversation.type === 'secret') {
      pushToast(
        t('secretChatTextOnly', { defaultValue: 'Trò chuyện bí mật hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối.' }),
        'info',
      )
      return
    }

    if (activeConversation.blocked) {
      pushToast(t('blockedUser'))
      return
    }

    if (isFileBlocked(file.name)) {
      pushToast(t('blockedFileErr'), 'error')
      return
    }

    const captionRaw = options?.caption?.trim() || ''
    let moderatedCaption = captionRaw
    if (captionRaw) {
      const captionMod = applyModerationToText(captionRaw)
      if (captionMod.isBlocked) {
        pushToast(t('moderationBlocked'), 'error')
        return
      }
      moderatedCaption = captionMod.modified
    }

    try {
      setIsUploadingAttachment(true)

      let uploadFile = file
      if (file.type.startsWith('image/') && file.type !== 'image/gif') {
        const imageCompression = (await import('browser-image-compression')).default
        const compressOptions = {
          maxSizeMB: 1,
          maxWidthOrHeight: 1920,
          useWebWorker: true
        }
        try {
          const compressedFile = await imageCompression(file, compressOptions)
          uploadFile = new File([compressedFile], file.name, { type: compressedFile.type })
        } catch (e) {
          console.warn('Image compression failed', e)
        }
      }

      const createdMessage = await uploadMessageAttachment(activeConversation.id, uploadFile, {
        caption: moderatedCaption || undefined,
        parentMessageId: replyingTo?.id,
        viewOnce: options?.viewOnce,
        signal: options?.signal,
        onProgress: options?.onProgress,
      })

      for (const att of createdMessage.attachments ?? []) {
        recordAttachmentLocal(att, 'sent', currentUserIdRef.current)
      }

      setMessagesByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: dedupeMessagesById([...(current[activeConversation.id] ?? []), createdMessage]),
      }))
      setReplyingTo(null)
      setFocusedMessageId('')
      requestAutoScrollToLatest('smooth')

      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === activeConversation.id
            ? {
              ...conversation,
              lastMessage: getAttachmentPreview(createdMessage, t),
              lastMessageByMe: true,
              lastMessageIsAttachment: Boolean(createdMessage.attachments?.length),
              lastMessageAt: createdMessage.createdAt ?? null,
              lastTime: createdMessage.time,
              attachments: [
                ...(createdMessage.attachments ?? []),
                ...(conversation.attachments || []),
              ],
            }
            : conversation,
        ),
      )
      emitChatMediaChanged(activeConversation.id, 'message:created')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        pushToast(t('uploadCancelled', { defaultValue: 'Đã hủy tải tệp lên.' }), 'info')
        return
      }
      pushToast(getErrorMessage(error, t('sendFileErr')))
      throw error
    } finally {
      setIsUploadingAttachment(false)
    }
  }

  async function handleSendGif(gif: GifSearchResult) {
    if (!activeConversation || isUploadingAttachment) return

    if (activeConversation.type === 'secret') {
      pushToast(
        t('secretChatTextOnly', { defaultValue: 'Trò chuyện bí mật hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối.' }),
        'info',
      )
      return
    }

    if (activeConversation.blocked) {
      pushToast(t('blockedUser'))
      return
    }

    try {
      setIsUploadingAttachment(true)

      const createdMessage = await sendGifMessage(activeConversation.id, {
        url: gif.url,
        title: gif.title,
        width: gif.width,
        height: gif.height,
        sizeBytes: gif.sizeBytes,
      })

      setMessagesByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: dedupeMessagesById([...(current[activeConversation.id] ?? []), createdMessage]),
      }))
      setFocusedMessageId('')
      requestAutoScrollToLatest('smooth')

      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === activeConversation.id
            ? {
              ...conversation,
              lastMessage: t('gifSent'),
              lastMessageByMe: true,
              lastMessageIsAttachment: true,
              lastMessageAt: createdMessage.createdAt ?? null,
              lastTime: createdMessage.time,
              attachments: [
                ...(createdMessage.attachments ?? []),
                ...(conversation.attachments || []),
              ],
            }
            : conversation,
        ),
      )
    } catch (error) {
      pushToast(getErrorMessage(error, t('sendGifErr')))
      throw error
    } finally {
      setIsUploadingAttachment(false)
    }
  }

  async function handleSendSticker(url: string) {
    if (!activeConversation || isUploadingAttachment) return

    if (activeConversation.type === 'secret') {
      pushToast(
        t('secretChatTextOnly', { defaultValue: 'Trò chuyện bí mật hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối.' }),
        'info',
      )
      return
    }

    if (activeConversation.blocked) {
      pushToast(t('blockedUser'))
      return
    }

    try {
      setIsUploadingAttachment(true)

      const createdMessage = await sendGifMessage(activeConversation.id, {
        url: url,
        title: 'Sticker',
      })

      setMessagesByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: dedupeMessagesById([...(current[activeConversation.id] ?? []), createdMessage]),
      }))
      setFocusedMessageId('')
      requestAutoScrollToLatest('smooth')

      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === activeConversation.id
            ? {
              ...conversation,
              lastMessage: t('stickerSent'),
              lastMessageByMe: true,
              lastMessageIsAttachment: true,
              lastMessageAt: createdMessage.createdAt ?? null,
              lastTime: createdMessage.time,
              attachments: [
                ...(createdMessage.attachments ?? []),
                ...(conversation.attachments || []),
              ],
            }
            : conversation,
        ),
      )
    } catch (error) {
      pushToast(getErrorMessage(error, t('sendStickerErr')))
    } finally {
      setIsUploadingAttachment(false)
    }
  }

  async function handleEditMessage(messageId: string, text: string) {
    if (!activeConversation || busyMessageId) return
    const targetMsg = (messagesByConversation[activeConversation.id] ?? []).find(
      (item: Message) => item.id === messageId,
    )
    if (activeConversation.type === 'secret' || targetMsg?.isE2ee) {
      pushToast(
        t('secretChatEditDisabled', { defaultValue: 'Không thể chỉnh sửa tin nhắn mã hóa đầu cuối!' }),
        'info',
      )
      return
    }

    const mod = applyModerationToText(text)
    if (mod.isBlocked) {
      pushToast(t('moderationBlocked'), 'error')
      return
    }
    const moderatedText = mod.modified

    try {
      setBusyMessageId(messageId)

      const updatedMessage = await updateMessage(activeConversation.id, messageId, moderatedText)

      if (/https?:\/\//i.test(String(targetMsg?.text || '')) || /https?:\/\//i.test(moderatedText)) {
        emitChatMediaChanged(activeConversation.id, 'message:edited')
      }

      setMessagesByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: (current[activeConversation.id] ?? []).map((message: Message) =>
          message.id === messageId ? updatedMessage : message,
        ),
      }))

      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === activeConversation.id && conversation.lastMessage !== t('noMessage')
            ? {
              ...conversation,
              lastMessage:
                conversation.lastMessage ===
                  messagesByConversation[activeConversation.id]?.find(
                    (message: Message) => message.id === messageId,
                  )?.text
                  ? text
                  : conversation.lastMessage,
            }
            : conversation,
        ),
      )
    } catch (error) {
      pushToast(getErrorMessage(error, t('editMsgErr')))
      throw error
    } finally {
      setBusyMessageId('')
    }
  }

  async function handleDeleteMessage(
    messageId: string,
    options?: { skipBusyGuard?: boolean; skipRefresh?: boolean },
  ) {
    if (!activeConversation || (!options?.skipBusyGuard && busyMessageId)) return

    const convId = activeConversation.id
    const prevMessages: Message[] = messagesByConversation[convId] ?? []
    const prevConversation: Conversation = activeConversation
    const prevReplyingTo = replyingTo
    const targetMessage = prevMessages.find((message: Message) => message.id === messageId)
    const isDeletedCallMessage = Boolean(targetMessage && isCallSystemText(targetMessage.text || ''))

    try {
      if (!options?.skipBusyGuard) {
        setBusyMessageId(messageId)
      }

      const optimisticList = prevMessages.filter((message: Message) => message.id !== messageId)
      const nextLastMessageItem = optimisticList.at(-1)
      const nextLastMessage = getAttachmentPreview(nextLastMessageItem, t)
      const nextLastTime = nextLastMessageItem?.time ?? ''
      const nextLastRecalled = isMessageRecalled(nextLastMessageItem)

      setMessagesByConversation((current: any) => ({
        ...current,
        [convId]: (current[convId] ?? []).filter((message: Message) => message.id !== messageId),
      }))
      setReplyingTo((current: any) => (current?.id === messageId ? null : current))
      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === convId
            ? {
              ...conversation,
              lastMessage: nextLastMessage,
              lastMessageType: nextLastMessageItem?.type ?? null,
              lastMessageByMe: nextLastMessageItem?.author === 'me',
              lastMessageSenderName: nextLastMessageItem?.senderName ?? null,
              lastMessageIsAttachment: !nextLastRecalled && Boolean(nextLastMessageItem?.attachments?.length),
              lastMessageIsE2ee: !nextLastRecalled && Boolean(nextLastMessageItem?.isE2ee),
              lastMessageRecalled: nextLastRecalled,
              lastMessageAt: nextLastMessageItem?.createdAt ?? null,
              lastTime: nextLastTime,
            }
            : conversation,
        ),
      )

      await deleteMessage(convId, messageId)
      emitChatMediaChanged(convId, 'message:deleted')
      setPinnedMessagesByConversation?.((current) => {
        const list = current[convId]
        if (!list) return current
        const nextList = removeMessageFromPinnedList(list, messageId)
        return nextList === list ? current : { ...current, [convId]: nextList }
      })

      if (isDeletedCallMessage && !options?.skipRefresh) {
        pushToast(t('deleteCallSuccess'), 'info')
      }

      if (options?.skipRefresh) {
        return
      }

      const [serverMessagePage, nextConversations] = await Promise.all([
        fetchMessagesPage(convId, { limit: MESSAGE_PAGE_LIMIT }),
        fetchConversations(),
      ])

      setMessagesByConversation((current: any) => ({
        ...current,
        [convId]: mergeLatestMessages(current[convId] ?? [], serverMessagePage.messages).filter(
          (message: Message) => message.id !== messageId,
        ),
      }))
      setMessagePaginationByConversation((current: any) => ({
        ...current,
        [convId]: {
          hasMore: current[convId]?.hasMore ?? serverMessagePage.hasMore,
          isLoadingOlder: false,
          nextCursor: current[convId]?.nextCursor ?? serverMessagePage.nextCursor,
        },
      }))
      setConversations(nextConversations)
    } catch (error) {
      setMessagesByConversation((current: any) => ({
        ...current,
        [convId]: prevMessages,
      }))
      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === convId ? prevConversation : conversation,
        ),
      )
      setReplyingTo(prevReplyingTo)
      pushToast(getErrorMessage(error, t('deleteMsgErr')), 'error')
      throw error
    } finally {
      if (!options?.skipBusyGuard) {
        setBusyMessageId('')
      }
    }
  }

  async function handleRecallMessage(messageId: string) {
    if (!activeConversation || busyMessageId) return

    const convId = activeConversation.id
    const prevMessages: Message[] = messagesByConversation[convId] ?? []
    const prevConversation: Conversation = activeConversation
    const prevReplyingTo = replyingTo
    const optimisticRecalledAt = new Date().toISOString()
    const isLatestMessage = prevMessages.at(-1)?.id === messageId

    try {
      setBusyMessageId(messageId)

      setMessagesByConversation((current: any) => ({
        ...current,
        [convId]: applyMessageRecalledToList(
          current[convId] ?? [],
          messageId,
          optimisticRecalledAt,
        ),
      }))
      setReplyingTo((current: any) => (current?.id === messageId ? null : current))
      if (isLatestMessage) {
        setConversations((current: Conversation[] = []) =>
          current.map((conversation) =>
            conversation.id === convId
              ? {
                ...conversation,
                lastMessage: RECALLED_MESSAGE_SENTINEL,
                lastMessageType: 'text',
                lastMessageByMe: true,
                lastMessageIsAttachment: false,
                lastMessageIsE2ee: false,
                lastMessageRecalled: true,
              }
              : conversation,
          ),
        )
      }

      const result = await recallMessage(convId, messageId)
      void removeE2eePlaintext(currentUserIdRef.current, messageId)
      emitChatMediaChanged(convId, 'message:recalled')
      setPinnedMessagesByConversation?.((current) => {
        const list = current[convId]
        if (!list) return current
        const nextList = removeMessageFromPinnedList(list, messageId)
        return nextList === list ? current : { ...current, [convId]: nextList }
      })

      const serverRecalledAt = result.recalledAt || result.message?.recalledAt || optimisticRecalledAt
      setMessagesByConversation((current: any) => {
        const currentList: Message[] = current[convId] ?? []
        const updatedList = applyMessageRecalledToList<Message>(
          currentList,
          messageId,
          serverRecalledAt,
        )
        return {
          ...current,
          [convId]: result.message
            ? updatedList.map((msg) =>
                msg.id === messageId ? { ...msg, ...result.message, isRecalled: true } : msg,
              )
            : updatedList,
        }
      })

      if (result.conversation) {
        setConversations((current: Conversation[] = []) =>
          current.map((conversation) =>
            conversation.id === convId
              ? {
                ...conversation,
                ...result.conversation,
                attachments: conversation.attachments,
              }
              : conversation,
          ),
        )
      }

      const [serverMessagePage, nextConversations] = await Promise.all([
        fetchMessagesPage(convId, { limit: MESSAGE_PAGE_LIMIT }),
        fetchConversations(),
      ])

      setMessagesByConversation((current: any) => ({
        ...current,
        [convId]: mergeLatestMessages(current[convId] ?? [], serverMessagePage.messages),
      }))
      setMessagePaginationByConversation((current: any) => ({
        ...current,
        [convId]: {
          hasMore: serverMessagePage.hasMore,
          isLoadingOlder: false,
          nextCursor: serverMessagePage.nextCursor,
        },
      }))
      setConversations(nextConversations)
    } catch (error) {
      setMessagesByConversation((current: any) => ({
        ...current,
        [convId]: prevMessages,
      }))
      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === convId ? prevConversation : conversation,
        ),
      )
      setReplyingTo(prevReplyingTo)
      pushToast(getErrorMessage(error, t('recallMsgErr')), 'error')
      throw error
    } finally {
      setBusyMessageId('')
    }
  }

  async function handleToggleMessagePin(messageId: string): Promise<Message | undefined> {
    if (!activeConversation || busyMessageId) return undefined

    const convId = activeConversation.id
    try {
      setBusyMessageId(messageId)
      const updatedMessage = await toggleMessagePin(convId, messageId)
      setMessagesByConversation((current: any) => ({
        ...current,
        [convId]: (current[convId] ?? []).map((message: Message) =>
          message.id === messageId ? updatedMessage : message,
        ),
      }))
      setPinnedMessagesByConversation?.((current) => ({
        ...current,
        [convId]: upsertPinnedMessage(current[convId] ?? [], updatedMessage),
      }))
      return updatedMessage
    } catch (error) {
      pushToast(getErrorMessage(error, t('pinMsgErr')))
      return undefined
    } finally {
      setBusyMessageId('')
    }
  }

  async function handleForwardMessage(
    messageId: string,
    targetConversationId: string,
    options?: { skipBusyGuard?: boolean },
  ) {
    if (!activeConversation || (!options?.skipBusyGuard && busyMessageId)) return

    try {
      if (!options?.skipBusyGuard) {
        setBusyMessageId(messageId)
      }

      const response = await forwardMessage(activeConversation.id, messageId, targetConversationId)

      setMessagesByConversation((current: any) => {
        if (!current[targetConversationId]) {
          return current
        }

        return {
          ...current,
          [targetConversationId]: dedupeMessagesById([...current[targetConversationId], response.message]),
        }
      })
      if (targetConversationId === activeConversation.id) {
        setFocusedMessageId('')
        requestAutoScrollToLatest('smooth')
      }

      setConversations((current: Conversation[] = []) =>
        current
          .map((conversation) =>
            conversation.id === targetConversationId
              ? {
                ...conversation,
                ...response.conversation,
              }
              : conversation,
          )
          .sort((first: any, second: any) => Number(second.pinned) - Number(first.pinned)),
      )
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : t('forwardMsgErr'))
      throw error
    } finally {
      if (!options?.skipBusyGuard) {
        setBusyMessageId('')
      }
    }
  }

  async function handleReportMessage(messageId: string, payload: MessageReportPayload) {
    if (!activeConversation || busyMessageId) return

    const convId = activeConversation.id
    const markReportedInState = () => {
      setMessagesByConversation((current: any) => ({
        ...current,
        [convId]: (current[convId] ?? []).map((item: Message) =>
          item.id === messageId ? { ...item, reportedByMe: true } : item,
        ),
      }))
    }

    try {
      setBusyMessageId(messageId)
      const message = await reportMessage(convId, messageId, payload)
      markReportedInState()
      pushToast(message || t('reportMsgSuccess'), 'info')
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 409) {
        markReportedInState()
        pushToast(getErrorMessage(error, t('reportMsgAlreadyReported')), 'error')
        return
      }
      pushToast(getErrorMessage(error, t('reportMsgErr')), 'error')
      throw error
    } finally {
      setBusyMessageId('')
    }
  }

  async function handleToggleMessageReaction(messageId: string, emoji: string) {
    if (!activeConversation || busyMessageId) return

    try {
      setBusyMessageId(messageId)
      setErrorMessage('')

      const message = await toggleMessageReaction(activeConversation.id, messageId, emoji)

      setMessagesByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: (current[activeConversation.id] ?? []).map((item: Message) =>
          item.id === messageId ? message : item,
        ),
      }))
    } catch (error) {
      pushToast(getErrorMessage(error, t('reactMsgErr')))
    } finally {
      setBusyMessageId('')
    }
  }

  async function handleRemoveMessageReaction(messageId: string, emoji: string) {
    if (!activeConversation || busyMessageId) return

    try {
      setBusyMessageId(messageId)

      const message = await removeMessageReaction(activeConversation.id, messageId, emoji)

      setMessagesByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: (current[activeConversation.id] ?? []).map((item: Message) =>
          item.id === messageId ? message : item,
        ),
      }))
    } catch (error) {
      pushToast(getErrorMessage(error, t('unreactMsgErr')))
    } finally {
      setBusyMessageId('')
    }
  }

  return {
    handleLoadOlderMessages,
    handleSearchMessages,
    handleJumpToMessage,
    sendConversationMessage,
    sendActiveConversationMessage,
    handleSendQuickMessage,
    handleSendPoll,
    handleVotePoll,
    handleClosePoll,
    handleMarkAttachmentViewedOnce,
    handleRetryMessage,
    handleDiscardFailedMessage,
    handleUploadAttachment,
    handleSendGif,
    handleSendSticker,
    handleEditMessage,
    handleDeleteMessage,
    handleRecallMessage,
    handleToggleMessagePin,
    handleForwardMessage,
    handleReportMessage,
    handleToggleMessageReaction,
    handleRemoveMessageReaction,
  }
}
