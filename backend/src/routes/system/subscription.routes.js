const express = require('express')
const { authenticate, optionalAuthenticate } = require('../../middleware/auth.middleware')
const { billingMutationRateLimit } = require('../../middleware/rateLimit.middleware')
const {
  validateRequest,
  subscriptionCheckoutSchema,
} = require('../../middleware/validate.middleware')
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
router.post('/checkout', authenticate, billingMutationRateLimit, validateRequest(subscriptionCheckoutSchema), checkout)
router.post('/cancel', authenticate, billingMutationRateLimit, cancelSubscription)
router.post('/resume', authenticate, billingMutationRateLimit, resumeSubscription)

module.exports = router
