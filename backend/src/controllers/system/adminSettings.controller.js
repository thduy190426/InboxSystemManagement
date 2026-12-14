const { emitBroadcast } = require('../../realtime/socket')
const {
  DEFAULT_MODERATION_SETTINGS,
  DEFAULT_SYSTEM_SETTINGS,
  ensurePlatformSettingsTable,
  getModerationSettings: loadModerationSettings,
  getSystemSettings: loadSystemSettings,
} = require('../../services/platformSettings.service')
const {
  logAdminAction,
  runAdminTransaction,
} = require('../../services/admin/adminAudit.service')

async function getModerationSettings(_request, response, next) {
  try {
    const [settings, systemSettings] = await Promise.all([
      loadModerationSettings(),
      loadSystemSettings(),
    ])
    response.json({
      settings: {
        ...settings,
        autoModeration: systemSettings.autoModeration,
      },
    })
  } catch (error) {
    next(error)
  }
}

// The shared save helpers publish their cache before returning. Keep these
// writes transaction-local, and refresh that cache only after the audit commits.
// Normalization must stay compatible with platformSettings.service.
function normalizeAdminSettings(settingKey, raw, fallback) {
  const source = raw && typeof raw === 'object' ? raw : {}
  if (settingKey === 'system') {
    return {
      maintenanceMode: source.maintenanceMode === undefined ? fallback.maintenanceMode : Boolean(source.maintenanceMode),
      allowRegistration: source.allowRegistration === undefined ? fallback.allowRegistration : Boolean(source.allowRegistration),
      autoModeration: source.autoModeration === undefined ? fallback.autoModeration : Boolean(source.autoModeration),
    }
  }
  const parsedSize = Number(source.maxAttachmentSizeMB)
  return {
    bannedWords: Array.isArray(source.bannedWords)
      ? [...new Set(source.bannedWords.map((word) => String(word || '').trim().toLowerCase()).filter(Boolean))].slice(0, 200)
      : [...fallback.bannedWords],
    bannedWordAction: source.bannedWordAction === 'block' || source.bannedWordAction === 'mask'
      ? source.bannedWordAction : fallback.bannedWordAction,
    maxAttachmentSizeMB: Number.isFinite(parsedSize) && parsedSize > 0
      ? Math.min(100, Math.max(1, Math.round(parsedSize))) : fallback.maxAttachmentSizeMB,
    blockedExtensions: Array.isArray(source.blockedExtensions)
      ? [...new Set(source.blockedExtensions.map((extension) => String(extension || '').trim().toLowerCase().replace(/^\./, '')).filter(Boolean))].slice(0, 100)
      : [...fallback.blockedExtensions],
  }
}

async function saveAuditedAdminSettings(request, settingKey) {
  await ensurePlatformSettingsTable()
  return runAdminTransaction(async (connection) => {
    const [rows] = await connection.execute(
      'SELECT setting_value FROM admin_platform_settings WHERE setting_key = ? LIMIT 1 FOR UPDATE',
      [settingKey],
    )
    const raw = rows[0]?.setting_value
    const parsed = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null
    const defaults = settingKey === 'system' ? DEFAULT_SYSTEM_SETTINGS : DEFAULT_MODERATION_SETTINGS
    const current = normalizeAdminSettings(settingKey, parsed, defaults)
    const settings = normalizeAdminSettings(settingKey, request.body, current)
    await connection.execute(
      `INSERT INTO admin_platform_settings (setting_key, setting_value, updated_by)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      [settingKey, JSON.stringify(settings), request.user.id],
    )
    await logAdminAction(
      connection, request.user, settingKey === 'system' ? 'update_settings' : 'update_moderation',
      'system', settingKey, { changedFields: Object.keys(settings) },
    )
    return settings
  })
}

async function updateModerationSettings(request, response, next) {
  try {
    await saveAuditedAdminSettings(request, 'moderation')
    const nextSettings = await loadModerationSettings({ bypassCache: true })
    const systemSettings = await loadSystemSettings()
    const payloadSettings = {
      ...nextSettings,
      autoModeration: systemSettings.autoModeration,
    }
    emitBroadcast('moderation:settings-updated', { settings: payloadSettings })
    response.json({ message: 'Đã lưu cấu hình kiểm duyệt!', settings: payloadSettings })
  } catch (error) {
    next(error)
  }
}

async function getAdminSystemSettings(_request, response, next) {
  try {
    const settings = await loadSystemSettings()
    response.json({ settings })
  } catch (error) {
    next(error)
  }
}

async function updateAdminSystemSettings(request, response, next) {
  try {
    await saveAuditedAdminSettings(request, 'system')
    const nextSettings = await loadSystemSettings({ bypassCache: true })
    const moderationSettings = await loadModerationSettings()
    emitBroadcast('system:settings-updated', { settings: nextSettings })
    emitBroadcast('moderation:settings-updated', {
      settings: {
        ...moderationSettings,
        autoModeration: nextSettings.autoModeration,
      },
    })
    response.json({ message: 'Đã lưu cấu hình hệ thống!', settings: nextSettings })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  getAdminSystemSettings,
  getModerationSettings,
  updateAdminSystemSettings,
  updateModerationSettings,
}
