const DEVICE_ID_STORAGE_KEY = 'inbox_device_id'

function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function getOrCreateDeviceId(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY)?.trim()
    if (existing && /^[A-Za-z0-9._-]{8,128}$/.test(existing)) {
      return existing
    }
    const created = generateDeviceId()
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, created)
    return created
  } catch {
    return null
  }
}

export function getClientDeviceName(): string {
  try {
    if (typeof navigator === 'undefined') return 'Web Browser'
    const ua = navigator.userAgent || ''
    let browser = 'Web Browser'
    if (/Edg\//i.test(ua)) browser = 'Microsoft Edge'
    else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera'
    else if (/CocCoc|coc_coc_browser/i.test(ua)) browser = 'Coc Coc'
    else if (/Firefox\//i.test(ua)) browser = 'Firefox'
    else if (/CriOS\//i.test(ua)) browser = 'Chrome iOS'
    else if (/Chrome\//i.test(ua) && !/Chromium\//i.test(ua)) browser = 'Chrome'
    else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari'

    let os = ''
    if (/Windows/i.test(ua)) os = 'Windows'
    else if (/Android/i.test(ua)) os = 'Android'
    else if (/iPhone/i.test(ua)) os = 'iPhone'
    else if (/iPad/i.test(ua)) os = 'iPad'
    else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS'
    else if (/Linux/i.test(ua)) os = 'Linux'

    return os ? `${browser} · ${os}` : browser
  } catch {
    return 'Web Browser'
  }
}

export function getDeviceHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Device-Name': getClientDeviceName(),
  }
  const deviceId = getOrCreateDeviceId()
  if (deviceId) {
    headers['X-Device-Id'] = deviceId
  }
  return headers
}
