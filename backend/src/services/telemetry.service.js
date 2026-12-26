const { randomUUID } = require('crypto')
const logger = require('../utils/logger')

function parseSentryDsn(rawDsn) {
  const dsn = String(rawDsn || '').trim()
  if (!dsn) return null
  try {
    const parsed = new URL(dsn)
    const publicKey = parsed.username
    const projectId = parsed.pathname.replace(/^\/+/, '').split('/')[0]
    if (!publicKey || !projectId) return null
    const basePath = parsed.pathname.replace(new RegExp(`/${projectId}/?$`), '')
    const endpoint = `${parsed.protocol}//${parsed.host}${basePath}/api/${projectId}/store/`
    return { endpoint, publicKey }
  } catch {
    return null
  }
}

async function sendToSentry(dsnInfo, payload) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 3000)
  if (timer.unref) timer.unref()
  try {
    await fetch(dsnInfo.endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=tduyy-api/1.0, sentry_key=${dsnInfo.publicKey}`,
      },
      body: JSON.stringify(payload),
    })
  } catch {
    // Non-fatal telemetry transport error
  } finally {
    clearTimeout(timer)
  }
}

async function sendToOtlp(otlpEndpoint, record) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 3000)
  if (timer.unref) timer.unref()
  try {
    await fetch(otlpEndpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resourceLogs: [
          {
            resource: {
              attributes: [
                { key: 'service.name', value: { stringValue: 'inbox-system-management-api' } },
                { key: 'deployment.environment', value: { stringValue: process.env.NODE_ENV || 'development' } },
              ],
            },
            scopeLogs: [
              {
                logRecords: [
                  {
                    timeUnixNano: String(Date.now() * 1_000_000),
                    severityText: String(record.level || 'ERROR').toUpperCase(),
                    body: { stringValue: String(record.message || 'Unhandled error') },
                    attributes: Object.entries(record.tags || {}).map(([key, val]) => ({
                      key,
                      value: { stringValue: String(val ?? '') },
                    })),
                  },
                ],
              },
            ],
          },
        ],
      }),
    })
  } catch {
    // Non-fatal telemetry transport error
  } finally {
    clearTimeout(timer)
  }
}

function captureException(error, context = {}, env = process.env) {
  const sanitized =
    typeof logger.sanitizeError === 'function'
      ? logger.sanitizeError(error)
      : { name: error?.name || 'Error', message: error?.message || String(error) }

  const dsnInfo = parseSentryDsn(env?.SENTRY_DSN)
  const otlpEndpoint = String(env?.OTEL_EXPORTER_OTLP_ENDPOINT || '').trim()

  if (!dsnInfo && !otlpEndpoint) {
    return { dispatched: false }
  }

  const eventId = randomUUID().replace(/-/g, '')
  const tags = {
    ...(context.requestId ? { requestId: String(context.requestId) } : {}),
    ...(context.route ? { route: String(context.route) } : {}),
    ...(context.method ? { method: String(context.method) } : {}),
    ...(context.statusCode ? { statusCode: String(context.statusCode) } : {}),
  }

  if (dsnInfo) {
    void sendToSentry(dsnInfo, {
      event_id: eventId,
      timestamp: Math.floor(Date.now() / 1000),
      platform: 'node',
      level: 'error',
      environment: env?.NODE_ENV || 'development',
      server_name: 'inbox-system-management-api',
      tags,
      exception: {
        values: [
          {
            type: sanitized?.name || 'Error',
            value: sanitized?.message || 'Unknown error',
          },
        ],
      },
    })
  }

  if (otlpEndpoint) {
    void sendToOtlp(otlpEndpoint, {
      level: 'ERROR',
      message: `${sanitized?.name || 'Error'}: ${sanitized?.message || 'Unknown error'}`,
      tags,
    })
  }

  return { dispatched: true, eventId }
}

module.exports = {
  captureException,
  parseSentryDsn,
}
