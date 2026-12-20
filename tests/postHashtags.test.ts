import { describe, expect, it } from 'vitest'
import { extractHashtags, parsePostContentHashtags } from '../src/utils/postHashtags'

describe('postHashtags', () => {
  it('parses Vietnamese and alphanumeric hashtags while preserving text', () => {
    const tokens = parsePostContentHashtags(
      'Cuối tuần ở Đà Lạt săn mây! ☕ #DaLat #CuoiTuan #ĐàLạt2026',
    )
    expect(tokens.filter((t) => t.type === 'hashtag').map((t) => t.value)).toEqual([
      '#DaLat',
      '#CuoiTuan',
      '#ĐàLạt2026',
    ])
  })

  it('ignores URL fragments and pure numeric tags', () => {
    const tokens = parsePostContentHashtags(
      'Xem tại https://example.com/page#section và đơn hàng #12345 với #Review_2026',
    )
    expect(tokens.filter((t) => t.type === 'hashtag').map((t) => t.value)).toEqual([
      '#Review_2026',
    ])
  })

  it('deduplicates extracted hashtags case-insensitively', () => {
    expect(extractHashtags('#DaLat #dalat #CuoiTuan')).toEqual(['#DaLat', '#CuoiTuan'])
  })
})
