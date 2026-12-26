const express = require('express');
const router = express.Router();
const noteController = require('../../controllers/core/note.controller');
const { noteWriteRateLimit, sendMessageRateLimit } = require('../../middleware/rateLimit.middleware');

router.get('/', noteController.getActiveNotes);
router.post('/', noteWriteRateLimit, noteController.upsertNote);
router.delete('/mine', noteWriteRateLimit, noteController.deleteMyNote);
router.post('/:id/reply', sendMessageRateLimit, noteController.replyToNote);

module.exports = router;
