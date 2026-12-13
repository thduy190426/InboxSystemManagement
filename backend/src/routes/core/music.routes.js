const express = require('express');
const { searchMusic } = require('../../controllers/core/music.controller');
const { musicSearchRateLimit } = require('../../middleware/rateLimit.middleware');

const router = express.Router();

router.get('/search', musicSearchRateLimit, searchMusic);

module.exports = router;
