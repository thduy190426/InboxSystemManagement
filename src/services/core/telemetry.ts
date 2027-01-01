type TelemetryLevel = 'error' | 'warning' | 'info'
export type WebVitalName = 'LCP' | 'CLS' | 'INP' | 'TTFB'
export type WebVitalRating = 'good' | 'needs-improvement' | 'poor'
export type WebVitalMetric = {
  name: WebVitalName
  value: number
  rating: WebVitalRating
  route: string
  recordedAt: string
}

const MAX_EVENTS_PER_MINUTE = 10
let eventTimestamps: number[] = []
let globalHandlersInstalled = false
let webVitalsInstalled = false
const recordedWebVitals = new Map<WebVitalName, WebVitalMetric>()
const reportedWebVitals = new Set<WebVitalName>()

const WEB_VITAL_THRESHOLDS: Record<WebVitalName, [number, number]> = {
  LCP: [2500, 4000],
  CLS: [0.1, 0.25],
  INP: [200, 500],
  TTFB: [800, 1800],
}

function getEnvRecord(): Record<string, string | undefined> {
  const meta = import.meta as unknown as { env?: Record<string, string | undefined> }
  return meta?.env ?? {}
}

export function rateWebVital(name: WebVitalName, value: number): WebVitalRating {
  const [goodMax, poorMin] = WEB_VITAL_THRESHOLDS[name]
  if (value <= goodMax) return 'good'
  if (value <= poorMin) return 'needs-improvement'
  return 'poor'
}

export function recordWebVital(name: WebVitalName, rawValue: number, route?: string): WebVitalMetric | null {
  if (!Number.isFinite(rawValue) || rawValue < 0) return null
  const value = name === 'CLS' ? Number(rawValue.toFixed(4)) : Number(rawValue.toFixed(2))
  const metric: WebVitalMetric = {
    name,
    value,
    rating: rateWebVital(name, value),
    route: route || (typeof window !== 'undefined' ? window.location.pathname : '/'),
    recordedAt: new Date().toISOString(),
  }
  recordedWebVitals.set(name, metric)
  return metric
}

export function getRecordedWebVitals(): Partial<Record<WebVitalName, WebVitalMetric>> {
  return Object.fromEntries(recordedWebVitals.entries()) as Partial<Record<WebVitalName, WebVitalMetric>>
}

export function resetRecordedWebVitalsForTests() {
  recordedWebVitals.clear()
  reportedWebVitals.clear()
}

function flushWebVitals() {
  const env = getEnvRecord()
  const otlpEndpoint = String(env.VITE_TELEMETRY_ENDPOINT || '').trim()
  if (!otlpEndpoint || recordedWebVitals.size === 0) return

  const pending: WebVitalMetric[] = []
  for (const [name, metric] of recordedWebVitals.entries()) {
    if (reportedWebVitals.has(name)) continue
    reportedWebVitals.add(name)
    pending.push(metric)
  }
  if (pending.length === 0 || !canSendTelemetryEvent()) return

  const payload = JSON.stringify({
    service: 'tduyy-web',
    type: 'web-vitals',
    metrics: pending,
    timestamp: new Date().toISOString(),
  })

  if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      const blob = new Blob([payload], { type: 'application/json' })
      if (navigator.sendBeacon(otlpEndpoint, blob)) return
    } catch {
      // Fall through to keepalive fetch
    }
  }

  void fetch(otlpEndpoint, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: payload,
  }).catch(() => undefined)
}

export function installWebVitalsTelemetry() {
  if (webVitalsInstalled || typeof window === 'undefined' || typeof performance === 'undefined') return
  webVitalsInstalled = true

  try {
    const navEntries = performance.getEntriesByType?.('navigation') as PerformanceNavigationTiming[] | undefined
    const nav = navEntries?.[0]
    if (nav && Number.isFinite(nav.responseStart) && nav.responseStart >= 0) {
      recordWebVital('TTFB', nav.responseStart)
    }
  } catch {
    // Ignore unsupported navigation timing
  }

  if (typeof PerformanceObserver === 'undefined') return

  try {
    const lcpObserver = new PerformanceObserver((list) => {
      const entries = list.getEntries()
      const last = entries[entries.length - 1]
      if (last) recordWebVital('LCP', last.startTime)
    })
    lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true })
  } catch {
    // Unsupported browser entry type
  }

  try {
    let clsValue = 0
    const clsObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { value?: number; hadRecentInput?: boolean }>) {
        if (!entry.hadRecentInput && typeof entry.value === 'number') {
          clsValue += entry.value
        }
      }
      recordWebVital('CLS', clsValue)
    })
    clsObserver.observe({ type: 'layout-shift', buffered: true })
  } catch {
    // Unsupported browser entry type
  }

  try {
    let maxInp = 0
    const inpObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { interactionId?: number; duration: number }>) {
        if (entry.interactionId && entry.duration > maxInp) {
          maxInp = entry.duration
          recordWebVital('INP', maxInp)
        }
      }
    })
    inpObserver.observe({ type: 'event', buffered: true, durationThreshold: 40 } as PerformanceObserverInit)
  } catch {
    // Unsupported browser entry type
  }

  const handleHide = () => {
    if (typeof document === 'undefined' || document.visibilityState === 'hidden') {
      flushWebVitals()
    }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleHide)
  }
  window.addEventListener('pagehide', flushWebVitals)
}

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
  const env = getEnvRecord()
  const sentryDsn = String(env.VITE_SENTRY_DSN || '').trim()
  const otlpEndpoint = String(env.VITE_TELEMETRY_ENDPOINT || '').trim()

  if (!sentryDsn && !otlpEndpoint) return
  if (!canSendTelemetryEvent()) return

  const routePath = typeof window !== 'undefined' ? window.location.pathname : '/'

  const dsnInfo = parseSentryDsn(sentryDsn)
  if (dsnInfo) {
    const payload = {
      timestamp: Math.floor(Date.now() / 1000),
      platform: 'javascript',
      level,
      environment: env.MODE || 'production',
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

  installWebVitalsTelemetry()
}
