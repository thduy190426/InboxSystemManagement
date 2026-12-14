const { describe, it, mock } = require('node:test')
const assert = require('node:assert/strict')
const { pool } = require('../src/config/db')
const {
  attachMutualFriendsSummary,
  getMutualFriendsList,
} = require('../src/services/mutualFriends.service')

describe('mutualFriends utilities', () => {
  it('handles empty arrays and invalid or self target IDs cleanly', async () => {
    assert.deepEqual(await attachMutualFriendsSummary(1, []), [])
    assert.deepEqual(await getMutualFriendsList(null, 2), { totalCount: 0, mutualFriends: [] })
    assert.deepEqual(await getMutualFriendsList(5, 5), { totalCount: 0, mutualFriends: [] })

    const selfAttached = await attachMutualFriendsSummary(7, [{ id: 7, fullName: 'Self' }])
    assert.equal(selfAttached.length, 1)
    assert.equal(selfAttached[0].mutualCount, 0)
    assert.deepEqual(selfAttached[0].mutualPreviews, [])
  })

  it('aggregates mutual friend counts and previews from pool queries', async (t) => {
    const queryMock = t.mock.method(pool, 'query', async () => [
      [
        {
          target_user_id: 2,
          friend_id: 10,
          full_name: 'Friend A',
          display_name: 'Friend A',
          avatar_url: null,
        },
        {
          target_user_id: 2,
          friend_id: 11,
          full_name: 'Friend B',
          display_name: 'Friend B',
          avatar_url: '/a.png',
        },
      ],
    ])

    const result = await attachMutualFriendsSummary(1, [
      { id: 1, full_name: 'Me' },
      { id: 2, full_name: 'Target' },
      { id: 3, full_name: 'Other' },
    ])

    assert.ok(queryMock.mock.callCount() >= 1)
    assert.equal(result[0].mutualCount, 0)
    assert.equal(result[1].mutualCount, 2)
    assert.equal(result[1].mutualPreviews.length, 2)
    assert.equal(result[2].mutualCount, 0)
  })
})
