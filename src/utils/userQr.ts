import { buildProfileSlug } from './profileSlug.ts'

type QrUserInput = {
  id?: string | number | null
  publicId?: string | null
  handle?: string | null
  displayName?: string | null
  fullName?: string | null
}

export function buildUserQrValue(
  user: QrUserInput | null | undefined,
  origin?: string,
): string {
  const slug = buildProfileSlug(user)
  if (!slug) return ''
  const cleanOrigin = (origin || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '')
  return cleanOrigin ? `${cleanOrigin}/profile/${encodeURIComponent(slug)}` : `ism:user:${slug}`
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value).trim()
  } catch {
    return value.trim()
  }
}

export function parseScannedUserQr(rawText: string | null | undefined): string | null {
  const trimmed = String(rawText || '').trim()
  if (!trimmed) return null

  if (/^ism:user:/i.test(trimmed)) {
    const idPart = trimmed.slice('ism:user:'.length).trim().replace(/^@/, '')
    return /^[a-zA-Z0-9._-]{1,80}$/.test(idPart) ? idPart : null
  }

  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    try {
      const parsed = new URL(trimmed, 'http://localhost')
      const profileParam = parsed.searchParams.get('profile')?.trim()
      if (profileParam && /^[a-zA-Z0-9._@-]{1,80}$/.test(profileParam)) {
        return profileParam.replace(/^@/, '')
      }

      const segments = parsed.pathname.split('/').map((s) => s.trim()).filter(Boolean)
      if ((segments[0] === 'profile' || segments[0] === 'u') && segments[1] && segments.length === 2) {
        const candidate = safeDecode(segments[1]).replace(/^@/, '')
        return /^[a-zA-Z0-9._-]{1,80}$/.test(candidate) ? candidate : null
      }
      return null
    } catch {
      return null
    }
  }

  const cleanToken = trimmed.replace(/^@/, '')
  if (/^[a-zA-Z0-9._-]{2,80}$/.test(cleanToken)) {
    return cleanToken
  }

  return null
}
