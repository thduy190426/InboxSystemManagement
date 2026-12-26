import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MESSAGE_REPORT_CUSTOM_MAX_LENGTH,
  MESSAGE_REPORT_CUSTOM_MIN_LENGTH,
  MESSAGE_REPORT_PRESET_DETAILS_MAX_LENGTH,
  formatMessageReportReason,
  formatUserReportReason,
  validateMessageReport,
} from '../src/utils/messageReportValidation.ts'

test('validateMessageReport: rejects missing or invalid reason codes', () => {
  const empty = validateMessageReport('', '')
  assert.equal(empty.isValid, false)
  assert.equal(empty.reasonError, 'required')

  const invalid = validateMessageReport('unknown_reason', '')
  assert.equal(invalid.isValid, false)
  assert.equal(invalid.reasonError, 'invalid')
})

test('validateMessageReport: validates preset reasons with optional details', () => {
  const presetOnly = validateMessageReport('spam', '')
  assert.equal(presetOnly.isValid, true)
  assert.equal(presetOnly.reasonError, null)
  assert.equal(presetOnly.customReasonError, null)

  const presetWithDetails = validateMessageReport('scam', '  Gửi link lừa đảo ngân hàng  ')
  assert.equal(presetWithDetails.isValid, true)
  assert.equal(presetWithDetails.normalizedCustomReason, 'Gửi link lừa đảo ngân hàng')

  const tooLongDetails = validateMessageReport(
    'harassment',
    'a'.repeat(MESSAGE_REPORT_PRESET_DETAILS_MAX_LENGTH + 1),
  )
  assert.equal(tooLongDetails.isValid, false)
  assert.equal(tooLongDetails.customReasonError, 'too_long')
})

test('validateMessageReport: enforces strict validation on custom other reason', () => {
  const emptyOther = validateMessageReport('other', '   ')
  assert.equal(emptyOther.isValid, false)
  assert.equal(emptyOther.customReasonError, 'required')

  const shortOther = validateMessageReport('other', 'a'.repeat(MESSAGE_REPORT_CUSTOM_MIN_LENGTH - 1))
  assert.equal(shortOther.isValid, false)
  assert.equal(shortOther.customReasonError, 'too_short')

  const punctuationOnly = validateMessageReport('other', '!!!!!!!!!!!!')
  assert.equal(punctuationOnly.isValid, false)
  assert.equal(punctuationOnly.customReasonError, 'invalid_chars')

  const tooLongOther = validateMessageReport('other', 'a'.repeat(MESSAGE_REPORT_CUSTOM_MAX_LENGTH + 1))
  assert.equal(tooLongOther.isValid, false)
  assert.equal(tooLongOther.customReasonError, 'too_long')

  const validOther = validateMessageReport('other', '  Nội dung  đe dọa   và lừa đảo  ')
  assert.equal(validOther.isValid, true)
  assert.equal(validOther.normalizedCustomReason, 'Nội dung đe dọa và lừa đảo')
})

test('formatMessageReportReason and formatUserReportReason localize stored labels and codes', () => {
  const dict: Record<string, string> = {
    'panels:reportMsgReasons.spam': 'Spam or unwanted advertising',
    'panels:reportMsgReasons.scam': 'Scam, phishing, or malicious links',
    'panels:reportMsgReasons.inappropriate': 'Sensitive, violent, or inappropriate content',
    'panels:reportMsgOtherPrefix': 'Other',
    'profile:reportReasons.harassment': 'Harassment or threats',
    'profile:reportReasons.impersonation': 'Impersonating someone else',
  }
  const t = (key: string, opts?: { ns?: string; defaultValue?: string }) => {
    const full = opts?.ns ? `${opts.ns}:${key}` : key
    return dict[full] ?? opts?.defaultValue ?? key
  }

  assert.equal(
    formatMessageReportReason('Spam hoặc quảng cáo rác', t),
    'Spam or unwanted advertising',
  )
  assert.equal(
    formatMessageReportReason('Nội dung nhạy cảm hoặc không phù hợp', t),
    'Sensitive, violent, or inappropriate content',
  )
  assert.equal(
    formatMessageReportReason('Lừa đảo hoặc liên kết độc hại — Link giả mạo ngân hàng', t),
    'Scam, phishing, or malicious links — Link giả mạo ngân hàng',
  )
  assert.equal(
    formatMessageReportReason('Khác: Nội dung xúc phạm nhiều lần', t),
    'Other: Nội dung xúc phạm nhiều lần',
  )
  assert.equal(formatMessageReportReason('Custom freeform reason', t), 'Custom freeform reason')
  assert.equal(formatMessageReportReason('', t), '')

  assert.equal(formatUserReportReason('harassment', t), 'Harassment or threats')
  assert.equal(formatUserReportReason('Giả mạo danh tính người khác', t), 'Impersonating someone else')
})
