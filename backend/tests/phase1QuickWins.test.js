const test = require('node:test')
const assert = require('node:assert/strict')
const {
  extractStoryMentions,
  sanitizeAndModerateStoryContent,
} = require('../src/services/story/storyContent.service')

test('extractStoryMentions extracts unique mentionUserId and normalized handle up to 10 items', () => {
  const overlays = [
    { id: '1', type: 'mention', text: '@Alice_01', mentionUserId: 'pub-alice', mentionHandle: 'Alice_01' },
    { id: '2', type: 'mention', text: '@alice_01', mentionUserId: 'pub-alice', mentionHandle: 'alice_01' },
    { id: '3', type: 'mention', text: '@@Bob', mentionHandle: '' },
    { id: '4', type: 'hashtag', text: '#weekend' },
    { id: '5', type: 'text', text: 'hello' },
  ]
  const raw = JSON.stringify({ version: 2, overlays })
  const mentions = extractStoryMentions(raw)

  assert.equal(mentions.length, 2)
  assert.deepEqual(mentions[0], { userId: 'pub-alice', handle: 'alice_01' })
  assert.deepEqual(mentions[1], { userId: null, handle: 'bob' })
})

test('extractStoryMentions caps output at 10 unique mentions and handles invalid JSON safely', () => {
  assert.deepEqual(extractStoryMentions('not json'), [])
  assert.deepEqual(extractStoryMentions(''), [])

  const overlays = Array.from({ length: 15 }, (_, i) => ({
    id: `m-${i}`,
    type: 'mention',
    text: `@user_${i}`,
    mentionUserId: `uid-${i}`,
  }))
  const mentions = extractStoryMentions(JSON.stringify({ version: 2, overlays }))
  assert.equal(mentions.length, 10)
})

test('sanitizeAndModerateStoryContent preserves sanitized mentionUserId and strips leading @ on mentionHandle', async () => {
  const payload = JSON.stringify({
    version: 2,
    overlays: [
      {
        id: 'm1',
        type: 'mention',
        text: '@linh_dan',
        mentionUserId: '  user-uuid-123  ',
        mentionHandle: '@@linh_dan  ',
        x: 50,
        y: 50,
      },
    ],
  })

  const res = await sanitizeAndModerateStoryContent(payload, null, null, {
    moderateTextFn: async (txt) => ({
      blocked: false,
      text: txt,
    }),
  })

  assert.equal(res.blocked, false)
  const parsed = JSON.parse(res.textContent)
  assert.equal(parsed.overlays[0].mentionUserId, 'user-uuid-123')
  assert.equal(parsed.overlays[0].mentionHandle, 'linh_dan')
})

test('contentReports getContentReports treats status=reviewed as IN (reviewed, resolved)', async () => {
  const db = require('../src/config/db')
  const originalExecute = db.pool.execute
  const capturedSql = []

  db.pool.execute = async (sql, params) => {
    capturedSql.push({ sql: String(sql), params })
    if (String(sql).includes('COUNT(*)')) return [[{ total: 0 }]]
    return [[]]
  }

  try {
    const controllerPath = require.resolve('../src/controllers/system/contentReports.controller')
    delete require.cache[controllerPath]
    const { getContentReports } = require('../src/controllers/system/contentReports.controller')

    let jsonBody = null
    await getContentReports(
      { query: { status: 'reviewed', targetType: 'post', page: '1', limit: '20' } },
      { json: (b) => { jsonBody = b } },
      (err) => { throw err },
    )

    assert.ok(jsonBody && Array.isArray(jsonBody.reports))
    assert.ok(
      capturedSql.some((q) => q.sql.includes("cr.status IN ('reviewed', 'resolved')")),
      'Expected reviewed filter to match both reviewed and resolved statuses',
    )
    assert.ok(
      capturedSql.some((q) => q.sql.includes('cr.target_type = ?') && q.params.includes('post')),
      'Expected targetType=post filter in SQL',
    )
  } finally {
    db.pool.execute = originalExecute
  }
})
