import test from 'node:test'
import assert from 'node:assert/strict'
import {
  scanZipBufferForDangerousEntries,
  validateAttachmentHeaderBytes,
  validateAttachmentMetadata,
} from '../src/utils/attachmentValidation.ts'

const MAX = 10 * 1024 * 1024
const neverBlocked = () => false

test('validateAttachmentMetadata: separates image mode and file mode strictly', () => {
  assert.deepEqual(
    validateAttachmentMetadata(
      { name: 'photo.png', type: 'image/png', size: 1024 },
      { mode: 'image', maxBytes: MAX, isFileBlocked: neverBlocked },
    ),
    { ok: true, kind: 'image' },
  )

  assert.equal(
    validateAttachmentMetadata(
      { name: 'report.pdf', type: 'application/pdf', size: 1024 },
      { mode: 'image', maxBytes: MAX, isFileBlocked: neverBlocked },
    ).ok,
    false,
  )

  assert.deepEqual(
    validateAttachmentMetadata(
      { name: 'report.pdf', type: 'application/pdf', size: 1024 },
      { mode: 'file', maxBytes: MAX, isFileBlocked: neverBlocked },
    ),
    { ok: true, kind: 'file' },
  )

  assert.equal(
    validateAttachmentMetadata(
      { name: 'photo.png', type: 'image/png', size: 1024 },
      { mode: 'file', maxBytes: MAX, isFileBlocked: neverBlocked },
    ).ok,
    false,
  )
})

test('validateAttachmentMetadata: blocks double extensions, bidi spoofing, macros, and MIME mismatch', () => {
  for (const name of [
    'invoice.pdf.exe',
    'photo.php.jpg',
    'script.js',
    'vector.svg',
    'macro.xlsm',
    'bait\u202Egpj.exe',
    'evil.hta',
  ]) {
    const res = validateAttachmentMetadata(
      { name, type: '', size: 512 },
      { mode: 'any', maxBytes: MAX, isFileBlocked: neverBlocked },
    )
    assert.equal(res.ok, false, `expected ${name} to be blocked`)
  }

  assert.deepEqual(
    validateAttachmentMetadata(
      { name: 'photo.jpg', type: 'application/pdf', size: 512 },
      { mode: 'any', maxBytes: MAX, isFileBlocked: neverBlocked },
    ),
    { ok: false, code: 'mime_mismatch', fileName: 'photo.jpg' },
  )
})

test('validateAttachmentHeaderBytes: blocks executables, spoofed signatures, and XSS text', () => {
  // Windows PE MZ disguised as PDF
  const mzBytes = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00])
  assert.deepEqual(validateAttachmentHeaderBytes('fake.pdf', mzBytes), {
    ok: false,
    code: 'dangerous_content',
    fileName: 'fake.pdf',
  })

  // Random bytes disguised as PNG
  const badPng = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05])
  assert.deepEqual(validateAttachmentHeaderBytes('fake.png', badPng), {
    ok: false,
    code: 'invalid_signature',
    fileName: 'fake.png',
  })

  // Real PNG header
  const realPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  assert.deepEqual(validateAttachmentHeaderBytes('real.png', realPng), { ok: true, kind: 'image' })

  // XSS inside .txt
  const xssTxt = new TextEncoder().encode('<script>alert(1)</script>')
  assert.deepEqual(validateAttachmentHeaderBytes('notes.txt', xssTxt), {
    ok: false,
    code: 'dangerous_content',
    fileName: 'notes.txt',
  })

  // Safe text
  const safeTxt = new TextEncoder().encode('Meeting notes for Friday')
  assert.deepEqual(validateAttachmentHeaderBytes('notes.txt', safeTxt), { ok: true, kind: 'file' })
})

test('scanZipBufferForDangerousEntries: flags archives containing executables', () => {
  const entryName = new TextEncoder().encode('setup.exe')
  const zip = new Uint8Array(30 + entryName.length)
  // Local file header signature PK\x03\x04
  zip[0] = 0x50
  zip[1] = 0x4b
  zip[2] = 0x03
  zip[3] = 0x04
  // filename length at offset 26..27
  zip[26] = entryName.length
  zip[27] = 0
  zip.set(entryName, 30)

  assert.equal(scanZipBufferForDangerousEntries(zip), true)
  assert.deepEqual(validateAttachmentHeaderBytes('bundle.zip', zip), {
    ok: false,
    code: 'dangerous_archive_entry',
    fileName: 'bundle.zip',
  })
})

test('validateAttachmentMetadata: accepts live-recorded MediaRecorder MIME types with codec parameters', () => {
  assert.deepEqual(
    validateAttachmentMetadata(
      { name: 'video-message-1700000000.webm', type: 'video/webm;codecs=vp9,opus', size: 128000 },
      { mode: 'any', maxBytes: MAX, isFileBlocked: neverBlocked },
    ),
    { ok: true, kind: 'video' },
  )
  assert.deepEqual(
    validateAttachmentMetadata(
      { name: 'audio-message-1700000000.webm', type: 'audio/webm;codecs=opus', size: 64000 },
      { mode: 'any', maxBytes: MAX, isFileBlocked: neverBlocked },
    ),
    { ok: true, kind: 'video' },
  )
  assert.deepEqual(
    validateAttachmentMetadata(
      { name: 'video-message-1700000001.webm', type: 'video/x-matroska;codecs=avc1,opus', size: 128000 },
      { mode: 'any', maxBytes: MAX, isFileBlocked: neverBlocked },
    ),
    { ok: true, kind: 'video' },
  )
})
