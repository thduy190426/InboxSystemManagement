import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSearchPath,
  clearAllRecentSearches,
  clearRecentSearches,
  foldVietnamese,
  loadRecentSearches,
  mergeUniqueById,
  normalizeSearchQuery,
  parseSearchTab,
  readSearchQueryFromLocation,
  removeRecentSearch,
  saveRecentSearch,
} from '../src/utils/searchUtils.ts'

function createMemoryStorage() {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null
    },
    getItem(k: string) {
      return map.get(k) ?? null
    },
    setItem(k: string, v: string) {
      map.set(k, v)
    },
    removeItem(k: string) {
      map.delete(k)
    },
  }
}

describe('searchUtils', () => {
  it('normalizes whitespace and folds Vietnamese accents including đ/Đ', () => {
    assert.equal(normalizeSearchQuery('  NGUYEN   hoang duy  '), 'NGUYEN hoang duy')
    assert.equal(normalizeSearchQuery('   '), '')
    assert.equal(foldVietnamese('Nguyễn Hoàng Duy'), 'nguyen hoang duy')
    assert.equal(foldVietnamese('Cuối tuần ở Đà Lạt'), 'cuoi tuan o da lat')
    assert.equal(foldVietnamese('đường Đinh Bộ Lĩnh'), 'duong dinh bo linh')
  })

  it('parses and builds /search URLs consistently', () => {
    assert.equal(parseSearchTab('people'), 'people')
    assert.equal(parseSearchTab('POSTS'), 'posts')
    assert.equal(parseSearchTab('CHATS'), 'chats')
    assert.equal(parseSearchTab('unknown'), 'all')

    assert.equal(buildSearchPath('da lat', 'posts'), '/search?q=da+lat&tab=posts')
    assert.equal(buildSearchPath('an', 'all'), '/search?q=an')
    assert.equal(buildSearchPath('   ', 'posts'), '/search?tab=posts')

    assert.deepEqual(
      readSearchQueryFromLocation({ search: '?q=da+lat&tab=posts' }),
      { q: 'da lat', tab: 'posts' },
    )
    assert.deepEqual(
      readSearchQueryFromLocation({ search: '?q=  An  &tab=video' }),
      { q: 'An', tab: 'all' },
    )
  })

  it('stores up to 5 recent searches per account, dedupes case/accent-insensitively, and isolates accounts', () => {
    const storage = createMemoryStorage()

    saveRecentSearch('acc-1', 'Đà Lạt', storage)
    saveRecentSearch('acc-1', 'An Nhiên', storage)
    saveRecentSearch('acc-1', 'Minh An', storage)
    saveRecentSearch('acc-1', 'da lat', storage) // dedupe & move to top
    assert.deepEqual(loadRecentSearches('acc-1', storage), ['da lat', 'Minh An', 'An Nhiên'])

    saveRecentSearch('acc-1', 'bài viết 1', storage)
    saveRecentSearch('acc-1', 'bài viết 2', storage)
    saveRecentSearch('acc-1', 'bài viết 3', storage)
    assert.equal(loadRecentSearches('acc-1', storage).length, 5)
    assert.equal(loadRecentSearches('acc-1', storage)[0], 'bài viết 3')

    // Isolated per account
    assert.deepEqual(loadRecentSearches('acc-2', storage), [])
    saveRecentSearch('acc-2', 'Sài Gòn', storage)
    assert.deepEqual(loadRecentSearches('acc-2', storage), ['Sài Gòn'])

    // Remove single item (accent-insensitive)
    removeRecentSearch('acc-1', 'bài viết 2', storage)
    assert.equal(loadRecentSearches('acc-1', storage).includes('bài viết 2'), false)

    // Clear single account does not affect another
    clearRecentSearches('acc-1', storage)
    assert.deepEqual(loadRecentSearches('acc-1', storage), [])
    assert.deepEqual(loadRecentSearches('acc-2', storage), ['Sài Gòn'])

    // Logout clears all recent searches
    clearAllRecentSearches(storage)
    assert.deepEqual(loadRecentSearches('acc-2', storage), [])
  })

  it('merges paginated items without duplicate IDs', () => {
    const existing = [
      { id: '1', label: 'a' },
      { id: '2', label: 'b' },
    ]
    const incoming = [
      { id: '2', label: 'b-updated' },
      { id: '3', label: 'c' },
    ]
    assert.deepEqual(mergeUniqueById(existing, incoming), [
      { id: '1', label: 'a' },
      { id: '2', label: 'b' },
      { id: '3', label: 'c' },
    ])
  })
})
