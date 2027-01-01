import type { Conversation, ConversationMember, GroupJoinRequest } from '../../../types'
import i18n from '../../../i18n'
import { apiFetch } from '../apiClient'
import { getStoredRefreshToken } from '../../storage/authStorage'
import { request } from './chatApiRequest'
import { localizeServerMessage } from '../../../utils/localizeServerMessage'

type ConversationResponse = {
  conversation: Conversation
}

type ConversationMembersResponse = {
  members: ConversationMember[]
}

export type GroupInviteDetails = {
  token: string
  expiresAt: string | null
  maxUses: number | null
  usesCount: number
}

type GroupInviteResponse = {
  token: string
  expiresAt?: string | null
  maxUses?: number | null
  usesCount?: number
}

type GroupJoinRequestsResponse = {
  requests: GroupJoinRequest[]
}

type GroupJoinResponse = {
  status: 'pending' | 'joined'
  message?: string
  conversation?: Conversation
}

export async function createGroupConversation(payload: {
  title: string
  description?: string
  memberIds: string[]
  avatar?: File | null
}) {
  const formData = new FormData()

  formData.append('title', payload.title)
  if (payload.description) {
    formData.append('description', payload.description)
  }
  formData.append('memberIds', JSON.stringify(payload.memberIds))

  if (payload.avatar) {
    formData.append('avatar', payload.avatar)
  }

  const response = await apiFetch('/conversations/groups', {
    method: 'POST',
    body: formData,
  })
  const body = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(localizeServerMessage(body.message) || i18n.t('api.error', { defaultValue: 'Không thể tạo nhóm' }))
  }

  return (body as ConversationResponse).conversation
}

export async function fetchConversationMembers(conversationId: string) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/members`,
  )

  return response.members
}

export async function fetchGroupInvite(conversationId: string) {
  const response = await request<GroupInviteResponse>(`/conversations/${conversationId}/invite`)

  return response.token
}

export async function fetchGroupInviteDetails(conversationId: string): Promise<GroupInviteDetails> {
  const response = await request<GroupInviteResponse>(`/conversations/${conversationId}/invite`)

  return {
    token: response.token,
    expiresAt: response.expiresAt ?? null,
    maxUses: response.maxUses ?? null,
    usesCount: Number(response.usesCount ?? 0),
  }
}

export async function resetGroupInvite(
  conversationId: string,
  options?: { expiresInHours?: number | null; maxUses?: number | null },
) {
  const response = await request<GroupInviteResponse>(
    `/conversations/${conversationId}/invite/reset`,
    {
      method: 'POST',
      body: JSON.stringify(options || {}),
    },
  )

  return response.token
}

export async function resetGroupInviteWithDetails(
  conversationId: string,
  options?: { expiresInHours?: number | null; maxUses?: number | null },
): Promise<GroupInviteDetails> {
  const response = await request<GroupInviteResponse>(
    `/conversations/${conversationId}/invite/reset`,
    {
      method: 'POST',
      body: JSON.stringify(options || {}),
    },
  )

  return {
    token: response.token,
    expiresAt: response.expiresAt ?? null,
    maxUses: response.maxUses ?? null,
    usesCount: Number(response.usesCount ?? 0),
  }
}

export async function revokeGroupInvite(conversationId: string) {
  return request<{ revoked: boolean; message?: string }>(
    `/conversations/${conversationId}/invite`,
    { method: 'DELETE' },
  )
}

export type GroupBannedUser = {
  id: string
  fullName: string
  avatarUrl: string | null
  reason: string | null
  bannedAt: string
}

export async function fetchGroupBannedUsers(conversationId: string) {
  const response = await request<{ bannedUsers: GroupBannedUser[] }>(
    `/conversations/${conversationId}/bans`,
  )
  return response.bannedUsers || []
}

export async function unbanGroupUser(conversationId: string, userId: string) {
  return request<{ unbanned: boolean; userId: string }>(
    `/conversations/${conversationId}/bans/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  )
}

export type GroupInvitePreviewStatus =
  | 'unauthenticated'
  | 'eligible'
  | 'pending'
  | 'joined'
  | 'invalid'

export type GroupInvitePreview = {
  status: GroupInvitePreviewStatus
  message?: string
  invite?: {
    title: string
    avatarUrl: string | null
    memberCount: number
    requireJoinApproval: boolean
    conversationId: string | null
  }
}

export async function fetchGroupInvitePreview(token: string): Promise<GroupInvitePreview> {
  const hasToken = Boolean(getStoredRefreshToken())
  const response = await apiFetch(`/conversations/join/${encodeURIComponent(token)}/preview`, {
    method: 'GET',
    auth: hasToken,
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    return {
      status: 'invalid',
      message: localizeServerMessage(payload?.message) || i18n.t('chatapp.groupJoinReqErr'),
    }
  }
  return payload as GroupInvitePreview
}

export async function requestGroupJoin(token: string) {
  return request<GroupJoinResponse>(`/conversations/join/${encodeURIComponent(token)}`, {
    method: 'POST',
  })
}

export async function fetchGroupJoinRequests(conversationId: string) {
  const response = await request<GroupJoinRequestsResponse>(
    `/conversations/${conversationId}/join-requests`,
  )

  return response.requests
}

export async function reviewGroupJoinRequest(
  conversationId: string,
  requestId: string,
  action: 'approve' | 'decline',
) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/join-requests/${requestId}/review`,
    {
      method: 'POST',
      body: JSON.stringify({ action }),
    },
  )

  return response.members
}

export async function updateGroupConversation(
  conversationId: string,
  payload: { title?: string; avatar?: File | null },
) {
  const formData = new FormData()

  if (typeof payload.title === 'string') {
    formData.append('title', payload.title)
  }

  if (payload.avatar) {
    formData.append('avatar', payload.avatar)
  }

  const response = await apiFetch(`/conversations/${conversationId}/group`, {
    method: 'PATCH',
    body: formData,
  })
  const body = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(localizeServerMessage(body.message) || i18n.t('api.error', { defaultValue: 'Không thể cập nhật nhóm' }))
  }

  return (body as ConversationResponse).conversation
}

export async function addGroupMember(conversationId: string, userId: string) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/members`,
    {
      method: 'POST',
      body: JSON.stringify({ userId }),
    },
  )

  return response.members
}

export async function removeGroupMember(
  conversationId: string,
  userId: string,
  options?: { ban?: boolean; reason?: string },
) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/members/${userId}`,
    {
      method: 'DELETE',
      body: options ? JSON.stringify(options) : undefined,
    },
  )

  return response.members
}

export async function updateGroupMemberNickname(
  conversationId: string,
  userId: string,
  nickname: string,
) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/members/${userId}/nickname`,
    {
      method: 'PATCH',
      body: JSON.stringify({ nickname }),
    },
  )

  return response.members
}

export async function updateGroupMemberRole(
  conversationId: string,
  userId: string,
  role: 'admin' | 'moderator' | 'member',
) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/members/${userId}/role`,
    {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    },
  )

  return response.members
}

export async function transferGroupOwner(conversationId: string, userId: string) {
  const response = await request<ConversationMembersResponse>(
    `/conversations/${conversationId}/members/${userId}/owner`,
    {
      method: 'PATCH',
    },
  )

  return response.members
}

export async function leaveGroupConversation(conversationId: string, successorUserId?: string) {
  await request(`/conversations/${conversationId}/leave`, {
    method: 'POST',
    ...(successorUserId ? { body: JSON.stringify({ successorUserId }) } : {}),
  })
}

export async function disbandGroupConversation(conversationId: string) {
  await request(`/conversations/${conversationId}/group`, {
    method: 'DELETE',
  })
}
