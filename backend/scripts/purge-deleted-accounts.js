require('dotenv').config({ path: require('node:path').resolve(__dirname, '../.env') })
const { pool, testConnection } = require('../src/config/db')
const { purgeOverdueDeletedAccounts } = require('../src/services/user/accountLifecycle.service')
const logger = require('../src/utils/logger')

async function main() {
  const args = process.argv.slice(2)
  const batchIdx = args.indexOf('--batch-size')
  const batchSize = batchIdx !== -1 ? Number(args[batchIdx + 1]) : Number(process.env.ACCOUNT_PURGE_BATCH_SIZE || 50)

  await testConnection()
  const summary = await purgeOverdueDeletedAccounts({ batchSize })
  console.log(JSON.stringify({ ok: summary.failed === 0, ...summary }, null, 2))
  if (summary.failed > 0) {
    process.exitCode = 1
  }
}

main()
  .catch((error) => {
    logger.error('Chạy tác vụ xóa tài khoản đến hạn thất bại:', error)
    process.exitCode = 1
  })
  .finally(async () => {
    await pool.end().catch(() => undefined)
  })
