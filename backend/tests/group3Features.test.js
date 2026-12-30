const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const supportSource = fs.readFileSync(
  path.join(__dirname, '../src/controllers/system/support.controller.js'),
  'utf8',
)
const adminSource = fs.readFileSync(
  path.join(__dirname, '../src/controllers/system/admin.controller.js'),
  'utf8',
)

function makeRes() {
  const out = { statusCode: 200, body: null }
  return {
    out,
    status(code) { out.statusCode = code; return this },
    json(body) { out.body = body; return this },
  }
}

describe('support.lookupSupportTicket', () => {
  it('validates code + email and returns only non-sensitive ticket status fields', async () => {
    const mod = { exports: {} }
    const mockPool = {
      async execute(_sql, params) {
        if (params[0] === 'SUP-A1B2C3' && params[1] === 'owner@example.invalid') {
          return [[{
            ticket_code: 'SUP-A1B2C3',
            category: '2fa_recovery',
            subject: 'Recover 2FA',
            status: 'in_progress',
            created_at: '2026-12-01T10:00:00.000Z',
            message: 'secret body should not be selected or returned',
          }]]
        }
        return [[]]
      },
    }
    vm.runInNewContext(supportSource, {
      module: mod,
      exports: mod.exports,
      require(name) {
        if (name === 'crypto') return require('node:crypto')
        if (name === '../../config/db') return { pool: mockPool }
        if (name === '../../realtime/socket') return { emitToAdmins: () => {} }
        if (name === './admin.controller') return { invalidateAdminStatsCache: () => {} }
        if (name === '../../services/schemaReadiness.service') return { assertSchemaReady: async () => {} }
        if (name === '../../services/subscriptions/subscriptionPlans') return { resolveEffectiveTier: (t) => t || 'free' }
        throw new Error(`Unexpected require: ${name}`)
      },
    })

    const bad = makeRes()
    await mod.exports.lookupSupportTicket({ query: { code: 'BAD', email: 'owner@example.invalid' } }, bad, (e) => { throw e })
    assert.equal(bad.out.statusCode, 400)

    const mismatch = makeRes()
    await mod.exports.lookupSupportTicket({ query: { code: 'SUP-A1B2C3', email: 'other@example.invalid' } }, mismatch, (e) => { throw e })
    assert.equal(mismatch.out.statusCode, 404)

    const ok = makeRes()
    await mod.exports.lookupSupportTicket({ query: { code: 'sup-a1b2c3', email: 'OWNER@example.invalid' } }, ok, (e) => { throw e })
    assert.equal(ok.out.statusCode, 200)
    assert.deepEqual(Object.keys(ok.out.body.ticket).sort(), [
      'adminReply',
      'category',
      'closedAt',
      'createdAt',
      'messages',
      'priority',
      'repliedAt',
      'status',
      'subject',
      'ticketCode',
    ])
  })
})

describe('admin.sendAdminAnnouncement', () => {
  it('validates input, inserts batched notifications, broadcasts, and logs non-PII audit', async () => {
    const inserts = []
    const audits = []
    const broadcasts = []
    const mockPool = {
      async execute(sql, params) {
        if (sql.includes('SELECT id FROM users')) {
          return [[{ id: 1 }, { id: 2 }, { id: 3 }]]
        }
        if (sql.includes('INSERT INTO notifications')) {
          inserts.push({ sql, params })
          return [{ affectedRows: 3 }]
        }
        return [[]]
      },
    }
    const mod = { exports: {} }
    vm.runInNewContext(adminSource, {
      module: mod,
      exports: mod.exports,
      require(name) {
        if (name === '../../config/db') return { pool: mockPool }
        if (name === '../../utils/logger') return { warn() {} }
        if (name === '../../realtime/socket') return { emitBroadcast: (...a) => broadcasts.push(a) }
        if (name === '../../utils/searchNormalization') return require('../src/utils/searchNormalization')
        if (name === '../../utils/richNotificationContent') return require('../src/utils/richNotificationContent')
        if (name === '../../services/admin/adminFormatters.service') {
          return { MAX_PAGE_SIZE: 100, escapeLike: (s) => s, fillDays: () => [], toPositiveInteger: (v, d) => Number(v) || d }
        }
        if (name === '../../services/admin/adminAudit.service') {
          return {
            ensureAdminAuditLogsTable: async () => {},
            ensureMessageReportsTable: async () => {},
            logAdminAction: async (...a) => { audits.push(a) },
          }
        }
        throw new Error(`Unexpected require: ${name}`)
      },
    })

    const bad = makeRes()
    await mod.exports.sendAdminAnnouncement({ body: { title: 'Hi', body: 'short', audience: 'all' }, user: { id: 9 } }, bad, (e) => { throw e })
    assert.equal(bad.out.statusCode, 422)

    const ok = makeRes()
    await mod.exports.sendAdminAnnouncement(
      { body: { title: 'Bảo trì hệ thống', body: 'Hệ thống sẽ bảo trì vào 23:00 tối nay trong 15 phút.', audience: 'all' }, user: { id: 9 } },
      ok,
      (e) => { throw e },
    )
    assert.equal(ok.out.statusCode, 201)
    assert.equal(ok.out.body.recipientCount, 3)
    assert.equal(inserts.length, 1)
    assert.equal(broadcasts.length, 1)
    assert.equal(audits.length, 1)
    assert.equal(audits[0][2], 'send_announcement')
    assert.deepEqual(JSON.parse(JSON.stringify(audits[0][5])), { scope: 'all', format: 'plain', recipientCount: 3 })
  })
})
