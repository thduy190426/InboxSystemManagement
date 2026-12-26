const dns = require('node:dns').promises
const net = require('node:net')

const MAX_URL_LENGTH = 2048
const MAX_PUSH_ENDPOINT_LENGTH = 1024

function isPrivateOrReservedIPv4Parts(parts) {
  if (!parts || parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true
  }
  const [a, b, c] = parts
  if (a === 0) return true
  if (a === 10) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 0 && c === 0) return true
  if (a === 192 && b === 0 && c === 2) return true
  if (a === 192 && b === 168) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  if (a >= 224) return true
  return false
}

function parseIPv6Hextets(ip) {
  const withoutZone = String(ip || '').split('%')[0].toLowerCase().trim()
  if (!net.isIPv6(withoutZone)) return null

  const [leftRaw, rightRaw, ...extra] = withoutZone.split('::')
  if (extra.length > 0) return null

  const parseSegmentList = (segStr) => {
    if (!segStr) return []
    const tokens = segStr.split(':')
    const out = []
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i]
      if (token.includes('.') && i === tokens.length - 1) {
        const ipv4Parts = token.split('.').map(Number)
        if (ipv4Parts.length !== 4 || ipv4Parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
          return null
        }
        out.push((ipv4Parts[0] << 8) | ipv4Parts[1])
        out.push((ipv4Parts[2] << 8) | ipv4Parts[3])
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(token)) return null
        out.push(Number.parseInt(token, 16))
      }
    }
    return out
  }

  const left = parseSegmentList(leftRaw)
  const right = rightRaw !== undefined ? parseSegmentList(rightRaw) : []
  if (!left || !right) return null

  if (rightRaw === undefined) {
    return left.length === 8 ? left : null
  }

  const missing = 8 - (left.length + right.length)
  if (missing < 1) return null
  return [...left, ...new Array(missing).fill(0), ...right]
}

function hextetsPairToIPv4Parts(hi, lo) {
  return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff]
}

function isPrivateOrReservedIp(ip) {
  if (!ip || typeof ip !== 'string') return true
  const normalized = ip.split('%')[0].toLowerCase().trim()

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number)
    return isPrivateOrReservedIPv4Parts(parts)
  }

  const hextets = parseIPv6Hextets(normalized)
  if (!hextets) return true

  const [h0, h1, h2, h3, h4, h5, h6, h7] = hextets
  const allZeroPrefix6 = h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0
  const isAllZero = allZeroPrefix6 && h6 === 0 && h7 === 0
  const isLoopbackV6 = allZeroPrefix6 && h6 === 0 && h7 === 1

  if (isAllZero || isLoopbackV6) return true
  if (allZeroPrefix6) {
    return isPrivateOrReservedIPv4Parts(hextetsPairToIPv4Parts(h6, h7))
  }
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
    return isPrivateOrReservedIPv4Parts(hextetsPairToIPv4Parts(h6, h7))
  }
  if (h0 === 0x0064 && h1 === 0xff9b && ((h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) || h2 === 0x0001)) {
    if (h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
      return isPrivateOrReservedIPv4Parts(hextetsPairToIPv4Parts(h6, h7))
    }
    return true
  }
  if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) return true
  if (h0 === 0x2001 && h1 === 0) return true
  if (h0 === 0x2001 && h1 === 0x0db8) return true
  if (h0 === 0x2002) {
    return isPrivateOrReservedIPv4Parts(hextetsPairToIPv4Parts(h1, h2))
  }
  if ((h0 & 0xfe00) === 0xfc00) return true
  if ((h0 & 0xffc0) === 0xfe80) return true
  if ((h0 & 0xff00) === 0xff00) return true

  return false
}

function normalizeHostname(rawHost) {
  return String(rawHost || '')
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '')
    .toLowerCase()
}

function isDisallowedHostname(hostname) {
  if (!hostname) return true
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.arpa')
  )
}

async function assertSafeExternalUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > MAX_URL_LENGTH) {
    throw new Error('Invalid URL length')
  }

  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error('Malformed URL')
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Disallowed URL protocol')
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in URL are disallowed')
  }

  const hostname = normalizeHostname(parsed.hostname)
  if (isDisallowedHostname(hostname)) {
    throw new Error('Disallowed internal hostname')
  }

  const ipFamily = net.isIP(hostname)
  if (ipFamily) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Disallowed IP address')
    }
    return {
      href: parsed.href,
      hostname,
      records: [{ address: hostname, family: ipFamily }],
    }
  }

  const records = await dns.lookup(hostname, { all: true })
  if (!records || records.length === 0) {
    throw new Error('Unable to resolve hostname')
  }

  const verifiedRecords = []
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('Resolved to disallowed private IP')
    }
    verifiedRecords.push({
      address: record.address,
      family: record.family || net.isIP(record.address) || 4,
    })
  }

  return {
    href: parsed.href,
    hostname,
    records: verifiedRecords,
  }
}

const ALLOWED_PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
  'notify.windows.com',
]

function isAllowedPushHost(hostname) {
  return ALLOWED_PUSH_HOST_SUFFIXES.some(
    (suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`),
  )
}

function isSafePushEndpoint(endpoint) {
  if (typeof endpoint !== 'string') return false
  const trimmed = endpoint.trim()
  if (!trimmed || trimmed.length > MAX_PUSH_ENDPOINT_LENGTH) {
    return false
  }

  let parsed
  try {
    parsed = new URL(trimmed)
  } catch {
    return false
  }

  if (parsed.protocol !== 'https:') return false
  if (parsed.username || parsed.password) return false

  const hostname = normalizeHostname(parsed.hostname)
  if (isDisallowedHostname(hostname) || hostname === '0.0.0.0') {
    return false
  }

  if (net.isIP(hostname)) {
    return false
  }

  return isAllowedPushHost(hostname)
}

module.exports = {
  MAX_URL_LENGTH,
  assertSafeExternalUrl,
  isDisallowedHostname,
  isPrivateOrReservedIp,
  isSafePushEndpoint,
  normalizeHostname,
}
