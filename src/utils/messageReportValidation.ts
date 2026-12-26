export const MESSAGE_REPORT_REASON_CODES = [
  'spam',
  'harassment',
  'scam',
  'hate_speech',
  'inappropriate',
  'misinformation',
  'other',
] as const

export type MessageReportReasonCode = (typeof MESSAGE_REPORT_REASON_CODES)[number]

export type MessageReportPayload = {
  reasonCode: MessageReportReasonCode
  customReason?: string
}

export const MESSAGE_REPORT_CUSTOM_MIN_LENGTH = 10
export const MESSAGE_REPORT_CUSTOM_MAX_LENGTH = 200
export const MESSAGE_REPORT_PRESET_DETAILS_MAX_LENGTH = 180

const VALID_REASON_SET = new Set<string>(MESSAGE_REPORT_REASON_CODES)
const HAS_ALNUM_RE = /[\p{L}\p{N}]/u
const CONTROL_CHAR_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

export type MessageReportReasonErrorCode = 'required' | 'invalid' | null
export type MessageReportCustomErrorCode =
  | 'required'
  | 'too_short'
  | 'too_long'
  | 'invalid_chars'
  | null

export type MessageReportValidationResult = {
  isValid: boolean
  reasonError: MessageReportReasonErrorCode
  customReasonError: MessageReportCustomErrorCode
  normalizedCustomReason: string
}

export function normalizeMessageReportText(value: string): string {
  return String(value ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function validateMessageReport(
  reasonCode: string,
  rawCustomReason: string,
): MessageReportValidationResult {
  const trimmedCode = String(reasonCode ?? '').trim().toLowerCase()
  const normalizedCustomReason = normalizeMessageReportText(rawCustomReason)

  let reasonError: MessageReportReasonErrorCode = null
  if (!trimmedCode) {
    reasonError = 'required'
  } else if (!VALID_REASON_SET.has(trimmedCode)) {
    reasonError = 'invalid'
  }

  let customReasonError: MessageReportCustomErrorCode = null
  const hasControl = CONTROL_CHAR_RE.test(String(rawCustomReason ?? ''))

  if (trimmedCode === 'other') {
    if (!normalizedCustomReason) {
      customReasonError = 'required'
    } else if (hasControl || !HAS_ALNUM_RE.test(normalizedCustomReason)) {
      customReasonError = 'invalid_chars'
    } else if (normalizedCustomReason.length < MESSAGE_REPORT_CUSTOM_MIN_LENGTH) {
      customReasonError = 'too_short'
    } else if (normalizedCustomReason.length > MESSAGE_REPORT_CUSTOM_MAX_LENGTH) {
      customReasonError = 'too_long'
    }
  } else if (normalizedCustomReason.length > 0) {
    if (hasControl) {
      customReasonError = 'invalid_chars'
    } else if (normalizedCustomReason.length > MESSAGE_REPORT_PRESET_DETAILS_MAX_LENGTH) {
      customReasonError = 'too_long'
    }
  }

  return {
    isValid: reasonError === null && customReasonError === null,
    reasonError,
    customReasonError,
    normalizedCustomReason,
  }
}

type TranslateFn = (key: string, options?: { ns?: string; defaultValue?: string }) => string

const MESSAGE_REPORT_LABEL_TO_CODE: Record<string, MessageReportReasonCode> = {
  spam: 'spam',
  'spam hoặc quảng cáo rác': 'spam',
  'spam or unwanted advertising': 'spam',
  harassment: 'harassment',
  'quấy rối, bắt nạt hoặc đe dọa': 'harassment',
  'harassment, bullying, or threats': 'harassment',
  scam: 'scam',
  'lừa đảo hoặc liên kết độc hại': 'scam',
  'scam, phishing, or malicious links': 'scam',
  hate_speech: 'hate_speech',
  'ngôn từ thù ghét hoặc xúc phạm': 'hate_speech',
  'hate speech or abusive language': 'hate_speech',
  inappropriate: 'inappropriate',
  'nội dung nhạy cảm hoặc không phù hợp': 'inappropriate',
  'nội dung nhạy cảm, bạo lực hoặc không phù hợp': 'inappropriate',
  'sensitive, violent, or inappropriate content': 'inappropriate',
  misinformation: 'misinformation',
  'thông tin sai lệch hoặc giả mạo': 'misinformation',
  'misinformation or impersonation': 'misinformation',
  other: 'other',
  'lý do khác (tự nhập)': 'other',
  'other reason (custom)': 'other',
}

const MESSAGE_REPORT_DEFAULT_LABELS: Record<MessageReportReasonCode, string> = {
  spam: 'Spam hoặc quảng cáo rác',
  harassment: 'Quấy rối, bắt nạt hoặc đe dọa',
  scam: 'Lừa đảo hoặc liên kết độc hại',
  hate_speech: 'Ngôn từ thù ghét hoặc xúc phạm',
  inappropriate: 'Nội dung nhạy cảm, bạo lực hoặc không phù hợp',
  misinformation: 'Thông tin sai lệch hoặc giả mạo',
  other: 'Lý do khác (tự nhập)',
}

const USER_REPORT_LABEL_TO_CODE: Record<string, string> = {
  spam: 'spam',
  'nội dung rác hoặc tin nhắn quảng cáo (spam)': 'spam',
  'spam or unsolicited advertising': 'spam',
  harassment: 'harassment',
  'quấy rối hoặc đe dọa': 'harassment',
  'harassment or threats': 'harassment',
  impersonation: 'impersonation',
  'giả mạo danh tính người khác': 'impersonation',
  'impersonating someone else': 'impersonation',
  inappropriate: 'inappropriate',
  'nội dung không phù hợp hoặc nhạy cảm': 'inappropriate',
  'inappropriate or sensitive content': 'inappropriate',
  other: 'other',
  'lý do khác': 'other',
  'other reason': 'other',
}

const USER_REPORT_DEFAULT_LABELS: Record<string, string> = {
  spam: 'Nội dung rác hoặc tin nhắn quảng cáo (Spam)',
  harassment: 'Quấy rối hoặc đe dọa',
  impersonation: 'Giả mạo danh tính người khác',
  inappropriate: 'Nội dung không phù hợp hoặc nhạy cảm',
  other: 'Lý do khác',
}

const OTHER_PREFIX_RE = /^(?:khác|other|other reason \(custom\)|lý do khác(?: \(tự nhập\))?):\s*(.+)$/i

export function formatMessageReportReason(rawReason: string | null | undefined, t: TranslateFn): string {
  const trimmed = String(rawReason ?? '').trim()
  if (!trimmed) return ''

  const otherMatch = trimmed.match(OTHER_PREFIX_RE)
  if (otherMatch) {
    const prefix = t('reportMsgOtherPrefix', { ns: 'panels', defaultValue: 'Khác' })
    return `${prefix}: ${otherMatch[1].trim()}`
  }

  const sepIdx = trimmed.indexOf(' — ')
  if (sepIdx !== -1) {
    const head = trimmed.slice(0, sepIdx).trim()
    const details = trimmed.slice(sepIdx + 3).trim()
    const headCode = MESSAGE_REPORT_LABEL_TO_CODE[head.toLowerCase()]
    if (headCode) {
      const localizedHead = t(`reportMsgReasons.${headCode}`, {
        ns: 'panels',
        defaultValue: MESSAGE_REPORT_DEFAULT_LABELS[headCode],
      })
      return details ? `${localizedHead} — ${details}` : localizedHead
    }
  }

  const code = MESSAGE_REPORT_LABEL_TO_CODE[trimmed.toLowerCase()]
  if (code) {
    return t(`reportMsgReasons.${code}`, {
      ns: 'panels',
      defaultValue: MESSAGE_REPORT_DEFAULT_LABELS[code],
    })
  }

  return trimmed
}

export function formatUserReportReason(rawReason: string | null | undefined, t: TranslateFn): string {
  const trimmed = String(rawReason ?? '').trim()
  if (!trimmed) return ''

  const code = USER_REPORT_LABEL_TO_CODE[trimmed.toLowerCase()]
  if (code) {
    return t(`reportReasons.${code}`, {
      ns: 'profile',
      defaultValue: USER_REPORT_DEFAULT_LABELS[code],
    })
  }

  return trimmed
}
