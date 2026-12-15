const { pool } = require('../../config/db')
const {
  ALLOWED_DAYS_BEFORE,
  DEFAULT_PREFERENCES,
  isValidTimeZone,
  normalizePreferences,
} = require('./milestoneCalculator')

async function getMilestonePreferences(userId) {
  const [rows] = await pool.execute(
    `SELECT
      user_id,
      birthday_notifications_enabled,
      anniversary_notifications_enabled,
      notify_on_day,
      days_before,
      reminder_hour,
      timezone,
      share_birthday_milestone,
      share_friendship_anniversary
    FROM user_milestone_preferences
    WHERE user_id = ?
    LIMIT 1`,
    [userId],
  )

  return normalizePreferences(rows[0] || DEFAULT_PREFERENCES)
}

function parseStrictInteger(raw) {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) ? raw : NaN
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw.trim())
    return Number.isInteger(parsed) ? parsed : NaN
  }
  return NaN
}

function validateMilestonePreferencesPayload(payload) {
  const source = payload && typeof payload === 'object' ? payload : {}
  const errors = {}
  const data = {}

  const booleanFields = [
    'birthdayNotificationsEnabled',
    'anniversaryNotificationsEnabled',
    'notifyOnDay',
    'shareBirthdayMilestone',
    'shareFriendshipAnniversary',
  ]

  for (const field of booleanFields) {
    if (source[field] !== undefined) {
      if (typeof source[field] !== 'boolean') {
        errors[field] = 'Giá trị tùy chỉnh thông báo không hợp lệ.'
      } else {
        data[field] = source[field]
      }
    }
  }

  if (source.daysBefore !== undefined) {
    const val = parseStrictInteger(source.daysBefore)
    if (!Number.isInteger(val) || !ALLOWED_DAYS_BEFORE.has(val)) {
      errors.daysBefore = 'Số ngày nhắc trước chỉ hỗ trợ 0, 1, 3 hoặc 7 ngày.'
    } else {
      data.daysBefore = val
    }
  }

  if (source.reminderHour !== undefined) {
    const val = parseStrictInteger(source.reminderHour)
    if (!Number.isInteger(val) || val < 0 || val > 23) {
      errors.reminderHour = 'Giờ nhắc nhở phải nằm trong khoảng 0 đến 23.'
    } else {
      data.reminderHour = val
    }
  }

  if (source.timezone !== undefined) {
    if (!isValidTimeZone(source.timezone)) {
      errors.timezone = 'Múi giờ không hợp lệ.'
    } else {
      data.timezone = source.timezone.trim()
    }
  }

  if (Object.keys(data).length === 0 && Object.keys(errors).length === 0) {
    errors.birthdayNotificationsEnabled = 'Cần ít nhất một thiết lập hợp lệ để cập nhật.'
  }

  return {
    data,
    errors,
    isValid: Object.keys(errors).length === 0,
  }
}

async function upsertMilestonePreferences(userId, patch) {
  const current = await getMilestonePreferences(userId)
  const next = normalizePreferences({ ...current, ...patch })

  await pool.execute(
    `INSERT INTO user_milestone_preferences (
      user_id,
      birthday_notifications_enabled,
      anniversary_notifications_enabled,
      notify_on_day,
      days_before,
      reminder_hour,
      timezone,
      share_birthday_milestone,
      share_friendship_anniversary
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      birthday_notifications_enabled = VALUES(birthday_notifications_enabled),
      anniversary_notifications_enabled = VALUES(anniversary_notifications_enabled),
      notify_on_day = VALUES(notify_on_day),
      days_before = VALUES(days_before),
      reminder_hour = VALUES(reminder_hour),
      timezone = VALUES(timezone),
      share_birthday_milestone = VALUES(share_birthday_milestone),
      share_friendship_anniversary = VALUES(share_friendship_anniversary),
      updated_at = CURRENT_TIMESTAMP`,
    [
      userId,
      next.birthdayNotificationsEnabled ? 1 : 0,
      next.anniversaryNotificationsEnabled ? 1 : 0,
      next.notifyOnDay ? 1 : 0,
      next.daysBefore,
      next.reminderHour,
      next.timezone,
      next.shareBirthdayMilestone ? 1 : 0,
      next.shareFriendshipAnniversary ? 1 : 0,
    ],
  )

  return next
}

module.exports = {
  getMilestonePreferences,
  upsertMilestonePreferences,
  validateMilestonePreferencesPayload,
}
