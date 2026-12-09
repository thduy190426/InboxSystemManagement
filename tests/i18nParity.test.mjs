import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const viPath = path.resolve('src/locales/vi.json')
const enPath = path.resolve('src/locales/en.json')

function flattenLeafEntries(obj, prefix = '') {
  const entries = new Map()
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      for (const [childKey, childVal] of flattenLeafEntries(value, fullKey)) {
        entries.set(childKey, childVal)
      }
    } else {
      entries.set(fullKey, value)
    }
  }
  return entries
}

function extractPlaceholders(text) {
  if (typeof text !== 'string') return []
  return [...text.matchAll(/\{\{\s*([^}\s]+)\s*\}\}/g)].map((m) => m[1]).sort()
}

describe('i18n locale parity (vi.json <-> en.json)', () => {
  it('parses cleanly and shares identical leaf key paths and interpolation placeholders', () => {
    const vi = JSON.parse(fs.readFileSync(viPath, 'utf8'))
    const en = JSON.parse(fs.readFileSync(enPath, 'utf8'))

    const viMap = flattenLeafEntries(vi)
    const enMap = flattenLeafEntries(en)

    const missingInEn = [...viMap.keys()].filter((k) => !enMap.has(k))
    const missingInVi = [...enMap.keys()].filter((k) => !viMap.has(k))

    assert.deepEqual(missingInEn, [], `Keys in vi.json missing from en.json: ${missingInEn.join(', ')}`)
    assert.deepEqual(missingInVi, [], `Keys in en.json missing from vi.json: ${missingInVi.join(', ')}`)

    for (const [key, viVal] of viMap.entries()) {
      const enVal = enMap.get(key)
      assert.equal(typeof viVal, 'string', `Expected string value in vi.json for "${key}"`)
      assert.equal(typeof enVal, 'string', `Expected string value in en.json for "${key}"`)
      assert.ok(viVal.trim().length > 0, `Empty value in vi.json for "${key}"`)
      assert.ok(enVal.trim().length > 0, `Empty value in en.json for "${key}"`)
      assert.deepEqual(
        extractPlaceholders(viVal),
        extractPlaceholders(enVal),
        `Placeholder mismatch for key "${key}"`,
      )
    }
  })
})
