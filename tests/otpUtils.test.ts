import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyOtpBackspace,
  applyOtpPaste,
  applyOtpSlotInput,
  formatOtpCountdown,
  getOtpSlotDigits,
  readCooldownSecondsFromStorage,
  readPendingVerifyEmail,
  sanitizeOtpCode,
  VERIFY_COOLDOWN_STORAGE_KEY,
  writeCooldownSecondsToStorage,
  writePendingVerifyEmail,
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

  it('formats countdowns and persists per-email cooldown/pending email in sessionStorage', () => {
    assert.equal(formatOtpCountdown(900), '15:00')
    assert.equal(formatOtpCountdown(65), '01:05')
    assert.equal(formatOtpCountdown(-5), '00:00')

    const store = new Map<string, string>()
    const originalWindow = (globalThis as { window?: unknown }).window
    ;(globalThis as { window?: unknown }).window = {
      sessionStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, val: string) => store.set(key, val),
        removeItem: (key: string) => store.delete(key),
      },
    }
    try {
      writePendingVerifyEmail('  Alice@Example.Test ')
      assert.equal(readPendingVerifyEmail(), 'alice@example.test')

      writeCooldownSecondsToStorage(VERIFY_COOLDOWN_STORAGE_KEY, 'Alice@Example.Test', 45)
      const aliceRemaining = readCooldownSecondsFromStorage(VERIFY_COOLDOWN_STORAGE_KEY, 'alice@example.test')
      const bobRemaining = readCooldownSecondsFromStorage(VERIFY_COOLDOWN_STORAGE_KEY, 'bob@example.test')
      assert.ok(aliceRemaining >= 44 && aliceRemaining <= 45)
      assert.equal(bobRemaining, 0)

      writeCooldownSecondsToStorage(VERIFY_COOLDOWN_STORAGE_KEY, 'alice@example.test', 0)
      assert.equal(readCooldownSecondsFromStorage(VERIFY_COOLDOWN_STORAGE_KEY, 'alice@example.test'), 0)

      writePendingVerifyEmail('')
      assert.equal(readPendingVerifyEmail(), '')
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window
      } else {
        ;(globalThis as { window?: unknown }).window = originalWindow
      }
    }
  })
})
