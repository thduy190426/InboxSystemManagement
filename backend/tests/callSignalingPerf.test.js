const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const {
  cacheCallSignalMembership,
  getCachedCallSignalMembership,
  invalidateCallSignalMembership,
} = require('../src/services/realtime/callState.service')

describe('call:signal membership cache and rate-limit ordering', () => {
  it('caches and invalidates per-user or whole-call membership cleanly', () => {
    const callId = `call-cache-test-${Date.now()}`
    cacheCallSignalMembership(callId, {
      conversationId: 77,
      participantIds: [10, 20],
      conversationMemberIds: [10, 20, 30],
    })
    const cached = getCachedCallSignalMembership(callId)
    assert.equal(cached?.conversationId, 77)
    assert.equal(cached?.participantIds.has(10), true)
    assert.equal(cached?.conversationMemberIds.has(30), true)

    invalidateCallSignalMembership(callId, 10)
    assert.equal(getCachedCallSignalMembership(callId)?.participantIds.has(10), false)
    assert.equal(getCachedCallSignalMembership(callId)?.participantIds.has(20), true)

    invalidateCallSignalMembership(callId)
    assert.equal(getCachedCallSignalMembership(callId), null)
  })

  it('drops oversized/rate-limited call:signal packets before DB and serves cached members with 0 DB queries', async () => {
    const handlerPath = path.join(__dirname, '../src/realtime/callSignaling.handlers.js')
    const source = fs.readFileSync(handlerPath, 'utf8')
    let dbQueryCount = 0
    const emitted = []
    const callId = `call-signal-perf-${Date.now()}`

    const mockModules = {
      '../config/db': {
        pool: {
          execute: async () => {
            dbQueryCount += 1
            return [[{ id: 1 }]]
          },
          getConnection: async () => {
            throw new Error('unexpected getConnection')
          },
        },
      },
      '../utils/logger': { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      '../middleware/rateLimit.middleware': { checkSocketRateLimit: () => true },
      '../services/conversations/conversationMembership.service': {
        hasUnavailableDirectPeer: async () => false,
      },
      './socketAuth': { logSocketEvent: (_s, _e, _p, ack) => ack },
      './socketEmitters': {
        emitToConversation: () => {},
        emitToUsers: () => {},
        getConversationRoom: (id) => `conversation:${id}`,
        getUserRoom: (id) => `user:${id}`,
      },
      '../services/realtime/callState.service': require('../src/services/realtime/callState.service'),
    }

    const ctx = {
      module: { exports: {} },
      exports: {},
      console,
      process,
      Buffer,
      Date,
      Set,
      Map,
      Promise,
      setTimeout,
      clearTimeout,
      require(name) {
        if (name in mockModules) return mockModules[name]
        return require(name)
      },
    }
    ctx.exports = ctx.module.exports
    vm.runInNewContext(source, ctx)

    const listeners = new Map()
    const fakeSocket = {
      id: 'sock-1',
      user: { id: 10, public_id: 'u-10', full_name: 'Caller', avatar_url: null },
      rooms: new Set(['conversation:42']),
      data: { activeCallIds: new Set() },
      on(event, fn) {
        listeners.set(event, fn)
      },
      to(room) {
        return {
          emit(event, payload) {
            emitted.push({ room, event, payload })
          },
        }
      },
    }
    const fakeIo = {
      to(room) {
        return {
          emit(event, payload) {
            emitted.push({ room, event, payload })
          },
        }
      },
    }

    ctx.module.exports.registerCallSignalingHandlers(fakeIo, fakeSocket)
    const onSignal = listeners.get('call:signal')
    assert.equal(typeof onSignal, 'function')

    try {
      // 1. Oversized payload rejected before touching DB.
      await onSignal({
        callId,
        conversationId: '42',
        data: { sdp: 'x'.repeat(40 * 1024) },
      })
      assert.equal(dbQueryCount, 0)
      assert.equal(emitted.length, 0)

      // 2. Cached active call membership forwards ICE/SDP with 0 DB queries.
      cacheCallSignalMembership(callId, {
        conversationId: 42,
        participantIds: [10, 20],
        conversationMemberIds: [10, 20],
      })
      await onSignal({
        callId,
        conversationId: '42',
        toUserId: 20,
        data: { type: 'candidate', candidate: 'ice-1' },
      })
      assert.equal(dbQueryCount, 0)
      assert.equal(emitted.length, 1)
      assert.equal(emitted[0].room, 'user:20')

      // 3. Exceeding 80 packets/10s window drops before DB even for uncached callId.
      for (let i = 0; i < 82; i += 1) {
        await onSignal({
          callId: `${callId}-flood`,
          conversationId: '42',
          data: { type: 'candidate', i },
        })
      }
      // First 78 hit DB (cached+oversized already took 2 of 80 slots), excess drops before DB.
      assert.ok(dbQueryCount <= 78)
    } finally {
      invalidateCallSignalMembership(callId)
      invalidateCallSignalMembership(`${callId}-flood`)
    }
  })
})
