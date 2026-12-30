import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { extractHashtags, parsePostContentHashtags } from '../src/utils/postHashtags.ts'

describe('postHashtags', () => {
  it('parses Vietnamese and alphanumeric hashtags while preserving text', () => {
    const tokens = parsePostContentHashtags(
      'Cuối tuần ở Đà Lạt săn mây! ☕ #DaLat #CuoiTuan #ĐàLạt2026',
    )
    assert.deepEqual(
      tokens.filter((t) => t.type === 'hashtag').map((t) => t.value),
      ['#DaLat', '#CuoiTuan', '#ĐàLạt2026'],
    )
  })

  it('ignores URL fragments and pure numeric tags', () => {
    const tokens = parsePostContentHashtags(
      'Xem tại https://example.com/page#section và đơn hàng #12345 với #Review_2026',
    )
    assert.deepEqual(
      tokens.filter((t) => t.type === 'hashtag').map((t) => t.value),
      ['#Review_2026'],
    )
  })

  it('deduplicates extracted hashtags case-insensitively', () => {
    assert.deepEqual(extractHashtags('#DaLat #dalat #CuoiTuan'), ['#DaLat', '#CuoiTuan'])
  })
})
