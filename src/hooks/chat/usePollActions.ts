import type { MutableRefObject } from 'react'
import { closePoll, fetchMessagesPage, sendPoll, votePoll } from '../../services/api/chatApi'
import { dedupeMessagesById, mergeLatestMessages, MESSAGE_PAGE_LIMIT } from '../../services/core/offlineQueue'
import type { ChatAutoScrollBehavior } from '../../utils/chatAutoScroll'
import type { Conversation, Message, MessagePoll } from '../../types'
import { getErrorMessage } from '../../utils/errorMessage'

interface UsePollActionsProps {
  activeConversation: Conversation | undefined
  currentUserIdRef: MutableRefObject<string>
  replyingTo: Message | null
  t: any
  applyModerationToText: (text: string) => { isBlocked: boolean; modified: string }
  pushToast: (text: string, tone?: 'info' | 'error') => void
  setConversations: (updater: any) => void
  setMessagesByConversation: (updater: any) => void
  setReplyingTo: (next: any) => void
  setFocusedMessageId?: (id: string) => void
  requestAutoScrollToLatest?: (behavior?: ChatAutoScrollBehavior) => void
}

export function usePollActions({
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
}: UsePollActionsProps) {
  async function handleSendPoll(pollData: Omit<MessagePoll, 'id' | 'totalVotes' | 'isClosed'>) {
    if (!activeConversation) return
    if (activeConversation.type === 'secret') {
      pushToast(
        t('secretChatTextOnly', {
          defaultValue: 'Trò chuyện bí mật hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối.',
        }),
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
        [activeConversation.id]: dedupeMessagesById([
          ...(current[activeConversation.id] ?? []),
          createdMessage,
        ]),
      }))
      setFocusedMessageId?.('')
      requestAutoScrollToLatest?.('smooth')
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
                  .filter((o) => o.voterIds.includes(currentUserIdRef.current))
                  .map((o) => o.id),
              )
              let voteChange = 0
              updatedPoll.options = updatedPoll.options.map((o) => {
                const isSelected = optionIds.includes(o.id)
                const wasSelected = prevVotedOptionIds.has(o.id)
                const voterIds = o.voterIds.filter((id) => id !== currentUserIdRef.current)
                if (isSelected) voterIds.push(currentUserIdRef.current)

                if (isSelected && !wasSelected) voteChange++
                if (!isSelected && wasSelected) voteChange--

                return { ...o, voterIds }
              })
              updatedPoll.totalVotes += voteChange
              return { ...msg, poll: updatedPoll }
            }
            return msg
          }),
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
            [activeConversation.id]: mergeLatestMessages(
              current[activeConversation.id] ?? [],
              page.messages,
            ),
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
      pushToast(
        getErrorMessage(error, t('pollCloseErr', { defaultValue: 'Không thể đóng bình chọn!' })),
      )
    }
  }

  return {
    handleClosePoll,
    handleSendPoll,
    handleVotePoll,
  }
}
