export const BANNED_WORD_MIN_LENGTH = 2
export const BANNED_WORD_MAX_LENGTH = 50
export const BANNED_WORDS_MAX_COUNT = 200

export const BLOCKED_EXT_MIN_LENGTH = 1
export const BLOCKED_EXT_MAX_LENGTH = 15
export const BLOCKED_EXT_MAX_COUNT = 100

export type BannedWordValidationReason =
  | 'ok'
  | 'empty'
  | 'invalid_format'
  | 'too_short'
  | 'too_long'
  | 'duplicate'
  | 'limit_exceeded'

export type BlockedExtValidationReason =
  | 'ok'
  | 'empty'
  | 'invalid_format'
  | 'too_long'
  | 'duplicate'
  | 'limit_exceeded'

export interface ModerationInputValidation<Reason extends string> {
  isValid: boolean
  reason: Reason
  normalizedItems: string[]
  invalidToken?: string
}

const HAS_LETTER_OR_DIGIT_RE = /[\p{L}\p{N}]/u
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/
const EXTENSION_TOKEN_RE = /^\.?[a-z0-9]{1,15}$/

export function validateBannedWordsInput(
  rawInput: string,
  existingWords: readonly string[],
): ModerationInputValidation<BannedWordValidationReason> {
  const trimmed = String(rawInput ?? '').trim()
  if (!trimmed) {
    return { isValid: false, reason: 'empty', normalizedItems: [] }
  }

  const rawTokens = trimmed
    .split(',')
    .map((item) => item.replace(/\s+/g, ' ').trim().toLowerCase())
    .filter(Boolean)

  if (rawTokens.length === 0) {
    return { isValid: false, reason: 'invalid_format', normalizedItems: [] }
  }

  for (const token of rawTokens) {
    if (CONTROL_CHAR_RE.test(token) || !HAS_LETTER_OR_DIGIT_RE.test(token)) {
      return { isValid: false, reason: 'invalid_format', normalizedItems: [], invalidToken: token }
    }
    if (token.length < BANNED_WORD_MIN_LENGTH) {
      return { isValid: false, reason: 'too_short', normalizedItems: [], invalidToken: token }
    }
    if (token.length > BANNED_WORD_MAX_LENGTH) {
      return { isValid: false, reason: 'too_long', normalizedItems: [], invalidToken: token }
    }
  }

  const existingSet = new Set(existingWords.map((word) => String(word || '').trim().toLowerCase()))
  const dedupedNew: string[] = []
  const seen = new Set<string>()
  for (const token of rawTokens) {
    if (seen.has(token) || existingSet.has(token)) continue
    seen.add(token)
    dedupedNew.push(token)
  }

  if (dedupedNew.length === 0) {
    return { isValid: false, reason: 'duplicate', normalizedItems: [] }
  }

  if (existingSet.size + dedupedNew.length > BANNED_WORDS_MAX_COUNT) {
    return { isValid: false, reason: 'limit_exceeded', normalizedItems: [] }
  }

  return { isValid: true, reason: 'ok', normalizedItems: dedupedNew }
}

export function validateBlockedExtensionsInput(
  rawInput: string,
  existingExtensions: readonly string[],
): ModerationInputValidation<BlockedExtValidationReason> {
  const trimmed = String(rawInput ?? '').trim()
  if (!trimmed) {
    return { isValid: false, reason: 'empty', normalizedItems: [] }
  }

  const rawTokens = trimmed
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)

  if (rawTokens.length === 0) {
    return { isValid: false, reason: 'invalid_format', normalizedItems: [] }
  }

  const normalizedTokens: string[] = []
  for (const token of rawTokens) {
    if (CONTROL_CHAR_RE.test(token)) {
      return { isValid: false, reason: 'invalid_format', normalizedItems: [], invalidToken: token }
    }
    const stripped = token.startsWith('.') ? token.slice(1) : token
    if (!stripped) {
      return { isValid: false, reason: 'invalid_format', normalizedItems: [], invalidToken: token }
    }
    if (stripped.length > BLOCKED_EXT_MAX_LENGTH && /^[a-z0-9]+$/.test(stripped)) {
      return { isValid: false, reason: 'too_long', normalizedItems: [], invalidToken: token }
    }
    if (!EXTENSION_TOKEN_RE.test(token)) {
      return { isValid: false, reason: 'invalid_format', normalizedItems: [], invalidToken: token }
    }
    normalizedTokens.push(`.${stripped}`)
  }

  const existingSet = new Set(
    existingExtensions.map((ext) => {
      const clean = String(ext || '').trim().toLowerCase()
      return clean.startsWith('.') ? clean : `.${clean}`
    }),
  )

  const dedupedNew: string[] = []
  const seen = new Set<string>()
  for (const token of normalizedTokens) {
    if (seen.has(token) || existingSet.has(token)) continue
    seen.add(token)
    dedupedNew.push(token)
  }

  if (dedupedNew.length === 0) {
    return { isValid: false, reason: 'duplicate', normalizedItems: [] }
  }

  if (existingSet.size + dedupedNew.length > BLOCKED_EXT_MAX_COUNT) {
    return { isValid: false, reason: 'limit_exceeded', normalizedItems: [] }
  }

  return { isValid: true, reason: 'ok', normalizedItems: dedupedNew }
}
