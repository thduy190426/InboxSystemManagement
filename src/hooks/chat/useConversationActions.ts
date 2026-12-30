import type { Conversation } from '../../types'
import type { ConfirmDialogState } from '../../components/ui/ConfirmDialog'
import { useConversationLifecycle } from './useConversationLifecycle'
import { useConversationPreferences } from './useConversationPreferences'

interface UseConversationActionsProps {
  activeConversation?: Conversation
  activeId: string
  currentUserId?: string | number | null
  archivedConversations: Conversation[]
  busyConversationAction: string
  conversations: Conversation[]
  isCreatingGroup: boolean
  t: any
  pushToast: (text: string, tone?: 'info' | 'error') => void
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
  setFriends: (updater: any) => void
  setMembersByConversation: (updater: any) => void
  setMessagesByConversation: (updater: any) => void
  setMessagePaginationByConversation: (updater: any) => void
  setDraft: (draft: string) => void
  handleSelectConversation: (id: string) => void
}

export function useConversationActions(props: UseConversationActionsProps) {
  function setErrorMessage(message: string) {
    if (message) {
      props.pushToast(message)
    }
  }

  const preferences = useConversationPreferences({
    activeConversation: props.activeConversation,
    currentUserId: props.currentUserId,
    busyConversationAction: props.busyConversationAction,
    conversations: props.conversations,
    t: props.t,
    pushToast: props.pushToast,
    setErrorMessage,
    setBusyConversationAction: props.setBusyConversationAction,
    setConversations: props.setConversations,
    setFriends: props.setFriends,
  })

  const lifecycle = useConversationLifecycle({
    activeConversation: props.activeConversation,
    activeId: props.activeId,
    archivedConversations: props.archivedConversations,
    busyConversationAction: props.busyConversationAction,
    conversations: props.conversations,
    isCreatingGroup: props.isCreatingGroup,
    t: props.t,
    pushToast: props.pushToast,
    setErrorMessage,
    setActiveId: props.setActiveId,
    setActiveView: props.setActiveView,
    setArchivedConversations: props.setArchivedConversations,
    invalidateArchivedConversations: props.invalidateArchivedConversations,
    setBusyConversationAction: props.setBusyConversationAction,
    setConfirmDialog: props.setConfirmDialog,
    setConversations: props.setConversations,
    setConversationFilter: props.setConversationFilter,
    setIsCreatingGroup: props.setIsCreatingGroup,
    setIsDetailOpen: props.setIsDetailOpen,
    setMembersByConversation: props.setMembersByConversation,
    setMessagesByConversation: props.setMessagesByConversation,
    setMessagePaginationByConversation: props.setMessagePaginationByConversation,
    setDraft: props.setDraft,
    handleSelectConversation: props.handleSelectConversation,
  })

  return {
    ...preferences,
    ...lifecycle,
  }
}
