const express = require('express');
const router = express.Router();
const noteController = require('../../controllers/core/note.controller');

router.get('/', noteController.getActiveNotes);
router.post('/', noteController.upsertNote);
router.delete('/mine', noteController.deleteMyNote);
router.post('/:id/reply', noteController.replyToNote);

module.exports = router;
