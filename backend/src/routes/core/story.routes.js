const express = require('express');
const router = express.Router();
const { storyMediaUpload, storyModerationUploadMiddleware } = require('../../middleware/upload.middleware');
const storyController = require('../../controllers/core/story.controller');
const storyInteractionController = require('../../controllers/core/storyInteraction.controller');
const storyHighlightController = require('../../controllers/core/storyHighlight.controller');
const { createStoryRateLimit } = require('../../middleware/rateLimit.middleware');

router.post(
  '/',
  createStoryRateLimit,
  storyMediaUpload.fields([
    { name: 'media', maxCount: 1 },
    { name: 'music', maxCount: 1 },
  ]),
  storyModerationUploadMiddleware,
  storyController.createStory,
);
router.get('/', storyController.getActiveStories);
router.get('/close-friends', storyInteractionController.getCloseFriends);
router.post('/close-friends/toggle', storyInteractionController.toggleCloseFriend);

router.get('/archive', storyHighlightController.getStoryArchive);
router.get('/highlights', storyHighlightController.getHighlights);
router.post('/highlights', storyHighlightController.createHighlight);
router.get('/highlights/:id', storyHighlightController.getHighlightById);
router.patch('/highlights/:id', storyHighlightController.updateHighlight);
router.post('/highlights/:id/items', storyHighlightController.addStoryToHighlight);
router.delete('/highlights/:id', storyHighlightController.deleteHighlight);

router.post('/:id/poll-vote', storyInteractionController.votePoll);
router.get('/:id/poll-stats', storyInteractionController.getPollStats);
router.post('/:id/slider-vote', storyInteractionController.voteSlider);
router.get('/:id/slider-stats', storyInteractionController.getSliderStats);

router.post('/:id/view', storyInteractionController.recordView);
router.post('/:id/react', storyInteractionController.reactToStory);
router.post('/:id/reply', storyInteractionController.replyToStory);
router.get('/:id/viewers', storyInteractionController.getStoryViewers);
router.delete('/:id', storyController.deleteStory);

module.exports = router;
