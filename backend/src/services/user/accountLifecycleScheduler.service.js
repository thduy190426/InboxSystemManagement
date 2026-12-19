const logger = require('../../utils/logger')
const { purgeOverdueDeletedAccounts } = require('./accountLifecycle.service')

const DEFAULT_SCAN_INTERVAL_MS = 60 * 60 * 1000 // 1 hour
const STARTUP_SCAN_DELAY_MS = 20 * 1000

let schedulerTimer = null
let startupTimer = null
let isScanning = false

function isAccountPurgeSchedulerEnabled() {
  const raw = String(process.env.ACCOUNT_PURGE_ENABLED ?? 'true').trim().toLowerCase()
  return raw !== 'false' && raw !== '0' && raw !== 'off' && raw !== 'no'
}

function resolveScanIntervalMs(overrideMs) {
  const raw = overrideMs ?? Number(process.env.ACCOUNT_PURGE_INTERVAL_MS)
  if (Number.isFinite(raw) && raw >= 60 * 1000) {
    return raw
  }
  return DEFAULT_SCAN_INTERVAL_MS
}

async function runAccountDeletionPurgeSweep(options = {}) {
  if (isScanning) {
    return { scanned: 0, purged: 0, skipped: 0, failed: 0, purgedUserIds: [] }
  }
  isScanning = true
  try {
    const result = await purgeOverdueDeletedAccounts(options)
    if (result.purged > 0 || result.failed > 0) {
      logger.info('Hoàn tất lượt dọn dẹp tài khoản đến hạn xóa.', {
        scanned: result.scanned,
        purged: result.purged,
        skipped: result.skipped,
        failed: result.failed,
      })
    }
    return result
  } catch (error) {
    logger.warn('Không thể chạy lượt dọn dẹp tài khoản đến hạn xóa:', error?.message || error)
    return { scanned: 0, purged: 0, skipped: 0, failed: 0, purgedUserIds: [] }
  } finally {
    isScanning = false
  }
}

function startAccountLifecycleScheduler(intervalMs) {
  if (schedulerTimer || startupTimer) return
  if (!isAccountPurgeSchedulerEnabled()) {
    logger.info('Tác vụ tự động xóa tài khoản đến hạn đang tắt (ACCOUNT_PURGE_ENABLED=false).')
    return
  }
  const resolvedIntervalMs = resolveScanIntervalMs(intervalMs)

  startupTimer = setTimeout(() => {
    startupTimer = null
    void runAccountDeletionPurgeSweep()
  }, STARTUP_SCAN_DELAY_MS)
  if (startupTimer.unref) startupTimer.unref()

  schedulerTimer = setInterval(() => {
    void runAccountDeletionPurgeSweep()
  }, resolvedIntervalMs)
  if (schedulerTimer.unref) schedulerTimer.unref()
}

function stopAccountLifecycleScheduler() {
  if (startupTimer) {
    clearTimeout(startupTimer)
    startupTimer = null
  }
  if (schedulerTimer) {
    clearInterval(schedulerTimer)
    schedulerTimer = null
  }
}

module.exports = {
  isAccountPurgeSchedulerEnabled,
  runAccountDeletionPurgeSweep,
  startAccountLifecycleScheduler,
  stopAccountLifecycleScheduler,
}
