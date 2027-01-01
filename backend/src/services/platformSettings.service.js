const path = require('path')
const { pool } = require('../config/db')
const { assertSchemaReady } = require('./schemaReadiness.service')
const { setLoginAnomalyRuntimeOverrides } = require('./security/loginAnomalyConfig')
const { setLinkPreviewRuntimeConfig } = require('./linkPreview.service')

const DEFAULT_MODERATION_SETTINGS = {
  bannedWords: ['spam', 'scam', 'lừa đảo'],
  bannedWordAction: 'mask',
  maxAttachmentSizeMB: 10,
  blockedExtensions: ['exe', 'bat', 'sh', 'js', 'php', 'msi'],
}

const DEFAULT_SYSTEM_SETTINGS = {
  maintenanceMode: false,
  maintenanceMessage: '',
  allowRegistration: true,
  autoModeration: true,
  linkPreviewEnabled: true,
  linkPreviewTimeoutMs: 5000,
  linkPreviewCacheTtlHours: 24,
  accountDeletionGraceDays: 30,
  loginAlertFailedThreshold: 5,
  loginAlertFailedWindowMinutes: 10,
  loginAlertFailedCoalesceMinutes: 15,
  loginAlertTwoFactorCoalesceMinutes: 15,
  loginAlertSuccessAfterFailureWindowMinutes: 10,
  loginAlertSuccessThreshold: 5,
  loginAlertSuccessWindowMinutes: 10,
  loginAlertDeliveryMaxAttempts: 3,
}

function clampInt(value, fallback, min, max) {
  if (value === undefined || value === null || value === '') return fallback
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  const rounded = Math.round(num)
  if (rounded < min || rounded > max) return fallback
  return rounded
}

function applySystemRuntimeOverrides(settings) {
  if (!settings || typeof settings !== 'object') return
  setLoginAnomalyRuntimeOverrides({
    failedThreshold: settings.loginAlertFailedThreshold,
    failedWindowMinutes: settings.loginAlertFailedWindowMinutes,
    failedCoalesceMinutes: settings.loginAlertFailedCoalesceMinutes,
    twoFactorCoalesceMinutes: settings.loginAlertTwoFactorCoalesceMinutes,
    successAfterFailureWindowMinutes: settings.loginAlertSuccessAfterFailureWindowMinutes,
    successThreshold: settings.loginAlertSuccessThreshold,
    successWindowMinutes: settings.loginAlertSuccessWindowMinutes,
    deliveryMaxAttempts: settings.loginAlertDeliveryMaxAttempts,
  })
  setLinkPreviewRuntimeConfig({
    timeoutMs: settings.linkPreviewTimeoutMs,
    cacheTtlHours: settings.linkPreviewCacheTtlHours,
  })
}

const CACHE_TTL_MS = 30_000

let moderationCache = { value: null, expiresAt: 0 }
let systemCache = { value: null, expiresAt: 0 }
let compiledBannedWordsCache = { key: '', regex: null }

function getCompiledBannedWordsRegex(words) {
  const cleanWords = (words || [])
    .map((word) => String(word || '').trim())
    .filter(Boolean)
  if (cleanWords.length === 0) return null
  const cacheKey = cleanWords.join('\u0000')
  if (compiledBannedWordsCache.key === cacheKey && compiledBannedWordsCache.regex) {
    compiledBannedWordsCache.regex.lastIndex = 0
    return compiledBannedWordsCache.regex
  }
  const pattern = cleanWords.map(escapeRegExp).join('|')
  const regex = new RegExp(`(?<![\\p{L}\\p{N}_])(${pattern})(?![\\p{L}\\p{N}_])`, 'giu')
  compiledBannedWordsCache = { key: cacheKey, regex }
  return regex
}

async function ensurePlatformSettingsTable() {
  await assertSchemaReady()
}

function normalizeModerationSettings(raw = {}, fallback = DEFAULT_MODERATION_SETTINGS) {
  const source = raw && typeof raw === 'object' ? raw : {}

  const bannedWords = Array.isArray(source.bannedWords)
    ? [...new Set(source.bannedWords.map((w) => String(w || '').trim().toLowerCase()).filter(Boolean))].slice(0, 200)
    : [...fallback.bannedWords]

  const blockedExtensions = Array.isArray(source.blockedExtensions)
    ? [...new Set(source.blockedExtensions.map((e) => String(e || '').trim().toLowerCase().replace(/^\./, '')).filter(Boolean))].slice(0, 100)
    : [...fallback.blockedExtensions]

  const bannedWordAction =
    source.bannedWordAction === 'block' || source.bannedWordAction === 'mask'
      ? source.bannedWordAction
      : fallback.bannedWordAction

  const parsedSize = Number(source.maxAttachmentSizeMB)
  const maxAttachmentSizeMB =
    Number.isFinite(parsedSize) && parsedSize > 0
      ? Math.min(100, Math.max(1, Math.round(parsedSize)))
      : fallback.maxAttachmentSizeMB

  return {
    bannedWords,
    bannedWordAction,
    maxAttachmentSizeMB,
    blockedExtensions,
  }
}

function normalizeSystemSettings(raw = {}, fallback = DEFAULT_SYSTEM_SETTINGS) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const messageRaw =
    source.maintenanceMessage === undefined
      ? fallback.maintenanceMessage
      : String(source.maintenanceMessage ?? '')
          .trim()
          .slice(0, 240)

  return {
    maintenanceMode:
      source.maintenanceMode === undefined ? fallback.maintenanceMode : Boolean(source.maintenanceMode),
    maintenanceMessage: messageRaw,
    allowRegistration:
      source.allowRegistration === undefined ? fallback.allowRegistration : Boolean(source.allowRegistration),
    autoModeration:
      source.autoModeration === undefined ? fallback.autoModeration : Boolean(source.autoModeration),
    linkPreviewEnabled:
      source.linkPreviewEnabled === undefined ? fallback.linkPreviewEnabled : Boolean(source.linkPreviewEnabled),
    linkPreviewTimeoutMs: clampInt(source.linkPreviewTimeoutMs, fallback.linkPreviewTimeoutMs, 1000, 15000),
    linkPreviewCacheTtlHours: clampInt(source.linkPreviewCacheTtlHours, fallback.linkPreviewCacheTtlHours, 1, 168),
    accountDeletionGraceDays: clampInt(source.accountDeletionGraceDays, fallback.accountDeletionGraceDays, 1, 90),
    loginAlertFailedThreshold: clampInt(source.loginAlertFailedThreshold, fallback.loginAlertFailedThreshold, 1, 100),
    loginAlertFailedWindowMinutes: clampInt(
      source.loginAlertFailedWindowMinutes,
      fallback.loginAlertFailedWindowMinutes,
      1,
      1440,
    ),
    loginAlertFailedCoalesceMinutes: clampInt(
      source.loginAlertFailedCoalesceMinutes,
      fallback.loginAlertFailedCoalesceMinutes,
      1,
      1440,
    ),
    loginAlertTwoFactorCoalesceMinutes: clampInt(
      source.loginAlertTwoFactorCoalesceMinutes,
      fallback.loginAlertTwoFactorCoalesceMinutes,
      1,
      1440,
    ),
    loginAlertSuccessAfterFailureWindowMinutes: clampInt(
      source.loginAlertSuccessAfterFailureWindowMinutes,
      fallback.loginAlertSuccessAfterFailureWindowMinutes,
      1,
      1440,
    ),
    loginAlertSuccessThreshold: clampInt(source.loginAlertSuccessThreshold, fallback.loginAlertSuccessThreshold, 1, 100),
    loginAlertSuccessWindowMinutes: clampInt(
      source.loginAlertSuccessWindowMinutes,
      fallback.loginAlertSuccessWindowMinutes,
      1,
      1440,
    ),
    loginAlertDeliveryMaxAttempts: clampInt(
      source.loginAlertDeliveryMaxAttempts,
      fallback.loginAlertDeliveryMaxAttempts,
      1,
      10,
    ),
  }
}

async function readSettingRow(settingKey) {
  await ensurePlatformSettingsTable()
  const [rows] = await pool.execute(
    'SELECT setting_value FROM admin_platform_settings WHERE setting_key = ? LIMIT 1',
    [settingKey],
  )
  const raw = rows[0]?.setting_value
  if (!raw) return null
  return typeof raw === 'string' ? JSON.parse(raw) : raw
}

async function getModerationSettings(options = {}) {
  const now = Date.now()
  if (!options.bypassCache && moderationCache.value && moderationCache.expiresAt > now) {
    return moderationCache.value
  }

  const parsed = await readSettingRow('moderation')
  const normalized = normalizeModerationSettings(parsed || {}, DEFAULT_MODERATION_SETTINGS)
  moderationCache = {
    value: normalized,
    expiresAt: now + CACHE_TTL_MS,
  }
  return normalized
}

async function saveModerationSettings(body = {}, updatedBy = null) {
  const current = await getModerationSettings({ bypassCache: true })
  const nextSettings = normalizeModerationSettings(body, current)

  await ensurePlatformSettingsTable()
  await pool.execute(
    `INSERT INTO admin_platform_settings (setting_key, setting_value, updated_by)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
    ['moderation', JSON.stringify(nextSettings), updatedBy],
  )

  moderationCache = {
    value: nextSettings,
    expiresAt: Date.now() + CACHE_TTL_MS,
  }
  return nextSettings
}

async function getSystemSettings(options = {}) {
  const now = Date.now()
  if (!options.bypassCache && systemCache.value && systemCache.expiresAt > now) {
    return systemCache.value
  }

  const parsed = await readSettingRow('system')
  const normalized = normalizeSystemSettings(parsed || {}, DEFAULT_SYSTEM_SETTINGS)
  applySystemRuntimeOverrides(normalized)
  systemCache = {
    value: normalized,
    expiresAt: now + CACHE_TTL_MS,
  }
  return normalized
}

async function saveSystemSettings(body = {}, updatedBy = null) {
  const current = await getSystemSettings({ bypassCache: true })
  const nextSettings = normalizeSystemSettings(body, current)

  await ensurePlatformSettingsTable()
  await pool.execute(
    `INSERT INTO admin_platform_settings (setting_key, setting_value, updated_by)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
    ['system', JSON.stringify(nextSettings), updatedBy],
  )

  applySystemRuntimeOverrides(nextSettings)
  systemCache = {
    value: nextSettings,
    expiresAt: Date.now() + CACHE_TTL_MS,
  }
  return nextSettings
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function applyTextModeration(text, options = {}) {
  const rawText = typeof text === 'string' ? text : ''
  if (!rawText || options.isE2ee) {
    return { text: rawText, blocked: false, wasModified: false }
  }

  const [systemSettings, moderationSettings] = await Promise.all([
    getSystemSettings(),
    getModerationSettings(),
  ])

  if (!systemSettings.autoModeration) {
    return { text: rawText, blocked: false, wasModified: false }
  }

  const regex = getCompiledBannedWordsRegex(moderationSettings.bannedWords)
  if (!regex) {
    return { text: rawText, blocked: false, wasModified: false }
  }
  regex.lastIndex = 0
  const containsBanned = regex.test(rawText)
  regex.lastIndex = 0

  if (!containsBanned) {
    return { text: rawText, blocked: false, wasModified: false }
  }

  if (moderationSettings.bannedWordAction === 'block') {
    return {
      text: rawText,
      blocked: true,
      wasModified: false,
      errorMessage: 'Nội dung chứa từ khóa bị cấm theo quy định của hệ thống',
    }
  }

  regex.lastIndex = 0
  return {
    text: rawText.replace(regex, '***'),
    blocked: false,
    wasModified: true,
  }
}

async function validateUploadFileAgainstModeration(file, options = {}) {
  if (!file) {
    return { allowed: true }
  }

  const [systemSettings, moderationSettings] = await Promise.all([
    getSystemSettings(),
    getModerationSettings(),
  ])

  const enforceSizeLimit = options.enforceSizeLimit !== false
  const adminMaxMB = Number(moderationSettings.maxAttachmentSizeMB) || 10
  const capMB = Number(options.maxSizeCapMB)
  // Allow tier limits (25/50 MB) when moderation stays at the default 10 MB;
  // honor stricter admin overrides (< 10 MB) as a hard ceiling.
  const maxMB =
    Number(options.maxSizeMBOverride) ||
    (capMB > 0 ? (adminMaxMB < DEFAULT_MODERATION_SETTINGS.maxAttachmentSizeMB ? Math.min(adminMaxMB, capMB) : capMB) : adminMaxMB)
  const maxBytes = maxMB * 1024 * 1024

  if (enforceSizeLimit && Number(file.size || 0) > maxBytes) {
    return {
      allowed: false,
      statusCode: 422,
      message: `Tệp vượt quá giới hạn dung lượng tối đa (${maxMB} MB)`,
    }
  }

  if (systemSettings.autoModeration) {
    const ext = path.extname(String(file.originalname || '')).replace(/^\./, '').toLowerCase()
    const blockedSet = new Set(
      (moderationSettings.blockedExtensions || []).map((item) =>
        String(item || '').trim().replace(/^\./, '').toLowerCase(),
      ),
    )

    if (ext && blockedSet.has(ext)) {
      return {
        allowed: false,
        statusCode: 422,
        message: `Định dạng tệp (.${ext}) đã bị Quản trị viên chặn tải lên`,
      }
    }
  }

  return { allowed: true }
}

module.exports = {
  DEFAULT_MODERATION_SETTINGS,
  DEFAULT_SYSTEM_SETTINGS,
  applySystemRuntimeOverrides,
  ensurePlatformSettingsTable,
  getModerationSettings,
  saveModerationSettings,
  getSystemSettings,
  saveSystemSettings,
  normalizeModerationSettings,
  normalizeSystemSettings,
  applyTextModeration,
  validateUploadFileAgainstModeration,
}
