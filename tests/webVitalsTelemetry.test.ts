import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  getRecordedWebVitals,
  rateWebVital,
  recordWebVital,
  resetRecordedWebVitalsForTests,
} from '../src/services/core/telemetry.ts'

describe('Core Web Vitals telemetry helpers', () => {
  it('classifies LCP, CLS, INP, and TTFB according to standard production thresholds', () => {
    assert.equal(rateWebVital('LCP', 1800), 'good')
    assert.equal(rateWebVital('LCP', 3200), 'needs-improvement')
    assert.equal(rateWebVital('LCP', 4500), 'poor')

    assert.equal(rateWebVital('CLS', 0.05), 'good')
    assert.equal(rateWebVital('CLS', 0.18), 'needs-improvement')
    assert.equal(rateWebVital('CLS', 0.35), 'poor')

    assert.equal(rateWebVital('INP', 120), 'good')
    assert.equal(rateWebVital('INP', 350), 'needs-improvement')
    assert.equal(rateWebVital('INP', 650), 'poor')

    assert.equal(rateWebVital('TTFB', 400), 'good')
    assert.equal(rateWebVital('TTFB', 1200), 'needs-improvement')
    assert.equal(rateWebVital('TTFB', 2100), 'poor')
  })

  it('records valid metrics and ignores invalid/negative readings', () => {
    resetRecordedWebVitalsForTests()
    assert.equal(recordWebVital('LCP', -10), null)
    assert.equal(recordWebVital('INP', Number.NaN), null)

    const lcp = recordWebVital('LCP', 1942.567, '/chat')
    const cls = recordWebVital('CLS', 0.04129, '/feed')
    assert.ok(lcp && cls)
    assert.equal(lcp.value, 1942.57)
    assert.equal(lcp.rating, 'good')
    assert.equal(lcp.route, '/chat')
    assert.equal(cls.value, 0.0413)

    const snapshot = getRecordedWebVitals()
    assert.equal(snapshot.LCP?.value, 1942.57)
    assert.equal(snapshot.CLS?.value, 0.0413)
  })
})
