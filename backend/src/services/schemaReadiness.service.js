const contract = require('../../../database/migrations/contract.json')
const { readLedger, validateLedger, schemaHash } = require('../../scripts/migrations-lib')

const REQUIRED_SCHEMA_VERSION = contract.migrations.at(-1).version
const REQUIRED_MIGRATIONS = Object.freeze(contract.migrations.map((migration) => Object.freeze({ ...migration, name: migration.file })))
const ready = new WeakSet()

// Importing this module never opens a connection or starts a readiness promise.
// Success is cached for the lifetime of the executor; failures always remain retryable.
async function assertSchemaReady(executor) {
  const database = executor || require('../config/db').pool
  if (ready.has(database)) return
  let connection = database
  let borrowed = false
  try {
    if (typeof database.getConnection === 'function') { connection = await database.getConnection(); borrowed = true }
    const rows = await readLedger(connection)
    validateLedger(rows, REQUIRED_MIGRATIONS, { complete: true })
    if (await schemaHash(connection) !== rows.at(-1).schema_hash) throw new Error('Runtime schema drift detected; run reviewed migrations before startup')
    ready.add(database)
  } catch (cause) {
    const error = new Error('Database schema is not ready; operator migration required', { cause })
    error.code = 'SCHEMA_NOT_READY'
    throw error
  } finally { if (borrowed) connection.release() }
}

module.exports = { REQUIRED_SCHEMA_VERSION, REQUIRED_MIGRATIONS, assertSchemaReady }
