export type TextPreviewKind = 'markdown' | 'json' | 'csv' | 'text'

export const MAX_TEXT_PREVIEW_BYTES = 128 * 1024
export const MAX_CSV_PREVIEW_ROWS = 60

const TEXT_PREVIEW_EXTENSIONS = new Map<string, { kind: TextPreviewKind; badge: string }>([
  ['txt', { kind: 'text', badge: 'TXT' }],
  ['log', { kind: 'text', badge: 'LOG' }],
  ['md', { kind: 'markdown', badge: 'MD' }],
  ['markdown', { kind: 'markdown', badge: 'MD' }],
  ['csv', { kind: 'csv', badge: 'CSV' }],
  ['json', { kind: 'json', badge: 'JSON' }],
])

const TEXT_PREVIEW_MIMES = new Map<string, { kind: TextPreviewKind; badge: string }>([
  ['text/plain', { kind: 'text', badge: 'TXT' }],
  ['text/markdown', { kind: 'markdown', badge: 'MD' }],
  ['text/x-markdown', { kind: 'markdown', badge: 'MD' }],
  ['text/csv', { kind: 'csv', badge: 'CSV' }],
  ['application/json', { kind: 'json', badge: 'JSON' }],
  ['text/json', { kind: 'json', badge: 'JSON' }],
])

function extractExtension(fileName?: string): string {
  const raw = String(fileName || '').trim()
  const dotIdx = raw.lastIndexOf('.')
  return dotIdx >= 0 ? raw.slice(dotIdx + 1).trim().toLowerCase() : ''
}

function normalizeMime(mimeType?: string): string {
  return String(mimeType || '').split(';')[0].trim().toLowerCase()
}

export function getTextPreviewMeta(
  fileName?: string,
  mimeType?: string,
): { kind: TextPreviewKind; badge: string } | null {
  const ext = extractExtension(fileName)
  const byExt = ext ? TEXT_PREVIEW_EXTENSIONS.get(ext) : undefined
  if (byExt) return byExt

  const mime = normalizeMime(mimeType)
  if (!mime) return null
  return TEXT_PREVIEW_MIMES.get(mime) ?? null
}

export function isTextPreviewableFile(fileName?: string, mimeType?: string): boolean {
  return getTextPreviewMeta(fileName, mimeType) !== null
}

export function formatTextPreviewContent(
  rawText: string,
  kind: TextPreviewKind,
): { displayText: string; lineCount: number; charCount: number } {
  const normalized = rawText.replace(/\r\n?/g, '\n')
  let displayText = normalized

  if (kind === 'json') {
    try {
      const parsed = JSON.parse(normalized)
      displayText = JSON.stringify(parsed, null, 2)
    } catch {
      displayText = normalized
    }
  }

  const lineCount = displayText.length === 0 ? 0 : displayText.split('\n').length
  return {
    displayText,
    lineCount,
    charCount: displayText.length,
  }
}

export function parseCsvPreviewRows(
  rawText: string,
  maxRows = MAX_CSV_PREVIEW_ROWS,
): { rows: string[][]; truncatedRows: boolean } {
  const normalized = rawText.replace(/\r\n?/g, '\n')
  if (!normalized.trim()) {
    return { rows: [], truncatedRows: false }
  }

  const rows: string[][] = []
  let currentRow: string[] = []
  let currentField = ''
  let inQuotes = false
  let truncatedRows = false

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]
    const next = normalized[i + 1]

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"'
        i += 1
      } else if (ch === '"') {
        inQuotes = false
      } else {
        currentField += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      currentRow.push(currentField)
      currentField = ''
    } else if (ch === '\n') {
      currentRow.push(currentField)
      currentField = ''
      if (currentRow.some((cell) => cell.length > 0)) {
        if (rows.length >= maxRows) {
          truncatedRows = true
          break
        }
        rows.push(currentRow)
      }
      currentRow = []
    } else {
      currentField += ch
    }
  }

  if (!truncatedRows && (currentField.length > 0 || currentRow.length > 0)) {
    currentRow.push(currentField)
    if (currentRow.some((cell) => cell.length > 0)) {
      if (rows.length >= maxRows) {
        truncatedRows = true
      } else {
        rows.push(currentRow)
      }
    }
  }

  return { rows, truncatedRows }
}

export type MarkdownInlineToken =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'italic'; text: string }
  | { type: 'code'; text: string }
  | { type: 'link'; text: string; href: string }

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; tokens: MarkdownInlineToken[] }
  | { type: 'paragraph'; tokens: MarkdownInlineToken[] }
  | { type: 'blockquote'; lines: MarkdownInlineToken[][] }
  | { type: 'code'; lang: string; content: string }
  | { type: 'list'; ordered: boolean; items: MarkdownInlineToken[][] }
  | { type: 'hr' }

function sanitizeMarkdownHref(rawHref: string): string | null {
  const trimmed = rawHref.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      return parsed.href
    }
    return null
  } catch {
    return null
  }
}

const INLINE_TOKEN_RE =
  /(`([^`]+)`)|(\[([^\]]+)\]\(((?:[^()\s]+|\([^()\s]*\))+)\))|(\*\*([^*]+)\*\*)|(__([^_]+)__)|(\*([^*]+)\*)|(_([^_]+)_)/g

export function parseMarkdownInline(text: string): MarkdownInlineToken[] {
  const tokens: MarkdownInlineToken[] = []
  let lastIndex = 0
  INLINE_TOKEN_RE.lastIndex = 0

  let match: RegExpExecArray | null
  while ((match = INLINE_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', text: text.slice(lastIndex, match.index) })
    }
    if (match[1]) {
      tokens.push({ type: 'code', text: match[2] })
    } else if (match[3]) {
      const safeHref = sanitizeMarkdownHref(match[5])
      if (safeHref) {
        tokens.push({ type: 'link', text: match[4], href: safeHref })
      } else {
        tokens.push({ type: 'text', text: match[4] })
      }
    } else if (match[6] || match[8]) {
      tokens.push({ type: 'bold', text: match[7] || match[9] })
    } else if (match[10] || match[12]) {
      tokens.push({ type: 'italic', text: match[11] || match[13] })
    }
    lastIndex = match.index + match[0].length
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', text: text.slice(lastIndex) })
  }
  return tokens.length > 0 ? tokens : [{ type: 'text', text }]
}

/**
 * Parses a safe subset of Markdown into typed blocks with zero HTML injection.
 * Dangerous link schemes (javascript:, data:, vbscript:) degrade to plain text.
 */
export function parseMarkdownBlocks(rawText: string): MarkdownBlock[] {
  const lines = rawText.replace(/\r\n?/g, '\n').split('\n')
  const blocks: MarkdownBlock[] = []

  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i += 1
      continue
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim()
      const codeLines: string[] = []
      i += 1
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i += 1
      }
      if (i < lines.length) i += 1
      blocks.push({ type: 'code', lang, content: codeLines.join('\n') })
      continue
    }

    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      blocks.push({ type: 'hr' })
      i += 1
      continue
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/)
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length as 1 | 2 | 3 | 4,
        tokens: parseMarkdownInline(headingMatch[2]),
      })
      i += 1
      continue
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: MarkdownInlineToken[][] = []
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(parseMarkdownInline(lines[i].trim().replace(/^>\s?/, '')))
        i += 1
      }
      blocks.push({ type: 'blockquote', lines: quoteLines })
      continue
    }

    const unorderedMatch = line.match(/^\s*[-*+]\s+(.+)$/)
    if (unorderedMatch) {
      const items: MarkdownInlineToken[][] = []
      while (i < lines.length) {
        const m = lines[i].match(/^\s*[-*+]\s+(.+)$/)
        if (!m) break
        items.push(parseMarkdownInline(m[1]))
        i += 1
      }
      blocks.push({ type: 'list', ordered: false, items })
      continue
    }

    const orderedMatch = line.match(/^\s*\d+\.\s+(.+)$/)
    if (orderedMatch) {
      const items: MarkdownInlineToken[][] = []
      while (i < lines.length) {
        const m = lines[i].match(/^\s*\d+\.\s+(.+)$/)
        if (!m) break
        items.push(parseMarkdownInline(m[1]))
        i += 1
      }
      blocks.push({ type: 'list', ordered: true, items })
      continue
    }

    const paragraphLines: string[] = [line]
    i += 1
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('>') &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^(?:---+|\*\*\*+|___+)$/.test(lines[i].trim())
    ) {
      paragraphLines.push(lines[i])
      i += 1
    }
    blocks.push({
      type: 'paragraph',
      tokens: parseMarkdownInline(paragraphLines.join('\n')),
    })
  }

  return blocks
}
