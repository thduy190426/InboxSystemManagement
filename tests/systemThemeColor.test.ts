import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getSystemThemeStorageKey,
  normalizeThemeHexColor,
  readSystemThemeColor,
  resolveActiveSystemThemeColor,
  SYSTEM_THEME_COLOR_SWATCHES,
  writeSystemThemeColor,
} from '../src/utils/systemThemeColor.ts'

function createMemoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
  }
}

test('normalizeThemeHexColor validates strict 6-digit hex colors only', () => {
  assert.equal(normalizeThemeHexColor('#DB2777'), '#db2777')
  assert.equal(normalizeThemeHexColor('  #2563eb '), '#2563eb')
  assert.equal(normalizeThemeHexColor('#fff'), null)
  assert.equal(normalizeThemeHexColor('red; background: url(x)'), null)
  assert.equal(normalizeThemeHexColor(null), null)
})

test('read/writeSystemThemeColor scopes per user and clears on reset', () => {
  const storage = createMemoryStorage()
  assert.equal(getSystemThemeStorageKey('u-1'), 'inbox_system_theme_color:u-1')
  assert.equal(getSystemThemeStorageKey(''), null)

  writeSystemThemeColor('u-1', '#DB2777', storage)
  assert.equal(readSystemThemeColor('u-1', storage), '#db2777')
  assert.equal(readSystemThemeColor('u-2', storage), null)

  writeSystemThemeColor('u-1', null, storage)
  assert.equal(readSystemThemeColor('u-1', storage), null)
})

test('SYSTEM_THEME_COLOR_SWATCHES includes default null and valid unique 6-digit hex colors', () => {
  assert.equal(SYSTEM_THEME_COLOR_SWATCHES[0]?.value, null)
  const hexes = SYSTEM_THEME_COLOR_SWATCHES.slice(1).map((s) => s.value)
  assert.equal(new Set(hexes).size, hexes.length)
  for (const hex of hexes) {
    assert.equal(normalizeThemeHexColor(hex), hex)
  }
})

test('resolveActiveSystemThemeColor prefers stored system color then conversation fallback', () => {
  assert.equal(resolveActiveSystemThemeColor('#2563eb', '#db2777'), '#2563eb')
  assert.equal(resolveActiveSystemThemeColor(null, '#db2777'), '#db2777')
  assert.equal(resolveActiveSystemThemeColor('invalid', '#059669'), '#059669')
  assert.equal(resolveActiveSystemThemeColor(null, null), null)
})
