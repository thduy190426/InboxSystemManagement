const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const EventEmitter = require('node:events')
const bcrypt = require('bcryptjs')

const {
  hashPassword,
  verifyPassword,
  needsPasswordRehash,
} = require('../src/utils/passwordHash')
const { buildRedisOptions } = require('../src/config/redis')

describe('Phase 3 scale & performance hardening', () => {
  it('passwordHash uses async scrypt, verifies legacy bcrypt hashes, and flags rehash accurately', async () => {
    const scryptHash = await hashPassword('StrongP@ss123!')
    assert.match(scryptHash, /^scrypt\$16384\$8\$1\$/)
    assert.equal(await verifyPassword('StrongP@ss123!', scryptHash), true)
    assert.equal(await verifyPassword('WrongP@ss123!', scryptHash), false)
    assert.equal(needsPasswordRehash(scryptHash), false)

    const legacyHash = await bcrypt.hash('LegacyP@ss123!', 4)
    assert.equal(await verifyPassword('LegacyP@ss123!', legacyHash), true)
    assert.equal(await verifyPassword('OtherP@ss123!', legacyHash), false)
    assert.equal(needsPasswordRehash(legacyHash), true)
  })

  it('redis buildRedisOptions uses capped exponential backoff without permanently giving up and disables offline queue for commands', () => {
    const cmdOpts = buildRedisOptions({ allowOfflineQueue: false })
    assert.equal(cmdOpts.enableOfflineQueue, false)
    assert.equal(cmdOpts.enableReadyCheck, true)
    const r1 = cmdOpts.retryStrategy(1)
    const r6 = cmdOpts.retryStrategy(6)
    const r50 = cmdOpts.retryStrategy(50)
    assert.ok(typeof r1 === 'number' && r1 >= 200 && r1 <= 500)
    assert.ok(typeof r6 === 'number' && r6 >= 6000)
    assert.ok(typeof r50 === 'number' && r50 >= 10_000 && r50 <= 10_300, 'Retry strategy must never return null permanently')
  })

  it('typing:start caches permission lookups for 30s so repeated typing hits 0 DB queries', async () => {
    let dbCalls = 0
    const mockPool = {
      async execute(sql) {
        dbCalls += 1
        if (sql.includes('FROM conversation_participants cp') && sql.includes('show_typing_indicator')) {
          return [[{ id: 1, conversation_type: 'group', show_typing_indicator: 1 }], []]
        }
        return [[], []]
      },
    }

    const filename = path.resolve(__dirname, '../src/realtime/typing.handlers.js')
    const mod = { exports: {} }
    const deps = {
      '../config/db': { pool: mockPool },
      '../middleware/rateLimit.middleware': { checkSocketRateLimit: () => true },
      './socketEmitters': {
        getConversationRoom: (id) => `conv:${id}`,
        getUserRoom: (id) => `user:${id}`,
      },
    }
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
      require: (name) => deps[name],
      module: mod,
      exports: mod.exports,
      Map,
      Set,
      Date,
      Number,
      String,
    }, { filename })

    const emitted = []
    const io = {
      to: () => ({
        except: () => ({
          emit: (evt, payload) => emitted.push({ evt, payload }),
        }),
      }),
    }
    const socket = new EventEmitter()
    socket.user = { id: 7, public_id: 'usr-7', full_name: 'Tester' }
    socket.rooms = new Set(['conv:55'])
    socket.data = { typingConversations: new Set() }
    socket.leave = () => {}

    mod.exports.registerTypingHandlers(io, socket)

    await Promise.all(socket.listeners('typing:start').map((fn) => fn({ conversationId: '55' })))
    await Promise.all(socket.listeners('typing:start').map((fn) => fn({ conversationId: '55' })))
    await Promise.all(socket.listeners('typing:start').map((fn) => fn({ conversationId: '55' })))

    assert.equal(dbCalls, 1, 'Expected only 1 DB query across 3 consecutive typing:start events')
    assert.equal(emitted.length, 3)

    mod.exports.invalidateTypingPermissionCache(55, 7)
    await Promise.all(socket.listeners('typing:start').map((fn) => fn({ conversationId: '55' })))
    assert.equal(dbCalls, 2, 'Expected fresh DB lookup after cache invalidation')
  })
})
