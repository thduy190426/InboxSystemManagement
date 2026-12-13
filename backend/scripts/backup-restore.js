#!/usr/bin/env node
const fs = require('node:fs')
const fsp = fs.promises
const path = require('node:path')
const { createHash } = require('node:crypto')
const { performance } = require('node:perf_hooks')
const { connectionOptions, identifier, schemaHash } = require('./migrations-lib')

async function fileHash(filename) {
  const digest = createHash('sha256')
  for await (const chunk of fs.createReadStream(filename)) digest.update(chunk)
  return digest.digest('hex')
}

async function mediaManifest(root) {
  const entries = []
  async function visit(directory) {
    const names = await fsp.readdir(directory, { withFileTypes: true })
    names.sort((a, b) => a.name.localeCompare(b.name, 'en'))
    for (const entry of names) {
      const filename = path.join(directory, entry.name)
      const stat = await fsp.lstat(filename)
      if (stat.isSymbolicLink()) throw new Error('Media symlinks are not allowed in restore evidence')
      if (stat.isDirectory()) await visit(filename)
      else if (stat.isFile()) entries.push({ path: path.relative(root, filename).split(path.sep).join('/'), bytes: stat.size, sha256: await fileHash(filename) })
      else throw new Error('Unsupported media filesystem entry')
    }
  }
  const rootStat = await fsp.lstat(root)
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('Media root must be a real directory')
  await visit(root)
  return entries
}

async function assertForeignKeys(connection) {
  const [keys] = await connection.execute('SELECT CONSTRAINT_NAME, TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION')
  const groups = new Map()
  for (const key of keys) {
    const name = key.TABLE_NAME + ':' + key.CONSTRAINT_NAME
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(key)
  }
  for (const columns of groups.values()) {
    const child = identifier(columns[0].TABLE_NAME), parent = identifier(columns[0].REFERENCED_TABLE_NAME)
    const nonNull = columns.map((key) => `c.${identifier(key.COLUMN_NAME)} IS NOT NULL`).join(' AND ')
    const equals = columns.map((key) => `p.${identifier(key.REFERENCED_COLUMN_NAME)} = c.${identifier(key.COLUMN_NAME)}`).join(' AND ')
    const [orphans] = await connection.query(`SELECT 1 FROM ${child} c WHERE ${nonNull} AND NOT EXISTS (SELECT 1 FROM ${parent} p WHERE ${equals}) LIMIT 1`)
    if (orphans.length) throw new Error('Foreign-key orphan detected during backup/restore validation')
  }
  return groups.size
}

async function databaseManifest(rawConnection) {
  const connection = rawConnection.promise()
  await connection.query("SET time_zone = '+00:00'")
  const [tables] = await connection.execute('SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = \'BASE TABLE\' ORDER BY TABLE_NAME')
  const result = []
  for (const { TABLE_NAME: table } of tables) {
    const [keys] = await connection.execute('SELECT COLUMN_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = \'PRIMARY\' ORDER BY SEQ_IN_INDEX', [table])
    if (!keys.length) throw new Error('Restore verification requires a primary key on every table')
    const digest = createHash('sha256')
    let rows = 0
    // Driver streaming bounds memory; no full-dataset loads and no row contents in logs.
    const stream = rawConnection.query(`SELECT * FROM ${identifier(table)} ORDER BY ${keys.map((key) => identifier(key.COLUMN_NAME)).join(', ')}`).stream({ highWaterMark: 16 })
    for await (const row of stream) { digest.update(JSON.stringify(row) + '\n'); rows += 1 }
    result.push({ table, rows, sha256: digest.digest('hex') })
  }
  const foreignKeysValidated = await assertForeignKeys(connection)
  return { schemaHash: await schemaHash(connection), tables: result, foreignKeysValidated }
}

function validateTarget(source, target) {
  identifier(source); identifier(target)
  if (source === target || !/^inbox_restore_[a-z0-9_]+$/.test(target)) throw new Error('Restore target must be distinct and named inbox_restore_<disposable_id>')
}

async function capture(rawConnection, database, mediaRoot) {
  const started = performance.now()
  return {
    format: 1, sourceDatabase: database, sourceMediaRoot: await fsp.realpath(mediaRoot), capturedAt: new Date().toISOString(),
    database: await databaseManifest(rawConnection), media: await mediaManifest(path.resolve(mediaRoot)),
    captureDurationMs: Math.round(performance.now() - started),
  }
}

function compareManifests(source, restored) {
  if (source.format !== 1) throw new Error('Unsupported backup manifest')
  if (JSON.stringify(source.database) !== JSON.stringify(restored.database)) {
    const reasons = []
    if (source.database.schemaHash !== restored.database.schemaHash) reasons.push('schemaHash')
    if (source.database.foreignKeysValidated !== restored.database.foreignKeysValidated) {
      reasons.push(`fk:${source.database.foreignKeysValidated}->${restored.database.foreignKeysValidated}`)
    }
    const restoredMap = new Map(restored.database.tables.map((item) => [item.table, item]))
    const changed = source.database.tables
      .filter((item) => {
        const other = restoredMap.get(item.table)
        return !other || other.rows !== item.rows || other.sha256 !== item.sha256
      })
      .map((item) => {
        const other = restoredMap.get(item.table)
        return !other ? `${item.table}:missing` : `${item.table}:rows(${item.rows}->${other.rows}):hash(${item.sha256 === other.sha256 ? 'ok' : 'diff'})`
      })
    if (changed.length) reasons.push(`tables=[${changed.slice(0, 5).join(',')}]`)
    throw new Error(`Restored schema/row counts/content checksums differ (${reasons.join('; ')})`)
  }
  if (JSON.stringify(source.media) !== JSON.stringify(restored.media)) throw new Error('Restored media paths/sizes/checksums differ')
  return { schema: 'match', rows: 'match', media: 'match' }
}

async function main(args = process.argv.slice(2), env = process.env) {
  const mode = args.shift(), values = {}
  if (!['capture', 'verify', 'check-target'].includes(mode)) throw new Error('Mode must be capture, verify or check-target')
  for (let i = 0; i < args.length; i += 2) {
    if (!['--database', '--media-root', '--manifest', '--source-database'].includes(args[i]) || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error('Invalid backup/restore argument')
    values[args[i].slice(2)] = args[i + 1]
  }
  const database = values.database, mediaRoot = values['media-root']
  identifier(database)
  if (!mediaRoot) throw new Error('Explicit --media-root required')
  let source
  if (mode === 'verify') {
    source = JSON.parse(await fsp.readFile(values.manifest, 'utf8'))
    validateTarget(source.sourceDatabase, database)
    if ((await fsp.realpath(mediaRoot)).toLowerCase() === source.sourceMediaRoot.toLowerCase()) throw new Error('Restore media target must differ from source')
  }
  if (mode === 'check-target') validateTarget(values['source-database'], database)
  const mysql = require('mysql2')
  const raw = mysql.createConnection({ ...connectionOptions(env, database), supportBigNumbers: true, bigNumberStrings: true, dateStrings: true, jsonStrings: true })
  try {
    if (mode === 'check-target') {
      const [[{ count }]] = await raw.promise().execute('SELECT COUNT(*) AS count FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()')
      if (Number(count)) throw new Error('Restore target schema is not empty')
      try { if ((await fsp.readdir(mediaRoot)).length) throw new Error('Restore media target is not empty') } catch (error) { if (error.code !== 'ENOENT') throw error }
      return { database, emptyTarget: true }
    }
    const result = await capture(raw, database, mediaRoot)
    if (mode === 'capture') {
      if (!values.manifest) throw new Error('Explicit --manifest required')
      await fsp.writeFile(values.manifest, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' })
      return { database, manifestWritten: true, captureDurationMs: result.captureDurationMs }
    }
    return { database, ...compareManifests(source, result), verificationDurationMs: result.captureDurationMs }
  } finally { await raw.promise().end() }
}

if (require.main === module) main().then((result) => process.stdout.write(JSON.stringify(result, null, 2) + '\n')).catch((error) => {
  process.stderr.write(error.code ? `Backup/restore validation failed (${error.code}); private driver diagnostics suppressed.\n` : error.message + '\n')
  process.exitCode = 1
})
module.exports = { fileHash, mediaManifest, assertForeignKeys, databaseManifest, validateTarget, capture, compareManifests, main }
