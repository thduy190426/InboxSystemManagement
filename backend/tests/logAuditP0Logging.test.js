const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const { EventEmitter } = require('node:events')

function loadLogger(env) {
  const entries = []
  const logger = Object.fromEntries(['debug', 'info', 'warn', 'error'].map((level) => [
    level, (label, data) => entries.push({ level, label, data }),
  ]))
  const module = { exports: {} }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/middleware/requestLogger.middleware.js'), 'utf8'), {
    module, exports: module.exports, Buffer,
    process: { env, hrtime: process.hrtime },
    require(name) {
      assert.equal(name, '../utils/logger')
      return logger
    },
  })
  return { ...module.exports, entries }
}

describe('P0 request metadata allowlist', () => {
  for (const env of [
    { NODE_ENV: 'production' },
    { NODE_ENV: 'development', DEBUG: 'true', LOG_LEVEL: 'debug' },
  ]) {
    for (const statusCode of [200, 422, 500]) {
      it(`does not inspect sensitive payloads or URLs (${env.NODE_ENV}, ${statusCode})`, () => {
        const { logRequest, entries } = loadLogger(env)
        const request = { method: 'POST' }
        for (const key of ['originalUrl', 'url', 'path', 'headers', 'query', 'body', 'user', 'ip']) {
          Object.defineProperty(request, key, { get() { throw new Error(`must not inspect ${key}`) } })
        }
        const response = new EventEmitter()
        response.statusCode = statusCode
        const json = () => response
        const send = () => response
        response.json = json
        response.send = send
        let nextCalls = 0
        logRequest(request, response, () => { nextCalls += 1 })
        response.emit('finish')
        assert.equal(nextCalls, 1)
        assert.equal(response.json, json, 'must not intercept response content')
        assert.equal(response.send, send)
        assert.match(request.requestId, /^[a-z0-9-]+$/)
        assert.equal(entries.length, 2)
        assert.deepEqual(Object.keys(entries[0].data).sort(), ['method', 'requestId'])
        const completed = entries[1]
        assert.deepEqual(Object.keys(completed.data).sort(), ['durationMs', 'method', 'requestId', 'statusCode'])
        assert.equal(completed.data.requestId, request.requestId)
        assert.equal(completed.data.statusCode, statusCode)
        assert.equal(completed.data.method, 'POST')
        assert.ok(Number.isFinite(completed.data.durationMs) && completed.data.durationMs >= 0)
        assert.equal(completed.level, statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info')
      })
    }
  }

  it('replaces unknown method text rather than logging untrusted text', () => {
    const { logRequest, entries } = loadLogger({ DEBUG: 'true' })
    const response = new EventEmitter()
    response.statusCode = 404
    logRequest({ method: 'synthetic-private-method' }, response, () => {})
    response.emit('finish')
    assert.equal(entries[0].data.method, 'OTHER')
    assert.equal(entries[1].data.method, 'OTHER')
  })
})
