const test = require('node:test')
const assert = require('node:assert/strict')
const bcrypt = require('bcryptjs')

const { extractDeviceInfo, parseUserAgent } = require('../src/services/security/deviceFingerprint')
const { buildLocationKey, resolveTrustedGeo } = require('../src/services/security/geoIp.service')
const { recordLoginAttempt, pickHighestSeverity } = require('../src/services/security/loginAnomaly.service')
const { processSingleDelivery, buildLoginAlertCopy } = require('../src/services/security/loginAlertDelivery.service')
const { buildSecurityAlertEmailHtml } = require('../src/services/mailTemplates')
const {
  confirmLoginActivity,
  rejectLoginActivity,
  acknowledgeLoginActivity,
} = require('../src/controllers/core/loginSecurity.controller')

function makeRequest({ ip = '203.0.113.10', ua = 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0.0.0', headers = {}, body = {} } = {}) {
  const lowered = Object.fromEntries(Object.entries({ 'user-agent': ua, ...headers }).map(([k, v]) => [k.toLowerCase(), v]))
  return {
    ip,
    headers: lowered,
    body,
    get(name) {
      return lowered[String(name).toLowerCase()] || ''
    },
  }
}

function createFakeSecurityDb({ users = [], trustedDevices = [], knownLocations = [], events = [], deliveries = [], sessions = [], notifications = [], reauthChallenges = [] } = {}) {
  let nextEventId = events.length + 1
  let nextDeliveryId = deliveries.length + 1

  const db = {
    users,
    trustedDevices,
    knownLocations,
    events,
    deliveries,
    sessions,
    notifications,
    reauthChallenges,
    async execute(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim()

      if (q.startsWith('SELECT id, revoked_at FROM trusted_devices')) {
        const [userId, deviceKeyHash] = params
        const found = trustedDevices.find((d) => d.user_id === userId && d.device_key_hash === deviceKeyHash)
        return [found ? [{ id: found.id, revoked_at: found.revoked_at || null }] : []]
      }

      if (q.startsWith('SELECT id FROM trusted_devices WHERE user_id = ? AND device_key_hash = ?')) {
        const [userId, deviceKeyHash] = params
        const found = trustedDevices.find((d) => d.user_id === userId && d.device_key_hash === deviceKeyHash && !d.revoked_at)
        return [found ? [{ id: found.id }] : []]
      }

      if (q.startsWith('SELECT id FROM trusted_devices WHERE user_id = ? LIMIT 1')) {
        const [userId] = params
        const found = trustedDevices.find((d) => d.user_id === userId)
        return [found ? [{ id: found.id }] : []]
      }

      if (q.startsWith("SELECT resolution_status FROM login_activity_events WHERE user_id = ? AND device_key_hash = ? AND resolution_status IN ('confirmed', 'rejected')")) {
        const [userId, deviceKeyHash] = params
        const matching = events
          .filter((e) => e.user_id === userId && e.device_key_hash === deviceKeyHash && (e.resolution_status === 'confirmed' || e.resolution_status === 'rejected'))
          .sort((a, b) => b.id - a.id)
        return [matching[0] ? [{ resolution_status: matching[0].resolution_status }] : []]
      }

      if (q.startsWith("SELECT id FROM login_activity_events WHERE user_id = ? AND outcome = 'success' LIMIT 1")) {
        const [userId] = params
        const found = events.find((e) => e.user_id === userId && e.outcome === 'success')
        return [found ? [{ id: found.id }] : []]
      }

      if (q.startsWith("SELECT id FROM login_activity_events WHERE user_id = ? AND outcome = 'success' AND device_key_hash = ?")) {
        const [userId, deviceKeyHash] = params
        const found = events.find(
          (e) => e.user_id === userId && e.outcome === 'success' && e.device_key_hash === deviceKeyHash && e.resolution_status !== 'rejected',
        )
        return [found ? [{ id: found.id }] : []]
      }

      if (q.startsWith("SELECT id FROM login_activity_events WHERE user_id = ? AND outcome = 'success' AND browser_name = ? AND os_name = ?")) {
        const [userId, browserName, osName, ...ips] = params
        const found = events.find(
          (e) =>
            e.user_id === userId &&
            e.outcome === 'success' &&
            e.browser_name === browserName &&
            e.os_name === osName &&
            ips.includes(e.ip_address) &&
            e.resolution_status !== 'rejected',
        )
        return [found ? [{ id: found.id }] : []]
      }

      if (q.startsWith('SELECT id FROM user_sessions WHERE user_id = ? AND id <> ? LIMIT 1')) {
        const [userId, excludeSessionId] = params
        const found = sessions.find((s) => s.user_id === userId && s.id !== excludeSessionId)
        return [found ? [{ id: found.id }] : []]
      }

      if (q.startsWith('SELECT id FROM user_sessions WHERE user_id = ? AND id <> ? AND device_key_hash = ?')) {
        const [userId, excludeSessionId, deviceKeyHash] = params
        const found = sessions.find((s) => s.user_id === userId && s.id !== excludeSessionId && s.device_key_hash === deviceKeyHash && !s.revoked_at)
        return [found ? [{ id: found.id }] : []]
      }

      if (q.startsWith('SELECT id FROM user_sessions WHERE user_id = ? AND id <> ? AND browser_name = ? AND os_name = ?')) {
        const [userId, excludeSessionId, browserName, osName, ...ips] = params
        const found = sessions.find(
          (s) =>
            s.user_id === userId &&
            s.id !== excludeSessionId &&
            s.browser_name === browserName &&
            s.os_name === osName &&
            ips.includes(s.ip_address) &&
            !s.revoked_at,
        )
        return [found ? [{ id: found.id }] : []]
      }

      if (q.startsWith('SELECT id FROM user_known_locations')) {
        const [userId, locationKey] = params
        const found = knownLocations.find((l) => l.user_id === userId && l.location_key === locationKey)
        return [found ? [{ id: found.id }] : []]
      }

      if (q.startsWith('SELECT COUNT(*) AS cnt, MIN(created_at) AS first_at FROM login_activity_events')) {
        const [userId, outcome, windowMinutes] = params
        const cutoff = Date.now() - Number(windowMinutes) * 60_000
        const matching = events.filter((e) => e.user_id === userId && e.outcome === outcome && new Date(e.created_at).getTime() >= cutoff)
        return [[{ cnt: matching.length, first_at: matching[0]?.created_at || null }]]
      }

      if (q.startsWith('SELECT id, public_id, attempt_count, reasons_json, severity, window_started_at, created_at FROM login_activity_events')) {
        const [userId, outcome, reasonCode, windowMinutes] = params
        const cutoff = Date.now() - Number(windowMinutes) * 60_000
        const matching = events
          .filter((e) => e.user_id === userId && e.outcome === outcome && e.is_anomaly === 1 && new Date(e.created_at).getTime() >= cutoff)
          .filter((e) => {
            const parsed = e.reasons_json ? JSON.parse(e.reasons_json) : []
            return parsed.includes(reasonCode)
          })
          .sort((a, b) => b.id - a.id)
        return [matching.slice(0, 1)]
      }

      if (q.startsWith("SELECT id FROM login_activity_events WHERE user_id = ? AND outcome = 'failed_password' AND is_anomaly = 1")) {
        const [userId, windowMinutes] = params
        const cutoff = Date.now() - Number(windowMinutes) * 60_000
        const found = events.find((e) => {
          if (e.user_id !== userId || e.outcome !== 'failed_password' || e.is_anomaly !== 1) return false
          if (new Date(e.created_at).getTime() < cutoff) return false
          const parsed = e.reasons_json ? JSON.parse(e.reasons_json) : []
          return parsed.includes('failed_threshold')
        })
        return [found ? [{ id: found.id }] : []]
      }

      if (q.startsWith('SELECT id, public_id FROM login_activity_events WHERE user_id = ? AND outcome = \'failed_2fa\'')) {
        const [userId, dedupKey] = params
        const found = events
          .filter((e) => e.user_id === userId && e.outcome === 'failed_2fa' && e.is_anomaly === 1 && e.dedup_key === dedupKey)
          .sort((a, b) => b.id - a.id)[0]
        return [found ? [{ id: found.id, public_id: found.public_id }] : []]
      }

      if (q.startsWith('INSERT INTO login_activity_events')) {
        const userId = params[1]
        const dedupKey = params[11]
        if (dedupKey && events.some((e) => e.user_id === userId && e.dedup_key === dedupKey)) {
          const err = new Error('Duplicate dedup key')
          err.code = 'ER_DUP_ENTRY'
          throw err
        }
        const row = {
          id: nextEventId++,
          public_id: params[0],
          user_id: userId,
          session_id: params[2],
          auth_method: params[3],
          outcome: params[4],
          is_anomaly: params[5],
          severity: params[6],
          reasons_json: params[7],
          attempt_count: params[8],
          window_started_at: params[9],
          window_ended_at: params[10],
          dedup_key: dedupKey,
          device_key_hash: params[12],
          device_name: params[13],
          browser_name: params[14],
          os_name: params[15],
          user_agent: params[16],
          ip_address: params[17],
          geo_country: params[18],
          geo_region: params[19],
          geo_city: params[20],
          geo_source: params[21],
          resolution_status: params[22],
          resolved_at: null,
          remember_device: 0,
          created_at: new Date(),
        }
        events.push(row)
        return [{ insertId: row.id }]
      }

      if (q.startsWith('UPDATE login_activity_events SET attempt_count = attempt_count + 1')) {
        const targetId = params[params.length - 1]
        const row = events.find((e) => e.id === targetId)
        if (row) {
          row.attempt_count += 1
          row.window_ended_at = new Date()
        }
        return [{ affectedRows: row ? 1 : 0 }]
      }

      if (q.startsWith('INSERT IGNORE INTO security_alert_deliveries')) {
        const [eventId, userId, channel, dedupKey, maxAttempts] = params
        if (deliveries.some((d) => d.dedup_key === dedupKey)) return [{ affectedRows: 0 }]
        deliveries.push({
          id: nextDeliveryId++,
          event_id: eventId,
          user_id: userId,
          channel,
          dedup_key: dedupKey,
          status: 'pending',
          attempts: 0,
          max_attempts: maxAttempts,
          last_error: null,
          next_retry_at: new Date(),
          locked_at: null,
          sent_at: null,
        })
        return [{ affectedRows: 1 }]
      }

      if (q.startsWith('UPDATE security_alert_deliveries SET locked_at = CURRENT_TIMESTAMP')) {
        const [deliveryId] = params
        const d = deliveries.find((item) => item.id === deliveryId)
        if (!d || d.status !== 'pending' || d.attempts >= d.max_attempts || d.locked_at) {
          return [{ affectedRows: 0 }]
        }
        d.locked_at = new Date()
        d.attempts += 1
        return [{ affectedRows: 1 }]
      }

      if (q.startsWith('SELECT e.*, u.email')) {
        const [eventId, userId] = params
        const event = events.find((e) => e.id === eventId && e.user_id === userId)
        const user = users.find((u) => u.id === userId)
        if (!event || !user) return [[]]
        return [[{ ...event, ...user, user_id: user.id }]]
      }

      if (q.startsWith('SELECT DISTINCT s.id FROM user_sessions s INNER JOIN trusted_devices td')) {
        const userId = params[0]
        const excludeId = params[1] || null
        const ids = sessions
          .filter((s) => s.user_id === userId && !s.revoked_at && (!excludeId || s.id !== excludeId))
          .filter((s) => trustedDevices.some((td) => td.user_id === userId && td.device_key_hash === s.device_key_hash && !td.revoked_at))
          .map((s) => ({ id: s.id }))
        return [ids]
      }

      if (q.startsWith('INSERT INTO notifications')) {
        const [userId, securityEventId, title, body] = params
        if (notifications.some((n) => n.user_id === userId && n.security_event_id === securityEventId)) {
          const err = new Error('Duplicate notification')
          err.code = 'ER_DUP_ENTRY'
          throw err
        }
        const id = 9001 + notifications.length
        notifications.push({ id, user_id: userId, security_event_id: securityEventId, title, body })
        return [{ insertId: id }]
      }

      if (q.startsWith('UPDATE security_alert_deliveries SET status =')) {
        const deliveryId = params[params.length - 1]
        const d = deliveries.find((item) => item.id === deliveryId)
        if (d) {
          d.locked_at = null
          if (q.includes("SET status = 'sent'")) {
            d.status = 'sent'
            d.attempts = params[0]
            d.sent_at = new Date()
          } else if (q.includes("SET status = 'skipped'")) {
            d.status = 'skipped'
            d.attempts = params[0]
            d.last_error = params[1]
          } else {
            d.status = params[0]
            d.attempts = params[1]
            d.last_error = params[2]
          }
        }
        return [{ affectedRows: d ? 1 : 0 }]
      }

      if (q.startsWith('SELECT e.*, s.revoked_at AS session_revoked_at FROM login_activity_events e')) {
        const event = q.includes('WHERE e.public_id = ?')
          ? events.find((e) => e.public_id === params[0] && e.user_id === params[1])
          : events.find((e) => e.id === params[0])
        if (!event) return [[]]
        const session = sessions.find((s) => s.id === event.session_id && s.user_id === event.user_id)
        return [[{ ...event, session_revoked_at: session?.revoked_at || null }]]
      }

      if (q.startsWith('SELECT id, email, full_name, display_name, password_hash')) {
        const user = users.find((u) => u.id === params[0] && !u.deleted_at)
        return [user ? [user] : []]
      }

      if (q.startsWith("UPDATE login_activity_events SET resolution_status = 'confirmed'")) {
        const [, remember, id, userId] = params
        const row = events.find((e) => e.id === id && e.user_id === userId && e.resolution_status === 'pending')
        if (row) {
          row.resolution_status = 'confirmed'
          row.remember_device = remember
          row.resolved_at = new Date()
        }
        return [{ affectedRows: row ? 1 : 0 }]
      }

      if (q.startsWith("UPDATE login_activity_events SET resolution_status = 'rejected'")) {
        const [, id, userId] = params
        const row = events.find((e) => e.id === id && e.user_id === userId && e.resolution_status === 'pending')
        if (row) {
          row.resolution_status = 'rejected'
          row.remember_device = 0
          row.resolved_at = new Date()
        }
        return [{ affectedRows: row ? 1 : 0 }]
      }

      if (q.startsWith("UPDATE login_activity_events SET resolution_status = 'acknowledged'")) {
        const [, id, userId] = params
        const row = events.find((e) => e.id === id && e.user_id === userId && e.resolution_status === 'pending')
        if (row) {
          row.resolution_status = 'acknowledged'
          row.resolved_at = new Date()
        }
        return [{ affectedRows: row ? 1 : 0 }]
      }

      if (q.startsWith('INSERT INTO user_known_locations')) {
        const [userId, locationKey, country, region, city] = params
        const existing = knownLocations.find((l) => l.user_id === userId && l.location_key === locationKey)
        if (!existing) {
          knownLocations.push({ user_id: userId, location_key: locationKey, geo_country: country, geo_region: region, geo_city: city })
        }
        return [{ affectedRows: 1 }]
      }

      if (q.startsWith('INSERT INTO trusted_devices')) {
        const [userId, deviceKeyHash, label, browser, os] = params
        const existing = trustedDevices.find((d) => d.user_id === userId && d.device_key_hash === deviceKeyHash)
        if (existing) {
          existing.revoked_at = null
        } else {
          trustedDevices.push({ id: trustedDevices.length + 1, user_id: userId, device_key_hash: deviceKeyHash, device_label: label, browser_name: browser, os_name: os, revoked_at: null })
        }
        return [{ affectedRows: 1 }]
      }

      if (q.startsWith('UPDATE trusted_devices SET revoked_at = CURRENT_TIMESTAMP')) {
        const [userId, deviceKeyHash] = params
        const row = trustedDevices.find((d) => d.user_id === userId && d.device_key_hash === deviceKeyHash && !d.revoked_at)
        if (row) row.revoked_at = new Date()
        return [{ affectedRows: row ? 1 : 0 }]
      }

      if (q.startsWith('UPDATE user_sessions SET revoked_at = COALESCE')) {
        const [sessionId, userId] = params
        const s = sessions.find((item) => item.id === sessionId && item.user_id === userId)
        if (s && !s.revoked_at) s.revoked_at = new Date()
        return [{ affectedRows: s ? 1 : 0 }]
      }

      if (q.startsWith('UPDATE trusted_devices SET last_seen_at') || q.startsWith('UPDATE user_known_locations SET last_seen_at')) {
        return [{ affectedRows: 1 }]
      }

      return [[]]
    },
  }
  return db
}

function makeRes() {
  const state = { statusCode: 200, body: null }
  return {
    state,
    status(code) {
      state.statusCode = code
      return this
    },
    json(payload) {
      state.body = payload
      return this
    },
  }
}

test('deviceFingerprint treats different browsers on same device ID as distinct devices', () => {
  const reqChrome = makeRequest({
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36',
    headers: { 'x-device-id': 'device-abc-123456' },
  })
  const reqFirefox = makeRequest({
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
    headers: { 'x-device-id': 'device-abc-123456' },
  })
  const d1 = extractDeviceInfo(1, reqChrome)
  const d2 = extractDeviceInfo(1, reqFirefox)
  const dOtherUser = extractDeviceInfo(2, reqChrome)

  assert.equal(parseUserAgent(reqChrome.headers['user-agent']).browserName, 'Chrome')
  assert.notEqual(d1.deviceKeyHash, d2.deviceKeyHash)
  assert.notEqual(d1.deviceKeyHash, dOtherUser.deviceKeyHash)
})

test('geoIp ignores spoofed headers when proxy is untrusted and handles private IPs safely', async () => {
  const reqSpoofed = makeRequest({
    ip: '127.0.0.1',
    headers: { 'cf-ipcountry': 'RU', 'cf-region': 'Moscow' },
  })
  const untrusted = await resolveTrustedGeo(reqSpoofed, { env: { TRUST_PROXY_HOPS: '0', NODE_ENV: 'development' } })
  assert.equal(untrusted.country, null)
  assert.equal(untrusted.source, 'private_ip')

  const trusted = await resolveTrustedGeo(reqSpoofed, { env: { TRUST_PROXY_HOPS: '1', NODE_ENV: 'production' } })
  assert.equal(trusted.country, 'RU')
  assert.equal(trusted.region, 'Moscow')
  assert.equal(trusted.source, 'proxy_header')
})

test('baseline first login seeds device & region cleanly; subsequent same-device/region IP change does NOT alert; new region or genuinely new device DOES alert', async () => {
  const db = createFakeSecurityDb()
  const req1 = makeRequest({
    ip: '1.2.3.4',
    headers: { 'x-device-id': 'dev-11111111', 'cf-ipcountry': 'VN', 'cf-region': 'Ho Chi Minh' },
  })
  const env = { TRUST_PROXY_HOPS: '1', NODE_ENV: 'production' }

  // 1. First-ever login establishes baseline device & region without false alarm
  const first = await recordLoginAttempt({ userId: 7, sessionId: 101, authMethod: 'password', outcome: 'success', request: req1 }, { pool: db, env, emitToUsers: () => {} })
  assert.equal(first.isAnomaly, false)
  assert.deepEqual(first.reasons, [])
  assert.equal(db.trustedDevices.length, 1)
  assert.equal(db.knownLocations.length, 1)

  // 2. Different IP, same confirmed region & same device -> NO alert
  const req2 = makeRequest({
    ip: '5.6.7.8',
    headers: { 'x-device-id': 'dev-11111111', 'cf-ipcountry': 'VN', 'cf-region': 'Ho Chi Minh' },
  })
  const normal = await recordLoginAttempt({ userId: 7, sessionId: 102, authMethod: 'password', outcome: 'success', request: req2 }, { pool: db, env, emitToUsers: () => {} })
  assert.equal(normal.isAnomaly, false)
  assert.deepEqual(normal.reasons, [])

  // 3. Same device, NEW province/region -> alerts new_location only
  const req3 = makeRequest({
    ip: '9.8.7.6',
    headers: { 'x-device-id': 'dev-11111111', 'cf-ipcountry': 'VN', 'cf-region': 'Ha Noi' },
  })
  const newRegion = await recordLoginAttempt({ userId: 7, sessionId: 103, authMethod: 'password', outcome: 'success', request: req3 }, { pool: db, env, emitToUsers: () => {} })
  assert.equal(newRegion.isAnomaly, true)
  assert.deepEqual(newRegion.reasons, ['new_location'])

  // 4. Genuinely new device (different IP + new device ID) in new region -> alerts new_device + new_location
  const req4 = makeRequest({
    ip: '45.89.12.3',
    headers: { 'x-device-id': 'dev-attacker-99', 'cf-ipcountry': 'SG', 'cf-region': 'Singapore' },
  })
  const stranger = await recordLoginAttempt({ userId: 7, sessionId: 104, authMethod: 'password', outcome: 'success', request: req4 }, { pool: db, env, emitToUsers: () => {} })
  assert.equal(stranger.isAnomaly, true)
  assert.ok(stranger.reasons.includes('new_device'))
  assert.ok(stranger.reasons.includes('new_location'))
  assert.ok(db.deliveries.length >= 3)
})

test('same account on same browser/OS and same IP (including IPv6 ::1 loopback or cleared localStorage) does NOT falsely alert new_device, while different browser/OS or revoked/rejected device DOES alert', async () => {
  const db = createFakeSecurityDb()
  const env = { TRUST_PROXY_HOPS: '0', NODE_ENV: 'development', LOGIN_ALERT_SUCCESS_THRESHOLD: '20' }
  const chromeWinUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36'

  // Login 1 on Chrome · Windows at 127.0.0.1
  const login1 = await recordLoginAttempt(
    {
      userId: 55,
      sessionId: 501,
      authMethod: 'password',
      outcome: 'success',
      request: makeRequest({ ip: '127.0.0.1', ua: chromeWinUa, headers: { 'x-device-id': 'chrome-profile-a' } }),
    },
    { pool: db, env, emitToUsers: () => {} },
  )
  assert.equal(login1.isAnomaly, false)

  // Login 2 on same Chrome · Windows at IPv6 ::1 with a NEW x-device-id (e.g. cleared localStorage / 2nd Chrome profile)
  const login2 = await recordLoginAttempt(
    {
      userId: 55,
      sessionId: 502,
      authMethod: 'password',
      outcome: 'success',
      request: makeRequest({ ip: '::1', ua: chromeWinUa, headers: { 'x-device-id': 'chrome-profile-b' } }),
    },
    { pool: db, env, emitToUsers: () => {} },
  )
  assert.equal(login2.isAnomaly, false, 'Same account + same browser/OS + same loopback IP must NOT alert new_device')
  assert.deepEqual(login2.reasons, [])

  // Login 3 on DIFFERENT browser (Firefox) at the SAME IP -> MUST alert new_device
  const firefoxWinUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0'
  const login3 = await recordLoginAttempt(
    {
      userId: 55,
      sessionId: 503,
      authMethod: 'password',
      outcome: 'success',
      request: makeRequest({ ip: '127.0.0.1', ua: firefoxWinUa, headers: { 'x-device-id': 'firefox-profile-1' } }),
    },
    { pool: db, env, emitToUsers: () => {} },
  )
  assert.equal(login3.isAnomaly, true)
  assert.deepEqual(login3.reasons, ['new_device'])

  // Login 4 on Chrome · Windows from a DIFFERENT IP with a new x-device-id -> MUST alert new_device
  const login4 = await recordLoginAttempt(
    {
      userId: 55,
      sessionId: 504,
      authMethod: 'password',
      outcome: 'success',
      request: makeRequest({ ip: '203.0.113.88', ua: chromeWinUa, headers: { 'x-device-id': 'remote-chrome-99' } }),
    },
    { pool: db, env, emitToUsers: () => {} },
  )
  assert.equal(login4.isAnomaly, true)
  assert.deepEqual(login4.reasons, ['new_device'])

  // Revoke baseline trusted device -> next login from that revoked device MUST alert new_device even on same IP
  db.trustedDevices[0].revoked_at = new Date()
  const login5 = await recordLoginAttempt(
    {
      userId: 55,
      sessionId: 505,
      authMethod: 'password',
      outcome: 'success',
      request: makeRequest({ ip: '127.0.0.1', ua: chromeWinUa, headers: { 'x-device-id': 'chrome-profile-a' } }),
    },
    { pool: db, env, emitToUsers: () => {} },
  )
  assert.equal(login5.isAnomaly, true)
  assert.deepEqual(login5.reasons, ['new_device'])

  // Mark login4's event as explicitly rejected -> re-login from that rejected device MUST still alert new_device
  const login4Event = db.events.find((e) => e.session_id === 504)
  login4Event.resolution_status = 'rejected'
  const login6 = await recordLoginAttempt(
    {
      userId: 55,
      sessionId: 506,
      authMethod: 'password',
      outcome: 'success',
      request: makeRequest({ ip: '203.0.113.88', ua: chromeWinUa, headers: { 'x-device-id': 'remote-chrome-99' } }),
    },
    { pool: db, env, emitToUsers: () => {} },
  )
  assert.equal(login6.isAnomaly, true)
  assert.deepEqual(login6.reasons, ['new_device'])
})

test('5 failed passwords across multiple IPs alert once and coalesce follow-ups; subsequent success escalates to critical', async () => {
  const db = createFakeSecurityDb()
  const dev = extractDeviceInfo(9, makeRequest({ headers: { 'x-device-id': 'dev-99999999' } }))
  db.trustedDevices.push({ id: 1, user_id: 9, device_key_hash: dev.deviceKeyHash, revoked_at: null })
  const env = { TRUST_PROXY_HOPS: '0', NODE_ENV: 'development' }

  for (let i = 1; i <= 4; i += 1) {
    const res = await recordLoginAttempt(
      { userId: 9, outcome: 'failed_password', request: makeRequest({ ip: `10.0.0.${i}`, headers: { 'x-device-id': 'dev-99999999' } }) },
      { pool: db, env, emitToUsers: () => {} },
    )
    assert.equal(res.isAnomaly, false)
  }

  const fifth = await recordLoginAttempt(
    { userId: 9, outcome: 'failed_password', request: makeRequest({ ip: '10.0.0.5', headers: { 'x-device-id': 'dev-99999999' } }) },
    { pool: db, env, emitToUsers: () => {} },
  )
  assert.equal(fifth.isAnomaly, true)
  assert.deepEqual(fifth.reasons, ['failed_threshold'])
  assert.equal(db.deliveries.length, 3)

  const sixth = await recordLoginAttempt(
    { userId: 9, outcome: 'failed_password', request: makeRequest({ ip: '10.0.0.6', headers: { 'x-device-id': 'dev-99999999' } }) },
    { pool: db, env, emitToUsers: () => {} },
  )
  assert.equal(sixth.coalesced, true)
  assert.equal(db.deliveries.length, 3)

  const escalated = await recordLoginAttempt(
    { userId: 9, sessionId: 201, outcome: 'success', request: makeRequest({ ip: '10.0.0.9', headers: { 'x-device-id': 'dev-99999999' } }) },
    { pool: db, env, emitToUsers: () => {} },
  )
  assert.equal(escalated.isAnomaly, true)
  assert.equal(escalated.severity, 'critical')
  assert.ok(escalated.reasons.includes('success_after_failures'))
})

test('failed 2FA alerts immediately once per challenge burst with high severity', async () => {
  const db = createFakeSecurityDb()
  const req = makeRequest({ headers: { 'x-device-id': 'dev-2fa-123456' } })
  const first = await recordLoginAttempt(
    { userId: 11, authMethod: '2fa', outcome: 'failed_2fa', request: req, challengeKey: 'tok-burst-1' },
    { pool: db, emitToUsers: () => {} },
  )
  assert.equal(first.isAnomaly, true)
  assert.deepEqual(first.reasons, ['two_factor_failed'])
  assert.equal(pickHighestSeverity(first.reasons), 'high')

  const second = await recordLoginAttempt(
    { userId: 11, authMethod: '2fa', outcome: 'failed_2fa', request: req, challengeKey: 'tok-burst-1' },
    { pool: db, emitToUsers: () => {} },
  )
  assert.equal(second.coalesced, true)
  assert.equal(db.deliveries.length, 3)
})

test('5 active successful logins within 10 minutes produce one summary alert', async () => {
  const db = createFakeSecurityDb()
  const req = makeRequest({ headers: { 'x-device-id': 'dev-freq-123456' } })
  const dev = extractDeviceInfo(15, req)
  db.trustedDevices.push({ id: 1, user_id: 15, device_key_hash: dev.deviceKeyHash, revoked_at: null })

  for (let i = 1; i <= 4; i += 1) {
    const res = await recordLoginAttempt({ userId: 15, sessionId: 300 + i, outcome: 'success', request: req }, { pool: db, emitToUsers: () => {} })
    assert.equal(res.isAnomaly, false)
  }

  const fifth = await recordLoginAttempt({ userId: 15, sessionId: 305, outcome: 'success', request: req }, { pool: db, emitToUsers: () => {} })
  assert.equal(fifth.isAnomaly, true)
  assert.deepEqual(fifth.reasons, ['high_success_frequency'])

  const sixth = await recordLoginAttempt({ userId: 15, sessionId: 306, outcome: 'success', request: req }, { pool: db, emitToUsers: () => {} })
  assert.equal(sixth.isAnomaly, false)
})

test('delivery skips unverified email and sends in_app once', async () => {
  const db = createFakeSecurityDb({
    users: [{ id: 21, email: 'user21@example.com', full_name: 'U21', is_email_verified: 0, is_active: 1, deleted_at: null }],
    events: [{
      id: 1,
      public_id: 'evt-21',
      user_id: 21,
      session_id: 500,
      outcome: 'success',
      severity: 'warning',
      reasons_json: JSON.stringify(['new_device']),
      attempt_count: 1,
      device_name: 'Chrome · Windows',
    }],
    deliveries: [
      { id: 1, event_id: 1, user_id: 21, channel: 'in_app', attempts: 0, max_attempts: 3, status: 'pending' },
      { id: 2, event_id: 1, user_id: 21, channel: 'email', attempts: 0, max_attempts: 3, status: 'pending' },
      { id: 3, event_id: 1, user_id: 21, channel: 'trusted_push', attempts: 0, max_attempts: 3, status: 'pending' },
    ],
  })

  let emailCalled = 0
  let socketEmits = 0
  const r1 = await processSingleDelivery(db.deliveries[0], { pool: db, emitToUsers: () => { socketEmits += 1 } })
  const r2 = await processSingleDelivery(db.deliveries[1], { pool: db, sendSecurityAlertEmail: async () => { emailCalled += 1; return { skipped: false } } })
  const r3 = await processSingleDelivery(db.deliveries[2], { pool: db })

  assert.equal(r1.status, 'sent')
  assert.equal(socketEmits, 2)
  assert.equal(r2.status, 'skipped')
  assert.equal(emailCalled, 0)
  assert.equal(r3.status, 'skipped')
  assert.ok(buildLoginAlertCopy(db.events[0]).title.includes('thiết bị mới'))
})

test('delivery retries when all Web Push sends fail and skips already-claimed rows', async () => {
  const db = createFakeSecurityDb({
    users: [{ id: 22, email: 'user22@example.com', full_name: 'U22', is_email_verified: 1, is_active: 1, deleted_at: null }],
    sessions: [{ id: 510, user_id: 22, device_key_hash: 'trusted-hash', revoked_at: null }],
    trustedDevices: [{ id: 1, user_id: 22, device_key_hash: 'trusted-hash', revoked_at: null }],
    events: [{
      id: 1,
      public_id: 'evt-22',
      user_id: 22,
      session_id: 511,
      outcome: 'success',
      severity: 'high',
      reasons_json: JSON.stringify(['new_device']),
      attempt_count: 1,
    }],
    deliveries: [
      { id: 1, event_id: 1, user_id: 22, channel: 'trusted_push', attempts: 0, max_attempts: 3, status: 'pending', locked_at: null },
    ],
  })

  const res = await processSingleDelivery(db.deliveries[0], {
    pool: db,
    sendWebPushToSessions: async () => ({ sentCount: 0, failedCount: 1, suppressedCount: 0, skipped: false }),
  })
  assert.equal(res.status, 'failed')
  assert.equal(db.deliveries[0].status, 'pending')

  // Simulate already-claimed row by setting locked_at
  db.deliveries[0].locked_at = new Date()
  const skippedClaim = await processSingleDelivery(db.deliveries[0], { pool: db })
  assert.equal(skippedClaim.status, 'skipped')
  assert.equal(skippedClaim.reason, 'already_claimed')
})

test('confirm/reject/acknowledge enforce owner check, step-up reauth, and strict state transitions', async () => {
  const pwHash = await bcrypt.hash('SecretPass123!', 4)
  const db = createFakeSecurityDb({
    users: [{ id: 30, email: 'u30@example.com', full_name: 'U30', password_hash: pwHash, is_email_verified: 1, two_factor_enabled: 1, two_factor_secret: 'JBSWY3DPEHPK3PXP' }],
    sessions: [
      { id: 601, user_id: 30, device_key_hash: 'hash-good', revoked_at: null },
      { id: 602, user_id: 30, device_key_hash: 'hash-bad', revoked_at: null },
      { id: 603, user_id: 30, device_key_hash: 'hash-ok', revoked_at: null },
    ],
    trustedDevices: [{ id: 10, user_id: 30, device_key_hash: 'hash-bad', revoked_at: null }],
    events: [
      {
        id: 1,
        public_id: 'evt-30-confirm',
        user_id: 30,
        session_id: 603,
        outcome: 'success',
        is_anomaly: 1,
        severity: 'warning',
        reasons_json: JSON.stringify(['new_device', 'new_location']),
        device_key_hash: 'hash-ok',
        geo_country: 'US',
        geo_region: 'CA',
        geo_city: 'San Jose',
        resolution_status: 'pending',
      },
      {
        id: 2,
        public_id: 'evt-30-bad',
        user_id: 30,
        session_id: 602,
        outcome: 'success',
        is_anomaly: 1,
        severity: 'warning',
        reasons_json: JSON.stringify(['new_device']),
        device_key_hash: 'hash-bad',
        resolution_status: 'pending',
      },
      {
        id: 3,
        public_id: 'evt-30-failed',
        user_id: 30,
        session_id: null,
        outcome: 'failed_password',
        is_anomaly: 1,
        severity: 'warning',
        reasons_json: JSON.stringify(['failed_threshold']),
        resolution_status: 'pending',
      },
    ],
  })

  // Missing ownership -> 404
  const resOther = makeRes()
  await confirmLoginActivity({ params: { eventId: 'evt-30-confirm' }, user: { id: 99, session_id: 700 }, body: {} }, resOther, (e) => { throw e }, { pool: db, emitToUsers: () => {} })
  assert.equal(resOther.state.statusCode, 404)

  // Missing step-up reauth -> 422
  const resNoAuth = makeRes()
  await confirmLoginActivity({ params: { eventId: 'evt-30-confirm' }, user: { id: 30, session_id: 601 }, body: { rememberDevice: true } }, resNoAuth, (e) => { throw e }, { pool: db, emitToUsers: () => {} })
  assert.equal(resNoAuth.state.statusCode, 422)

  // Cannot acknowledge a pending success event -> 400
  const resBadAck = makeRes()
  await acknowledgeLoginActivity(
    { params: { eventId: 'evt-30-confirm' }, user: { id: 30, session_id: 601 }, body: {} },
    resBadAck,
    (e) => { throw e },
    { pool: db, emitToUsers: () => {} },
  )
  assert.equal(resBadAck.state.statusCode, 400)

  // Confirm evt-30-confirm with valid password -> records known location, keeps 2FA
  const resConfirm = makeRes()
  await confirmLoginActivity(
    { params: { eventId: 'evt-30-confirm' }, user: { id: 30, session_id: 601 }, body: { rememberDevice: true, verification: { method: 'password', value: 'SecretPass123!' } } },
    resConfirm,
    (e) => { throw e },
    { pool: db, emitToUsers: () => {} },
  )
  assert.equal(resConfirm.state.statusCode, 200)
  assert.equal(resConfirm.state.body.twoFactorPreserved, true)
  assert.equal(db.knownLocations.length, 1)

  // Cannot reject an already-confirmed event -> 409
  const resRejectConfirmed = makeRes()
  await rejectLoginActivity(
    { params: { eventId: 'evt-30-confirm' }, user: { id: 30, session_id: 601 }, body: { verification: { method: 'password', value: 'SecretPass123!' } } },
    resRejectConfirmed,
    (e) => { throw e },
    { pool: db, emitToUsers: () => {} },
  )
  assert.equal(resRejectConfirmed.state.statusCode, 409)

  // Reject evt-30-bad -> revokes ONLY session 602, keeps 601 active, revokes trusted device hash-bad
  const disconnected = []
  const resReject = makeRes()
  await rejectLoginActivity(
    { params: { eventId: 'evt-30-bad' }, user: { id: 30, session_id: 601 }, body: { verification: { method: 'password', value: 'SecretPass123!' } } },
    resReject,
    (e) => { throw e },
    {
      pool: db,
      emitToUsers: () => {},
      invalidateUserSessionCache: () => {},
      deletePushSubscriptionsByUser: async () => {},
      updateUserPresenceFromSessions: async () => {},
      disconnectUserSessions: async (uid, opts) => disconnected.push({ uid, opts }),
    },
  )
  assert.equal(resReject.state.statusCode, 200)
  assert.equal(resReject.state.body.revokedSessionId, '602')
  assert.equal(resReject.state.body.revokedCurrentSession, false)
  assert.ok(db.sessions.find((s) => s.id === 602).revoked_at)
  assert.equal(db.sessions.find((s) => s.id === 601).revoked_at, null)
  assert.ok(db.trustedDevices.find((d) => d.device_key_hash === 'hash-bad').revoked_at)
  assert.deepEqual(disconnected[0].opts.targetSessionIds, [602])

  // Cannot re-confirm an already-rejected event -> 409
  const resReconfirmRejected = makeRes()
  await confirmLoginActivity(
    { params: { eventId: 'evt-30-bad' }, user: { id: 30, session_id: 601 }, body: { rememberDevice: true, verification: { method: 'password', value: 'SecretPass123!' } } },
    resReconfirmRejected,
    (e) => { throw e },
    { pool: db, emitToUsers: () => {} },
  )
  assert.equal(resReconfirmRejected.state.statusCode, 409)

  // Acknowledge failed-only event keeps valid sessions intact & returns recovery path
  const resAck = makeRes()
  await acknowledgeLoginActivity(
    { params: { eventId: 'evt-30-failed' }, user: { id: 30, session_id: 601 }, body: {} },
    resAck,
    (e) => { throw e },
    { pool: db, emitToUsers: () => {} },
  )
  assert.equal(resAck.state.statusCode, 200)
  assert.equal(resAck.state.body.guidance.keepValidSessions, true)
  assert.equal(resAck.state.body.guidance.recoveryPath, '/forgot-password')
})

test('security alert email deduplicates OS label, escapes HTML, and includes responsive actions', () => {
  const copy = buildLoginAlertCopy(
    {
      severity: 'critical',
      reasons_json: JSON.stringify(['new_device', 'success_after_failures']),
      device_name: 'Chrome · Windows',
      os_name: 'Windows',
      ip_address: '203.0.113.42',
      geo_country: 'VN',
      geo_city: 'Ho Chi Minh',
      auth_method: 'password',
      attempt_count: 6,
      created_at: '2026-12-21T11:47:00.000Z',
    },
    { env: { CLIENT_ORIGIN: 'https://app.example.test' } },
  )
  assert.ok(!copy.body.includes('Windows · Windows'))
  assert.equal(copy.severity, 'critical')
  assert.equal(copy.primaryAction.url, 'https://app.example.test/settings?section=login-activity')

  const html = buildSecurityAlertEmailHtml({
    fullName: '<script>alert(1)</script>',
    title: copy.title,
    description: copy.description,
    severity: copy.severity,
    details: copy.details,
    reasons: copy.reasons,
    primaryAction: copy.primaryAction,
    secondaryActions: copy.secondaryActions,
  })
  assert.ok(!html.includes('<script>'))
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(html.includes('ƯU TIÊN CAO'))
  assert.ok(html.includes('Kiểm tra hoạt động đăng nhập'))
  assert.ok(html.includes('Đổi mật khẩu'))
  assert.ok(html.includes('Khôi phục tài khoản'))
  assert.ok(html.includes('prefers-color-scheme: dark'))
  assert.ok(html.includes('max-width: 600px'))
  assert.ok(html.includes('203.0.113.42'))

  // Legacy minimal caller still renders safely
  const legacyHtml = buildSecurityAlertEmailHtml({
    fullName: 'User',
    title: 'Mật khẩu đã thay đổi',
    description: 'Mật khẩu của bạn đã được cập nhật.',
  })
  assert.ok(legacyHtml.includes('Mật khẩu đã thay đổi'))
  assert.ok(legacyHtml.includes('TDuyyMessage'))
})
