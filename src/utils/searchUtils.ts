export type SearchTab = 'all' | 'people' | 'posts' | 'chats'

export const MAX_SEARCH_QUERY_LENGTH = 100
export const MAX_RECENT_SEARCHES = 5
export const SEARCH_PAGE_SIZE = 10
export const SEARCH_ALL_PEOPLE_LIMIT = 3
export const SEARCH_ALL_POSTS_LIMIT = 5
export const SEARCH_DEBOUNCE_MS = 300
const RECENT_STORAGE_PREFIX = 'tduyy_search_recent_v1:'

export function normalizeSearchQuery(raw?: string | null, maxLen = MAX_SEARCH_QUERY_LENGTH): string {
  if (typeof raw !== 'string') return ''
  return raw.trim().replace(/\s+/g, ' ').slice(0, maxLen)
}

export function foldVietnamese(value?: string | null): string {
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

export function parseSearchTab(rawTab?: string | null): SearchTab {
  const normalized = String(rawTab || '').trim().toLowerCase()
  if (normalized === 'people' || normalized === 'posts' || normalized === 'chats') {
    return normalized
  }
  return 'all'
}

export function readSearchQueryFromLocation(
  location: Pick<Location, 'search'> = window.location,
): { q: string; tab: SearchTab } {
  const params = new URLSearchParams(location.search || '')
  return {
    q: normalizeSearchQuery(params.get('q')),
    tab: parseSearchTab(params.get('tab')),
  }
}

export function buildSearchPath(query: string, tab: SearchTab = 'all'): string {
  const normalized = normalizeSearchQuery(query)
  const params = new URLSearchParams()
  if (normalized) {
    params.set('q', normalized)
  }
  if (tab && tab !== 'all') {
    params.set('tab', tab)
  }
  const qs = params.toString()
  return qs ? `/search?${qs}` : '/search'
}

function getRecentStorageKey(accountId?: string | number | null): string | null {
  const cleaned = accountId !== undefined && accountId !== null ? String(accountId).trim() : ''
  return cleaned ? `${RECENT_STORAGE_PREFIX}${cleaned}` : null
}

function getSessionStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null
  } catch {
    return null
  }
}

export function loadRecentSearches(
  accountId?: string | number | null,
  storage: Pick<Storage, 'getItem'> | null = getSessionStorage(),
): string[] {
  const key = getRecentStorageKey(accountId)
  if (!key || !storage) return []
  try {
    const raw = storage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is string => typeof item === 'string')
      .map((item) => normalizeSearchQuery(item))
      .filter(Boolean)
      .slice(0, MAX_RECENT_SEARCHES)
  } catch {
    return []
  }
}

export function saveRecentSearch(
  accountId: string | number | null | undefined,
  rawQuery: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = getSessionStorage(),
): string[] {
  const key = getRecentStorageKey(accountId)
  const query = normalizeSearchQuery(rawQuery)
  if (!key || !query || !storage) return loadRecentSearches(accountId, storage)

  const folded = foldVietnamese(query)
  const existing = loadRecentSearches(accountId, storage)
  const next = [
    query,
    ...existing.filter((item) => foldVietnamese(item) !== folded),
  ].slice(0, MAX_RECENT_SEARCHES)

  try {
    storage.setItem(key, JSON.stringify(next))
  } catch {
    // Ignore quota errors
  }
  return next
}

export function removeRecentSearch(
  accountId: string | number | null | undefined,
  rawQuery: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = getSessionStorage(),
): string[] {
  const key = getRecentStorageKey(accountId)
  if (!key || !storage) return []
  const folded = foldVietnamese(normalizeSearchQuery(rawQuery))
  const next = loadRecentSearches(accountId, storage).filter(
    (item) => foldVietnamese(item) !== folded,
  )
  try {
    storage.setItem(key, JSON.stringify(next))
  } catch {
    // Ignore quota errors
  }
  return next
}

export function replaceRecentSearches(
  accountId: string | number | null | undefined,
  rawItems: string[],
  storage: Pick<Storage, 'setItem'> | null = getSessionStorage(),
): string[] {
  const key = getRecentStorageKey(accountId)
  if (!key) return []
  const seen = new Set<string>()
  const next: string[] = []
  for (const item of rawItems) {
    if (typeof item !== 'string') continue
    const cleaned = normalizeSearchQuery(item)
    if (!cleaned) continue
    const folded = foldVietnamese(cleaned)
    if (seen.has(folded)) continue
    seen.add(folded)
    next.push(cleaned)
    if (next.length >= MAX_RECENT_SEARCHES) break
  }
  if (storage) {
    try {
      storage.setItem(key, JSON.stringify(next))
    } catch {
      // Ignore quota errors
    }
  }
  return next
}

export function clearRecentSearches(
  accountId?: string | number | null,
  storage: Pick<Storage, 'removeItem'> | null = getSessionStorage(),
): void {
  const key = getRecentStorageKey(accountId)
  if (!key || !storage) return
  try {
    storage.removeItem(key)
  } catch {
    // Ignore storage errors
  }
}

export function clearAllRecentSearches(
  storage: Pick<Storage, 'length' | 'key' | 'removeItem'> | null = getSessionStorage(),
): void {
  if (!storage) return
  try {
    const keys: string[] = []
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i)
      if (k && k.startsWith(RECENT_STORAGE_PREFIX)) {
        keys.push(k)
      }
    }
    keys.forEach((k) => storage.removeItem(k))
  } catch {
    // Ignore storage errors
  }
}

export function mergeUniqueById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  if (incoming.length === 0) return existing
  const seen = new Set(existing.map((item) => item.id))
  const additions = incoming.filter((item) => {
    if (!item?.id || seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })
  return additions.length > 0 ? [...existing, ...additions] : existing
}
