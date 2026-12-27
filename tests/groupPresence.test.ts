import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  applyPresenceToMembers,
  computeGroupMemberCounts,
  matchesPresencePayload,
} from '../src/utils/groupPresence.ts'

describe('groupPresence utilities', () => {
  it('matches presence payload by numeric userId or public_id', () => {
    const member = { id: 'usr_abc', userId: 42, presence: 'offline' }
    assert.equal(matchesPresencePayload(member, { userId: '42', presence: 'online' }), true)
    assert.equal(matchesPresencePayload(member, { userPublicId: 'usr_abc', presence: 'online' }), true)
    assert.equal(matchesPresencePayload(member, { userId: '99', presence: 'online' }), false)
  })

  it('updates presence immutably and keeps original ref when unchanged', () => {
    const members = [
      { id: 'u1', userId: 1, presence: 'online' },
      { id: 'u2', userId: 2, presence: 'offline' },
    ]

    const sameRef = applyPresenceToMembers(members, { userId: '1', presence: 'online' })
    assert.equal(sameRef, members)

    const updated = applyPresenceToMembers(members, { userId: '2', presence: 'online' })
    assert.notEqual(updated, members)
    assert.equal(updated[0].presence, 'online')
    assert.equal(updated[1].presence, 'online')
    assert.equal(members[1].presence, 'offline')
  })

  it('computes total and online counts with fallback while members load', () => {
    assert.deepEqual(computeGroupMemberCounts([], 5), { total: 5, online: 0 })
    assert.deepEqual(computeGroupMemberCounts([], undefined), { total: 0, online: 0 })
    assert.deepEqual(
      computeGroupMemberCounts(
        [
          { userId: 1, presence: 'online' },
          { userId: 2, presence: 'offline' },
          { userId: 3, presence: 'online' },
        ],
        2,
      ),
      { total: 3, online: 2 },
    )
  })
})
