const express = require('express')
const {
  getAdminStats,
  getAdminAuditLogs,
  sendAdminAnnouncement,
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
  exportMessageReportsCsv,
  exportUserReportsCsv,
  getMessageReports,
  getUserReports,
  updateMessageReport,
  updateUserReport,
} = require('../../controllers/system/adminReports.controller')
const {
  exportContentReportsCsv,
  getContentReports,
  updateContentReport,
} = require('../../controllers/system/contentReports.controller')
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
  createAdminCoupon,
  createAdminPromotion,
  deleteAdminCoupon,
  deleteAdminPromotion,
  getAdminCoupons,
  getAdminPromotions,
  getAdminSubscriptions,
  refundAdminTransaction,
  resetAdminSubscriptionPlan,
  toggleAdminCoupon,
  toggleAdminPromotion,
  updateAdminCoupon,
  updateAdminPromotion,
  updateAdminSubscriptionPlan,
  updateAdminUserSubscription,
} = require('../../controllers/system/subscription.controller')

const {
  adminBroadcastRateLimit,
  adminMutationRateLimit,
} = require('../../middleware/rateLimit.middleware')
const { requireOwner } = require('../../middleware/auth.middleware')
const {
  validateRequest,
  adminAnnouncementSchema,
} = require('../../middleware/validate.middleware')

const router = express.Router()

router.get('/stats', getAdminStats)
router.get('/message-reports/export', exportMessageReportsCsv)
router.get('/message-reports', getMessageReports)
router.get('/user-reports/export', exportUserReportsCsv)
router.get('/user-reports', getUserReports)
router.get('/content-reports/export', exportContentReportsCsv)
router.get('/content-reports', getContentReports)
router.patch('/content-reports/:id', adminMutationRateLimit, updateContentReport)
router.get('/users', getAdminUsers)
router.get('/users/:id/details', getAdminUserDetails)
router.post('/users/:id/sessions/revoke-all', adminMutationRateLimit, revokeAllAdminUserSessions)
router.post('/users/:id/sessions/:sessionId/revoke', adminMutationRateLimit, revokeAdminUserSession)
router.get('/audit-logs', getAdminAuditLogs)
router.post('/announcements', requireOwner, adminBroadcastRateLimit, validateRequest(adminAnnouncementSchema), sendAdminAnnouncement)
router.get('/moderation', getModerationSettings)
router.put('/moderation', adminMutationRateLimit, updateModerationSettings)
router.get('/settings', getAdminSystemSettings)
router.put('/settings', requireOwner, adminMutationRateLimit, updateAdminSystemSettings)
router.post('/users', adminMutationRateLimit, createAdminUser)
router.put('/users/:id', adminMutationRateLimit, updateAdminUser)
router.patch('/message-reports/:id', adminMutationRateLimit, updateMessageReport)
router.patch('/user-reports/:id', adminMutationRateLimit, updateUserReport)
router.patch('/users/:id/lock', adminMutationRateLimit, lockAdminUser)
router.patch('/users/:id/unlock', adminMutationRateLimit, unlockAdminUser)
router.patch('/users/:id/verify-email', adminMutationRateLimit, verifyAdminUserEmail)
router.post('/users/:id/reset-2fa', adminMutationRateLimit, resetAdminUserTwoFactor)
router.delete('/users/:id', adminMutationRateLimit, deleteAdminUser)
router.get('/support-tickets', getAdminSupportTickets)
router.patch('/support-tickets/:ticketCode', adminMutationRateLimit, updateAdminSupportTicket)
router.get('/subscriptions', getAdminSubscriptions)
router.get('/subscriptions/promotions', getAdminPromotions)
router.post('/subscriptions/promotions', requireOwner, adminMutationRateLimit, createAdminPromotion)
router.put('/subscriptions/promotions/:id', requireOwner, adminMutationRateLimit, updateAdminPromotion)
router.patch('/subscriptions/promotions/:id/toggle', requireOwner, adminMutationRateLimit, toggleAdminPromotion)
router.delete('/subscriptions/promotions/:id', requireOwner, adminMutationRateLimit, deleteAdminPromotion)
router.get('/subscriptions/coupons', getAdminCoupons)
router.post('/subscriptions/coupons', requireOwner, adminMutationRateLimit, createAdminCoupon)
router.put('/subscriptions/coupons/:id', requireOwner, adminMutationRateLimit, updateAdminCoupon)
router.patch('/subscriptions/coupons/:id/toggle', requireOwner, adminMutationRateLimit, toggleAdminCoupon)
router.delete('/subscriptions/coupons/:id', requireOwner, adminMutationRateLimit, deleteAdminCoupon)
router.post('/subscriptions/transactions/:transactionId/refund', requireOwner, adminMutationRateLimit, refundAdminTransaction)
router.put('/subscriptions/plans/:tier', requireOwner, adminMutationRateLimit, updateAdminSubscriptionPlan)
router.post('/subscriptions/plans/:tier/reset', requireOwner, adminMutationRateLimit, resetAdminSubscriptionPlan)
router.patch('/users/:id/subscription', requireOwner, adminMutationRateLimit, updateAdminUserSubscription)

module.exports = router
