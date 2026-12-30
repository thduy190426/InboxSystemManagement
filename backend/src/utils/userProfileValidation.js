const RESERVED_HANDLES = new Set([
  'admin',
  'administrator',
  'root',
  'system',
  'support',
  'me',
  'api',
  'auth',
  'login',
  'register',
  'settings',
  'profile',
  'stories',
  'chat',
  'help',
  'official',
  'moderator',
  'owner',
])

function validatePrivacyPayload(payload) {
  const source = payload && typeof payload === 'object' ? payload : {}
  const errors = {}
  const data = {}
  const booleanFields = [
    'showActivityStatus',
    'showPhone',
    'showAddress',
    'showGender',
    'showBirthDate',
    'showBio',
    'showStatusMessage',
    'showTypingIndicator',
    'showReadReceipts',
    'allowPostTagging',
    'reviewTaggedPosts',
  ]

  let hasAny = false
  for (const field of booleanFields) {
    if (source[field] !== undefined) {
      if (typeof source[field] !== 'boolean') {
        errors[field] = 'Thiết lập quyền riêng tư không hợp lệ'
      } else {
        data[field] = source[field]
        hasAny = true
      }
    }
  }

  if (!hasAny && Object.keys(errors).length === 0) {
    errors.showActivityStatus = 'Thiết lập trạng thái hoạt động không hợp lệ'
  }

  return {
    data,
    errors,
    isValid: Object.keys(errors).length === 0,
  }
}

function normalizeRequiredString(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
}

function normalizeBirthDate(value) {
  const normalized = typeof value === 'string' ? value.trim() : ''

  if (!normalized) {
    return { value: null }
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return { error: 'Ngày sinh không hợp lệ' }
  }

  const date = new Date(`${normalized}T00:00:00.000Z`)

  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== normalized) {
    return { error: 'Ngày sinh không hợp lệ' }
  }

  const today = new Date()
  if (normalized > today.toISOString().slice(0, 10)) {
    return { error: 'Ngày sinh không được lớn hơn ngày hiện tại' }
  }

  const year = date.getUTCFullYear()
  const currentYear = today.getUTCFullYear()
  if (currentYear - year > 120) {
    return { error: 'Năm sinh không hợp lệ' }
  }
  if (currentYear - year < 13) {
    return { error: 'Người dùng phải từ 13 tuổi trở lên' }
  }

  return { value: normalized }
}

function resolveStatusExpiresAt(duration) {
  if (!duration || duration === 'none' || duration === 'forever') return null
  const now = Date.now()
  if (duration === '1h') return new Date(now + 60 * 60 * 1000)
  if (duration === '4h') return new Date(now + 4 * 60 * 60 * 1000)
  if (duration === 'today' || duration === '24h') return new Date(now + 24 * 60 * 60 * 1000)
  if (duration === '1w' || duration === '7d') return new Date(now + 7 * 24 * 60 * 60 * 1000)
  return null
}

function validateProfilePayload(payload) {
  const source = payload && typeof payload === 'object' ? payload : {}
  const displayName = normalizeRequiredString(source.displayName)
  const handle = normalizeRequiredString(source.handle).toLocaleLowerCase('en-US')
  const phone = normalizeRequiredString(source.phone)
  const gender = normalizeRequiredString(source.gender)
  const address = normalizeRequiredString(source.address)
  const birthDate = normalizeBirthDate(source.birthDate)
  const bio = typeof source.bio === 'string' ? source.bio.trim() : ''
  const statusMessage = normalizeRequiredString(source.statusMessage)
  const statusEmoji = typeof source.statusEmoji === 'string' ? source.statusEmoji.trim().slice(0, 16) : ''
  const statusDuration = typeof source.statusDuration === 'string' ? source.statusDuration.trim() : 'none'
  const errors = {}
  const allowedGenders = new Set(['male', 'female', 'other', 'prefer_not_to_say'])

  if (!displayName) {
    errors.displayName = 'Tên hiển thị là bắt buộc'
  } else if (displayName.length < 2) {
    errors.displayName = 'Tên hiển thị phải có ít nhất 2 ký tự'
  } else if (displayName.length > 50) {
    errors.displayName = 'Tên hiển thị không được vượt quá 50 ký tự'
  }

  if (phone && !/^\+?[0-9\s.-]{8,20}$/.test(phone)) {
    errors.phone = 'Số điện thoại không hợp lệ'
  }

  if (handle) {
    if (
      !/^[a-z0-9][a-z0-9._]{1,30}[a-z0-9]$/.test(handle) ||
      handle.includes('..') ||
      RESERVED_HANDLES.has(handle)
    ) {
      errors.handle = 'Tên định danh phải có 3-32 ký tự (chữ thường, số, ., _), không chứa ".." và không trùng từ khóa hệ thống'
    }
  }

  if (gender && !allowedGenders.has(gender)) {
    errors.gender = 'Giới tính không hợp lệ'
  }

  if (address && address.length > 200) {
    errors.address = 'Địa chỉ không được vượt quá 200 ký tự'
  }

  if (birthDate.error) {
    errors.birthDate = birthDate.error
  }

  if (bio && bio.length > 300) {
    errors.bio = 'Giới thiệu không được vượt quá 300 ký tự'
  }

  if (statusMessage && statusMessage.length > 100) {
    errors.statusMessage = 'Trạng thái không được vượt quá 100 ký tự'
  }

  return {
    data: {
      displayName,
      handle: handle || null,
      phone: phone || null,
      gender: gender || null,
      address: address || null,
      birthDate: birthDate.value || null,
      bio: bio || null,
      statusMessage: statusMessage || null,
      statusEmoji: statusEmoji || null,
      statusExpiresAt: statusMessage || statusEmoji ? resolveStatusExpiresAt(statusDuration) : null,
    },
    errors,
    isValid: Object.keys(errors).length === 0,
  }
}

function validateDeleteAccountPayload(payload, options = {}) {
  const requirePassword = options.requirePassword !== false
  const source = payload && typeof payload === 'object' ? payload : {}
  const password = typeof source.password === 'string' ? source.password : ''
  const reason = typeof source.reason === 'string' ? source.reason.trim().slice(0, 255) : ''
  const confirmationText =
    typeof source.confirmationText === 'string' ? source.confirmationText.trim() : ''
  const errors = {}

  if (requirePassword && !password) {
    errors.password = 'Mật khẩu hiện tại là bắt buộc'
  }

  const normalizedConfirmation = confirmationText.toUpperCase()
  if (normalizedConfirmation !== 'XOA TAI KHOAN' && normalizedConfirmation !== 'DELETE ACCOUNT') {
    errors.confirmationText = 'Vui lòng nhập chính xác "XOA TAI KHOAN" hoặc "DELETE ACCOUNT" để xác nhận'
  }

  return {
    data: {
      password,
      reason,
      confirmationText,
    },
    errors,
    isValid: Object.keys(errors).length === 0,
  }
}

function validateDeactivateAccountPayload(payload, { requirePassword = true } = {}) {
  const source = payload && typeof payload === 'object' ? payload : {}
  const password = typeof source.password === 'string' ? source.password : ''
  const reason = typeof source.reason === 'string' ? source.reason.trim().slice(0, 255) : ''
  const errors = {}

  if (requirePassword && !password) {
    errors.password = 'Mật khẩu hiện tại là bắt buộc'
  }

  return {
    data: {
      password,
      reason,
    },
    errors,
    isValid: Object.keys(errors).length === 0,
  }
}

module.exports = {
  RESERVED_HANDLES,
  normalizeBirthDate,
  normalizeRequiredString,
  resolveStatusExpiresAt,
  validateDeactivateAccountPayload,
  validateDeleteAccountPayload,
  validatePrivacyPayload,
  validateProfilePayload,
}
