const test = require('node:test')
const assert = require('node:assert/strict')
const { resolveVerifiedBadge, toPublicUser } = require('../src/utils/userDto')
const { toAdminUser } = require('../src/services/admin/adminFormatters.service')

test('resolveVerifiedBadge always returns true for admin and owner', () => {
  assert.equal(resolveVerifiedBadge(0, 'admin'), true)
  assert.equal(resolveVerifiedBadge(false, 'admin'), true)
  assert.equal(resolveVerifiedBadge(null, 'owner'), true)
  assert.equal(resolveVerifiedBadge(undefined, 'owner'), true)
})

test('resolveVerifiedBadge respects explicit flag for user and agent', () => {
  assert.equal(resolveVerifiedBadge(1, 'user'), true)
  assert.equal(resolveVerifiedBadge(true, 'agent'), true)
  assert.equal(resolveVerifiedBadge(0, 'user'), false)
  assert.equal(resolveVerifiedBadge(false, 'agent'), false)
  assert.equal(resolveVerifiedBadge(null, 'user'), false)
  assert.equal(resolveVerifiedBadge(undefined, 'user'), false)
})

test('toPublicUser exposes isVerifiedBadge correctly', () => {
  const baseRow = {
    public_id: 'usr-1',
    id: 10,
    full_name: 'Nguyen Van A',
    display_name: null,
    handle: 'vana',
    email: 'a@example.com',
    is_active: 1,
    presence: 'online',
    is_email_verified: 1,
    plan_tier: 'free',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }

  assert.equal(toPublicUser({ ...baseRow, role: 'user', is_verified_badge: 0 }).isVerifiedBadge, false)
  assert.equal(toPublicUser({ ...baseRow, role: 'user', is_verified_badge: 1 }).isVerifiedBadge, true)
  assert.equal(toPublicUser({ ...baseRow, role: 'admin', is_verified_badge: 0 }).isVerifiedBadge, true)
  assert.equal(toPublicUser({ ...baseRow, role: 'owner', is_verified_badge: 0 }).isVerifiedBadge, true)
})

test('toAdminUser exposes isVerifiedBadge correctly', () => {
  const baseRow = {
    public_id: 'usr-2',
    full_name: 'Tran Thi B',
    display_name: null,
    email: 'b@example.com',
    is_active: 1,
    presence: 'offline',
    plan_tier: 'free',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }

  assert.equal(toAdminUser({ ...baseRow, role: 'user', is_verified_badge: 0 }).isVerifiedBadge, false)
  assert.equal(toAdminUser({ ...baseRow, role: 'user', is_verified_badge: 1 }).isVerifiedBadge, true)
  assert.equal(toAdminUser({ ...baseRow, role: 'admin', is_verified_badge: 0 }).isVerifiedBadge, true)
  assert.equal(toAdminUser({ ...baseRow, role: 'owner', is_verified_badge: 0 }).isVerifiedBadge, true)
})
