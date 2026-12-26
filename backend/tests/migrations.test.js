const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const path = require('node:path')
const {
  identifier, splitSql, loadMigrations, normalizeCreate, validateLedger,
  connectionOptions, runMigrations, schemaHash,
} = require('../scripts/migrations-lib')
const { parseArguments } = require('../scripts/migrations')
const { validateTarget, compareManifests } = require('../scripts/backup-restore')
const { assertSchemaReady, REQUIRED_SCHEMA_VERSION } = require('../src/services/schemaReadiness.service')

// Models connection/ledger state only. Actual SQL semantics are exercised by MySQL integration tests.
class FakeConnection {
  constructor(database = 'inbox_it_unit') {
    this.database = database; this.tables = new Map(); this.ledger = []; this.steps = []
    this.internal = new Set(); this.writes = 0; this.acquired = 1; this.released = 0; this.ended = false
  }
  async query(sql, values) {
    if (sql === 'SELECT DATABASE() AS selected') return [[{ selected: this.database }]]
    if (sql.startsWith('SHOW CREATE TABLE ')) {
      const name = sql.match(/`([^`]+)`/)[1]
      return [[{ 'Create Table': this.tables.get(name) }]]
    }
    if (sql.startsWith('SELECT version')) return [this.ledger.map((row) => ({ ...row }))]
    this.writes += 1
    if (sql.startsWith('SET SESSION ')) return [[]]
    if (sql.startsWith('CREATE TABLE IF NOT EXISTS _schema')) { this.internal.add(sql.match(/EXISTS (\w+)/)[1]); return [[]] }
    const table = sql.match(/^(?:CREATE|ALTER) TABLE (\w+)/)?.[1]
    if (table) { this.tables.set(table, (this.tables.get(table) || '') + sql); return [[]] }
    throw new Error('Unexpected query: ' + sql)
  }
  async execute(sql, values = []) {
    if (sql.includes('GET_LOCK')) return [[{ acquired: this.acquired }]]
    if (sql.includes('RELEASE_LOCK')) { this.released += 1; return [[{ released: 1 }]] }
    if (sql.includes('information_schema.TABLES')) {
      if (sql.includes('TABLE_NAME IN')) return [[...this.internal].map((TABLE_NAME) => ({ TABLE_NAME }))]
      return [[...this.tables.keys()].sort().map((TABLE_NAME) => ({ TABLE_NAME, TABLE_TYPE: 'BASE TABLE' }))]
    }
    if (/information_schema\.(TRIGGERS|ROUTINES|EVENTS)/.test(sql)) return [[]]
    if (sql.startsWith('SELECT step')) return [this.steps.filter((row) => row.version === values[0]).map((row) => ({ ...row }))]
    this.writes += 1
    if (sql.startsWith('INSERT INTO _schema_migrations ')) {
      this.ledger.push({ version: values[0], name: values[1], checksum: values[2], status: sql.includes("'complete'") ? 'complete' : 'applying', schema_hash: values[3] })
    } else if (sql.startsWith('INSERT INTO _schema_migration_steps ')) {
      this.steps.push({ version: values[0], step: values[1], checksum: values[2], status: 'applying', before_hash: values[3], after_hash: null })
    } else if (sql.startsWith('UPDATE _schema_migration_steps ')) {
      if (this.failCheckpoint) { this.failCheckpoint = false; throw new Error('Simulated checkpoint write failure') }
      Object.assign(this.steps.find((row) => row.version === values[1] && row.step === values[2]), { status: 'complete', after_hash: values[0] })
    } else if (sql.startsWith('UPDATE _schema_migrations ')) {
      Object.assign(this.ledger.find((row) => row.version === values[1]), { status: 'complete', schema_hash: values[0] })
    } else throw new Error('Unexpected execute: ' + sql)
    return [[]]
  }
  async end() { this.ended = true }
}
const apply = (connection, options = {}) => runMigrations(connection, { database: connection.database, mode: 'apply', ...options })

test('SQL splitting preserves string semicolons, doubled quotes, backticks and comments', () => {
  assert.deepEqual(splitSql("-- comment\nCREATE TABLE x (a ENUM('a;b','it''s')); /* text ; */ ALTER TABLE x ADD b VARCHAR(20) DEFAULT 'a\\\'b';"), ["CREATE TABLE x (a ENUM('a;b','it''s'))", "ALTER TABLE x ADD b VARCHAR(20) DEFAULT 'a\\\'b'"])
  assert.throws(() => splitSql("CREATE TABLE x (a TEXT DEFAULT 'oops)"), /Unterminated/)
  assert.throws(() => splitSql('/*!50003 dangerous */'), /Executable/)
})

test('explicit targets and credentials reject injection and implicit local defaults', () => {
  for (const value of [undefined, '', 'db;DROP TABLE users', 'a.b', 'a`b', 'a'.repeat(65)]) assert.throws(() => identifier(value))
  assert.equal(identifier('inbox_it_123'), '`inbox_it_123`')
  assert.throws(() => connectionOptions({}, 'inbox_it_123'), /Explicit/)
  const options = connectionOptions({ MIGRATION_DB_HOST: '127.0.0.1', MIGRATION_DB_PORT: '3306', MIGRATION_DB_USER: 'fixture', MIGRATION_DB_PASSWORD: '' }, 'inbox_it_123')
  assert.equal(options.multipleStatements, false)
  assert.equal(options.database, 'inbox_it_123')
  assert.equal(options.allowPublicKeyRetrieval, true)
  const remoteOptions = connectionOptions({ MIGRATION_DB_HOST: 'db.example.internal', MIGRATION_DB_PORT: '3306', MIGRATION_DB_USER: 'fixture', MIGRATION_DB_PASSWORD: '' }, 'inbox_it_123')
  assert.equal(remoteOptions.allowPublicKeyRetrieval, undefined)
  const prodLoopbackOptions = connectionOptions({ NODE_ENV: 'production', MIGRATION_DB_HOST: '127.0.0.1', MIGRATION_DB_PORT: '3306', MIGRATION_DB_USER: 'fixture', MIGRATION_DB_PASSWORD: '' }, 'inbox_it_123')
  assert.equal(prodLoopbackOptions.allowPublicKeyRetrieval, undefined)
  const sslOptions = connectionOptions({ MIGRATION_DB_HOST: '127.0.0.1', MIGRATION_DB_PORT: '3306', MIGRATION_DB_USER: 'fixture', MIGRATION_DB_PASSWORD: '', MIGRATION_DB_SSL: 'true' }, 'inbox_it_123')
  assert.deepEqual(sslOptions.ssl, { rejectUnauthorized: true })
  assert.equal(sslOptions.allowPublicKeyRetrieval, undefined)
  assert.throws(() => parseArguments(['--apply']), /identifier/)
  assert.equal(parseArguments(['--database', 'inbox_it_123', '--dry-run']).mode, 'plan')
  assert.throws(() => parseArguments(['--database', 'x', '--unknown']), /Unknown/)
})

test('canonical SQL and version contract are complete, schema-local and immutable checksummed', () => {
  const migrations = loadMigrations()
  assert.equal(migrations.at(-1).version, REQUIRED_SCHEMA_VERSION)
  const sql = migrations.flatMap((item) => item.statements).join('\n')
  for (const table of [
    'user_notes',
    'support_tickets',
    'profile_post_saves',
    'push_subscriptions',
    'admin_audit_logs',
    'two_factor_challenges',
    'subscription_renewal_reminders',
    'user_client_state',
    'e2ee_vault_backups',
  ]) assert.match(sql, new RegExp('CREATE TABLE ' + table + ' '))
  assert.doesNotMatch(sql, /CREATE DATABASE|\bUSE\b|\bDROP\b|MODIFY COLUMN/i)
  assert.match(sql, /uq_group_join_requests_pending/)
  const rows = migrations.map((item) => ({ ...item, status: 'complete', schema_hash: 'a'.repeat(64) }))
  validateLedger(rows, migrations, { complete: true })
  assert.throws(() => validateLedger([{ ...rows[0], checksum: '0'.repeat(64) }], migrations), /checksum/)
  assert.throws(() => validateLedger(rows.slice(1), migrations), /version/)
  assert.throws(() => validateLedger(rows.slice(0, 1), migrations, { complete: true }), /required/)
})

test('schema fingerprint ignores only auto increment data counters and redundant utf8mb4 charset prefix', () => {
  assert.equal(normalizeCreate('CREATE TABLE `x` (...) ENGINE=InnoDB AUTO_INCREMENT=93 DEFAULT CHARSET=utf8mb4'), 'CREATE TABLE `x` (...) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4')
  assert.equal(
    normalizeCreate('`admin_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,'),
    normalizeCreate('`admin_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,'),
  )
  assert.notEqual(normalizeCreate('a VARCHAR(20)'), normalizeCreate('a VARCHAR(21)'))
  assert.notEqual(
    normalizeCreate('`x` varchar(64) COLLATE utf8mb4_unicode_ci'),
    normalizeCreate('`x` varchar(64) COLLATE utf8mb4_0900_ai_ci'),
  )
})

test('plan/dry-run takes bounded lock but performs no writes', async () => {
  const connection = new FakeConnection()
  const result = await runMigrations(connection, { database: connection.database })
  assert.equal(result.pending.length, loadMigrations().length)
  assert.equal(connection.writes, 0)
  assert.equal(connection.released, 1)
  await assert.rejects(runMigrations(connection, { database: 'wrong' }), /does not match/)
  await assert.rejects(runMigrations(connection, { database: connection.database, lockTimeout: 61 }), /0-60/)
})

test('fresh apply, replay, drift and failed readiness retry', async () => {
  const connection = new FakeConnection()
  await assert.rejects(assertSchemaReady(connection), { code: 'SCHEMA_NOT_READY' })
  const result = await apply(connection)
  assert.deepEqual(result.applied, loadMigrations().map((item) => item.version))
  assert.equal(connection.ledger.at(-1).schema_hash, await schemaHash(connection))
  assert.deepEqual((await apply(connection)).applied, [])
  await assertSchemaReady(connection)
  const writes = connection.writes
  await assertSchemaReady(connection)
  assert.equal(connection.writes, writes)
  connection.tables.set('rogue', 'CREATE TABLE rogue (x INT)')
  await assert.rejects(apply(connection), /drift/)
  assert.equal(connection.released, 3)
})

test('checkpointed failure resumes without replaying completed DDL', async () => {
  const connection = new FakeConnection()
  await assert.rejects(apply(connection, { afterCheckpoint: ({ version, step }) => { if (version === 1 && step === 2) throw new Error('Injected interruption') } }), /Injected/)
  const before = connection.tables.get('users')
  await apply(connection)
  // Later migrations (e.g. 004_subscriptions.sql) may ALTER users; verify v1 CREATE TABLE users was not replayed.
  assert.ok(connection.tables.get('users').startsWith(before))
  assert.equal((connection.tables.get('users').match(/CREATE TABLE users\b/g) || []).length, 1)
  assert.equal(connection.ledger.at(-1).status, 'complete')
  assert.equal(connection.steps.filter((item) => item.version === 1 && item.step === 1).length, 1)
})

test('DDL commit followed by missing checkpoint fails closed on resume', async () => {
  const connection = new FakeConnection()
  connection.failCheckpoint = true
  await assert.rejects(apply(connection), /checkpoint write failure/)
  assert.equal(connection.steps[0].status, 'applying')
  await assert.rejects(runMigrations(connection, { database: connection.database, mode: 'plan' }), /Ambiguous/)
  await assert.rejects(apply(connection), /Ambiguous/)
})

test('lock refusal never writes or releases a lock it did not acquire', async () => {
  const connection = new FakeConnection(); connection.acquired = 0
  await assert.rejects(apply(connection), /lock unavailable/)
  assert.equal(connection.writes, 0); assert.equal(connection.released, 0)
})

test('legacy adoption requires exact canonical reference, never table existence alone', async () => {
  const reference = new FakeConnection('inbox_it_reference')
  let baselineTables
  await apply(reference, { afterCheckpoint: ({ version, step }) => {
    if (version === 1 && step === loadMigrations()[0].statements.length) baselineTables = new Map(reference.tables)
  } })
  const legacy = new FakeConnection('inbox_it_legacy'); legacy.tables = new Map(baselineTables)
  await assert.rejects(apply(legacy), /separate canonical reference/)
  assert.equal(legacy.writes, 0)
  await assert.rejects(apply(legacy, { adoptReference: legacy.database, connectReference: async () => reference }), /separate/)
  const result = await apply(legacy, { adoptReference: reference.database, connectReference: async () => reference })
  assert.equal(result.adoptedBaseline, true)
  assert.deepEqual(result.applied, loadMigrations().slice(1).map((item) => item.version))
  const mismatch = new FakeConnection('inbox_it_mismatch'); mismatch.tables = new Map(baselineTables)
  mismatch.tables.set('users', mismatch.tables.get('users') + 'unexpected type')
  await assert.rejects(apply(mismatch, { adoptReference: reference.database, connectReference: async () => reference }), /not the exact/)
  assert.equal(mismatch.writes, 0)
})

test('readiness import never loads runtime DB config or opens driver connection', () => {
  const script = `const Module = require('node:module'); const load = Module._load; Module._load = function(name, ...args) { if (name.includes('config/db') || name.startsWith('mysql2')) throw new Error('DB import forbidden'); return load.call(this, name, ...args) }; const readiness = require('./src/services/schemaReadiness.service'); if (!readiness.REQUIRED_SCHEMA_VERSION) process.exit(2)`
  execFileSync(process.execPath, ['-e', script], { cwd: path.resolve(__dirname, '..'), timeout: 5000 })
})

test('restore validator requires separate allowlisted target and exact data/media match', () => {
  assert.throws(() => validateTarget('inbox_source', 'inbox_source'), /distinct/)
  assert.throws(() => validateTarget('inbox_source', 'production'), /inbox_restore/)
  validateTarget('inbox_source', 'inbox_restore_fixture')
  const manifest = { format: 1, database: { schemaHash: 'x', tables: [{ table: 'users', rows: 2, sha256: 'abc' }] }, media: [{ path: 'fixture.txt', bytes: 7, sha256: 'def' }] }
  assert.equal(compareManifests(manifest, structuredClone(manifest)).rows, 'match')
  const badRows = structuredClone(manifest); badRows.database.tables[0].sha256 = 'changed'
  assert.throws(() => compareManifests(manifest, badRows), /counts\/content/)
  const badMedia = structuredClone(manifest); badMedia.media[0].sha256 = 'changed'
  assert.throws(() => compareManifests(manifest, badMedia), /media/)
})
