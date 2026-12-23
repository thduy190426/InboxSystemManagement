const test = require('node:test')
const assert = require('node:assert/strict')
const {
  DEFAULT_SYSTEM_SETTINGS,
  applySystemRuntimeOverrides,
  normalizeSystemSettings,
} = require('../src/services/platformSettings.service')
const {
  getLoginAnomalyConfig,
  resetLoginAnomalyRuntimeOverrides,
} = require('../src/services/security/loginAnomalyConfig')
const {
  getLinkPreviewRuntimeConfig,
  resetLinkPreviewRuntimeConfig,
} = require('../src/services/linkPreview.service')

test('normalizeSystemSettings validates bounds and preserves defaults for invalid values', () => {
  const normalized = normalizeSystemSettings(
    {
      maintenanceMode: true,
      maintenanceMessage: '  Bảo trì định kỳ 30 phút  ',
      linkPreviewEnabled: false,
      linkPreviewTimeoutMs: 8000,
      linkPreviewCacheTtlHours: 48,
      accountDeletionGraceDays: 14,
      loginAlertFailedThreshold: 3,
      loginAlertFailedWindowMinutes: 20,
      loginAlertDeliveryMaxAttempts: 5,
    },
    DEFAULT_SYSTEM_SETTINGS,
  )

  assert.equal(normalized.maintenanceMode, true)
  assert.equal(normalized.maintenanceMessage, 'Bảo trì định kỳ 30 phút')
  assert.equal(normalized.linkPreviewEnabled, false)
  assert.equal(normalized.linkPreviewTimeoutMs, 8000)
  assert.equal(normalized.linkPreviewCacheTtlHours, 48)
  assert.equal(normalized.accountDeletionGraceDays, 14)
  assert.equal(normalized.loginAlertFailedThreshold, 3)
  assert.equal(normalized.loginAlertFailedWindowMinutes, 20)
  assert.equal(normalized.loginAlertDeliveryMaxAttempts, 5)

  const outOfRange = normalizeSystemSettings(
    {
      linkPreviewTimeoutMs: 10,
      linkPreviewCacheTtlHours: 9999,
      accountDeletionGraceDays: 0,
      loginAlertFailedThreshold: 999,
      loginAlertDeliveryMaxAttempts: -2,
      maintenanceMessage: 'a'.repeat(300),
    },
    DEFAULT_SYSTEM_SETTINGS,
  )

  assert.equal(outOfRange.linkPreviewTimeoutMs, DEFAULT_SYSTEM_SETTINGS.linkPreviewTimeoutMs)
  assert.equal(outOfRange.linkPreviewCacheTtlHours, DEFAULT_SYSTEM_SETTINGS.linkPreviewCacheTtlHours)
  assert.equal(outOfRange.accountDeletionGraceDays, DEFAULT_SYSTEM_SETTINGS.accountDeletionGraceDays)
  assert.equal(outOfRange.loginAlertFailedThreshold, DEFAULT_SYSTEM_SETTINGS.loginAlertFailedThreshold)
  assert.equal(outOfRange.loginAlertDeliveryMaxAttempts, DEFAULT_SYSTEM_SETTINGS.loginAlertDeliveryMaxAttempts)
  assert.equal(outOfRange.maintenanceMessage.length, 240)
})

test('applySystemRuntimeOverrides updates login anomaly and link preview runtime configs cleanly', () => {
  try {
    applySystemRuntimeOverrides({
      loginAlertFailedThreshold: 7,
      loginAlertFailedWindowMinutes: 12,
      loginAlertFailedCoalesceMinutes: 25,
      loginAlertTwoFactorCoalesceMinutes: 20,
      loginAlertSuccessAfterFailureWindowMinutes: 15,
      loginAlertSuccessThreshold: 8,
      loginAlertSuccessWindowMinutes: 18,
      loginAlertDeliveryMaxAttempts: 4,
      linkPreviewTimeoutMs: 7500,
      linkPreviewCacheTtlHours: 12,
    })

    const anomalyCfg = getLoginAnomalyConfig({})
    assert.equal(anomalyCfg.failedThreshold, 7)
    assert.equal(anomalyCfg.failedWindowMinutes, 12)
    assert.equal(anomalyCfg.failedCoalesceMinutes, 25)
    assert.equal(anomalyCfg.twoFactorCoalesceMinutes, 20)
    assert.equal(anomalyCfg.successAfterFailureWindowMinutes, 15)
    assert.equal(anomalyCfg.successThreshold, 8)
    assert.equal(anomalyCfg.successWindowMinutes, 18)
    assert.equal(anomalyCfg.deliveryMaxAttempts, 4)

    const previewCfg = getLinkPreviewRuntimeConfig()
    assert.equal(previewCfg.timeoutMs, 7500)
    assert.equal(previewCfg.cacheTtlMs, 12 * 60 * 60 * 1000)
  } finally {
    resetLoginAnomalyRuntimeOverrides()
    resetLinkPreviewRuntimeConfig()
  }

  assert.equal(getLoginAnomalyConfig({}).failedThreshold, 5)
  assert.equal(getLinkPreviewRuntimeConfig().timeoutMs, 5000)
})
