const path = require('path')
const { pool } = require('../config/db')

const DEFAULT_MODERATION_SETTINGS = {
  bannedWords: ['spam', 'scam', 'lừa đảo'],
  bannedWordAction: 'mask',
  maxAttachmentSizeMB: 10,
  blockedExtensions: ['exe', 'bat', 'sh', 'js', 'php', 'msi'],
}

const DEFAULT_SYSTEM_SETTINGS = {
  maintenanceMode: false,
  allowRegistration: true,
  autoModeration: true,
}

const CACHE_TTL_MS = 5000

let platformSettingsTablePromise = null
let moderationCache = { value: null, expiresAt: 0 }
let systemCache = { value: null, expiresAt: 0 }

async function ensurePlatformSettingsTable() {
  if (!platformSettingsTablePromise) {
    platformSettingsTablePromise = pool
      .execute(
        `CREATE TABLE IF NOT EXISTS admin_platform_settings (
          setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
          setting_value JSON NOT NULL,
          updated_by BIGINT UNSIGNED NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      )
      .catch((error) => {
        platformSettingsTablePromise = null
        throw error
      })
  }

  await platformSettingsTablePromise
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

  return {
    maintenanceMode:
      source.maintenanceMode === undefined ? fallback.maintenanceMode : Boolean(source.maintenanceMode),
    allowRegistration:
      source.allowRegistration === undefined ? fallback.allowRegistration : Boolean(source.allowRegistration),
    autoModeration:
      source.autoModeration === undefined ? fallback.autoModeration : Boolean(source.autoModeration),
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

  const cleanWords = (moderationSettings.bannedWords || [])
    .map((word) => String(word || '').trim())
    .filter(Boolean)

  if (cleanWords.length === 0) {
    return { text: rawText, blocked: false, wasModified: false }
  }

  const pattern = cleanWords.map(escapeRegExp).join('|')
  const regex = new RegExp(`(?<![\\p{L}\\p{N}_])(${pattern})(?![\\p{L}\\p{N}_])`, 'giu')
  const containsBanned = regex.test(rawText)

  if (!containsBanned) {
    return { text: rawText, blocked: false, wasModified: false }
  }

  if (moderationSettings.bannedWordAction === 'block') {
    return {
      text: rawText,
      blocked: true,
      wasModified: false,
      errorMessage: 'Nội dung chứa từ khóa bị cấm theo quy định của hệ thống!',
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
  const maxMB = Number(options.maxSizeMBOverride) || Number(moderationSettings.maxAttachmentSizeMB) || 10
  const maxBytes = maxMB * 1024 * 1024

  if (enforceSizeLimit && Number(file.size || 0) > maxBytes) {
    return {
      allowed: false,
      statusCode: 422,
      message: `Tệp vượt quá giới hạn dung lượng tối đa (${maxMB} MB)!`,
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
        message: `Định dạng tệp (.${ext}) đã bị Quản trị viên chặn tải lên!`,
      }
    }
  }

  return { allowed: true }
}

module.exports = {
  DEFAULT_MODERATION_SETTINGS,
  DEFAULT_SYSTEM_SETTINGS,
  ensurePlatformSettingsTable,
  getModerationSettings,
  saveModerationSettings,
  getSystemSettings,
  saveSystemSettings,
  applyTextModeration,
  validateUploadFileAgainstModeration,
}
