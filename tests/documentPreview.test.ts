import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import {
  DocumentPreviewError,
  MAX_ZIP_ENTRIES,
  columnIndexToLabel,
  columnRefToIndex,
  detectDocumentPreviewSupport,
  getDocumentPreviewMeta,
  hasPdfMagicHeader,
  isDocumentPreviewableFile,
  isOle2CompoundHeader,
  openZipArchive,
  parseDocxPreview,
  parsePptxPreview,
  parseXlsxPreview,
  resolveZipTargetPath,
  type XmlDocLike,
  type XmlNodeLike,
} from '../src/utils/documentPreview.ts'

function buildZip(entries: Array<{ name: string; content: string | Uint8Array; method?: 0 | 8; flags?: number }>): Uint8Array {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8')
    const rawBuf = typeof entry.content === 'string' ? Buffer.from(entry.content, 'utf8') : Buffer.from(entry.content)
    const method = entry.method ?? 8
    const flags = entry.flags ?? 0
    const compBuf = method === 8 ? deflateRawSync(rawBuf) : rawBuf

    const local = Buffer.alloc(30 + nameBuf.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(compBuf.length, 18)
    local.writeUInt32LE(rawBuf.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    nameBuf.copy(local, 30)
    localParts.push(local, compBuf)

    const central = Buffer.alloc(46 + nameBuf.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(flags, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(compBuf.length, 20)
    central.writeUInt32LE(rawBuf.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    nameBuf.copy(central, 46)
    centralParts.push(central)

    offset += local.length + compBuf.length
  }

  const centralDirBuf = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralDirBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)

  return new Uint8Array(Buffer.concat([...localParts, centralDirBuf, eocd]))
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function miniXmlParse(xml: string): XmlDocLike {
  const tokenRe = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<\/([A-Za-z0-9_:-]+)\s*>|<([A-Za-z0-9_:-]+)([^>]*?)(\/?)>|([^<]+)/g
  type MutableNode = {
    nodeName: string
    localName: string
    nodeType: number
    textContent: string
    attrs: Record<string, string>
    childNodes: MutableNode[]
    getAttribute: (name: string) => string | null
  }
  const makeEl = (name: string, rawAttrs: string): MutableNode => {
    const attrs: Record<string, string> = {}
    const attrRe = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g
    let am: RegExpExecArray | null
    while ((am = attrRe.exec(rawAttrs)) !== null) {
      attrs[am[1]] = decodeXmlEntities(am[2])
    }
    const colon = name.indexOf(':')
    return {
      nodeName: name,
      localName: colon >= 0 ? name.slice(colon + 1) : name,
      nodeType: 1,
      textContent: '',
      attrs,
      childNodes: [],
      getAttribute: (key) => (Object.prototype.hasOwnProperty.call(attrs, key) ? attrs[key] : null),
    }
  }
  const makeText = (txt: string): MutableNode => ({
    nodeName: '#text',
    localName: '#text',
    nodeType: 3,
    textContent: txt,
    attrs: {},
    childNodes: [],
    getAttribute: () => null,
  })

  const stack: MutableNode[] = []
  let root: MutableNode | null = null
  let m: RegExpExecArray | null
  while ((m = tokenRe.exec(xml)) !== null) {
    if (m[1]) {
      const done = stack.pop()
      if (done) {
        done.textContent = done.childNodes.map((c) => c.textContent).join('')
      }
    } else if (m[2]) {
      const el = makeEl(m[2], m[3] || '')
      if (stack.length > 0) stack[stack.length - 1].childNodes.push(el)
      else root = el
      if (!m[4]) stack.push(el)
    } else if (m[5] && stack.length > 0) {
      stack[stack.length - 1].childNodes.push(makeText(decodeXmlEntities(m[5])))
    }
  }
  return { documentElement: root as XmlNodeLike | null }
}

describe('documentPreview utilities', () => {
  it('classifies PDF, OOXML, and legacy Office formats accurately', () => {
    assert.deepEqual(getDocumentPreviewMeta('contract.pdf', 'application/pdf')?.kind, 'pdf')
    assert.deepEqual(getDocumentPreviewMeta('report.docx', '')?.kind, 'docx')
    assert.deepEqual(
      getDocumentPreviewMeta('data', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')?.kind,
      'xlsx',
    )
    assert.deepEqual(getDocumentPreviewMeta('deck.pptx', '')?.kind, 'pptx')
    assert.equal(getDocumentPreviewMeta('old.doc', 'application/msword')?.isLegacyOffice, true)
    assert.equal(getDocumentPreviewMeta('old.xls', '')?.badge, 'XLS')
    assert.equal(getDocumentPreviewMeta('old.ppt', '')?.badge, 'PPT')
    assert.equal(isDocumentPreviewableFile('archive.zip', 'application/zip'), false)
    assert.equal(isDocumentPreviewableFile('notes.txt', 'text/plain'), false)
  })

  it('detects device preview capability for PDF, OOXML, and legacy formats', () => {
    assert.deepEqual(
      detectDocumentPreviewSupport('pdf', { pdfViewerEnabled: true, userAgent: 'Mozilla/5.0 Windows NT 10.0' }),
      { supported: true },
    )
    assert.deepEqual(
      detectDocumentPreviewSupport('pdf', { pdfViewerEnabled: false, userAgent: 'Mozilla/5.0 Linux' }),
      { supported: false, reason: 'no_pdf_viewer' },
    )
    assert.deepEqual(
      detectDocumentPreviewSupport('pdf', { pdfViewerEnabled: true, userAgent: 'Mozilla/5.0 Android 14' }),
      { supported: false, reason: 'mobile_pdf_limited' },
    )
    assert.deepEqual(
      detectDocumentPreviewSupport('pdf', { pdfViewerEnabled: true, userAgent: 'Mozilla/5.0 iPhone OS 17' }),
      { supported: false, reason: 'mobile_pdf_limited' },
    )
    assert.deepEqual(
      detectDocumentPreviewSupport('docx', { hasDecompressionStream: false, hasDomParser: true }),
      { supported: false, reason: 'no_ooxml_support' },
    )
    assert.deepEqual(
      detectDocumentPreviewSupport('xlsx', { hasDecompressionStream: true, hasDomParser: true }),
      { supported: true },
    )
    assert.deepEqual(detectDocumentPreviewSupport('legacy-office'), {
      supported: false,
      reason: 'legacy_binary_format',
    })
  })

  it('validates PDF/OLE2 headers, ZIP paths, and spreadsheet column refs', () => {
    assert.equal(hasPdfMagicHeader(new TextEncoder().encode('%PDF-1.7\n')), true)
    assert.equal(hasPdfMagicHeader(new TextEncoder().encode('<html>not pdf</html>')), false)
    assert.equal(isOle2CompoundHeader(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])), true)
    assert.equal(isOle2CompoundHeader(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0])), false)
    assert.equal(columnRefToIndex('A1'), 0)
    assert.equal(columnRefToIndex('C10'), 2)
    assert.equal(columnRefToIndex('AA2'), 26)
    assert.equal(columnIndexToLabel(0), 'A')
    assert.equal(columnIndexToLabel(26), 'AA')
    assert.equal(resolveZipTargetPath('xl', '/xl/worksheets/sheet1.xml'), 'xl/worksheets/sheet1.xml')
    assert.equal(resolveZipTargetPath('ppt', 'slides/slide1.xml'), 'ppt/slides/slide1.xml')
  })

  it('rejects encrypted ZIP entries and archives exceeding entry limits', async () => {
    const encryptedZip = buildZip([{ name: 'word/document.xml', content: '<x/>', flags: 1 }])
    const reader = openZipArchive(encryptedZip)
    await assert.rejects(
      () => reader.readEntryText('word/document.xml'),
      (err: unknown) => err instanceof DocumentPreviewError && err.code === 'encrypted',
    )

    const tooMany = Array.from({ length: MAX_ZIP_ENTRIES + 1 }, (_, i) => ({
      name: `f${i}.xml`,
      content: '<a/>',
      method: 0 as const,
    }))
    assert.throws(
      () => openZipArchive(buildZip(tooMany)),
      (err: unknown) => err instanceof DocumentPreviewError && err.code === 'too_large',
    )
  })

  it('parses DOCX headings, formatted runs, lists, and tables safely', async () => {
    const zip = buildZip([
      {
        name: 'word/document.xml',
        content: `<?xml version="1.0"?>
          <w:document><w:body>
            <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Project Brief</w:t></w:r></w:p>
            <w:p>
              <w:r><w:t>Hello </w:t></w:r>
              <w:r><w:rPr><w:b/></w:rPr><w:t>TDuyy</w:t></w:r>
            </w:p>
            <w:p><w:pPr><w:numPr/></w:pPr><w:r><w:t>Item one</w:t></w:r></w:p>
            <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Col A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Col B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
          </w:body></w:document>`,
      },
    ])
    const parsed = await parseDocxPreview(zip, miniXmlParse)
    assert.equal(parsed.truncated, false)
    assert.equal(parsed.blocks.length, 4)
    assert.deepEqual(parsed.blocks[0], {
      type: 'heading',
      level: 1,
      runs: [{ text: 'Project Brief' }],
    })
    assert.deepEqual(parsed.blocks[1], {
      type: 'paragraph',
      runs: [{ text: 'Hello ' }, { text: 'TDuyy', bold: true }],
    })
    assert.deepEqual(parsed.blocks[2], {
      type: 'paragraph',
      runs: [{ text: 'Item one' }],
      isListItem: true,
    })
    assert.deepEqual(parsed.blocks[3], {
      type: 'table',
      rows: [['Col A', 'Col B']],
    })
  })

  it('parses XLSX sheets with shared strings and sparse column refs', async () => {
    const zip = buildZip([
      {
        name: 'xl/workbook.xml',
        content: '<workbook><sheets><sheet name="Summary" r:id="rId1"/></sheets></workbook>',
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        content: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      },
      {
        name: 'xl/sharedStrings.xml',
        content: '<sst><si><t>Name</t></si><si><t>Active</t></si></sst>',
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        content: `<worksheet><sheetData>
          <row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="b"><v>1</v></c></row>
          <row r="2"><c r="A2" t="inlineStr"><is><t>Alice</t></is></c><c r="C2"><v>42</v></c></row>
        </sheetData></worksheet>`,
      },
    ])
    const parsed = await parseXlsxPreview(zip, miniXmlParse)
    assert.equal(parsed.sheets.length, 1)
    assert.equal(parsed.sheets[0].name, 'Summary')
    assert.equal(parsed.sheets[0].columnCount, 3)
    assert.deepEqual(parsed.sheets[0].rows, [
      ['Name', '', 'TRUE'],
      ['Alice', '', '42'],
    ])
  })

  it('parses PPTX slides in presentation order with titles and bullet text', async () => {
    const zip = buildZip([
      {
        name: 'ppt/presentation.xml',
        content: '<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst></p:presentation>',
      },
      {
        name: 'ppt/_rels/presentation.xml.rels',
        content: `<Relationships>
          <Relationship Id="rId1" Target="slides/slide2.xml"/>
          <Relationship Id="rId2" Target="slides/slide1.xml"/>
        </Relationships>`,
      },
      {
        name: 'ppt/slides/slide1.xml',
        content: `<p:sld><p:cSld><p:spTree>
          <p:sp><p:nvSpPr><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Intro</a:t></a:r></a:p></p:txBody></p:sp>
          <p:sp><p:txBody><a:p><a:r><a:t>Point A</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld></p:sld>`,
      },
      {
        name: 'ppt/slides/slide2.xml',
        content: `<p:sld><p:cSld><p:spTree>
          <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Summary</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld></p:sld>`,
      },
    ])
    const parsed = await parsePptxPreview(zip, miniXmlParse)
    assert.equal(parsed.truncated, false)
    assert.deepEqual(parsed.slides, [
      { slideNumber: 1, title: 'Intro', paragraphs: ['Point A'], tables: [] },
      { slideNumber: 2, title: 'Summary', paragraphs: [], tables: [] },
    ])
  })
})
