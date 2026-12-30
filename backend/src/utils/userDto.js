const { normalizePlanTier, resolveEffectiveTier } = require('../services/subscriptions/subscriptionPlans')

function formatDateOnly(value) {
  if (!value) {
    return null
  }

  if (typeof value === 'string') {
    return value.slice(0, 10)
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getFullYear()
    const month = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')

    return `${year}-${month}-${day}`
  }

  return null
}

function countRemainingBackupCodes(rawValue) {
  if (!rawValue) return 0
  try {
    const parsed = typeof rawValue === 'string' ? JSON.parse(rawValue) : rawValue
    return Array.isArray(parsed) ? parsed.length : 0
  } catch {
    return 0
  }
}

function resolveVerifiedBadge(isVerifiedBadge, role) {
  return role === 'admin' || role === 'owner' || Boolean(isVerifiedBadge)
}

function toPublicUser(row) {
  const twoFactorEnabled = Boolean(row.two_factor_enabled)
  const statusExpired =
    row.status_expires_at && new Date(row.status_expires_at).getTime() <= Date.now()

  return {
    id: row.public_id,
    userId: row.id ? Number(row.id) : undefined,
    fullName: row.full_name,
    displayName: row.display_name,
    handle: row.handle,
    email: row.email,
    phone: row.phone,
    gender: row.gender,
    address: row.address,
    birthDate: formatDateOnly(row.birth_date),
    avatarUrl: row.avatar_url,
    coverUrl: row.cover_url || null,
    bio: row.bio,
    statusMessage: statusExpired ? null : row.status_message,
    statusEmoji: statusExpired ? null : row.status_emoji || null,
    statusExpiresAt: statusExpired ? null : row.status_expires_at || null,
    role: row.role,
    isVerifiedBadge: resolveVerifiedBadge(row.is_verified_badge, row.role),
    planTier: normalizePlanTier(row.plan_tier),
    effectivePlanTier: resolveEffectiveTier(row.plan_tier, row.role),
    presence: row.presence,
    isEmailVerified: Boolean(row.is_email_verified),
    twoFactorEnabled,
    hasPassword: row.password_hash === undefined ? true : Boolean(row.password_hash),
    backupCodesRemaining: twoFactorEnabled ? countRemainingBackupCodes(row.two_factor_backup_codes) : 0,
    lastSeenAt: row.last_seen_at,
    onlineSince: row.online_since,
    showActivityStatus: row.show_activity_status === undefined ? true : Boolean(row.show_activity_status),
    showPhone: row.show_phone === undefined ? false : Boolean(row.show_phone),
    showAddress: row.show_address === undefined ? false : Boolean(row.show_address),
    showGender: row.show_gender === undefined ? true : Boolean(row.show_gender),
    showBirthDate: row.show_birth_date === undefined ? false : Boolean(row.show_birth_date),
    showBio: row.show_bio === undefined ? true : Boolean(row.show_bio),
    showStatusMessage: row.show_status_message === undefined ? true : Boolean(row.show_status_message),
    showTypingIndicator: row.show_typing_indicator === undefined ? true : Boolean(row.show_typing_indicator),
    showReadReceipts: row.show_read_receipts === undefined ? true : Boolean(row.show_read_receipts),
    allowPostTagging: row.allow_post_tagging === undefined ? true : Boolean(row.allow_post_tagging),
    reviewTaggedPosts: row.review_tagged_posts === undefined ? false : Boolean(row.review_tagged_posts),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

module.exports = {
  countRemainingBackupCodes,
  formatDateOnly,
  resolveVerifiedBadge,
  toPublicUser,
}
