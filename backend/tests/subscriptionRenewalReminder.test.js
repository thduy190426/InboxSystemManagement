const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { buildSubscriptionRenewalReminderEmailHtml } = require('../src/services/mailTemplates')
const { sendSubscriptionRenewalReminderEmail } = require('../src/services/mail.service')
const { sendDueSubscriptionRenewalReminders } = require('../src/services/subscriptions/renewalReminder.service')

function createMockReminderDb(seedSubs) {
  const reminders = new Map()
  const keyOf = (subId, periodEndAt) => `${subId}|${new Date(periodEndAt).toISOString()}`

  return {
    reminders,
    async execute(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim()
      if (s.startsWith('SELECT s.id AS subscription_id')) {
        const nowTs = new Date(params[0]).getTime()
        const windowEndTs = new Date(params[1]).getTime()
        const filtered = seedSubs.filter((row) => {
          if (row.status !== 'active') return false
          if (row.plan_tier !== 'plus' && row.plan_tier !== 'pro') return false
          if (row.billing_cycle !== 'monthly' && row.billing_cycle !== 'yearly') return false
          if (row.cancel_at_period_end) return false
          if (!row.current_period_end) return false
          if (row.deleted_at) return false
          if (!row.email) return false
          const endTs = new Date(row.current_period_end).getTime()
          if (endTs <= nowTs || endTs > windowEndTs) return false
          if (reminders.has(keyOf(row.subscription_id, row.current_period_end))) return false
          return true
        })
        return [filtered.map((x) => ({ ...x }))]
      }
      if (s.startsWith('INSERT IGNORE INTO subscription_renewal_reminders')) {
        const k = keyOf(params[0], params[2])
        if (reminders.has(k)) {
          return [{ affectedRows: 0 }]
        }
        reminders.set(k, {
          subscription_id: params[0],
          user_id: params[1],
          period_end_at: params[2],
          plan_tier: params[3],
          billing_cycle: params[4],
        })
        return [{ affectedRows: 1 }]
      }
      if (s.startsWith('DELETE FROM subscription_renewal_reminders')) {
        reminders.delete(keyOf(params[0], params[1]))
        return [{ affectedRows: 1 }]
      }
      throw new Error(`Unexpected SQL: ${s}`)
    },
  }
}

describe('subscription 2-day renewal reminder email & scheduler', () => {
  it('escapes HTML and blocks non-HTTP billingUrl in reminder email template', () => {
    const html = buildSubscriptionRenewalReminderEmailHtml({
      fullName: '<script>alert(1)</script>',
      email: 'user@example.test',
      planName: 'Pro',
      billingCycleLabel: 'Hàng tháng',
      renewalDate: '27/12/2026',
      daysRemainingLabel: 'Còn 2 ngày',
      amountFormatted: '99.000 ₫',
      isSandbox: true,
      billingUrl: 'javascript:alert(2)',
    })
    assert.equal(html.includes('<script>alert(1)</script>'), false)
    assert.equal(html.includes('javascript:alert(2)'), false)
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
    assert.ok(html.includes('27/12/2026'))
    assert.ok(html.includes('99.000 ₫'))
    assert.ok(html.includes('vẫn tiếp tục có hiệu lực'))
  })

  it('sends reminder via dev fallback cleanly without SMTP credentials', async () => {
    const res = await sendSubscriptionRenewalReminderEmail({
      email: 'member@example.test',
      fullName: 'Nguyen Van B',
      planTier: 'pro',
      billingCycle: 'monthly',
      renewalAt: new Date('2026-12-27T00:00:00.000Z'),
      amount: 99000,
      currency: 'VND',
      provider: 'sandbox',
      billingUrl: 'https://app.example.test/billing',
      now: new Date('2026-12-25T00:00:00.000Z'),
    })
    assert.equal(res.skipped, true)
    assert.equal(Boolean(res.failed), false)
  })

  it('targets only active non-free non-canceled recurring subs within 48h and deduplicates', async () => {
    const now = new Date('2026-12-25T00:00:00.000Z')
    const seedSubs = [
      // Eligible: Pro monthly expiring in 36h
      {
        subscription_id: 1,
        user_id: 10,
        status: 'active',
        plan_tier: 'pro',
        billing_cycle: 'monthly',
        cancel_at_period_end: 0,
        current_period_end: new Date('2026-12-26T12:00:00.000Z'),
        source: 'sandbox',
        email: 'pro@example.test',
        full_name: 'Pro User',
        deleted_at: null,
      },
      // Excluded: free tier
      {
        subscription_id: 2,
        user_id: 11,
        status: 'active',
        plan_tier: 'free',
        billing_cycle: 'monthly',
        cancel_at_period_end: 0,
        current_period_end: new Date('2026-12-26T00:00:00.000Z'),
        source: 'sandbox',
        email: 'free@example.test',
        full_name: 'Free User',
        deleted_at: null,
      },
      // Excluded: manually canceled
      {
        subscription_id: 3,
        user_id: 12,
        status: 'active',
        plan_tier: 'plus',
        billing_cycle: 'monthly',
        cancel_at_period_end: 1,
        current_period_end: new Date('2026-12-26T00:00:00.000Z'),
        source: 'sandbox',
        email: 'canceled@example.test',
        full_name: 'Canceled User',
        deleted_at: null,
      },
      // Excluded: lifetime
      {
        subscription_id: 4,
        user_id: 13,
        status: 'active',
        plan_tier: 'pro',
        billing_cycle: 'lifetime',
        cancel_at_period_end: 0,
        current_period_end: null,
        source: 'admin_grant',
        email: 'life@example.test',
        full_name: 'Life User',
        deleted_at: null,
      },
      // Excluded: more than 2 days left (5 days)
      {
        subscription_id: 5,
        user_id: 14,
        status: 'active',
        plan_tier: 'plus',
        billing_cycle: 'yearly',
        cancel_at_period_end: 0,
        current_period_end: new Date('2026-12-30T00:00:00.000Z'),
        source: 'sandbox',
        email: 'later@example.test',
        full_name: 'Later User',
        deleted_at: null,
      },
    ]

    const db = createMockReminderDb(seedSubs)
    const sent = []
    const sendEmailFn = async (payload) => {
      sent.push(payload)
      return { skipped: false }
    }

    const first = await sendDueSubscriptionRenewalReminders({ pool: db, now, sendEmailFn, skipReadiness: true })
    assert.deepEqual(first, { scannedCount: 1, sentCount: 1, failedCount: 0 })
    assert.equal(sent.length, 1)
    assert.equal(sent[0].email, 'pro@example.test')
    assert.equal(sent[0].amount, 99000)

    // Second sweep for same period must NOT re-send
    const second = await sendDueSubscriptionRenewalReminders({ pool: db, now, sendEmailFn, skipReadiness: true })
    assert.deepEqual(second, { scannedCount: 0, sentCount: 0, failedCount: 0 })
    assert.equal(sent.length, 1)
  })

  it('releases dedup claim on transient send failure so the next sweep retries', async () => {
    const now = new Date('2026-12-25T00:00:00.000Z')
    const seedSubs = [
      {
        subscription_id: 9,
        user_id: 19,
        status: 'active',
        plan_tier: 'plus',
        billing_cycle: 'monthly',
        cancel_at_period_end: 0,
        current_period_end: new Date('2026-12-26T18:00:00.000Z'),
        source: 'sandbox',
        email: 'retry@example.test',
        full_name: 'Retry User',
        deleted_at: null,
      },
    ]

    const db = createMockReminderDb(seedSubs)
    let attempts = 0
    const sendEmailFn = async () => {
      attempts += 1
      if (attempts === 1) return { skipped: false, failed: true, error: new Error('SMTP temp error') }
      return { skipped: false }
    }

    const first = await sendDueSubscriptionRenewalReminders({ pool: db, now, sendEmailFn, skipReadiness: true })
    assert.deepEqual(first, { scannedCount: 1, sentCount: 0, failedCount: 1 })
    assert.equal(db.reminders.size, 0)

    const retry = await sendDueSubscriptionRenewalReminders({ pool: db, now, sendEmailFn, skipReadiness: true })
    assert.deepEqual(retry, { scannedCount: 1, sentCount: 1, failedCount: 0 })
    assert.equal(db.reminders.size, 1)
    assert.equal(attempts, 2)
  })
})
