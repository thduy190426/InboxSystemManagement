const express = require('express')
const {
  getPushConfig,
  registerPushSubscription,
  unregisterPushSubscription,
} = require('../../controllers/communications/push.controller')
const { pushSubscriptionRateLimit } = require('../../middleware/rateLimit.middleware')

const router = express.Router()

router.get('/config', getPushConfig)
router.post('/subscriptions', pushSubscriptionRateLimit, registerPushSubscription)
router.delete('/subscriptions', pushSubscriptionRateLimit, unregisterPushSubscription)

module.exports = router
