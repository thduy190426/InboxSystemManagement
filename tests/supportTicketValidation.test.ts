import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  normalizeTicketCode,
  validateSupportTicketCreate,
  validateTicketLookup,
  validateTicketReply,
} from '../src/utils/supportTicketValidation.ts'

test('normalizeTicketCode uppercases and strips whitespace', () => {
  assert.equal(normalizeTicketCode('  sup-mock 01  '), 'SUP-MOCK01')
  assert.equal(normalizeTicketCode('sup-a1b2c3'), 'SUP-A1B2C3')
})

test('validateTicketLookup validates code pattern and email', () => {
  const empty = validateTicketLookup('', '')
  assert.equal(empty.isValid, false)
  assert.equal(empty.errors.code, 'codeRequired')
  assert.equal(empty.errors.email, 'emailRequired')

  const bad = validateTicketLookup('ABC-12', 'not-an-email')
  assert.equal(bad.isValid, false)
  assert.equal(bad.errors.code, 'codeInvalid')
  assert.equal(bad.errors.email, 'emailInvalid')

  const valid = validateTicketLookup('sup-mock08', 'MinhKhoa.Guest@example.com')
  assert.equal(valid.isValid, true)
  assert.equal(valid.normalizedCode, 'SUP-MOCK08')
  assert.equal(valid.normalizedEmail, 'minhkhoa.guest@example.com')
})

test('validateSupportTicketCreate enforces field lengths matching backend', () => {
  const invalid = validateSupportTicketCreate({
    name: 'A',
    email: 'bad',
    subject: 'Hi',
    message: 'Too short',
  })
  assert.equal(invalid.isValid, false)
  assert.equal(invalid.errors.name, 'nameTooShort')
  assert.equal(invalid.errors.email, 'emailInvalid')
  assert.equal(invalid.errors.subject, 'subjectTooShort')
  assert.equal(invalid.errors.message, 'messageTooShort')

  const valid = validateSupportTicketCreate({
    name: 'Nguyen Van A',
    email: 'user@example.com',
    subject: 'Khong dang nhap duoc',
    message: 'Toi bi mat ung dung xac thuc 2FA sau khi doi dien thoai.',
  })
  assert.equal(valid.isValid, true)

  const appealOk = validateSupportTicketCreate(
    {
      name: 'Nguyen Van A',
      email: 'user@example.com',
      subject: '',
      message: 'Toi bi khoa tai khoan nham sau khi dung VPN cong ty.',
    },
    { requireSubject: false, messageMin: 15, messageMax: 2000 },
  )
  assert.equal(appealOk.isValid, true)
})

test('validateTicketReply supports required and optional modes', () => {
  assert.equal(validateTicketReply('').error, 'replyRequired')
  assert.equal(validateTicketReply('', { required: false }).isValid, true)
  assert.equal(validateTicketReply('x', { required: false }).error, 'replyTooShort')
  assert.equal(validateTicketReply('x'.repeat(2001)).error, 'replyTooLong')
  assert.equal(validateTicketReply('Da xu ly').isValid, true)
})
