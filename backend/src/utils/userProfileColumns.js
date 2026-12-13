const { assertSchemaReady } = require('../services/schemaReadiness.service')

// Runtime identities only read the schema ledger; DDL belongs to migrations.
async function ensureUserProfileColumns() {
  await assertSchemaReady()
}

module.exports = { ensureUserProfileColumns }
