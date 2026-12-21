import test from 'node:test'
import assert from 'node:assert/strict'
import {
  countActiveAdvancedFilters,
  DEFAULT_CONTACT_ADVANCED_FILTERS,
  filterAndSortContacts,
  hasAnyContactFilter,
  isContactVerified,
} from '../src/utils/contactFilters.ts'
import type { ContactUser } from '../src/types/chat.ts'

function makeUser(overrides: Partial<ContactUser>): ContactUser {
  return {
    id: overrides.id ?? '1',
    userId: overrides.userId ?? 1,
    fullName: overrides.fullName ?? 'Nguyen Van A',
    email: overrides.email ?? 'a@example.com',
    phone: overrides.phone ?? null,
    avatarUrl: overrides.avatarUrl ?? null,
    bio: overrides.bio ?? null,
    statusMessage: overrides.statusMessage ?? null,
    presence: overrides.presence ?? 'offline',
    friendshipStatus: overrides.friendshipStatus ?? 'accepted',
    requestDirection: overrides.requestDirection ?? null,
    contactId: overrides.contactId ?? 'c1',
    ...overrides,
  }
}

const SAMPLE_USERS: ContactUser[] = [
  makeUser({
    id: '1',
    userId: 1,
    fullName: 'Trần Hoàng Duy',
    gender: 'male',
    presence: 'online',
    isVerifiedBadge: true,
    mutualCount: 5,
    address: 'Đà Lạt, Lâm Đồng',
    lastSeenAt: '2026-12-21T07:00:00Z',
    contactCreatedAt: '2026-10-01T00:00:00Z',
  }),
  makeUser({
    id: '2',
    userId: 2,
    fullName: 'Nguyễn Minh Anh',
    gender: 'female',
    presence: 'away',
    isVerifiedBadge: false,
    mutualCount: 2,
    address: 'Quận 1, TP. Hồ Chí Minh',
    lastSeenAt: '2026-12-21T06:30:00Z',
    contactCreatedAt: '2026-12-15T00:00:00Z',
  }),
  makeUser({
    id: '3',
    userId: 3,
    fullName: 'Admin System',
    role: 'admin',
    gender: 'other',
    presence: 'offline',
    isVerifiedBadge: false,
    mutualCount: 0,
    address: 'Hà Nội',
    lastSeenAt: '2026-12-19T12:00:00Z',
    contactCreatedAt: '2026-09-01T00:00:00Z',
  }),
]

test('isContactVerified treats verified badge and admin role as verified', () => {
  assert.equal(isContactVerified({ isVerifiedBadge: true, role: 'user' }), true)
  assert.equal(isContactVerified({ isVerifiedBadge: false, role: 'admin' }), true)
  assert.equal(isContactVerified({ isVerifiedBadge: false, role: 'user' }), false)
})

test('countActiveAdvancedFilters and hasAnyContactFilter reflect active state', () => {
  assert.equal(countActiveAdvancedFilters(DEFAULT_CONTACT_ADVANCED_FILTERS), 0)
  assert.equal(hasAnyContactFilter('all', DEFAULT_CONTACT_ADVANCED_FILTERS, ''), false)

  const filters = {
    gender: 'female' as const,
    verifiedOnly: true,
    mutualOnly: false,
    location: '  da lat  ',
  }
  assert.equal(countActiveAdvancedFilters(filters), 3)
  assert.equal(hasAnyContactFilter('all', filters, ''), true)
  assert.equal(hasAnyContactFilter('offline', DEFAULT_CONTACT_ADVANCED_FILTERS, ''), true)
  assert.equal(hasAnyContactFilter('all', DEFAULT_CONTACT_ADVANCED_FILTERS, 'duy'), true)
})

test('filterAndSortContacts filters Vietnamese query and location accent-insensitively', () => {
  const byQuery = filterAndSortContacts(SAMPLE_USERS, { query: 'tran hoang duy' })
  assert.deepEqual(byQuery.map((u) => u.id), ['1'])

  const byLocation = filterAndSortContacts(SAMPLE_USERS, {
    advancedFilters: { ...DEFAULT_CONTACT_ADVANCED_FILTERS, location: 'da lat' },
  })
  assert.deepEqual(byLocation.map((u) => u.id), ['1'])
})

test('filterAndSortContacts filters by status, gender, verified, and mutual friends', () => {
  const offline = filterAndSortContacts(SAMPLE_USERS, { statusFilter: 'offline' })
  assert.deepEqual(offline.map((u) => u.id), ['3'])

  const verified = filterAndSortContacts(SAMPLE_USERS, {
    advancedFilters: { ...DEFAULT_CONTACT_ADVANCED_FILTERS, verifiedOnly: true },
  })
  assert.deepEqual(verified.map((u) => u.id), ['1', '3'])

  const femaleMutual = filterAndSortContacts(SAMPLE_USERS, {
    advancedFilters: { ...DEFAULT_CONTACT_ADVANCED_FILTERS, gender: 'female', mutualOnly: true },
  })
  assert.deepEqual(femaleMutual.map((u) => u.id), ['2'])
})

test('filterAndSortContacts supports recent_active, mutual_desc, newest, az, and za sorting', () => {
  assert.deepEqual(
    filterAndSortContacts(SAMPLE_USERS, { sortOrder: 'recent_active' }).map((u) => u.id),
    ['1', '2', '3'],
  )
  assert.deepEqual(
    filterAndSortContacts(SAMPLE_USERS, { sortOrder: 'mutual_desc' }).map((u) => u.id),
    ['1', '2', '3'],
  )
  assert.deepEqual(
    filterAndSortContacts(SAMPLE_USERS, { sortOrder: 'newest' }).map((u) => u.id),
    ['2', '1', '3'],
  )
  assert.deepEqual(
    filterAndSortContacts(SAMPLE_USERS, { sortOrder: 'az', sortLocale: 'vi' }).map((u) => u.id),
    ['3', '2', '1'],
  )
  assert.deepEqual(
    filterAndSortContacts(SAMPLE_USERS, { sortOrder: 'za', sortLocale: 'vi' }).map((u) => u.id),
    ['1', '2', '3'],
  )
})
