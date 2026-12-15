import type {
  AppNotification,
  MilestonePreferences,
  UpcomingMilestone,
} from '../../types'
import { requestJson } from './apiClient'

export type NotificationsPageResponse = {
  notifications: AppNotification[]
  hasMore?: boolean
  unreadCount?: number
}

export async function fetchMilestonePreferences() {
  const response = await requestJson<{ preferences: MilestonePreferences }>(
    '/notifications/milestones/preferences',
  )
  return response.preferences
}

export async function updateMilestonePreferences(
  patch: Partial<MilestonePreferences>,
) {
  const response = await requestJson<{
    message: string
    preferences: MilestonePreferences
  }>('/notifications/milestones/preferences', {
    method: 'PUT',
    body: JSON.stringify(patch),
  })
  return response
}

export async function fetchUpcomingMilestones(days = 30) {
  const params = new URLSearchParams({ days: String(days) })
  const response = await requestJson<{ milestones: UpcomingMilestone[] }>(
    `/notifications/milestones/upcoming?${params.toString()}`,
  )
  return response.milestones
}

export async function fetchNotificationsPage(limit = 50, offset = 0) {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  })
  return requestJson<NotificationsPageResponse>(`/notifications?${params.toString()}`)
}

export async function fetchNotifications() {
  const response = await fetchNotificationsPage(50, 0)
  return response.notifications
}

export async function markNotificationRead(notificationId: string) {
  await requestJson(`/notifications/${notificationId}/read`, {
    method: 'POST',
  })
}

export async function markAllNotificationsRead() {
  await requestJson('/notifications/read-all', {
    method: 'POST',
  })
}

export async function markConversationNotificationsRead(conversationId: string) {
  await requestJson(`/notifications/conversations/${conversationId}/read`, {
    method: 'POST',
  })
}

export async function deleteNotification(notificationId: string) {
  await requestJson(`/notifications/${notificationId}`, {
    method: 'DELETE',
  })
}

export async function clearAllNotifications() {
  await requestJson('/notifications', {
    method: 'DELETE',
  })
}
