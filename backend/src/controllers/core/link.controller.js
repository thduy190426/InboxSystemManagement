const logger = require('../../utils/logger');
const { getSystemSettings } = require('../../services/platformSettings.service');
const {
  assertSafeExternalUrl,
  isPrivateOrReservedIp,
  normalizeCacheKey,
  resolveLinkPreview,
  sanitizeExternalAssetUrl,
  sanitizePreviewPayload,
} = require('../../services/linkPreview.service');

async function getLinkPreview(req, res) {
  try {
    const sysSettings = await getSystemSettings();
    if (!sysSettings.linkPreviewEnabled) {
      return res.json({ success: true, data: null });
    }

    const { url } = req.query;

    if (!url || typeof url !== 'string') {
      return res.status(400).json({ success: false, message: 'Liên kết không hợp lệ!' });
    }

    let resolvedTarget;
    try {
      resolvedTarget = await assertSafeExternalUrl(url.trim());
    } catch {
      return res.status(400).json({ success: false, message: 'URL không hợp lệ hoặc không được phép!' });
    }

    const data = await resolveLinkPreview(resolvedTarget);
    return res.json({ success: true, data });
  } catch (error) {
    logger.debug('Link preview error:', error.message);
    return res.json({ success: true, data: null });
  }
}

module.exports = {
  getLinkPreview,
  isPrivateOrReservedIp,
  assertSafeExternalUrl,
  normalizeCacheKey,
  sanitizeExternalAssetUrl,
  sanitizePreviewPayload,
};
