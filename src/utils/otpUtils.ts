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
