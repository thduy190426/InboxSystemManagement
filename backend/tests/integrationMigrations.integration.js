const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const fsp = fs.promises
const path = require('node:path')
const { randomBytes } = require('node:crypto')
const { spawn } = require('node:child_process')
const { pipeline } = require('node:stream/promises')
const { performance } = require('node:perf_hooks')
const mysql = require('mysql2/promise')
const {
  connectionOptions, identifier, loadMigrations, runMigrations, schemaHash, hash,
} = require('../scripts/migrations-lib')
const { assertSchemaReady } = require('../src/services/schemaReadiness.service')
const { capture, compareManifests } = require('../scripts/backup-restore')

function assertDisposable(database, restore = false) {
  const pattern = restore ? /^inbox_restore_[a-f0-9]{12}$/ : /^inbox_it_[a-f0-9]{12}_[a-z]+$/
  if (!pattern.test(database)) throw new Error('Integration database is not an allowlisted disposable target')
  identifier(database)
}

async function runClient(binary, args, env, input, output) {
  const child = spawn(binary, args, { env, shell: false, timeout: 60000, stdio: [input ? 'pipe' : 'ignore', output ? 'pipe' : 'ignore', 'pipe'] })
  // Never forward SQL, credentials or rows from private client errors to CI logs.
  child.stderr.resume()
  const exit = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`Database backup/restore client (${path.basename(binary)}) exited with code ${code}; private stderr suppressed`)))
  })
  const transfers = []
  if (input) transfers.push(pipeline(fs.createReadStream(input), child.stdin))
  if (output) transfers.push(pipeline(child.stdout, fs.createWriteStream(output, { flags: 'wx' })))
  try { await Promise.all([exit, ...transfers]) } catch (error) { child.kill(); throw error }
}

test('MySQL disposable fresh/legacy/replay/drift/concurrency/checkpoint/least-privilege/restore gate', { timeout: 120000 }, async (t) => {
  if (process.env.RUN_MYSQL_INTEGRATION !== 'true') throw new Error('Explicit RUN_MYSQL_INTEGRATION=true required; this integration gate never silently skips')
  if (!process.env.INTEGRATION_ARTIFACT_DIR) throw new Error('Explicit new INTEGRATION_ARTIFACT_DIR required')
  const id = randomBytes(6).toString('hex')
  const names = Object.fromEntries(['fresh', 'legacy', 'resume', 'drift'].map((kind) => [kind, `inbox_it_${id}_${kind}`]))
  const restore = `inbox_restore_${id}`
  const env = process.env
  const config = connectionOptions(env, names.fresh)
  const { database: ignored, ...adminOptions } = config
  const admin = await mysql.createConnection(adminOptions)
  const open = (database) => mysql.createConnection(connectionOptions(env, database))
  const connections = []
  const fresh = async (database) => {
    assertDisposable(database, database.startsWith('inbox_restore_'))
    await admin.query(`CREATE DATABASE ${identifier(database)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    const connection = await open(database); connections.push(connection)
    return connection
  }
  const artifactRoot = path.resolve(env.INTEGRATION_ARTIFACT_DIR, id)
  await fsp.mkdir(artifactRoot, { recursive: true })
  const sourceMedia = path.join(artifactRoot, 'source-media'), restoredMedia = path.join(artifactRoot, 'restored-media')
  await fsp.mkdir(sourceMedia); await fsp.mkdir(restoredMedia)
  await fsp.writeFile(path.join(sourceMedia, 'synthetic.txt'), 'Synthetic restore fixture only.\n', { flag: 'wx' })
  const started = performance.now()
  try {
    const canonical = await fresh(names.fresh)
    const result = await runMigrations(canonical, { database: names.fresh, mode: 'apply' })
    assert.equal(result.applied.length, loadMigrations().length)
    await assertSchemaReady(canonical)
    assert.deepEqual((await runMigrations(canonical, { database: names.fresh, mode: 'apply' })).applied, [])
    await t.test('exact canonical legacy baseline adoption preserves synthetic row data', async () => {
      const legacy = await fresh(names.legacy)
      for (const sql of loadMigrations()[0].statements) await legacy.query(sql)
      await legacy.execute("INSERT INTO users (public_id, full_name, email) VALUES (?, ?, ?)", ['00000000-0000-4000-8000-000000000001', 'Synthetic Fixture', 'fixture@example.invalid'])
      await assert.rejects(runMigrations(legacy, { database: names.legacy, mode: 'apply' }), /separate canonical reference/)
      const upgraded = await runMigrations(legacy, { database: names.legacy, mode: 'apply', adoptReference: names.fresh, connectReference: open })
      assert.equal(upgraded.adoptedBaseline, true)
      const [[row]] = await legacy.query('SELECT full_name FROM users WHERE id = 1')
      assert.equal(row.full_name, 'Synthetic Fixture')
      assert.equal(await schemaHash(legacy), await schemaHash(canonical))
    })
    await t.test('complete checkpoint resumes after an injected failure', async () => {
      const resume = await fresh(names.resume)
      await assert.rejects(runMigrations(resume, { database: names.resume, mode: 'apply', afterCheckpoint: ({ version, step }) => { if (version === 1 && step === 2) throw new Error('injected interruption') } }), /injected/)
      await runMigrations(resume, { database: names.resume, mode: 'apply' })
      assert.equal(await schemaHash(resume), await schemaHash(canonical))
    })
    await t.test('schema and ledger checksum drift fail closed', async () => {
      const drift = await fresh(names.drift)
      await runMigrations(drift, { database: names.drift, mode: 'apply' })
      await drift.query('ALTER TABLE users ADD COLUMN synthetic_drift INT NULL')
      await assert.rejects(runMigrations(drift, { database: names.drift, mode: 'apply' }), /Schema drift/)
      const checksumProbe = await open(names.fresh)
      try {
        await checksumProbe.execute("UPDATE _schema_migrations SET checksum = ? WHERE version = 1", ['0'.repeat(64)])
        await assert.rejects(runMigrations(checksumProbe, { database: names.fresh, mode: 'plan' }), /checksum/)
        await checksumProbe.execute('UPDATE _schema_migrations SET checksum = ? WHERE version = 1', [loadMigrations()[0].checksum])
      } finally { await checksumProbe.end() }
    })
    await t.test('one connection owns the lock and a concurrent runner fails within bound', async () => {
      const lockName = 'inbox:migrations:' + hash(names.fresh).slice(0, 40)
      const contender = await open(names.fresh)
      await canonical.execute('SELECT GET_LOCK(?, 0)', [lockName])
      try { await assert.rejects(runMigrations(contender, { database: names.fresh, mode: 'apply', lockTimeout: 0 }), /lock unavailable/) }
      finally { await canonical.execute('SELECT RELEASE_LOCK(?)', [lockName]); await contender.end() }
      const a = await open(names.fresh), b = await open(names.fresh)
      try {
        const results = await Promise.all([runMigrations(a, { database: names.fresh, mode: 'apply' }), runMigrations(b, { database: names.fresh, mode: 'apply' })])
        assert.ok(results.every((item) => item.applied.length === 0))
      } finally { await a.end(); await b.end() }
    })
    await t.test('DML-only runtime identity passes readiness but cannot execute DDL', async () => {
      const user = `inbox_rt_${id}`, password = randomBytes(24).toString('hex')
      await admin.query("CREATE USER ?@'%' IDENTIFIED BY ?", [user, password])
      await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${identifier(names.fresh)}.* TO ?@'%'`, [user])
      const runtime = await mysql.createConnection({ ...config, user, password })
      try {
        await assertSchemaReady(runtime)
        await runtime.execute('INSERT INTO users (public_id, full_name, email) VALUES (?, ?, ?)', ['00000000-0000-4000-8000-000000000002', 'Runtime Synthetic', 'runtime@example.invalid'])
        await runtime.execute('INSERT INTO user_notes (id, user_id, content, expires_at) VALUES (?, 1, ?, DATE_ADD(NOW(), INTERVAL 1 DAY))', ['00000000-0000-4000-8000-000000000003', 'Synthetic note'])
        await assert.rejects(runtime.query('ALTER TABLE users ADD COLUMN forbidden_ddl INT'), (error) => ['ER_TABLEACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR'].includes(error.code))
      } finally { await runtime.end() }
    })
    await t.test('schema/data/media restore into a fresh distinct target matches hashes', async () => {
      const sourceRaw = require('mysql2').createConnection({ ...config, supportBigNumbers: true, bigNumberStrings: true, dateStrings: true, jsonStrings: true })
      let sourceManifest
      try { sourceManifest = await capture(sourceRaw, names.fresh, sourceMedia) } finally { await sourceRaw.promise().end() }
      await fresh(restore)
      const dump = path.join(artifactRoot, 'synthetic.sql')
      const common = ['--host=' + config.host, '--port=' + config.port, '--user=' + config.user, '--default-character-set=utf8mb4']
      const clientEnv = { ...process.env, MYSQL_PWD: config.password }
      await runClient(env.MYSQLDUMP_BIN || 'mysqldump', [...common, '--single-transaction', '--skip-lock-tables', '--no-tablespaces', '--set-gtid-purged=OFF', '--skip-add-drop-table', '--hex-blob', names.fresh], clientEnv, null, dump)
      await runClient(env.MYSQL_BIN || 'mysql', [...common, restore], clientEnv, dump)
      await fsp.copyFile(path.join(sourceMedia, 'synthetic.txt'), path.join(restoredMedia, 'synthetic.txt'), fs.constants.COPYFILE_EXCL)
      const restoredRaw = require('mysql2').createConnection({ ...connectionOptions(env, restore), supportBigNumbers: true, bigNumberStrings: true, dateStrings: true, jsonStrings: true })
      let restored
      try {
        restored = await capture(restoredRaw, restore, restoredMedia)
        if (sourceManifest.database.schemaHash !== restored.database.schemaHash) {
          const { schemaSnapshot } = require('../scripts/migrations-lib')
          const srcSnap = await schemaSnapshot(canonical)
          const dstSnap = await schemaSnapshot(restoredRaw.promise())
          for (let i = 0; i < Math.max(srcSnap.tables.length, dstSnap.tables.length); i += 1) {
            const a = srcSnap.tables[i], b = dstSnap.tables[i]
            if (JSON.stringify(a) !== JSON.stringify(b)) {
              const aLines = (a?.[2] || '').split('\n'), bLines = (b?.[2] || '').split('\n')
              const lineIdx = aLines.findIndex((line, idx) => line !== bLines[idx])
              console.log(`::error::DDL diff table=${a?.[0]} vs ${b?.[0]} line=${lineIdx + 1} src=[${(aLines[lineIdx] || '').trim()}] dst=[${(bLines[lineIdx] || '').trim()}]`)
              break
            }
          }
        }
      } finally { await restoredRaw.promise().end() }
      assert.deepEqual(compareManifests(sourceManifest, restored), { schema: 'match', rows: 'match', media: 'match' })
      await fsp.writeFile(path.join(artifactRoot, 'restore-evidence.json'), JSON.stringify({ source: names.fresh, target: restore, syntheticOnly: true, result: 'match', drillDurationMs: Math.round(performance.now() - started), measuredRpo: 'zero committed synthetic writes lost; source quiesced', tableCounts: restored.database.tables.map(({ table, rows }) => ({ table, rows })), mediaFiles: restored.media.length }, null, 2), { flag: 'wx' })
    })
  } catch (error) {
    if (process.env.GITHUB_ACTIONS === 'true') {
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'ERR'
      const causeMsg = error && typeof error === 'object' && 'cause' in error && error.cause && typeof error.cause === 'object' && 'message' in error.cause ? ` (cause: ${String(error.cause.message)})` : ''
      const message = `${error instanceof Error ? error.message : String(error)}${causeMsg}`.replace(/[\r\n]+/g, ' ').slice(0, 300)
      const summary = `MySQL integration gate failed [${code}]: ${message}`
      fs.mkdirSync(env.INTEGRATION_ARTIFACT_DIR, { recursive: true })
      fs.writeFileSync(path.join(env.INTEGRATION_ARTIFACT_DIR, 'error-summary.txt'), summary, 'utf8')
    }
    throw error
  } finally {
    await Promise.all(connections.map((connection) => connection.end()))
    await admin.end()
    // No DROP/DELETE cleanup: CI tears down its entire isolated MySQL service. Local evidence stays for inspection.
  }
})

module.exports = { assertDisposable, runClient }
