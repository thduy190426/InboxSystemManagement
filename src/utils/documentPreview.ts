export type DocumentPreviewKind = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'legacy-office'

export type DocumentPreviewMeta = {
  kind: DocumentPreviewKind
  badge: string
  isOoxml: boolean
  isPdf: boolean
  isLegacyOffice: boolean
}

export type DocumentSupportReason =
  | 'no_pdf_viewer'
  | 'mobile_pdf_limited'
  | 'no_ooxml_support'
  | 'legacy_binary_format'

export type DocumentPreviewSupport = {
  supported: boolean
  reason?: DocumentSupportReason
}

export type DocumentLoadErrorCode =
  | 'invalid_url'
  | 'too_large'
  | 'encrypted'
  | 'corrupt'
  | 'not_supported'
  | 'network'

export class DocumentPreviewError extends Error {
  code: DocumentLoadErrorCode

  constructor(code: DocumentLoadErrorCode, message?: string) {
    super(message || code)
    this.name = 'DocumentPreviewError'
    this.code = code
  }
}

export const MAX_PDF_PREVIEW_BYTES = 25 * 1024 * 1024
export const MAX_OFFICE_PREVIEW_BYTES = 15 * 1024 * 1024
export const MAX_ZIP_ENTRIES = 250
export const MAX_ZIP_ENTRY_BYTES = 4 * 1024 * 1024
export const MAX_ZIP_TOTAL_BYTES = 12 * 1024 * 1024
export const MAX_DOCX_BLOCKS = 400
export const MAX_XLSX_SHEETS = 10
export const MAX_XLSX_ROWS = 120
export const MAX_XLSX_COLS = 30
export const MAX_PPTX_SLIDES = 50

const DOC_EXTENSIONS = new Map<string, DocumentPreviewMeta>([
  ['pdf', { kind: 'pdf', badge: 'PDF', isOoxml: false, isPdf: true, isLegacyOffice: false }],
  ['docx', { kind: 'docx', badge: 'DOCX', isOoxml: true, isPdf: false, isLegacyOffice: false }],
  ['xlsx', { kind: 'xlsx', badge: 'XLSX', isOoxml: true, isPdf: false, isLegacyOffice: false }],
  ['pptx', { kind: 'pptx', badge: 'PPTX', isOoxml: true, isPdf: false, isLegacyOffice: false }],
  ['doc', { kind: 'legacy-office', badge: 'DOC', isOoxml: false, isPdf: false, isLegacyOffice: true }],
  ['xls', { kind: 'legacy-office', badge: 'XLS', isOoxml: false, isPdf: false, isLegacyOffice: true }],
  ['ppt', { kind: 'legacy-office', badge: 'PPT', isOoxml: false, isPdf: false, isLegacyOffice: true }],
])

const DOC_MIMES = new Map<string, DocumentPreviewMeta>([
  ['application/pdf', { kind: 'pdf', badge: 'PDF', isOoxml: false, isPdf: true, isLegacyOffice: false }],
  [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    { kind: 'docx', badge: 'DOCX', isOoxml: true, isPdf: false, isLegacyOffice: false },
  ],
  [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    { kind: 'xlsx', badge: 'XLSX', isOoxml: true, isPdf: false, isLegacyOffice: false },
  ],
  [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    { kind: 'pptx', badge: 'PPTX', isOoxml: true, isPdf: false, isLegacyOffice: false },
  ],
  ['application/msword', { kind: 'legacy-office', badge: 'DOC', isOoxml: false, isPdf: false, isLegacyOffice: true }],
  ['application/vnd.ms-excel', { kind: 'legacy-office', badge: 'XLS', isOoxml: false, isPdf: false, isLegacyOffice: true }],
  ['application/vnd.ms-powerpoint', { kind: 'legacy-office', badge: 'PPT', isOoxml: false, isPdf: false, isLegacyOffice: true }],
])

function extractExtension(fileName?: string): string {
  const raw = String(fileName || '').trim()
  const dotIdx = raw.lastIndexOf('.')
  return dotIdx >= 0 ? raw.slice(dotIdx + 1).trim().toLowerCase() : ''
}

function normalizeMime(mimeType?: string): string {
  return String(mimeType || '').split(';')[0].trim().toLowerCase()
}

export function getDocumentPreviewMeta(
  fileName?: string,
  mimeType?: string,
): DocumentPreviewMeta | null {
  const ext = extractExtension(fileName)
  if (ext) {
    const byExt = DOC_EXTENSIONS.get(ext)
    if (byExt) return byExt
  }
  const mime = normalizeMime(mimeType)
  if (!mime) return null
  return DOC_MIMES.get(mime) ?? null
}

export function isDocumentPreviewableFile(fileName?: string, mimeType?: string): boolean {
  return getDocumentPreviewMeta(fileName, mimeType) !== null
}

export function getDocumentMaxPreviewBytes(kind: DocumentPreviewKind): number {
  return kind === 'pdf' ? MAX_PDF_PREVIEW_BYTES : MAX_OFFICE_PREVIEW_BYTES
}

export type DeviceCapabilitySnapshot = {
  pdfViewerEnabled?: boolean
  userAgent?: string
  maxTouchPoints?: number
  hasDecompressionStream?: boolean
  hasDomParser?: boolean
  hasPdfMimePlugin?: boolean
}

export function detectDocumentPreviewSupport(
  kind: DocumentPreviewKind,
  env?: DeviceCapabilitySnapshot,
): DocumentPreviewSupport {
  if (kind === 'legacy-office') {
    return { supported: false, reason: 'legacy_binary_format' }
  }

  const nav = typeof navigator !== 'undefined' ? navigator : undefined
  const pdfViewerEnabled = env?.pdfViewerEnabled ?? (nav as { pdfViewerEnabled?: boolean } | undefined)?.pdfViewerEnabled
  const userAgent = env?.userAgent ?? nav?.userAgent ?? ''
  const maxTouchPoints = env?.maxTouchPoints ?? nav?.maxTouchPoints ?? 0
  const hasDecompressionStream =
    env?.hasDecompressionStream ?? typeof DecompressionStream === 'function'
  const hasDomParser = env?.hasDomParser ?? typeof DOMParser === 'function'
  const hasPdfMimePlugin =
    env?.hasPdfMimePlugin ??
    Boolean(
      nav &&
        'mimeTypes' in nav &&
        nav.mimeTypes &&
        (nav.mimeTypes as unknown as Record<string, unknown>)['application/pdf'],
    )

  if (kind === 'pdf') {
    const isAndroid = /Android/i.test(userAgent)
    const isIOS = /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)
    if (pdfViewerEnabled === false) {
      return { supported: false, reason: 'no_pdf_viewer' }
    }
    if (isAndroid || isIOS) {
      // Mobile browsers either lack inline PDF iframe scrolling or hand PDFs to an external viewer.
      return { supported: false, reason: 'mobile_pdf_limited' }
    }
    if (pdfViewerEnabled === true || hasPdfMimePlugin) {
      return { supported: true }
    }
    if (typeof window === 'undefined') {
      return { supported: false, reason: 'no_pdf_viewer' }
    }
    // Older desktop browsers without navigator.pdfViewerEnabled still support inline PDFs via native plugins.
    return { supported: true }
  }

  if (!hasDecompressionStream || !hasDomParser) {
    return { supported: false, reason: 'no_ooxml_support' }
  }

  return { supported: true }
}

export function hasPdfMagicHeader(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 1024)
  for (let i = 0; i <= limit - 5; i += 1) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true
    }
  }
  return false
}

export function isOle2CompoundHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false
  return (
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  )
}

export function hasZipSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false
  return (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
  )
}

type ZipEntryDescriptor = {
  name: string
  method: number
  compressedSize: number
  uncompressedSize: number
  localHeaderOffset: number
  encrypted: boolean
}

export type ZipArchiveReader = {
  entries: Map<string, ZipEntryDescriptor>
  readEntryBytes: (name: string) => Promise<Uint8Array | null>
  readEntryText: (name: string) => Promise<string | null>
}

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: false })

function readUint16LE(view: DataView, offset: number): number {
  return view.getUint16(offset, true)
}

function readUint32LE(view: DataView, offset: number): number {
  return view.getUint32(offset, true)
}

function findEocdOffset(bytes: Uint8Array): number {
  const minOffset = Math.max(0, bytes.length - 65557)
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i
    }
  }
  return -1
}

async function readStreamWithLimit(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        throw new DocumentPreviewError('too_large', 'ZIP entry exceeds preview safety limit')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

async function inflateDeflateRaw(compressed: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') {
    throw new DocumentPreviewError('not_supported', 'DecompressionStream is unavailable')
  }
  const ds = new DecompressionStream('deflate-raw')
  const writer = ds.writable.getWriter()
  const chunkCopy = new Uint8Array(compressed.byteLength)
  chunkCopy.set(compressed)
  const writePromise = writer.write(chunkCopy).then(() => writer.close()).catch(() => undefined)
  const output = await readStreamWithLimit(ds.readable, maxBytes)
  await writePromise
  return output
}

export function openZipArchive(input: Uint8Array): ZipArchiveReader {
  if (isOle2CompoundHeader(input)) {
    throw new DocumentPreviewError('encrypted', 'Encrypted or legacy OLE2 Office container')
  }
  if (!hasZipSignature(input)) {
    throw new DocumentPreviewError('corrupt', 'Not a valid ZIP/OOXML container')
  }
  if (input.byteLength > MAX_OFFICE_PREVIEW_BYTES) {
    throw new DocumentPreviewError('too_large', 'Office document exceeds preview size limit')
  }

  const view = new DataView(input.buffer, input.byteOffset, input.byteLength)
  const eocdOffset = findEocdOffset(input)
  if (eocdOffset < 0 || eocdOffset + 22 > input.byteLength) {
    throw new DocumentPreviewError('corrupt', 'Missing ZIP central directory footer')
  }

  const totalEntries = readUint16LE(view, eocdOffset + 10)
  const centralDirSize = readUint32LE(view, eocdOffset + 12)
  const centralDirOffset = readUint32LE(view, eocdOffset + 16)

  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new DocumentPreviewError('too_large', 'Archive contains too many entries for preview')
  }
  if (centralDirOffset + centralDirSize > input.byteLength) {
    throw new DocumentPreviewError('corrupt', 'Corrupt ZIP central directory bounds')
  }

  const entries = new Map<string, ZipEntryDescriptor>()
  let cursor = centralDirOffset
  let totalDecompressedBytes = 0

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > input.byteLength) {
      throw new DocumentPreviewError('corrupt', 'Truncated ZIP central directory header')
    }
    const sig = readUint32LE(view, cursor)
    if (sig !== 0x02014b50) {
      throw new DocumentPreviewError('corrupt', 'Invalid ZIP central directory signature')
    }
    const flags = readUint16LE(view, cursor + 8)
    const method = readUint16LE(view, cursor + 10)
    const compressedSize = readUint32LE(view, cursor + 20)
    const uncompressedSize = readUint32LE(view, cursor + 24)
    const fileNameLen = readUint16LE(view, cursor + 28)
    const extraLen = readUint16LE(view, cursor + 30)
    const commentLen = readUint16LE(view, cursor + 32)
    const localHeaderOffset = readUint32LE(view, cursor + 42)
    const nameStart = cursor + 46
    const nameEnd = nameStart + fileNameLen
    if (nameEnd > input.byteLength) {
      throw new DocumentPreviewError('corrupt', 'Truncated ZIP entry filename')
    }
    const name = UTF8_DECODER.decode(input.subarray(nameStart, nameEnd)).replace(/\\/g, '/')
    entries.set(name, {
      name,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      encrypted: (flags & 1) !== 0,
    })
    cursor = nameEnd + extraLen + commentLen
  }

  async function readEntryBytes(name: string): Promise<Uint8Array | null> {
    const normalizedName = name.replace(/^\/+/, '').replace(/\\/g, '/')
    const entry = entries.get(normalizedName)
    if (!entry) return null
    if (entry.encrypted) {
      throw new DocumentPreviewError('encrypted', 'ZIP entry is password-protected')
    }
    if (entry.uncompressedSize > MAX_ZIP_ENTRY_BYTES) {
      throw new DocumentPreviewError('too_large', 'Document XML entry exceeds preview limit')
    }
    if (entry.localHeaderOffset + 30 > input.byteLength) {
      throw new DocumentPreviewError('corrupt', 'Truncated ZIP local file header')
    }
    const localSig = readUint32LE(view, entry.localHeaderOffset)
    if (localSig !== 0x04034b50) {
      throw new DocumentPreviewError('corrupt', 'Invalid ZIP local file signature')
    }
    const localNameLen = readUint16LE(view, entry.localHeaderOffset + 26)
    const localExtraLen = readUint16LE(view, entry.localHeaderOffset + 28)
    const dataStart = entry.localHeaderOffset + 30 + localNameLen + localExtraLen
    const dataEnd = dataStart + entry.compressedSize
    if (dataEnd > input.byteLength) {
      throw new DocumentPreviewError('corrupt', 'ZIP entry payload exceeds file length')
    }
    const slice = input.subarray(dataStart, dataEnd)

    let out: Uint8Array
    if (entry.method === 0) {
      if (slice.byteLength > MAX_ZIP_ENTRY_BYTES) {
        throw new DocumentPreviewError('too_large', 'ZIP stored entry exceeds preview limit')
      }
      out = slice.slice()
    } else if (entry.method === 8) {
      const remainingTotal = MAX_ZIP_TOTAL_BYTES - totalDecompressedBytes
      const allowed = Math.min(MAX_ZIP_ENTRY_BYTES, remainingTotal)
      if (allowed <= 0) {
        throw new DocumentPreviewError('too_large', 'Document expanded past total preview limit')
      }
      out = await inflateDeflateRaw(slice, allowed)
    } else {
      throw new DocumentPreviewError('corrupt', `Unsupported ZIP compression method ${entry.method}`)
    }

    totalDecompressedBytes += out.byteLength
    if (totalDecompressedBytes > MAX_ZIP_TOTAL_BYTES) {
      throw new DocumentPreviewError('too_large', 'Document expanded past total preview limit')
    }
    return out
  }

  async function readEntryText(name: string): Promise<string | null> {
    const bytes = await readEntryBytes(name)
    if (!bytes) return null
    return UTF8_DECODER.decode(bytes)
  }

  return { entries, readEntryBytes, readEntryText }
}

export type XmlNodeLike = {
  nodeName: string
  localName?: string | null
  nodeType: number
  textContent: string | null
  childNodes: ArrayLike<XmlNodeLike>
  getAttribute?: (name: string) => string | null
}

export type XmlDocLike = {
  documentElement: XmlNodeLike | null
}

export type XmlParserFn = (xml: string) => XmlDocLike

function defaultParseXml(xml: string): XmlDocLike {
  if (typeof DOMParser !== 'function') {
    throw new DocumentPreviewError('not_supported', 'DOMParser is unavailable')
  }
  const parser = new DOMParser()
  const doc = parser.parseFromString(xml, 'application/xml')
  const parseErr = doc.getElementsByTagName('parsererror')[0]
  if (parseErr) {
    throw new DocumentPreviewError('corrupt', 'Malformed XML inside document')
  }
  return doc as unknown as XmlDocLike
}

function localNameOf(node: XmlNodeLike): string {
  if (node.localName) return node.localName
  const raw = node.nodeName || ''
  const colonIdx = raw.indexOf(':')
  return colonIdx >= 0 ? raw.slice(colonIdx + 1) : raw
}

function childElements(node: XmlNodeLike, targetLocalName?: string): XmlNodeLike[] {
  const result: XmlNodeLike[] = []
  const children = node.childNodes
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]
    if (!child || child.nodeType !== 1) continue
    if (!targetLocalName || localNameOf(child) === targetLocalName) {
      result.push(child)
    }
  }
  return result
}

function findFirstDescendant(node: XmlNodeLike, targetLocalName: string): XmlNodeLike | null {
  const children = node.childNodes
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]
    if (!child || child.nodeType !== 1) continue
    if (localNameOf(child) === targetLocalName) return child
    const nested = findFirstDescendant(child, targetLocalName)
    if (nested) return nested
  }
  return null
}

function findDescendants(node: XmlNodeLike, targetLocalName: string, out: XmlNodeLike[] = []): XmlNodeLike[] {
  const children = node.childNodes
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]
    if (!child || child.nodeType !== 1) continue
    if (localNameOf(child) === targetLocalName) {
      out.push(child)
    }
    findDescendants(child, targetLocalName, out)
  }
  return out
}

function getAttr(node: XmlNodeLike | null | undefined, names: string[]): string {
  if (!node || typeof node.getAttribute !== 'function') return ''
  for (const name of names) {
    const value = node.getAttribute(name)
    if (value !== null && value !== undefined && value !== '') return value
  }
  return ''
}

function isEnabledWordToggle(el: XmlNodeLike | null): boolean {
  if (!el) return false
  const val = getAttr(el, ['w:val', 'val']).toLowerCase()
  return val !== '0' && val !== 'false' && val !== 'none'
}

export function resolveZipTargetPath(baseDir: string, target: string): string {
  const cleanTarget = target.replace(/\\/g, '/').trim()
  if (cleanTarget.startsWith('/')) {
    return cleanTarget.replace(/^\/+/, '')
  }
  const baseParts = baseDir ? baseDir.split('/').filter(Boolean) : []
  const targetParts = cleanTarget.split('/').filter(Boolean)
  for (const part of targetParts) {
    if (part === '.') continue
    if (part === '..') {
      baseParts.pop()
    } else {
      baseParts.push(part)
    }
  }
  return baseParts.join('/')
}

export function columnRefToIndex(ref: string): number {
  const letters = String(ref || '').toUpperCase().replace(/[^A-Z]/g, '')
  if (!letters) return -1
  let col = 0
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64)
  }
  return col - 1
}

export function columnIndexToLabel(index: number): string {
  let num = index + 1
  let label = ''
  while (num > 0) {
    const rem = (num - 1) % 26
    label = String.fromCharCode(65 + rem) + label
    num = Math.floor((num - 1) / 26)
  }
  return label
}

export type DocxRun = {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
}

export type DocxBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; runs: DocxRun[] }
  | { type: 'paragraph'; runs: DocxRun[]; isListItem?: boolean }
  | { type: 'table'; rows: string[][] }

export type DocxPreviewData = {
  kind: 'docx'
  blocks: DocxBlock[]
  truncated: boolean
}

function extractWordRuns(paragraph: XmlNodeLike): DocxRun[] {
  const runs: DocxRun[] = []
  const visitRun = (runNode: XmlNodeLike) => {
    const rPr = childElements(runNode, 'rPr')[0]
    const bold = rPr ? isEnabledWordToggle(childElements(rPr, 'b')[0] ?? null) : false
    const italic = rPr ? isEnabledWordToggle(childElements(rPr, 'i')[0] ?? null) : false
    const underline = rPr ? isEnabledWordToggle(childElements(rPr, 'u')[0] ?? null) : false

    const parts: string[] = []
    for (let i = 0; i < runNode.childNodes.length; i += 1) {
      const child = runNode.childNodes[i]
      if (!child || child.nodeType !== 1) continue
      const name = localNameOf(child)
      if (name === 't') {
        parts.push(child.textContent || '')
      } else if (name === 'tab') {
        parts.push('\t')
      } else if (name === 'br' || name === 'cr') {
        parts.push('\n')
      }
    }

    const text = parts.join('')
    if (!text) return
    const prev = runs[runs.length - 1]
    if (prev && Boolean(prev.bold) === bold && Boolean(prev.italic) === italic && Boolean(prev.underline) === underline) {
      prev.text += text
    } else {
      runs.push({
        text,
        ...(bold ? { bold: true } : {}),
        ...(italic ? { italic: true } : {}),
        ...(underline ? { underline: true } : {}),
      })
    }
  }

  for (let i = 0; i < paragraph.childNodes.length; i += 1) {
    const child = paragraph.childNodes[i]
    if (!child || child.nodeType !== 1) continue
    const name = localNameOf(child)
    if (name === 'r') {
      visitRun(child)
    } else if (name === 'hyperlink' || name === 'ins' || name === 'smartTag') {
      for (const nestedRun of childElements(child, 'r')) {
        visitRun(nestedRun)
      }
    }
  }

  return runs
}

function getWordHeadingLevel(paragraph: XmlNodeLike): 1 | 2 | 3 | 4 | null {
  const pPr = childElements(paragraph, 'pPr')[0]
  if (!pPr) return null
  const pStyle = childElements(pPr, 'pStyle')[0]
  const styleVal = getAttr(pStyle, ['w:val', 'val']).toLowerCase()
  if (styleVal === 'title' || styleVal === 'heading1' || styleVal === 'heading 1') return 1
  if (styleVal === 'subtitle' || styleVal === 'heading2' || styleVal === 'heading 2') return 2
  if (styleVal === 'heading3' || styleVal === 'heading 3') return 3
  if (styleVal === 'heading4' || styleVal === 'heading 4') return 4
  return null
}

function extractWordParagraphPlainText(paragraph: XmlNodeLike): string {
  return extractWordRuns(paragraph)
    .map((run) => run.text)
    .join('')
    .trim()
}

export async function parseDocxPreview(
  bytes: Uint8Array,
  parseXml: XmlParserFn = defaultParseXml,
): Promise<DocxPreviewData> {
  const archive = openZipArchive(bytes)
  const docXml = await archive.readEntryText('word/document.xml')
  if (!docXml) {
    throw new DocumentPreviewError('corrupt', 'Missing word/document.xml')
  }
  const xmlDoc = parseXml(docXml)
  const root = xmlDoc.documentElement
  const body = root ? findFirstDescendant(root, 'body') : null
  if (!body) {
    throw new DocumentPreviewError('corrupt', 'Missing document body element')
  }

  const blocks: DocxBlock[] = []
  let truncated = false

  for (let i = 0; i < body.childNodes.length; i += 1) {
    if (blocks.length >= MAX_DOCX_BLOCKS) {
      truncated = true
      break
    }
    const child = body.childNodes[i]
    if (!child || child.nodeType !== 1) continue
    const name = localNameOf(child)

    if (name === 'p') {
      const runs = extractWordRuns(child)
      const combined = runs.map((r) => r.text).join('').trim()
      if (!combined) continue
      const level = getWordHeadingLevel(child)
      if (level) {
        blocks.push({ type: 'heading', level, runs })
      } else {
        const pPr = childElements(child, 'pPr')[0]
        const isListItem = Boolean(pPr && childElements(pPr, 'numPr')[0])
        blocks.push({ type: 'paragraph', runs, ...(isListItem ? { isListItem: true } : {}) })
      }
    } else if (name === 'tbl') {
      const trNodes = childElements(child, 'tr')
      const rows: string[][] = []
      for (const tr of trNodes.slice(0, MAX_XLSX_ROWS)) {
        const rowCells = childElements(tr, 'tc')
          .slice(0, MAX_XLSX_COLS)
          .map((tc) =>
            childElements(tc, 'p')
              .map(extractWordParagraphPlainText)
              .filter(Boolean)
              .join('\n'),
          )
        if (rowCells.some((cell) => cell.length > 0)) {
          rows.push(rowCells)
        }
      }
      if (rows.length > 0) {
        blocks.push({ type: 'table', rows })
      }
      if (trNodes.length > MAX_XLSX_ROWS) {
        truncated = true
      }
    }
  }

  return { kind: 'docx', blocks, truncated }
}

export type XlsxSheetPreview = {
  name: string
  rows: string[][]
  columnCount: number
  truncated: boolean
}

export type XlsxPreviewData = {
  kind: 'xlsx'
  sheets: XlsxSheetPreview[]
  truncatedSheets: boolean
}

export async function parseXlsxPreview(
  bytes: Uint8Array,
  parseXml: XmlParserFn = defaultParseXml,
): Promise<XlsxPreviewData> {
  const archive = openZipArchive(bytes)
  const workbookXml = await archive.readEntryText('xl/workbook.xml')
  if (!workbookXml) {
    throw new DocumentPreviewError('corrupt', 'Missing xl/workbook.xml')
  }

  const sharedStrings: string[] = []
  const sharedStringsXml = await archive.readEntryText('xl/sharedStrings.xml')
  if (sharedStringsXml) {
    const ssDoc = parseXml(sharedStringsXml)
    if (ssDoc.documentElement) {
      for (const si of findDescendants(ssDoc.documentElement, 'si')) {
        const text = findDescendants(si, 't')
          .map((tNode) => tNode.textContent || '')
          .join('')
        sharedStrings.push(text)
      }
    }
  }

  const relMap = new Map<string, string>()
  const relsXml = await archive.readEntryText('xl/_rels/workbook.xml.rels')
  if (relsXml) {
    const relsDoc = parseXml(relsXml)
    if (relsDoc.documentElement) {
      for (const rel of findDescendants(relsDoc.documentElement, 'Relationship')) {
        const id = getAttr(rel, ['Id', 'id'])
        const target = getAttr(rel, ['Target', 'target'])
        if (id && target) {
          relMap.set(id, resolveZipTargetPath('xl', target))
        }
      }
    }
  }

  const wbDoc = parseXml(workbookXml)
  const sheetNodes = wbDoc.documentElement ? findDescendants(wbDoc.documentElement, 'sheet') : []
  const truncatedSheets = sheetNodes.length > MAX_XLSX_SHEETS
  const sheets: XlsxSheetPreview[] = []

  for (let sIdx = 0; sIdx < Math.min(sheetNodes.length, MAX_XLSX_SHEETS); sIdx += 1) {
    const sheetNode = sheetNodes[sIdx]
    const sheetName = getAttr(sheetNode, ['name']) || `Sheet ${sIdx + 1}`
    const relId = getAttr(sheetNode, ['r:id', 'id'])
    const targetPath = (relId && relMap.get(relId)) || `xl/worksheets/sheet${sIdx + 1}.xml`
    const sheetXml = await archive.readEntryText(targetPath)
    if (!sheetXml) continue

    const sheetDoc = parseXml(sheetXml)
    const sheetData = sheetDoc.documentElement ? findFirstDescendant(sheetDoc.documentElement, 'sheetData') : null
    if (!sheetData) {
      sheets.push({ name: sheetName, rows: [], columnCount: 0, truncated: false })
      continue
    }

    const rowNodes = childElements(sheetData, 'row')
    const rows: string[][] = []
    let maxColIdx = -1
    let truncated = rowNodes.length > MAX_XLSX_ROWS

    for (const rowNode of rowNodes.slice(0, MAX_XLSX_ROWS)) {
      const cells = childElements(rowNode, 'c')
      const rowValues: string[] = []
      let fallbackColIdx = 0

      for (const cell of cells) {
        const ref = getAttr(cell, ['r'])
        const parsedCol = ref ? columnRefToIndex(ref) : fallbackColIdx
        const colIdx = parsedCol >= 0 ? parsedCol : fallbackColIdx
        fallbackColIdx = colIdx + 1

        if (colIdx >= MAX_XLSX_COLS) {
          truncated = true
          continue
        }

        const type = getAttr(cell, ['t'])
        let display = ''
        if (type === 'inlineStr') {
          display = findDescendants(cell, 't')
            .map((tNode) => tNode.textContent || '')
            .join('')
        } else {
          const vNode = childElements(cell, 'v')[0]
          const rawVal = vNode?.textContent ?? ''
          if (type === 's') {
            const strIdx = Number(rawVal)
            display = Number.isInteger(strIdx) && strIdx >= 0 && strIdx < sharedStrings.length
              ? sharedStrings[strIdx]
              : ''
          } else if (type === 'b') {
            display = rawVal === '1' ? 'TRUE' : rawVal === '0' ? 'FALSE' : rawVal
          } else {
            display = rawVal
          }
        }

        while (rowValues.length < colIdx) rowValues.push('')
        rowValues[colIdx] = display
        if (display !== '' && colIdx > maxColIdx) {
          maxColIdx = colIdx
        }
      }

      if (rowValues.some((val) => val !== '')) {
        rows.push(rowValues)
      }
    }

    const columnCount = Math.min(MAX_XLSX_COLS, Math.max(0, maxColIdx + 1))
    const normalizedRows = rows.map((row) => {
      const padded = row.slice(0, columnCount)
      while (padded.length < columnCount) padded.push('')
      return padded
    })

    sheets.push({ name: sheetName, rows: normalizedRows, columnCount, truncated })
  }

  return { kind: 'xlsx', sheets, truncatedSheets }
}

export type PptxSlidePreview = {
  slideNumber: number
  title: string
  paragraphs: string[]
  tables: string[][][]
}

export type PptxPreviewData = {
  kind: 'pptx'
  slides: PptxSlidePreview[]
  truncated: boolean
}

function extractDrawingParagraphs(container: XmlNodeLike): string[] {
  const result: string[] = []
  for (const pNode of findDescendants(container, 'p')) {
    const textParts: string[] = []
    for (const child of findDescendants(pNode, 't')) {
      textParts.push(child.textContent || '')
    }
    const line = textParts.join('').trim()
    if (line) result.push(line)
  }
  return result
}

export async function parsePptxPreview(
  bytes: Uint8Array,
  parseXml: XmlParserFn = defaultParseXml,
): Promise<PptxPreviewData> {
  const archive = openZipArchive(bytes)
  const slidePaths: string[] = []

  const presentationXml = await archive.readEntryText('ppt/presentation.xml')
  const relsXml = await archive.readEntryText('ppt/_rels/presentation.xml.rels')
  if (presentationXml && relsXml) {
    const relMap = new Map<string, string>()
    const relsDoc = parseXml(relsXml)
    if (relsDoc.documentElement) {
      for (const rel of findDescendants(relsDoc.documentElement, 'Relationship')) {
        const id = getAttr(rel, ['Id', 'id'])
        const target = getAttr(rel, ['Target', 'target'])
        if (id && target) {
          relMap.set(id, resolveZipTargetPath('ppt', target))
        }
      }
    }
    const presDoc = parseXml(presentationXml)
    if (presDoc.documentElement) {
      for (const sldId of findDescendants(presDoc.documentElement, 'sldId')) {
        const rid = getAttr(sldId, ['r:id', 'id'])
        const path = rid ? relMap.get(rid) : undefined
        if (path && archive.entries.has(path)) {
          slidePaths.push(path)
        }
      }
    }
  }

  if (slidePaths.length === 0) {
    const fallbackPaths = [...archive.entries.keys()]
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || '0')
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || '0')
        return na - nb
      })
    slidePaths.push(...fallbackPaths)
  }

  if (slidePaths.length === 0) {
    throw new DocumentPreviewError('corrupt', 'No slides found inside PPTX archive')
  }

  const truncated = slidePaths.length > MAX_PPTX_SLIDES
  const slides: PptxSlidePreview[] = []

  for (let i = 0; i < Math.min(slidePaths.length, MAX_PPTX_SLIDES); i += 1) {
    const slideXml = await archive.readEntryText(slidePaths[i])
    if (!slideXml) continue
    const slideDoc = parseXml(slideXml)
    const root = slideDoc.documentElement
    if (!root) continue

    let title = ''
    const paragraphs: string[] = []
    const tables: string[][][] = []

    for (const sp of findDescendants(root, 'sp')) {
      const ph = findFirstDescendant(sp, 'ph')
      const phType = getAttr(ph, ['type']).toLowerCase()
      const txBody = childElements(sp, 'txBody')[0]
      if (!txBody) continue
      const lines = extractDrawingParagraphs(txBody)
      if (lines.length === 0) continue

      if (!title && (phType === 'title' || phType === 'ctrtitle')) {
        title = lines.join(' ')
      } else {
        paragraphs.push(...lines)
      }
    }

    for (const tbl of findDescendants(root, 'tbl')) {
      const rows: string[][] = []
      for (const tr of childElements(tbl, 'tr').slice(0, MAX_XLSX_ROWS)) {
        const rowCells = childElements(tr, 'tc')
          .slice(0, MAX_XLSX_COLS)
          .map((tc) => extractDrawingParagraphs(tc).join('\n'))
        if (rowCells.some((cell) => cell.length > 0)) {
          rows.push(rowCells)
        }
      }
      if (rows.length > 0) {
        tables.push(rows)
      }
    }

    slides.push({
      slideNumber: i + 1,
      title,
      paragraphs,
      tables,
    })
  }

  return { kind: 'pptx', slides, truncated }
}

export async function fetchBoundedDocumentBytes(
  url: string,
  maxBytes: number,
  signal: AbortSignal,
  extraHeaders?: Record<string, string>,
): Promise<Uint8Array> {
  const isSameOriginApi = url.startsWith('/api/')
  const response = await fetch(url, {
    signal,
    credentials: isSameOriginApi ? 'include' : 'same-origin',
    ...(extraHeaders ? { headers: extraHeaders } : {}),
  })
  if (!response.ok) {
    throw new DocumentPreviewError('network', `HTTP ${response.status}`)
  }

  const contentLength = Number(response.headers.get('content-length') || '0')
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new DocumentPreviewError('too_large', 'Document exceeds maximum preview size')
  }

  if (response.body && typeof response.body.getReader === 'function') {
    return readStreamWithLimit(response.body, maxBytes)
  }

  const buf = await response.arrayBuffer()
  if (buf.byteLength > maxBytes) {
    throw new DocumentPreviewError('too_large', 'Document exceeds maximum preview size')
  }
  return new Uint8Array(buf)
}
