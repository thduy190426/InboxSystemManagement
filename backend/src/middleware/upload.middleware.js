const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const multer = require('multer');
const {
  cleanupTempUploadFiles,
  readUploadHeaderBytes,
  validateMediaMagicBytes,
} = require('../config/upload');
const { validateUploadFileAgainstModeration } = require('../services/platformSettings.service');
const { storyFileFilter } = require('../utils/storyUploadFilter');
const {
  buildUpgradeRequiredPayload,
  getEntitlements,
  resolveEffectiveTier,
} = require('../services/subscriptions/subscriptionPlans');

const TEMP_UPLOAD_DIR = path.join(os.tmpdir(), 'inbox-system-uploads');
fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true });

function createTempDiskStorage() {
  return multer.diskStorage({
    destination(_req, _file, cb) {
      fs.mkdir(TEMP_UPLOAD_DIR, { recursive: true }, (err) => cb(err, TEMP_UPLOAD_DIR));
    },
    filename(_req, _file, cb) {
      cb(null, `${Date.now()}-${crypto.randomUUID()}.upload`);
    },
  });
}

const storyMediaUpload = multer({
  storage: createTempDiskStorage(),
  fileFilter: storyFileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024,
    files: 2,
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
  storage: createTempDiskStorage(),
  fileFilter: (_req, file, cb) => {
    const name = String(file.originalname || '').toLowerCase();
    const rawMime = String(file.mimetype || '').split(';')[0].trim().toLowerCase();
    const mime = rawMime === 'video/x-matroska' ? 'video/webm' : rawMime;
    const okExt = /\.(jpe?g|png|gif|webp|avif|mp4|webm|mov|m4v)$/i.test(name);
    if (!ALLOWED_POST_MIMES.has(mime) || !okExt) {
      const err = new Error('Chỉ hỗ trợ ảnh hoặc video hợp lệ cho bài viết');
      err.statusCode = 422;
      return cb(err);
    }
    file.mimetype = mime;
    cb(null, true);
  },
  limits: { fileSize: 50 * 1024 * 1024, files: 10 },
});

async function storyModerationUploadMiddleware(req, res, next) {
  const mediaFile = req.files?.media?.[0];
  const musicFile = req.files?.music?.[0];
  const tempFiles = [mediaFile, musicFile].filter(Boolean);
  try {
    const currentTier = resolveEffectiveTier(req.user?.plan_tier, req.user?.role);
    const entitlements = getEntitlements(req.user?.plan_tier, req.user?.role);

    if (mediaFile) {
      const header = await readUploadHeaderBytes(mediaFile, 64);
      if (!validateMediaMagicBytes(header, mediaFile.mimetype)) {
        await cleanupTempUploadFiles(tempFiles);
        return res.status(422).json({
          success: false,
          message: 'Chỉ hỗ trợ tải lên ảnh hoặc video hợp lệ cho Story',
        });
      }
      const isVideo = String(mediaFile.mimetype || '').startsWith('video/');
      const maxMB = Math.min(isVideo ? 50 : 10, entitlements.maxAttachmentSizeMB);
      if (Number(mediaFile.size || 0) > maxMB * 1024 * 1024 && entitlements.maxAttachmentSizeMB < (isVideo ? 50 : 10)) {
        await cleanupTempUploadFiles(tempFiles);
        const requiredTier = currentTier === 'free' ? 'plus' : 'pro';
        return res.status(403).json(
          buildUpgradeRequiredPayload({
            feature: 'attachment_size',
            requiredTier,
            currentTier,
            limit: entitlements.maxAttachmentSizeMB,
            message: `Gói hiện tại hỗ trợ tải tệp tối đa ${entitlements.maxAttachmentSizeMB} MB.`,
          }),
        );
      }
      const check = await validateUploadFileAgainstModeration(mediaFile, {
        enforceSizeLimit: true,
        maxSizeMBOverride: maxMB,
      });
      if (!check.allowed) {
        await cleanupTempUploadFiles(tempFiles);
        return res.status(check.statusCode || 422).json({ success: false, message: check.message });
      }
    }

    if (musicFile) {
      if (Number(musicFile.size || 0) > 10 * 1024 * 1024) {
        await cleanupTempUploadFiles(tempFiles);
        return res.status(413).json({
          success: false,
          message: 'Tệp nhạc nền tối đa 10 MB',
        });
      }
      const musicHeader = await readUploadHeaderBytes(musicFile, 64);
      if (!validateMediaMagicBytes(musicHeader, musicFile.mimetype)) {
        await cleanupTempUploadFiles(tempFiles);
        return res.status(422).json({
          success: false,
          message: 'Chỉ hỗ trợ tải lên tệp âm thanh hợp lệ (MP3, M4A, OGG, WAV, WEBM)',
        });
      }
      const check = await validateUploadFileAgainstModeration(musicFile, {
        enforceSizeLimit: true,
        maxSizeMBOverride: 10,
      });
      if (!check.allowed) {
        await cleanupTempUploadFiles(tempFiles);
        return res.status(check.statusCode || 422).json({ success: false, message: check.message });
      }
    }

    next();
  } catch (err) {
    await cleanupTempUploadFiles(tempFiles);
    next(err);
  }
}

module.exports = {
  postMediaUpload,
  storyMediaUpload,
  storyModerationUploadMiddleware,
};
