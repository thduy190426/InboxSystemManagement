export type ExportCell = string | number | boolean | null | undefined

const UTF8_BOM = new Uint8Array([0xef, 0xbb, 0xbf])
const XML_CONTROL_CHARS_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/
const INVALID_FILENAME_CHARS_RE = /[<>:"/\\|?*\u0000-\u001f]+/g
const INVALID_SHEET_NAME_CHARS_RE = /[\[\]:*?/\\]/g

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

export function stripXmlControlChars(text: string): string {
  return text.replace(XML_CONTROL_CHARS_RE, '')
}

export function escapeXml(text: string): string {
  return stripXmlControlChars(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export function neutralizeSpreadsheetFormula(text: string): string {
  if (FORMULA_PREFIX_RE.test(text)) {
    return `'${text}`
  }
  return text
}

export function sanitizeExportFilename(filename: string, ext: 'csv' | 'xlsx'): string {
  const cleaned = (filename || `export.${ext}`)
    .trim()
    .replace(INVALID_FILENAME_CHARS_RE, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^\.+|\.+$/g, '')
  const suffix = `.${ext}`
  const base = cleaned.toLowerCase().endsWith(suffix)
    ? cleaned.slice(0, -suffix.length)
    : cleaned.replace(/\.(csv|xlsx|xls)$/i, '')
  return `${base || 'export'}${suffix}`
}

export function sanitizeSheetName(name: string): string {
  const cleaned = stripXmlControlChars(name || 'Sheet1')
    .replace(INVALID_SHEET_NAME_CHARS_RE, ' ')
    .trim()
    .slice(0, 31)
  return cleaned || 'Sheet1'
}

export function columnIndexToLetter(index: number): string {
  let n = index
  let result = ''
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result
    n = Math.floor(n / 26) - 1
  }
  return result
}

export function buildCsvContent(headers: string[], data: ExportCell[][]): string {
  const processCell = (cell: ExportCell): string => {
    if (cell === null || cell === undefined) return '""'
    const raw = typeof cell === 'boolean' ? (cell ? 'true' : 'false') : String(cell)
    const sanitized = neutralizeSpreadsheetFormula(stripXmlControlChars(raw))
    return `"${sanitized.replace(/"/g, '""')}"`
  }

  return [
    headers.map(processCell).join(','),
    ...data.map((row) => headers.map((_, colIdx) => processCell(row[colIdx])).join(',')),
  ].join('\r\n')
}

function formatXlsxCell(cell: ExportCell, colLetter: string, rowNumber: number, styleIndex: number): string {
  const ref = `${colLetter}${rowNumber}`
  if (cell === null || cell === undefined || cell === '') {
    return `<c r="${ref}" s="${styleIndex}" t="inlineStr"><is><t></t></is></c>`
  }
  if (typeof cell === 'number' && Number.isFinite(cell)) {
    return `<c r="${ref}" s="${styleIndex}"><v>${cell}</v></c>`
  }
  const raw = typeof cell === 'boolean' ? (cell ? 'true' : 'false') : String(cell)
  const safe = escapeXml(neutralizeSpreadsheetFormula(raw))
  const preserveSpace = /^\s|\s$|\n|\r/.test(safe) ? ' xml:space="preserve"' : ''
  return `<c r="${ref}" s="${styleIndex}" t="inlineStr"><is><t${preserveSpace}>${safe}</t></is></c>`
}

function computeColumnWidths(headers: string[], data: ExportCell[][]): number[] {
  return headers.map((header, colIdx) => {
    let maxLen = Array.from(header).length
    for (const row of data) {
      const value = row[colIdx]
      if (value === null || value === undefined) continue
      const lines = String(value).split(/\r?\n/)
      for (const line of lines) {
        const len = Array.from(line).length
        if (len > maxLen) maxLen = len
      }
    }
    // Padding for font metrics and filter arrow on header
    return Math.max(12, Math.min(48, Math.ceil(maxLen * 1.15) + 4))
  })
}

function writeUint16LE(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value & 0xffff, true)
}

function writeUint32LE(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value >>> 0, true)
}

type ZipEntry = {
  name: string
  data: Uint8Array
}

function buildZipStore(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder()
  const prepared = entries.map((entry) => {
    const nameBytes = encoder.encode(entry.name)
    return {
      nameBytes,
      data: entry.data,
      crc: crc32(entry.data),
      offset: 0,
    }
  })

  let totalLocalSize = 0
  let centralDirSize = 0
  for (const item of prepared) {
    item.offset = totalLocalSize
    totalLocalSize += 30 + item.nameBytes.length + item.data.length
    centralDirSize += 46 + item.nameBytes.length
  }

  const totalSize = totalLocalSize + centralDirSize + 22
  const out = new Uint8Array(totalSize)
  const view = new DataView(out.buffer)

  // Local file headers + payloads (STORE method = 0, UTF-8 flag = 0x0800)
  let pos = 0
  for (const item of prepared) {
    writeUint32LE(view, pos, 0x04034b50) // Local file header signature
    writeUint16LE(view, pos + 4, 20) // Version needed
    writeUint16LE(view, pos + 6, 0x0800) // General purpose bit flag (UTF-8)
    writeUint16LE(view, pos + 8, 0) // Compression method: store
    writeUint16LE(view, pos + 10, 0) // Mod time
    writeUint16LE(view, pos + 12, 0x5421) // Mod date (2022-01-01)
    writeUint32LE(view, pos + 14, item.crc)
    writeUint32LE(view, pos + 18, item.data.length)
    writeUint32LE(view, pos + 22, item.data.length)
    writeUint16LE(view, pos + 26, item.nameBytes.length)
    writeUint16LE(view, pos + 28, 0) // Extra field length
    out.set(item.nameBytes, pos + 30)
    pos += 30 + item.nameBytes.length
    out.set(item.data, pos)
    pos += item.data.length
  }

  // Central directory headers
  const centralDirOffset = pos
  for (const item of prepared) {
    writeUint32LE(view, pos, 0x02014b50) // Central directory signature
    writeUint16LE(view, pos + 4, 20) // Version made by
    writeUint16LE(view, pos + 6, 20) // Version needed
    writeUint16LE(view, pos + 8, 0x0800) // UTF-8 flag
    writeUint16LE(view, pos + 10, 0) // Compression: store
    writeUint16LE(view, pos + 12, 0) // Mod time
    writeUint16LE(view, pos + 14, 0x5421) // Mod date
    writeUint32LE(view, pos + 16, item.crc)
    writeUint32LE(view, pos + 20, item.data.length)
    writeUint32LE(view, pos + 24, item.data.length)
    writeUint16LE(view, pos + 28, item.nameBytes.length)
    writeUint16LE(view, pos + 30, 0) // Extra length
    writeUint16LE(view, pos + 32, 0) // Comment length
    writeUint16LE(view, pos + 34, 0) // Disk start
    writeUint16LE(view, pos + 36, 0) // Internal attrs
    writeUint32LE(view, pos + 38, 0) // External attrs
    writeUint32LE(view, pos + 42, item.offset)
    out.set(item.nameBytes, pos + 46)
    pos += 46 + item.nameBytes.length
  }

  // End of central directory record
  writeUint32LE(view, pos, 0x06054b50)
  writeUint16LE(view, pos + 4, 0)
  writeUint16LE(view, pos + 6, 0)
  writeUint16LE(view, pos + 8, prepared.length)
  writeUint16LE(view, pos + 10, prepared.length)
  writeUint32LE(view, pos + 12, centralDirSize)
  writeUint32LE(view, pos + 16, centralDirOffset)
  writeUint16LE(view, pos + 20, 0)

  return out
}

export function buildXlsxBytes(
  sheetName: string,
  headers: string[],
  data: ExportCell[][],
): Uint8Array {
  const safeSheetName = sanitizeSheetName(sheetName)
  const colLetters = headers.map((_, idx) => columnIndexToLetter(idx))
  const lastCol = colLetters[colLetters.length - 1] || 'A'
  const lastRow = Math.max(1, data.length + 1)
  const widths = computeColumnWidths(headers, data)

  const colsXml = widths
    .map((width, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`)
    .join('')

  const headerRowXml = `<row r="1" ht="24" customHeight="1">${headers
    .map((header, idx) => formatXlsxCell(header, colLetters[idx], 1, 1))
    .join('')}</row>`

  const bodyRowsXml = data
    .map((row, rowIdx) => {
      const excelRowNum = rowIdx + 2
      const styleIdx = rowIdx % 2 === 1 ? 3 : 2
      const cellsXml = headers
        .map((_, colIdx) => formatXlsxCell(row[colIdx], colLetters[colIdx], excelRowNum, styleIdx))
        .join('')
      return `<row r="${excelRowNum}" ht="20" customHeight="1">${cellsXml}</row>`
    })
    .join('')

  const worksheetXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<dimension ref="A1:${lastCol}${lastRow}"/>` +
    '<sheetViews><sheetView workbookViewId="0">' +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '</sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="20"/>' +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${headerRowXml}${bodyRowsXml}</sheetData>` +
    `<autoFilter ref="A1:${lastCol}${lastRow}"/>` +
    '</worksheet>'

  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2">' +
    '<font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
    '</fonts>' +
    '<fills count="4">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="2">' +
    '<border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border>' +
    '<left style="thin"><color rgb="FFCBD5E1"/></left>' +
    '<right style="thin"><color rgb="FFCBD5E1"/></right>' +
    '<top style="thin"><color rgb="FFCBD5E1"/></top>' +
    '<bottom style="thin"><color rgb="FFCBD5E1"/></bottom>' +
    '<diagonal/>' +
    '</border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="4">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" horizontal="left" wrapText="1"/></xf>' +
    '<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>' +
    '<xf numFmtId="49" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>' +
    '</cellXfs>' +
    '</styleSheet>'

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets><sheet name="${escapeXml(safeSheetName)}" sheetId="1" r:id="rId1"/></sheets>` +
    '</workbook>'

  const workbookRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>'

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>'

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '</Types>'

  const encoder = new TextEncoder()
  return buildZipStore([
    { name: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { name: '_rels/.rels', data: encoder.encode(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRelsXml) },
    { name: 'xl/styles.xml', data: encoder.encode(stylesXml) },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(worksheetXml) },
  ])
}

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.setAttribute('href', url)
  link.setAttribute('download', filename)
  link.style.visibility = 'hidden'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportToCSV(filename: string, headers: string[], data: ExportCell[][]) {
  const safeName = sanitizeExportFilename(filename, 'csv')
  const csvContent = buildCsvContent(headers, data)
  const blob = new Blob([UTF8_BOM, csvContent], { type: 'text/csv;charset=utf-8;' })
  triggerBrowserDownload(blob, safeName)
}

export function exportToExcel(
  filename: string,
  headers: string[],
  data: ExportCell[][],
  options?: { sheetName?: string },
) {
  const safeName = sanitizeExportFilename(filename, 'xlsx')
  const bytes = buildXlsxBytes(options?.sheetName || 'Data', headers, data)
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  triggerBrowserDownload(blob, safeName)
}
