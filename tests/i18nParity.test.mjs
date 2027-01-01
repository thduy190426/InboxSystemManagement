import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const viDir = path.resolve('src/locales/vi')
const enDir = path.resolve('src/locales/en')

function loadLocaleTree(dir) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
  const merged = {}
  for (const file of files) {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
    const ns = file.slice(0, -5)
    if (ns === 'boot') {
      Object.assign(merged, parsed)
    } else {
      merged[ns] = parsed
    }
  }
  return { files, merged }
}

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

describe('i18n locale parity (src/locales/vi/* <-> src/locales/en/*)', () => {
  it('parses cleanly and shares identical namespace files, leaf key paths, and interpolation placeholders', () => {
    const { files: viFiles, merged: vi } = loadLocaleTree(viDir)
    const { files: enFiles, merged: en } = loadLocaleTree(enDir)

    assert.deepEqual(viFiles, enFiles, 'Namespace file list mismatch between vi/ and en/')
    assert.ok(viFiles.length >= 12, 'Expected split namespace files including boot.json')

    const viMap = flattenLeafEntries(vi)
    const enMap = flattenLeafEntries(en)

    const missingInEn = [...viMap.keys()].filter((k) => !enMap.has(k))
    const missingInVi = [...enMap.keys()].filter((k) => !viMap.has(k))

    assert.deepEqual(missingInEn, [], `Keys in vi locales missing from en locales: ${missingInEn.join(', ')}`)
    assert.deepEqual(missingInVi, [], `Keys in en locales missing from vi locales: ${missingInVi.join(', ')}`)

    for (const [key, viVal] of viMap.entries()) {
      const enVal = enMap.get(key)
      assert.equal(typeof viVal, 'string', `Expected string value in vi locales for "${key}"`)
      assert.equal(typeof enVal, 'string', `Expected string value in en locales for "${key}"`)
      assert.ok(viVal.trim().length > 0, `Empty value in vi locales for "${key}"`)
      assert.ok(enVal.trim().length > 0, `Empty value in en locales for "${key}"`)
      assert.deepEqual(
        extractPlaceholders(viVal),
        extractPlaceholders(enVal),
        `Placeholder mismatch for key "${key}"`,
      )
    }
  })
})
