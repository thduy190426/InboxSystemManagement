import { apiFetch, requestJson } from './apiClient'
import i18n from '../../i18n'

export type AdminUserRole = 'user' | 'agent' | 'admin' | 'owner'
export type AdminUserStatus = 'active' | 'inactive' | 'suspended'

export type AdminStats = {
  totalUsers: number
  activeUsers: number
  suspendedUsers: number
  onlineUsers: number
  pendingMessageReports?: number
  pendingUserReports?: number
  pendingContentReports?: number
  openSupportTickets?: number
  alertCount: number
  subscriptionStats?: {
    planDistribution: AdminChartPoint[]
    activePaidSubscriptions: number
    activePromotions: number
    totalRevenueVnd: number
  }
  userGrowth: AdminChartPoint[]
  messageVolume: AdminChartPoint[]
  roleDistribution: AdminChartPoint[]
  reportStatusDistribution: AdminChartPoint[]
  conversationDistribution: AdminChartPoint[]
}

export type AdminChartPoint = {
  label: string
  value: number
}

export type AdminUser = {
  id: string
  name: string
  fullName: string
  displayName: string | null
  email: string
  phone?: string | null
  role: AdminUserRole
  isVerifiedBadge?: boolean
  planTier?: 'free' | 'plus' | 'pro'
  effectivePlanTier?: 'free' | 'plus' | 'pro'
  status: AdminUserStatus
  presence: string
  isActive: boolean
  avatarUrl: string | null
  lastLogin: string | null
  gender?: string | null
  createdAt: string
  updatedAt: string
}

export type AdminUsersPagination = {
  page: number
  limit: number
  total: number
  totalPages: number
}

export type MessageReportStatus = 'pending' | 'reviewed' | 'dismissed'
export type ContentReportStatus = 'pending' | 'reviewed' | 'resolved' | 'dismissed'
export type ContentReportTargetType = 'post' | 'comment' | 'story'
export type MessageReportAction = 'none' | 'warn' | 'mute' | 'temp_ban' | 'delete_message' | 'lock_user'
export type UserReportAction = 'none' | 'warn' | 'mute' | 'temp_ban' | 'lock_user'
export type ContentReportAction = 'none' | 'warn' | 'mute' | 'temp_ban' | 'delete_content' | 'lock_user'

export type MessageReportContextItem = {
  id: string
  senderName: string
  text: string
  type: string
  createdAt: string
}

export type MessageReportAttachment = {
  fileName: string
  mimeType: string
  url: string | null
  viewOnce: boolean
}


export type MessageReport = {
  id: string
  status: MessageReportStatus
  reason: string | null
  resolutionNote?: string | null
  actionTaken?: string | null
  messageId: string
  messageText: string
  messageType: string
  messageDeleted?: boolean
  attachment?: {
    fileName: string
    mimeType: string
    url: string | null
    viewOnce: boolean
  } | null
  attachments?: MessageReportAttachment[]
  contextMessages?: MessageReportContextItem[]
  conversationId: string
  conversationName: string
  reporter: {
    id: string
    name: string
    email: string
  }
  reportedUser: {
    id: string
    name: string
    email: string
    avatarUrl?: string | null
    isActive?: boolean
  }
  reviewedBy: {
    id: string
    name: string
  } | null
  reviewedAt: string | null
  createdAt: string
  updatedAt: string
}

export type UserReport = {
  id: string
  status: MessageReportStatus
  reason: string
  notes: string | null
  resolutionNote?: string | null
  actionTaken?: string | null
  reporter: {
    id: string
    name: string
    email: string
  }
  reportedUser: {
    id: string
    name: string
    email: string
    avatarUrl?: string | null
    isActive?: boolean
  }
  reviewedBy: {
    id: string
    name: string
  } | null
  reviewedAt: string | null
  createdAt: string
  updatedAt: string
}

export type FetchMessageReportsResponse = {
  reports: MessageReport[]
  pagination: AdminUsersPagination
}

export type FetchUserReportsResponse = {
  reports: UserReport[]
  pagination: AdminUsersPagination
}

export type FetchAdminUsersParams = {
  page?: number
  limit?: number
  search?: string
  role?: AdminUserRole | 'all'
  status?: AdminUserStatus | 'all'
  gender?: string
  sortBy?: 'createdAt' | 'lastLogin' | 'name' | 'role'
  sortDir?: 'asc' | 'desc'
}

export type FetchAdminUsersResponse = {
  users: AdminUser[]
  pagination: AdminUsersPagination
}

export type UpdateAdminUserPayload = {
  role?: AdminUserRole
  fullName?: string
  displayName?: string | null
  email?: string
  phone?: string | null
  gender?: string | null
  isVerifiedBadge?: boolean
}

export type CreateAdminUserPayload = {
  fullName: string
  displayName?: string | null
  email: string
  phone?: string | null
  gender?: string | null
  password: string
  role: AdminUserRole
}

export type UpdateAdminUserResponse = {
  message: string
  user: AdminUser
}

export type DeleteAdminUserResponse = {
  message: string
  deletedUserId: string
}

export async function fetchAdminStats(
  timeFilter?: string,
  options?: { signal?: AbortSignal; refresh?: boolean },
) {
  const query = new URLSearchParams()
  if (timeFilter) {
    query.set('timeFilter', timeFilter)
  }
  if (options?.refresh) {
    query.set('refresh', '1')
  }
  const queryString = query.toString() ? '?' + query.toString() : ''
  const response = await requestJson<{ stats: AdminStats }>(
    '/admin/stats' + queryString,
    { signal: options?.signal },
    i18n.t('api.error', { defaultValue: 'Không thể tải thống kê quản trị' }),
  )

  return response.stats
}

export function fetchAdminUsers(params: FetchAdminUsersParams = {}, options?: { signal?: AbortSignal }) {
  const query = new URLSearchParams()

  if (params.page) {
    query.set('page', String(params.page))
  }

  if (params.limit) {
    query.set('limit', String(params.limit))
  }

  if (params.search) {
    query.set('search', params.search)
  }

  if (params.role && params.role !== 'all') {
    query.set('role', params.role)
  }

  if (params.status && params.status !== 'all') {
    query.set('status', params.status)
  }

  if (params.gender && params.gender !== 'all') {
    query.set('gender', params.gender)
  }

  if (params.sortBy) {
    query.set('sortBy', params.sortBy)
  }

  if (params.sortDir) {
    query.set('sortDir', params.sortDir)
  }

  const suffix = query.toString() ? `?${query.toString()}` : ''

  return requestJson<FetchAdminUsersResponse>(
    `/admin/users${suffix}`,
    { signal: options?.signal },
    i18n.t('api.error', { defaultValue: 'Không thể tải danh sách người dùng' }),
  )
}

export function fetchMessageReports(
  params: { page?: number; limit?: number; status?: MessageReportStatus | 'all'; search?: string } = {},
) {
  const query = new URLSearchParams()

  if (params.page) {
    query.set('page', String(params.page))
  }

  if (params.limit) {
    query.set('limit', String(params.limit))
  }

  if (params.status && params.status !== 'all') {
    query.set('status', params.status)
  }

  if (params.search?.trim()) {
    query.set('search', params.search.trim())
  }

  const suffix = query.toString() ? `?${query.toString()}` : ''

  return requestJson<FetchMessageReportsResponse>(
    `/admin/message-reports${suffix}`,
    {},
    i18n.t('api.error', { defaultValue: 'Không thể tải danh sách báo cáo' }),
  )
}

export function updateMessageReportStatus(
  reportId: string,
  status: Exclude<MessageReportStatus, 'pending'>,
  options?: { resolutionNote?: string; action?: MessageReportAction },
) {
  return requestJson<{ message: string; report: MessageReport }>(
    `/admin/message-reports/${encodeURIComponent(reportId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        ...(options?.resolutionNote ? { resolutionNote: options.resolutionNote } : {}),
        ...(options?.action ? { action: options.action } : {}),
      }),
    },
    i18n.t('api.error', { defaultValue: 'Không thể cập nhật báo cáo' }),
  )
}

export type ContentReport = {
  id: string
  targetType: ContentReportTargetType
  targetId: string
  targetPreview: string
  targetMediaUrl?: string | null
  targetMediaType?: string | null
  targetPostId?: string | null
  targetDeleted?: boolean
  reason: string
  status: ContentReportStatus
  actionTaken?: string | null
  resolutionNote?: string | null
  reporter: {
    id: string
    name: string
    email: string
  }
  reportedUser: {
    id: string
    name: string
    email: string
    avatarUrl?: string | null
    isActive?: boolean
  }
  reviewedBy: {
    id: string
    name: string
  } | null
  reviewedAt: string | null
  createdAt: string
  updatedAt: string
}

export type FetchContentReportsResponse = {
  reports: ContentReport[]
  pagination: AdminUsersPagination
}

export function fetchContentReports(
  params: {
    page?: number
    limit?: number
    status?: ContentReportStatus | 'all'
    targetType?: ContentReportTargetType | 'all'
    search?: string
  } = {},
) {
  const query = new URLSearchParams()
  if (params.page) query.set('page', String(params.page))
  if (params.limit) query.set('limit', String(params.limit))
  if (params.status && params.status !== 'all') query.set('status', params.status)
  if (params.targetType && params.targetType !== 'all') query.set('targetType', params.targetType)
  if (params.search?.trim()) query.set('search', params.search.trim())
  const suffix = query.toString() ? `?${query.toString()}` : ''
  return requestJson<FetchContentReportsResponse>(
    `/admin/content-reports${suffix}`,
    {},
    i18n.t('api.error', { defaultValue: 'Không thể tải danh sách báo cáo nội dung' }),
  )
}

export function updateContentReportStatus(
  reportId: string,
  status: Exclude<ContentReportStatus, 'pending'>,
  options?: { resolutionNote?: string; action?: ContentReportAction; durationHours?: number },
) {
  return requestJson<{ message: string; report: ContentReport }>(
    `/admin/content-reports/${encodeURIComponent(reportId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        ...(options?.resolutionNote ? { resolutionNote: options.resolutionNote } : {}),
        ...(options?.action ? { action: options.action } : {}),
        ...(options?.durationHours ? { durationHours: options.durationHours } : {}),
      }),
    },
    i18n.t('api.error', { defaultValue: 'Không thể cập nhật báo cáo nội dung' }),
  )
}

export async function downloadAdminReportsCsv(
  kind: 'messages' | 'users' | 'content',
  params: { status?: string; search?: string; targetType?: string } = {},
) {
  const pathMap = {
    messages: '/admin/message-reports/export',
    users: '/admin/user-reports/export',
    content: '/admin/content-reports/export',
  }
  const query = new URLSearchParams()
  if (params.status && params.status !== 'all') query.set('status', params.status)
  if (params.search?.trim()) query.set('search', params.search.trim())
  if (params.targetType && params.targetType !== 'all') query.set('targetType', params.targetType)
  const suffix = query.toString() ? `?${query.toString()}` : ''
  const response = await apiFetch(`${pathMap[kind]}${suffix}`, { method: 'GET' })
  if (!response.ok) {
    throw new Error(i18n.t('api.error', { defaultValue: 'Không thể xuất báo cáo CSV' }))
  }
  const blob = await response.blob()
  const filename =
    kind === 'messages'
      ? 'message_reports_export.csv'
      : kind === 'users'
        ? 'user_reports_export.csv'
        : 'content_reports_export.csv'
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function fetchUserReports(
  params: { page?: number; limit?: number; status?: MessageReportStatus | 'all'; search?: string } = {},
) {
  const query = new URLSearchParams()

  if (params.page) {
    query.set('page', String(params.page))
  }

  if (params.limit) {
    query.set('limit', String(params.limit))
  }

  if (params.status && params.status !== 'all') {
    query.set('status', params.status)
  }

  if (params.search?.trim()) {
    query.set('search', params.search.trim())
  }

  const suffix = query.toString() ? `?${query.toString()}` : ''

  return requestJson<FetchUserReportsResponse>(
    `/admin/user-reports${suffix}`,
    {},
    i18n.t('api.error', { defaultValue: 'Không thể tải danh sách báo cáo người dùng' }),
  )
}

export function updateUserReportStatus(
  reportId: string,
  status: Exclude<MessageReportStatus, 'pending'>,
  options?: { resolutionNote?: string; action?: UserReportAction },
) {
  return requestJson<{ message: string; report: UserReport }>(
    `/admin/user-reports/${encodeURIComponent(reportId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        ...(options?.resolutionNote ? { resolutionNote: options.resolutionNote } : {}),
        ...(options?.action ? { action: options.action } : {}),
      }),
    },
    i18n.t('api.error', { defaultValue: 'Không thể cập nhật báo cáo người dùng' }),
  )
}

export function updateAdminUser(userId: string, payload: UpdateAdminUserPayload) {
  return requestJson<UpdateAdminUserResponse>(
    `/admin/users/${encodeURIComponent(userId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    i18n.t('api.error', { defaultValue: 'Không thể cập nhật người dùng' }),
  )
}

export function createAdminUser(payload: CreateAdminUserPayload) {
  return requestJson<UpdateAdminUserResponse>(
    '/admin/users',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    i18n.t('api.error', { defaultValue: 'Không thể tạo người dùng' }),
  )
}

export function lockAdminUser(userId: string) {
  return requestJson<UpdateAdminUserResponse>(
    `/admin/users/${encodeURIComponent(userId)}/lock`,
    {
      method: 'PATCH',
    },
    i18n.t('api.error', { defaultValue: 'Không thể khóa tài khoản' }),
  )
}

export function unlockAdminUser(userId: string) {
  return requestJson<UpdateAdminUserResponse>(
    `/admin/users/${encodeURIComponent(userId)}/unlock`,
    {
      method: 'PATCH',
    },
    i18n.t('api.error', { defaultValue: 'Không thể mở khóa tài khoản' }),
  )
}

export function deleteUser(userId: string) {
  return requestJson<DeleteAdminUserResponse>(
    `/admin/users/${encodeURIComponent(userId)}`,
    {
      method: 'DELETE',
    },
    i18n.t('api.error', { defaultValue: 'Không thể xóa người dùng' }),
  )
}

export type AdminUserSession = {
  id: number
  deviceName: string
  ipAddress: string
  userAgent: string
  createdAt: string
  updatedAt: string
  expiresAt: string
  revokedAt: string | null
  isActive: boolean
}

export type AdminUserDetail = {
  user: AdminUser
  phone?: string | null
  bio?: string | null
  isEmailVerified?: boolean
  twoFactorEnabled: boolean
  stats: {
    conversationsCount: number
    messagesCount: number
    reportsAgainstCount?: number
    reportsSubmittedCount?: number
  }
  sessions: AdminUserSession[]
  recentAuditLogs?: AdminAuditLog[]
}

export type AdminAuditLog = {
  id: number
  adminId: string
  adminName: string
  action: string
  targetType: string
  targetId: string | null
  details: string | null
  ipAddress: string | null
  createdAt: string
}

export function fetchAdminUserDetails(userId: string) {
  return requestJson<AdminUserDetail>(
    `/admin/users/${encodeURIComponent(userId)}/details`,
    {},
    i18n.t('api.error', { defaultValue: 'Không thể tải chi tiết người dùng' }),
  )
}

export function revokeAdminUserSession(userId: string, sessionId: number) {
  return requestJson<{ message: string }>(
    `/admin/users/${encodeURIComponent(userId)}/sessions/${sessionId}/revoke`,
    { method: 'POST' },
    i18n.t('api.error', { defaultValue: 'Không thể thu hồi phiên đăng nhập' }),
  )
}

export function revokeAllAdminUserSessions(userId: string) {
  return requestJson<{ message: string; revokedCount: number }>(
    `/admin/users/${encodeURIComponent(userId)}/sessions/revoke-all`,
    { method: 'POST' },
    i18n.t('api.error', { defaultValue: 'Không thể đăng xuất tất cả phiên' }),
  )
}

export function fetchAdminAuditLogs(
  params: { page?: number; limit?: number; action?: string; search?: string } = {},
) {
  const query = new URLSearchParams()
  if (params.page) query.set('page', String(params.page))
  if (params.limit) query.set('limit', String(params.limit))
  if (params.action && params.action !== 'all') query.set('action', params.action)
  if (params.search?.trim()) query.set('search', params.search.trim())
  const suffix = query.toString() ? `?${query.toString()}` : ''

  return requestJson<{ logs: AdminAuditLog[]; pagination: AdminUsersPagination }>(
    `/admin/audit-logs${suffix}`,
    {},
    i18n.t('api.error', { defaultValue: 'Không thể tải nhật ký hoạt động' }),
  )
}

export type AdminPlatformSystemSettings = {
  maintenanceMode: boolean
  maintenanceMessage: string
  allowRegistration: boolean
  autoModeration: boolean
  linkPreviewEnabled: boolean
  linkPreviewTimeoutMs: number
  linkPreviewCacheTtlHours: number
  accountDeletionGraceDays: number
  loginAlertFailedThreshold: number
  loginAlertFailedWindowMinutes: number
  loginAlertFailedCoalesceMinutes: number
  loginAlertTwoFactorCoalesceMinutes: number
  loginAlertSuccessAfterFailureWindowMinutes: number
  loginAlertSuccessThreshold: number
  loginAlertSuccessWindowMinutes: number
  loginAlertDeliveryMaxAttempts: number
}

export type AdminPlatformModerationSettings = {
  bannedWords: string[]
  bannedWordAction: 'mask' | 'block'
  maxAttachmentSizeMB: number
  blockedExtensions: string[]
  autoModeration?: boolean
}

export type PublicSystemStatus = {
  maintenanceMode: boolean
  maintenanceMessage?: string
  allowRegistration: boolean
  linkPreviewEnabled?: boolean
}

export function fetchPublicSystemStatus() {
  return requestJson<{ settings: PublicSystemStatus }>(
    '/system/status',
    { auth: false },
    i18n.t('api.error', { defaultValue: 'Không thể tải trạng thái hệ thống' }),
  )
}

export function fetchAdminSystemSettings() {
  return requestJson<{ settings: AdminPlatformSystemSettings }>(
    '/admin/settings',
    {},
    i18n.t('api.error', { defaultValue: 'Không thể tải cấu hình hệ thống' }),
  )
}

export function updateAdminSystemSettings(payload: Partial<AdminPlatformSystemSettings>) {
  return requestJson<{ message: string; settings: AdminPlatformSystemSettings }>(
    '/admin/settings',
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    i18n.t('api.error', { defaultValue: 'Không thể cập nhật cấu hình hệ thống' }),
  )
}

export function fetchPublicModerationSettings() {
  return requestJson<{ settings: AdminPlatformModerationSettings }>(
    '/moderation/settings',
    {},
    i18n.t('api.error', { defaultValue: 'Không thể tải cấu hình kiểm duyệt' }),
  )
}

export function updateAdminModerationSettings(payload: Partial<AdminPlatformModerationSettings>) {
  return requestJson<{ message: string; settings: AdminPlatformModerationSettings }>(
    '/admin/moderation',
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    i18n.t('api.error', { defaultValue: 'Không thể cập nhật cấu hình kiểm duyệt' }),
  )
}

export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed'
export type SupportTicketCategory =
  | '2fa_recovery'
  | 'e2ee_verify'
  | 'account_appeal'
  | 'bug_report'
  | 'billing'
  | 'other'

export type SupportTicketMessage = {
  id: number
  senderRole: 'user' | 'admin'
  body: string
  createdAt: string
}

export type AdminSupportTicket = {
  id: number
  ticketCode: string
  userId: number | null
  name: string
  email: string
  category: SupportTicketCategory
  subject: string
  message: string
  status: SupportTicketStatus
  priority?: 'normal' | 'high'
  adminReply?: string | null
  repliedAt?: string | null
  closedAt?: string | null
  createdAt: string
  messages?: SupportTicketMessage[]
  matchedUser: {
    publicId: string
    role: AdminUserRole
    isActive: boolean
    twoFactorEnabled: boolean
    isEmailVerified: boolean
  } | null
}

export type FetchAdminSupportTicketsResponse = {
  tickets: AdminSupportTicket[]
  statusCounts: Record<SupportTicketStatus, number>
  pagination: AdminUsersPagination
}

export function fetchAdminSupportTickets(
  params: {
    page?: number
    limit?: number
    status?: SupportTicketStatus | 'all'
    category?: SupportTicketCategory | 'all'
    search?: string
  } = {},
) {
  const query = new URLSearchParams()
  if (params.page) query.set('page', String(params.page))
  if (params.limit) query.set('limit', String(params.limit))
  if (params.status && params.status !== 'all') query.set('status', params.status)
  if (params.category && params.category !== 'all') query.set('category', params.category)
  if (params.search?.trim()) query.set('search', params.search.trim())
  const suffix = query.toString() ? `?${query.toString()}` : ''

  return requestJson<FetchAdminSupportTicketsResponse>(
    `/admin/support-tickets${suffix}`,
    {},
    i18n.t('api.error', { defaultValue: 'Không thể tải danh sách phiếu hỗ trợ' }),
  )
}

export function updateAdminSupportTicketStatus(
  ticketCode: string,
  status: SupportTicketStatus,
  adminReply?: string,
) {
  const payload: { status: SupportTicketStatus; adminReply?: string } = { status }
  if (typeof adminReply === 'string') {
    payload.adminReply = adminReply
  }
  return requestJson<{ message: string; ticket: AdminSupportTicket }>(
    `/admin/support-tickets/${encodeURIComponent(ticketCode)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    i18n.t('api.error', { defaultValue: 'Không thể cập nhật trạng thái phiếu hỗ trợ' }),
  )
}

export function verifyAdminUserEmail(userId: string) {
  return requestJson<{ message: string; isEmailVerified: boolean; alreadyVerified?: boolean }>(
    `/admin/users/${encodeURIComponent(userId)}/verify-email`,
    { method: 'PATCH' },
    i18n.t('api.error', { defaultValue: 'Không thể xác minh email người dùng' }),
  )
}

export function resetAdminUserTwoFactor(userId: string) {
  return requestJson<{ message: string; twoFactorEnabled: boolean; alreadyDisabled?: boolean }>(
    `/admin/users/${encodeURIComponent(userId)}/reset-2fa`,
    { method: 'POST' },
    i18n.t('api.error', { defaultValue: 'Không thể gỡ 2FA cho người dùng' }),
  )
}

export function sendAdminAnnouncement(payload: {
  title: string
  body: string
  format?: 'plain' | 'markdown' | 'html'
  audience: 'all' | 'online'
}) {
  return requestJson<{ message: string; recipientCount: number }>(
    '/admin/announcements',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    i18n.t('api.error', { defaultValue: 'Không thể gửi thông báo hệ thống' }),
  )
}
