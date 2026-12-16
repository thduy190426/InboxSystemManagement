const { AsyncLocalStorage } = require('node:async_hooks')
const { randomBytes } = require('node:crypto')

const SENSITIVE_KEY_PATTERN = /password|passphrase|passwd|token|authorization|cookie|secret|otp|refresh|verification_?code|reset_?code|backup_?codes?|two_?factor|private_?key|api_?key|vapid|signature|credential/i
const NON_SECRET_METADATA_PATTERN = /(?:Count|Changed|Enabled|Required|Length|Age|Expired|At)$|^has[A-Z]|^bypass/i
const BEARER_OR_JWT_PATTERN = /(Bearer\s+)[A-Za-z0-9\-._~+/]+=*|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/gi
const URL_CREDENTIAL_PATTERN = /([a-z][a-z0-9+.-]*:\/\/)([^:@/\s]+):([^@/\s]+)@/gi
const SECRET_QUERY_PATTERN = /([?&](?:token|access_token|refresh_token|secret|key|apikey|api_key|code|otp|signature)=)([^&\s]+)/gi
const INLINE_EMAIL_PATTERN = /\b([A-Za-z0-9._%+-]{1,64})@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g

const MAX_LOG_STRING_LENGTH = 1000
const MAX_LOG_ARRAY_LENGTH = 20
const MAX_LOG_DEPTH = 5
const SERVICE_NAME = process.env.SERVICE_NAME || 'inbox-system-management-api'

const LOG_LEVEL_WEIGHTS = Object.freeze({
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
})

const logContextStorage = new AsyncLocalStorage()

function getRuntimeConfig() {
  const isProduction = process.env.NODE_ENV === 'production'
  const rawLevel = String(process.env.LOG_LEVEL || '').trim().toLowerCase()
  const debugFlag = process.env.DEBUG === 'true'
  const effectiveLevel = Object.hasOwn(LOG_LEVEL_WEIGHTS, rawLevel)
    ? rawLevel
    : debugFlag
      ? 'debug'
      : 'info'

  const rawFormat = String(process.env.LOG_FORMAT || '').trim().toLowerCase()
  const useJson = rawFormat === 'json' || (rawFormat !== 'pretty' && isProduction)

  return {
    isProduction,
    effectiveLevel,
    threshold: LOG_LEVEL_WEIGHTS[effectiveLevel] ?? LOG_LEVEL_WEIGHTS.info,
    isDebugEnabled: effectiveLevel === 'debug',
    useJson,
  }
}

function isSensitiveKey(key) {
  if (!key || typeof key !== 'string') return false
  if (key === 'statusCode' || key === 'status' || key === 'errorCode') {
    return false
  }
  if (NON_SECRET_METADATA_PATTERN.test(key)) {
    return false
  }
  return SENSITIVE_KEY_PATTERN.test(key)
}

function maskEmail(email) {
  if (typeof email !== 'string') return ''
  const trimmed = email.trim()
  const atIndex = trimmed.indexOf('@')
  if (atIndex <= 0) return '[REDACTED_EMAIL]'
  const local = trimmed.slice(0, atIndex)
  const domain = trimmed.slice(atIndex + 1)
  if (!domain) return '[REDACTED_EMAIL]'
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2)
  return `${visible}***@${domain}`
}

function redactString(value, { maskEmails = true } = {}) {
  let output = value
    .replace(BEARER_OR_JWT_PATTERN, (_full, bearerPrefix) => (bearerPrefix ? `${bearerPrefix}[REDACTED]` : '[REDACTED_JWT]'))
    .replace(URL_CREDENTIAL_PATTERN, '$1[REDACTED]:[REDACTED]@')
    .replace(SECRET_QUERY_PATTERN, '$1[REDACTED]')

  if (maskEmails) {
    output = output.replace(INLINE_EMAIL_PATTERN, (match) => maskEmail(match))
  }
  return output
}

function truncateString(value) {
  if (typeof value !== 'string') return value
  if (value.length <= MAX_LOG_STRING_LENGTH) return value
  return `${value.slice(0, MAX_LOG_STRING_LENGTH)}... [truncated ${value.length - MAX_LOG_STRING_LENGTH} chars]`
}

function sanitizeError(error, options = {}) {
  if (!error || typeof error !== 'object') {
    return { message: sanitizeLogValue(error, '', options) }
  }
  const cfg = getRuntimeConfig()
  const includeStack = options.includeStack !== undefined
    ? Boolean(options.includeStack)
    : (!cfg.isProduction || cfg.isDebugEnabled)

  const sanitized = {
    name: typeof error.name === 'string' ? error.name : 'Error',
    message: truncateString(redactString(String(error.message || 'Unknown error'))),
  }
  if (typeof error.code === 'string' && error.code) {
    sanitized.code = error.code.slice(0, 64)
  }
  if (Number.isInteger(error.statusCode)) {
    sanitized.statusCode = error.statusCode
  } else if (Number.isInteger(error.status)) {
    sanitized.statusCode = error.status
  }
  if (includeStack && typeof error.stack === 'string' && error.stack) {
    sanitized.stack = truncateString(redactString(error.stack))
  }
  return sanitized
}

function sanitizeLogValue(value, key = '', options = {}, depth = 0, seen = new WeakSet()) {
  if (isSensitiveKey(key)) {
    return '[REDACTED]'
  }

  if (value === null || value === undefined) {
    return value
  }

  if (typeof value === 'string') {
    return truncateString(redactString(value))
  }

  if (typeof value !== 'object') {
    return value
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString()
  }

  if (Buffer.isBuffer(value)) {
    return `[Buffer ${value.length} bytes]`
  }

  if (value instanceof Error) {
    return sanitizeError(value, options)
  }

  if (seen.has(value)) {
    return '[Circular]'
  }
  if (depth >= MAX_LOG_DEPTH) {
    return '[MaxDepth]'
  }

  seen.add(value)
  try {
    if (Array.isArray(value)) {
      return value
        .slice(0, MAX_LOG_ARRAY_LENGTH)
        .map((item) => sanitizeLogValue(item, '', options, depth + 1, seen))
    }

    const result = {}
    for (const [entryKey, entryValue] of Object.entries(value)) {
      result[entryKey] = sanitizeLogValue(entryValue, entryKey, options, depth + 1, seen)
    }
    return result
  } finally {
    seen.delete(value)
  }
}

function createRequestId() {
  return `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
}

function withRequestContext(context, callback) {
  if (typeof callback !== 'function') return undefined
  const current = logContextStorage.getStore() || {}
  return logContextStorage.run({ ...current, ...context }, callback)
}

function getLogContext() {
  return logContextStorage.getStore() || null
}

function shouldLog(level) {
  const weight = LOG_LEVEL_WEIGHTS[level] ?? LOG_LEVEL_WEIGHTS.info
  return weight >= getRuntimeConfig().threshold
}

function writeFormattedLog(level, consoleMethod, message, metaOrError) {
  if (!shouldLog(level)) return

  const cfg = getRuntimeConfig()
  const ctx = getLogContext()
  const safeMessage = truncateString(redactString(String(message || '')))
  const isErrorObj = metaOrError instanceof Error

  if (cfg.useJson) {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      service: SERVICE_NAME,
      pid: process.pid,
      ...(ctx?.requestId ? { requestId: ctx.requestId } : {}),
      message: safeMessage,
    }
    if (isErrorObj) {
      entry.error = sanitizeError(metaOrError)
    } else if (metaOrError !== undefined) {
      entry.meta = sanitizeLogValue(metaOrError)
    }
    console[consoleMethod](JSON.stringify(entry))
    return
  }

  const tag = `[${level.toUpperCase()}]`
  const prefix = ctx?.requestId ? `${tag}[req:${ctx.requestId}] ${safeMessage}` : `${tag} ${safeMessage}`

  if (isErrorObj) {
    const errPayload = sanitizeError(metaOrError)
    if (errPayload.stack) {
      console[consoleMethod](`${prefix}: ${errPayload.message}`, errPayload.stack)
    } else {
      console[consoleMethod](`${prefix}: ${errPayload.message}`)
    }
  } else if (metaOrError !== undefined) {
    console[consoleMethod](prefix, sanitizeLogValue(metaOrError))
  } else {
    console[consoleMethod](prefix)
  }
}

const logger = {
  debug(message, meta) {
    writeFormattedLog('debug', 'debug', message, meta)
  },

  info(message, meta) {
    writeFormattedLog('info', 'info', message, meta)
  },

  warn(message, meta) {
    writeFormattedLog('warn', 'warn', message, meta)
  },

  error(message, errorOrMeta) {
    writeFormattedLog('error', 'error', message, errorOrMeta)
  },

  sanitize: sanitizeLogValue,
  sanitizeError,
  maskEmail,
  createRequestId,
  withRequestContext,
  getLogContext,
  isDebugEnabled() {
    return getRuntimeConfig().isDebugEnabled
  },
  getEffectiveConfig: getRuntimeConfig,
}

module.exports = logger
