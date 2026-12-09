const { describe, it } = require('node:test')
const assert = require('node:assert/strict')

const {
  assertTargetUserAccess,
  canAccessPrivilegedUser,
  isPrivilegedAccountRole,
} = require('../src/utils/adminAccessPolicy')

describe('adminAccessPolicy', () => {
  it('identifies admin and owner as privileged account roles', () => {
    assert.equal(isPrivilegedAccountRole('admin'), true)
    assert.equal(isPrivilegedAccountRole('owner'), true)
    assert.equal(isPrivilegedAccountRole('user'), false)
    assert.equal(isPrivilegedAccountRole('agent'), false)
    assert.equal(isPrivilegedAccountRole(null), false)
  })

  it('blocks non-admin access to non-friend admin/owner accounts', () => {
    assert.equal(
      canAccessPrivilegedUser({
        viewerId: 10,
        viewerRole: 'user',
        targetId: 2,
        targetRole: 'admin',
        isAcceptedFriend: false,
      }),
      false,
    )
    assert.equal(
      canAccessPrivilegedUser({
        viewerId: 10,
        viewerRole: 'user',
        targetId: 1,
        targetRole: 'owner',
        isAcceptedFriend: false,
      }),
      false,
    )
  })

  it('allows accepted friends, privileged admins, self, and regular targets', () => {
    assert.equal(
      canAccessPrivilegedUser({
        viewerId: 10,
        viewerRole: 'user',
        targetId: 2,
        targetRole: 'admin',
        isAcceptedFriend: true,
      }),
      true,
    )
    assert.equal(
      canAccessPrivilegedUser({
        viewerId: 3,
        viewerRole: 'admin',
        targetId: 2,
        targetRole: 'owner',
        isAcceptedFriend: false,
      }),
      true,
    )
    assert.equal(
      canAccessPrivilegedUser({
        viewerId: 2,
        viewerRole: 'user',
        targetId: 2,
        targetRole: 'admin',
        isAcceptedFriend: false,
      }),
      true,
    )
    assert.equal(
      canAccessPrivilegedUser({
        viewerId: 10,
        viewerRole: 'user',
        targetId: 11,
        targetRole: 'user',
        isAcceptedFriend: false,
      }),
      true,
    )
  })

  it('assertTargetUserAccess returns 403 when non-friend user targets admin', async () => {
    const fakeDb = {
      execute: async () => [[]],
    }
    const denied = await assertTargetUserAccess(
      fakeDb,
      { id: 10, role: 'user' },
      { id: 2, role: 'admin' },
    )
    assert.equal(denied.allowed, false)
    assert.equal(denied.statusCode, 403)

    const fakeDbFriends = {
      execute: async () => [[{ 1: 1 }]],
    }
    const allowed = await assertTargetUserAccess(
      fakeDbFriends,
      { id: 10, role: 'user' },
      { id: 2, role: 'admin' },
    )
    assert.equal(allowed.allowed, true)
  })
})
