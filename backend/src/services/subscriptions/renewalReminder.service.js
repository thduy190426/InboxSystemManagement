const { pool: defaultPool } = require('../../config/db')
const logger = require('../../utils/logger')
const { getAllowedOrigins } = require('../../utils/allowedOrigins')
const { assertSchemaReady } = require('../schemaReadiness.service')
const { sendSubscriptionRenewalReminderEmail } = require('../mail.service')
const { CURRENCY, getPlanPrice, normalizePlanTier } = require('./subscriptionPlans')

const REMINDER_WINDOW_MS = 2 * 24 * 60 * 60 * 1000
const DEFAULT_BATCH_LIMIT = 200

function resolveBillingUrl() {
  const origin = getAllowedOrigins().find((item) => item && item !== '*')
  return origin ? `${origin.replace(/\/+$/, '')}/billing` : undefined
}

async function sendDueSubscriptionRenewalReminders(options = {}) {
  const db = options.pool || defaultPool
  const nowDate = options.now instanceof Date ? options.now : new Date()
  const windowEnd = new Date(nowDate.getTime() + REMINDER_WINDOW_MS)
  const sendEmailFn = options.sendEmailFn || sendSubscriptionRenewalReminderEmail
  const billingUrl = options.billingUrl !== undefined ? options.billingUrl : resolveBillingUrl()
  const batchLimit = Math.max(1, Math.min(500, Number(options.limit) || DEFAULT_BATCH_LIMIT))

  if (!options.skipReadiness) {
    await assertSchemaReady(db)
  }

  const [rows] = await db.execute(
    `SELECT
       s.id AS subscription_id,
       s.user_id,
       s.plan_tier,
       s.billing_cycle,
       s.current_period_end,
       s.source,
       s.source_provider,
       u.email,
       u.full_name,
       u.display_name
     FROM user_subscriptions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.status = 'active'
       AND s.plan_tier IN ('plus', 'pro')
       AND s.billing_cycle IN ('monthly', 'yearly')
       AND s.cancel_at_period_end = 0
       AND s.current_period_end IS NOT NULL
       AND s.current_period_end > ?
       AND s.current_period_end <= ?
       AND u.deleted_at IS NULL
       AND u.email IS NOT NULL
       AND u.email <> ''
       AND NOT EXISTS (
         SELECT 1
         FROM subscription_renewal_reminders r
         WHERE r.subscription_id = s.id
           AND r.period_end_at = s.current_period_end
       )
     ORDER BY s.current_period_end ASC
     LIMIT ${batchLimit}`,
    [nowDate, windowEnd],
  )

  if (!Array.isArray(rows) || rows.length === 0) {
    return { scannedCount: 0, sentCount: 0, failedCount: 0 }
  }

  let sentCount = 0
  let failedCount = 0

  for (const row of rows) {
    const tier = normalizePlanTier(row.plan_tier)
    const cycle = String(row.billing_cycle || '').trim().toLowerCase()
    if (tier === 'free' || (cycle !== 'monthly' && cycle !== 'yearly')) {
      continue
    }

    const [claimRes] = await db.execute(
      `INSERT IGNORE INTO subscription_renewal_reminders (
         subscription_id, user_id, period_end_at, plan_tier, billing_cycle
       ) VALUES (?, ?, ?, ?, ?)`,
      [row.subscription_id, row.user_id, row.current_period_end, tier, cycle],
    )
    if (!claimRes || Number(claimRes.affectedRows || 0) === 0) {
      continue
    }

    const amount = getPlanPrice(tier, cycle)
    try {
      const mailResult = await sendEmailFn({
        email: row.email,
        fullName: row.display_name || row.full_name || row.email,
        planTier: tier,
        billingCycle: cycle,
        renewalAt: row.current_period_end,
        amount,
        currency: CURRENCY,
        provider: row.source_provider || row.source || 'sandbox',
        billingUrl,
        now: nowDate,
      })
      if (mailResult?.failed) {
        await db.execute(
          `DELETE FROM subscription_renewal_reminders
           WHERE subscription_id = ? AND period_end_at = ?`,
          [row.subscription_id, row.current_period_end],
        )
        failedCount += 1
        logger.warn('[SUBSCRIPTION][RENEWAL_REMINDER_FAILED]', {
          subscriptionId: row.subscription_id,
          userId: row.user_id,
          error: mailResult.error?.message || 'MAIL_SEND_FAILED',
        })
      } else {
        sentCount += 1
      }
    } catch (error) {
      await db.execute(
        `DELETE FROM subscription_renewal_reminders
         WHERE subscription_id = ? AND period_end_at = ?`,
        [row.subscription_id, row.current_period_end],
      )
      failedCount += 1
      logger.warn('[SUBSCRIPTION][RENEWAL_REMINDER_ERROR]', {
        subscriptionId: row.subscription_id,
        userId: row.user_id,
        error: error?.message || String(error),
      })
    }
  }

  return {
    scannedCount: rows.length,
    sentCount,
    failedCount,
  }
}

module.exports = {
  REMINDER_WINDOW_MS,
  sendDueSubscriptionRenewalReminders,
}
