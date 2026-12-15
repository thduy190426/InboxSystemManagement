import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyOtpBackspace,
  applyOtpPaste,
  applyOtpSlotInput,
  getOtpSlotDigits,
  sanitizeOtpCode,
} from '../src/utils/otpUtils.ts'

describe('OTP segmented input utilities (otpUtils.ts)', () => {
  it('sanitizes non-numeric characters and pads 6 slots cleanly', () => {
    assert.equal(sanitizeOtpCode('a1-2b 345678'), '123456')
    assert.deepEqual(getOtpSlotDigits('48'), ['4', '8', '', '', '', ''])
  })

  it('advances focus when typing single digit and distributes multi-char autofill', () => {
    assert.deepEqual(applyOtpSlotInput('', 0, '4'), { nextValue: '4', nextFocusIndex: 1 })
    assert.deepEqual(applyOtpSlotInput('12', 2, '3'), { nextValue: '123', nextFocusIndex: 3 })
    assert.deepEqual(applyOtpSlotInput('', 0, '482915'), { nextValue: '482915', nextFocusIndex: 5 })
  })

  it('supports partial and full clipboard pastes and backspace navigation', () => {
    assert.deepEqual(applyOtpPaste('', 0, ' 98-76-54 '), { nextValue: '987654', nextFocusIndex: 5 })
    assert.deepEqual(applyOtpPaste('12', 2, '34'), { nextValue: '1234', nextFocusIndex: 4 })
    assert.equal(applyOtpPaste('12', 0, 'abc'), null)

    assert.deepEqual(applyOtpBackspace('123', 2), { nextValue: '12', nextFocusIndex: 2 })
    assert.deepEqual(applyOtpBackspace('12', 2), { nextValue: '1', nextFocusIndex: 1 })
    assert.deepEqual(applyOtpBackspace('', 0), { nextValue: '', nextFocusIndex: 0 })
  })
})
