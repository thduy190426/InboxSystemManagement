import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { MessagePoll } from '../src/types.ts'
import {
  buildPollDonutSegments,
  computePollAnalytics,
  type PollMemberInput,
} from '../src/utils/pollAnalytics.ts'

describe('pollAnalytics utilities', () => {
  const members: PollMemberInput[] = [
    { id: 'u1', userId: 1, fullName: 'Trần Hoàng Duy', nickname: 'Duy', avatarUrl: null },
    { id: 'u2', userId: 2, fullName: 'Nguyễn Văn A', avatarUrl: 'https://cdn/a.jpg' },
    { id: 'u3', userId: 3, fullName: 'Lê Thị B', avatarUrl: null },
    { id: 'u4', userId: 4, fullName: 'Phạm Minh C', avatarUrl: null },
  ]

  it('computes unique voters, per-option share, leading choices, and unvoted members for multiple-choice polls', () => {
    const poll: MessagePoll = {
      id: 'p1',
      question: 'Lunch today?',
      allowMultipleAnswers: true,
      isAnonymous: false,
      hideResultsUntilEnd: false,
      isClosed: false,
      totalVotes: 2,
      options: [
        { id: 'o1', text: 'Phở', voterIds: ['u1', 'u2'] },
        { id: 'o2', text: 'Bún bò', voterIds: ['u2'] },
        { id: 'o3', text: 'Cơm tấm', voterIds: [] },
      ],
    }

    const stats = computePollAnalytics(poll, members, 'u1', 'Unknown')
    assert.equal(stats.uniqueVoterCount, 2)
    assert.equal(stats.totalBallots, 3)
    assert.equal(stats.participantCount, 4)
    assert.equal(stats.participationRate, 50)
    assert.equal(stats.options[0].isLeading, true)
    assert.equal(stats.options[0].isVotedByMe, true)
    assert.equal(stats.options[0].voterSharePct, 100)
    assert.equal(stats.options[0].voters[0].displayName, 'Duy')
    assert.equal(stats.options[1].voterSharePct, 50)
    assert.deepEqual(
      stats.unvotedMembers.map((m) => m.id),
      ['u3', 'u4'],
    )
  })

  it('builds donut arc geometry summing cleanly to circle circumference and handles zero-vote polls', () => {
    const emptyPoll: MessagePoll = {
      id: 'p0',
      question: 'Test',
      allowMultipleAnswers: false,
      isAnonymous: false,
      hideResultsUntilEnd: false,
      isClosed: true,
      totalVotes: 0,
      options: [
        { id: 'o1', text: '1', voterIds: [] },
        { id: 'o2', text: '2', voterIds: [] },
      ],
    }
    const emptyStats = computePollAnalytics(emptyPoll, members, 'u1')
    assert.deepEqual(buildPollDonutSegments(emptyStats.options, 251.33), [])

    const activePoll: MessagePoll = {
      ...emptyPoll,
      isClosed: false,
      options: [
        { id: 'o1', text: 'A', voterIds: ['u1', 'u2', 'u3'] },
        { id: 'o2', text: 'B', voterIds: ['u4'] },
      ],
    }
    const activeStats = computePollAnalytics(activePoll, members, 'u1')
    const segments = buildPollDonutSegments(activeStats.options, 251.32)
    assert.equal(segments.length, 2)
    assert.equal(segments[0].ballotSharePct, 75)
    assert.equal(segments[1].ballotSharePct, 25)
    assert.equal(segments[0].dashOffset, 0)
    assert.ok(segments[1].dashOffset < 0)
  })
})
