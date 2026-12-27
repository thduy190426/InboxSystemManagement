import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  formatTextPreviewContent,
  getTextPreviewMeta,
  isTextPreviewableFile,
  parseCsvPreviewRows,
  parseMarkdownBlocks,
  parseMarkdownInline,
} from '../src/utils/textFilePreview.ts'

describe('textFilePreview utilities', () => {
  it('detects supported text, markdown, csv, json, and log files safely', () => {
    assert.deepEqual(getTextPreviewMeta('LICENSE.txt', 'text/plain'), { kind: 'text', badge: 'TXT' })
    assert.deepEqual(getTextPreviewMeta('README.md', ''), { kind: 'markdown', badge: 'MD' })
    assert.deepEqual(getTextPreviewMeta('notes.markdown', 'text/markdown'), { kind: 'markdown', badge: 'MD' })
    assert.deepEqual(getTextPreviewMeta('data.csv', 'text/csv'), { kind: 'csv', badge: 'CSV' })
    assert.deepEqual(getTextPreviewMeta('config.json', 'application/json'), { kind: 'json', badge: 'JSON' })
    assert.deepEqual(getTextPreviewMeta('app.log', 'text/plain'), { kind: 'text', badge: 'LOG' })
    assert.equal(isTextPreviewableFile('archive.zip', 'application/zip'), false)
    assert.equal(isTextPreviewableFile('report.pdf', 'application/pdf'), false)
  })

  it('pretty-prints valid JSON and preserves invalid JSON verbatim', () => {
    const valid = formatTextPreviewContent('{"a":1,"b":true}', 'json')
    assert.equal(valid.displayText, '{\n  "a": 1,\n  "b": true\n}')
    assert.equal(valid.lineCount, 4)

    const invalid = formatTextPreviewContent('{broken json', 'json')
    assert.equal(invalid.displayText, '{broken json')
    assert.equal(invalid.lineCount, 1)
  })

  it('parses CSV rows with quoted commas and escaped quotes', () => {
    const result = parseCsvPreviewRows('name,note\nAlice,"hello, world"\nBob,"said ""hi"""')
    assert.equal(result.truncatedRows, false)
    assert.deepEqual(result.rows, [
      ['name', 'note'],
      ['Alice', 'hello, world'],
      ['Bob', 'said "hi"'],
    ])
  })

  it('parses Markdown blocks and neutralizes unsafe link schemes', () => {
    const blocks = parseMarkdownBlocks(
      '# Title\n\nHello **bold** [ok](https://example.com) [bad](javascript:alert(1))\n\n- One\n- Two\n\n```js\nconst x = 1\n```',
    )
    assert.equal(blocks[0].type, 'heading')
    assert.equal(blocks[1].type, 'paragraph')
    assert.equal(blocks[2].type, 'list')
    assert.equal(blocks[3].type, 'code')

    const inline = parseMarkdownInline('[safe](https://example.com) [xss](javascript:alert(1))')
    assert.deepEqual(inline, [
      { type: 'link', text: 'safe', href: 'https://example.com/' },
      { type: 'text', text: ' ' },
      { type: 'text', text: 'xss' },
    ])
  })
})
