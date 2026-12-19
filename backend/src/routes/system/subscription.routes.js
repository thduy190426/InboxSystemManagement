const express = require('express')
const { authenticate, optionalAuthenticate } = require('../../middleware/auth.middleware')
const {
  cancelSubscription,
  checkout,
  getMySubscription,
  listPlans,
  resumeSubscription,
} = require('../../controllers/system/subscription.controller')

const router = express.Router()

router.get('/plans', optionalAuthenticate, listPlans)
router.get('/me', authenticate, getMySubscription)
router.post('/checkout', authenticate, checkout)
router.post('/cancel', authenticate, cancelSubscription)
router.post('/resume', authenticate, resumeSubscription)

module.exports = router
