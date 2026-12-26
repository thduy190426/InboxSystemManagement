import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BANNED_WORDS_MAX_COUNT,
  BLOCKED_EXT_MAX_COUNT,
  validateBannedWordsInput,
  validateBlockedExtensionsInput,
} from '../src/utils/moderationValidation.ts'

test('validateBannedWordsInput: rejects empty and whitespace-only strings', () => {
  assert.equal(validateBannedWordsInput('', []).reason, 'empty')
  assert.equal(validateBannedWordsInput('   ', ['spam']).reason, 'empty')
  assert.equal(validateBannedWordsInput(', ,', []).reason, 'invalid_format')
})

test('validateBannedWordsInput: enforces length, character, duplicate, and count limits', () => {
  assert.equal(validateBannedWordsInput('a', []).reason, 'too_short')
  assert.equal(validateBannedWordsInput('a'.repeat(51), []).reason, 'too_long')
  assert.equal(validateBannedWordsInput('***', []).reason, 'invalid_format')
  assert.equal(validateBannedWordsInput('SPAM', ['spam', 'scam']).reason, 'duplicate')

  const validSingle = validateBannedWordsInput('  Lừa   Đảo  ', ['spam'])
  assert.equal(validSingle.isValid, true)
  assert.deepEqual(validSingle.normalizedItems, ['lừa đảo'])

  const validBatch = validateBannedWordsInput('badword, spam, Another Word, badword', ['spam'])
  assert.equal(validBatch.isValid, true)
  assert.deepEqual(validBatch.normalizedItems, ['badword', 'another word'])

  const fullList = Array.from({ length: BANNED_WORDS_MAX_COUNT }, (_, idx) => `word${idx}`)
  assert.equal(validateBannedWordsInput('extra', fullList).reason, 'limit_exceeded')
})

test('validateBlockedExtensionsInput: validates file extension formats and normalization', () => {
  assert.equal(validateBlockedExtensionsInput('', []).reason, 'empty')
  assert.equal(validateBlockedExtensionsInput('.', []).reason, 'invalid_format')
  assert.equal(validateBlockedExtensionsInput('..exe', []).reason, 'invalid_format')
  assert.equal(validateBlockedExtensionsInput('.tar.gz', []).reason, 'invalid_format')
  assert.equal(validateBlockedExtensionsInput('my file', []).reason, 'invalid_format')
  assert.equal(validateBlockedExtensionsInput('.exe!', []).reason, 'invalid_format')
  assert.equal(validateBlockedExtensionsInput('.abcdefghijklmnop', []).reason, 'too_long')
  assert.equal(validateBlockedExtensionsInput('EXE', ['.exe', '.bat']).reason, 'duplicate')

  const valid = validateBlockedExtensionsInput('php, .PS1, .7z, php', ['.exe'])
  assert.equal(valid.isValid, true)
  assert.deepEqual(valid.normalizedItems, ['.php', '.ps1', '.7z'])

  const fullList = Array.from({ length: BLOCKED_EXT_MAX_COUNT }, (_, idx) => `.ext${idx}`)
  assert.equal(validateBlockedExtensionsInput('.newext', fullList).reason, 'limit_exceeded')
})
