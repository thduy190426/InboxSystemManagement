const logger = require('../utils/logger')

const LOGGED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])
const ERROR_CATEGORIES = new Set(['Error', 'TypeError', 'RangeError', 'MulterError'])

function errorMetadata(request, statusCode, error) {
  return {
    requestId: request.requestId,
    method: LOGGED_METHODS.has(request.method) ? request.method : 'OTHER',
    statusCode,
    category: ERROR_CATEGORIES.has(error?.name) ? error.name : 'Error',
  }
}

function notFoundHandler(request, response) {
  logger.warn('[BE][ERROR][NOT_FOUND]', errorMetadata(request, 404))
  response.status(404).json({ message: 'Không tìm thấy tuyến đường được yêu cầu!' })
}

function errorHandler(error, request, response, _next) {
  if (response.headersSent) return _next(error)
  if (error.name === 'MulterError') {
    logger.error('[BE][ERROR][DETAIL]', errorMetadata(request, 422, error))
    return response.status(422).json({
      message: error.code === 'LIMIT_FILE_SIZE'
        ? 'File tải lên vượt quá dung lượng cho phép!'
        : 'Không thể xử lý file tải lên!',
    })
  }
  const statusCode = Number.isInteger(error.statusCode) && error.statusCode >= 400 && error.statusCode <= 599
    ? error.statusCode : 500
  // Error messages/stacks can contain driver SQL, form fields or signed URLs.
  logger.error('[BE][ERROR][DETAIL]', errorMetadata(request, statusCode, error))
  const isProd = process.env.NODE_ENV === 'production'
  const isServerError = statusCode >= 500
  response.status(statusCode).json({
    message: isProd && isServerError
      ? 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau!'
      : error.message || 'Internal server error!',
    ...(isProd && isServerError ? {} : { details: error.details }),
  })
}

module.exports = { notFoundHandler, errorHandler }
