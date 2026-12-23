const express = require('express')
const {
  getAdminStats,
  getAdminAuditLogs,
} = require('../../controllers/system/admin.controller')
const {
  createAdminUser,
  deleteAdminUser,
  getAdminUserDetails,
  getAdminUsers,
  lockAdminUser,
  resetAdminUserTwoFactor,
  revokeAdminUserSession,
  revokeAllAdminUserSessions,
  unlockAdminUser,
  updateAdminUser,
  verifyAdminUserEmail,
} = require('../../controllers/system/adminUsers.controller')
const {
  getMessageReports,
  getUserReports,
  updateMessageReport,
  updateUserReport,
} = require('../../controllers/system/adminReports.controller')
const {
  getAdminSystemSettings,
  getModerationSettings,
  updateAdminSystemSettings,
  updateModerationSettings,
} = require('../../controllers/system/adminSettings.controller')
const {
  getAdminSupportTickets,
  updateAdminSupportTicket,
} = require('../../controllers/system/adminSupport.controller')
const {
  createAdminPromotion,
  deleteAdminPromotion,
  getAdminPromotions,
  getAdminSubscriptions,
  resetAdminSubscriptionPlan,
  toggleAdminPromotion,
  updateAdminPromotion,
  updateAdminSubscriptionPlan,
  updateAdminUserSubscription,
} = require('../../controllers/system/subscription.controller')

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
router.patch('/users/:id/verify-email', verifyAdminUserEmail)
router.post('/users/:id/reset-2fa', resetAdminUserTwoFactor)
router.delete('/users/:id', deleteAdminUser)
router.get('/support-tickets', getAdminSupportTickets)
router.patch('/support-tickets/:ticketCode', updateAdminSupportTicket)
router.get('/subscriptions', getAdminSubscriptions)
router.get('/subscriptions/promotions', getAdminPromotions)
router.post('/subscriptions/promotions', createAdminPromotion)
router.put('/subscriptions/promotions/:id', updateAdminPromotion)
router.patch('/subscriptions/promotions/:id/toggle', toggleAdminPromotion)
router.delete('/subscriptions/promotions/:id', deleteAdminPromotion)
router.put('/subscriptions/plans/:tier', updateAdminSubscriptionPlan)
router.post('/subscriptions/plans/:tier/reset', resetAdminSubscriptionPlan)
router.patch('/users/:id/subscription', updateAdminUserSubscription)

module.exports = router
