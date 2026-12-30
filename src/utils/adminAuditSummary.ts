export type AuditDetailChipTone = 'success' | 'warning' | 'danger' | 'primary' | 'neutral'

export type AuditDetailEntry = {
  key: string
  label: string
  value: string
  rawKey?: string
  tone?: AuditDetailChipTone
}

export type AuditSummaryResult = {
  primaryLabel: string
  primaryValue: string
  tone: AuditDetailChipTone
  extraCount: number
  totalItems: number
  isExpandable: boolean
  entries: AuditDetailEntry[]
  rawPrettyJson: string | null
}

function formatNumberVi(value: number) {
  return new Intl.NumberFormat('vi-VN').format(value)
}

function formatDateDdMmYyyy(value: string | null | undefined, fallback = '—'): string {
  if (!value) return fallback
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return fallback === '' ? '' : value
  const dd = date.getDate().toString().padStart(2, '0')
  const MM = (date.getMonth() + 1).toString().padStart(2, '0')
  const yyyy = date.getFullYear()
  return `${dd}/${MM}/${yyyy}`
}

export function formatShortAuditId(id: string | number | null | undefined): string {
  const raw = String(id ?? '').trim()
  if (!raw) return '—'
  if (raw.length <= 14) return raw
  return `${raw.slice(0, 8)}…${raw.slice(-4)}`
}

function getAuditFieldLabelMap(t: any): Record<string, string> {
  return {
    bannedWords: t('modAuditBannedWords', { defaultValue: 'Từ cấm' }),
    bannedWordAction: t('modAuditWordAction', { defaultValue: 'Cách xử lý từ cấm' }),
    maxAttachmentSizeMB: t('modAuditMaxFileSize', { defaultValue: 'Dung lượng tệp tối đa' }),
    blockedExtensions: t('modAuditBlockedExtensions', { defaultValue: 'Đuôi tệp bị chặn' }),
    maintenanceMode: t('maintenanceModeShort', { defaultValue: 'Chế độ bảo trì' }),
    maintenanceMessage: t('maintenanceMessageShort', { defaultValue: 'Thông báo bảo trì' }),
    allowRegistration: t('allowRegistrationShort', { defaultValue: 'Cho phép đăng ký' }),
    autoModeration: t('autoModerationShort', { defaultValue: 'Tự động kiểm duyệt' }),
    linkPreviewEnabled: t('linkPreviewShort', { defaultValue: 'Xem trước liên kết' }),
    linkPreviewTimeoutMs: t('linkPreviewTimeoutShort', { defaultValue: 'Timeout xem trước link' }),
    linkPreviewCacheTtlHours: t('linkPreviewCacheShort', { defaultValue: 'Thời gian cache link' }),
    accountDeletionGraceDays: t('deletionGraceShort', { defaultValue: 'Thời gian chờ xóa TK' }),
    loginAlertFailedThreshold: t('alertFailedThresholdShort', { defaultValue: 'Ngưỡng sai mật khẩu' }),
    loginAlertFailedWindowMinutes: t('alertFailedWindowShort', { defaultValue: 'Cửa sổ sai mật khẩu' }),
    loginAlertFailedCoalesceMinutes: t('alertFailedCoalesceShort', { defaultValue: 'Gộp cảnh báo sai MK' }),
    loginAlertTwoFactorCoalesceMinutes: t('alert2faCoalesceShort', { defaultValue: 'Gộp cảnh báo lỗi 2FA' }),
    loginAlertSuccessAfterFailureWindowMinutes: t('alertSuccessAfterFailShort', { defaultValue: 'Đăng nhập sau chuỗi sai' }),
    loginAlertSuccessThreshold: t('alertSuccessThresholdShort', { defaultValue: 'Ngưỡng đăng nhập lại' }),
    loginAlertSuccessWindowMinutes: t('alertSuccessWindowShort', { defaultValue: 'Cửa sổ đăng nhập lại' }),
    loginAlertDeliveryMaxAttempts: t('alertRetryShort', { defaultValue: 'Số lần thử gửi cảnh báo' }),
    fullName: t('fullNameLabel', { defaultValue: 'Họ và tên' }),
    displayName: t('displayNameLabel', { defaultValue: 'Tên hiển thị' }),
    email: t('emailLabel', { defaultValue: 'Email' }),
    phone: t('phoneLabel', { defaultValue: 'Số điện thoại' }),
    role: t('roleLabel', { defaultValue: 'Vai trò' }),
    isActive: t('statusLabel', { defaultValue: 'Trạng thái kích hoạt' }),
    isVerifiedBadge: t('verifiedBadgeLabel', { defaultValue: 'Tích xanh xác minh' }),
    bio: t('bioLabel', { defaultValue: 'Tiểu sử' }),
    password: t('passwordLabel', { defaultValue: 'Mật khẩu' }),
    ticketCode: t('supportColTicket', { defaultValue: 'Mã phiếu' }),
    ticketStatus: t('supportColStatus', { defaultValue: 'Trạng thái phiếu' }),
    hasAdminReply: t('supportAdminReplyFlag', { defaultValue: 'Phản hồi quản trị' }),
    reason: t('reasonLabel', { defaultValue: 'Lý do' }),
    status: t('statusLabel', { defaultValue: 'Trạng thái' }),
    actionTaken: t('actionTakenLabel', { defaultValue: 'Hành động xử lý' }),
    sessionId: t('sessionIdLabel', { defaultValue: 'Mã phiên' }),
    revokedCount: t('revokedSessionsCount', { defaultValue: 'Số phiên thu hồi' }),
  }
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
    if ('hasAdminReply' in parsed) {
      const replied = Boolean(parsed.hasAdminReply)
      entries.push({
        key: 'hasAdminReply',
        label: t('supportAdminReplyFlag', { defaultValue: 'Phản hồi' }),
        value: replied
          ? t('supportAdminRepliedYes', { defaultValue: 'Có kèm phản hồi' })
          : t('supportAdminRepliedNo', { defaultValue: 'Không kèm phản hồi' }),
        tone: replied ? 'success' : 'neutral',
      })
    }
    return entries
  }

  if ('previousTier' in parsed || 'nextTier' in parsed) {
    const entries: AuditDetailEntry[] = []
    if (parsed.previousTier || parsed.nextTier) {
      entries.push({
        key: 'tierChange',
        label: t('subAuditTier', { defaultValue: 'Gói' }),
        value: `${String(parsed.previousTier || 'free').toUpperCase()} → ${String(parsed.nextTier || 'free').toUpperCase()}`,
        tone: 'primary',
      })
    }
    if (parsed.billingCycle) {
      entries.push({
        key: 'billingCycle',
        label: t('subAuditCycle', { defaultValue: 'Chu kỳ' }),
        value: parsed.billingCycle === 'yearly'
          ? t('subAuditCycleYearly', { defaultValue: 'Năm' })
          : t('subAuditCycleMonthly', { defaultValue: 'Tháng' }),
        tone: 'neutral',
      })
    }
    if (parsed.expiresAt) {
      entries.push({
        key: 'expiresAt',
        label: t('subAuditExpires', { defaultValue: 'Hết hạn' }),
        value: formatDateDdMmYyyy(String(parsed.expiresAt)),
        tone: 'neutral',
      })
    }
    return entries
  }

  if ('resetToDefault' in parsed && parsed.resetToDefault) {
    return [{
      key: 'resetToDefault',
      label: t('subAuditPlan', { defaultValue: 'Gói đăng ký' }),
      value: t('subAuditResetDefault', { defaultValue: 'Đã khôi phục mặc định' }),
      tone: 'warning',
    }]
  }

  if ('yearlyDiscountPercent' in parsed || 'prices' in parsed || 'highlighted' in parsed) {
    const entries: AuditDetailEntry[] = []
    if (parsed.prices && typeof parsed.prices === 'object') {
      const priceObj = parsed.prices as Record<string, unknown>
      if (priceObj.monthly !== undefined) {
        entries.push({
          key: 'priceMonthly',
          label: t('subAuditMonthlyPrice', { defaultValue: 'Giá tháng' }),
          value: `${formatNumberVi(Number(priceObj.monthly))}₫`,
          tone: 'primary',
        })
      }
      if (priceObj.yearly !== undefined) {
        entries.push({
          key: 'priceYearly',
          label: t('subAuditYearlyPrice', { defaultValue: 'Giá năm' }),
          value: `${formatNumberVi(Number(priceObj.yearly))}₫`,
          tone: 'primary',
        })
      }
    }
    if (parsed.yearlyDiscountPercent !== undefined && parsed.yearlyDiscountPercent !== null) {
      entries.push({
        key: 'yearlyDiscountPercent',
        label: t('subAuditYearlyDiscount', { defaultValue: 'Giảm theo năm' }),
        value: `${parsed.yearlyDiscountPercent}%`,
        tone: 'success',
      })
    }
    if ('highlighted' in parsed && parsed.highlighted !== null) {
      entries.push({
        key: 'highlighted',
        label: t('subAuditHighlighted', { defaultValue: 'Nổi bật' }),
        value: parsed.highlighted
          ? t('settingStateOn', { defaultValue: 'Bật' })
          : t('settingStateOff', { defaultValue: 'Tắt' }),
        tone: parsed.highlighted ? 'success' : 'neutral',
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
          ? `-${formatNumberVi(Number(parsed.discountValue))}₫`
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

  if ('recipientCount' in parsed) {
    return [
      {
        key: 'scope',
        label: t('broadcastAuditScope', { defaultValue: 'Đối tượng' }),
        value:
          parsed.scope === 'online'
            ? t('broadcastAudienceOnline', { defaultValue: 'Đang trực tuyến' })
            : t('broadcastAudienceAll', { defaultValue: 'Tất cả' }),
        tone: 'primary',
      },
      {
        key: 'recipientCount',
        label: t('broadcastAuditCount', { defaultValue: 'Người nhận' }),
        value: formatNumberVi(Number(parsed.recipientCount || 0)),
        tone: 'success',
      },
    ]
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
    const fieldLabelMap = getAuditFieldLabelMap(t)
    return parsed.changedFields.map((raw) => {
      const key = String(raw)
      return {
        key: `field:${key}`,
        rawKey: key,
        label: t('changedFieldItemLabel', { defaultValue: 'Trường thay đổi' }),
        value: fieldLabelMap[key] || key,
        tone: 'primary' as AuditDetailChipTone,
      }
    })
  }

  const localizeAuditStatusValue = (raw: unknown): { value: string; tone: AuditDetailChipTone } | null => {
    const code = String(raw ?? '').trim().toLowerCase()
    if (code === 'pending') {
      return { value: t('statusPending', { defaultValue: 'Chờ xử lý' }), tone: 'warning' }
    }
    if (code === 'reviewed') {
      return { value: t('statusReviewed', { defaultValue: 'Đã xử lý' }), tone: 'success' }
    }
    if (code === 'dismissed') {
      return { value: t('statusDismissed', { defaultValue: 'Bỏ qua' }), tone: 'neutral' }
    }
    return null
  }

  const localizeAuditActionTaken = (raw: unknown): string => {
    const code = String(raw ?? '').trim().toLowerCase()
    if (!code || code === 'none') {
      return t('auditActionTakenNone', { defaultValue: 'Không có' })
    }
    if (code === 'lock_user' || code === 'suspend_user') {
      return t('auditActionTakenLockUser', { defaultValue: 'Khóa tài khoản' })
    }
    if (code === 'delete_message') {
      return t('auditActionTakenDeleteMessage', { defaultValue: 'Xóa tin nhắn' })
    }
    if (code === 'warn_user') {
      return t('auditActionTakenWarnUser', { defaultValue: 'Cảnh cáo người dùng' })
    }
    return String(raw ?? '—')
  }

  if ('status' in parsed && 'actionTaken' in parsed) {
    const entries: AuditDetailEntry[] = []
    const statusInfo = localizeAuditStatusValue(parsed.status)
    if (parsed.status !== undefined && parsed.status !== null) {
      entries.push({
        key: 'status',
        label: t('statusLabel', { defaultValue: 'Trạng thái' }),
        value: statusInfo ? statusInfo.value : String(parsed.status),
        tone: statusInfo ? statusInfo.tone : 'neutral',
      })
    }
    if (parsed.actionTaken !== undefined && parsed.actionTaken !== null) {
      const actionCode = String(parsed.actionTaken).trim().toLowerCase()
      entries.push({
        key: 'actionTaken',
        label: t('actionTakenLabel', { defaultValue: 'Hành động xử lý' }),
        value: localizeAuditActionTaken(parsed.actionTaken),
        tone: actionCode === 'lock_user' || actionCode === 'suspend_user' ? 'danger' : actionCode === 'delete_message' ? 'warning' : 'neutral',
      })
    }
    return entries
  }

  const fieldLabelMap = getAuditFieldLabelMap(t)
  return Object.entries(parsed).map(([key, val]) => {
    const localizedStatus = key === 'status' ? localizeAuditStatusValue(val) : null
    return {
      key,
      rawKey: key,
      label: fieldLabelMap[key] || key,
      value: localizedStatus
        ? localizedStatus.value
        : key === 'actionTaken'
          ? localizeAuditActionTaken(val)
          : Array.isArray(val)
            ? val.map((item) => fieldLabelMap[String(item)] || String(item)).join(', ')
            : typeof val === 'boolean'
              ? val
                ? t('settingStateOn', { defaultValue: 'Bật' })
                : t('settingStateOff', { defaultValue: 'Tắt' })
              : String(val ?? '—'),
      tone: localizedStatus ? localizedStatus.tone : ('neutral' as const),
    }
  })
}

export function getAuditSummary(
  details: string | null | undefined,
  t: any,
): AuditSummaryResult {
  const parsed = parseAuditJsonObject(details)
  const rawPrettyJson = parsed ? JSON.stringify(parsed, null, 2) : null
  const entries = getAuditDetailEntries(details, t) || []

  if (entries.length === 0) {
    const cleanText = String(details || '').trim()
    return {
      primaryLabel: '',
      primaryValue: cleanText || '—',
      tone: 'neutral',
      extraCount: 0,
      totalItems: cleanText ? 1 : 0,
      isExpandable: cleanText.length > 48,
      entries: cleanText
        ? [
            {
              key: 'details',
              label: t('colDetails', { defaultValue: 'Chi tiết' }),
              value: cleanText,
              tone: 'neutral',
            },
          ]
        : [],
      rawPrettyJson,
    }
  }

  const isChangedFieldsList = entries.every((entry) => entry.key.startsWith('field:'))
  if (isChangedFieldsList) {
    const firstVal = entries[0].value
    const extraCount = Math.max(0, entries.length - 1)
    return {
      primaryLabel: t('changedFieldsLabel', { defaultValue: 'Đã cập nhật' }),
      primaryValue:
        entries.length === 1
          ? firstVal
          : t('changedFieldsSummary', {
              count: entries.length,
              first: firstVal,
              defaultValue: `${entries.length} mục (${firstVal})`,
            }),
      tone: 'primary',
      extraCount,
      totalItems: entries.length,
      isExpandable: true,
      entries,
      rawPrettyJson,
    }
  }

  const first = entries[0]
  const extraCount = Math.max(0, entries.length - 1)
  return {
    primaryLabel: first.label,
    primaryValue: first.value,
    tone: first.tone || 'neutral',
    extraCount,
    totalItems: entries.length,
    isExpandable: entries.length > 1 || first.value.length > 36 || Boolean(rawPrettyJson),
    entries,
    rawPrettyJson,
  }
}

export type AnnouncementValidationResult = {
  isValid: boolean
  trimmedTitle: string
  trimmedBody: string
  titleError: string
  bodyError: string
}

const HAS_MEANINGFUL_CHAR_RE = /[\p{L}\p{N}]/u

export function validateAdminAnnouncement(
  title: string,
  body: string,
  t: any,
  format: 'plain' | 'markdown' | 'html' = 'plain',
): AnnouncementValidationResult {
  const maxBodyLength = format === 'html' ? 20000 : format === 'markdown' ? 10000 : 1500
  const trimmedTitle = String(title || '').trim()
  const trimmedBody = String(body || '').trim()

  let titleError = ''
  if (!trimmedTitle) {
    titleError = t('broadcastTitleRequired', { defaultValue: 'Vui lòng nhập tiêu đề thông báo' })
  } else if (trimmedTitle.length < 3) {
    titleError = t('broadcastTitleMinErr', { defaultValue: 'Tiêu đề cần có tối thiểu 3 ký tự' })
  } else if (trimmedTitle.length > 140) {
    titleError = t('broadcastTitleMaxErr', { defaultValue: 'Tiêu đề không được vượt quá 140 ký tự' })
  } else if (!HAS_MEANINGFUL_CHAR_RE.test(trimmedTitle)) {
    titleError = t('broadcastTitleInvalidErr', { defaultValue: 'Tiêu đề cần chứa chữ cái hoặc chữ số hợp lệ' })
  }

  let bodyError = ''
  if (!trimmedBody) {
    bodyError = t('broadcastBodyRequired', { defaultValue: 'Vui lòng nhập nội dung thông báo' })
  } else if (trimmedBody.length < 10) {
    bodyError = t('broadcastBodyMinErr', { defaultValue: 'Nội dung thông báo cần có tối thiểu 10 ký tự' })
  } else if (trimmedBody.length > maxBodyLength) {
    bodyError = t('broadcastBodyMaxErr', {
      max: maxBodyLength,
      defaultValue: `Nội dung thông báo không được vượt quá ${maxBodyLength} ký tự`,
    })
  } else if (!HAS_MEANINGFUL_CHAR_RE.test(trimmedBody)) {
    bodyError = t('broadcastBodyInvalidErr', { defaultValue: 'Nội dung cần chứa chữ cái hoặc chữ số hợp lệ' })
  } else if (trimmedTitle && trimmedBody.toLowerCase() === trimmedTitle.toLowerCase()) {
    bodyError = t('broadcastBodySameAsTitleErr', { defaultValue: 'Nội dung thông báo cần chi tiết hơn tiêu đề' })
  }

  return {
    isValid: !titleError && !bodyError,
    trimmedTitle,
    trimmedBody,
    titleError,
    bodyError,
  }
}

export function formatAuditDetailsText(details: string | null | undefined, t: any): string {
  const entries = getAuditDetailEntries(details, t)
  if (entries && entries.length > 0) {
    if (entries.every((e) => e.key.startsWith('field:'))) {
      return `${t('changedFieldsLabel', { defaultValue: 'Đã cập nhật' })}: ${entries.map((e) => e.value).join(', ')}`
    }
    return entries.map((entry) => `${entry.label}: ${entry.value}`).join(' • ')
  }
  return details || '—'
}
