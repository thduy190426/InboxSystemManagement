const GROUP_ROLE_RANK = Object.freeze({
  owner: 4,
  admin: 3,
  moderator: 2,
  member: 1,
})

const ASSIGNABLE_GROUP_ROLES = new Set(['admin', 'moderator', 'member'])

function getGroupRoleRank(role) {
  return GROUP_ROLE_RANK[role] || 0
}

function canManageGroup(role) {
  return role === 'owner' || role === 'admin' || role === 'moderator'
}

function canManageMemberRole(actorRole, targetRole, nextRole) {
  if (!targetRole || targetRole === 'owner') {
    return false
  }

  if (nextRole !== undefined && !ASSIGNABLE_GROUP_ROLES.has(nextRole)) {
    return false
  }

  if (actorRole === 'owner') {
    return true
  }

  if (actorRole === 'admin') {
    const canManageTarget = targetRole === 'member' || targetRole === 'moderator'
    const canAssignNext = nextRole === undefined || nextRole === 'moderator' || nextRole === 'member'
    return canManageTarget && canAssignNext
  }

  return false
}

function canRemoveGroupMember(actorRole, targetRole, actorUserId, targetUserId) {
  if (actorUserId && targetUserId && String(actorUserId) === String(targetUserId)) {
    return false
  }

  if (!canManageGroup(actorRole) || !targetRole || targetRole === 'owner') {
    return false
  }

  return getGroupRoleRank(actorRole) > getGroupRoleRank(targetRole)
}

function buildRoleChangeSystemMessage(fullName, previousRole, nextRole) {
  if (nextRole === 'admin') {
    return `${fullName} đã được nâng lên Admin`
  }

  if (nextRole === 'moderator') {
    return `${fullName} đã được bổ nhiệm làm Phó nhóm`
  }

  if (previousRole === 'moderator') {
    return `${fullName} đã bị thu hồi quyền Phó nhóm`
  }

  return `${fullName} đã được hạ xuống thành viên`
}

module.exports = {
  ASSIGNABLE_GROUP_ROLES,
  GROUP_ROLE_RANK,
  buildRoleChangeSystemMessage,
  canManageGroup,
  canManageMemberRole,
  canRemoveGroupMember,
  getGroupRoleRank,
}
