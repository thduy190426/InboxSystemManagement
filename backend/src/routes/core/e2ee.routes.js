const express = require('express')
const e2eeController = require('../../controllers/core/e2ee.controller')
const { authenticate } = require('../../middleware/auth.middleware')
const {
  e2eeFetchKeysRateLimit,
  e2eeUploadKeysRateLimit,
} = require('../../middleware/rateLimit.middleware')

const router = express.Router()

router.use(authenticate)

router.get('/keys/count', e2eeFetchKeysRateLimit, e2eeController.getPreKeyCount)
router.post('/keys', e2eeUploadKeysRateLimit, e2eeController.uploadKeys)
router.post('/keys/prekeys', e2eeUploadKeysRateLimit, e2eeController.uploadOneTimePreKeys)
router.get('/keys/:userId', e2eeFetchKeysRateLimit, e2eeController.fetchKeys)

module.exports = router
