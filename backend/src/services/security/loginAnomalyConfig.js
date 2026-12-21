function parsePositiveInt(raw, fallback, { min = 1, max = 1440 } = {}) {
  const num = Number.parseInt(String(raw ?? ''), 10)
  if (!Number.isInteger(num) || num < min || num > max) return fallback
  return num
}

function getLoginAnomalyConfig(env = process.env) {
  return {
    failedThreshold: parsePositiveInt(env.LOGIN_ALERT_FAILED_THRESHOLD, 5, { min: 1, max: 100 }),
    failedWindowMinutes: parsePositiveInt(env.LOGIN_ALERT_FAILED_WINDOW_MINUTES, 10, { min: 1, max: 1440 }),
    failedCoalesceMinutes: parsePositiveInt(env.LOGIN_ALERT_FAILED_COALESCE_MINUTES, 15, { min: 1, max: 1440 }),
    twoFactorCoalesceMinutes: parsePositiveInt(env.LOGIN_ALERT_2FA_COALESCE_MINUTES, 15, { min: 1, max: 1440 }),
    successAfterFailureWindowMinutes: parsePositiveInt(env.LOGIN_ALERT_SUCCESS_AFTER_FAIL_WINDOW_MINUTES, 10, { min: 1, max: 1440 }),
    successThreshold: parsePositiveInt(env.LOGIN_ALERT_SUCCESS_THRESHOLD, 5, { min: 1, max: 100 }),
    successWindowMinutes: parsePositiveInt(env.LOGIN_ALERT_SUCCESS_WINDOW_MINUTES, 10, { min: 1, max: 1440 }),
    deliveryMaxAttempts: parsePositiveInt(env.LOGIN_ALERT_DELIVERY_MAX_ATTEMPTS, 3, { min: 1, max: 10 }),
  }
}

module.exports = {
  getLoginAnomalyConfig,
}
