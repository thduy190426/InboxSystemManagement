const express = require('express')
const {
  listNotifications,
  markAllNotificationsRead,
  markConversationNotificationsRead,
  markNotificationRead,
  deleteNotification,
  clearNotifications,
} = require('../../controllers/communications/notification.controller')
const {
  getMyMilestonePreferences,
  listUpcomingMilestones,
  updateMyMilestonePreferences,
} = require('../../controllers/communications/milestone.controller')

const router = express.Router()

router.get('/milestones/preferences', getMyMilestonePreferences)
router.put('/milestones/preferences', updateMyMilestonePreferences)
router.get('/milestones/upcoming', listUpcomingMilestones)

router.get('/', listNotifications)
router.post('/read-all', markAllNotificationsRead)
router.post('/:notificationId/read', markNotificationRead)
router.post('/conversations/:conversationId/read', markConversationNotificationsRead)
router.delete('/:notificationId', deleteNotification)
router.delete('/', clearNotifications)

module.exports = router
