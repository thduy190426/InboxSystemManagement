export type PostContentToken =
  | { type: 'text'; value: string }
  | { type: 'hashtag'; value: string; tag: string }

// Match #tag when preceded by start-of-string, whitespace, or common punctuation
// (avoids matching URL fragments like https://example.com/#section).
// Must contain at least one Unicode letter so pure numbers like #123 are skipped.
const HASHTAG_TOKEN_REGEX =
  /(^|[\s([{"'“‘,:;!?.\-—–])(#(?=[0-9_]*\p{L})[\p{L}\p{M}\p{N}_]{1,64})/gu

export function parsePostContentHashtags(content: string): PostContentToken[] {
  if (!content) return []

  const tokens: PostContentToken[] = []
  let lastIndex = 0
  HASHTAG_TOKEN_REGEX.lastIndex = 0

  let match: RegExpExecArray | null
  while ((match = HASHTAG_TOKEN_REGEX.exec(content)) !== null) {
    const prefix = match[1] || ''
    const hashtag = match[2]
    const matchStart = match.index
    const hashStart = matchStart + prefix.length

    if (hashStart > lastIndex) {
      tokens.push({ type: 'text', value: content.slice(lastIndex, hashStart) })
    }

    tokens.push({
      type: 'hashtag',
      value: hashtag,
      tag: hashtag.slice(1),
    })

    lastIndex = hashStart + hashtag.length
  }

  if (lastIndex < content.length) {
    tokens.push({ type: 'text', value: content.slice(lastIndex) })
  }

  return tokens
}

export function extractHashtags(content: string): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const token of parsePostContentHashtags(content)) {
    if (token.type !== 'hashtag') continue
    const key = token.value.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      result.push(token.value)
    }
  }
  return result
}
