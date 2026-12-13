const {
  CATEGORY_PRESETS,
  MAX_LIMIT,
  MAX_QUERY_LENGTH,
  searchMusicTracks,
} = require('../../services/musicSearch.service');
const logger = require('../../utils/logger');

exports.searchMusic = async (req, res, next) => {
  try {
    const rawQuery = typeof req.query?.q === 'string' ? req.query.q : '';
    const trimmedQuery = rawQuery.trim();
    if (trimmedQuery.length > MAX_QUERY_LENGTH) {
      return res.status(422).json({
        success: false,
        code: 'MUSIC_QUERY_TOO_LONG',
        message: `Từ khóa tìm kiếm tối đa ${MAX_QUERY_LENGTH} ký tự!`,
      });
    }

    const rawCategory = typeof req.query?.category === 'string' ? req.query.category.trim().toLowerCase() : 'trending';
    if (rawCategory && !Object.prototype.hasOwnProperty.call(CATEGORY_PRESETS, rawCategory)) {
      return res.status(422).json({
        success: false,
        code: 'INVALID_MUSIC_CATEGORY',
        message: 'Danh mục âm nhạc không hợp lệ!',
      });
    }

    const requestedLimit = Number.parseInt(req.query?.limit, 10);
    const limit = Number.isFinite(requestedLimit)
      ? Math.max(1, Math.min(MAX_LIMIT, requestedLimit))
      : 18;

    const result = await searchMusicTracks({
      query: trimmedQuery,
      category: rawCategory || 'trending',
      limit,
    });

    return res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    if (error?.code === 'UPSTREAM_MUSIC_UNAVAILABLE') {
      return res.status(502).json({
        success: false,
        code: 'MUSIC_UPSTREAM_UNAVAILABLE',
        message: 'Không thể kết nối kho nhạc trực tuyến lúc này. Vui lòng thử lại hoặc tải nhạc từ thiết bị!',
      });
    }
    logger.debug('[music.controller] Error in searchMusic:', error);
    return next(error);
  }
};
