const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  validateRegisterPayload,
  validateLoginPayload,
  validateChangePasswordPayload,
} = require('../src/utils/validation')

describe('validation utilities', () => {
  it('accepts valid registration payload and normalizes fields', () => {
    const res = validateRegisterPayload({
      fullName: '  Nguyen   Van A  ',
      email: '  Test.User@Example.COM ',
      phone: '090 123 4567',
      gender: 'male',
      password: 'Str0ng!Password#9',
      confirmPassword: 'Str0ng!Password#9',
    })
    assert.equal(res.isValid, true)
    assert.equal(res.data.fullName, 'Nguyen Van A')
    assert.equal(res.data.email, 'test.user@example.com')
    assert.equal(res.data.phone, '0901234567')
  })

  it('rejects weak passwords or passwords containing email local part', () => {
    const weakRes = validateRegisterPayload({
      fullName: 'Nguyen Van A',
      email: 'alice1234@example.com',
      gender: 'female',
      password: 'alice1234!A',
      confirmPassword: 'alice1234!A',
    })
    assert.equal(weakRes.isValid, false)
    assert.ok(weakRes.errors.password)

    const mismatchRes = validateRegisterPayload({
      fullName: 'Nguyen Van A',
      email: 'alice@example.com',
      gender: 'other',
      password: 'Valid!Password9',
      confirmPassword: 'Different!Password9',
    })
    assert.equal(mismatchRes.isValid, false)
    assert.ok(mismatchRes.errors.confirmPassword)
  })

  it('validates login and change-password payloads', () => {
    const badLogin = validateLoginPayload({ email: 'not-an-email', password: '' })
    assert.equal(badLogin.isValid, false)
    assert.ok(badLogin.errors.email)
    assert.ok(badLogin.errors.password)

    const samePass = validateChangePasswordPayload(
      {
        currentPassword: 'Old!Password9',
        newPassword: 'Old!Password9',
        confirmNewPassword: 'Old!Password9',
      },
      { user: { fullName: 'Bob', email: 'bob@example.com' } },
    )
    assert.equal(samePass.isValid, false)
    assert.ok(samePass.errors.newPassword)
  })
})
