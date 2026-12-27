const express = require('express');
const router = express.Router();
const { storyMediaUpload, storyModerationUploadMiddleware } = require('../../middleware/upload.middleware');
const storyController = require('../../controllers/core/story.controller');
const storyInteractionController = require('../../controllers/core/storyInteraction.controller');
const storyHighlightController = require('../../controllers/core/storyHighlight.controller');
const contentReportsController = require('../../controllers/system/contentReports.controller');
const {
  commentRateLimit,
  contactMutationRateLimit,
  createStoryRateLimit,
  reactionRateLimit,
  storyViewRateLimit,
} = require('../../middleware/rateLimit.middleware');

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
router.post('/close-friends/toggle', contactMutationRateLimit, storyInteractionController.toggleCloseFriend);

router.get('/archive', storyHighlightController.getStoryArchive);
router.get('/highlights', storyHighlightController.getHighlights);
router.post('/highlights', contactMutationRateLimit, storyHighlightController.createHighlight);
router.get('/highlights/:id', storyHighlightController.getHighlightById);
router.patch('/highlights/:id', contactMutationRateLimit, storyHighlightController.updateHighlight);
router.post('/highlights/:id/items', contactMutationRateLimit, storyHighlightController.addStoryToHighlight);
router.delete('/highlights/:id', contactMutationRateLimit, storyHighlightController.deleteHighlight);

router.post('/:id/poll-vote', reactionRateLimit, storyInteractionController.votePoll);
router.get('/:id/poll-stats', storyInteractionController.getPollStats);
router.post('/:id/slider-vote', reactionRateLimit, storyInteractionController.voteSlider);
router.get('/:id/slider-stats', storyInteractionController.getSliderStats);

router.post('/:id/view', storyViewRateLimit, storyInteractionController.recordView);
router.post('/:id/react', reactionRateLimit, storyInteractionController.reactToStory);
router.post('/:id/reply', commentRateLimit, storyInteractionController.replyToStory);
router.post('/:id/report', contactMutationRateLimit, contentReportsController.reportStory);
router.get('/:id/viewers', storyInteractionController.getStoryViewers);
router.delete('/:id', contactMutationRateLimit, storyController.deleteStory);

module.exports = router;
