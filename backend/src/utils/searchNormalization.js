const MAX_SEARCH_QUERY_LENGTH = 100
const DEFAULT_PAGE_SIZE = 10
const MAX_PAGE_SIZE = 20
const SUGGESTION_LIMIT = 5
const ALL_TAB_PEOPLE_LIMIT = 3
const ALL_TAB_POSTS_LIMIT = 5
const VALID_SEARCH_TABS = new Set(['all', 'people', 'posts'])

function normalizeSearchQuery(raw, maxLen = MAX_SEARCH_QUERY_LENGTH) {
  if (typeof raw !== 'string') return ''
  return raw.trim().replace(/\s+/g, ' ').slice(0, maxLen)
}

function foldVietnamese(value) {
  if (typeof value !== 'string') return ''
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

function stripLeadingAt(value) {
  return String(value || '').trim().replace(/^@+/, '')
}

function escapeLikePattern(value) {
  return String(value || '').replace(/[\\%_]/g, '\\$&')
}

function buildSqlFoldedExpr(columnSql) {
  // MySQL utf8mb4_unicode_ci folds regular Vietnamese accents and case,
  // but does NOT fold đ/Đ -> d nor collapse consecutive whitespace/newlines.
  return `REPLACE(REPLACE(TRIM(REGEXP_REPLACE(COALESCE(${columnSql}, ''), '[[:space:]]+', ' ')), 'đ', 'd'), 'Đ', 'd') COLLATE utf8mb4_unicode_ci`
}

function buildFastSqlFoldedExpr(columnSql, foldedQuery = '') {
  // For single-token queries (no spaces), collapsing internal whitespace never
  // affects exact/prefix/substring matching, so we skip costly REGEXP_REPLACE.
  if (typeof foldedQuery === 'string' && foldedQuery.length > 0 && !foldedQuery.includes(' ')) {
    return `REPLACE(REPLACE(TRIM(COALESCE(${columnSql}, '')), 'đ', 'd'), 'Đ', 'd') COLLATE utf8mb4_unicode_ci`
  }
  return buildSqlFoldedExpr(columnSql)
}

function buildNgramBooleanQuery(foldedQuery) {
  if (typeof foldedQuery !== 'string') return ''
  const tokens = foldedQuery
    .replace(/[+\-><()~*"@]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((token) => token.length >= 2)
    .slice(0, 8)
  if (tokens.length === 0) return ''
  return tokens.map((token) => `+${token}`).join(' ')
}

function parseSearchTab(rawTab) {
  if (rawTab === undefined || rawTab === null || rawTab === '') return 'all'
  const normalized = String(rawTab).trim().toLowerCase()
  return VALID_SEARCH_TABS.has(normalized) ? normalized : null
}

function parsePaginationParams(rawOffset, rawLimit, fallbackLimit = DEFAULT_PAGE_SIZE) {
  const offsetNum = rawOffset === undefined || rawOffset === '' ? 0 : Number(rawOffset)
  const limitNum = rawLimit === undefined || rawLimit === '' ? fallbackLimit : Number(rawLimit)
  const offset = Number.isInteger(offsetNum) && offsetNum >= 0 ? offsetNum : 0
  const limit =
    Number.isInteger(limitNum) && limitNum > 0
      ? Math.min(limitNum, MAX_PAGE_SIZE)
      : fallbackLimit
  return { offset, limit }
}

/**
 * Computes best match tier for a single candidate field against a pre-folded query:
 * 0 = exact match, 1 = prefix match, 2 = substring match, -1 = no match.
 */
function scoreFoldedField(fieldValue, foldedQuery) {
  if (!foldedQuery) return -1
  const foldedField = foldVietnamese(fieldValue)
  if (!foldedField) return -1
  if (foldedField === foldedQuery) return 0
  if (foldedField.startsWith(foldedQuery)) return 1
  if (foldedField.includes(foldedQuery)) return 2
  return -1
}

/**
 * Computes the best (lowest) rank across a user's displayName, fullName, and handle.
 */
function rankUserMatch(user, rawQuery) {
  const foldedQuery = foldVietnamese(rawQuery)
  const foldedHandleQuery = foldVietnamese(stripLeadingAt(rawQuery))
  if (!foldedQuery) return -1

  const candidates = [
    scoreFoldedField(user?.displayName ?? user?.display_name, foldedQuery),
    scoreFoldedField(user?.fullName ?? user?.full_name, foldedQuery),
    scoreFoldedField(user?.handle, foldedHandleQuery || foldedQuery),
  ].filter((score) => score >= 0)

  if (candidates.length === 0) return -1
  return Math.min(...candidates)
}

function compareRankedUsers(a, b, rawQuery) {
  const rankA = rankUserMatch(a, rawQuery)
  const rankB = rankUserMatch(b, rawQuery)
  if (rankA !== rankB) return rankA - rankB

  const nameA = foldVietnamese(a?.displayName || a?.display_name || a?.fullName || a?.full_name || '')
  const nameB = foldVietnamese(b?.displayName || b?.display_name || b?.fullName || b?.full_name || '')
  if (nameA !== nameB) return nameA.localeCompare(nameB)

  const idA = String(a?.id ?? a?.public_id ?? '')
  const idB = String(b?.id ?? b?.public_id ?? '')
  return idA.localeCompare(idB)
}

module.exports = {
  ALL_TAB_PEOPLE_LIMIT,
  ALL_TAB_POSTS_LIMIT,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  MAX_SEARCH_QUERY_LENGTH,
  SUGGESTION_LIMIT,
  VALID_SEARCH_TABS,
  buildFastSqlFoldedExpr,
  buildNgramBooleanQuery,
  buildSqlFoldedExpr,
  compareRankedUsers,
  escapeLikePattern,
  foldVietnamese,
  normalizeSearchQuery,
  parsePaginationParams,
  parseSearchTab,
  rankUserMatch,
  scoreFoldedField,
  stripLeadingAt,
}
