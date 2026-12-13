import { useTranslation } from 'react-i18next'
import {
  closePoll,
  fetchConversations,
  fetchConversationMembers,
  fetchMessagesPage,
  markAttachmentViewedOnce,
  searchConversationMessages,
  sendMessage,
  sendPoll,
  votePoll,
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
import type { Conversation, Message } from '../../types'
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
  setMessagePaginationByConversation: (updater: any) => void
  setReplyingTo: (updater: any) => void
  setShouldAutoScrollToLatest: (should: boolean) => void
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
  setMessagePaginationByConversation,
  setReplyingTo,
  setShouldAutoScrollToLatest,
}: UseChatMessageActionsProps) {
  const { i18n } = useTranslation('chatapp')

  function getErrorMessage(error: unknown, fallbackMessage: string) {
    return error instanceof Error ? error.message : fallbackMessage
  }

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
      return []
    }

    return searchConversationMessages(activeConversation.id, filters)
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

  async function sendActiveConversationMessage(
    textValue: string,
    clearDraft = false,
    retryMessage?: Message,
  ) {
    if (!activeConversation) return

    if (activeConversation.blocked) {
      pushToast(t('blockedUser'))
      return
    }

    let text = textValue.trim()

    if (!text) return

    const { modified: moderatedText, isBlocked } = applyModerationToText(text)
    if (isBlocked) {
      pushToast(t('moderationBlocked'), 'error')
      return
    }
    text = moderatedText

    const rawParentId = retryMessage?.replyTo?.id ?? replyingTo?.id ?? undefined
    const parentMessageId =
      rawParentId && !String(rawParentId).startsWith('temp-') ? rawParentId : undefined

    if (retryMessage && isQueueItemFlushing(retryMessage.id)) {
      return
    }

    const temporaryMessage: Message =
      retryMessage ?? {
        id: `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        author: 'me',
        text,
        time: t('now'),
        createdAt: new Date().toISOString(),
        type: 'text',
        state: 'sending',
        isE2ee: activeConversation.type === 'secret',
        replyTo: replyingTo
          ? {
            id: replyingTo.id,
            author: replyingTo.author,
            text: replyingTo.text,
            type: replyingTo.type,
            senderName: replyingTo.senderName,
          }
          : null,
        mentions: [],
        reactions: [],
        attachments: [],
      }
    const accountId = currentUser?.id
    if (!accountId || currentUserIdRef.current !== accountId) return
    const isSecret = activeConversation.type === 'secret'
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
      conversationId: activeConversation.id,
      conversationType: activeConversation.type,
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
          if (!pending || pending.conversationId !== activeConversation.id) {
            throw new Error('Encrypted outbox record is missing')
          }
        } else {
          let activeMembers = membersByConversation[activeConversation.id] || []
          if (activeMembers.length === 0) {
            activeMembers = await fetchConversationMembers(activeConversation.id)
          }
          vault.assertSnapshot(secretSnapshot!)
          const remoteUser = activeMembers.find((member: any) => String(member.id ?? '') !== accountId)
          if (!remoteUser?.userId) throw new Error('Secret conversation peer is missing')
          const { e2eeEngine } = await import('../../lib/e2ee/E2EEEngine')
          vault.assertSnapshot(secretSnapshot!)
          await e2eeEngine.encryptMessage(remoteUser.userId, text, {
            clientMessageId: temporaryMessage.id,
            conversationId: activeConversation.id,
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
      if (!isCurrentOperation()) return

      updateOperationMessages((current: any) => ({
        ...current,
        [activeConversation.id]: retryMessage
          ? (current[activeConversation.id] ?? []).map((message: Message) =>
            message.id === retryMessage.id
              ? { ...message, createdAt: message.createdAt || new Date().toISOString(), state: 'sending', time: t('now') }
              : message,
          )
          : [...(current[activeConversation.id] ?? []), temporaryMessage],
      }))
      setShouldAutoScrollToLatest(true)

      setConversations((current: Conversation[] = []) =>
        isCurrentOperation() ? current.map((conversation) =>
          conversation.id === activeConversation.id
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
      setReplyingTo(null)

      const createdMessage = isSecret
        ? await deliverSecretOutbox(vault, secretSnapshot!, temporaryMessage.id, (entry) =>
          sendMessage(entry.conversationId, entry.ciphertext, entry.parentMessageId, true, entry.type, entry.clientMessageId),
        )
        : await sendMessage(activeConversation.id, text, parentMessageId, false, undefined, temporaryMessage.id)
      if (!isCurrentOperation()) return
      if (!isSecret) await removeQueuedMessage(temporaryMessage.id, accountId)
      if (!isCurrentOperation()) return
      emitTypingStop(activeConversation.id)
      updateTypingStatus(activeConversation.id, false).catch(() => undefined)
      lastSentTypingRef.current = {
        conversationId: activeConversation.id,
        isTyping: false,
      }

      if (typingStopTimerRef.current) {
        window.clearTimeout(typingStopTimerRef.current)
        typingStopTimerRef.current = null
      }

      updateOperationMessages((current: any) => ({
        ...current,
        [activeConversation.id]: dedupeMessagesById(
          (current[activeConversation.id] ?? []).map((message: Message) =>
            message.id === temporaryMessage.id ? createdMessage : message,
          ),
        ),
      }))
    } catch (error) {
      if (isSecret) {
        if (!secretSnapshot && currentUserIdRef.current === accountId) {
          const isEnglish = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en')
          pushToast(t('vaultUnlockRequired', {
            defaultValue: isEnglish
              ? 'Unlock your encrypted vault to send secret messages.'
              : 'Mở khóa kho mã hóa để gửi tin nhắn bí mật.',
          }), 'error')
          return
        }
        if (!isCurrentOperation()) return
        if (secretPrepared) {
          setMessagesByConversation((current: any) => isCurrentOperation() ? ({
            ...current,
            [activeConversation.id]: (current[activeConversation.id] ?? []).map((message: Message) =>
              message.id === temporaryMessage.id ? { ...message, state: 'failed' } : message,
            ),
          }) : current)
        }
        pushToast(t(secretPrepared ? 'sendRetainedErr' : 'secretChatEncryptErr'), 'error')
        return
      }
      if (!isCurrentOperation()) return
      const isPermanentError =
        error instanceof ApiRequestError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 401 &&
        error.status !== 408 &&
        error.status !== 429

      updateOperationMessages((current: any) => ({
        ...current,
        [activeConversation.id]: (current[activeConversation.id] ?? []).map((message: Message) =>
          message.id === temporaryMessage.id ? { ...message, state: 'failed' } : message,
        ),
      }))

      if (isPermanentError) {
        await removeQueuedMessage(temporaryMessage.id, accountId).catch(() => undefined)
        pushToast(error.message || t('sendRetainedErr'), 'error')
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
            ? `${error.message} ${t('sendRetainedSuffix')}`
            : t('sendRetainedErr'),
        )
      }
    } finally {
      if (isSecret) markQueueItemFlushing(temporaryMessage.id, false)
      if (currentUserIdRef.current === accountId) setIsSending(false)
    }
  }

  async function handleSendQuickMessage(text: string) {
    await sendActiveConversationMessage(text)
  }

  async function handleSendPoll(pollData: Omit<import('../../types').MessagePoll, 'id' | 'totalVotes' | 'isClosed'>) {
    if (!activeConversation) return
    if (activeConversation.type === 'secret') {
      pushToast(
        t('secretChatTextOnly', { defaultValue: 'Trò chuyện bí mật hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối.' }),
        'info',
      )
      return
    }
    const questionMod = applyModerationToText(pollData.question)
    if (questionMod.isBlocked) {
      pushToast(t('moderationBlocked'), 'error')
      return
    }
    const moderatedOptions = []
    for (const option of pollData.options) {
      const optMod = applyModerationToText(option.text)
      if (optMod.isBlocked) {
        pushToast(t('moderationBlocked'), 'error')
        return
      }
      moderatedOptions.push({ ...option, text: optMod.modified })
    }
    try {
      const createdMessage = await sendPoll(
        activeConversation.id,
        { ...pollData, question: questionMod.modified, options: moderatedOptions },
        replyingTo?.id,
      )
      setMessagesByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: dedupeMessagesById([...(current[activeConversation.id] ?? []), createdMessage]),
      }))
      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === activeConversation.id
            ? {
              ...conversation,
              lastMessage: t('pollCreated'),
              lastMessageByMe: true,
              lastMessageAt: createdMessage.createdAt ?? null,
              lastTime: createdMessage.time,
            }
            : conversation,
        ),
      )
      setReplyingTo(null)
    } catch (error) {
      pushToast(error instanceof Error ? error.message : t('createPollErr'))
    }
  }

  async function handleVotePoll(messageId: string, optionIds: string[]) {
    if (!activeConversation) return
    try {
      setMessagesByConversation((current: any) => {
        const conversationMessages = current[activeConversation.id] ?? []
        return {
          ...current,
          [activeConversation.id]: conversationMessages.map((msg: Message) => {
            if (msg.id === messageId && msg.poll) {
              const updatedPoll = { ...msg.poll }
              const prevVotedOptionIds = new Set(
                updatedPoll.options
                  .filter(o => o.voterIds.includes(currentUserIdRef.current))
                  .map(o => o.id)
              )
              let voteChange = 0
              updatedPoll.options = updatedPoll.options.map(o => {
                const isSelected = optionIds.includes(o.id)
                const wasSelected = prevVotedOptionIds.has(o.id)
                const voterIds = o.voterIds.filter(id => id !== currentUserIdRef.current)
                if (isSelected) voterIds.push(currentUserIdRef.current)

                if (isSelected && !wasSelected) voteChange++
                if (!isSelected && wasSelected) voteChange--

                return { ...o, voterIds }
              })
              updatedPoll.totalVotes += voteChange
              return { ...msg, poll: updatedPoll }
            }
            return msg
          })
        }
      })

      const updatedMessage = await votePoll(activeConversation.id, messageId, optionIds)
      if (updatedMessage) {
        setMessagesByConversation((current: any) => ({
          ...current,
          [activeConversation.id]: (current[activeConversation.id] ?? []).map((msg: Message) =>
            msg.id === messageId ? updatedMessage : msg,
          ),
        }))
      }
    } catch (error) {
      pushToast(error instanceof Error ? error.message : t('votePollErr'))
      fetchMessagesPage(activeConversation.id, { limit: MESSAGE_PAGE_LIMIT })
        .then((page) => {
          setMessagesByConversation((current: any) => ({
            ...current,
            [activeConversation.id]: mergeLatestMessages(current[activeConversation.id] ?? [], page.messages),
          }))
        })
        .catch(() => undefined)
    }
  }

  async function handleClosePoll(messageId: string) {
    if (!activeConversation) return
    try {
      const updatedMessage = await closePoll(activeConversation.id, messageId)
      if (updatedMessage) {
        setMessagesByConversation((current: any) => ({
          ...current,
          [activeConversation.id]: (current[activeConversation.id] ?? []).map((msg: Message) =>
            msg.id === messageId ? updatedMessage : msg,
          ),
        }))
      }
      pushToast(t('pollClosedSuccess', { defaultValue: 'Đã đóng bình chọn!' }), 'info')
    } catch (error) {
      pushToast(getErrorMessage(error, t('pollCloseErr', { defaultValue: 'Không thể đóng bình chọn!' })))
    }
  }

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

      setMessagesByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: dedupeMessagesById([...(current[activeConversation.id] ?? []), createdMessage]),
      }))
      setReplyingTo(null)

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

  async function handleDeleteMessage(messageId: string) {
    if (!activeConversation || busyMessageId) return

    try {
      setBusyMessageId(messageId)

      await deleteMessage(activeConversation.id, messageId)

      let nextLastMessageItem: Message | undefined
      setMessagesByConversation((current: any) => {
        const nextList = (current[activeConversation.id] ?? []).filter(
          (message: Message) => message.id !== messageId,
        )
        nextLastMessageItem = nextList.at(-1)
        return {
          ...current,
          [activeConversation.id]: nextList,
        }
      })
      setReplyingTo((current: any) => (current?.id === messageId ? null : current))

      const nextLastMessage = getAttachmentPreview(nextLastMessageItem, t)
      const nextLastTime = nextLastMessageItem?.time ?? ''

      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === activeConversation.id
            ? {
              ...conversation,
              lastMessage: nextLastMessage,
              lastMessageType: nextLastMessageItem?.type ?? null,
              lastMessageByMe: nextLastMessageItem?.author === 'me',
              lastMessageSenderName: nextLastMessageItem?.senderName ?? null,
              lastMessageIsAttachment: Boolean(nextLastMessageItem?.attachments?.length),
              lastMessageAt: nextLastMessageItem?.createdAt ?? null,
              lastTime: nextLastTime,
            }
            : conversation,
        ),
      )

      const [serverMessagePage, nextConversations] = await Promise.all([
        fetchMessagesPage(activeConversation.id, { limit: MESSAGE_PAGE_LIMIT }),
        fetchConversations(),
      ])

      setMessagesByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: mergeLatestMessages(current[activeConversation.id] ?? [], serverMessagePage.messages).filter(
          (message: Message) => message.id !== messageId,
        ),
      }))
      setMessagePaginationByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: {
          hasMore: current[activeConversation.id]?.hasMore ?? serverMessagePage.hasMore,
          isLoadingOlder: false,
          nextCursor: current[activeConversation.id]?.nextCursor ?? serverMessagePage.nextCursor,
        },
      }))
      setConversations(nextConversations)
    } catch (error) {
      pushToast(getErrorMessage(error, t('deleteMsgErr')))
      throw error
    } finally {
      setBusyMessageId('')
    }
  }

  async function handleRecallMessage(messageId: string) {
    if (!activeConversation || busyMessageId) return

    try {
      setBusyMessageId(messageId)

      const updatedConversation = await recallMessage(activeConversation.id, messageId)

      setMessagesByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: (current[activeConversation.id] ?? []).filter(
          (message: Message) => message.id !== messageId,
        ),
      }))
      setReplyingTo((current: any) => (current?.id === messageId ? null : current))

      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === activeConversation.id
            ? {
              ...conversation,
              ...updatedConversation,
              attachments: conversation.attachments,
            }
            : conversation,
        ),
      )

      const [serverMessagePage, nextConversations] = await Promise.all([
        fetchMessagesPage(activeConversation.id, { limit: MESSAGE_PAGE_LIMIT }),
        fetchConversations(),
      ])

      setMessagesByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: mergeLatestMessages(current[activeConversation.id] ?? [], serverMessagePage.messages).filter(
          (message: Message) => message.id !== messageId,
        ),
      }))
      setMessagePaginationByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: {
          hasMore: serverMessagePage.hasMore,
          isLoadingOlder: false,
          nextCursor: serverMessagePage.nextCursor,
        },
      }))
      setConversations(nextConversations)
    } catch (error) {
      pushToast(getErrorMessage(error, t('recallMsgErr')))
      throw error
    } finally {
      setBusyMessageId('')
    }
  }

  async function handleToggleMessagePin(messageId: string) {
    if (!activeConversation || busyMessageId) return

    try {
      setBusyMessageId(messageId)
      const updatedMessage = await toggleMessagePin(activeConversation.id, messageId)
      setMessagesByConversation((current: any) => ({
        ...current,
        [activeConversation.id]: (current[activeConversation.id] ?? []).map((message: Message) =>
          message.id === messageId ? updatedMessage : message,
        ),
      }))
    } catch (error) {
      pushToast(getErrorMessage(error, t('pinMsgErr')))
    } finally {
      setBusyMessageId('')
    }
  }

  async function handleForwardMessage(messageId: string, targetConversationId: string) {
    if (!activeConversation || busyMessageId) return

    try {
      setBusyMessageId(messageId)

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
      setBusyMessageId('')
    }
  }

  async function handleReportMessage(messageId: string) {
    if (!activeConversation || busyMessageId) return

    try {
      setBusyMessageId(messageId)
      const message = await reportMessage(
        activeConversation.id,
        messageId,
        t('reportMsgTitle'),
      )

      pushToast(message || t('reportMsgSuccess'), 'info')
    } catch (error) {
      pushToast(getErrorMessage(error, t('reportMsgErr')))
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
