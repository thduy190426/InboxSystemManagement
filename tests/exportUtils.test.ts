import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCsvContent,
  buildXlsxBytes,
  columnIndexToLetter,
  crc32,
  sanitizeExportFilename,
  sanitizeSheetName,
} from '../src/utils/exportUtils.ts'

function parseZipStore(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const decoder = new TextDecoder()
  const entries = new Map<string, Uint8Array>()
  let offset = 0

  while (offset + 4 <= bytes.length) {
    const sig = view.getUint32(offset, true)
    if (sig === 0x02014b50) break // Central directory reached
    assert.equal(sig, 0x04034b50, `Expected local file header signature at ${offset}`)
    const flags = view.getUint16(offset + 6, true)
    const method = view.getUint16(offset + 8, true)
    const expectedCrc = view.getUint32(offset + 14, true)
    const compSize = view.getUint32(offset + 18, true)
    const uncompSize = view.getUint32(offset + 22, true)
    const nameLen = view.getUint16(offset + 26, true)
    const extraLen = view.getUint16(offset + 28, true)

    assert.equal(flags & 0x0800, 0x0800, 'Expected UTF-8 flag')
    assert.equal(method, 0, 'Expected STORE method')
    assert.equal(compSize, uncompSize, 'Expected equal compressed/uncompressed size')

    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen))
    const payload = bytes.subarray(offset + 30 + nameLen + extraLen, offset + 30 + nameLen + extraLen + compSize)
    assert.equal(crc32(payload), expectedCrc, `CRC32 mismatch for ${name}`)

    entries.set(name, payload)
    offset += 30 + nameLen + extraLen + compSize
  }

  // Verify central directory + EOCD signature exist
  assert.equal(view.getUint32(offset, true), 0x02014b50, 'Expected central directory header')
  assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50, 'Expected EOCD signature')
  assert.equal(view.getUint16(bytes.length - 22 + 10, true), entries.size, 'Expected matching entry count in EOCD')

  return entries
}

test('columnIndexToLetter handles single and multi-letter Excel columns', () => {
  assert.equal(columnIndexToLetter(0), 'A')
  assert.equal(columnIndexToLetter(25), 'Z')
  assert.equal(columnIndexToLetter(26), 'AA')
  assert.equal(columnIndexToLetter(27), 'AB')
  assert.equal(columnIndexToLetter(51), 'AZ')
  assert.equal(columnIndexToLetter(52), 'BA')
})

test('sanitizeExportFilename and sanitizeSheetName strip invalid characters', () => {
  assert.equal(sanitizeExportFilename('users:export/2026?.csv', 'xlsx'), 'users_export_2026_.xlsx')
  assert.equal(sanitizeExportFilename('bao cao nguoi dung', 'csv'), 'bao_cao_nguoi_dung.csv')
  assert.equal(sanitizeExportFilename('', 'xlsx'), 'export.xlsx')
  assert.equal(sanitizeSheetName('Users: [2026] * / ?'), 'Users   2026')
  assert.equal(sanitizeSheetName(''), 'Sheet1')
})

test('buildCsvContent uses CRLF, escapes quotes, strips control chars, and blocks formula injection', () => {
  const csv = buildCsvContent(
    ['ID', 'Tên', 'Ghi chú'],
    [
      ['u1', 'Nguyễn "Văn" A', 'hello, world\nline2'],
      ['u2', '=HYPERLINK("http://evil")', '+84912345678'],
      ['u3', 'Bad\u0000Control\u0007Char', null],
    ],
  )

  const lines = csv.split('\r\n')
  assert.equal(lines[0], '"ID","Tên","Ghi chú"')
  assert.equal(lines[1], '"u1","Nguyễn ""Văn"" A","hello, world\nline2"')
  assert.equal(lines[2], '"u2","\'=HYPERLINK(""http://evil"")","\'+84912345678"')
  assert.equal(lines[3], '"u3","BadControlChar",""')
})

test('buildXlsxBytes generates a valid OOXML ZIP with valid CRC32 and Vietnamese UTF-8 content', () => {
  const bytes = buildXlsxBytes(
    'Danh sách người dùng',
    ['ID', 'Họ tên', 'Email', 'Số điện thoại', 'Tuổi', 'Ghi chú'],
    [
      ['usr-1', 'Nguyễn Hoàng Duy', 'duy@example.com', '0912345678', 20, 'Khách hàng <VIP> & "Pro"'],
      ['usr-2', '=cmd|calc', '+84987654321', '0987654321', null, 'Có\u0000dấu tiếng Việt'],
    ],
  )

  const entries = parseZipStore(bytes)
  assert.deepEqual(
    Array.from(entries.keys()).sort(),
    [
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
    ].sort(),
  )

  const decoder = new TextDecoder()
  const workbookXml = decoder.decode(entries.get('xl/workbook.xml'))
  const sheetXml = decoder.decode(entries.get('xl/worksheets/sheet1.xml'))

  assert.match(workbookXml, /name="Danh sách người dùng"/)
  // Vietnamese accents preserved
  assert.match(sheetXml, /Nguyễn Hoàng Duy/)
  // Leading zero phone kept as inline string
  assert.match(sheetXml, /<c r="D2" s="2" t="inlineStr"><is><t>0912345678<\/t><\/is><\/c>/)
  // Real finite number written as numeric cell
  assert.match(sheetXml, /<c r="E2" s="2"><v>20<\/v><\/c>/)
  // XML special chars properly escaped
  assert.match(sheetXml, /Khách hàng &lt;VIP&gt; &amp; &quot;Pro&quot;/)
  // Formula injection neutralized
  assert.match(sheetXml, /&apos;=cmd\|calc/)
  // Control char stripped
  assert.match(sheetXml, /Códấu tiếng Việt/)
  // AutoFilter & frozen header pane present
  assert.match(sheetXml, /<autoFilter ref="A1:F3"\/>/)
  assert.match(sheetXml, /state="frozen"/)
})

test('buildXlsxBytes handles empty dataset and >26 columns cleanly', () => {
  const headers = Array.from({ length: 28 }, (_, i) => `Col ${i + 1}`)
  const bytes = buildXlsxBytes('Wide', headers, [])
  const entries = parseZipStore(bytes)
  const sheetXml = new TextDecoder().decode(entries.get('xl/worksheets/sheet1.xml'))
  assert.match(sheetXml, /<dimension ref="A1:AB1"\/>/)
  assert.match(sheetXml, /<autoFilter ref="A1:AB1"\/>/)
})
