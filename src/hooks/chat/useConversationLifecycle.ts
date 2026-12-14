import { getErrorMessage } from '../../utils/errorMessage'
import {
  acceptMessageRequest,
  archiveConversation,
  createDirectConversation,
  createGroupConversation,
  createSecretConversation,
  declineMessageRequest,
  fetchConversations,
  hideConversation,
  unarchiveConversation,
} from '../../services/api/chatApi'
import { blockContact, unblockContact } from '../../services/api/contactApi'
import { toAppPath } from '../../services/core/appRoutes'
import { removeQueuedMessagesForConversation } from '../../services/core/offlineQueue'
import { getStoredAuthSession } from '../../services/storage/authStorage'
import type { ContactUser, Conversation } from '../../types'
import type { ConfirmDialogState } from '../../components/ui/ConfirmDialog'

interface UseConversationLifecycleProps {
  activeConversation?: Conversation
  activeId: string
  archivedConversations: Conversation[]
  busyConversationAction: string
  conversations: Conversation[]
  isCreatingGroup: boolean
  t: any
  pushToast: (text: string, tone?: 'info' | 'error') => void
  setErrorMessage: (message: string) => void
  setActiveId: (id: string) => void
  setActiveView: (view: any) => void
  setArchivedConversations: (updater: any) => void
  invalidateArchivedConversations?: () => void
  setBusyConversationAction: (action: string) => void
  setConfirmDialog: (dialog: ConfirmDialogState | null) => void
  setConversations: (updater: any) => void
  setConversationFilter: React.Dispatch<React.SetStateAction<any>>
  setIsCreatingGroup: (isCreating: boolean) => void
  setIsDetailOpen: (isOpen: boolean) => void
  setMembersByConversation: (updater: any) => void
  setMessagesByConversation: (updater: any) => void
  setMessagePaginationByConversation: (updater: any) => void
  setDraft: (draft: string) => void
  handleSelectConversation: (id: string) => void
}

export function useConversationLifecycle({
  activeConversation,
  activeId,
  archivedConversations,
  busyConversationAction,
  conversations,
  isCreatingGroup,
  t,
  pushToast,
  setErrorMessage,
  setActiveId,
  setActiveView,
  setArchivedConversations,
  invalidateArchivedConversations,
  setBusyConversationAction,
  setConfirmDialog,
  setConversations,
  setConversationFilter,
  setIsCreatingGroup,
  setIsDetailOpen,
  setMembersByConversation,
  setMessagesByConversation,
  setMessagePaginationByConversation,
  setDraft,
  handleSelectConversation,
}: UseConversationLifecycleProps) {
  async function handleAcceptMessageRequest(conversationId: string) {
    if (busyConversationAction) return
    try {
      setBusyConversationAction('accept-request')
      const response = await acceptMessageRequest(conversationId)
      setConversations((current: Conversation[] = []) =>
        current.map((c) =>
          c.id === conversationId
            ? { ...c, ...response.conversation, messageRequestStatus: 'none', attachments: c.attachments }
            : c,
        ),
      )
      setConversationFilter('all')
      pushToast(response.message || t('acceptRequestSuccess', { defaultValue: 'Đã chấp nhận tin nhắn chờ!' }), 'info')
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('acceptRequestErr', { defaultValue: 'Không thể chấp nhận tin nhắn chờ!' })))
    } finally {
      setBusyConversationAction('')
    }
  }

  async function handleDeclineMessageRequest(conversationId: string) {
    if (busyConversationAction) return
    try {
      setBusyConversationAction('decline-request')
      const response = await declineMessageRequest(conversationId)
      const nextConversations = conversations.filter((c) => c.id !== conversationId)
      setConversations(nextConversations)
      if (activeId === conversationId) {
        const nextId = nextConversations[0]?.id || ''
        setActiveId(nextId)
        window.history.replaceState(
          null,
          '',
          nextId ? toAppPath({ view: 'chat', conversationId: nextId }) : toAppPath({ view: 'chat' }),
        )
      }
      pushToast(response.message || t('declineRequestSuccess', { defaultValue: 'Đã từ chối tin nhắn chờ!' }), 'info')
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('declineRequestErr', { defaultValue: 'Không thể từ chối tin nhắn chờ!' })))
    } finally {
      setBusyConversationAction('')
    }
  }

  async function archiveConversationByIdConfirmed(conversationId: string) {
    try {
      setBusyConversationAction('archive')
      setErrorMessage('')
      await archiveConversation(conversationId)
      const nextConversations = conversations.filter((c) => c.id !== conversationId)
      setConversations(nextConversations)
      setMessagesByConversation((current: any) => {
        const next = { ...current }
        delete next[conversationId]
        return next
      })
      setMessagePaginationByConversation((current: any) => {
        const next = { ...current }
        delete next[conversationId]
        return next
      })
      invalidateArchivedConversations?.()
      if (activeId === conversationId) {
        const nextConversationId = nextConversations[0]?.id || ''
        setActiveId(nextConversationId)
        window.history.replaceState(
          null,
          '',
          nextConversationId
            ? toAppPath({ view: 'chat', conversationId: nextConversationId })
            : toAppPath({ view: 'chat' }),
        )
      }
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('archiveErr')))
    } finally {
      setBusyConversationAction('')
    }
  }

  async function handleArchiveConversationById(conversationId: string) {
    const target = conversations.find((c) => c.id === conversationId)
    if (!target || busyConversationAction) return
    setConfirmDialog({
      title: t('archiveTitle'),
      description: t('archiveDesc', { name: target.name }),
      confirmLabel: t('archiveBtn'),
      tone: 'danger',
      onConfirm: () => archiveConversationByIdConfirmed(conversationId),
    })
  }

  async function archiveActiveConversation() {
    if (!activeConversation || busyConversationAction) return

    try {
      setBusyConversationAction('archive')
      setErrorMessage('')

      await archiveConversation(activeConversation.id)

      const nextConversations = conversations.filter(
        (conversation) => conversation.id !== activeConversation.id,
      )
      const nextConversationId = nextConversations[0]?.id || ''

      setConversations(nextConversations)
      setMessagesByConversation((current: any) => {
        const next = { ...current }
        delete next[activeConversation.id]
        return next
      })
      setMessagePaginationByConversation((current: any) => {
        const next = { ...current }
        delete next[activeConversation.id]
        return next
      })
      invalidateArchivedConversations?.()
      setActiveId(nextConversationId)

      if (nextConversationId) {
        window.history.replaceState(null, '', toAppPath({ view: 'chat', conversationId: nextConversationId }))
      } else {
        window.history.replaceState(null, '', toAppPath({ view: 'chat' }))
      }
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('archiveErr')))
    } finally {
      setBusyConversationAction('')
    }
  }

  async function handleArchiveConversation() {
    if (!activeConversation || busyConversationAction) return

    setConfirmDialog({
      title: t('archiveTitle'),
      description: t('archiveDesc', { name: activeConversation.name }),
      confirmLabel: t('archiveBtn'),
      tone: 'danger',
      onConfirm: archiveActiveConversation,
    })
  }

  async function deleteConversationFromInbox(conversationId: string) {
    if (busyConversationAction) return

    try {
      setBusyConversationAction('delete-conversation')
      setErrorMessage('')

      await hideConversation(conversationId)
      await removeQueuedMessagesForConversation(conversationId, getStoredAuthSession()?.user?.id).catch(() => undefined)

      const nextConversations = conversations.filter((conversation) => conversation.id !== conversationId)
      const nextArchivedConversations = archivedConversations.filter((conversation) => conversation.id !== conversationId)
      const nextConversationId = activeId === conversationId ? nextConversations[0]?.id || '' : activeId

      setConversations(nextConversations)
      setArchivedConversations(nextArchivedConversations)
      setMessagesByConversation((current: any) => {
        const next = { ...current }
        delete next[conversationId]
        return next
      })
      setMessagePaginationByConversation((current: any) => {
        const next = { ...current }
        delete next[conversationId]
        return next
      })
      setMembersByConversation((current: any) => {
        const next = { ...current }
        delete next[conversationId]
        return next
      })

      if (activeId === conversationId) {
        setActiveId(nextConversationId)
        setIsDetailOpen(false)
        window.history.replaceState(
          null,
          '',
          nextConversationId
            ? toAppPath({ view: 'chat', conversationId: nextConversationId })
            : toAppPath({ view: 'chat' }),
        )
      }

      pushToast(t('deleteSuccess'), 'info')
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('deleteErr')))
    } finally {
      setBusyConversationAction('')
    }
  }

  function handleDeleteConversation(conversationId: string) {
    if (busyConversationAction) return

    const conversation =
      conversations.find((item) => item.id === conversationId) ||
      archivedConversations.find((item) => item.id === conversationId)

    setConfirmDialog({
      title: t('deleteTitle'),
      description: t('deleteDesc', { name: conversation?.name || t('thisConversation') }),
      confirmLabel: t('deleteBtn'),
      tone: 'danger',
      onConfirm: () => deleteConversationFromInbox(conversationId),
    })
  }

  async function restoreArchivedConversation(conversationId: string) {
    if (busyConversationAction) return

    try {
      setBusyConversationAction('restore')
      setErrorMessage('')

      const restoredConversation = await unarchiveConversation(conversationId)
      const nextConversations = await fetchConversations()

      setArchivedConversations((current: Conversation[] = []) =>
        current.filter((conversation) => conversation.id !== conversationId),
      )
      invalidateArchivedConversations?.()
      setConversations(nextConversations)
      setConversationFilter('all')
      handleSelectConversation(restoredConversation.id)
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('unarchiveErr')))
    } finally {
      setBusyConversationAction('')
    }
  }

  function handleRestoreConversation(conversationId: string) {
    if (busyConversationAction) return

    const conversation = archivedConversations.find((item) => item.id === conversationId)

    setConfirmDialog({
      title: t('unarchiveTitle'),
      description: t('unarchiveDesc', { name: conversation?.name || t('thisConversation') }),
      confirmLabel: t('unarchiveBtn'),
      onConfirm: () => restoreArchivedConversation(conversationId),
    })
  }

  async function toggleActiveConversationBlocked() {
    if (!activeConversation || busyConversationAction || !activeConversation.contactId) return

    try {
      setBusyConversationAction('block')
      setErrorMessage('')

      const response = activeConversation.blocked
        ? await unblockContact(activeConversation.contactId)
        : await blockContact(activeConversation.contactId)
      const isBlocked = response.friendshipStatus === 'blocked'

      setConversations((current: Conversation[] = []) =>
        current.map((conversation) =>
          conversation.id === activeConversation.id
            ? {
              ...conversation,
              blocked: isBlocked,
              friendshipStatus: response.friendshipStatus,
              status: isBlocked ? t('statusBlocked') : conversation.status,
            }
            : conversation,
        ),
      )

      if (isBlocked) {
        setDraft('')
      }
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t('blockErr')))
    } finally {
      setBusyConversationAction('')
    }
  }

  async function handleToggleBlocked() {
    if (!activeConversation || busyConversationAction || !activeConversation.contactId) return

    setConfirmDialog({
      title: activeConversation.blocked ? t('unblockTitle') : t('blockTitle'),
      description: activeConversation.blocked ? t('unblockDesc') : t('blockDesc'),
      confirmLabel: activeConversation.blocked ? t('unblockBtn') : t('blockBtn'),
      tone: activeConversation.blocked ? 'default' : 'danger',
      onConfirm: toggleActiveConversationBlocked,
    })
  }

  async function handleCreateGroup(payload: {
    title: string
    description?: string
    memberIds: string[]
    avatar?: File | null
  }) {
    if (isCreatingGroup) return

    try {
      setIsCreatingGroup(true)

      const conversation = await createGroupConversation(payload)

      setConversations((current: Conversation[] = []) => [conversation, ...current])
      handleSelectConversation(conversation.id)
      setIsDetailOpen(true)
    } catch (error) {
      pushToast(getErrorMessage(error, t('createGroupErr')))
      throw error
    } finally {
      setIsCreatingGroup(false)
    }
  }

  async function handleStartDirectMessage(user: Pick<ContactUser, 'id' | 'fullName' | 'friendshipStatus' | 'contactId'>) {
    try {
      const conversation = await createDirectConversation(user.id)

      setConversations((current: Conversation[] = []) => [
        conversation,
        ...current.filter((item) => item.id !== conversation.id),
      ])
      setConversationFilter('all')
      setActiveView('chat')
      handleSelectConversation(conversation.id)
      pushToast(
        conversation.friendshipStatus === 'accepted'
          ? t('dmOpened')
          : t('dmOpenedHidden'),
        'info',
      )
      return true
    } catch (error) {
      pushToast(getErrorMessage(error, t('openChatErr')), 'error')
      return false
    }
  }

  async function handleStartSecretChat(user: Pick<ContactUser, 'id' | 'fullName' | 'friendshipStatus' | 'contactId'>) {
    try {
      const conversation = await createSecretConversation(user.id)

      setConversations((current: Conversation[] = []) => [
        conversation,
        ...current.filter((item) => item.id !== conversation.id),
      ])
      setConversationFilter('all')
      setActiveView('chat')
      handleSelectConversation(conversation.id)
      pushToast(
        t('secretChatOpened', { defaultValue: 'Đã mở cuộc trò chuyện bí mật (E2EE)!' }),
        'info',
      )
      return true
    } catch (error) {
      pushToast(getErrorMessage(error, t('secretChatOpenErr', { defaultValue: 'Không thể mở cuộc trò chuyện bí mật!' })), 'error')
      return false
    }
  }

  return {
    handleAcceptMessageRequest,
    handleDeclineMessageRequest,
    handleArchiveConversation,
    handleArchiveConversationById,
    handleDeleteConversation,
    handleRestoreConversation,
    handleToggleBlocked,
    handleCreateGroup,
    handleStartDirectMessage,
    handleStartSecretChat,
  }
}
