const logger = require('../../utils/logger')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const { emitToUsers } = require('../../realtime/socket')
const { expireOverdueSubscriptions } = require('./subscription.service')
const { sendDueSubscriptionRenewalReminders } = require('./renewalReminder.service')
const { resolveEffectiveTier } = require('./subscriptionPlans')

const DEFAULT_SCAN_INTERVAL_MS = 10 * 60 * 1000
const STARTUP_SCAN_DELAY_MS = 12000

let schedulerTimer = null
let startupTimer = null
let isScanning = false

async function runSubscriptionExpirySweep() {
  if (isScanning) return { expiredCount: 0, affectedUsers: [] }
  isScanning = true
  try {
    const result = await expireOverdueSubscriptions()
    if (result.expiredCount > 0 && Array.isArray(result.affectedUsers)) {
      for (const entry of result.affectedUsers) {
        invalidateUserSessionCache(entry.userId)
        emitToUsers([entry.userId], 'user:subscription_updated', {
          planTier: entry.planTier,
          effectiveTier: resolveEffectiveTier(entry.planTier, entry.role),
          reason: 'expired',
        })
      }
      logger.info('Đã tự động hạ hạng các gói đăng ký hết hạn.', {
        expiredCount: result.expiredCount,
      })
    }
    try {
      const reminderResult = await sendDueSubscriptionRenewalReminders()
      if (reminderResult.sentCount > 0 || reminderResult.failedCount > 0) {
        logger.info('Đã xử lý lượt gửi email nhắc nhở gia hạn gói đăng ký.', reminderResult)
      }
    } catch (reminderError) {
      logger.warn('Không thể gửi email nhắc nhở gia hạn gói đăng ký:', reminderError?.message || reminderError)
    }
    return result
  } catch (error) {
    logger.warn('Không thể chạy lượt kiểm tra hết hạn gói đăng ký:', error?.message || error)
    return { expiredCount: 0, affectedUsers: [] }
  } finally {
    isScanning = false
  }
}

function startSubscriptionScheduler(intervalMs = DEFAULT_SCAN_INTERVAL_MS) {
  if (schedulerTimer || startupTimer) return
  startupTimer = setTimeout(() => {
    startupTimer = null
    void runSubscriptionExpirySweep()
  }, STARTUP_SCAN_DELAY_MS)
  if (startupTimer.unref) startupTimer.unref()

  schedulerTimer = setInterval(() => {
    void runSubscriptionExpirySweep()
  }, intervalMs)
  if (schedulerTimer.unref) schedulerTimer.unref()
}

function stopSubscriptionScheduler() {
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
  runSubscriptionExpirySweep,
  startSubscriptionScheduler,
  stopSubscriptionScheduler,
}
