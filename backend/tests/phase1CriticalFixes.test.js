const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pool } = require('../src/config/db')
const sessionController = require('../src/controllers/core/session.controller')
const { AUTH_USER_SELECT_COLUMNS } = require('../src/services/auth/authSession.service')
const { logAdminAction } = require('../src/services/admin/adminAudit.service')
const { buildSubscriptionRenewalReminderEmailHtml } = require('../src/services/mailTemplates')

function createMockRes() {
  return {
    statusCode: 200,
    body: undefined,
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

test('session.controller uses request.user.session_id instead of hashing Bearer JWT', async () => {
  const originalExecute = pool.execute
  const executed = []
  pool.execute = async (sql, params) => {
    executed.push({ sql, params })
    if (/FROM user_sessions/i.test(sql) && /ORDER BY/i.test(sql)) {
      return [[
        { id: 10, device_name: 'Laptop', ip_address: '1.1.1.1', user_agent: 'UA', expires_at: null, revoked_at: null, created_at: null, updated_at: null },
        { id: 11, device_name: 'Phone', ip_address: '2.2.2.2', user_agent: 'UA2', expires_at: null, revoked_at: null, created_at: null, updated_at: null },
      ]]
    }
    if (/UPDATE user_sessions/i.test(sql)) {
      return [{ affectedRows: 1 }]
    }
    return [[]]
  }
  try {
    const resList = createMockRes()
    await sessionController.listSessions(
      { user: { id: 5, session_id: 10 }, get: () => 'Bearer v1.fake-jwt-token' },
      resList,
      (err) => { throw err },
    )
    assert.equal(resList.body.sessions[0].isCurrent, true)
    assert.equal(resList.body.sessions[1].isCurrent, false)

    const resRevokeOthers = createMockRes()
    await sessionController.revokeOtherSessions(
      { user: { id: 5, session_id: 10 }, get: () => 'Bearer v1.fake-jwt-token' },
      resRevokeOthers,
      (err) => { throw err },
    )
    assert.equal(resRevokeOthers.statusCode, 200)
    const updateCall = executed.find((c) => /UPDATE user_sessions/i.test(c.sql))
    assert.ok(updateCall)
    assert.match(updateCall.sql, /AND id <> \?/i)
    assert.doesNotMatch(updateCall.sql, /refresh_token_hash/i)
    assert.deepEqual(updateCall.params, [5, 10])
  } finally {
    pool.execute = originalExecute
  }
})

test('user.controller changePassword revokes other sessions by id <> currentSessionId', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/controllers/core/user.controller.js'), 'utf8')
  const idx = src.indexOf('async function changePassword')
  assert.ok(idx > -1)
  const slice = src.slice(idx, idx + 3500)
  assert.match(slice, /AND id <> \?/)
  assert.doesNotMatch(slice, /refresh_token_hash <> \?/)
})

test('disconnectUserSessions callers pass options object with targetSessionIds', () => {
  const authCtrl = fs.readFileSync(path.join(__dirname, '../src/controllers/system/auth.controller.js'), 'utf8')
  const authSess = fs.readFileSync(path.join(__dirname, '../src/services/auth/authSession.service.js'), 'utf8')
  assert.doesNotMatch(authCtrl, /disconnectUserSessions\([^,]+,\s*\[/)
  assert.doesNotMatch(authSess, /disconnectUserSessions\([^,]+,\s*\[/)
  assert.match(authCtrl, /targetSessionIds:\s*\[targetSessionId\]/)
  assert.match(authSess, /targetSessionIds:\s*\[sessionRow\.session_id\]/)
})

test('AUTH_USER_SELECT_COLUMNS includes plan_tier and login2FA reuses it', () => {
  assert.match(AUTH_USER_SELECT_COLUMNS, /\bplan_tier\b/)
  assert.match(AUTH_USER_SELECT_COLUMNS, /\bpassword_hash\b/)
  assert.match(AUTH_USER_SELECT_COLUMNS, /\bhandle\b/)
  const twoFaSrc = fs.readFileSync(path.join(__dirname, '../src/controllers/system/authTwoFactor.controller.js'), 'utf8')
  assert.match(twoFaSrc, /SELECT \$\{AUTH_USER_SELECT_COLUMNS\}/)
})

test('timeline.controller updatePost does not select nonexistent media_urls column', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/controllers/core/timeline.controller.js'), 'utf8')
  const idx = src.indexOf('exports.updatePost =')
  assert.ok(idx > -1)
  const slice = src.slice(idx, idx + 800)
  assert.doesNotMatch(slice, /\bmedia_urls\b/)
})

test('admin.controller queries SUM(amount) instead of amount_vnd and adminUsers selects plan_tier/is_verified_badge', () => {
  const adminSrc = fs.readFileSync(path.join(__dirname, '../src/controllers/system/admin.controller.js'), 'utf8')
  assert.doesNotMatch(adminSrc, /\bamount_vnd\b/)
  assert.match(adminSrc, /SUM\(amount\)/)

  const usersSrc = fs.readFileSync(path.join(__dirname, '../src/controllers/system/adminUsers.controller.js'), 'utf8')
  const lockIdx = usersSrc.indexOf('const [updatedRows] = await pool.execute(')
  assert.ok(lockIdx > -1)
  const lockSlice = usersSrc.slice(lockIdx, lockIdx + 500)
  assert.match(lockSlice, /\bis_verified_badge\b/)
  assert.match(lockSlice, /\bplan_tier\b/)

  const detailsIdx = usersSrc.indexOf('async function getAdminUserDetails')
  assert.ok(detailsIdx > -1)
  const detailsSlice = usersSrc.slice(detailsIdx, detailsIdx + 900)
  assert.match(detailsSlice, /\bis_verified_badge\b/)
  assert.match(detailsSlice, /\bplan_tier\b/)
})

test('logAdminAction records actual admin_name and ip_address while preserving metadata allowlist', async () => {
  let captured = null
  const mockConn = {
    async execute(_sql, params) {
      captured = params
      return [{ affectedRows: 1 }]
    },
  }
  await logAdminAction(
    mockConn,
    { id: 1, public_id: 'owner-1', display_name: 'Trần Hoàng Duy', _requestIp: '::ffff:203.0.113.5' },
    'lock_user',
    'user',
    'u-99',
    { role: 'user', secretLeak: 'nope' },
  )
  assert.ok(captured)
  assert.equal(captured[0], 'owner-1')
  assert.equal(captured[1], 'Trần Hoàng Duy')
  assert.equal(captured[6], '203.0.113.5')
  assert.deepEqual(JSON.parse(captured[5]), { role: 'user' })
})

test('renewal reminder email copy accurately states manual renewal instead of auto-charge', () => {
  const html = buildSubscriptionRenewalReminderEmailHtml({
    fullName: 'Tester',
    email: 'tester@example.test',
    planName: 'Pro',
    billingCycleLabel: 'Hàng tháng',
    renewalDate: '27/12/2026',
    daysRemainingLabel: 'Còn 2 ngày',
    amountFormatted: '99.000 ₫',
    isSandbox: false,
    billingUrl: 'https://app.example.test/billing',
  })
  assert.equal(html.includes('sẽ tự động gia hạn'), false)
  assert.ok(html.includes('Gia hạn thủ công'))
  assert.ok(html.includes('vẫn tiếp tục có hiệu lực'))
})

test('EditGroupModal calls all hooks before conditional return null', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../src/components/panels/modals/EditGroupModal.tsx'), 'utf8')
  const returnIdx = src.indexOf('if (!isEditGroupModalOpen) return null')
  assert.ok(returnIdx > -1)
  const afterReturn = src.slice(returnIdx)
  assert.doesNotMatch(afterReturn, /\buse(Ref|State|Effect|Memo|Callback|FocusTrap)\s*\(/)
})
