const test = require('node:test')
const assert = require('node:assert/strict')
const {
  buildCsvContent,
  escapeCsvCell,
  neutralizeSpreadsheetFormula,
} = require('../src/utils/csvExport')
const {
  canManageGroup,
  getGroupRoleRank,
} = require('../src/utils/groupRoles')
const { pool } = require('../src/config/db')
const schemaReadiness = require('../src/services/schemaReadiness.service')
const accountExtras = require('../src/controllers/core/accountExtras.controller')
const contentReports = require('../src/controllers/system/contentReports.controller')
const schemaReadinessPath = require.resolve('../src/services/schemaReadiness.service')
const originalSchemaReadinessEntry = require.cache[schemaReadinessPath]
require.cache[schemaReadinessPath] = {
  id: schemaReadinessPath,
  filename: schemaReadinessPath,
  loaded: true,
  exports: { assertSchemaReady: async () => undefined },
}
const supportController = require('../src/controllers/system/support.controller')
require.cache[schemaReadinessPath] = originalSchemaReadinessEntry

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    status(code) {
      this.statusCode = code
      return this
    },
    setHeader(key, value) {
      this.headers[key] = value
    },
    json(payload) {
      this.body = payload
      return this
    },
    send(payload) {
      this.body = payload
      return this
    },
  }
  return res
}

test('csvExport neutralizes spreadsheet formula injection prefixes', () => {
  assert.equal(neutralizeSpreadsheetFormula('=cmd|"/C calc"!A0'), "'=cmd|\"/C calc\"!A0")
  assert.equal(neutralizeSpreadsheetFormula('+123'), "'+123")
  assert.equal(neutralizeSpreadsheetFormula('-SUM(A1:A2)'), "'-SUM(A1:A2)")
  assert.equal(neutralizeSpreadsheetFormula('@mention'), "'@mention")
  assert.equal(neutralizeSpreadsheetFormula('safe text'), 'safe text')
  assert.equal(escapeCsvCell('=1+1'), '"\'=1+1"')
  const csv = buildCsvContent(['A', 'B'], [['=1+1', 'ok']])
  assert.match(csv, /^\uFEFF"A","B"\r\n"'=1\+1","ok"$/)
})

test('contentReports rejects self-reporting and empty reasons', async () => {
  const originalExecute = pool.execute
  pool.execute = async (sql) => {
    if (/FROM profile_posts/i.test(sql)) {
      return [[{ id: 10, user_id: 7 }]]
    }
    return [[]]
  }
  try {
    const resSelf = createMockRes()
    await contentReports.reportPost(
      { params: { postId: '10' }, body: { reason: 'Spam' }, user: { id: 7 } },
      resSelf,
      (err) => { throw err },
    )
    assert.equal(resSelf.statusCode, 400)

    const resEmpty = createMockRes()
    await contentReports.reportPost(
      { params: { postId: '10' }, body: { reason: ' ' }, user: { id: 8 } },
      resEmpty,
      (err) => { throw err },
    )
    assert.equal(resEmpty.statusCode, 422)
  } finally {
    pool.execute = originalExecute
  }
})

test('contentReports handles duplicate report with 409', async () => {
  const originalExecute = pool.execute
  pool.execute = async (sql) => {
    if (/FROM profile_posts/i.test(sql)) {
      return [[{ id: 11, user_id: 9 }]]
    }
    if (/INSERT INTO content_reports/i.test(sql)) {
      const err = new Error('dup')
      err.code = 'ER_DUP_ENTRY'
      throw err
    }
    return [[]]
  }
  try {
    const res = createMockRes()
    await contentReports.reportPost(
      { params: { postId: '11' }, body: { reason: 'Nội dung vi phạm' }, user: { id: 1 } },
      res,
      (err) => { throw err },
    )
    assert.equal(res.statusCode, 409)
  } finally {
    pool.execute = originalExecute
  }
})

test('groupRoles helper enforces expected hierarchy for pin and nickname checks', () => {
  assert.equal(canManageGroup('owner'), true)
  assert.equal(canManageGroup('admin'), true)
  assert.equal(canManageGroup('moderator'), true)
  assert.equal(canManageGroup('member'), false)
  assert.ok(getGroupRoleRank('owner') > getGroupRoleRank('admin'))
  assert.ok(getGroupRoleRank('admin') > getGroupRoleRank('moderator'))
  assert.ok(getGroupRoleRank('moderator') > getGroupRoleRank('member'))
})

test('accountExtras exportMyData redacts sensitive columns and sets download headers', async () => {
  const originalExecute = pool.execute
  const executedSql = []
  pool.execute = async (sql) => {
    executedSql.push(sql)
    if (/FROM users/i.test(sql)) {
      return [[{ public_id: 'u-1', full_name: 'Alice', email: 'alice@example.com' }]]
    }
    return [[]]
  }
  try {
    const res = createMockRes()
    await accountExtras.exportMyData({ user: { id: 42 } }, res, (err) => { throw err })
    assert.equal(res.statusCode, 200)
    assert.match(String(res.headers['Content-Disposition']), /tduyymessage-data-export\.json/)
    const parsed = JSON.parse(res.body)
    assert.equal(parsed.account.email, 'alice@example.com')
    assert.equal(parsed.account.password_hash, undefined)
    assert.equal(parsed.account.two_factor_secret, undefined)
    const userSql = executedSql.find((s) => /FROM users/i.test(s)) || ''
    assert.doesNotMatch(userSql, /password_hash|two_factor_secret|two_factor_recovery_codes|\bshow_email\b/)
    assert.match(userSql, /\bshow_activity_status\b/)
  } finally {
    pool.execute = originalExecute
  }
})

test('accountExtras unlinkMyOauthAccount blocks removing last login method when no password', async () => {
  const originalGetConnection = pool.getConnection
  pool.getConnection = async () => ({
    beginTransaction: async () => undefined,
    commit: async () => undefined,
    rollback: async () => undefined,
    release: () => undefined,
    execute: async (sql) => {
      if (/has_password/i.test(sql)) return [[{ has_password: 0 }]]
      if (/FROM user_oauth_accounts/i.test(sql)) return [[{ id: 1, provider: 'google' }]]
      return [[]]
    },
  })
  try {
    const res = createMockRes()
    await accountExtras.unlinkMyOauthAccount(
      { user: { id: 5 }, params: { provider: 'google' } },
      res,
      (err) => { throw err },
    )
    assert.equal(res.statusCode, 409)
    assert.equal(res.body.code, 'LAST_AUTH_METHOD')
  } finally {
    pool.getConnection = originalGetConnection
  }
})

test('accountExtras confirmEmailChange validates 6-digit OTP format', async () => {
  const originalGetConnection = pool.getConnection
  pool.getConnection = async () => ({
    beginTransaction: async () => undefined,
    commit: async () => undefined,
    rollback: async () => undefined,
    release: () => undefined,
    execute: async () => [[]],
  })
  try {
    const res = createMockRes()
    await accountExtras.confirmEmailChange(
      { user: { id: 1 }, body: { code: 'abc' } },
      res,
      (err) => { throw err },
    )
    assert.equal(res.statusCode, 422)
  } finally {
    pool.getConnection = originalGetConnection
  }
})

test('supportController replyToMySupportTicket rejects closed tickets', async () => {
  const originalExecute = pool.execute
  const originalReady = schemaReadiness.assertSchemaReady
  schemaReadiness.assertSchemaReady = async () => undefined
  pool.execute = async (sql) => {
    if (/FROM support_tickets/i.test(sql)) {
      return [[{ id: 9, ticket_code: 'SUP-ABCDEF', status: 'closed', user_id: 3 }]]
    }
    return [[]]
  }
  try {
    const res = createMockRes()
    await supportController.replyToMySupportTicket(
      { user: { id: 3 }, params: { ticketCode: 'SUP-ABCDEF' }, body: { body: 'Xin hỗ trợ thêm' } },
      res,
      (err) => { throw err },
    )
    assert.equal(res.statusCode, 409)
    assert.equal(res.body.code, 'TICKET_CLOSED')
  } finally {
    pool.execute = originalExecute
    schemaReadiness.assertSchemaReady = originalReady
  }
})
