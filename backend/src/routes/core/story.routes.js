const express = require('express');
const router = express.Router();
const multer = require('multer');
const { validateMediaMagicBytes } = require('../../config/upload');
const { storyFileFilter } = require('../../utils/storyUploadFilter');

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: storyFileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024,
  },
});

const storyController = require('../../controllers/core/story.controller');
const { validateUploadFileAgainstModeration } = require('../../services/platformSettings.service');
const { createStoryRateLimit } = require('../../middleware/rateLimit.middleware');

async function storyModerationUploadMiddleware(req, res, next) {
  try {
    const mediaFile = req.files?.media?.[0];
    const musicFile = req.files?.music?.[0];

    if (mediaFile) {
      if (!validateMediaMagicBytes(mediaFile.buffer, mediaFile.mimetype)) {
        return res.status(422).json({
          success: false,
          message: 'Chỉ hỗ trợ tải lên ảnh hoặc video hợp lệ cho Story!',
        });
      }
      const isVideo = String(mediaFile.mimetype || '').startsWith('video/');
      const check = await validateUploadFileAgainstModeration(mediaFile, {
        enforceSizeLimit: true,
        ...(isVideo ? { maxSizeMBOverride: 50 } : {}),
      });
      if (!check.allowed) {
        return res.status(check.statusCode || 422).json({ success: false, message: check.message });
      }
    }

    if (musicFile) {
      if (!validateMediaMagicBytes(musicFile.buffer, musicFile.mimetype)) {
        return res.status(422).json({
          success: false,
          message: 'Chỉ hỗ trợ tải lên tệp âm thanh hợp lệ (MP3, M4A, OGG, WAV, WEBM)!',
        });
      }
      const check = await validateUploadFileAgainstModeration(musicFile, {
        enforceSizeLimit: true,
        maxSizeMBOverride: 10,
      });
      if (!check.allowed) {
        return res.status(check.statusCode || 422).json({ success: false, message: check.message });
      }
    }

    next();
  } catch (err) {
    next(err);
  }
}

router.post(
  '/',
  createStoryRateLimit,
  upload.fields([
    { name: 'media', maxCount: 1 },
    { name: 'music', maxCount: 1 },
  ]),
  storyModerationUploadMiddleware,
  storyController.createStory,
);
router.get('/', storyController.getActiveStories);
router.get('/close-friends', storyController.getCloseFriends);
router.post('/close-friends/toggle', storyController.toggleCloseFriend);

router.get('/archive', storyController.getStoryArchive);
router.get('/highlights', storyController.getHighlights);
router.post('/highlights', storyController.createHighlight);
router.get('/highlights/:id', storyController.getHighlightById);
router.patch('/highlights/:id', storyController.updateHighlight);
router.post('/highlights/:id/items', storyController.addStoryToHighlight);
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
