import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Conversation, ContactUser, AppNotification } from '../../types'
import { fetchConversations } from '../../services/api/chatApi'
import { fetchFriends, fetchIncomingRequests } from '../../services/api/contactApi'
import { fetchNotificationsPage, type NotificationsPageResponse } from '../../services/api/notificationApi'

export function useChatData() {
  const queryClient = useQueryClient()

  const {
    data: conversations = [],
    isLoading: isConversationsLoading,
    isError: isConversationsError,
  } = useQuery<Conversation[]>({
    queryKey: ['conversations'],
    queryFn: () => fetchConversations(),
    refetchInterval: () => (typeof document !== 'undefined' && document.visibilityState === 'hidden' ? false : 180_000),
    refetchIntervalInBackground: false,
    staleTime: 30_000,
  })

  const setConversations = useCallback(
    (updater: React.SetStateAction<any>) => {
      queryClient.setQueryData(['conversations'], updater)
    },
    [queryClient],
  )

  const {
    data: archivedConversations = [],
    isLoading: isArchivedConversationsLoading,
    isError: isArchivedConversationsError,
  } = useQuery<Conversation[]>({
    queryKey: ['archivedConversations'],
    queryFn: () => fetchConversations({ archived: true }),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  })

  const setArchivedConversations = useCallback(
    (updater: React.SetStateAction<any>) => {
      queryClient.setQueryData(['archivedConversations'], updater)
    },
    [queryClient],
  )

  const { data: friends = [] } = useQuery<ContactUser[]>({
    queryKey: ['friends'],
    queryFn: () => fetchFriends(),
  })

  const setFriends = useCallback(
    (updater: React.SetStateAction<any>) => {
      queryClient.setQueryData(['friends'], updater)
    },
    [queryClient],
  )

  const { data: friendRequests = [] } = useQuery<ContactUser[]>({
    queryKey: ['friendRequests'],
    queryFn: () => fetchIncomingRequests(),
  })

  const setFriendRequests = useCallback(
    (updater: React.SetStateAction<any>) => {
      queryClient.setQueryData(['friendRequests'], updater)
    },
    [queryClient],
  )

  const {
    data: notificationsPage,
    isLoading: isNotificationsLoading,
    isError: isNotificationsError,
    refetch: refetchNotifications,
  } = useQuery<NotificationsPageResponse>({
    queryKey: ['notifications'],
    queryFn: () => fetchNotificationsPage(50, 0),
    refetchInterval: () => (typeof document !== 'undefined' && document.visibilityState === 'hidden' ? false : 180_000),
    refetchIntervalInBackground: false,
    staleTime: 30_000,
  })

  const notifications = notificationsPage?.notifications ?? []
  const notificationsHasMore = Boolean(notificationsPage?.hasMore)

  const setNotifications = useCallback(
    (updater: React.SetStateAction<AppNotification[]>) => {
      queryClient.setQueryData<NotificationsPageResponse>(['notifications'], (prev) => {
        const currentList = prev?.notifications ?? []
        const nextList =
          typeof updater === 'function' ? updater(currentList) : updater
        return {
          notifications: nextList,
          hasMore: prev?.hasMore ?? false,
          unreadCount: nextList.filter((n) => !n.readAt).length,
        }
      })
    },
    [queryClient],
  )

  const setNotificationsHasMore = useCallback(
    (hasMore: boolean) => {
      queryClient.setQueryData<NotificationsPageResponse>(['notifications'], (prev) => ({
        notifications: prev?.notifications ?? [],
        hasMore,
        unreadCount: prev?.unreadCount ?? 0,
      }))
    },
    [queryClient],
  )

  const invalidateArchivedConversations = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['archivedConversations'] })
  }, [queryClient])

  return {
    conversations,
    isConversationsLoading,
    isConversationsError,
    setConversations,
    archivedConversations,
    isArchivedConversationsLoading,
    isArchivedConversationsError,
    setArchivedConversations,
    invalidateArchivedConversations,
    friends,
    setFriends,
    friendRequests,
    setFriendRequests,
    notifications,
    notificationsHasMore,
    isNotificationsLoading,
    isNotificationsError,
    refetchNotifications,
    setNotifications,
    setNotificationsHasMore,
  }
}
