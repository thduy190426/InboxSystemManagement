import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeAutoScrollSettleWindowMs,
  computeSmoothScrollStep,
  createAutoScrollRequest,
  detectOutboundMessageAppend,
  isNearScrollBottom,
  resolveScrollBehavior,
} from '../src/utils/chatAutoScroll.ts'

test('resolveScrollBehavior respects prefers-reduced-motion', () => {
  assert.equal(resolveScrollBehavior('smooth', false), 'smooth')
  assert.equal(resolveScrollBehavior('auto', false), 'auto')
  assert.equal(resolveScrollBehavior('smooth', true), 'auto')
  assert.equal(resolveScrollBehavior('auto', true), 'auto')
})

test('createAutoScrollRequest increments sequence monotonically across back-to-back sends', () => {
  const first = createAutoScrollRequest(null, 'smooth')
  const second = createAutoScrollRequest(first, 'smooth')
  const third = createAutoScrollRequest(second, 'auto')

  assert.deepEqual(first, { seq: 1, behavior: 'smooth' })
  assert.deepEqual(second, { seq: 2, behavior: 'smooth' })
  assert.deepEqual(third, { seq: 3, behavior: 'auto' })
})

test('detectOutboundMessageAppend triggers smooth scroll when current user appends a new message', () => {
  const behavior = detectOutboundMessageAppend(
    { conversationId: 'conv-1', firstId: 'm1', lastId: 'm2', count: 2, lastAuthor: 'them' },
    { conversationId: 'conv-1', firstId: 'm1', lastId: 'm3', count: 3, lastAuthor: 'me' },
  )
  assert.equal(behavior, 'smooth')
})

test('detectOutboundMessageAppend triggers smooth scroll on first message in an empty conversation', () => {
  const behavior = detectOutboundMessageAppend(
    { conversationId: 'conv-1', firstId: null, lastId: null, count: 0, lastAuthor: null },
    { conversationId: 'conv-1', firstId: 'm1', lastId: 'm1', count: 1, lastAuthor: 'me' },
  )
  assert.equal(behavior, 'smooth')
})

test('detectOutboundMessageAppend ignores incoming messages from other users', () => {
  const behavior = detectOutboundMessageAppend(
    { conversationId: 'conv-1', firstId: 'm1', lastId: 'm2', count: 2, lastAuthor: 'me' },
    { conversationId: 'conv-1', firstId: 'm1', lastId: 'm3', count: 3, lastAuthor: 'them' },
  )
  assert.equal(behavior, null)
})

test('detectOutboundMessageAppend ignores prepending older messages during pagination', () => {
  const behavior = detectOutboundMessageAppend(
    { conversationId: 'conv-1', firstId: 'm10', lastId: 'm20', count: 11, lastAuthor: 'me' },
    { conversationId: 'conv-1', firstId: 'm1', lastId: 'm20', count: 20, lastAuthor: 'me' },
  )
  assert.equal(behavior, null)

  // Even if lastId somehow changed alongside a prepend, changed firstId suppresses auto-scroll.
  const behaviorChangedFirst = detectOutboundMessageAppend(
    { conversationId: 'conv-1', firstId: 'm10', lastId: 'm20', count: 11, lastAuthor: 'me' },
    { conversationId: 'conv-1', firstId: 'm1', lastId: 'm21', count: 21, lastAuthor: 'me' },
  )
  assert.equal(behaviorChangedFirst, null)
})

test('detectOutboundMessageAppend ignores optimistic ID replacement and conversation switches', () => {
  // Optimistic temp-id swapped for server UUID (same count) -> should not re-hijack scroll
  assert.equal(
    detectOutboundMessageAppend(
      { conversationId: 'conv-1', firstId: 'm1', lastId: 'temp-1', count: 3, lastAuthor: 'me' },
      { conversationId: 'conv-1', firstId: 'm1', lastId: 'server-1', count: 3, lastAuthor: 'me' },
    ),
    null,
  )

  // Conversation switch -> handled separately via instant auto scroll
  assert.equal(
    detectOutboundMessageAppend(
      { conversationId: 'conv-1', firstId: 'm1', lastId: 'm2', count: 2, lastAuthor: 'them' },
      { conversationId: 'conv-2', firstId: 'a1', lastId: 'a5', count: 5, lastAuthor: 'me' },
    ),
    null,
  )
})

test('isNearScrollBottom accurately checks remaining bottom distance', () => {
  assert.equal(isNearScrollBottom(0, 600, 500), true)
  assert.equal(isNearScrollBottom(990, 600, 1600, 12), true)
  assert.equal(isNearScrollBottom(980, 600, 1600, 12), false)
  assert.equal(isNearScrollBottom(0, 600, 2400, 12), false)
})

test('computeAutoScrollSettleWindowMs extends settle window while media is still loading', () => {
  assert.equal(computeAutoScrollSettleWindowMs(false), 2500)
  assert.equal(computeAutoScrollSettleWindowMs(true), 4500)
})

test('computeSmoothScrollStep converges smoothly to dynamic target without overshooting', () => {
  let pos = 0
  let target = 900
  let elapsed = 0
  let steps = 0

  while (steps < 120) {
    // Simulate a tall image expanding scrollHeight mid-flight
    if (steps === 8) target += 320
    const res = computeSmoothScrollStep({
      currentScrollTop: pos,
      targetScrollTop: target,
      deltaMs: 16.67,
      elapsedMs: elapsed,
    })
    assert.ok(res.nextScrollTop >= pos, 'scroll must advance monotonically')
    assert.ok(res.nextScrollTop <= target, 'scroll must never overshoot target')
    pos = res.nextScrollTop
    elapsed += 16.67
    steps += 1
    if (res.done) break
  }

  assert.equal(pos, target)
  assert.ok(steps >= 10 && steps <= 70, `expected smooth glide in 10..70 frames, got ${steps}`)
})

test('computeSmoothScrollStep finishes immediately when already within threshold', () => {
  const res = computeSmoothScrollStep({
    currentScrollTop: 999.2,
    targetScrollTop: 1000,
    deltaMs: 16.67,
    elapsedMs: 10,
  })
  assert.deepEqual(res, { nextScrollTop: 1000, done: true })
})
