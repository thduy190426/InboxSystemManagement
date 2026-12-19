const express = require('express')
const {
  globalSearch,
  searchResults,
  searchSuggestions,
} = require('../../controllers/core/search.controller')
const { searchRateLimit } = require('../../middleware/rateLimit.middleware')

const router = express.Router()

router.get('/', searchRateLimit, globalSearch)
router.get('/suggestions', searchRateLimit, searchSuggestions)
router.get('/results', searchRateLimit, searchResults)

module.exports = router
