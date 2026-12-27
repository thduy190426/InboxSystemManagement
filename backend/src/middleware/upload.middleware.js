const multer = require('multer');
const { validateMediaMagicBytes } = require('../config/upload');
const { validateUploadFileAgainstModeration } = require('../services/platformSettings.service');
const { storyFileFilter } = require('../utils/storyUploadFilter');

const storyMediaUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: storyFileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024,
  },
});

const ALLOWED_POST_MIMES = new Set([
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

const postMediaUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const name = String(file.originalname || '').toLowerCase();
    const rawMime = String(file.mimetype || '').split(';')[0].trim().toLowerCase();
    const mime = rawMime === 'video/x-matroska' ? 'video/webm' : rawMime;
    const okExt = /\.(jpe?g|png|gif|webp|avif|mp4|webm|mov|m4v)$/i.test(name);
    if (!ALLOWED_POST_MIMES.has(mime) || !okExt) {
      const err = new Error('Chỉ hỗ trợ ảnh hoặc video hợp lệ cho bài viết!');
      err.statusCode = 422;
      return cb(err);
    }
    file.mimetype = mime;
    cb(null, true);
  },
  limits: { fileSize: 50 * 1024 * 1024, files: 10 },
});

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

module.exports = {
  postMediaUpload,
  storyMediaUpload,
  storyModerationUploadMiddleware,
};
