const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const {
  calculateFinalCheckoutPricing,
  calculateProrationCredit,
  evaluateCoupon,
  validateCouponInput,
} = require('../src/services/subscriptions/subscriptionPricing.service')
const {
  buildVnpayCheckoutUrl,
  verifyMomoWebhook,
  verifyStripeWebhook,
  verifyVnpayWebhook,
} = require('../src/services/subscriptions/paymentGateways.service')
const {
  cleanupExpiredStoriesRetention,
  cleanupExpiredUserNotes,
} = require('../src/services/social/contentCleanupScheduler.service')

describe('Phase 3 Billing: Proration & Coupons', () => {
  it('calculates exact integer proration credit when upgrading plus -> pro mid-cycle', () => {
    const now = new Date('2026-12-16T00:00:00.000Z')
    const currentSubscription = {
      plan_tier: 'plus',
      billing_cycle: 'monthly',
      status: 'active',
      current_period_start: '2026-12-01T00:00:00.000Z',
      current_period_end: '2026-12-31T00:00:00.000Z',
    }
    const res = calculateProrationCredit({
      currentSubscription,
      nextTier: 'pro',
      now,
    })
    assert.equal(res.creditAmount, 24500)
    assert.equal(res.remainingDays, 15)
    assert.equal(calculateProrationCredit({ currentSubscription, nextTier: 'plus', now }).creditAmount, 0)
    assert.equal(calculateProrationCredit({ currentSubscription, nextTier: 'free', now }).creditAmount, 0)
  })

  it('validates coupon constraints, caps, per-user limit, and stacking rules', () => {
    const now = new Date('2026-12-26T00:00:00.000Z')
    const valid = validateCouponInput({
      code: 'welcome20',
      discountType: 'percent',
      discountValue: 20,
      maxDiscountAmount: 15000,
      minOrderAmount: 40000,
      targetPlans: ['plus', 'pro'],
      targetCycles: ['monthly'],
      maxUses: 100,
      perUserLimit: 1,
    })
    assert.equal(valid.error, undefined)
    assert.equal(valid.value.code, 'WELCOME20')

    const coupon = {
      code: 'WELCOME20',
      discount_type: 'percent',
      discount_value: 20,
      max_discount_amount: 15000,
      min_order_amount: 40000,
      target_plans_json: JSON.stringify(['plus', 'pro']),
      target_cycles_json: JSON.stringify(['monthly']),
      stackable: 0,
      max_uses: 100,
      uses_count: 5,
      per_user_limit: 1,
      starts_at: '2026-12-01T00:00:00.000Z',
      ends_at: '2027-01-31T00:00:00.000Z',
      is_active: 1,
    }

    const applied = evaluateCoupon({
      coupon,
      userUsageCount: 0,
      planTier: 'pro',
      billingCycle: 'monthly',
      amountBeforeCoupon: 99000,
      hasAutoPromotion: false,
      now,
    })
    assert.equal(applied.valid, true)
    assert.equal(applied.discountAmount, 15000)

    assert.equal(
      evaluateCoupon({ coupon, userUsageCount: 1, planTier: 'pro', billingCycle: 'monthly', amountBeforeCoupon: 99000, now }).code,
      'COUPON_USER_LIMIT_REACHED',
    )
    assert.equal(
      evaluateCoupon({ coupon, userUsageCount: 0, planTier: 'pro', billingCycle: 'monthly', amountBeforeCoupon: 99000, hasAutoPromotion: true, now }).code,
      'COUPON_NOT_STACKABLE',
    )
    assert.equal(
      evaluateCoupon({ coupon, userUsageCount: 0, planTier: 'pro', billingCycle: 'yearly', amountBeforeCoupon: 990000, now }).code,
      'COUPON_CYCLE_MISMATCH',
    )

    const quote = calculateFinalCheckoutPricing({
      planTier: 'pro',
      billingCycle: 'monthly',
      currentSubscription: {
        plan_tier: 'plus',
        billing_cycle: 'monthly',
        status: 'active',
        current_period_start: '2026-12-11T00:00:00.000Z',
        current_period_end: '2027-01-10T00:00:00.000Z',
      },
      activePromotionRows: [],
      coupon,
      couponUserUsageCount: 0,
      now,
    })
    assert.equal(quote.couponDiscount, 15000)
    assert.equal(quote.prorationCredit, 24500)
    assert.equal(quote.finalAmount, 59500)
  })
})

describe('Phase 3 Payment Gateways: HMAC Webhook Verification', () => {
  it('builds and verifies VNPay HMAC-SHA512 signatures and rejects tampering', () => {
    const env = {
      VNPAY_TMN_CODE: 'TESTTMN1',
      VNPAY_HASH_SECRET: 'test-vnpay-secret-value',
      VNPAY_URL: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
    }
    const now = new Date('2026-12-26T06:00:00.000Z')
    const built = buildVnpayCheckoutUrl({
      intent: { public_id: 'intent-123', plan_tier: 'pro', billing_cycle: 'monthly', amount: 99000 },
      returnUrl: 'http://localhost:5173/billing',
      ipAddress: '127.0.0.1',
      env,
      now,
    })
    assert.ok(built.checkoutUrl.startsWith(env.VNPAY_URL))

    const parsed = new URL(built.checkoutUrl)
    const queryObj = Object.fromEntries(parsed.searchParams.entries())
    queryObj.vnp_ResponseCode = '00'
    queryObj.vnp_TransactionStatus = '00'
    queryObj.vnp_TransactionNo = '987654'
    delete queryObj.vnp_SecureHash
    const sorted = Object.keys(queryObj).sort()
    const signData = sorted
      .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(queryObj[k])).replace(/%20/g, '+')}`)
      .join('&')
    queryObj.vnp_SecureHash = crypto
      .createHmac('sha512', env.VNPAY_HASH_SECRET)
      .update(signData, 'utf8')
      .digest('hex')

    const valid = verifyVnpayWebhook(queryObj, env)
    assert.equal(valid.valid, true)
    assert.equal(valid.succeeded, true)
    assert.equal(valid.amountVnd, 99000)

    const tampered = verifyVnpayWebhook({ ...queryObj, vnp_Amount: '10000' }, env)
    assert.equal(tampered.valid, false)
    assert.equal(tampered.reason, 'INVALID_SIGNATURE')
  })

  it('verifies MoMo HMAC-SHA256 IPN signatures and rejects tampering', () => {
    const env = {
      MOMO_ACCESS_KEY: 'test-access',
      MOMO_SECRET_KEY: 'test-momo-secret',
    }
    const payload = {
      partnerCode: 'MOMO',
      orderId: 'intent-momo-1',
      requestId: 'req-1',
      amount: 49000,
      orderInfo: 'TDuyyMessage PLUS monthly',
      orderType: 'momo_wallet',
      transId: '111222333',
      resultCode: 0,
      message: 'Successful.',
      payType: 'qr',
      responseTime: 1735190000000,
      extraData: '',
    }
    const rawSig =
      `accessKey=${env.MOMO_ACCESS_KEY}&amount=${payload.amount}&extraData=${payload.extraData}` +
      `&message=${payload.message}&orderId=${payload.orderId}&orderInfo=${payload.orderInfo}` +
      `&orderType=${payload.orderType}&partnerCode=${payload.partnerCode}&payType=${payload.payType}` +
      `&requestId=${payload.requestId}&responseTime=${payload.responseTime}` +
      `&resultCode=${payload.resultCode}&transId=${payload.transId}`
    payload.signature = crypto.createHmac('sha256', env.MOMO_SECRET_KEY).update(rawSig, 'utf8').digest('hex')

    const ok = verifyMomoWebhook(payload, env)
    assert.equal(ok.valid, true)
    assert.equal(ok.succeeded, true)
    assert.equal(ok.amountVnd, 49000)
    assert.equal(verifyMomoWebhook({ ...payload, amount: 1 }, env).valid, false)
  })

  it('verifies Stripe webhook signatures with replay window protection', () => {
    const env = { STRIPE_WEBHOOK_SECRET: 'whsec_test_secret_123' }
    const nowSec = 1735192800
    const rawBody = Buffer.from(
      JSON.stringify({
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_test_1',
            payment_intent: 'pi_test_1',
            payment_status: 'paid',
            amount_total: 99000,
            metadata: { intentPublicId: 'intent-stripe-1' },
          },
        },
      }),
    )
    const sig = crypto
      .createHmac('sha256', env.STRIPE_WEBHOOK_SECRET)
      .update(`${nowSec}.${rawBody.toString('utf8')}`, 'utf8')
      .digest('hex')

    const ok = verifyStripeWebhook(rawBody, `t=${nowSec},v1=${sig}`, env, nowSec + 10)
    assert.equal(ok.valid, true)
    assert.equal(ok.succeeded, true)
    assert.equal(ok.intentPublicId, 'intent-stripe-1')

    const expired = verifyStripeWebhook(rawBody, `t=${nowSec},v1=${sig}`, env, nowSec + 600)
    assert.equal(expired.valid, false)
    assert.equal(expired.reason, 'SIGNATURE_EXPIRED')
  })
})

describe('Phase 3 Content Cleanup Scheduler', () => {
  it('deletes expired user_notes and excludes highlighted stories when pruning stories', async () => {
    const executed = []
    const mockDb = {
      async execute(sql, params) {
        executed.push({ sql, params })
        if (sql.includes('DELETE FROM user_notes')) return [{ affectedRows: 3 }]
        if (sql.includes('FROM stories s')) {
          assert.match(sql, /LEFT JOIN story_highlight_items/i)
          assert.match(sql, /shi\.story_id IS NULL/i)
          return [[{ id: 's1', media_url: '', media_public_id: null, media_type: 'image' }]]
        }
        if (sql.includes('DELETE FROM stories')) return [{ affectedRows: 1 }]
        return [{ affectedRows: 0 }]
      },
    }

    const notesDeleted = await cleanupExpiredUserNotes(mockDb)
    assert.equal(notesDeleted, 3)

    const storiesDeleted = await cleanupExpiredStoriesRetention(mockDb, 90)
    assert.equal(storiesDeleted, 1)
    assert.ok(executed.some((e) => e.sql.includes('DELETE FROM stories')))
  })
})
