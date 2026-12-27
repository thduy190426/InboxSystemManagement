const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const supportSource = fs.readFileSync(
  path.join(__dirname, '../src/controllers/system/support.controller.js'),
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

describe('support.listMySupportTickets', () => {
  it('returns only tickets owned by the authenticated user', async () => {
    let queriedUserId = null
    const mockPool = {
      async execute(sql, params) {
        if (/SELECT COUNT\(\*\)/i.test(sql)) {
          return [[{ total: 1 }]]
        }
        if (/FROM support_ticket_messages/i.test(sql)) {
          return [[]]
        }
        queriedUserId = params[0]
        return [[{
          id: 1,
          ticket_code: 'SUP-MY001',
          category: 'bug_report',
          subject: 'App issue',
          message: 'Details here',
          status: 'open',
          created_at: '2026-12-20T00:00:00.000Z',
        }]]
      },
    }
    const mod = { exports: {} }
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

    const res = makeRes()
    await mod.exports.listMySupportTickets({ user: { id: 77 } }, res, (e) => { throw e })
    assert.equal(queriedUserId, 77)
    assert.equal(res.out.statusCode, 200)
    assert.equal(res.out.body.tickets.length, 1)
    assert.equal(res.out.body.tickets[0].ticketCode, 'SUP-MY001')
  })
})
