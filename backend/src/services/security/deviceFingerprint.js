const { createHash } = require('crypto')

const DEVICE_ID_RE = /^[A-Za-z0-9._-]{8,128}$/

function parseUserAgent(rawUa) {
  const ua = String(rawUa || '').trim().slice(0, 500)
  if (!ua) {
    return {
      browserName: 'Unknown browser',
      osName: 'Unknown OS',
      deviceType: 'desktop',
      deviceLabel: 'Unknown device',
    }
  }

  let browserName = 'Unknown browser'
  if (/Edg\//i.test(ua)) browserName = 'Microsoft Edge'
  else if (/OPR\/|Opera/i.test(ua)) browserName = 'Opera'
  else if (/CocCoc|coc_coc_browser/i.test(ua)) browserName = 'Coc Coc'
  else if (/SamsungBrowser/i.test(ua)) browserName = 'Samsung Internet'
  else if (/Firefox\//i.test(ua)) browserName = 'Firefox'
  else if (/CriOS\//i.test(ua)) browserName = 'Chrome iOS'
  else if (/FxiOS\//i.test(ua)) browserName = 'Firefox iOS'
  else if (/Chrome\//i.test(ua) && !/Chromium\//i.test(ua)) browserName = 'Chrome'
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browserName = 'Safari'
  else if (/curl\//i.test(ua)) browserName = 'cURL'
  else if (/node/i.test(ua)) browserName = 'Node Client'

  let osName = 'Unknown OS'
  if (/Windows NT 10\.0/i.test(ua)) osName = 'Windows'
  else if (/Windows NT/i.test(ua)) osName = 'Windows'
  else if (/Android/i.test(ua)) osName = 'Android'
  else if (/iPhone/i.test(ua)) osName = 'iOS (iPhone)'
  else if (/iPad/i.test(ua)) osName = 'iPadOS'
  else if (/Mac OS X|Macintosh/i.test(ua)) osName = 'macOS'
  else if (/CrOS/i.test(ua)) osName = 'ChromeOS'
  else if (/Linux/i.test(ua)) osName = 'Linux'

  const deviceType = /iPad|Tablet/i.test(ua)
    ? 'tablet'
    : /Mobile|Android|iPhone/i.test(ua)
      ? 'mobile'
      : 'desktop'

  return {
    browserName: browserName.slice(0, 64),
    osName: osName.slice(0, 64),
    deviceType,
    deviceLabel: `${browserName} · ${osName}`.slice(0, 120),
  }
}

function normalizeClientDeviceId(raw) {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!DEVICE_ID_RE.test(trimmed)) return null
  return trimmed
}

function extractDeviceInfo(userId, request) {
  const userAgent = String(request?.get?.('user-agent') || request?.headers?.['user-agent'] || '').slice(0, 500) || null
  const parsed = parseUserAgent(userAgent)
  const rawDeviceName = String(request?.get?.('x-device-name') || request?.headers?.['x-device-name'] || '').trim()
  const deviceName = (rawDeviceName || parsed.deviceLabel || 'Unknown device').slice(0, 120)

  const clientDeviceId =
    normalizeClientDeviceId(request?.get?.('x-device-id') || request?.headers?.['x-device-id']) ||
    normalizeClientDeviceId(request?.body?.deviceId)

  // Always include browserName so switching browsers on the same machine counts as a distinct device/browser.
  const identitySeed = clientDeviceId
    ? `did:${clientDeviceId}:${parsed.browserName}`
    : `ua:${parsed.browserName}:${parsed.osName}:${parsed.deviceType}`

  const deviceKeyHash = createHash('sha256')
    .update(`${String(userId)}:${identitySeed}`)
    .digest('hex')

  return {
    deviceKeyHash,
    deviceName,
    browserName: parsed.browserName,
    osName: parsed.osName,
    deviceType: parsed.deviceType,
    userAgent,
    hasClientDeviceId: Boolean(clientDeviceId),
  }
}

module.exports = {
  extractDeviceInfo,
  normalizeClientDeviceId,
  parseUserAgent,
}
