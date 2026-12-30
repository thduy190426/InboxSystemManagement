import { getErrorMessage } from '../../utils/errorMessage'
import { writeSystemThemeColor } from '../../utils/systemThemeColor'
import {
  fetchConversations,
  markConversationRead,
  markConversationUnread,
  updateConversationBackground,
  updateConversationQuickEmoji,
  updateConversationSettings,
} from '../../services/api/chatApi'
import { fetchFriends, updateContactNickname } from '../../services/api/contactApi'
import type { Conversation } from '../../types'

interface UseConversationPreferencesProps {
  activeConversation?: Conversation
  currentUserId?: string | number | null
  busyConversationAction: string
  conversations: Conversation[]
  t: any
  pushToast: (text: string, tone?: 'info' | 'error') => void
  setErrorMessage: (message: string) => void
  setBusyConversationAction: (action: string) => void
  setConversations: (updater: any) => void
  setFriends: (updater: any) => void
}

export function useConversationPreferences({
  activeConversation,
  currentUserId,
  busyConversationAction,
  conversations,
  t,
  pushToast,
  setErrorMessage,
  setBusyConversationAction,
  setConversations,
  setFriends,
}: UseConversationPreferencesProps) {
  async function handleUpdateBackground(payload: { backgroundImage?: File | null; removeBackground?: boolean }) {
    if (!activeConversation || busyConversationAction) return

    try {
      setBusyConversationAction('background')
      const updatedConversation = await updateConversationBackground(activeConversation.id, payload)

      try {
        const newUrl = updatedConversation.backgroundImage || 'null'
        const oldUrl = activeConversation.backgroundImage || ''
        localStorage.setItem(`bg-override-${activeConversation.id}`, newUrl)
        localStorage.setItem(`bg-known-backend-${activeConversation.id}`, oldUrl)
      } catch (e) { }

      setTimeout(() => {
        fetchConversations().then(setConversations).catch(() => undefined)
      }, 5000)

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
    } catch (error) {
      if (error instanceof Error) {
        pushToast(error.message, 'error')
      } else {
        pushToast(t('bgUpdateErr'), 'error')
      }
    } finally {
      setBusyConversationAction('')
    }
  }

  async function handleUpdateQuickEmoji(emoji: string) {
    if (!activeConversation || busyConversationAction) return
    try {
      setBusyConversationAction('emoji')
      const updatedConversation = await updateConversationQuickEmoji(activeConversation.id, emoji)

      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === activeConversation.id
            ? { ...conversation, quickEmoji: updatedConversation?.quickEmoji || emoji }
            : conversation,
        ),
      )
    } catch (error) {
      pushToast(t('emojiUpdateErr'), 'error')
    } finally {
      setBusyConversationAction('')
    }
  }

  async function handleTogglePinned() {
    if (!activeConversation || busyConversationAction) return

    try {
      setBusyConversationAction('pin')
      setErrorMessage('')

      const updatedConversation = await updateConversationSettings(activeConversation.id, {
        pinned: !activeConversation.pinned,
      })

      setConversations((current: Conversation[] = []) =>
        current
          .map((conversation) =>
            conversation.id === activeConversation.id
              ? { ...conversation, pinned: updatedConversation.pinned }
              : conversation,
          )
          .sort((first: any, second: any) => Number(second.pinned) - Number(first.pinned)),
      )
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('pinUpdateErr')))
    } finally {
      setBusyConversationAction('')
    }
  }

  async function handleToggleMuted(targetConversationId?: string, mutedUntil?: string | null) {
    const target = targetConversationId
      ? conversations.find((c) => c.id === targetConversationId)
      : activeConversation
    if (!target || busyConversationAction) return

    try {
      setBusyConversationAction('mute')
      setErrorMessage('')

      const nextMuted = mutedUntil !== undefined ? true : !target.muted
      const updatedConversation = await updateConversationSettings(target.id, {
        muted: nextMuted,
        ...(mutedUntil !== undefined ? { mutedUntil } : { mutedUntil: null }),
      })

      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === target.id
            ? {
              ...conversation,
              muted: updatedConversation.muted,
              mutedUntil: updatedConversation.mutedUntil ?? null,
            }
            : conversation,
        ),
      )
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('muteUpdateErr')))
    } finally {
      setBusyConversationAction('')
    }
  }

  async function handleToggleRestricted(targetConversationId?: string) {
    const target = targetConversationId
      ? conversations.find(
          (c) =>
            c.id === targetConversationId ||
            (c.contactId && c.contactId === targetConversationId) ||
            String(c.userId) === String(targetConversationId),
        )
      : activeConversation
    if (!target || busyConversationAction) return

    try {
      setBusyConversationAction('restrict')
      const nextRestricted = !target.restricted
      const updatedConversation = await updateConversationSettings(target.id, {
        restricted: nextRestricted,
      })

      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === target.id
            ? {
              ...conversation,
              restricted: updatedConversation.restricted,
              muted: updatedConversation.muted,
            }
            : conversation,
        ),
      )
      pushToast(
        nextRestricted
          ? t('restrictedSuccess', { defaultValue: 'Đã hạn chế tài khoản này.' })
          : t('unrestrictedSuccess', { defaultValue: 'Đã bỏ hạn chế tài khoản.' }),
        'info',
      )
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('restrictUpdateErr', { defaultValue: 'Không thể cập nhật trạng thái hạn chế' })))
    } finally {
      setBusyConversationAction('')
    }
  }

  async function handleUpdateThemeColor(themeColor: string | null) {
    if (!activeConversation || busyConversationAction) return
    try {
      setBusyConversationAction('theme')
      const updatedConversation = await updateConversationSettings(activeConversation.id, {
        themeColor,
      })
      const nextThemeColor = updatedConversation.themeColor ?? null
      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === activeConversation.id
            ? { ...conversation, themeColor: nextThemeColor }
            : conversation,
        ),
      )
      writeSystemThemeColor(currentUserId, nextThemeColor)
      pushToast(
        nextThemeColor
          ? t('panels:themeUpdated', { defaultValue: 'Đã cập nhật màu chủ đề' })
          : t('panels:themeReset', { defaultValue: 'Đã khôi phục màu chủ đề mặc định' }),
        'info',
      )
    } catch (error) {
      const message = getErrorMessage(error, t('panels:themeUpdateErr', { defaultValue: 'Không thể đổi màu chủ đề' }))
      setErrorMessage(message)
      pushToast(message, 'error')
    } finally {
      setBusyConversationAction('')
    }
  }

  async function handleUpdateGroupSettings(settings: {
    requireJoinApproval?: boolean
    onlyAdminsCanSend?: boolean
  }) {
    if (!activeConversation || busyConversationAction) return
    try {
      setBusyConversationAction('group-settings')
      const updatedConversation = await updateConversationSettings(activeConversation.id, settings)
      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === activeConversation.id
            ? {
              ...conversation,
              requireJoinApproval: updatedConversation.requireJoinApproval,
              onlyAdminsCanSend: updatedConversation.onlyAdminsCanSend,
            }
            : conversation,
        ),
      )
      pushToast(t('groupSettingsUpdated', { defaultValue: 'Đã cập nhật cài đặt nhóm' }), 'info')
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('groupSettingsErr', { defaultValue: 'Không thể cập nhật cài đặt nhóm' })))
    } finally {
      setBusyConversationAction('')
    }
  }

  async function handleToggleMarkUnread(conversationId: string) {
    const target = conversations.find((c) => c.id === conversationId)
    if (!target || busyConversationAction) return
    try {
      setBusyConversationAction('unread')
      if (target.unread > 0) {
        await markConversationRead(conversationId)
        setConversations((current: Conversation[] = []) =>
          current.map((c) =>
            c.id === conversationId ? { ...c, unread: 0, markedUnread: false, unreadSenders: [] } : c,
          ),
        )
      } else {
        const updated = await markConversationUnread(conversationId)
        setConversations((current: Conversation[] = []) =>
          current.map((c) =>
            c.id === conversationId
              ? { ...c, unread: Math.max(updated.unread || 1, 1), markedUnread: true }
              : c,
          ),
        )
      }
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('markUnreadErr', { defaultValue: 'Không thể cập nhật trạng thái chưa đọc' })))
    } finally {
      setBusyConversationAction('')
    }
  }

  async function handleTogglePinConversation(conversationId: string, pinned: boolean) {
    if (busyConversationAction) return

    try {
      setBusyConversationAction('pin-conversation')
      setErrorMessage('')

      const updatedConversation = await updateConversationSettings(conversationId, { pinned })

      setConversations((current: Conversation[] = []) => {
        const next = current.map((c: Conversation) =>
          c.id === conversationId
            ? { ...c, ...updatedConversation, attachments: c.attachments }
            : c,
        )
        return [...next.filter((c: Conversation) => c.pinned), ...next.filter((c: Conversation) => !c.pinned)]
      })

      pushToast(pinned ? t('pinSuccess') : t('unpinSuccess'), 'info')
    } catch (error) {
      const message = getErrorMessage(error, t('pinErr'))
      setErrorMessage(message)
      pushToast(message, 'error')
    } finally {
      setBusyConversationAction('')
    }
  }

  async function handleUpdateContactNickname(nickname: string) {
    if (!activeConversation || busyConversationAction || !activeConversation.contactId) return

    try {
      setBusyConversationAction('nickname')
      setErrorMessage('')
      const response = await updateContactNickname(activeConversation.contactId, nickname)
      const [nextConversations, nextFriends] = await Promise.all([
        fetchConversations(),
        fetchFriends(),
      ])

      setConversations(nextConversations)
      setFriends(nextFriends)
      pushToast(
        response?.message ||
          (nickname.trim()
            ? t('aliasSaved', { defaultValue: 'Đã cập nhật biệt danh' })
            : t('aliasRemoved', { defaultValue: 'Đã xóa biệt danh' })),
        'info',
      )
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('nicknameErr')))
    } finally {
      setBusyConversationAction('')
    }
  }

  return {
    handleUpdateBackground,
    handleUpdateQuickEmoji,
    handleTogglePinned,
    handleToggleMuted,
    handleToggleRestricted,
    handleUpdateThemeColor,
    handleUpdateGroupSettings,
    handleToggleMarkUnread,
    handleTogglePinConversation,
    handleUpdateContactNickname,
  }
}
