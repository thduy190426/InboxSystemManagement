export const OTP_LENGTH = 6

export function sanitizeOtpCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, OTP_LENGTH)
}

export function getOtpSlotDigits(value: string): string[] {
  const sanitized = sanitizeOtpCode(value)
  return Array.from({ length: OTP_LENGTH }, (_, idx) => sanitized[idx] || '')
}

export function applyOtpSlotInput(
  currentValue: string,
  index: number,
  rawInput: string,
): { nextValue: string; nextFocusIndex: number } {
  const digits = getOtpSlotDigits(currentValue)
  const numeric = rawInput.replace(/\D/g, '')

  if (!numeric) {
    digits[index] = ''
    return { nextValue: digits.join(''), nextFocusIndex: index }
  }

  if (numeric.length > 1) {
    const pasted = numeric.slice(0, OTP_LENGTH)
    return {
      nextValue: pasted,
      nextFocusIndex: Math.min(OTP_LENGTH - 1, pasted.length - 1),
    }
  }

  digits[index] = numeric
  return {
    nextValue: digits.join(''),
    nextFocusIndex: Math.min(OTP_LENGTH - 1, index + 1),
  }
}

export function applyOtpPaste(
  currentValue: string,
  index: number,
  pastedText: string,
): { nextValue: string; nextFocusIndex: number } | null {
  const numeric = pastedText.replace(/\D/g, '')
  if (!numeric) return null

  if (numeric.length >= OTP_LENGTH || index === 0) {
    const filled = numeric.slice(0, OTP_LENGTH)
    return {
      nextValue: filled,
      nextFocusIndex: Math.min(OTP_LENGTH - 1, filled.length - 1),
    }
  }

  const digits = getOtpSlotDigits(currentValue)
  let cursor = index
  for (const ch of numeric) {
    if (cursor >= OTP_LENGTH) break
    digits[cursor] = ch
    cursor += 1
  }
  return {
    nextValue: digits.join(''),
    nextFocusIndex: Math.min(OTP_LENGTH - 1, cursor),
  }
}

export function applyOtpBackspace(
  currentValue: string,
  index: number,
): { nextValue: string; nextFocusIndex: number } {
  const digits = getOtpSlotDigits(currentValue)
  if (digits[index]) {
    digits[index] = ''
    return { nextValue: digits.join(''), nextFocusIndex: index }
  }
  if (index > 0) {
    digits[index - 1] = ''
    return { nextValue: digits.join(''), nextFocusIndex: index - 1 }
  }
  return { nextValue: digits.join(''), nextFocusIndex: 0 }
}

export const DEFAULT_OTP_EXPIRES_SECONDS = 15 * 60
export const DEFAULT_OTP_RESEND_COOLDOWN_SECONDS = 60
export const PENDING_VERIFY_EMAIL_STORAGE_KEY = 'auth.pendingVerifyEmail'
export const VERIFY_COOLDOWN_STORAGE_KEY = 'auth.verifyResendCooldown'
export const VERIFY_EXPIRES_STORAGE_KEY = 'auth.verifyOtpExpires'
export const FORGOT_COOLDOWN_STORAGE_KEY = 'auth.forgotResendCooldown'
export const FORGOT_EXPIRES_STORAGE_KEY = 'auth.forgotOtpExpires'

export function formatOtpCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function getSafeSessionStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null
  } catch {
    return null
  }
}

export function readCooldownSecondsFromStorage(storageKey: string, email: string): number {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return 0
  const storage = getSafeSessionStorage()
  if (!storage) return 0
  try {
    const raw = storage.getItem(storageKey)
    if (!raw) return 0
    const parsed = JSON.parse(raw) as { email?: string; untilMs?: number }
    if (parsed.email !== normalized || typeof parsed.untilMs !== 'number') return 0
    const remaining = Math.ceil((parsed.untilMs - Date.now()) / 1000)
    if (remaining <= 0) {
      storage.removeItem(storageKey)
      return 0
    }
    return remaining
  } catch {
    return 0
  }
}

export function writeCooldownSecondsToStorage(storageKey: string, email: string, seconds: number): void {
  const normalized = email.trim().toLowerCase()
  const storage = getSafeSessionStorage()
  if (!storage) return
  try {
    if (!normalized || seconds <= 0) {
      storage.removeItem(storageKey)
      return
    }
    storage.setItem(
      storageKey,
      JSON.stringify({ email: normalized, untilMs: Date.now() + Math.ceil(seconds) * 1000 }),
    )
  } catch {}
}

export function readPendingVerifyEmail(): string {
  const storage = getSafeSessionStorage()
  if (!storage) return ''
  try {
    return (storage.getItem(PENDING_VERIFY_EMAIL_STORAGE_KEY) || '').trim().toLowerCase()
  } catch {
    return ''
  }
}

export function writePendingVerifyEmail(email: string): void {
  const storage = getSafeSessionStorage()
  if (!storage) return
  try {
    const normalized = email.trim().toLowerCase()
    if (!normalized) {
      storage.removeItem(PENDING_VERIFY_EMAIL_STORAGE_KEY)
    } else {
      storage.setItem(PENDING_VERIFY_EMAIL_STORAGE_KEY, normalized)
    }
  } catch {}
}
