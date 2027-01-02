const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const formattersSource = fs.readFileSync(path.join(__dirname, '../src/services/admin/adminFormatters.service.js'), 'utf8')
const auditSource = fs.readFileSync(path.join(__dirname, '../src/services/admin/adminAudit.service.js'), 'utf8')
const adminUsersSource = fs.readFileSync(path.join(__dirname, '../src/controllers/system/adminUsers.controller.js'), 'utf8')
const adminReportsSource = fs.readFileSync(path.join(__dirname, '../src/controllers/system/adminReports.controller.js'), 'utf8')
const adminSettingsSource = fs.readFileSync(path.join(__dirname, '../src/controllers/system/adminSettings.controller.js'), 'utf8')

function loadAdmin({ failAudit = false, failWrite = false, failCommit = false, affectedRows = 1, initialSettings = {}, targetRole = 'user' } = {}) {
  const events = []
  const durable = []
  let pending = []
  let active = false
  const settingsRows = new Map(Object.entries(initialSettings))
  const actor = { id: 1, public_id: 'actor-1', role: 'owner', full_name: 'Synthetic Actor', email: 'actor@example.invalid' }
  const target = {
    id: 2, public_id: 'target-2', role: targetRole, email: 'target@example.invalid',
    full_name: 'Synthetic Target', display_name: 'Synthetic Target', is_active: 1,
  }
  async function execute(sql, params = [], transactional = false) {
    const query = sql.replace(/\s+/g, ' ').trim()
    if (/^(CREATE|ALTER)/.test(query) || query.includes('INFORMATION_SCHEMA')) {
      assert.equal(active, false, 'DDL must not run during the mutation transaction')
      events.push('schema')
      return [[{ 1: 1 }]]
    }
    if (query.startsWith('INSERT INTO admin_audit_logs')) {
      events.push('audit')
      assert.ok(transactional && active, 'audit must use the active mutation connection')
      if (failAudit) throw new Error('synthetic audit failure')
      pending.push({ kind: 'audit', params })
      return [{ affectedRows: 1 }]
    }
    if (query.includes('SELECT setting_value FROM admin_platform_settings')) {
      assert.equal(active && !transactional, false, 'cache must not read uncommitted settings')
      const current = settingsRows.get(params[0])
      return [current ? [{ setting_value: JSON.stringify(current) }] : []]
    }
    if (/^(UPDATE|INSERT)/.test(query)) {
      events.push('write')
      assert.ok(transactional && active, 'critical write must use the active mutation connection')
      if (failWrite) throw new Error('synthetic mutation failure')
      if (affectedRows) pending.push({ kind: 'mutation', query, params })
      return [{ affectedRows, insertId: 2 }]
    }
    if (query.includes('FROM message_reports') && query.includes('SELECT id,')) {
      return [[{ id: 7, message_id: 8, conversation_id: 9, reported_user_id: 2 }]]
    }
    if (query.includes('FROM user_reports') && query.includes('SELECT id,')) {
      return [[{ id: 7, reported_user_id: 2 }]]
    }
    if (query.includes('FROM message_reports')) return [[{ public_id: 'report-7', status: 'reviewed' }]]
    if (query.includes('FROM user_reports')) return [[{ id: 7, status: 'reviewed' }]]
    if (query.startsWith('SELECT email, phone') || query.startsWith('SELECT public_id FROM users WHERE email')) return [[]]
    if (query.includes('FROM users')) return [[target]]
    throw new Error(`Unexpected query: ${query}`)
  }
  const connection = {
    execute: (sql, params) => execute(sql, params, true),
    async beginTransaction() { assert.equal(active, false); active = true; events.push('begin') },
    async commit() {
      events.push('commit')
      if (failCommit) throw new Error('synthetic commit failure')
      for (const row of pending) {
        if (row.query?.startsWith('INSERT INTO admin_platform_settings')) {
          settingsRows.set(row.params[0], JSON.parse(row.params[1]))
        }
      }
      durable.push(...pending); pending = []; active = false
    },
    async rollback() { events.push('rollback'); pending = []; active = false },
    release() { events.push('release'); assert.equal(active, false, 'release must not leave a transaction open') },
  }
  const pool = {
    execute: (sql, params) => execute(sql, params),
    async getConnection() { events.push('acquire'); return connection },
  }
  const effect = () => { events.push('effect'); assert.ok(events.includes('commit'), 'side effects must follow commit') }
  const settingsModule = { exports: {} }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/services/platformSettings.service.js'), 'utf8'), {
    module: settingsModule, exports: settingsModule.exports,
    require(name) {
      if (name === 'path') return path
      if (name === './schemaReadiness.service') return { assertSchemaReady: async () => { events.push('readiness') } }
      if (name === './security/loginAnomalyConfig') return { setLoginAnomalyRuntimeOverrides: () => {} }
      if (name === './linkPreview.service') return { setLinkPreviewRuntimeConfig: () => {} }
      assert.equal(name, '../config/db')
      return { pool }
    },
  })
  const formattersModule = { exports: {} }
  const subscriptionPlans = require('../src/services/subscriptions/subscriptionPlans')
  const userDto = require('../src/utils/userDto')
  vm.runInNewContext(formattersSource, {
    module: formattersModule,
    exports: formattersModule.exports,
    require(name) {
      if (name === '../subscriptions/subscriptionPlans') return subscriptionPlans
      if (name === '../../utils/userDto') return userDto
      assert.fail(`Unexpected formatters import: ${name}`)
    },
  })

  const auditModule = { exports: {} }
  const auditDeps = {
    '../../config/db': { pool },
    '../../utils/logger': { error() {} },
  }
  vm.runInNewContext(auditSource, {
    module: auditModule,
    exports: auditModule.exports,
    console: { error() {} },
    require(name) { assert.ok(Object.hasOwn(auditDeps, name), `Unexpected audit import: ${name}`); return auditDeps[name] },
  })

  const dependencies = {
    bcryptjs: { hash: async () => 'synthetic-hash' },
    '../../utils/passwordHash': { hashPassword: async () => 'synthetic-hash', verifyPassword: async () => true, needsPasswordRehash: () => false },
    crypto: { randomUUID: () => 'new-user-3' },
    '../../config/db': { pool },
    '../../utils/validation': { validateRegisterPayload: (data) => ({ errors: {}, data }) },
    '../../utils/userProfileColumns': { ensureUserProfileColumns: async () => {} },
    '../../middleware/auth.middleware': { invalidateUserSessionCache: effect },
    '../../realtime/socket': { disconnectUserSockets: effect, emitBroadcast: effect, emitToConversation: effect, emitToUsers: effect },
    './admin.controller': { invalidateAdminStatsCache: () => {} },
    '../../services/platformSettings.service': settingsModule.exports,
    '../../services/admin/adminFormatters.service': formattersModule.exports,
    '../../services/admin/adminAudit.service': auditModule.exports,
    '../../utils/searchNormalization': require('../src/utils/searchNormalization'),
    '../../utils/csvExport': require('../src/utils/csvExport'),
    './contentReports.controller': {
      formatReporterResolutionSuffix: () => '',
      insertModerationAction: async () => null,
      notifyUserSafe: async () => undefined,
    },
    '../../utils/logger': { error() {} },
  }
  const combinedExports = {}
  for (const ctrlSource of [adminUsersSource, adminReportsSource, adminSettingsSource]) {
    const mod = { exports: {} }
    vm.runInNewContext(ctrlSource, {
      module: mod,
      exports: mod.exports,
      process: { env: {} },
      console: { error() {} },
      require(name) { assert.ok(Object.hasOwn(dependencies, name), `Unexpected import: ${name}`); return dependencies[name] },
    })
    Object.assign(combinedExports, mod.exports)
  }
  const module = { exports: combinedExports }
  const response = {
    statusCode: 200, payload: null,
    status(code) { this.statusCode = code; return this },
    json(payload) { this.payload = payload; events.push('response'); return this },
  }
  async function call(name, body = {}) {
    // Finish import-time initialization against mocks only, never the real DB module.
    await new Promise((resolve) => setImmediate(resolve))
    let error
    await module.exports[name]({ user: actor, params: { id: name === 'updateUserReport' ? '7' : 'target-2', sessionId: '5' }, body }, response, (err) => { error = err })
    return { error, response, events, durable }
  }
  return { call, settingsService: settingsModule.exports }
}

async function normalizeViaSharedSave(settingKey, body, current) {
  const module = { exports: {} }
  const pool = {
    async execute(sql, params = []) {
      if (sql.startsWith('SELECT setting_value')) return [current ? [{ setting_value: JSON.stringify(current) }] : []]
      if (sql.startsWith('CREATE TABLE') || sql.includes('INSERT INTO admin_platform_settings')) return [{ affectedRows: 1 }]
      throw new Error(`Unexpected shared-service query: ${sql}`)
    },
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/services/platformSettings.service.js'), 'utf8'), {
    module, exports: module.exports,
    require(name) {
      if (name === 'path') return path
      if (name === './schemaReadiness.service') return { assertSchemaReady: async () => {} }
      if (name === './security/loginAnomalyConfig') return { setLoginAnomalyRuntimeOverrides: () => {} }
      if (name === './linkPreview.service') return { setLinkPreviewRuntimeConfig: () => {} }
      assert.equal(name, '../config/db')
      return { pool }
    },
  })
  const save = settingKey === 'system' ? module.exports.saveSystemSettings : module.exports.saveModerationSettings
  return JSON.parse(JSON.stringify(await save(body, 1)))
}

const mutations = [
  ['createAdminUser', { fullName: 'Synthetic Target', email: 'target@example.invalid', password: 'synthetic-password', role: 'user' }],
  ['updateAdminUser', { fullName: 'Changed Synthetic Target', email: 'changed@example.invalid', role: 'agent' }],
  ['lockAdminUser', {}],
  ['unlockAdminUser', {}],
  ['deleteAdminUser', {}],
  ['updateMessageReport', { status: 'reviewed', action: 'delete_message', resolutionNote: 'Synthetic private note' }],
  ['updateUserReport', { status: 'reviewed', action: 'lock_user', resolutionNote: 'Synthetic private note' }],
  ['revokeAdminUserSession', {}],
  ['revokeAllAdminUserSessions', {}],
  ['updateMessageReport', { status: 'reviewed', action: 'lock_user', resolutionNote: 'Synthetic private note' }],
  ['updateMessageReport', { status: 'dismissed', action: 'none' }],
  ['updateUserReport', { status: 'dismissed', action: 'none' }],
  ['updateModerationSettings', { bannedWords: ['Synthetic private note'], blockedExtensions: [' .EXE '], bannedWordAction: 'block' }],
  ['updateAdminSystemSettings', { maintenanceMode: true, allowRegistration: false }],
]

describe('P0 settings compatibility and cache rollback', () => {
  const currentModeration = { bannedWords: ['existing'], bannedWordAction: 'block', maxAttachmentSizeMB: 8, blockedExtensions: ['bin'] }
  const currentSystem = { maintenanceMode: true, allowRegistration: false, autoModeration: false }
  const cases = [
    ['moderation', {}, undefined],
    ['moderation', { bannedWords: [' A ', 'a', '', null, 7], blockedExtensions: [' .EXE ', 'exe', '.Bin'], maxAttachmentSizeMB: 150 }, currentModeration],
    ['moderation', { bannedWordAction: 'unknown', maxAttachmentSizeMB: 'invalid' }, currentModeration],
    ['moderation', { bannedWords: [], blockedExtensions: [], maxAttachmentSizeMB: 0.1, bannedWordAction: 'mask' }, currentModeration],
    ['moderation', { bannedWords: Array.from({ length: 205 }, (_, i) => `word${i}`), blockedExtensions: Array.from({ length: 105 }, (_, i) => `ext${i}`) }, currentModeration],
    ['moderation', null, currentModeration],
    ['system', {}, undefined],
    ['system', { maintenanceMode: false }, currentSystem],
    ['system', { allowRegistration: 'false', autoModeration: 0, maintenanceMode: null }, currentSystem],
    ['system', null, currentSystem],
  ]
  for (const [index, [settingKey, body, current]] of cases.entries()) {
    it(`matches existing shared-service normalization: ${settingKey} case ${index + 1}`, async () => {
      const expected = await normalizeViaSharedSave(settingKey, body, current)
      const name = settingKey === 'system' ? 'updateAdminSystemSettings' : 'updateModerationSettings'
      const { error, response, durable } = await loadAdmin({ initialSettings: { [settingKey]: current } }).call(name, body)
      assert.ifError(error)
      const actual = JSON.parse(JSON.stringify(response.payload.settings))
      if (settingKey === 'moderation') delete actual.autoModeration
      assert.deepEqual(actual, expected)
      const written = durable.find((row) => row.query?.startsWith('INSERT INTO admin_platform_settings'))
      assert.deepEqual(JSON.parse(written.params[1]), expected)
    })
  }

  for (const [settingKey, current] of [['moderation', currentModeration], ['system', currentSystem]]) {
    it(`does not publish rolled-back ${settingKey} settings into shared cache`, async () => {
      const harness = loadAdmin({ failAudit: true, initialSettings: { [settingKey]: current } })
      const getter = settingKey === 'system' ? harness.settingsService.getSystemSettings : harness.settingsService.getModerationSettings
      const before = JSON.parse(JSON.stringify(await getter()))
      const name = settingKey === 'system' ? 'updateAdminSystemSettings' : 'updateModerationSettings'
      const body = settingKey === 'system' ? { autoModeration: true } : { bannedWords: ['changed synthetic setting'] }
      const { error, durable } = await harness.call(name, body)
      assert.match(error?.message || '', /synthetic audit failure/)
      assert.deepEqual(durable, [])
      assert.deepEqual(JSON.parse(JSON.stringify(await getter())), before)
      assert.deepEqual(JSON.parse(JSON.stringify(await getter({ bypassCache: true }))), before)
    })
  }
})

describe('P0 admin mutations and audit share a transaction', () => {
  for (const [name, body] of mutations) {
    it(`${name} ${body.action || ''}: commits audit with the mutation and emits only afterward`, async () => {
      const { error, response, events, durable } = await loadAdmin().call(name, body)
      assert.ifError(error)
      assert.ok(response.payload)
      assert.ok(events.indexOf('audit') > events.indexOf('write'))
      assert.ok(events.indexOf('commit') > events.indexOf('audit'))
      assert.ok(events.indexOf('response') > events.indexOf('commit'))
      assert.equal(durable.filter((row) => row.kind === 'audit').length, 1)
      assert.ok(durable.some((row) => row.kind === 'mutation'))
      const auditParams = durable.find((row) => row.kind === 'audit').params
      assert.equal(auditParams[1], 'Synthetic Actor')
      const auditDetails = String(auditParams[5] || '')
      for (const forbidden of ['@', 'Synthetic', 'private note', 'synthetic-password']) {
        assert.ok(!auditDetails.includes(forbidden), `audit details must not copy ${forbidden}`)
      }
      assert.ok(!JSON.stringify(auditParams).includes('Synthetic Target'), 'audit must not copy target name')
      assert.ok(!JSON.stringify(auditParams).includes('@'), 'audit must not copy email')
      assert.ok(events.includes('release'))
    })

    it(`${name} ${body.action || ''}: audit insert failure rolls back and sends no success or side effects`, async () => {
      const { error, response, events, durable } = await loadAdmin({ failAudit: true }).call(name, body)
      assert.match(error?.message || '', /synthetic audit failure/)
      assert.deepEqual(durable, [])
      assert.ok(events.includes('rollback'))
      assert.ok(events.includes('release'))
      assert.ok(!events.includes('commit'))
      assert.ok(!events.includes('effect'))
      assert.equal(response.payload, null)
    })

    it(`${name} ${body.action || ''}: mutation failure rolls back before audit`, async () => {
      const { error, events, durable } = await loadAdmin({ failWrite: true }).call(name, body)
      assert.match(error?.message || '', /synthetic mutation failure/)
      assert.deepEqual(durable, [])
      assert.ok(events.includes('rollback'))
      assert.ok(events.includes('release'))
      assert.ok(!events.includes('audit'))
      assert.ok(!events.includes('effect'))
    })
  }

  for (const name of ['lockAdminUser', 'deleteAdminUser', 'revokeAdminUserSession', 'revokeAllAdminUserSessions']) {
    it(`${name}: equal-role target is denied without mutation or audit`, async () => {
      const { error, response, events, durable } = await loadAdmin({ targetRole: 'owner' }).call(name)
      assert.ifError(error)
      assert.equal(response.statusCode, 403)
      assert.deepEqual(durable, [])
      assert.ok(!events.includes('write'))
      assert.ok(!events.includes('audit'))
      assert.ok(!events.includes('effect'))
    })
  }

  it('commit failure rolls back and does not emit session revocation success', async () => {
    const { error, response, events, durable } = await loadAdmin({ failCommit: true }).call('revokeAllAdminUserSessions')
    assert.match(error?.message || '', /synthetic commit failure/)
    assert.deepEqual(durable, [])
    assert.ok(events.includes('rollback'))
    assert.ok(!events.includes('effect'))
    assert.equal(response.payload, null)
  })

  it('a missing session does not create a success audit record', async () => {
    const { error, response, events, durable } = await loadAdmin({ affectedRows: 0 }).call('revokeAdminUserSession')
    assert.ifError(error)
    assert.equal(response.statusCode, 404)
    assert.ok(!events.includes('audit'))
    assert.deepEqual(durable, [])
  })
})
