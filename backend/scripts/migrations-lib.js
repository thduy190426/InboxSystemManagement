const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')

const MIGRATIONS_DIR = path.resolve(__dirname, '../../database/migrations')
const LEDGER = '_schema_migrations'
const STEPS = '_schema_migration_steps'
const hash = (value) => createHash('sha256').update(value).digest('hex')
const identifier = (value) => {
  if (typeof value !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(value)) {
    throw new Error('Database/table identifier must be 1-64 ASCII letters, digits or underscores, starting with a letter or underscore')
  }
  return '`' + value + '`'
}

// Delimiters and comments are handled outside SQL strings; stored routines are intentionally unsupported.
function splitSql(sql) {
  const statements = []
  let text = '', quote = null, lineComment = false, blockComment = false
  for (let i = 0; i < sql.length; i += 1) {
    const c = sql[i], next = sql[i + 1]
    if (lineComment) { if (c === '\n') { lineComment = false; text += '\n' }; continue }
    if (blockComment) { if (c === '*' && next === '/') { blockComment = false; i += 1; text += ' ' }; continue }
    if (quote) {
      text += c
      if (c === '\\') { if (next) text += sql[++i]; continue }
      if (c === quote) { if (next === quote) text += sql[++i]; else quote = null }
      continue
    }
    if ((c === '-' && next === '-' && /\s/.test(sql[i + 2] || ' ')) || c === '#') { lineComment = true; if (c === '-') i += 1; continue }
    if (c === '/' && next === '*') {
      if (sql[i + 2] === '!') throw new Error('Executable SQL comments are unsupported')
      blockComment = true; i += 1; continue
    }
    if (c === "'" || c === '"' || c === '`') { quote = c; text += c; continue }
    if (c === ';') { if (text.trim()) statements.push(text.trim()); text = ''; continue }
    text += c
  }
  if (quote || blockComment) throw new Error('Unterminated SQL quote/comment')
  if (text.trim()) statements.push(text.trim())
  return statements
}

function loadMigrations() {
  const contract = JSON.parse(fs.readFileSync(path.join(MIGRATIONS_DIR, 'contract.json'), 'utf8'))
  const names = fs.readdirSync(MIGRATIONS_DIR).filter((name) => /^\d{3}_[a-z0-9_]+\.sql$/.test(name)).sort()
  if (names.length !== contract.migrations.length) throw new Error('Migration contract/file count mismatch')
  return names.map((name, index) => {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8')
    const expected = contract.migrations[index]
    const checksum = hash(sql)
    const version = index + 1
    if (Number(name.slice(0, 3)) !== version || expected.version !== version || expected.file !== name || expected.checksum !== checksum) {
      throw new Error(`Migration checksum/sequence drift: ${name}`)
    }
    const statements = splitSql(sql)
    if (!statements.length || statements.some((statement) => !/^(CREATE TABLE\s|ALTER TABLE\s)/i.test(statement) || /\b(?:DROP|TRUNCATE|USE|DATABASE)\b/i.test(statement))) {
      throw new Error(`Unsupported or destructive statement: ${name}`)
    }
    return { version, name, checksum, statements }
  })
}

function normalizeCreate(sql) {
  // AUTO_INCREMENT is data, not schema. Also collapse redundant CHARACTER SET when COLLATE already encodes the same charset (MySQL 8.0 mysqldump formatting).
  return sql
    .replace(/\sAUTO_INCREMENT=\d+\b/g, '')
    .replace(/\s+CHARACTER SET\s+(utf8mb4)\s+(COLLATE\s+\1_)/gi, ' $2')
    .replace(/\r\n/g, '\n')
}

async function schemaSnapshot(connection) {
  const [tables] = await connection.execute(
    'SELECT TABLE_NAME, TABLE_TYPE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME',
  )
  const snapshot = []
  for (const table of tables) {
    if (table.TABLE_NAME === LEDGER || table.TABLE_NAME === STEPS) continue
    const [rows] = await connection.query(`SHOW CREATE TABLE ${identifier(table.TABLE_NAME)}`)
    const create = rows[0]['Create Table'] || rows[0]['Create View']
    snapshot.push([table.TABLE_NAME, table.TABLE_TYPE, normalizeCreate(create)])
  }
  const [triggers] = await connection.execute(
    'SELECT TRIGGER_NAME, EVENT_MANIPULATION, EVENT_OBJECT_TABLE, ACTION_STATEMENT, ACTION_TIMING FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() ORDER BY TRIGGER_NAME',
  )
  const [routines] = await connection.execute(
    'SELECT ROUTINE_NAME, ROUTINE_TYPE, ROUTINE_DEFINITION FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = DATABASE() ORDER BY ROUTINE_NAME',
  )
  const [events] = await connection.execute(
    'SELECT EVENT_NAME, EVENT_DEFINITION FROM information_schema.EVENTS WHERE EVENT_SCHEMA = DATABASE() ORDER BY EVENT_NAME',
  )
  return { tables: snapshot, triggers, routines, events }
}
const schemaHash = async (connection) => hash(JSON.stringify(await schemaSnapshot(connection)))

async function readLedger(connection) {
  const [tables] = await connection.execute(
    'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?, ?)', [LEDGER, STEPS],
  )
  if (tables.length === 0) return []
  if (tables.length !== 2) throw new Error('Incomplete migration ledger; manual recovery required')
  const [rows] = await connection.query(`SELECT version, name, checksum, status, schema_hash FROM ${LEDGER} ORDER BY version`)
  return rows
}

function validateLedger(rows, migrations, { complete = false } = {}) {
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i], migration = migrations[i]
    if (!migration || Number(row.version) !== migration.version || row.name !== migration.name || row.checksum !== migration.checksum) {
      throw new Error('Migration ledger checksum/version drift')
    }
    if (!['complete', 'applying'].includes(row.status) || (row.status !== 'complete' && (complete || i !== rows.length - 1))) {
      throw new Error('Incomplete or invalid migration state')
    }
    if (!/^[a-f0-9]{64}$/.test(row.schema_hash || '')) throw new Error('Invalid migration schema fingerprint')
  }
  if (complete && rows.length !== migrations.length) throw new Error('Schema migration required before startup')
}

async function validatePendingCheckpoint(connection, row, migration) {
  const [checkpoints] = await connection.execute(`SELECT step, checksum, status, before_hash, after_hash FROM ${STEPS} WHERE version = ? ORDER BY step`, [migration.version])
  let expectedHash = row.schema_hash
  if (checkpoints.length > migration.statements.length) throw new Error('Migration checkpoint drift')
  for (let index = 0; index < checkpoints.length; index += 1) {
    const checkpoint = checkpoints[index]
    if (Number(checkpoint.step) !== index + 1 || checkpoint.checksum !== hash(migration.statements[index]) || checkpoint.before_hash !== expectedHash) throw new Error('Migration checkpoint drift')
    if (checkpoint.status === 'complete' && /^[a-f0-9]{64}$/.test(checkpoint.after_hash || '')) expectedHash = checkpoint.after_hash
    else if (checkpoint.status !== 'applying' || index !== checkpoints.length - 1 || checkpoint.after_hash !== null) throw new Error('Invalid checkpoint sequence')
  }
  if (await schemaHash(connection) !== expectedHash) throw new Error('Ambiguous DDL/checkpoint state or schema drift; manual recovery required')
}

async function createLedger(connection) {
  await connection.query(`CREATE TABLE IF NOT EXISTS ${LEDGER} (
    version INT UNSIGNED PRIMARY KEY, name VARCHAR(128) NOT NULL, checksum CHAR(64) NOT NULL,
    status ENUM('applying','complete') NOT NULL, schema_hash CHAR(64) NOT NULL,
    started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at DATETIME NULL
  ) ENGINE=InnoDB`)
  await connection.query(`CREATE TABLE IF NOT EXISTS ${STEPS} (
    version INT UNSIGNED NOT NULL, step INT UNSIGNED NOT NULL, checksum CHAR(64) NOT NULL,
    status ENUM('applying','complete') NOT NULL, before_hash CHAR(64) NOT NULL, after_hash CHAR(64) NULL,
    PRIMARY KEY (version, step)
  ) ENGINE=InnoDB`)
}

async function validateReference(connection, target, reference, migrations, connectReference) {
  if (!reference || reference === target) throw new Error('Legacy adoption requires a separate canonical reference database')
  identifier(reference)
  const ref = await connectReference(reference)
  try {
    const rows = await readLedger(ref)
    validateLedger(rows, migrations, { complete: true })
    if (await schemaHash(ref) !== rows.at(-1).schema_hash) throw new Error('Reference schema drift')
    if (await schemaHash(connection) !== rows[0].schema_hash) throw new Error('Legacy schema is not the exact canonical baseline; review compatibility migration (no automatic type conversion)')
    return rows[0].schema_hash
  } finally { await ref.end() }
}

async function runMigrations(connection, options = {}) {
  const { database, mode = 'plan', adoptReference, connectReference, afterCheckpoint } = options
  identifier(database)
  if (!['plan', 'apply'].includes(mode)) throw new Error('Mode must be plan or apply')
  const timeout = options.lockTimeout ?? 10
  if (!Number.isInteger(timeout) || timeout < 0 || timeout > 60) throw new Error('Lock timeout must be 0-60 seconds')
  const [[selected]] = await connection.query('SELECT DATABASE() AS selected')
  if (selected.selected !== database) throw new Error('Connected database does not match explicit target')
  const migrations = loadMigrations()
  const lockName = 'inbox:migrations:' + hash(database).slice(0, 40)
  const [[lock]] = await connection.execute('SELECT GET_LOCK(?, ?) AS acquired', [lockName, timeout])
  if (Number(lock.acquired) !== 1) throw new Error('Migration lock unavailable within bounded timeout')
  try {
    let rows = await readLedger(connection)
    validateLedger(rows, migrations)
    const snapshot = await schemaSnapshot(connection)
    let adoptionHash
    if (!rows.length && (snapshot.tables.length || snapshot.triggers.length || snapshot.routines.length || snapshot.events.length)) {
      adoptionHash = await validateReference(connection, database, adoptReference, migrations, connectReference)
    } else if (adoptReference) throw new Error('Adoption is only allowed for an unversioned canonical legacy database')
    if (rows.length && rows.at(-1).status === 'complete' && await schemaHash(connection) !== rows.at(-1).schema_hash) {
      throw new Error('Schema drift detected; refusing migration')
    }
    if (rows.at(-1)?.status === 'applying') await validatePendingCheckpoint(connection, rows.at(-1), migrations[rows.length - 1])
    const pending = migrations.filter((migration) => !rows.some((row) => Number(row.version) === migration.version && row.status === 'complete') && !(adoptionHash && migration.version === 1))
    if (mode === 'plan') return { mode, database, adoptBaseline: Boolean(adoptionHash), pending: pending.map(({ version, name, statements }) => ({ version, name, steps: statements.length })) }
    // Bound metadata/row lock waits as well as the advisory-lock acquisition.
    await connection.query('SET SESSION lock_wait_timeout = 30')
    await connection.query('SET SESSION innodb_lock_wait_timeout = 30')
    await createLedger(connection)
    if (adoptionHash) {
      const baseline = migrations[0]
      await connection.execute(`INSERT INTO ${LEDGER} (version, name, checksum, status, schema_hash, completed_at) VALUES (?, ?, ?, 'complete', ?, NOW())`, [1, baseline.name, baseline.checksum, adoptionHash])
      rows = await readLedger(connection)
    }
    for (const migration of pending) {
      let row = rows.find((item) => Number(item.version) === migration.version)
      if (!row) {
        row = { schema_hash: await schemaHash(connection) }
        await connection.execute(`INSERT INTO ${LEDGER} (version, name, checksum, status, schema_hash) VALUES (?, ?, ?, 'applying', ?)`, [migration.version, migration.name, migration.checksum, row.schema_hash])
      }
      const [checkpoints] = await connection.execute(`SELECT step, checksum, status, before_hash, after_hash FROM ${STEPS} WHERE version = ? ORDER BY step`, [migration.version])
      let expectedHash = row.schema_hash
      for (let index = 0; index < migration.statements.length; index += 1) {
        const sql = migration.statements[index], step = index + 1, checksum = hash(sql), checkpoint = checkpoints[index]
        if (checkpoint && (Number(checkpoint.step) !== step || checkpoint.checksum !== checksum || checkpoint.before_hash !== expectedHash)) throw new Error('Migration checkpoint drift')
        if (checkpoint?.status === 'complete') { expectedHash = checkpoint.after_hash; continue }
        if (checkpoint && (checkpoint.status !== 'applying' || index !== checkpoints.length - 1)) throw new Error('Invalid checkpoint sequence')
        if (await schemaHash(connection) !== expectedHash) throw new Error('Ambiguous DDL/checkpoint state or schema drift; manual recovery required')
        if (!checkpoint) await connection.execute(`INSERT INTO ${STEPS} (version, step, checksum, status, before_hash) VALUES (?, ?, ?, 'applying', ?)`, [migration.version, step, checksum, expectedHash])
        await connection.query(sql)
        const afterHash = await schemaHash(connection)
        await connection.execute(`UPDATE ${STEPS} SET status = 'complete', after_hash = ? WHERE version = ? AND step = ?`, [afterHash, migration.version, step])
        expectedHash = afterHash
        if (afterCheckpoint) await afterCheckpoint({ version: migration.version, step })
      }
      if (checkpoints.length > migration.statements.length || await schemaHash(connection) !== expectedHash) throw new Error('Migration checkpoint/schema drift')
      await connection.execute(`UPDATE ${LEDGER} SET status = 'complete', schema_hash = ?, completed_at = NOW() WHERE version = ?`, [expectedHash, migration.version])
    }
    return { mode, database, applied: pending.map(({ version }) => version), adoptedBaseline: Boolean(adoptionHash) }
  } finally { await connection.execute('SELECT RELEASE_LOCK(?)', [lockName]) }
}

function isLoopbackHost(host) {
  return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(String(host || '').trim().toLowerCase())
}

function connectionOptions(env, database) {
  identifier(database)
  for (const key of ['MIGRATION_DB_HOST', 'MIGRATION_DB_PORT', 'MIGRATION_DB_USER', 'MIGRATION_DB_PASSWORD']) {
    if (!Object.hasOwn(env, key) || (key !== 'MIGRATION_DB_PASSWORD' && !env[key])) throw new Error(`Explicit ${key} is required; dotenv/default credentials are not used`)
  }
  const port = Number(env.MIGRATION_DB_PORT)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid explicit database port')
  const sslEnabled = String(env.MIGRATION_DB_SSL || '').trim().toLowerCase() === 'true'
  const rejectUnauthorized = String(env.MIGRATION_DB_SSL_REJECT_UNAUTHORIZED || '').trim().toLowerCase() !== 'false'
  const rawAllowPublicKey = String(env.MIGRATION_DB_ALLOW_PUBLIC_KEY_RETRIEVAL || '').trim().toLowerCase()
  const allowPublicKeyRetrieval = sslEnabled
    ? false
    : rawAllowPublicKey === 'true'
      ? true
      : rawAllowPublicKey === 'false'
        ? false
        : env.NODE_ENV !== 'production' && isLoopbackHost(env.MIGRATION_DB_HOST)
  return {
    host: env.MIGRATION_DB_HOST,
    port,
    user: env.MIGRATION_DB_USER,
    password: env.MIGRATION_DB_PASSWORD,
    database,
    charset: 'utf8mb4',
    timezone: 'Z',
    multipleStatements: false,
    connectTimeout: 10000,
    ...(sslEnabled ? { ssl: { rejectUnauthorized } } : {}),
    ...(allowPublicKeyRetrieval ? { allowPublicKeyRetrieval: true } : {}),
  }
}

module.exports = { LEDGER, STEPS, MIGRATIONS_DIR, hash, identifier, splitSql, loadMigrations, normalizeCreate, schemaSnapshot, schemaHash, readLedger, validateLedger, connectionOptions, runMigrations }
