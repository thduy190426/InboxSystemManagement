const logger = require('../utils/logger')
const SENSITIVE_KEY_PATTERN = /password|token|authorization|cookie|secret|otp|refresh|verification_?code|reset_?code|backup_?codes?|two_?factor/i
const MAX_LOG_STRING_LENGTH = 1200
const MAX_LOG_ARRAY_LENGTH = 20

const LOGGED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'CONNECT', 'TRACE'])
const SLOW_REQUEST_MS = Math.max(100, Number(process.env.SLOW_REQUEST_MS || 500))

function isSensitiveKey(key) {
  if (!key || typeof key !== 'string') return false
  if (key === 'statusCode' || key === 'status' || key === 'errorCode') {
    return false
  }
  return SENSITIVE_KEY_PATTERN.test(key)
}

function truncateString(value) {
  if (value.length <= MAX_LOG_STRING_LENGTH) {
    return value
  }

  return `${value.slice(0, MAX_LOG_STRING_LENGTH)}... [truncated ${value.length - MAX_LOG_STRING_LENGTH} chars]`
}

function sanitizeValue(value, key = '') {
  if (isSensitiveKey(key)) {
    return '[REDACTED]'
  }

  if (value === null || value === undefined) {
    return value
  }

  if (typeof value === 'string') {
    return truncateString(value)
  }

  if (typeof value !== 'object') {
    return value
  }

  if (Buffer.isBuffer(value)) {
    return `[Buffer ${value.length} bytes]`
  }

  if (Array.isArray(value)) {
    return value.slice(0, MAX_LOG_ARRAY_LENGTH).map((item) => sanitizeValue(item))
  }

  return Object.entries(value).reduce((result, [entryKey, entryValue]) => {
    result[entryKey] = sanitizeValue(entryValue, entryKey)
    return result
  }, {})
}

function logRequest(request, _response, next) {
  const startedAt = process.hrtime.bigint()
  const requestId =
    typeof logger.createRequestId === 'function'
      ? logger.createRequestId()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const method = LOGGED_METHODS.has(request.method) ? request.method : 'OTHER'

  request.requestId = requestId
  if (typeof _response.setHeader === 'function') {
    _response.setHeader('X-Request-Id', requestId)
  }

  // Never inspect payloads, URLs, headers or user records, even for debug/errors.
  logger.debug('[BE][REQUEST][START]', { requestId, method })

  _response.once('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000
    const statusCode = _response.statusCode
    const isError = statusCode >= 400
    const isSlow = durationMs >= SLOW_REQUEST_MS
    const level = statusCode >= 500 ? 'error' : statusCode >= 400 || isSlow ? 'warn' : 'info'
    const label = isError ? 'ERROR' : isSlow ? 'SLOW' : 'SUCCESS'

    const routeTemplate = request.route?.path
      ? `${request.baseUrl || ''}${request.route.path}`
      : undefined
    const logData = {
      requestId,
      method,
      ...(routeTemplate ? { route: routeTemplate } : {}),
      statusCode,
      durationMs: Number(durationMs.toFixed(2)),
      ...(isSlow ? { slow: true, thresholdMs: SLOW_REQUEST_MS } : {}),
    }

    logger[level](`[BE][REQUEST][${label}]`, logData)
  })

  if (typeof logger.withRequestContext === 'function') {
    return logger.withRequestContext({ requestId }, next)
  }

  return next()
}

module.exports = {
  logRequest,
  sanitizeValue,
  SLOW_REQUEST_MS,
}
