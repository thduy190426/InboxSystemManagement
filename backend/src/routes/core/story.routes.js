const express = require('express');
const router = express.Router();
const multer = require('multer');

const ALLOWED_STORY_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const name = String(file.originalname || '').toLowerCase();
    const isMediaExt = /\.(jpe?g|png|gif|webp|avif|mp4|webm|mov|m4v)$/i.test(name);
    if (!ALLOWED_STORY_MIMES.has(file.mimetype) || !isMediaExt) {
      const err = new Error('Chỉ hỗ trợ tải lên ảnh hoặc video hợp lệ cho Story!');
      err.statusCode = 422;
      return cb(err);
    }
    cb(null, true);
  },
  limits: {
    fileSize: 50 * 1024 * 1024,
  },
});

const storyController = require('../../controllers/core/story.controller');
const { moderationUploadMiddleware } = require('../../config/upload');
const { createStoryRateLimit } = require('../../middleware/rateLimit.middleware');

router.post('/', createStoryRateLimit, upload.single('media'), moderationUploadMiddleware({ enforceSizeLimit: false }), storyController.createStory);
router.get('/', storyController.getActiveStories);
router.get('/close-friends', storyController.getCloseFriends);
router.post('/close-friends/toggle', storyController.toggleCloseFriend);

router.get('/archive', storyController.getStoryArchive);
router.get('/highlights', storyController.getHighlights);
router.post('/highlights', storyController.createHighlight);
router.get('/highlights/:id', storyController.getHighlightById);
router.delete('/highlights/:id', storyController.deleteHighlight);

router.post('/:id/poll-vote', storyController.votePoll);
router.get('/:id/poll-stats', storyController.getPollStats);
router.post('/:id/slider-vote', storyController.voteSlider);
router.get('/:id/slider-stats', storyController.getSliderStats);

router.post('/:id/view', storyController.recordView);
router.post('/:id/react', storyController.reactToStory);
router.post('/:id/reply', storyController.replyToStory);
router.get('/:id/viewers', storyController.getStoryViewers);
router.delete('/:id', storyController.deleteStory);

module.exports = router;
