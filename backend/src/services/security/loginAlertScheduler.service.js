const { processPendingAlertDeliveries } = require('./loginAlertDelivery.service')
const logger = require('../../utils/logger')

const DEFAULT_RETRY_INTERVAL_MS = 60 * 1000
const STARTUP_DELAY_MS = 10 * 1000

let schedulerTimer = null
let startupTimer = null
let activeSweep = null

function runSweep() {
  if (activeSweep) return activeSweep
  activeSweep = processPendingAlertDeliveries({ limit: 30 })
    .catch((err) => {
      logger.warn('[LOGIN_ALERT_SCHEDULER] Chu kỳ thử lại cảnh báo lỗi:', err?.message || err)
    })
    .finally(() => {
      activeSweep = null
    })
  return activeSweep
}

function startLoginAlertScheduler(options = {}) {
  const intervalMs = Number(options.intervalMs || DEFAULT_RETRY_INTERVAL_MS)
  if (schedulerTimer || startupTimer) return

  startupTimer = setTimeout(() => {
    startupTimer = null
    void runSweep()
  }, Number(options.startupDelayMs ?? STARTUP_DELAY_MS))
  if (startupTimer.unref) startupTimer.unref()

  schedulerTimer = setInterval(() => {
    void runSweep()
  }, intervalMs)
  if (schedulerTimer.unref) schedulerTimer.unref()
}

function stopLoginAlertScheduler() {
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
  startLoginAlertScheduler,
  stopLoginAlertScheduler,
}
