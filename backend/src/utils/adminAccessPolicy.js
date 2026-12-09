const PRIVILEGED_ACCOUNT_ROLES = new Set(['admin', 'owner'])
const PRIVILEGED_ACCOUNT_ROLES_SQL = "'admin', 'owner'"
const ADMIN_ACCESS_DENIED_MESSAGE = 'Bạn không có quyền truy cập vào tài khoản quản trị viên này!'

function isPrivilegedAccountRole(role) {
  return PRIVILEGED_ACCOUNT_ROLES.has(String(role || '').toLowerCase())
}

function canAccessPrivilegedUser({ viewerId, viewerRole, targetId, targetRole, isAcceptedFriend }) {
  if (!isPrivilegedAccountRole(targetRole)) {
    return true
  }

  if (viewerId && targetId && Number(viewerId) === Number(targetId)) {
    return true
  }

  if (isPrivilegedAccountRole(viewerRole)) {
    return true
  }

  return Boolean(isAcceptedFriend)
}

async function areUsersAcceptedFriends(connectionOrPool, userAId, userBId) {
  if (!userAId || !userBId) {
    return false
  }
  if (Number(userAId) === Number(userBId)) {
    return true
  }

  const [rows] = await connectionOrPool.execute(
    `SELECT 1 FROM contacts
     WHERE owner_user_id = ?
       AND contact_user_id = ?
       AND status = 'accepted'
     LIMIT 1`,
    [Number(userAId), Number(userBId)],
  )
  return rows.length > 0
}

async function assertTargetUserAccess(connectionOrPool, viewerUser, targetUser, customMessage = ADMIN_ACCESS_DENIED_MESSAGE) {
  if (!targetUser || !isPrivilegedAccountRole(targetUser.role)) {
    return { allowed: true }
  }

  const viewerId = Number(viewerUser?.id || 0)
  const targetId = Number(targetUser.id || 0)

  if (viewerId > 0 && targetId > 0 && viewerId === targetId) {
    return { allowed: true }
  }

  if (isPrivilegedAccountRole(viewerUser?.role)) {
    return { allowed: true }
  }

  const isAcceptedFriend = await areUsersAcceptedFriends(connectionOrPool, viewerId, targetId)
  if (isAcceptedFriend) {
    return { allowed: true }
  }

  return {
    allowed: false,
    statusCode: 403,
    message: customMessage,
  }
}

module.exports = {
  ADMIN_ACCESS_DENIED_MESSAGE,
  PRIVILEGED_ACCOUNT_ROLES,
  PRIVILEGED_ACCOUNT_ROLES_SQL,
  areUsersAcceptedFriends,
  assertTargetUserAccess,
  canAccessPrivilegedUser,
  isPrivilegedAccountRole,
}
