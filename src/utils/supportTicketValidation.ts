export const TICKET_CODE_RE = /^SUP-[A-Z0-9]{4,12}$/
export const TICKET_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const TICKET_LIMITS = {
  codeMax: 20,
  nameMin: 2,
  nameMax: 120,
  emailMax: 190,
  subjectMin: 4,
  subjectMax: 180,
  messageMin: 10,
  messageMax: 4000,
  appealMessageMin: 15,
  appealMessageMax: 2000,
  replyMin: 2,
  replyMax: 2000,
} as const

export type TicketLookupErrorCode = 'codeRequired' | 'codeInvalid' | 'emailRequired' | 'emailInvalid' | 'emailTooLong'

export type TicketCreateErrorCode =
  | 'nameRequired'
  | 'nameTooShort'
  | 'nameTooLong'
  | 'emailRequired'
  | 'emailInvalid'
  | 'emailTooLong'
  | 'subjectRequired'
  | 'subjectTooShort'
  | 'subjectTooLong'
  | 'messageRequired'
  | 'messageTooShort'
  | 'messageTooLong'

export type TicketReplyErrorCode = 'replyRequired' | 'replyTooShort' | 'replyTooLong'

export function normalizeTicketCode(raw: string): string {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/\s+/g, '')
    .slice(0, TICKET_LIMITS.codeMax)
}

export function validateTicketLookup(code: string, email: string): {
  normalizedCode: string
  normalizedEmail: string
  errors: { code?: TicketLookupErrorCode; email?: TicketLookupErrorCode }
  isValid: boolean
} {
  const normalizedCode = normalizeTicketCode(code)
  const normalizedEmail = String(email ?? '').trim().toLowerCase()
  const errors: { code?: TicketLookupErrorCode; email?: TicketLookupErrorCode } = {}

  if (!normalizedCode) {
    errors.code = 'codeRequired'
  } else if (!TICKET_CODE_RE.test(normalizedCode)) {
    errors.code = 'codeInvalid'
  }

  if (!normalizedEmail) {
    errors.email = 'emailRequired'
  } else if (normalizedEmail.length > TICKET_LIMITS.emailMax) {
    errors.email = 'emailTooLong'
  } else if (!TICKET_EMAIL_RE.test(normalizedEmail)) {
    errors.email = 'emailInvalid'
  }

  return {
    normalizedCode,
    normalizedEmail,
    errors,
    isValid: Object.keys(errors).length === 0,
  }
}

export function validateSupportTicketCreate(
  input: {
    name: string
    email: string
    subject: string
    message: string
  },
  options?: {
    requireSubject?: boolean
    messageMin?: number
    messageMax?: number
  },
): {
  normalized: { name: string; email: string; subject: string; message: string }
  errors: Partial<Record<'name' | 'email' | 'subject' | 'message', TicketCreateErrorCode>>
  isValid: boolean
} {
  const requireSubject = options?.requireSubject ?? true
  const messageMin = options?.messageMin ?? TICKET_LIMITS.messageMin
  const messageMax = options?.messageMax ?? TICKET_LIMITS.messageMax

  const normalized = {
    name: String(input.name ?? '').trim(),
    email: String(input.email ?? '').trim().toLowerCase(),
    subject: String(input.subject ?? '').trim(),
    message: String(input.message ?? '').trim(),
  }
  const errors: Partial<Record<'name' | 'email' | 'subject' | 'message', TicketCreateErrorCode>> = {}

  if (!normalized.name) {
    errors.name = 'nameRequired'
  } else if (normalized.name.length < TICKET_LIMITS.nameMin) {
    errors.name = 'nameTooShort'
  } else if (normalized.name.length > TICKET_LIMITS.nameMax) {
    errors.name = 'nameTooLong'
  }

  if (!normalized.email) {
    errors.email = 'emailRequired'
  } else if (normalized.email.length > TICKET_LIMITS.emailMax) {
    errors.email = 'emailTooLong'
  } else if (!TICKET_EMAIL_RE.test(normalized.email)) {
    errors.email = 'emailInvalid'
  }

  if (requireSubject || normalized.subject.length > 0) {
    if (!normalized.subject) {
      errors.subject = 'subjectRequired'
    } else if (normalized.subject.length < TICKET_LIMITS.subjectMin) {
      errors.subject = 'subjectTooShort'
    } else if (normalized.subject.length > TICKET_LIMITS.subjectMax) {
      errors.subject = 'subjectTooLong'
    }
  }

  if (!normalized.message) {
    errors.message = 'messageRequired'
  } else if (normalized.message.length < messageMin) {
    errors.message = 'messageTooShort'
  } else if (normalized.message.length > messageMax) {
    errors.message = 'messageTooLong'
  }

  return {
    normalized,
    errors,
    isValid: Object.keys(errors).length === 0,
  }
}

export function validateTicketReply(
  raw: string,
  options?: { required?: boolean },
): {
  trimmed: string
  length: number
  error?: TicketReplyErrorCode
  isValid: boolean
} {
  const required = options?.required ?? true
  const trimmed = String(raw ?? '').trim()
  const length = trimmed.length

  if (!length) {
    return {
      trimmed,
      length,
      error: required ? 'replyRequired' : undefined,
      isValid: !required,
    }
  }

  if (length < TICKET_LIMITS.replyMin) {
    return { trimmed, length, error: 'replyTooShort', isValid: false }
  }

  if (length > TICKET_LIMITS.replyMax) {
    return { trimmed, length, error: 'replyTooLong', isValid: false }
  }

  return { trimmed, length, isValid: true }
}
