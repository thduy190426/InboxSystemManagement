const { describe, it } = require('node:test')
const assert = require('node:assert/strict')

const storyController = require('../src/controllers/core/story.controller')
const { pool } = require('../src/config/db')

describe('Story 24h expiration and deletion rules', () => {
  it('sets story expiration duration to exactly 24 hours', () => {
    assert.equal(storyController.STORY_EXPIRATION_HOURS, 24)
    assert.equal(storyController.STORY_EXPIRATION_MS, 24 * 60 * 60 * 1000)

    const base = new Date('2026-12-10T05:00:00.000Z')
    const expires = storyController.computeStoryExpiresAt(base)
    assert.equal(expires.toISOString(), '2026-12-11T05:00:00.000Z')
  })

  it('returns 404 when deleting a non-existent story and 403 when non-author attempts deletion', async () => {
    const origExecute = pool.execute
    const origQuery = pool.query

    try {
      // Short-circuit ensureStorySchema() and mock story lookup
      pool.execute = async () => [[], []]

      // 1) Missing story -> 404
      pool.query = async (sql) => {
        if (String(sql).includes('FROM stories WHERE id = ?')) {
          return [[], []]
        }
        return [[], []]
      }
      const res404 = {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this },
        json(payload) { this.body = payload; return this },
      }
      await storyController.deleteStory(
        { user: { id: 10 }, params: { id: 'missing-id' } },
        res404,
        (err) => { throw err },
      )
      assert.equal(res404.statusCode, 404)
      assert.equal(res404.body.success, false)

      // 2) Different user -> 403
      pool.query = async (sql) => {
        if (String(sql).includes('FROM stories WHERE id = ?')) {
          return [[{
            id: 'story-1',
            user_id: 99,
            media_url: '/uploads/stories/video.mp4',
            media_public_id: null,
            media_type: 'video',
            text_content: '',
            privacy: 'friends',
          }], []]
        }
        return [[], []]
      }
      const res403 = {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this },
        json(payload) { this.body = payload; return this },
      }
      await storyController.deleteStory(
        { user: { id: 10 }, params: { id: 'story-1' } },
        res403,
        (err) => { throw err },
      )
      assert.equal(res403.statusCode, 403)
      assert.equal(res403.body.success, false)
    } finally {
      pool.execute = origExecute
      pool.query = origQuery
    }
  })
})
