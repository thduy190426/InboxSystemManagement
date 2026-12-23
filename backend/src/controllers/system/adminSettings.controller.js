const { emitBroadcast } = require('../../realtime/socket')
const {
  DEFAULT_MODERATION_SETTINGS,
  DEFAULT_SYSTEM_SETTINGS,
  ensurePlatformSettingsTable,
  getModerationSettings: loadModerationSettings,
  getSystemSettings: loadSystemSettings,
  normalizeModerationSettings,
  normalizeSystemSettings,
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

function normalizeAdminSettings(settingKey, raw, fallback) {
  if (settingKey === 'system') {
    return normalizeSystemSettings(raw, fallback)
  }
  return normalizeModerationSettings(raw, fallback)
}

function getChangedSettingKeys(prev, next) {
  return Object.keys(next).filter((key) => JSON.stringify(prev?.[key]) !== JSON.stringify(next[key]))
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
    const changedFields = getChangedSettingKeys(current, settings)
    await connection.execute(
      `INSERT INTO admin_platform_settings (setting_key, setting_value, updated_by)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      [settingKey, JSON.stringify(settings), request.user.id],
    )
    await logAdminAction(
      connection, request.user, settingKey === 'system' ? 'update_settings' : 'update_moderation',
      'system', settingKey, { changedFields: changedFields.length ? changedFields : Object.keys(settings) },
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
