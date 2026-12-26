const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const controllerPath = path.join(__dirname, '../src/controllers/core/messageActions.controller.js')

function loadController(overrides = {}) {
  const source = readFileSync(controllerPath, 'utf8')
  const module = { exports: {} }
  const wrapped = `(function(require, module, exports, __filename, __dirname) {\n${source}\n})`
  const fn = vm.runInThisContext(wrapped, { filename: controllerPath })
  fn(
    (reqPath) => {
      if (Object.prototype.hasOwnProperty.call(overrides, reqPath)) {
        return overrides[reqPath]
      }
      if (reqPath.startsWith('.')) {
        return require(path.resolve(path.dirname(controllerPath), reqPath))
      }
      return require(reqPath)
    },
    module,
    module.exports,
    controllerPath,
    path.dirname(controllerPath),
  )
  return module.exports
}

function createResponseMock() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
  }
}

function buildHarness({
  messageRow = { id: 55, sender_id: 2, type: 'text', deleted_at: null },
  existingReports = [],
  duplicateOnInsert = false,
} = {}) {
  const inserted = []
  const adminEvents = []
  let cacheInvalidations = 0

  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql, params) {
      if (sql.includes('FROM messages')) {
        return [[messageRow].filter(Boolean)]
      }
      if (sql.includes('SELECT id') && sql.includes('FROM message_reports')) {
        return [existingReports]
      }
      if (sql.includes('INSERT INTO message_reports')) {
        if (duplicateOnInsert) {
          const err = new Error('Duplicate entry')
          err.code = 'ER_DUP_ENTRY'
          throw err
        }
        inserted.push({ sql, params })
        return [{ affectedRows: 1 }]
      }
      return [[]]
    },
  }

  const controller = loadController({
    '../../config/db': {
      pool: {
        async getConnection() {
          return connection
        },
      },
    },
    '../../services/schemaReadiness.service': {
      async assertSchemaReady() {},
    },
    '../../realtime/socket': {
      emitToAdmins(event, payload) {
        adminEvents.push({ event, payload })
      },
      emitToUsers() {},
    },
    '../system/admin.controller': {
      invalidateAdminStatsCache() {
        cacheInvalidations += 1
      },
    },
    '../../services/platformSettings.service': {
      applyTextModeration: async (t) => ({ isBlocked: false, modified: t }),
    },
    '../../services/conversations/conversationMembership.service': {
      findActiveParticipant: async () => ({ user_id: 1 }),
      emitConversationChanged: async () => {},
      hasBlockedDirectContact: async () => false,
      hasUnavailableDirectPeer: async () => false,
      isGroupSendRestricted: async () => false,
      loadConversationMembers: async () => [],
      loadConversationPushRecipientIds: async () => [],
      pushWebNotificationToUsers: async () => {},
      unhideAndUnarchiveParticipantsOnNewMessage: async () => {},
      updateConversationLastMessage: async () => {},
    },
    '../../services/conversations/mention.service': {
      syncMentionNotifications: async () => {},
    },
    '../../services/conversations/messageHydration.service': {
      loadConversationMessages: async () => ({ messages: [] }),
      loadConversationSummary: async () => null,
    },
  })

  return { controller, inserted, adminEvents, getCacheInvalidations: () => cacheInvalidations }
}

describe('messageActions.controller reportMessage validation and single-report enforcement', () => {
  it('accepts a valid preset reason with optional details and returns 201', async () => {
    const { controller, inserted, adminEvents, getCacheInvalidations } = buildHarness()
    const res = createResponseMock()
    await controller.reportMessage(
      {
        user: { id: 1 },
        params: { conversationId: '10', messageId: '55' },
        body: { reasonCode: 'scam', customReason: 'Gửi link giả mạo ngân hàng' },
      },
      res,
      (err) => {
        throw err
      },
    )

    assert.equal(res.statusCode, 201)
    assert.equal(res.body.reportedByMe, true)
    assert.equal(inserted.length, 1)
    assert.equal(inserted[0].params[5], 'Lừa đảo hoặc liên kết độc hại — Gửi link giả mạo ngân hàng')
    assert.equal(adminEvents.length, 1)
    assert.equal(getCacheInvalidations(), 1)
  })

  it('accepts a valid custom other reason and rejects too-short or missing reasons with 422', async () => {
    const { controller, inserted } = buildHarness()

    const badEmpty = createResponseMock()
    await controller.reportMessage(
      { user: { id: 1 }, params: { conversationId: '10', messageId: '55' }, body: {} },
      badEmpty,
      (err) => {
        throw err
      },
    )
    assert.equal(badEmpty.statusCode, 422)

    const badShortOther = createResponseMock()
    await controller.reportMessage(
      {
        user: { id: 1 },
        params: { conversationId: '10', messageId: '55' },
        body: { reasonCode: 'other', customReason: 'ngắn quá' },
      },
      badShortOther,
      (err) => {
        throw err
      },
    )
    assert.equal(badShortOther.statusCode, 422)

    const goodOther = createResponseMock()
    await controller.reportMessage(
      {
        user: { id: 1 },
        params: { conversationId: '10', messageId: '55' },
        body: { reasonCode: 'other', customReason: 'Nội dung này vi phạm quy định cộng đồng nghiêm trọng' },
      },
      goodOther,
      (err) => {
        throw err
      },
    )
    assert.equal(goodOther.statusCode, 201)
    assert.equal(inserted[0].params[5], 'Khác: Nội dung này vi phạm quy định cộng đồng nghiêm trọng')
  })

  it('rejects duplicate report on the same message with 409 (both pre-check and ER_DUP_ENTRY race)', async () => {
    const preCheck = buildHarness({ existingReports: [{ id: 99 }] })
    const res1 = createResponseMock()
    await preCheck.controller.reportMessage(
      {
        user: { id: 1 },
        params: { conversationId: '10', messageId: '55' },
        body: { reasonCode: 'spam' },
      },
      res1,
      (err) => {
        throw err
      },
    )
    assert.equal(res1.statusCode, 409)
    assert.equal(res1.body.code, 'MESSAGE_ALREADY_REPORTED')
    assert.equal(preCheck.inserted.length, 0)

    const dupRace = buildHarness({ duplicateOnInsert: true })
    const res2 = createResponseMock()
    await dupRace.controller.reportMessage(
      {
        user: { id: 1 },
        params: { conversationId: '10', messageId: '55' },
        body: { reasonCode: 'spam' },
      },
      res2,
      (err) => {
        throw err
      },
    )
    assert.equal(res2.statusCode, 409)
    assert.equal(res2.body.code, 'MESSAGE_ALREADY_REPORTED')
  })

  it('rejects reporting own message or system message with 422', async () => {
    const own = buildHarness({ messageRow: { id: 55, sender_id: 1, type: 'text', deleted_at: null } })
    const resOwn = createResponseMock()
    await own.controller.reportMessage(
      {
        user: { id: 1 },
        params: { conversationId: '10', messageId: '55' },
        body: { reasonCode: 'spam' },
      },
      resOwn,
      (err) => {
        throw err
      },
    )
    assert.equal(resOwn.statusCode, 422)

    const sys = buildHarness({ messageRow: { id: 55, sender_id: 2, type: 'system', deleted_at: null } })
    const resSys = createResponseMock()
    await sys.controller.reportMessage(
      {
        user: { id: 1 },
        params: { conversationId: '10', messageId: '55' },
        body: { reasonCode: 'spam' },
      },
      resSys,
      (err) => {
        throw err
      },
    )
    assert.equal(resSys.statusCode, 422)
  })
})
