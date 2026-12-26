type TelemetryLevel = 'error' | 'warning' | 'info'

const MAX_EVENTS_PER_MINUTE = 10
let eventTimestamps: number[] = []
let globalHandlersInstalled = false

function canSendTelemetryEvent(): boolean {
  const now = Date.now()
  eventTimestamps = eventTimestamps.filter((ts) => now - ts < 60_000)
  if (eventTimestamps.length >= MAX_EVENTS_PER_MINUTE) return false
  eventTimestamps.push(now)
  return true
}

function parseSentryDsn(rawDsn: string): { endpoint: string; publicKey: string } | null {
  const dsn = rawDsn.trim()
  if (!dsn) return null
  try {
    const parsed = new URL(dsn)
    const publicKey = parsed.username
    const projectId = parsed.pathname.replace(/^\/+/, '').split('/')[0]
    if (!publicKey || !projectId) return null
    const basePath = parsed.pathname.replace(new RegExp(`/${projectId}/?$`), '')
    return {
      endpoint: `${parsed.protocol}//${parsed.host}${basePath}/api/${projectId}/store/`,
      publicKey,
    }
  } catch {
    return null
  }
}

export function captureClientException(
  error: unknown,
  context: { section?: string; componentStack?: string; extra?: Record<string, string> } = {},
  level: TelemetryLevel = 'error',
) {
  const errObj = error instanceof Error ? error : new Error(typeof error === 'string' ? error : 'Unknown client error')
  const sentryDsn = String(import.meta.env.VITE_SENTRY_DSN || '').trim()
  const otlpEndpoint = String(import.meta.env.VITE_TELEMETRY_ENDPOINT || '').trim()

  if (!sentryDsn && !otlpEndpoint) return
  if (!canSendTelemetryEvent()) return

  const routePath = typeof window !== 'undefined' ? window.location.pathname : '/'

  const dsnInfo = parseSentryDsn(sentryDsn)
  if (dsnInfo) {
    const payload = {
      timestamp: Math.floor(Date.now() / 1000),
      platform: 'javascript',
      level,
      environment: import.meta.env.MODE || 'production',
      tags: {
        section: context.section || 'App',
        route: routePath,
        ...(context.extra || {}),
      },
      exception: {
        values: [
          {
            type: errObj.name || 'Error',
            value: String(errObj.message || 'Unknown client error').slice(0, 500),
          },
        ],
      },
    }
    void fetch(dsnInfo.endpoint, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=tduyy-web/1.0, sentry_key=${dsnInfo.publicKey}`,
      },
      body: JSON.stringify(payload),
    }).catch(() => undefined)
  }

  if (otlpEndpoint) {
    void fetch(otlpEndpoint, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service: 'tduyy-web',
        level,
        route: routePath,
        section: context.section || 'App',
        name: errObj.name || 'Error',
        message: String(errObj.message || 'Unknown client error').slice(0, 500),
        timestamp: new Date().toISOString(),
      }),
    }).catch(() => undefined)
  }
}

export function installGlobalClientTelemetry() {
  if (globalHandlersInstalled || typeof window === 'undefined') return
  globalHandlersInstalled = true

  window.addEventListener('error', (event) => {
    captureClientException(event.error || event.message, { section: 'window.onerror' })
  })

  window.addEventListener('unhandledrejection', (event) => {
    captureClientException(event.reason, { section: 'window.unhandledrejection' })
  })
}
