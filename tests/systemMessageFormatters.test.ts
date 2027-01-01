import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import {
  translateSystemMessageText,
  classifySystemMessageVisual,
  isPinNoticeText,
} from '../src/utils/systemMessageFormatters.ts'

const require = createRequire(import.meta.url)
const viLocale = { panels: require('../src/locales/vi/panels.json') as Record<string, string> }
const enLocale = { panels: require('../src/locales/en/panels.json') as Record<string, string> }

function makeTranslator(dict: Record<string, string>) {
  return (key: string, options?: Record<string, unknown>) => {
    const template = dict[key] ?? (typeof options?.defaultValue === 'string' ? options.defaultValue : key)
    return template.replace(/\{\{(\w+)\}\}/g, (_match, token) =>
      options && options[token] !== undefined ? String(options[token]) : '',
    )
  }
}

describe('translateSystemMessageText with actor attribution', () => {
  const tVi = makeTranslator(viLocale.panels)
  const tEn = makeTranslator(enLocale.panels)

  it('includes actor name for group creation, role transitions, and member management', () => {
    assert.equal(
      translateSystemMessageText('Đã tạo nhóm Test!', tVi, 'Quản Trị Viên Test'),
      'Quản Trị Viên Test đã tạo nhóm Test',
    )
    assert.equal(
      translateSystemMessageText('Đã tạo nhóm Test!', tEn, 'Quản Trị Viên Test'),
      'Quản Trị Viên Test created group Test',
    )

    assert.equal(
      translateSystemMessageText('Trần Hoàng Duy đã được hạ xuống thành viên', tVi, 'Quản Trị Viên Test'),
      'Trần Hoàng Duy đã được Quản Trị Viên Test hạ xuống thành viên',
    )
    assert.equal(
      translateSystemMessageText('Trần Hoàng Duy đã được hạ xuống thành viên', tEn, 'Quản Trị Viên Test'),
      'Trần Hoàng Duy was demoted to Member by Quản Trị Viên Test',
    )

    assert.equal(
      translateSystemMessageText('Trần Hoàng Duy đã được bổ nhiệm làm Phó nhóm', tEn, 'Quản Trị Viên Test'),
      'Trần Hoàng Duy was appointed as Deputy by Quản Trị Viên Test',
    )
    assert.equal(
      translateSystemMessageText('An đã bị thu hồi quyền Phó nhóm', tEn, 'Admin User'),
      "An's Deputy role was revoked by Admin User",
    )
    assert.equal(
      translateSystemMessageText('An đã được nâng lên Admin', tEn, 'Owner User'),
      'An was promoted to Admin by Owner User',
    )
    assert.equal(
      translateSystemMessageText('An đã bị xóa khỏi nhóm!', tVi, 'Quản Trị Viên'),
      'An đã bị Quản Trị Viên xóa khỏi nhóm',
    )
    assert.equal(
      translateSystemMessageText('Đã đổi tên nhóm thành Nhóm Mới', tEn, 'Duy'),
      'Duy renamed the group to Nhóm Mới',
    )
    assert.equal(
      translateSystemMessageText('Đã cập nhật avatar nhóm', tVi, 'Duy'),
      'Duy đã cập nhật avatar nhóm',
    )
  })

  it('falls back gracefully without actor and avoids duplicate actor on self-join/leave', () => {
    assert.equal(translateSystemMessageText('Đã tạo nhóm Test!', tEn), 'Created group Test')
    assert.equal(
      translateSystemMessageText('Trần Hoàng Duy đã được hạ xuống thành viên', tEn, '   '),
      'Trần Hoàng Duy was demoted to Member',
    )
    assert.equal(
      translateSystemMessageText('An đã tham gia nhóm', tEn, 'An'),
      'An joined the group',
    )
    assert.equal(
      translateSystemMessageText('An đã tham gia nhóm', tEn, 'Duy'),
      'Duy added An to the group',
    )
    assert.equal(
      translateSystemMessageText('An đã rời nhóm!', tEn, 'An'),
      'An left the group',
    )
    assert.equal(
      translateSystemMessageText('Nhóm Test đã bị giải tán bởi Duy!', tEn, 'Duy'),
      'Nhóm Test was disbanded by Duy',
    )
  })
})

describe('classifySystemMessageVisual', () => {
  it('assigns semantic kinds and tones for group lifecycle and role events', () => {
    assert.deepEqual(classifySystemMessageVisual('Đã tạo nhóm Test!'), {
      kind: 'group-create',
      tone: 'accent',
    })
    assert.deepEqual(
      classifySystemMessageVisual('Quản Trị Viên Test created group Test!'),
      { kind: 'group-create', tone: 'accent' },
    )
    assert.deepEqual(
      classifySystemMessageVisual('Trần Hoàng Duy đã được bổ nhiệm làm Phó nhóm'),
      { kind: 'role-promote', tone: 'positive' },
    )
    assert.deepEqual(
      classifySystemMessageVisual('Trần Hoàng Duy was appointed as Deputy by Quản Trị Viên Test'),
      { kind: 'role-promote', tone: 'positive' },
    )
    assert.deepEqual(
      classifySystemMessageVisual('Trần Hoàng Duy was demoted to Member by Quản Trị Viên Test'),
      { kind: 'role-demote', tone: 'warning' },
    )
    assert.deepEqual(
      classifySystemMessageVisual("An's Deputy role was revoked by Admin User"),
      { kind: 'role-demote', tone: 'warning' },
    )
    assert.deepEqual(
      classifySystemMessageVisual('An đã bị xóa khỏi nhóm!'),
      { kind: 'member-remove', tone: 'danger' },
    )
    assert.deepEqual(
      classifySystemMessageVisual('Duy added An to the group'),
      { kind: 'member-add', tone: 'accent' },
    )
    assert.deepEqual(
      classifySystemMessageVisual('📌 Pinned a message'),
      { kind: 'pin', tone: 'accent' },
    )
    assert.deepEqual(
      classifySystemMessageVisual('Đã đổi tên nhóm thành Nhóm Mới'),
      { kind: 'edit', tone: 'neutral' },
    )
    assert.deepEqual(
      classifySystemMessageVisual('Trạng thái khác của hệ thống'),
      { kind: 'info', tone: 'neutral' },
    )
  })
})

describe('isPinNoticeText', () => {
  it('matches pin and unpin notice messages without matching ordinary prose', () => {
    assert.equal(isPinNoticeText('Pinned a message'), true)
    assert.equal(isPinNoticeText('Unpinned a message'), true)
    assert.equal(isPinNoticeText('You pinned a message'), true)
    assert.equal(isPinNoticeText('📌 Pinned a message'), true)
    assert.equal(isPinNoticeText('Đã ghim một tin nhắn'), true)
    assert.equal(isPinNoticeText('Đã bỏ ghim một tin nhắn'), true)
    assert.equal(isPinNoticeText('Minh Anh đã ghim một tin nhắn'), true)
    assert.equal(isPinNoticeText('Tôi mới thấy tính năng ghim một tin nhắn trong app'), false)
    assert.equal(isPinNoticeText('Bạn đã ghim một tin nhắn chưa?'), false)
    assert.equal(isPinNoticeText('Hello world'), false)
    assert.equal(isPinNoticeText(''), false)
  })
})
