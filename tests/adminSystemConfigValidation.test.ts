import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAINTENANCE_MESSAGE_MAX_LENGTH,
  isAdminConfigGroupDirty,
  validateAdminConfigGroup,
  validateAdminConfigNumericValue,
  validateMaintenanceMessage,
  type AdminConfigFormValues,
} from '../src/utils/adminSystemConfigValidation.ts'

const BASE_FORM: AdminConfigFormValues = {
  maintenanceMessage: '',
  linkPreviewEnabled: true,
  linkPreviewTimeoutMs: '5000',
  linkPreviewCacheTtlHours: '24',
  accountDeletionGraceDays: '30',
  loginAlertFailedThreshold: '5',
  loginAlertFailedWindowMinutes: '10',
  loginAlertFailedCoalesceMinutes: '15',
  loginAlertTwoFactorCoalesceMinutes: '15',
  loginAlertSuccessAfterFailureWindowMinutes: '10',
  loginAlertSuccessThreshold: '5',
  loginAlertSuccessWindowMinutes: '10',
  loginAlertDeliveryMaxAttempts: '3',
}

test('validateAdminConfigNumericValue handles required, non-integer, and bounds', () => {
  assert.deepEqual(validateAdminConfigNumericValue('   ', 1, 10), { code: 'required' })
  assert.deepEqual(validateAdminConfigNumericValue('5.5', 1, 10), {
    code: 'not_integer',
    min: 1,
    max: 10,
  })
  assert.deepEqual(validateAdminConfigNumericValue('-2', 1, 10), {
    code: 'not_integer',
    min: 1,
    max: 10,
  })
  assert.deepEqual(validateAdminConfigNumericValue('1e2', 1, 1000), {
    code: 'not_integer',
    min: 1,
    max: 1000,
  })
  assert.deepEqual(validateAdminConfigNumericValue('0', 1, 10), {
    code: 'out_of_range',
    min: 1,
    max: 10,
  })
  assert.deepEqual(validateAdminConfigNumericValue('11', 1, 10), {
    code: 'out_of_range',
    min: 1,
    max: 10,
  })
  assert.equal(validateAdminConfigNumericValue(' 5 ', 1, 10), null)
})

test('validateMaintenanceMessage checks length and control characters', () => {
  assert.equal(validateMaintenanceMessage(''), null)
  assert.equal(validateMaintenanceMessage('a'.repeat(MAINTENANCE_MESSAGE_MAX_LENGTH)), null)
  assert.deepEqual(validateMaintenanceMessage('a'.repeat(MAINTENANCE_MESSAGE_MAX_LENGTH + 1)), {
    code: 'max_length',
    max: MAINTENANCE_MESSAGE_MAX_LENGTH,
  })
  assert.deepEqual(validateMaintenanceMessage('bad\u0007text'), { code: 'invalid_chars' })
})

test('validateAdminConfigGroup isolates platform and security errors', () => {
  const mixedInvalid: AdminConfigFormValues = {
    ...BASE_FORM,
    linkPreviewTimeoutMs: '500',
    loginAlertDeliveryMaxAttempts: '99',
  }

  const platformErrors = validateAdminConfigGroup('platform', mixedInvalid)
  assert.deepEqual(Object.keys(platformErrors), ['linkPreviewTimeoutMs'])

  const securityErrors = validateAdminConfigGroup('security', mixedInvalid)
  assert.deepEqual(Object.keys(securityErrors), ['loginAlertDeliveryMaxAttempts'])
})

test('isAdminConfigGroupDirty tracks each group independently', () => {
  assert.equal(isAdminConfigGroupDirty('platform', BASE_FORM, BASE_FORM), false)
  assert.equal(isAdminConfigGroupDirty('security', BASE_FORM, BASE_FORM), false)

  const changedPlatform = { ...BASE_FORM, linkPreviewEnabled: false }
  assert.equal(isAdminConfigGroupDirty('platform', changedPlatform, BASE_FORM), true)
  assert.equal(isAdminConfigGroupDirty('security', changedPlatform, BASE_FORM), false)

  const changedSecurity = { ...BASE_FORM, loginAlertFailedThreshold: '8' }
  assert.equal(isAdminConfigGroupDirty('platform', changedSecurity, BASE_FORM), false)
  assert.equal(isAdminConfigGroupDirty('security', changedSecurity, BASE_FORM), true)
})
