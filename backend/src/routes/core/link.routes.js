const express = require('express');
const { getLinkPreview } = require('../../controllers/core/link.controller');
const { linkPreviewRateLimit } = require('../../middleware/rateLimit.middleware');

const router = express.Router();

router.get('/', linkPreviewRateLimit, getLinkPreview);

module.exports = router;
