const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const adminFormatters = require('../src/services/admin/adminFormatters.service')

const adminControllerPath = path.join(__dirname, '../src/controllers/system/admin.controller.js')
const adminUsersControllerPath = path.join(__dirname, '../src/controllers/system/adminUsers.controller.js')
const adminReportsControllerPath = path.join(__dirname, '../src/controllers/system/adminReports.controller.js')
const adminSupportControllerPath = path.join(__dirname, '../src/controllers/system/adminSupport.controller.js')

function loadModule(filePath, dependencies) {
  const source = readFileSync(filePath, 'utf8')
  const module = { exports: {} }
  const wrapped = `(function(require, module, exports, __filename, __dirname) {\n${source}\n})`
  const fn = vm.runInThisContext(wrapped, { filename: filePath })
  fn(
    (request) => {
      if (Object.prototype.hasOwnProperty.call(dependencies, request)) {
        return dependencies[request]
      }
      if (request.startsWith('.')) {
        return require(path.resolve(path.dirname(filePath), request))
      }
      return require(request)
    },
    module,
    module.exports,
    filePath,
    path.dirname(filePath),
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

describe('Admin operations (Support Tickets, Recovery, RBAC, Report Locks)', () => {
  it('lists support tickets, filters by status/category/search, and resolves guest email matches', async () => {
    const executedQueries = []
    const tickets = [
      {
        id: 11,
        ticket_code: 'SUP-AAA111',
        user_id: null,
        name: 'Guest User',
        email: 'guest@example.test',
        category: '2fa_recovery',
        subject: 'Lost authenticator',
        message: 'Please reset my 2FA',
        status: 'open',
        created_at: new Date('2026-12-16T08:00:00Z'),
        joined_user_public_id: null,
        joined_user_role: null,
        joined_user_is_active: null,
        joined_user_two_factor_enabled: null,
        joined_user_is_email_verified: null,
      },
      {
        id: 12,
        ticket_code: 'SUP-BBB222',
        user_id: 22,
        name: 'Member Two',
        email: 'member2@example.test',
        category: 'bug_report',
        subject: 'Notification sound',
        message: 'Minor UI issue',
        status: 'resolved',
        created_at: new Date('2026-12-15T08:00:00Z'),
        joined_user_public_id: 'usr-22',
        joined_user_role: 'user',
        joined_user_is_active: 1,
        joined_user_two_factor_enabled: 0,
        joined_user_is_email_verified: 1,
      },
    ]

    const poolMock = {
      async execute(sql, params = []) {
        executedQueries.push({ sql, params })
        if (sql.includes('SELECT COUNT(*) AS total')) {
          return [[{ total: 1 }]]
        }
        if (sql.includes('GROUP BY status')) {
          return [[
            { status: 'open', total: 1 },
            { status: 'in_progress', total: 0 },
            { status: 'resolved', total: 1 },
          ]]
        }
        if (sql.includes('FROM support_tickets AS st')) {
          return [[tickets[0]]]
        }
        if (sql.includes('email IN (')) {
          assert.ok(!sql.includes('LOWER(email)'), 'Expected index-friendly email IN (...) without LOWER(email)')
          return [[
            {
              public_id: 'usr-guest-99',
              email: 'guest@example.test',
              role: 'user',
              is_active: 1,
              two_factor_enabled: 1,
              is_email_verified: 1,
            },
          ]]
        }
        return [[]]
      },
    }

    const supportController = loadModule(adminSupportControllerPath, {
      '../../config/db': { pool: poolMock },
      '../../services/schemaReadiness.service': { assertSchemaReady: async () => true },
      '../../services/admin/adminFormatters.service': adminFormatters,
      '../../services/admin/adminAudit.service': {
        logAdminAction: async () => undefined,
        runAdminTransaction: async (fn) => fn(poolMock),
      },
    })

    const res = createResponseMock()
    await supportController.getAdminSupportTickets(
      { query: { status: 'open', category: '2fa_recovery', search: 'Lost' } },
      res,
      (err) => { throw err },
    )

    assert.equal(res.statusCode, 200)
    assert.equal(res.body.tickets.length, 1)
    assert.equal(res.body.tickets[0].ticketCode, 'SUP-AAA111')
    assert.deepEqual(res.body.tickets[0].matchedUser, {
      publicId: 'usr-guest-99',
      role: 'user',
      isActive: true,
      twoFactorEnabled: true,
      isEmailVerified: true,
    })
    assert.deepEqual(res.body.statusCounts, { open: 1, in_progress: 0, resolved: 1, closed: 0 })
    assert.ok(executedQueries.some((q) => q.sql.includes('st.status = ?') && q.sql.includes('st.category = ?')))
  })

  it('updates support ticket status with FOR UPDATE lock and logs only non-PII metadata', async () => {
    const auditLogs = []
    let currentStatus = 'open'
    const connectionMock = {
      async execute(sql, params = []) {
        if (sql.includes('FROM support_tickets') && sql.includes('FOR UPDATE')) {
          return [[{ id: 11, ticket_code: 'SUP-AAA111', status: currentStatus }]]
        }
        if (sql.startsWith('UPDATE support_tickets')) {
          currentStatus = params[0]
          return [{ affectedRows: 1 }]
        }
        return [[]]
      },
    }
    const poolMock = {
      async execute(sql) {
        if (sql.includes('FROM support_tickets AS st')) {
          return [[{
            id: 11,
            ticket_code: 'SUP-AAA111',
            user_id: null,
            name: 'Confidential Name',
            email: 'secret-user@example.test',
            category: '2fa_recovery',
            subject: 'Private Secret Subject',
            message: 'Private body',
            status: currentStatus,
            created_at: new Date('2026-12-16T08:00:00Z'),
            joined_user_public_id: null,
          }]]
        }
        return [[]]
      },
    }

    const supportController = loadModule(adminSupportControllerPath, {
      '../../config/db': { pool: poolMock },
      '../../services/schemaReadiness.service': { assertSchemaReady: async () => true },
      '../../services/admin/adminFormatters.service': adminFormatters,
      '../../services/admin/adminAudit.service': {
        logAdminAction: async (_conn, actor, action, targetType, targetId, details) => {
          auditLogs.push({ actor, action, targetType, targetId, details })
        },
        runAdminTransaction: async (fn) => fn(connectionMock),
      },
    })

    const badRes = createResponseMock()
    await supportController.updateAdminSupportTicket(
      { params: { ticketCode: 'SUP-AAA111' }, body: { status: 'invalid' }, user: { id: 2, role: 'admin' } },
      badRes,
      (err) => { throw err },
    )
    assert.equal(badRes.statusCode, 422)

    const okRes = createResponseMock()
    await supportController.updateAdminSupportTicket(
      { params: { ticketCode: 'sup-aaa111' }, body: { status: 'resolved' }, user: { id: 2, public_id: 'adm-2', role: 'admin' } },
      okRes,
      (err) => { throw err },
    )
    assert.equal(okRes.statusCode, 200)
    assert.equal(okRes.body.ticket.status, 'resolved')
    assert.equal(auditLogs.length, 1)
    assert.equal(auditLogs[0].action, 'resolve_support_ticket')
    assert.deepEqual(auditLogs[0].details, {
      ticketCode: 'SUP-AAA111',
      ticketStatus: 'resolved',
      hasAdminReply: false,
    })
  })

  it('enforces RBAC on email verification and emergency 2FA reset, revokes sessions, and disconnects sockets', async () => {
    const auditLogs = []
    const disconnectedUsers = []
    const cacheInvalidated = []
    const executedTxSql = []
    let targetUserRow = {
      id: 50,
      public_id: 'usr-50',
      role: 'user',
      is_email_verified: 0,
      two_factor_enabled: 1,
    }

    const txConn = {
      async execute(sql) {
        executedTxSql.push(sql)
        if (sql.includes('is_email_verified = 1')) {
          targetUserRow = { ...targetUserRow, is_email_verified: 1 }
        }
        if (sql.includes('two_factor_enabled = 0')) {
          targetUserRow = { ...targetUserRow, two_factor_enabled: 0 }
        }
        return [{ affectedRows: 1 }]
      },
    }

    const poolMock = {
      async execute(sql, params) {
        if (sql.includes('FROM users WHERE public_id = ?')) {
          if (params[0] === 'owner-1') {
            return [[{ id: 1, public_id: 'owner-1', role: 'owner', is_email_verified: 0, two_factor_enabled: 1 }]]
          }
          if (params[0] === 'adm-self') {
            return [[{ id: 2, public_id: 'adm-self', role: 'admin', is_email_verified: 1, two_factor_enabled: 1 }]]
          }
          return [[targetUserRow]]
        }
        return [[]]
      },
    }

    const usersController = loadModule(adminUsersControllerPath, {
      '../../config/db': { pool: poolMock },
      '../../utils/validation': { validateRegisterPayload: () => ({ valid: true, errors: {} }) },
      '../../utils/userProfileColumns': { ensureUserProfileColumns: async () => undefined },
      '../../middleware/auth.middleware': { invalidateUserSessionCache: (id) => cacheInvalidated.push(id) },
      '../../realtime/socket': {
        disconnectUserSessions: async () => undefined,
        disconnectUserSockets: async (ids, payload) => disconnectedUsers.push({ ids, payload }),
        emitToUsers: () => undefined,
      },
      '../../services/admin/adminFormatters.service': adminFormatters,
      '../../services/admin/adminAudit.service': {
        ensureAdminAuditLogsTable: async () => undefined,
        ensureMessageReportsTable: async () => undefined,
        logAdminAction: async (_c, _a, action, targetType, targetId, details) => {
          auditLogs.push({ action, targetType, targetId, details })
        },
        runAdminTransaction: async (fn) => fn(txConn),
      },
    })

    // Cannot reset self 2FA from admin panel
    const self2faRes = createResponseMock()
    await usersController.resetAdminUserTwoFactor(
      { params: { id: 'adm-self' }, user: { id: 2, public_id: 'adm-self', role: 'admin' } },
      self2faRes,
      (err) => { throw err },
    )
    assert.equal(self2faRes.statusCode, 403)

    // Admin cannot verify owner email or reset owner 2FA
    const ownerVerifyRes = createResponseMock()
    await usersController.verifyAdminUserEmail(
      { params: { id: 'owner-1' }, user: { id: 2, public_id: 'adm-self', role: 'admin' } },
      ownerVerifyRes,
      (err) => { throw err },
    )
    assert.equal(ownerVerifyRes.statusCode, 403)

    const owner2faRes = createResponseMock()
    await usersController.resetAdminUserTwoFactor(
      { params: { id: 'owner-1' }, user: { id: 2, public_id: 'adm-self', role: 'admin' } },
      owner2faRes,
      (err) => { throw err },
    )
    assert.equal(owner2faRes.statusCode, 403)

    // Admin can verify lower-ranked user's email
    const verifyRes = createResponseMock()
    await usersController.verifyAdminUserEmail(
      { params: { id: 'usr-50' }, user: { id: 2, public_id: 'adm-self', role: 'admin' } },
      verifyRes,
      (err) => { throw err },
    )
    assert.equal(verifyRes.statusCode, 200)
    assert.equal(verifyRes.body.isEmailVerified, true)

    // Admin can reset lower-ranked user's 2FA
    const resetRes = createResponseMock()
    await usersController.resetAdminUserTwoFactor(
      { params: { id: 'usr-50' }, user: { id: 2, public_id: 'adm-self', role: 'admin' } },
      resetRes,
      (err) => { throw err },
    )
    assert.equal(resetRes.statusCode, 200)
    assert.equal(resetRes.body.twoFactorEnabled, false)
    assert.ok(executedTxSql.some((sql) => sql.includes('two_factor_secret = NULL') && sql.includes('two_factor_backup_codes = NULL')))
    assert.ok(executedTxSql.some((sql) => sql.includes('UPDATE user_sessions') && sql.includes('revoked_at = CURRENT_TIMESTAMP')))
    assert.deepEqual(disconnectedUsers[0].ids, [50])
    assert.equal(auditLogs.map((l) => l.action).join(','), 'verify_user_email,reset_2fa')
  })

  it('disconnects targeted socket sessions on revokeAdminUserSession, maps ER_DUP_ENTRY to 409, and emits role updates', async () => {
    const revokedSessionsDisconnected = []
    const emittedRoleEvents = []
    let throwDupOnUpdate = false

    const usersController = loadModule(adminUsersControllerPath, {
      '../../config/db': {
        pool: {
          async execute(sql) {
            if (sql.includes('FROM users') && sql.includes('WHERE public_id = ?')) {
              return [[{
                id: 30,
                public_id: 'usr-30',
                role: 'user',
                full_name: 'Member Thirty',
                email: 'm30@example.test',
                phone: '0900000030',
                gender: 'other',
              }]]
            }
            return [[]]
          },
        },
      },
      '../../utils/validation': { validateRegisterPayload: () => ({ valid: true, errors: {} }) },
      '../../utils/userProfileColumns': { ensureUserProfileColumns: async () => undefined },
      '../../middleware/auth.middleware': { invalidateUserSessionCache: () => undefined },
      '../../realtime/socket': {
        disconnectUserSessions: async (uid, opts) => revokedSessionsDisconnected.push({ uid, opts }),
        disconnectUserSockets: async () => undefined,
        emitToUsers: (uids, event, payload) => emittedRoleEvents.push({ uids, event, payload }),
      },
      '../../services/admin/adminFormatters.service': adminFormatters,
      '../../services/admin/adminAudit.service': {
        ensureAdminAuditLogsTable: async () => undefined,
        ensureMessageReportsTable: async () => undefined,
        logAdminAction: async () => undefined,
        runAdminTransaction: async (fn) => {
          const conn = {
            async execute(sql) {
              if (sql.startsWith('UPDATE user_sessions')) {
                return [{ affectedRows: 1 }]
              }
              if (sql.startsWith('UPDATE users')) {
                if (throwDupOnUpdate) {
                  const err = new Error("Duplicate entry 'dup@example.test' for key 'users.email'")
                  err.code = 'ER_DUP_ENTRY'
                  throw err
                }
                return [{ affectedRows: 1 }]
              }
              if (sql.startsWith('SELECT') && sql.includes('FROM users')) {
                return [[{
                  public_id: 'usr-30',
                  full_name: 'Member Thirty',
                  display_name: null,
                  email: 'm30@example.test',
                  phone: null,
                  gender: 'other',
                  avatar_url: null,
                  role: 'agent',
                  presence: 'online',
                  is_active: 1,
                  last_seen_at: null,
                  created_at: new Date(),
                  updated_at: new Date(),
                }]]
              }
              return [[]]
            },
          }
          return fn(conn)
        },
      },
    })

    const revokeRes = createResponseMock()
    await usersController.revokeAdminUserSession(
      { params: { id: 'usr-30', sessionId: '777' }, user: { id: 1, public_id: 'owner-1', role: 'owner' } },
      revokeRes,
      (err) => { throw err },
    )
    assert.equal(revokeRes.statusCode, 200)
    assert.equal(revokedSessionsDisconnected.length, 1)
    assert.deepEqual(revokedSessionsDisconnected[0].opts.targetSessionIds, [777])

    // Promotion role change emits auth:role-updated
    const promoteRes = createResponseMock()
    await usersController.updateAdminUser(
      { params: { id: 'usr-30' }, body: { role: 'agent' }, user: { id: 1, public_id: 'owner-1', role: 'owner' } },
      promoteRes,
      (err) => { throw err },
    )
    assert.equal(promoteRes.statusCode, 200)
    assert.deepEqual(emittedRoleEvents[0], {
      uids: [30],
      event: 'auth:role-updated',
      payload: { role: 'agent' },
    })

    // ER_DUP_ENTRY race maps to 409
    throwDupOnUpdate = true
    const dupRes = createResponseMock()
    await usersController.updateAdminUser(
      { params: { id: 'usr-30' }, body: { fullName: 'Updated Name' }, user: { id: 1, public_id: 'owner-1', role: 'owner' } },
      dupRes,
      (err) => { throw err },
    )
    assert.equal(dupRes.statusCode, 409)
    assert.ok(dupRes.body.errors.email)

    // deleteAdminUser scrubs email verification & 2FA secrets
    const scrubbedQueries = []
    const deleteController = loadModule(adminUsersControllerPath, {
      '../../config/db': {
        pool: {
          async getConnection() {
            return {
              async beginTransaction() {},
              async commit() {},
              async rollback() {},
              release() {},
              async execute(sql) {
                scrubbedQueries.push(sql)
                if (sql.includes('FROM users') && sql.includes('WHERE public_id = ?')) {
                  return [[{ id: 30, public_id: 'usr-30', role: 'user' }]]
                }
                return [{ affectedRows: 1 }]
              },
            }
          },
        },
      },
      '../../utils/validation': { validateRegisterPayload: () => ({ valid: true, errors: {} }) },
      '../../utils/userProfileColumns': { ensureUserProfileColumns: async () => undefined },
      '../../middleware/auth.middleware': { invalidateUserSessionCache: () => undefined },
      '../../realtime/socket': {
        disconnectUserSessions: async () => undefined,
        disconnectUserSockets: async () => undefined,
        emitToUsers: () => undefined,
      },
      '../../services/admin/adminFormatters.service': adminFormatters,
      '../../services/admin/adminAudit.service': {
        ensureAdminAuditLogsTable: async () => undefined,
        ensureMessageReportsTable: async () => undefined,
        logAdminAction: async () => undefined,
        runAdminTransaction: async (fn) => fn(poolMock),
      },
    })
    const delRes = createResponseMock()
    await deleteController.deleteAdminUser(
      { params: { id: 'usr-30' }, user: { id: 1, public_id: 'owner-1', role: 'owner' } },
      delRes,
      (err) => { throw err },
    )
    assert.equal(delRes.statusCode, 200)
    assert.ok(scrubbedQueries.some((q) =>
      q.includes('is_email_verified = 0') &&
      q.includes('two_factor_enabled = 0') &&
      q.includes('two_factor_secret = NULL') &&
      q.includes('two_factor_backup_codes = NULL'),
    ))
  })

  it('locks reports FOR UPDATE, clears action_taken when dismissed, masks E2EE body, and exposes openSupportTickets', async () => {
    const reportQueries = []
    let currentActionTaken = 'delete_message'
    let currentStatus = 'reviewed'

    const connMock = {
      async beginTransaction() {},
      async commit() {},
      async rollback() {},
      release() {},
      async execute(sql, params = []) {
        reportQueries.push({ sql, params })
        if (sql.includes('FROM message_reports') && sql.includes('FOR UPDATE')) {
          return [[{ id: 5, message_id: 99, conversation_id: 10, reported_user_id: 40 }]]
        }
        if (sql.startsWith('UPDATE message_reports')) {
          currentStatus = params[0]
          if (params[3] === 'dismissed') {
            currentActionTaken = null
          }
          return [{ affectedRows: 1 }]
        }
        return [[]]
      },
    }

    const poolMock = {
      async getConnection() {
        return connMock
      },
      async execute(sql) {
        reportQueries.push({ sql, params: [] })
        if (sql.includes('FROM message_reports') && sql.includes('messages.is_e2ee AS message_is_e2ee')) {
          return [[{
            public_id: 'rep-5',
            message_id: 99,
            conversation_id: 10,
            reason: 'spam',
            status: currentStatus,
            resolution_note: null,
            action_taken: currentActionTaken,
            reviewed_at: new Date(),
            created_at: new Date(),
            updated_at: new Date(),
            message_text: 'ciphertext==',
            message_type: 'text',
            message_deleted_at: null,
            message_is_e2ee: 1,
            conversation_name: 'Secret Room',
            reporter_public_id: 'u1',
            reporter_name: 'Reporter',
            reporter_email: 'r@example.test',
            reported_public_id: 'u40',
            reported_name: 'Target',
            reported_email: 't@example.test',
            reported_is_active: 1,
            reviewer_public_id: 'adm-1',
            reviewer_name: 'Admin',
          }]]
        }
        return [[]]
      },
    }

    const reportsController = loadModule(adminReportsControllerPath, {
      '../../config/db': { pool: poolMock },
      '../../middleware/auth.middleware': { invalidateUserSessionCache: () => undefined },
      '../../realtime/socket': {
        disconnectUserSockets: async () => undefined,
        emitToConversation: () => undefined,
      },
      '../../services/admin/adminFormatters.service': adminFormatters,
      '../../services/admin/adminAudit.service': {
        ensureAdminAuditLogsTable: async () => undefined,
        ensureMessageReportsTable: async () => undefined,
        logAdminAction: async () => undefined,
      },
    })

    const res = createResponseMock()
    await reportsController.updateMessageReport(
      { params: { id: 'rep-5' }, body: { status: 'dismissed', action: 'none' }, user: { id: 1, role: 'owner' } },
      res,
      (err) => { throw err },
    )

    assert.equal(res.statusCode, 200)
    assert.equal(res.body.report.status, 'dismissed')
    assert.equal(res.body.report.actionTaken, null)
    assert.equal(res.body.report.messageText, '[Tin nhắn mã hóa đầu cuối]')
    assert.ok(reportQueries.some((q) => q.sql.includes('FOR UPDATE')))
    assert.ok(reportQueries.some((q) => q.sql.includes("CASE WHEN ? = 'dismissed' THEN NULL")))

    // Also verify getAdminStats exposes openSupportTickets
    const statsController = loadModule(adminControllerPath, {
      '../../config/db': {
        pool: {
          async execute(sql) {
            if (sql.includes('AS total_users')) {
              return [[{ total_users: 5, active_users: 5, suspended_users: 0, online_users: 2 }]]
            }
            if (sql.includes('AS open_support_tickets')) {
              return [[{ pending_message_reports: 1, pending_user_reports: 2, open_support_tickets: 4 }]]
            }
            return [[]]
          },
        },
      },
      '../../services/admin/adminFormatters.service': adminFormatters,
      '../../services/admin/adminAudit.service': {
        ensureAdminAuditLogsTable: async () => undefined,
        ensureMessageReportsTable: async () => undefined,
      },
    })

    const statsRes = createResponseMock()
    await statsController.getAdminStats({ query: { days: '7' } }, statsRes, (err) => { throw err })
    assert.equal(statsRes.statusCode, 200)
    assert.equal(statsRes.body.stats.openSupportTickets, 4)
    assert.equal(statsRes.body.stats.alertCount, 3)

    // updateUserReport also locks FOR UPDATE and clears action_taken when dismissed
    const userReportQueries = []
    let usrActionTaken = 'lock_user'
    let usrStatus = 'reviewed'
    const usrConn = {
      async beginTransaction() {},
      async commit() {},
      async rollback() {},
      release() {},
      async execute(sql, params = []) {
        userReportQueries.push(sql)
        if (sql.includes('FROM user_reports WHERE id = ?') && sql.includes('FOR UPDATE')) {
          return [[{ id: 7, reported_user_id: 40 }]]
        }
        if (sql.startsWith('UPDATE user_reports')) {
          usrStatus = params[0]
          if (params[3] === 'dismissed') usrActionTaken = null
          return [{ affectedRows: 1 }]
        }
        return [[]]
      },
    }
    const usrReportsController = loadModule(adminReportsControllerPath, {
      '../../config/db': {
        pool: {
          async getConnection() { return usrConn },
          async execute() {
            return [[{
              id: 7,
              reason: 'spam',
              notes: null,
              status: usrStatus,
              resolution_note: null,
              action_taken: usrActionTaken,
              reviewed_at: new Date(),
              created_at: new Date(),
              updated_at: new Date(),
              reporter_public_id: 'u1',
              reporter_name: 'Reporter',
              reporter_email: 'r@example.test',
              reported_public_id: 'u40',
              reported_name: 'Target',
              reported_email: 't@example.test',
              reported_is_active: 1,
              reviewer_public_id: 'adm-1',
              reviewer_name: 'Admin',
            }]]
          },
        },
      },
      '../../middleware/auth.middleware': { invalidateUserSessionCache: () => undefined },
      '../../realtime/socket': { disconnectUserSockets: async () => undefined, emitToConversation: () => undefined },
      '../../services/admin/adminFormatters.service': adminFormatters,
      '../../services/admin/adminAudit.service': {
        ensureAdminAuditLogsTable: async () => undefined,
        ensureMessageReportsTable: async () => undefined,
        logAdminAction: async () => undefined,
      },
    })
    const usrRepRes = createResponseMock()
    await usrReportsController.updateUserReport(
      { params: { id: '7' }, body: { status: 'dismissed', action: 'none' }, user: { id: 1, role: 'owner' } },
      usrRepRes,
      (err) => { throw err },
    )
    assert.equal(usrRepRes.statusCode, 200)
    assert.equal(usrRepRes.body.report.status, 'dismissed')
    assert.equal(usrRepRes.body.report.actionTaken, null)
    assert.ok(userReportQueries.some((q) => q.includes('FROM user_reports WHERE id = ? LIMIT 1 FOR UPDATE')))
    assert.ok(userReportQueries.some((q) => q.includes("CASE WHEN ? = 'dismissed' THEN NULL")))
  })

  it('emits admin:alerts-changed via admin:alerts room and syncs socket membership on role updates', () => {
    const socketEmitters = require('../src/realtime/socketEmitters')
    const emittedRooms = []
    const roomEvents = []
    const joined = []
    const left = []
    const ioMock = {
      to(room) {
        emittedRooms.push(room)
        return {
          emit(eventName, payload) {
            roomEvents.push({ eventName, payload })
          },
        }
      },
      in(userRoom) {
        return {
          socketsJoin(room) {
            joined.push({ userRoom, room })
          },
          socketsLeave(room) {
            left.push({ userRoom, room })
          },
        }
      },
    }

    socketEmitters.setIO(ioMock)
    socketEmitters.emitToAdmins('admin:alerts-changed', { source: 'support_ticket' })
    socketEmitters.syncAdminRoomMembership(15, 'admin')
    socketEmitters.syncAdminRoomMembership(15, 'user')
    socketEmitters.setIO(null)

    assert.deepEqual(emittedRooms, ['admin:alerts'])
    assert.deepEqual(roomEvents, [{ eventName: 'admin:alerts-changed', payload: { source: 'support_ticket' } }])
    assert.deepEqual(joined, [{ userRoom: 'user:15', room: 'admin:alerts' }])
    assert.deepEqual(left, [{ userRoom: 'user:15', room: 'admin:alerts' }])
  })

  it('includes users.role in authenticateSocket so admins auto-join admin:alerts', async () => {
    const authQueries = []
    const accessTokenService = require('../src/services/auth/accessToken.service')
    const socketAuthPath = path.join(__dirname, '../src/realtime/socketAuth.js')
    const socketAuth = loadModule(socketAuthPath, {
      '../config/db': {
        pool: {
          async execute(sql) {
            authQueries.push(sql)
            return [[{ id: 2, public_id: 'adm-2', role: 'admin', session_id: 99 }]]
          },
        },
      },
      '../utils/logger': { debug() {}, info() {}, warn() {}, error() {}, isDebugEnabled: () => false },
      './socketEmitters': { getConversationRoom: (id) => `conversation:${id}` },
      '../services/auth/accessToken.service': accessTokenService,
    })

    const { accessToken } = accessTokenService.issueAccessToken({ sessionId: 99, userId: 2 })
    const socketMock = { handshake: { auth: { token: accessToken } }, data: {} }
    await new Promise((resolve, reject) => {
      socketAuth.authenticateSocket(socketMock, (err) => (err ? reject(err) : resolve()))
    })
    assert.ok(authQueries[0].includes('users.role'))
    assert.equal(socketMock.user.role, 'admin')
  })
})
