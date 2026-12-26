const TRAILING_PUNCTUATION_RE = /[.,!?;:'"<>\]}]+$/

function stripTrailingPunctuation(rawUrl: string): string {
  let clean = rawUrl.trim()
  while (clean.length > 0) {
    if (clean.endsWith(')')) {
      const opens = (clean.match(/\(/g) || []).length
      const closes = (clean.match(/\)/g) || []).length
      if (closes > opens) {
        clean = clean.slice(0, -1)
        continue
      }
      break
    }
    if (TRAILING_PUNCTUATION_RE.test(clean)) {
      clean = clean.replace(TRAILING_PUNCTUATION_RE, '')
      continue
    }
    break
  }
  return clean
}

export function normalizeExtractableUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null
    }
    return parsed.href
  } catch {
    return null
  }
}

export function toSafeUrl(
  rawUrl?: string | null,
  options: { allowRelativeUploads?: boolean } = {},
): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  if (options.allowRelativeUploads && trimmed.startsWith('/uploads/')) {
    return trimmed.includes('\\') || trimmed.startsWith('//') ? null : trimmed
  }
  return normalizeExtractableUrl(trimmed)
}

export function extractUrlsFromText(text: string): string[] {
  if (!text) return []
  const matches = text.match(/https?:\/\/[^\s<>"']+/gi)
  if (!matches) return []

  const seenNormalized = new Set<string>()
  const result: string[] = []

  for (const raw of matches) {
    const cleaned = stripTrailingPunctuation(raw)
    const valid = normalizeExtractableUrl(cleaned)
    if (!valid) continue

    const dedupeKey = (() => {
      try {
        const parsed = new URL(valid)
        parsed.hash = ''
        return parsed.href
      } catch {
        return valid
      }
    })()

    if (!seenNormalized.has(dedupeKey)) {
      seenNormalized.add(dedupeKey)
      result.push(valid)
    }
  }

  return result
}

export function extractFirstUrl(text: string): string | null {
  return extractUrlsFromText(text)[0] ?? null
}

export type TextUrlSegment =
  | { type: 'text'; value: string }
  | { type: 'url'; value: string; href: string }

export function splitTextWithUrls(text: string): TextUrlSegment[] {
  if (!text) return []
  const urlRegex = /https?:\/\/[^\s<>"']+/gi
  const segments: TextUrlSegment[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = urlRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, match.index) })
    }

    const raw = match[0]
    const cleaned = stripTrailingPunctuation(raw)
    const href = normalizeExtractableUrl(cleaned)
    const trailing = raw.slice(cleaned.length)

    if (href) {
      segments.push({ type: 'url', value: cleaned, href })
      if (trailing) {
        segments.push({ type: 'text', value: trailing })
      }
    } else {
      segments.push({ type: 'text', value: raw })
    }

    lastIndex = match.index + raw.length
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) })
  }

  return segments
}
