#!/usr/bin/env node
const { connectionOptions, identifier, runMigrations } = require('./migrations-lib')

function parseArguments(args) {
  const result = { mode: 'plan' }
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--plan' || arg === '--dry-run') result.mode = 'plan'
    else if (arg === '--apply') result.mode = 'apply'
    else if (['--database', '--adopt-reference', '--lock-timeout'].includes(arg)) {
      const value = args[++index]
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`)
      if (arg === '--database') result.database = value
      else if (arg === '--adopt-reference') result.adoptReference = value
      else result.lockTimeout = Number(value)
    } else throw new Error(`Unknown migration argument: ${arg}`)
  }
  identifier(result.database)
  if (result.adoptReference) identifier(result.adoptReference)
  return result
}

async function main(args = process.argv.slice(2), env = process.env) {
  const options = parseArguments(args)
  const mysql = require('mysql2/promise')
  const connect = (database) => mysql.createConnection(connectionOptions(env, database))
  const connection = await connect(options.database)
  try {
    const result = await runMigrations(connection, { ...options, connectReference: connect })
    process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    return result
  } finally { await connection.end() }
}

if (require.main === module) main().catch((error) => {
  // Database driver messages can include endpoints, SQL or account details.
  process.stderr.write(`Migration failed (${error.code || 'VALIDATION'}). ${error.code ? 'Review the private database diagnostic; credentials/SQL are not logged.' : error.message}\n`)
  process.exitCode = 1
})
module.exports = { parseArguments, main }
