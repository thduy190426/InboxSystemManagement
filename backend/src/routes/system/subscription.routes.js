const express = require('express')
const { authenticate, optionalAuthenticate } = require('../../middleware/auth.middleware')
const { billingMutationRateLimit, invoicePdfRateLimit } = require('../../middleware/rateLimit.middleware')
const {
  validateRequest,
  subscriptionCheckoutSchema,
  subscriptionQuoteSchema,
} = require('../../middleware/validate.middleware')
const {
  cancelSubscription,
  checkout,
  downloadTransactionInvoicePdf,
  getMySubscription,
  handlePaymentWebhook,
  listPaymentProviders,
  listPlans,
  openBillingPortal,
  quoteCheckout,
  requestTransactionRefund,
  resumeSubscription,
  schedulePlanChange,
  updateBillingProfile,
} = require('../../controllers/system/subscription.controller')

const router = express.Router()

router.get('/plans', optionalAuthenticate, listPlans)
router.get('/providers', optionalAuthenticate, listPaymentProviders)
router.get('/me', authenticate, getMySubscription)
router.put('/billing-profile', authenticate, billingMutationRateLimit, updateBillingProfile)
router.post('/schedule-change', authenticate, billingMutationRateLimit, schedulePlanChange)
router.post('/billing-portal', authenticate, billingMutationRateLimit, openBillingPortal)
router.post('/quote', authenticate, validateRequest(subscriptionQuoteSchema), quoteCheckout)
router.post('/checkout', authenticate, billingMutationRateLimit, validateRequest(subscriptionCheckoutSchema), checkout)
router.get('/transactions/:transactionId/invoice', authenticate, invoicePdfRateLimit, downloadTransactionInvoicePdf)
router.post('/transactions/:transactionId/refund-request', authenticate, billingMutationRateLimit, requestTransactionRefund)
router.post('/cancel', authenticate, billingMutationRateLimit, cancelSubscription)
router.post('/resume', authenticate, billingMutationRateLimit, resumeSubscription)
router.get('/webhooks/:provider', handlePaymentWebhook)
router.post('/webhooks/:provider', handlePaymentWebhook)

module.exports = router
