import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildPostSubmissionContent,
  findPostFeelingById,
  formatMediaFileSize,
  getComposerMaxBodyLength,
  getEffectivePostLength,
  getShortAuthorLabel,
  haveSameMediaUrls,
  insertTextAtCursor,
  parsePostFeelingFromContent,
} from '../src/utils/postComposer.ts'
import { PROFILE_LIMITS } from '../src/utils/profileValidation.ts'

describe('postComposer utilities', () => {
  it('builds post submission content cleanly with and without feeling tags', () => {
    assert.equal(buildPostSubmissionContent('  Hello world  ', null), 'Hello world')
    assert.equal(buildPostSubmissionContent('', 'Đang cảm thấy 😊 hạnh phúc'), 'Đang cảm thấy 😊 hạnh phúc')
    assert.equal(
      buildPostSubmissionContent('  Cuối tuần vui vẻ!  ', 'Đang cảm thấy 😊 hạnh phúc'),
      'Đang cảm thấy 😊 hạnh phúc\n\nCuối tuần vui vẻ!',
    )
  })

  it('computes effective post length and reserved feeling tag budget accurately', () => {
    const tag = 'Feeling 😊 happy'
    assert.equal(getComposerMaxBodyLength(null), PROFILE_LIMITS.POST_CONTENT_MAX)
    assert.equal(
      getComposerMaxBodyLength(tag),
      PROFILE_LIMITS.POST_CONTENT_MAX - tag.length - 2,
    )
    assert.equal(getEffectivePostLength('abc', tag), tag.length + 2 + 3)
    assert.equal(getEffectivePostLength('', tag), tag.length)
  })

  it('inserts emoji or text at cursor range and enforces maxLength', () => {
    const inserted = insertTextAtCursor('Chào cả nhà', ' 😊', 4, 4, 100)
    assert.equal(inserted.nextValue, 'Chào 😊 cả nhà')
    assert.equal(inserted.nextCursor, 7)

    const replaced = insertTextAtCursor('Xin chao ban', '❤️', 4, 8, 100)
    assert.equal(replaced.nextValue, 'Xin ❤️ ban')
    assert.equal(replaced.nextCursor, 6)

    const blocked = insertTextAtCursor('abcd', '😊', 4, 4, 4)
    assert.equal(blocked.nextValue, 'abcd')
    assert.equal(blocked.nextCursor, 4)
  })

  it('formats media file sizes and author display labels cleanly', () => {
    assert.equal(formatMediaFileSize(512 * 1024), '512 KB')
    assert.equal(formatMediaFileSize(2.5 * 1024 * 1024), '2.5 MB')
    assert.equal(getShortAuthorLabel('Trần Hoàng Duy', 'Full Name'), 'Trần Hoàng Duy')
    assert.equal(
      getShortAuthorLabel('Nguyễn Hoàng Minh Khang Thảo Vy', ''),
      'Nguyễn Hoàng Minh Khan…',
    )
    assert.equal(findPostFeelingById('happy')?.emoji, '😊')
    assert.equal(findPostFeelingById(null), null)
  })

  it('parses feeling/activity tags back out of saved post content and compares media arrays', () => {
    const parsedVi = parsePostFeelingFromContent('Đang cảm thấy 😊 hạnh phúc\n\nCuối tuần vui vẻ!')
    assert.equal(parsedVi.feelingId, 'happy')
    assert.equal(parsedVi.body, 'Cuối tuần vui vẻ!')

    const parsedEn = parsePostFeelingFromContent('☕ having coffee\n\nMorning coding')
    assert.equal(parsedEn.feelingId, 'coffee')
    assert.equal(parsedEn.body, 'Morning coding')

    const parsedTagOnly = parsePostFeelingFromContent('Feeling 🤩 excited')
    assert.equal(parsedTagOnly.feelingId, 'excited')
    assert.equal(parsedTagOnly.body, '')

    const parsedPlain = parsePostFeelingFromContent('Bài viết bình thường không có cảm xúc')
    assert.equal(parsedPlain.feelingId, null)
    assert.equal(parsedPlain.body, 'Bài viết bình thường không có cảm xúc')

    assert.equal(haveSameMediaUrls(['/a.png', '/b.png'], ['/a.png', '/b.png']), true)
    assert.equal(haveSameMediaUrls(['/a.png', '/b.png'], ['/b.png', '/a.png']), false)
    assert.equal(haveSameMediaUrls(['/a.png'], ['/a.png', '/b.png']), false)
  })
})
