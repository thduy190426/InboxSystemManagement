const logger = require('../utils/logger')
const { captureException } = require('../services/telemetry.service')

const LOGGED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])
const ERROR_CATEGORIES = new Set(['Error', 'TypeError', 'RangeError', 'MulterError'])

const SAFE_ERROR_CODE_PATTERN = /^[A-Z0-9_:-]{1,48}$/i

function errorMetadata(request, statusCode, error) {
  const safeCode =
    typeof error?.code === 'string' && SAFE_ERROR_CODE_PATTERN.test(error.code)
      ? error.code
      : undefined
  const sanitizedDetail =
    typeof logger.sanitizeError === 'function' ? logger.sanitizeError(error) : undefined

  return {
    requestId: request.requestId,
    method: LOGGED_METHODS.has(request.method) ? request.method : 'OTHER',
    statusCode,
    category: ERROR_CATEGORIES.has(error?.name) ? error.name : 'Error',
    ...(safeCode ? { errorCode: safeCode } : {}),
    ...(statusCode >= 500 && sanitizedDetail?.message ? { detail: sanitizedDetail.message } : {}),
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
  if (isServerError) {
    captureException(error, {
      requestId: request.requestId,
      route: request.route?.path ? `${request.baseUrl || ''}${request.route.path}` : undefined,
      method: request.method,
      statusCode,
    })
  }
  response.status(statusCode).json({
    message: isProd && isServerError
      ? 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau!'
      : error.message || 'Internal server error!',
    ...(isProd && isServerError && request.requestId ? { requestId: request.requestId } : {}),
    ...(isProd && isServerError ? {} : { details: error.details }),
  })
}

module.exports = { notFoundHandler, errorHandler }
