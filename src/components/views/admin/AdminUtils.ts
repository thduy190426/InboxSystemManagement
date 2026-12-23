import type { AdminUserRole, AdminUserStatus, MessageReportStatus } from '../../../services/api/adminApi';
export { getErrorMessage } from '../../../utils/errorMessage';

export const USER_ROLES: Array<AdminUserRole | 'all'> = ['all', 'user', 'agent', 'admin', 'owner'];
export const USER_STATUSES: Array<AdminUserStatus | 'all'> = ['all', 'active', 'inactive', 'suspended'];
export const USER_GENDERS = ['all', 'male', 'female', 'other', 'prefer_not_to_say', 'unknown'] as const;
export type UserGenderFilter = typeof USER_GENDERS[number];


export function formatNumber(value: number) {
  return new Intl.NumberFormat('vi-VN').format(value)
}

export function formatAdminDate(value: string | null | undefined, fallback = '—'): string {
  if (!value) return fallback
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return fallback === '' ? '' : value
  const dd = date.getDate().toString().padStart(2, '0')
  const MM = (date.getMonth() + 1).toString().padStart(2, '0')
  const yyyy = date.getFullYear()
  return `${dd}/${MM}/${yyyy}`
}

export function formatAdminDateTime(value: string | null | undefined, fallback = '—'): string {
  if (!value) return fallback
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return fallback === '' ? '' : value
  const hh = date.getHours().toString().padStart(2, '0')
  const mm = date.getMinutes().toString().padStart(2, '0')
  const dd = date.getDate().toString().padStart(2, '0')
  const MM = (date.getMonth() + 1).toString().padStart(2, '0')
  const yyyy = date.getFullYear()
  return `${hh}:${mm} | ${dd}/${MM}/${yyyy}`
}

export function formatLastLogin(value: string | null, t: any) {
  if (!value) {
    return t('notLoggedIn')
  }

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return t('unknownTime')
  }

  const hh = date.getHours().toString().padStart(2, '0')
  const mm = date.getMinutes().toString().padStart(2, '0')
  const ss = date.getSeconds().toString().padStart(2, '0')
  const dd = date.getDate().toString().padStart(2, '0')
  const MM = (date.getMonth() + 1).toString().padStart(2, '0')
  const yyyy = date.getFullYear()

  return `${hh}:${mm}:${ss} | ${dd}/${MM}/${yyyy}`
}

export function formatReportTime(value: string, t: any) {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return t('unknownTime')
  }

  return formatAdminDateTime(value, t('unknownTime'))
}

export function getReportStatusLabel(status: MessageReportStatus, t: any) {
  if (status === 'reviewed') {
    return t('statusReviewed')
  }

  if (status === 'dismissed') {
    return t('statusDismissed')
  }

  return t('statusPending')
}

export function getStatusLabel(status: AdminUserStatus, t: any) {
  if (status === 'suspended') {
    return t('statusSuspended')
  }

  if (status === 'inactive') {
    return t('statusOffline', { defaultValue: 'Ngoại tuyến' })
  }

  return t('statusOnline', { defaultValue: 'Đang hoạt động' })
}

export function getGenderLabel(gender: string | null | undefined, t: any) {
  if (gender === 'male') return t('genderMale')
  if (gender === 'female') return t('genderFemale')
  if (gender === 'other') return t('genderOther')
  if (gender === 'prefer_not_to_say') return t('genderHidden')
  return t('genderUnknown')
}

export function getRoleLabel(role: AdminUserRole | 'all', t: any) {
  if (role === 'all') return t('filterAllRoles')
  return formatChartLabel(role, t)
}

export function getUserStatusFilterLabel(status: AdminUserStatus | 'all', t: any) {
  if (status === 'all') return t('filterAllAccounts')
  if (status === 'suspended') return t('filterLockedAccounts')
  if (status === 'inactive') return t('filterOfflineAccounts')
  return t('filterUnlockedAccounts')
}

export function getGenderFilterLabel(gender: UserGenderFilter, t: any) {
  if (gender === 'all') return t('filterAllGenders')
  if (gender === 'unknown') return t('genderUnknown')
  return getGenderLabel(gender, t)
}


export function formatChartLabel(label: string, t: any) {
  const labels: Record<string, string> = {
    admin: t('labelAdmin', { defaultValue: 'Admin' }),
    agent: t('labelAgent'),
    direct: t('labelDirect'),
    dismissed: t('labelDismissed'),
    group: t('labelGroup'),
    owner: t('labelOwner'),
    pending: t('labelPending'),
    reviewed: t('labelReviewed'),
    support: t('labelSupport'),
    user: t('labelUser'),
  }

  return labels[label] || label
}

export type AuditDetailChipTone = 'success' | 'warning' | 'danger' | 'primary' | 'neutral'

export type AuditDetailEntry = {
  key: string
  label: string
  value: string
  tone?: AuditDetailChipTone
}

function parseAuditJsonObject(details: string | null | undefined): Record<string, unknown> | null {
  if (typeof details !== 'string') return null
  const trimmed = details.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null
  try {
    const parsed = JSON.parse(trimmed)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export function getAuditDetailEntries(
  details: string | null | undefined,
  t: any,
): AuditDetailEntry[] | null {
  const parsed = parseAuditJsonObject(details)
  if (!parsed) return null

  if (
    'maintenanceMode' in parsed ||
    'allowRegistration' in parsed ||
    'autoModeration' in parsed
  ) {
    const entries: AuditDetailEntry[] = []
    if ('maintenanceMode' in parsed) {
      const enabled = Boolean(parsed.maintenanceMode)
      entries.push({
        key: 'maintenanceMode',
        label: t('maintenanceModeShort', { defaultValue: 'Bảo trì' }),
        value: enabled
          ? t('settingStateOn', { defaultValue: 'Bật' })
          : t('settingStateOff', { defaultValue: 'Tắt' }),
        tone: enabled ? 'warning' : 'neutral',
      })
    }
    if ('allowRegistration' in parsed) {
      const enabled = Boolean(parsed.allowRegistration)
      entries.push({
        key: 'allowRegistration',
        label: t('allowRegistrationShort', { defaultValue: 'Đăng ký' }),
        value: enabled
          ? t('settingStateOpen', { defaultValue: 'Mở' })
          : t('settingStateClosed', { defaultValue: 'Đóng' }),
        tone: enabled ? 'success' : 'danger',
      })
    }
    if ('autoModeration' in parsed) {
      const enabled = Boolean(parsed.autoModeration)
      entries.push({
        key: 'autoModeration',
        label: t('autoModerationShort', { defaultValue: 'Tự kiểm duyệt' }),
        value: enabled
          ? t('settingStateOn', { defaultValue: 'Bật' })
          : t('settingStateOff', { defaultValue: 'Tắt' }),
        tone: enabled ? 'primary' : 'neutral',
      })
    }
    return entries
  }

  if (
    'bannedWords' in parsed ||
    'bannedWordAction' in parsed ||
    'maxAttachmentSizeMB' in parsed ||
    'blockedExtensions' in parsed
  ) {
    const entries: AuditDetailEntry[] = []
    if (Array.isArray(parsed.bannedWords)) {
      entries.push({
        key: 'bannedWords',
        label: t('modAuditBannedWords', { defaultValue: 'Từ cấm' }),
        value: t('modAuditWordsCount', {
          defaultValue: '{{count}} từ',
          count: parsed.bannedWords.length,
        }),
        tone: parsed.bannedWords.length > 0 ? 'primary' : 'neutral',
      })
    }
    if (typeof parsed.bannedWordAction === 'string') {
      const isBlock = parsed.bannedWordAction === 'block'
      entries.push({
        key: 'bannedWordAction',
        label: t('modAuditWordAction', { defaultValue: 'Xử lý' }),
        value: isBlock
          ? t('modAuditActionBlock', { defaultValue: 'Chặn gửi' })
          : t('modAuditActionMask', { defaultValue: 'Che ***' }),
        tone: isBlock ? 'warning' : 'neutral',
      })
    }
    if (parsed.maxAttachmentSizeMB !== undefined) {
      entries.push({
        key: 'maxAttachmentSizeMB',
        label: t('modAuditMaxFileSize', { defaultValue: 'Tệp tối đa' }),
        value: `${parsed.maxAttachmentSizeMB} MB`,
        tone: 'neutral',
      })
    }
    if (Array.isArray(parsed.blockedExtensions)) {
      entries.push({
        key: 'blockedExtensions',
        label: t('modAuditBlockedExtensions', { defaultValue: 'Đuôi tệp chặn' }),
        value: t('modAuditExtensionsCount', {
          defaultValue: '{{count}} định dạng',
          count: parsed.blockedExtensions.length,
        }),
        tone: parsed.blockedExtensions.length > 0 ? 'danger' : 'neutral',
      })
    }
    return entries
  }

  if ('ticketCode' in parsed || 'ticketStatus' in parsed) {
    const entries: AuditDetailEntry[] = []
    if (parsed.ticketCode) {
      entries.push({
        key: 'ticketCode',
        label: t('supportColTicket', { defaultValue: 'Mã phiếu' }),
        value: String(parsed.ticketCode),
        tone: 'primary',
      })
    }
    if (parsed.ticketStatus) {
      const statusMap: Record<string, { label: string; tone: AuditDetailChipTone }> = {
        open: { label: t('supportStatusOpen', { defaultValue: 'Mới tiếp nhận' }), tone: 'warning' },
        in_progress: { label: t('supportStatusInProgress', { defaultValue: 'Đang xử lý' }), tone: 'primary' },
        resolved: { label: t('supportStatusResolved', { defaultValue: 'Đã giải quyết' }), tone: 'success' },
      }
      const mapped = statusMap[String(parsed.ticketStatus)]
      entries.push({
        key: 'ticketStatus',
        label: t('supportColStatus', { defaultValue: 'Trạng thái' }),
        value: mapped ? mapped.label : String(parsed.ticketStatus),
        tone: mapped ? mapped.tone : 'neutral',
      })
    }
    return entries
  }

  if ('promotionName' in parsed) {
    const entries: AuditDetailEntry[] = []
    if (parsed.promotionName) {
      entries.push({
        key: 'promotionName',
        label: t('promoAuditName', { defaultValue: 'Khuyến mãi' }),
        value: String(parsed.promotionName),
        tone: 'primary',
      })
    }
    if (parsed.occasion) {
      entries.push({
        key: 'occasion',
        label: t('promoAuditOccasion', { defaultValue: 'Dịp lễ' }),
        value: String(parsed.occasion),
        tone: 'neutral',
      })
    }
    if (parsed.discountType && parsed.discountValue !== undefined && parsed.discountValue !== null) {
      const valueText =
        parsed.discountType === 'fixed'
          ? `-${formatNumber(Number(parsed.discountValue))}₫`
          : `-${parsed.discountValue}%`
      entries.push({
        key: 'discount',
        label: t('promoAuditDiscount', { defaultValue: 'Giảm giá' }),
        value: valueText,
        tone: 'success',
      })
    }
    if ('isActive' in parsed && parsed.isActive !== null) {
      const active = Boolean(parsed.isActive)
      entries.push({
        key: 'isActive',
        label: t('promoAuditState', { defaultValue: 'Trạng thái' }),
        value: active
          ? t('settingStateOn', { defaultValue: 'Bật' })
          : t('settingStateOff', { defaultValue: 'Tắt' }),
        tone: active ? 'success' : 'neutral',
      })
    }
    return entries
  }

  if ('twoFactorReset' in parsed) {
    return [{
      key: 'twoFactorReset',
      label: '2FA',
      value: t('twoFactorResetChip', { defaultValue: 'Đã gỡ khẩn cấp' }),
      tone: 'danger',
    }]
  }

  if ('emailVerified' in parsed) {
    return [{
      key: 'emailVerified',
      label: 'Email',
      value: t('emailVerifiedBadge', { defaultValue: 'Đã xác thực' }),
      tone: 'success',
    }]
  }

  if ('changedFields' in parsed && Array.isArray(parsed.changedFields)) {
    const fieldLabelMap: Record<string, string> = {
      maintenanceMode: t('maintenanceModeShort', { defaultValue: 'Bảo trì' }),
      maintenanceMessage: t('maintenanceMessageShort', { defaultValue: 'Thông báo bảo trì' }),
      allowRegistration: t('allowRegistrationShort', { defaultValue: 'Đăng ký' }),
      autoModeration: t('autoModerationShort', { defaultValue: 'Tự kiểm duyệt' }),
      linkPreviewEnabled: t('linkPreviewShort', { defaultValue: 'Xem trước link' }),
      linkPreviewTimeoutMs: t('linkPreviewTimeoutShort', { defaultValue: 'Timeout link' }),
      linkPreviewCacheTtlHours: t('linkPreviewCacheShort', { defaultValue: 'Cache link' }),
      accountDeletionGraceDays: t('deletionGraceShort', { defaultValue: 'Chờ xóa TK' }),
      loginAlertFailedThreshold: t('alertFailedThresholdShort', { defaultValue: 'Ngưỡng sai MK' }),
      loginAlertFailedWindowMinutes: t('alertFailedWindowShort', { defaultValue: 'Cửa sổ sai MK' }),
      loginAlertFailedCoalesceMinutes: t('alertFailedCoalesceShort', { defaultValue: 'Gộp sai MK' }),
      loginAlertTwoFactorCoalesceMinutes: t('alert2faCoalesceShort', { defaultValue: 'Gộp lỗi 2FA' }),
      loginAlertSuccessAfterFailureWindowMinutes: t('alertSuccessAfterFailShort', { defaultValue: 'Sau chuỗi sai' }),
      loginAlertSuccessThreshold: t('alertSuccessThresholdShort', { defaultValue: 'Ngưỡng thành công' }),
      loginAlertSuccessWindowMinutes: t('alertSuccessWindowShort', { defaultValue: 'Cửa sổ thành công' }),
      loginAlertDeliveryMaxAttempts: t('alertRetryShort', { defaultValue: 'Thử gửi lại' }),
    }
    const labels = parsed.changedFields.map((field) => fieldLabelMap[String(field)] || String(field))
    return [
      {
        key: 'changedFields',
        label: t('changedFieldsLabel', { defaultValue: 'Đã cập nhật' }),
        value: labels.join(', '),
        tone: 'primary',
      },
    ]
  }

  return Object.entries(parsed).map(([key, val]) => ({
    key,
    label: key,
    value: Array.isArray(val) ? val.join(', ') : String(val ?? '—'),
    tone: 'neutral' as const,
  }))
}

export function formatAuditDetailsText(details: string | null | undefined, t: any): string {
  const entries = getAuditDetailEntries(details, t)
  if (entries && entries.length > 0) {
    return entries.map((entry) => `${entry.label}: ${entry.value}`).join(' • ')
  }
  return details || '—'
}
