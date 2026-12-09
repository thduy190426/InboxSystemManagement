const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { validateMediaMagicBytes } = require('../src/config/upload')

describe('upload magic-byte validation', () => {
  it('accepts valid image, video, and audio magic signatures', () => {
    assert.equal(
      validateMediaMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), 'image/jpeg'),
      true,
    )
    assert.equal(
      validateMediaMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png'),
      true,
    )
    assert.equal(validateMediaMagicBytes(Buffer.from('GIF89a......'), 'image/gif'), true)

    const webp = Buffer.from('RIFF\x00\x00\x00\x00WEBPVP8 ', 'latin1')
    assert.equal(validateMediaMagicBytes(webp, 'image/webp'), true)

    const mp4 = Buffer.from('\x00\x00\x00\x18ftypisom\x00\x00\x02\x00', 'latin1')
    assert.equal(validateMediaMagicBytes(mp4, 'video/mp4'), true)

    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])
    assert.equal(validateMediaMagicBytes(webm, 'video/webm'), true)

    assert.equal(validateMediaMagicBytes(Buffer.from('OggS\x00\x02\x00\x00'), 'audio/ogg'), true)
    assert.equal(validateMediaMagicBytes(Buffer.from('ID3\x03\x00\x00'), 'audio/mpeg'), true)

    const wav = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'latin1')
    assert.equal(validateMediaMagicBytes(wav, 'audio/wav'), true)
  })

  it('rejects spoofed SVG/HTML payloads and truncated buffers', () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    assert.equal(validateMediaMagicBytes(svg, 'image/png'), false)
    assert.equal(validateMediaMagicBytes(svg, 'image/jpeg'), false)
    assert.equal(validateMediaMagicBytes(Buffer.from([0x89, 0x50]), 'image/png'), false)
    assert.equal(validateMediaMagicBytes(Buffer.alloc(0), 'image/jpeg'), false)
  })
})
