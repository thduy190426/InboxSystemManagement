const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const {
  getConversationLastMessagePreview,
  mapMessage,
} = require('../src/services/conversations/conversationFormatters.service')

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
    sent: false,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
    send(payload) {
      this.sent = true
      this.body = payload ?? null
      return this
    },
  }
}

function buildHarness({
  messageRow = { id: 55, sender_id: 1, type: 'text', status: 'sent', is_e2ee: 0, deleted_at: null, recalled_at: null },
  participantUserIds = [1, 2, 3],
  notifUserIds = [2],
  blocked = false,
} = {}) {
  const executedSql = []
  const socketEmits = []
  const convChangedEmits = []
  let committed = false
  let rolledBack = false

  const sanitizedMessage = {
    id: String(messageRow?.id || 55),
    author: 'me',
    text: '',
    isRecalled: true,
    recalledAt: messageRow?.recalled_at || '2026-12-26T04:00:00.000Z',
    senderId: messageRow?.sender_id || 1,
    senderName: 'Duy',
    attachments: [],
    reactions: [],
    mentions: [],
    replyTo: null,
  }

  const connection = {
    async beginTransaction() {},
    async commit() {
      committed = true
    },
    async rollback() {
      rolledBack = true
    },
    release() {},
    async execute(sql, params) {
      executedSql.push({ sql, params })
      if (sql.includes('FROM messages') && sql.includes('LIMIT 1')) {
        return [[messageRow].filter(Boolean)]
      }
      if (sql.includes('SELECT DISTINCT user_id FROM notifications')) {
        return [notifUserIds.map((user_id) => ({ user_id }))]
      }
      if (sql.includes('SELECT user_id') && sql.includes('FROM conversation_participants')) {
        return [participantUserIds.map((user_id) => ({ user_id }))]
      }
      return [{ affectedRows: 1 }]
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
      emitToAdmins() {},
      emitToUsers(userIds, event, payload) {
        socketEmits.push({ userIds, event, payload })
      },
    },
    '../system/admin.controller': {
      invalidateAdminStatsCache() {},
    },
    '../../services/platformSettings.service': {
      async applyTextModeration(text) {
        return { blocked: false, text }
      },
    },
    '../../services/conversations/conversationMembership.service': {
      async findActiveParticipant() {
        return { id: 10, role: 'member' }
      },
      async hasBlockedDirectContact() {
        return blocked
      },
      async hasUnavailableDirectPeer() {
        return false
      },
      async isGroupSendRestricted() {
        return false
      },
      async loadConversationMembers() {
        return []
      },
      async loadConversationPushRecipientIds() {
        return []
      },
      pushWebNotificationToUsers() {},
      async unhideAndUnarchiveParticipantsOnNewMessage() {},
      async updateConversationLastMessage() {},
      async emitConversationChanged(_conn, convId, actorId, eventType) {
        convChangedEmits.push({ convId, actorId, eventType })
      },
    },
    '../../services/conversations/mention.service': {
      async syncMentionNotifications() {},
    },
    '../../services/conversations/messageHydration.service': {
      async loadConversationMessages() {
        return { messages: [sanitizedMessage] }
      },
      async loadConversationSummary() {
        return {
          id: '3',
          lastMessage: '__MESSAGE_RECALLED__',
          lastMessageRecalled: true,
        }
      },
    },
  })

  return {
    controller,
    executedSql,
    socketEmits,
    convChangedEmits,
    getState: () => ({ committed, rolledBack }),
  }
}

describe('Message Recall & Remove-for-self (backend)', () => {
  it('blocks non-sender from recalling someone else message with 403', async () => {
    const { controller, socketEmits, getState } = buildHarness({
      messageRow: { id: 55, sender_id: 2, type: 'text', deleted_at: null, recalled_at: null },
    })
    const req = {
      user: { id: 1, full_name: 'Duy' },
      params: { conversationId: '3', messageId: '55' },
    }
    const res = createResponseMock()
    let nextErr = null
    await controller.recallMessage(req, res, (err) => {
      nextErr = err
    })

    assert.equal(nextErr, null)
    assert.equal(res.statusCode, 403)
    assert.equal(getState().rolledBack, true)
    assert.equal(socketEmits.length, 0)
  })

  it('blocks recalling system messages with 403', async () => {
    const { controller, socketEmits } = buildHarness({
      messageRow: { id: 55, sender_id: 1, type: 'system', deleted_at: null, recalled_at: null },
    })
    const req = {
      user: { id: 1, full_name: 'Duy' },
      params: { conversationId: '3', messageId: '55' },
    }
    const res = createResponseMock()
    await controller.recallMessage(req, res, (err) => {
      throw err
    })

    assert.equal(res.statusCode, 403)
    assert.equal(socketEmits.length, 0)
  })

  it('marks recalled_at, clears sensitive columns, deletes pins/reactions/notifications, and emits message:recalled', async () => {
    const { controller, executedSql, socketEmits, convChangedEmits, getState } = buildHarness({
      messageRow: { id: 55, sender_id: 1, type: 'image', deleted_at: null, recalled_at: null },
      participantUserIds: [1, 2, 3],
      notifUserIds: [2],
    })
    const req = {
      user: { id: 1, full_name: 'Trần Hoàng Duy', display_name: 'Duy' },
      params: { conversationId: '3', messageId: '55' },
    }
    const res = createResponseMock()
    await controller.recallMessage(req, res, (err) => {
      throw err
    })

    assert.equal(res.statusCode, 200)
    assert.equal(getState().committed, true)
    assert.equal(res.body.messageId, '55')
    assert.equal(res.body.message.isRecalled, true)
    assert.equal(res.body.message.text, '')
    assert.deepEqual(res.body.message.attachments, [])

    const updateSql = executedSql.find((entry) => entry.sql.includes('UPDATE messages'))
    assert.ok(updateSql)
    assert.match(updateSql.sql, /recalled_at\s*=\s*CURRENT_TIMESTAMP/)
    assert.match(updateSql.sql, /body\s*=\s*NULL/)
    assert.match(updateSql.sql, /metadata\s*=\s*NULL/)
    assert.ok(!updateSql.sql.includes('body_folded'), 'Must not directly assign generated column body_folded')
    assert.ok(!updateSql.sql.includes('has_url'), 'Must not directly assign generated column has_url')
    assert.ok(!updateSql.sql.includes('deleted_at = CURRENT_TIMESTAMP'))

    assert.ok(executedSql.some((entry) => entry.sql.includes('DELETE FROM message_pins')))
    assert.ok(executedSql.some((entry) => entry.sql.includes('DELETE FROM message_reactions')))
    assert.ok(executedSql.some((entry) => entry.sql.includes('DELETE FROM notifications')))

    const recallEmit = socketEmits.find((e) => e.event === 'message:recalled')
    assert.ok(recallEmit, 'Expected realtime message:recalled event')
    assert.deepEqual(recallEmit.userIds, [1, 2, 3])
    assert.equal(recallEmit.payload.conversationId, '3')
    assert.equal(recallEmit.payload.messageId, '55')
    assert.equal(recallEmit.payload.senderId, 1)
    assert.equal(recallEmit.payload.senderName, 'Duy')
    assert.ok(recallEmit.payload.recalledAt)

    assert.ok(convChangedEmits.some((e) => e.eventType === 'message:recalled'))
    assert.ok(socketEmits.some((e) => e.event === 'notifications:changed'))
  })

  it('is idempotent when recalling an already-recalled message (returns 200 without re-updating or re-emitting)', async () => {
    const recalledAt = '2026-12-26T03:00:00.000Z'
    const { controller, executedSql, socketEmits } = buildHarness({
      messageRow: { id: 55, sender_id: 1, type: 'text', deleted_at: null, recalled_at: recalledAt },
    })
    const req = {
      user: { id: 1, full_name: 'Duy' },
      params: { conversationId: '3', messageId: '55' },
    }
    const res = createResponseMock()
    await controller.recallMessage(req, res, (err) => {
      throw err
    })

    assert.equal(res.statusCode, 200)
    assert.equal(res.body.alreadyRecalled, true)
    assert.equal(res.body.recalledAt, recalledAt)
    assert.equal(executedSql.some((entry) => entry.sql.includes('UPDATE messages')), false)
    assert.equal(socketEmits.length, 0)
  })

  it('allows remove-for-self (deleteMessage) on any message including recalled messages and stays idempotent', async () => {
    const { controller, executedSql } = buildHarness({
      messageRow: { id: 55, sender_id: 2, type: 'text', deleted_at: null, recalled_at: '2026-12-26T03:00:00.000Z' },
    })
    const req = {
      user: { id: 1, full_name: 'Duy' },
      params: { conversationId: '3', messageId: '55' },
    }
    const res1 = createResponseMock()
    const res2 = createResponseMock()
    await controller.deleteMessage(req, res1, (err) => {
      throw err
    })
    await controller.deleteMessage(req, res2, (err) => {
      throw err
    })

    assert.equal(res1.statusCode, 204)
    assert.equal(res2.statusCode, 204)
    const hideInserts = executedSql.filter((e) => e.sql.includes('INSERT INTO message_hidden_entries'))
    assert.equal(hideInserts.length, 2)
    assert.match(hideInserts[0].sql, /ON DUPLICATE KEY UPDATE/)
  })

  it('rejects editing, pinning, forwarding, reacting, and reporting a recalled message with 409', async () => {
    const recalledRow = {
      id: 55,
      sender_id: 1,
      type: 'text',
      status: 'sent',
      is_e2ee: 0,
      deleted_at: null,
      recalled_at: '2026-12-26T03:00:00.000Z',
    }

    const editHarness = buildHarness({ messageRow: recalledRow })
    const editRes = createResponseMock()
    await editHarness.controller.updateMessage(
      { user: { id: 1 }, params: { conversationId: '3', messageId: '55' }, body: { text: 'edited' } },
      editRes,
      (err) => { throw err },
    )
    assert.equal(editRes.statusCode, 409)
    assert.equal(editRes.body.code, 'MESSAGE_RECALLED')

    const pinHarness = buildHarness({ messageRow: recalledRow })
    const pinRes = createResponseMock()
    await pinHarness.controller.toggleMessagePin(
      { user: { id: 1 }, params: { conversationId: '3', messageId: '55' } },
      pinRes,
      (err) => { throw err },
    )
    assert.equal(pinRes.statusCode, 409)

    const fwdHarness = buildHarness({ messageRow: recalledRow })
    const fwdRes = createResponseMock()
    await fwdHarness.controller.forwardMessage(
      { user: { id: 1 }, params: { conversationId: '3', messageId: '55' }, body: { targetConversationId: 4 } },
      fwdRes,
      (err) => { throw err },
    )
    assert.equal(fwdRes.statusCode, 409)

    const reactHarness = buildHarness({ messageRow: recalledRow })
    const reactRes = createResponseMock()
    await reactHarness.controller.toggleMessageReaction(
      { user: { id: 1 }, params: { conversationId: '3', messageId: '55' }, body: { emoji: '❤️' } },
      reactRes,
      (err) => { throw err },
    )
    assert.equal(reactRes.statusCode, 409)

    const reportHarness = buildHarness({
      messageRow: { ...recalledRow, sender_id: 2 },
    })
    const reportRes = createResponseMock()
    await reportHarness.controller.reportMessage(
      { user: { id: 1 }, params: { conversationId: '3', messageId: '55' }, body: { reasonCode: 'spam' } },
      reportRes,
      (err) => { throw err },
    )
    assert.equal(reportRes.statusCode, 409)
  })

  it('sanitizes recalled message, recalled replyTo, and recalled conversation preview in formatters', () => {
    const recalledAt = '2026-12-26T04:00:00.000Z'
    const mapped = mapMessage(
      {
        id: 77,
        sender_id: 2,
        type: 'image',
        body: 'SHOULD NOT LEAK',
        metadata: JSON.stringify({ secret: true }),
        is_e2ee: 1,
        recalled_at: recalledAt,
        created_at: '2026-12-26T03:50:00.000Z',
        updated_at: recalledAt,
        sender_name: 'Alice',
        pinned_at: '2026-12-26T03:55:00.000Z',
        edited_at: '2026-12-26T03:52:00.000Z',
      },
      1,
      { 77: [{ name: 'secret.png', url: '/uploads/secret.png' }] },
      { 77: [{ emoji: '👍', count: 1 }] },
      { 77: [{ id: 'u1', fullName: 'Duy' }] },
      { 77: 5 },
    )

    assert.equal(mapped.isRecalled, true)
    assert.equal(mapped.recalledAt, recalledAt)
    assert.equal(mapped.text, '')
    assert.deepEqual(mapped.attachments, [])
    assert.deepEqual(mapped.reactions, [])
    assert.deepEqual(mapped.mentions, [])
    assert.equal(mapped.metadata, undefined)
    assert.equal(mapped.isPinned, false)
    assert.equal(mapped.isEdited, false)
    assert.equal(mapped.commentCount, 0)

    const replyMapped = mapMessage(
      {
        id: 78,
        sender_id: 1,
        type: 'text',
        body: 'Normal reply',
        recalled_at: null,
        created_at: '2026-12-26T04:05:00.000Z',
        updated_at: '2026-12-26T04:05:00.000Z',
        sender_name: 'Duy',
        parent_message_id: 77,
        parent_sender_id: 2,
        parent_type: 'image',
        parent_body: 'LEAKED PARENT BODY',
        parent_is_e2ee: 1,
        parent_deleted_at: null,
        parent_recalled_at: recalledAt,
        parent_sender_name: 'Alice',
      },
      1,
    )

    assert.equal(replyMapped.replyTo.isRecalled, true)
    assert.equal(replyMapped.replyTo.recalledAt, recalledAt)
    assert.equal(replyMapped.replyTo.text, '')
    assert.equal(replyMapped.replyTo.isE2ee, false)

    const preview = getConversationLastMessagePreview({
      last_message_recalled_at: recalledAt,
      last_message_is_e2ee: 1,
      last_message_type: 'image',
      last_message_body: 'LEAKED PREVIEW',
    })
    assert.equal(preview.text, '__MESSAGE_RECALLED__')
    assert.equal(preview.isRecalled, true)
    assert.equal(preview.isAttachment, false)
    assert.equal(preview.isE2ee, false)
  })
})
