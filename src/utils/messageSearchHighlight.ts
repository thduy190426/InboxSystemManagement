export type HighlightSegment = {
  text: string
  matched: boolean
}

function foldChar(ch: string): string {
  if (ch === 'đ' || ch === 'Đ') return 'd'
  return ch
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function foldWithOffsets(text: string): { folded: string; starts: number[]; ends: number[] } {
  let folded = ''
  const starts: number[] = []
  const ends: number[] = []

  for (let i = 0; i < text.length; ) {
    const codePoint = text.codePointAt(i)
    if (codePoint === undefined) break
    const charLen = codePoint > 0xffff ? 2 : 1
    const rawChar = text.slice(i, i + charLen)
    const foldedChar = foldChar(rawChar)

    for (let j = 0; j < foldedChar.length; j += 1) {
      starts.push(i)
      ends.push(i + charLen)
    }
    folded += foldedChar
    i += charLen
  }

  return { folded, starts, ends }
}

export function foldSearchText(value: string): string {
  return value
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

/**
 * Splits `text` into matched/unmatched segments for ALL accent-insensitive,
 * case-insensitive occurrences of `query` while preserving original characters.
 */
export function splitTextByFoldedQuery(text: string, query: string): HighlightSegment[] {
  if (!text) return []
  const foldedQuery = foldSearchText(query)
  if (!foldedQuery) return [{ text, matched: false }]

  const { folded, starts, ends } = foldWithOffsets(text)
  if (!folded || starts.length === 0) return [{ text, matched: false }]

  const ranges: Array<{ start: number; end: number }> = []
  let searchFrom = 0
  while (searchFrom <= folded.length - foldedQuery.length) {
    const idx = folded.indexOf(foldedQuery, searchFrom)
    if (idx === -1) break
    const rawStart = starts[idx]
    const rawEnd = ends[idx + foldedQuery.length - 1]
    if (rawStart !== undefined && rawEnd !== undefined && rawEnd > rawStart) {
      const prev = ranges[ranges.length - 1]
      if (prev && rawStart <= prev.end) {
        prev.end = Math.max(prev.end, rawEnd)
      } else {
        ranges.push({ start: rawStart, end: rawEnd })
      }
    }
    searchFrom = idx + foldedQuery.length
  }

  if (ranges.length === 0) return [{ text, matched: false }]

  const segments: HighlightSegment[] = []
  let cursor = 0
  for (const range of ranges) {
    if (range.start > cursor) {
      segments.push({ text: text.slice(cursor, range.start), matched: false })
    }
    segments.push({ text: text.slice(range.start, range.end), matched: true })
    cursor = range.end
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), matched: false })
  }
  return segments
}

/**
 * Chat search results are ordered newest-first (index 0 = newest at bottom of thread).
 * Moving `previous` (up arrow ↑) navigates toward older messages (+1), and
 * moving `next` (down arrow ↓) navigates toward newer messages (-1).
 */
export function computeSearchNavigationIndex(
  currentIndex: number,
  total: number,
  direction: 'next' | 'previous',
): number {
  if (total <= 0) return 0
  const safeCurrent = ((currentIndex % total) + total) % total
  return direction === 'previous'
    ? (safeCurrent + 1) % total
    : (safeCurrent - 1 + total) % total
}

/**
 * Formats counter label for ChatPanel search navigation tray.
 */
export function formatSearchMatchCounter(
  activeIndex: number,
  loadedCount: number,
  totalCount?: number,
): string {
  if (loadedCount <= 0) return '0'
  const effectiveTotal = Math.max(loadedCount, totalCount ?? loadedCount)
  const displayIndex = Math.min(Math.max(0, activeIndex) + 1, loadedCount)
  return `${displayIndex}/${effectiveTotal}`
}
