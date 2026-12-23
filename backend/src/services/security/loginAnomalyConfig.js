let runtimeOverrides = null

function parsePositiveInt(raw, fallback, { min = 1, max = 1440 } = {}) {
  const num = Number.parseInt(String(raw ?? ''), 10)
  if (!Number.isInteger(num) || num < min || num > max) return fallback
  return num
}

function setLoginAnomalyRuntimeOverrides(overrides = null) {
  if (!overrides || typeof overrides !== 'object') {
    runtimeOverrides = null
    return
  }
  runtimeOverrides = {
    failedThreshold: parsePositiveInt(overrides.failedThreshold, undefined, { min: 1, max: 100 }),
    failedWindowMinutes: parsePositiveInt(overrides.failedWindowMinutes, undefined, { min: 1, max: 1440 }),
    failedCoalesceMinutes: parsePositiveInt(overrides.failedCoalesceMinutes, undefined, { min: 1, max: 1440 }),
    twoFactorCoalesceMinutes: parsePositiveInt(overrides.twoFactorCoalesceMinutes, undefined, { min: 1, max: 1440 }),
    successAfterFailureWindowMinutes: parsePositiveInt(overrides.successAfterFailureWindowMinutes, undefined, { min: 1, max: 1440 }),
    successThreshold: parsePositiveInt(overrides.successThreshold, undefined, { min: 1, max: 100 }),
    successWindowMinutes: parsePositiveInt(overrides.successWindowMinutes, undefined, { min: 1, max: 1440 }),
    deliveryMaxAttempts: parsePositiveInt(overrides.deliveryMaxAttempts, undefined, { min: 1, max: 10 }),
  }
}

function resetLoginAnomalyRuntimeOverrides() {
  runtimeOverrides = null
}

function getLoginAnomalyConfig(env = process.env) {
  const base = {
    failedThreshold: parsePositiveInt(env.LOGIN_ALERT_FAILED_THRESHOLD, 5, { min: 1, max: 100 }),
    failedWindowMinutes: parsePositiveInt(env.LOGIN_ALERT_FAILED_WINDOW_MINUTES, 10, { min: 1, max: 1440 }),
    failedCoalesceMinutes: parsePositiveInt(env.LOGIN_ALERT_FAILED_COALESCE_MINUTES, 15, { min: 1, max: 1440 }),
    twoFactorCoalesceMinutes: parsePositiveInt(env.LOGIN_ALERT_2FA_COALESCE_MINUTES, 15, { min: 1, max: 1440 }),
    successAfterFailureWindowMinutes: parsePositiveInt(env.LOGIN_ALERT_SUCCESS_AFTER_FAIL_WINDOW_MINUTES, 10, { min: 1, max: 1440 }),
    successThreshold: parsePositiveInt(env.LOGIN_ALERT_SUCCESS_THRESHOLD, 5, { min: 1, max: 100 }),
    successWindowMinutes: parsePositiveInt(env.LOGIN_ALERT_SUCCESS_WINDOW_MINUTES, 10, { min: 1, max: 1440 }),
    deliveryMaxAttempts: parsePositiveInt(env.LOGIN_ALERT_DELIVERY_MAX_ATTEMPTS, 3, { min: 1, max: 10 }),
  }
  if (!runtimeOverrides) return base
  return {
    failedThreshold: runtimeOverrides.failedThreshold ?? base.failedThreshold,
    failedWindowMinutes: runtimeOverrides.failedWindowMinutes ?? base.failedWindowMinutes,
    failedCoalesceMinutes: runtimeOverrides.failedCoalesceMinutes ?? base.failedCoalesceMinutes,
    twoFactorCoalesceMinutes: runtimeOverrides.twoFactorCoalesceMinutes ?? base.twoFactorCoalesceMinutes,
    successAfterFailureWindowMinutes:
      runtimeOverrides.successAfterFailureWindowMinutes ?? base.successAfterFailureWindowMinutes,
    successThreshold: runtimeOverrides.successThreshold ?? base.successThreshold,
    successWindowMinutes: runtimeOverrides.successWindowMinutes ?? base.successWindowMinutes,
    deliveryMaxAttempts: runtimeOverrides.deliveryMaxAttempts ?? base.deliveryMaxAttempts,
  }
}

module.exports = {
  getLoginAnomalyConfig,
  resetLoginAnomalyRuntimeOverrides,
  setLoginAnomalyRuntimeOverrides,
}
