const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')

const logger = require('../src/utils/logger')
const { logRequest } = require('../src/middleware/requestLogger.middleware')
const { errorHandler } = require('../src/middleware/error.middleware')

function withCapturedConsoleAndEnv(envOverrides, fn) {
  const prevEnv = {}
  for (const [k, v] of Object.entries(envOverrides)) {
    prevEnv[k] = process.env[k]
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  const captured = []
  const orig = {
    debug: console.debug,
    info: console.info,
    warn: console.warn,
    error: console.error,
  }
  for (const method of ['debug', 'info', 'warn', 'error']) {
    console[method] = (...args) => captured.push({ method, args })
  }
  return Promise.resolve()
    .then(() => fn(captured))
    .finally(() => {
      for (const method of ['debug', 'info', 'warn', 'error']) {
        console[method] = orig[method]
      }
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    })
}

describe('Production logger & observability middleware', () => {
  it('enforces LOG_LEVEL thresholds dynamically across all levels', async () => {
    await withCapturedConsoleAndEnv(
      { NODE_ENV: 'production', LOG_LEVEL: 'warn', LOG_FORMAT: 'json', DEBUG: 'false' },
      (captured) => {
        logger.debug('debug skipped')
        logger.info('info skipped')
        logger.warn('warn emitted', { statusCode: 429 })
        logger.error('error emitted', { errorCode: 'ECONNREFUSED' })
        assert.equal(captured.length, 2)
        const first = JSON.parse(captured[0].args[0])
        const second = JSON.parse(captured[1].args[0])
        assert.equal(first.level, 'warn')
        assert.equal(first.meta.statusCode, 429)
        assert.equal(second.level, 'error')
        assert.equal(second.meta.errorCode, 'ECONNREFUSED')
      },
    )

    await withCapturedConsoleAndEnv(
      { NODE_ENV: 'production', LOG_LEVEL: 'silent', DEBUG: 'true' },
      (captured) => {
        logger.error('suppressed')
        logger.warn('suppressed')
        assert.equal(captured.length, 0)
      },
    )

    await withCapturedConsoleAndEnv(
      { NODE_ENV: 'production', LOG_LEVEL: 'info', LOG_FORMAT: 'json', DEBUG: 'false' },
      (captured) => {
        logger.info('operational telemetry', {
          tokenCount: 3,
          hasPassword: true,
          passwordChanged: true,
          bypassCache: false,
          passwordHash: 'secret-hash',
          accessToken: 'secret-token',
        })
        assert.equal(captured.length, 1)
        const payload = JSON.parse(captured[0].args[0])
        assert.equal(payload.service, 'inbox-system-management-api')
        assert.equal(payload.meta.tokenCount, 3)
        assert.equal(payload.meta.hasPassword, true)
        assert.equal(payload.meta.passwordChanged, true)
        assert.equal(payload.meta.bypassCache, false)
        assert.equal(payload.meta.passwordHash, '[REDACTED]')
        assert.equal(payload.meta.accessToken, '[REDACTED]')
      },
    )
  })

  it('redacts sensitive keys, inline tokens/credentials/emails, handles circular objects & Errors without stack in prod', async () => {
    const circular = { safe: 'ok', apiKey: 'secret-value', nested: {} }
    circular.self = circular

    const rawErr = new Error(
      'Failed for alice.nguyen@example.com with Bearer secretJwt123 at https://admin:pw123@db.internal/x?token=xyz999',
    )
    rawErr.code = 'EAUTH'

    await withCapturedConsoleAndEnv(
      { NODE_ENV: 'production', LOG_LEVEL: 'info', LOG_FORMAT: 'json', DEBUG: 'false' },
      (captured) => {
        logger.error('mail failed', {
          circular,
          err: rawErr,
          jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature123',
        })
        assert.equal(captured.length, 1)
        const payload = JSON.parse(captured[0].args[0])
        assert.equal(payload.meta.circular.safe, 'ok')
        assert.equal(payload.meta.circular.apiKey, '[REDACTED]')
        assert.equal(payload.meta.circular.self, '[Circular]')
        assert.equal(payload.meta.jwt, '[REDACTED_JWT]')
        assert.equal(payload.meta.err.code, 'EAUTH')
        assert.equal(payload.meta.err.stack, undefined, 'stack must be omitted in non-debug production logs')
        assert.doesNotMatch(payload.meta.err.message, /alice\.nguyen@|secretJwt123|pw123|xyz999/)
        assert.match(payload.meta.err.message, /al\*\*\*@example\.com/)
      },
    )
  })

  it('propagates requestId via AsyncLocalStorage and sets X-Request-Id header', async () => {
    await withCapturedConsoleAndEnv(
      { NODE_ENV: 'production', LOG_LEVEL: 'info', LOG_FORMAT: 'json', DEBUG: 'false' },
      async (captured) => {
        const headers = {}
        const req = { method: 'GET' }
        const res = new EventEmitter()
        res.statusCode = 200
        res.setHeader = (k, v) => {
          headers[k] = v
        }

        await new Promise((resolve) => {
          logRequest(req, res, async () => {
            await Promise.resolve()
            logger.info('downstream async log')
            res.emit('finish')
            resolve()
          })
        })

        assert.ok(headers['X-Request-Id'])
        assert.equal(headers['X-Request-Id'], req.requestId)
        assert.equal(captured.length, 2)
        const downstream = JSON.parse(captured[0].args[0])
        const finished = JSON.parse(captured[1].args[0])
        assert.equal(downstream.requestId, req.requestId)
        assert.equal(finished.requestId, req.requestId)
      },
    )
  })

  it('logs sanitized errorCode/detail for 500s and returns requestId in production errorHandler', async () => {
    await withCapturedConsoleAndEnv(
      { NODE_ENV: 'production', LOG_LEVEL: 'error', LOG_FORMAT: 'json', DEBUG: 'false' },
      (captured) => {
        const req = { method: 'POST', requestId: 'req-prod-500' }
        let jsonBody = null
        let status = null
        const res = {
          headersSent: false,
          status(code) {
            status = code
            return this
          },
          json(body) {
            jsonBody = body
            return this
          },
        }
        const err = new Error('DB failure for user@example.com?token=abc')
        err.code = 'ETIMEDOUT'

        errorHandler(err, req, res, () => {})

        assert.equal(status, 500)
        assert.deepEqual(jsonBody, {
          message: 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau!',
          requestId: 'req-prod-500',
        })
        assert.equal(captured.length, 1)
        const logged = JSON.parse(captured[0].args[0])
        assert.equal(logged.meta.errorCode, 'ETIMEDOUT')
        assert.match(logged.meta.detail, /us\*\*\*@example\.com/)
        assert.doesNotMatch(logged.meta.detail, /token=abc/)
      },
    )
  })

  it('masks email addresses safely', () => {
    assert.equal(logger.maskEmail('a@example.com'), 'a***@example.com')
    assert.equal(logger.maskEmail('duy.tran@domain.vn'), 'du***@domain.vn')
    assert.equal(logger.maskEmail('invalid'), '[REDACTED_EMAIL]')
  })
})
