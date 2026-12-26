import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  formatAuditDetailsText,
  formatShortAuditId,
  getAuditDetailEntries,
  getAuditSummary,
  validateAdminAnnouncement,
} from '../src/utils/adminAuditSummary.ts'

const mockT = (_key: string, opts?: { defaultValue?: string; count?: number; first?: string }) => {
  let out = opts?.defaultValue || _key
  if (opts?.count !== undefined) out = out.replace('{{count}}', String(opts.count))
  if (opts?.first !== undefined) out = out.replace('{{first}}', String(opts.first))
  return out
}

describe('Admin audit log summary & field localization', () => {
  it('condenses multi-field moderation updates into a 1-line Vietnamese summary without raw camelCase', () => {
    const raw = JSON.stringify({
      changedFields: ['bannedWords', 'bannedWordAction', 'maxAttachmentSizeMB', 'blockedExtensions'],
    })
    const summary = getAuditSummary(raw, mockT)
    assert.equal(summary.primaryLabel, 'Đã cập nhật')
    assert.match(summary.primaryValue, /4 mục/)
    assert.match(summary.primaryValue, /Từ cấm/)
    assert.equal(summary.extraCount, 3)
    assert.equal(summary.entries.length, 4)
    assert.deepEqual(
      summary.entries.map((e) => e.value),
      ['Từ cấm', 'Cách xử lý từ cấm', 'Dung lượng tệp tối đa', 'Đuôi tệp bị chặn'],
    )
    assert.equal(
      formatAuditDetailsText(raw, mockT),
      'Đã cập nhật: Từ cấm, Cách xử lý từ cấm, Dung lượng tệp tối đa, Đuôi tệp bị chặn',
    )
  })

  it('truncates long UUIDs cleanly while preserving short IDs', () => {
    assert.equal(formatShortAuditId('58c5ffa0-5d8f-45ac-9f6a-c791d53da096'), '58c5ffa0…a096')
    assert.equal(formatShortAuditId('moderation'), 'moderation')
    assert.equal(formatShortAuditId(''), '—')
  })

  it('summarizes multi-entry ticket updates cleanly with extraCount for drawer disclosure', () => {
    const raw = JSON.stringify({
      ticketCode: 'SUP-AAA111',
      ticketStatus: 'resolved',
      hasAdminReply: true,
    })
    const entries = getAuditDetailEntries(raw, mockT)
    assert.equal(entries?.length, 3)
    const summary = getAuditSummary(raw, mockT)
    assert.equal(summary.primaryLabel, 'Mã phiếu')
    assert.equal(summary.primaryValue, 'SUP-AAA111')
    assert.equal(summary.extraCount, 2)
    assert.equal(summary.isExpandable, true)
  })

  it('validates broadcast announcement title/body length, meaningful characters, and non-duplication', () => {
    const empty = validateAdminAnnouncement('   ', '   ', mockT)
    assert.equal(empty.isValid, false)
    assert.ok(empty.titleError)
    assert.ok(empty.bodyError)

    const tooShort = validateAdminAnnouncement('Hi', 'Quá ngắn', mockT)
    assert.equal(tooShort.isValid, false)
    assert.match(tooShort.titleError, /3/)
    assert.match(tooShort.bodyError, /10/)

    const punctuationOnly = validateAdminAnnouncement('!!!', '..........', mockT)
    assert.equal(punctuationOnly.isValid, false)
    assert.ok(punctuationOnly.titleError)
    assert.ok(punctuationOnly.bodyError)

    const duplicate = validateAdminAnnouncement('Bảo trì hệ thống tối nay', 'Bảo trì hệ thống tối nay', mockT)
    assert.equal(duplicate.isValid, false)
    assert.equal(duplicate.titleError, '')
    assert.match(duplicate.bodyError, /chi tiết hơn/)

    const valid = validateAdminAnnouncement(
      '  Bảo trì định kỳ  ',
      '  Hệ thống sẽ bảo trì vào 23:00 tối nay trong 15 phút.  ',
      mockT,
    )
    assert.equal(valid.isValid, true)
    assert.equal(valid.titleError, '')
    assert.equal(valid.bodyError, '')
    assert.equal(valid.trimmedTitle, 'Bảo trì định kỳ')
  })
})
