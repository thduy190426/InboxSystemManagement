const { describe, it } = require('node:test')
const assert = require('node:assert/strict')

const noteController = require('../src/controllers/core/note.controller')
const { pool } = require('../src/config/db')

describe('Messenger Notes controller rules', () => {
  it('enforces 24h expiration and 60-char max length constants', () => {
    assert.equal(noteController.NOTE_EXPIRATION_HOURS, 24)
    assert.equal(noteController.NOTE_MAX_LENGTH, 60)
  })

  it('rejects empty notes and notes exceeding 60 characters with 422', async () => {
    const origExecute = pool.execute
    try {
      pool.execute = async () => [[], []]

      const makeRes = () => ({
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this },
        json(payload) { this.body = payload; return this },
      })

      const emptyRes = makeRes()
      await noteController.upsertNote(
        { user: { id: 'user-1' }, body: { content: '   ' } },
        emptyRes,
        (err) => { throw err },
      )
      assert.equal(emptyRes.statusCode, 422)
      assert.equal(emptyRes.body.success, false)

      const longRes = makeRes()
      await noteController.upsertNote(
        { user: { id: 'user-1' }, body: { content: 'a'.repeat(61) } },
        longRes,
        (err) => { throw err },
      )
      assert.equal(longRes.statusCode, 422)
      assert.equal(longRes.body.success, false)
    } finally {
      pool.execute = origExecute
    }
  })

  it('sanitizes attached music metadata and strips unsafe URLs', () => {
    const clean = noteController.sanitizeMusicInput({
      id: 'itunes:999',
      title: '  Lac Troi ',
      artist: 'Son Tung M-TP',
      previewUrl: 'https://audio-ssl.itunes.apple.com/sample.m4a',
      artworkUrl: 'https://is1-ssl.mzstatic.com/cover.jpg',
      durationSeconds: 232,
      source: 'itunes',
    })
    assert.deepEqual(clean, {
      id: 'itunes:999',
      title: 'Lac Troi',
      artist: 'Son Tung M-TP',
      previewUrl: 'https://audio-ssl.itunes.apple.com/sample.m4a',
      artworkUrl: 'https://is1-ssl.mzstatic.com/cover.jpg',
      durationSeconds: 232,
      source: 'itunes',
    })

    const unsafe = noteController.sanitizeMusicInput({
      title: 'Unsafe Track',
      artist: 'Someone',
      previewUrl: 'javascript:alert(1)',
      artworkUrl: 'http://insecure.local/img.png',
      source: 'unknown_provider',
    })
    assert.deepEqual(unsafe, {
      id: '',
      title: 'Unsafe Track',
      artist: 'Someone',
    })
  })
})
