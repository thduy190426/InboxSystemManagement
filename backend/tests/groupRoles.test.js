const { describe, it } = require('node:test')
const assert = require('node:assert/strict')

const {
  buildRoleChangeSystemMessage,
  canManageGroup,
  canManageMemberRole,
  canRemoveGroupMember,
} = require('../src/utils/groupRoles')

describe('groupRoles permission helpers', () => {
  it('recognizes owner, admin, and moderator (deputy) as group managers', () => {
    assert.equal(canManageGroup('owner'), true)
    assert.equal(canManageGroup('admin'), true)
    assert.equal(canManageGroup('moderator'), true)
    assert.equal(canManageGroup('member'), false)
    assert.equal(canManageGroup(undefined), false)
  })

  it('allows owner to assign admin, moderator, or member for non-owners', () => {
    assert.equal(canManageMemberRole('owner', 'member', 'moderator'), true)
    assert.equal(canManageMemberRole('owner', 'member', 'admin'), true)
    assert.equal(canManageMemberRole('owner', 'moderator', 'member'), true)
    assert.equal(canManageMemberRole('owner', 'admin', 'moderator'), true)
    assert.equal(canManageMemberRole('owner', 'owner', 'member'), false)
    assert.equal(canManageMemberRole('owner', 'member', 'owner'), false)
  })

  it('allows admin to appoint or revoke moderator (deputy) only', () => {
    assert.equal(canManageMemberRole('admin', 'member', 'moderator'), true)
    assert.equal(canManageMemberRole('admin', 'moderator', 'member'), true)
    assert.equal(canManageMemberRole('admin', 'member', 'admin'), false)
    assert.equal(canManageMemberRole('admin', 'admin', 'member'), false)
    assert.equal(canManageMemberRole('admin', 'owner', 'member'), false)
  })

  it('blocks moderator and member from assigning or revoking roles', () => {
    assert.equal(canManageMemberRole('moderator', 'member', 'moderator'), false)
    assert.equal(canManageMemberRole('moderator', 'moderator', 'member'), false)
    assert.equal(canManageMemberRole('member', 'member', 'moderator'), false)
  })

  it('enforces role rank hierarchy when removing members', () => {
    assert.equal(canRemoveGroupMember('owner', 'admin', 1, 2), true)
    assert.equal(canRemoveGroupMember('owner', 'moderator', 1, 2), true)
    assert.equal(canRemoveGroupMember('admin', 'moderator', 1, 2), true)
    assert.equal(canRemoveGroupMember('admin', 'member', 1, 2), true)
    assert.equal(canRemoveGroupMember('admin', 'admin', 1, 2), false)
    assert.equal(canRemoveGroupMember('moderator', 'member', 1, 2), true)
    assert.equal(canRemoveGroupMember('moderator', 'moderator', 1, 2), false)
    assert.equal(canRemoveGroupMember('moderator', 'admin', 1, 2), false)
    assert.equal(canRemoveGroupMember('owner', 'member', 1, 1), false)
  })

  it('builds localized Vietnamese system messages for role transitions', () => {
    assert.equal(
      buildRoleChangeSystemMessage('An', 'member', 'moderator'),
      'An đã được bổ nhiệm làm Phó nhóm',
    )
    assert.equal(
      buildRoleChangeSystemMessage('An', 'moderator', 'member'),
      'An đã bị thu hồi quyền Phó nhóm',
    )
    assert.equal(
      buildRoleChangeSystemMessage('An', 'member', 'admin'),
      'An đã được nâng lên Admin',
    )
    assert.equal(
      buildRoleChangeSystemMessage('An', 'admin', 'member'),
      'An đã được hạ xuống thành viên',
    )
  })
})
