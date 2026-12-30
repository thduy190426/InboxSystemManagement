const { normalizePlanTier, resolveEffectiveTier } = require('../subscriptions/subscriptionPlans')
const { resolveVerifiedBadge } = require('../../utils/userDto')

const ALLOWED_ROLES = new Set(['user', 'agent', 'admin', 'owner'])
const ROLE_RANK = { user: 1, agent: 2, admin: 3, owner: 4 }
const ALLOWED_REPORT_STATUSES = new Set(['pending', 'reviewed', 'dismissed'])
const ALLOWED_USER_STATUSES = new Set(['active', 'inactive', 'suspended'])
const ALLOWED_GENDERS = new Set(['male', 'female', 'other', 'prefer_not_to_say', 'unknown'])
const MAX_PAGE_SIZE = 100
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function toPositiveInteger(value, fallback) {
  const parsed = Number.parseInt(String(value), 10)

  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, '\\$&')
}

function toAdminStatus(row) {
  if (!row.is_active) {
    return 'suspended'
  }

  return row.presence === 'offline' ? 'inactive' : 'active'
}

function toAdminUser(row) {
  return {
    id: row.public_id,
    name: row.display_name || row.full_name,
    fullName: row.full_name,
    displayName: row.display_name,
    email: row.email,
    phone: row.phone || null,
    role: row.role,
    isVerifiedBadge: resolveVerifiedBadge(row.is_verified_badge, row.role),
    planTier: normalizePlanTier(row.plan_tier),
    effectivePlanTier: resolveEffectiveTier(row.plan_tier, row.role),
    status: toAdminStatus(row),
    presence: row.presence,
    isActive: Boolean(row.is_active),
    avatarUrl: row.avatar_url,
    lastLogin: row.last_seen_at,
    gender: row.gender || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function createDaysMap(numDays = 7) {
  const formatter = new Intl.DateTimeFormat('en-CA')
  const days = []
  const today = new Date()

  for (let index = numDays - 1; index >= 0; index -= 1) {
    const date = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - index,
    )
    const key = formatter.format(date)

    days.push({
      key,
      label: new Intl.DateTimeFormat('vi-VN', {
        day: '2-digit',
        month: '2-digit',
      }).format(date),
      value: 0,
    })
  }

  return days
}

function normalizeChartDateKey(value) {
  if (value instanceof Date) {
    return new Intl.DateTimeFormat('en-CA').format(value)
  }

  return String(value).slice(0, 10)
}

function fillDays(rows, countKey, numDays = 7) {
  const days = createDaysMap(numDays)
  const rowMap = new Map(rows.map((row) => [normalizeChartDateKey(row.day_key), Number(row[countKey] || 0)]))

  return days.map((day) => ({
    label: day.label,
    value: rowMap.get(day.key) || 0,
  }))
}

function toMessageReport(row, extras = {}) {
  const attachmentList = Array.isArray(extras.attachments)
    ? extras.attachments
    : row.attachment_url
      ? [
          {
            fileName: row.attachment_original_name || row.attachment_file_name || 'attachment',
            mimeType: row.attachment_mime_type || '',
            url: row.attachment_view_once ? null : row.attachment_url,
            viewOnce: Boolean(row.attachment_view_once),
          },
        ]
      : []

  return {
    id: row.public_id,
    status: row.status,
    reason: row.reason,
    resolutionNote: row.resolution_note || null,
    actionTaken: row.action_taken || null,
    messageId: String(row.message_id),
    messageText: row.message_is_e2ee ? '[Tin nhắn mã hóa đầu cuối]' : row.message_text || '',
    messageType: row.message_type,
    messageDeleted: Boolean(row.message_deleted_at),
    attachment: attachmentList[0] || null,
    attachments: attachmentList,
    contextMessages: Array.isArray(extras.contextMessages) ? extras.contextMessages : [],
    conversationId: String(row.conversation_id),
    conversationName: row.conversation_name || 'Hội thoại',
    reporter: {
      id: row.reporter_public_id,
      name: row.reporter_name,
      email: row.reporter_email,
    },
    reportedUser: {
      id: row.reported_public_id,
      name: row.reported_name,
      email: row.reported_email,
      avatarUrl: row.reported_avatar_url || null,
      isActive: row.reported_is_active === undefined ? true : Boolean(row.reported_is_active),
    },
    reviewedBy: row.reviewer_public_id
      ? {
          id: row.reviewer_public_id,
          name: row.reviewer_name,
        }
      : null,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toUserReport(row) {
  return {
    id: String(row.id),
    status: row.status,
    reason: row.reason,
    notes: row.notes || null,
    resolutionNote: row.resolution_note || null,
    actionTaken: row.action_taken || null,
    reporter: {
      id: row.reporter_public_id,
      name: row.reporter_name,
      email: row.reporter_email,
    },
    reportedUser: {
      id: row.reported_public_id,
      name: row.reported_name,
      email: row.reported_email,
      avatarUrl: row.reported_avatar_url || null,
      isActive: row.reported_is_active === undefined ? true : Boolean(row.reported_is_active),
    },
    reviewedBy: row.reviewer_public_id
      ? {
          id: row.reviewer_public_id,
          name: row.reviewer_name,
        }
      : null,
    reviewedAt: row.reviewed_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  }
}

module.exports = {
  ALLOWED_GENDERS,
  ALLOWED_REPORT_STATUSES,
  ALLOWED_ROLES,
  ALLOWED_USER_STATUSES,
  EMAIL_PATTERN,
  MAX_PAGE_SIZE,
  ROLE_RANK,
  createDaysMap,
  escapeLike,
  fillDays,
  normalizeChartDateKey,
  toAdminStatus,
  toAdminUser,
  toMessageReport,
  toPositiveInteger,
  toUserReport,
}
