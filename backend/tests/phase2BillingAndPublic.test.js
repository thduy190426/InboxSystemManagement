const test = require('node:test')
const assert = require('node:assert/strict')
const {
  createRefundRequest,
  scheduleSubscriptionPlanChange,
  upsertUserBillingProfile,
} = require('../src/services/subscriptions/subscription.service')
const {
  createStripeCheckoutSession,
} = require('../src/services/subscriptions/paymentGateways.service')
const {
  generateSubscriptionInvoicePdf,
} = require('../src/services/subscriptions/invoicePdf.service')

test('upsertUserBillingProfile validates email and persists VAT company fields', async () => {
  const executed = []
  const fakePool = {
    async execute(sql, params) {
      executed.push({ sql: String(sql), params })
      if (String(sql).startsWith('SELECT')) {
        return [[{
          company_name: 'Cong ty TNHH ABC',
          tax_id: '0101234567',
          billing_address: 'Quan 1, TP.HCM',
          billing_email: 'finance@abc.vn',
          updated_at: '2027-01-02T00:00:00Z',
        }]]
      }
      return [{ affectedRows: 1 }]
    },
  }

  await assert.rejects(
    () =>
      upsertUserBillingProfile({
        userId: 10,
        payload: { billingEmail: 'not-an-email' },
        pool: fakePool,
        skipReadiness: true,
      }),
    (err) => err.code === 'INVALID_BILLING_EMAIL',
  )

  const saved = await upsertUserBillingProfile({
    userId: 10,
    payload: {
      companyName: '  Cong ty TNHH ABC ',
      taxId: '0101234567',
      billingAddress: 'Quan 1, TP.HCM',
      billingEmail: 'FINANCE@ABC.VN',
    },
    pool: fakePool,
    skipReadiness: true,
  })
  assert.equal(saved.companyName, 'Cong ty TNHH ABC')
  assert.equal(saved.taxId, '0101234567')
  assert.equal(saved.billingEmail, 'finance@abc.vn')
  assert.ok(executed.some((q) => q.sql.includes('INSERT INTO user_billing_profiles')))
})

test('scheduleSubscriptionPlanChange supports downgrade, cycle switch, and clearing schedule', async () => {
  let activeSubRow = {
    id: 99,
    public_id: 'sub-99',
    plan_tier: 'pro',
    billing_cycle: 'monthly',
    status: 'active',
    current_period_start: '2027-01-01T00:00:00Z',
    current_period_end: '2027-02-01T00:00:00Z',
    cancel_at_period_end: 0,
    scheduled_plan_tier: null,
    scheduled_billing_cycle: null,
    source: 'sandbox',
  }

  const fakeConn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql, params) {
      const s = String(sql)
      if (s.includes('FOR UPDATE')) return [[{ ...activeSubRow }]]
      if (s.includes('SET scheduled_plan_tier = NULL')) {
        activeSubRow = { ...activeSubRow, scheduled_plan_tier: null, scheduled_billing_cycle: null }
        return [{ affectedRows: 1 }]
      }
      if (s.includes('SET scheduled_plan_tier = ?')) {
        activeSubRow = {
          ...activeSubRow,
          scheduled_plan_tier: params[0],
          scheduled_billing_cycle: params[1],
        }
        return [{ affectedRows: 1 }]
      }
      return [[{ ...activeSubRow }]]
    },
  }
  const fakePool = { async getConnection() { return fakeConn } }

  // Downgrade Pro monthly -> Plus yearly
  const downgraded = await scheduleSubscriptionPlanChange({
    userId: 10,
    planTier: 'plus',
    billingCycle: 'yearly',
    pool: fakePool,
    skipReadiness: true,
  })
  assert.equal(downgraded.scheduledPlanTier, 'plus')
  assert.equal(downgraded.scheduledBillingCycle, 'yearly')

  // Reject identical tier & cycle
  await assert.rejects(
    () =>
      scheduleSubscriptionPlanChange({
        userId: 10,
        planTier: 'pro',
        billingCycle: 'monthly',
        pool: fakePool,
        skipReadiness: true,
      }),
    (err) => err.code === 'SAME_PLAN_AND_CYCLE',
  )

  // Clear scheduled change
  const cleared = await scheduleSubscriptionPlanChange({
    userId: 10,
    planTier: null,
    pool: fakePool,
    skipReadiness: true,
  })
  assert.equal(cleared.scheduledPlanTier, null)
  assert.equal(cleared.scheduledBillingCycle, null)
})

test('createRefundRequest validates reason, creates refund request and billing ticket', async () => {
  const inserted = []
  const fakePool = {
    async execute(sql, params) {
      const s = String(sql)
      if (s.includes('FROM subscription_transactions t')) {
        return [[{
          id: 55,
          public_id: 'tx-55',
          user_id: 10,
          amount: 149000,
          status: 'succeeded',
          plan_tier: 'pro',
          billing_cycle: 'monthly',
          full_name: 'Nguyen Van A',
          display_name: 'Nguyen Van A',
          email: 'a@example.com',
        }]]
      }
      if (s.includes('FROM subscription_refund_requests')) {
        return [[]]
      }
      inserted.push({ sql: s, params })
      return [{ insertId: 1 }]
    },
  }

  await assert.rejects(
    () =>
      createRefundRequest({
        userId: 10,
        transactionPublicId: 'tx-55',
        reason: 'abc',
        pool: fakePool,
        skipReadiness: true,
      }),
    (err) => err.code === 'INVALID_REFUND_REASON',
  )

  const created = await createRefundRequest({
    userId: 10,
    transactionPublicId: 'tx-55',
    reason: 'Thanh toan trung don hang goi Pro',
    pool: fakePool,
    skipReadiness: true,
  })
  assert.equal(created.transactionId, 'tx-55')
  assert.equal(created.status, 'pending')
  assert.ok(inserted.some((q) => q.sql.includes('INSERT INTO subscription_refund_requests')))
  assert.ok(inserted.some((q) => q.sql.includes('INSERT INTO support_tickets')))
})

test('createStripeCheckoutSession switches to mode=subscription when STRIPE_RECURRING_ENABLED=true', async () => {
  let capturedBody = ''
  const res = await createStripeCheckoutSession({
    intent: {
      public_id: 'intent-1',
      plan_tier: 'pro',
      billing_cycle: 'yearly',
      amount: 1490000,
    },
    returnUrl: 'https://app.example/billing',
    cancelUrl: 'https://app.example/billing',
    customerEmail: 'buyer@example.com',
    env: { STRIPE_SECRET_KEY: 'sk_test_123', STRIPE_RECURRING_ENABLED: 'true' },
    fetchImpl: async (_url, opts) => {
      capturedBody = String(opts.body || '')
      return {
        ok: true,
        async json() {
          return { id: 'cs_test_1', url: 'https://checkout.stripe.com/pay/cs_test_1' }
        },
      }
    },
  })
  assert.equal(res.externalTxId, 'cs_test_1')
  assert.ok(capturedBody.includes('mode=subscription'))
  assert.ok(capturedBody.includes('recurring%5D%5Binterval%5D=year'))
})

test('generateSubscriptionInvoicePdf renders valid PDF buffer with VAT billingProfile', async () => {
  const pdf = await generateSubscriptionInvoicePdf({
    email: 'buyer@example.com',
    fullName: 'Nguyen Van A',
    phone: '0901234567',
    userPublicId: 'usr-10',
    billingProfile: {
      companyName: 'Cong ty TNHH TDuyy',
      taxId: '0109876543',
      billingAddress: 'Quan 1, TP. Ho Chi Minh',
      billingEmail: 'vat@tduyy.vn',
    },
    transaction: {
      id: 'tx-vat-1',
      planTier: 'pro',
      billingCycle: 'monthly',
      amount: 149000,
      currency: 'VND',
      status: 'succeeded',
      provider: 'stripe',
      createdAt: '2027-01-02T00:00:00Z',
    },
    subscription: {
      id: 'sub-vat-1',
      planTier: 'pro',
      billingCycle: 'monthly',
      currentPeriodStart: '2027-01-02T00:00:00Z',
      currentPeriodEnd: '2027-02-02T00:00:00Z',
    },
  })
  assert.ok(Buffer.isBuffer(pdf.content))
  assert.ok(pdf.content.length > 1000)
  assert.equal(pdf.content.subarray(0, 4).toString('utf8'), '%PDF')
})
