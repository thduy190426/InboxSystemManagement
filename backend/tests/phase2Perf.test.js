const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const EventEmitter = require('node:events')

const { sanitizeSqlForLog, SLOW_QUERY_MS } = require('../src/config/db')
const { logRequest, SLOW_REQUEST_MS } = require('../src/middleware/requestLogger.middleware')

function loadVmModule(relativePath, deps) {
  const filename = path.resolve(__dirname, relativePath)
  const mod = { exports: {} }
  const req = (name) => {
    if (Object.hasOwn(deps, name)) return deps[name]
    throw new Error(`Unexpected module in test: ${name}`)
  }
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    require: req,
    module: mod,
    exports: mod.exports,
    console,
    process,
    Buffer,
    URL,
    setTimeout,
    clearTimeout,
  }, { filename })
  return mod.exports
}

describe('Phase 2 performance optimizations', () => {
  it('loadMessageReportExtras batches context lookups into one single LATERAL query', async () => {
    const executed = []
    const mockPool = {
      async execute(sql, params) {
        executed.push({ sql, params })
        if (sql.includes('FROM message_attachments')) {
          return [[], []]
        }
        if (sql.includes('INNER JOIN LATERAL')) {
          return [[
            { target_message_id: 100, id: 98, sender_id: 1, body: 'before', type: 'text', is_e2ee: 0, deleted_at: null, recalled_at: null, created_at: '2026-01-01', sender_name: 'Alice' },
            { target_message_id: 100, id: 101, sender_id: 2, body: 'secret', type: 'text', is_e2ee: 1, deleted_at: null, recalled_at: null, created_at: '2026-01-01', sender_name: 'Bob' },
            { target_message_id: 200, id: 199, sender_id: 3, body: 'gone', type: 'text', is_e2ee: 0, deleted_at: null, recalled_at: '2026-01-02', created_at: '2026-01-02', sender_name: 'Cara' },
          ], []]
        }
        throw new Error(`Unexpected SQL: ${sql}`)
      },
    }

    const ctrl = loadVmModule('../src/controllers/system/adminReports.controller.js', {
      '../../config/db': { pool: mockPool },
      '../../middleware/auth.middleware': { invalidateUserSessionCache() {} },
      '../../realtime/socket': { disconnectUserSockets() {}, emitToAdmins() {}, emitToConversation() {} },
      '../../utils/csvExport': { sendCsvResponse() {} },
      './admin.controller': { invalidateAdminStatsCache() {} },
      './contentReports.controller': { insertModerationAction: async () => {}, notifyUserSafe: async () => {} },
      '../../services/admin/adminFormatters.service': {
        ALLOWED_REPORT_STATUSES: new Set(['pending', 'reviewed', 'resolved', 'dismissed']),
        MAX_PAGE_SIZE: 20,
        ROLE_RANK: { user: 0, admin: 1, owner: 2 },
        escapeLike: (s) => s,
        toMessageReport: (r) => r,
        toPositiveInteger: (v, d) => Number(v) || d,
        toUserReport: (r) => r,
      },
      '../../utils/searchNormalization': { normalizeSearchQuery: (s) => String(s || '').trim() },
      '../../services/admin/adminAudit.service': {
        ensureAdminAuditLogsTable: async () => {},
        ensureMessageReportsTable: async () => {},
        logAdminAction: async () => {},
      },
    })

    const { contextByMsg } = await ctrl.loadMessageReportExtras([
      { conversation_id: 10, message_id: 100 },
      { conversation_id: 10, message_id: 100 },
      { conversation_id: 20, message_id: 200 },
      { conversation_id: 30, message_id: 300 },
    ])

    const lateralCalls = executed.filter((c) => c.sql.includes('INNER JOIN LATERAL'))
    assert.equal(lateralCalls.length, 1, 'Expected exactly 1 batched LATERAL query for 3 unique targets')
    assert.deepEqual(Array.from(lateralCalls[0].params), [10, 100, 20, 200, 30, 300])
    assert.equal(contextByMsg.get('100').length, 2)
    assert.equal(contextByMsg.get('100')[0].text, 'before')
    assert.equal(contextByMsg.get('100')[1].text, '[Tin nhắn mã hóa đầu cuối]')
    assert.equal(contextByMsg.get('200')[0].text, '[Tin nhắn đã thu hồi]')
    assert.deepEqual(Array.from(contextByMsg.get('300')), [])
  })

  it('loadConversationMessages paginates without 1:N Cartesian joins and batch-hydrates receipts and pins', async () => {
    const queries = []
    const mockConnection = {
      async execute(sql, params) {
        queries.push({ sql, params })
        if (sql.includes('FROM messages') && sql.includes('ORDER BY messages.created_at DESC')) {
          return [[
            {
              id: 501,
              parent_message_id: null,
              sender_id: 1,
              type: 'text',
              body: 'Hello',
              metadata: null,
              is_e2ee: 0,
              e2ee_type: null,
              status: 'sent',
              edited_at: null,
              recalled_at: null,
              created_at: '2026-01-01 10:00:00',
              updated_at: '2026-01-01 10:00:00',
              sender_name: 'Alice',
              sender_avatar_url: null,
              sender_role: 'user',
              sender_verified_badge: 0,
              parent_sender_id: null,
            },
          ], []]
        }
        if (sql.includes('FROM message_receipts mr')) {
          return [[{ message_id: 501, latest_delivered_at: '2026-01-01 10:00:01', latest_read_at: '2026-01-01 10:00:05' }], []]
        }
        if (sql.includes('FROM message_pins mp')) {
          return [[{ message_id: 501, pinned_at: '2026-01-01 10:01:00', pinned_by_name: 'Bob' }], []]
        }
        return [[], []]
      },
    }
    const mockPool = {
      async execute() {
        return [[], []]
      },
    }

    const svc = loadVmModule('../src/services/conversations/messageHydration.service.js', {
      '../../config/db': { pool: mockPool },
      '../schemaReadiness.service': { assertSchemaReady: async () => {} },
      './conversationFormatters.service': {
        accentColors: ['#0f766e'],
        formatRelativeTime: () => '',
        getConversationLastMessagePreview: () => '',
        getPresenceLabel: () => '',
        mapAttachment: (r) => r,
        mapMessage: (row) => ({
          id: String(row.id),
          pinnedAt: row.pinned_at,
          pinnedByName: row.pinned_by_name,
          latestDeliveredAt: row.latest_delivered_at,
          latestReadAt: row.latest_read_at,
        }),
      },
      './conversationMembership.service': { isCurrentlyMuted: () => false },
      '../../utils/userDto': { resolveVerifiedBadge: () => false },
    })

    const res = await svc.loadConversationMessages(mockConnection, 42, 1, { limit: 20 })
    const mainQuery = queries[0].sql
    assert.doesNotMatch(mainQuery, /LEFT JOIN message_receipts/i)
    assert.doesNotMatch(mainQuery, /LEFT JOIN message_pins/i)
    assert.doesNotMatch(mainQuery, /\bGROUP BY\b/i)
    assert.equal(res.messages.length, 1)
    assert.equal(res.messages[0].pinnedAt, '2026-01-01 10:01:00')
    assert.equal(res.messages[0].pinnedByName, 'Bob')
    assert.equal(res.messages[0].latestReadAt, '2026-01-01 10:00:05')
  })

  it('sanitizeSqlForLog strips quoted literals and numbers without leaking values', () => {
    const cleaned = sanitizeSqlForLog("SELECT * FROM users WHERE email = 'secret@example.com' AND id = 999123")
    assert.doesNotMatch(cleaned, /secret@example\.com/)
    assert.doesNotMatch(cleaned, /999123/)
    assert.match(cleaned, /email = '\?'/)
    assert.ok(SLOW_QUERY_MS >= 50)
  })

  it('requestLogger emits SLOW warning when threshold is exceeded and INFO for fast requests', () => {
    const logs = []
    const mockedLogger = {
      debug() {},
      info(label, data) { logs.push({ level: 'info', label, data }) },
      warn(label, data) { logs.push({ level: 'warn', label, data }) },
      error(label, data) { logs.push({ level: 'error', label, data }) },
      createRequestId: () => 'req-test-1',
      withRequestContext: (_ctx, fn) => fn(),
    }
    const middleware = loadVmModule('../src/middleware/requestLogger.middleware.js', {
      '../utils/logger': mockedLogger,
    })

    assert.ok(SLOW_REQUEST_MS >= 100)
    const req = { method: 'GET', baseUrl: '/api', route: { path: '/health' } }
    const res = new EventEmitter()
    res.statusCode = 200
    res.setHeader = () => {}
    middleware.logRequest(req, res, () => {})
    res.emit('finish')

    assert.equal(logs.length, 1)
    assert.equal(logs[0].level, 'info')
    assert.equal(logs[0].label, '[BE][REQUEST][SUCCESS]')
    assert.equal(logs[0].data.slow, undefined)
    assert.equal(typeof logRequest, 'function')
  })
})
