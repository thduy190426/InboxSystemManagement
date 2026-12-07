const express = require('express')
const {
  createAdminUser,
  deleteAdminUser,
  getAdminStats,
  getAdminUsers,
  getAdminUserDetails,
  getAdminAuditLogs,
  getAdminSystemSettings,
  getMessageReports,
  getModerationSettings,
  getUserReports,
  lockAdminUser,
  revokeAdminUserSession,
  revokeAllAdminUserSessions,
  unlockAdminUser,
  updateAdminSystemSettings,
  updateMessageReport,
  updateModerationSettings,
  updateUserReport,
  updateAdminUser,
} = require('../../controllers/system/admin.controller')

const router = express.Router()

router.get('/stats', getAdminStats)
router.get('/message-reports', getMessageReports)
router.get('/user-reports', getUserReports)
router.get('/users', getAdminUsers)
router.get('/users/:id/details', getAdminUserDetails)
router.post('/users/:id/sessions/revoke-all', revokeAllAdminUserSessions)
router.post('/users/:id/sessions/:sessionId/revoke', revokeAdminUserSession)
router.get('/audit-logs', getAdminAuditLogs)
router.get('/moderation', getModerationSettings)
router.put('/moderation', updateModerationSettings)
router.get('/settings', getAdminSystemSettings)
router.put('/settings', updateAdminSystemSettings)
router.post('/users', createAdminUser)
router.put('/users/:id', updateAdminUser)
router.patch('/message-reports/:id', updateMessageReport)
router.patch('/user-reports/:id', updateUserReport)
router.patch('/users/:id/lock', lockAdminUser)
router.patch('/users/:id/unlock', unlockAdminUser)
router.delete('/users/:id', deleteAdminUser)

module.exports = router
