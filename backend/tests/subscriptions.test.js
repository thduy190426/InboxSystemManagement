const test = require('node:test')
const assert = require('node:assert/strict')
const {
  PLAN_TIERS,
  applyPlanOverrides,
  applyPromotionsOverrides,
  buildUpgradeRequiredPayload,
  calculateNextPeriodEnd,
  getEntitlements,
  getPlanDefinition,
  getPlanPrice,
  getPublicPlansCatalog,
  normalizePlanTier,
  resetPlanOverrides,
  resetPromotionsOverrides,
  resolveEffectiveTier,
  validatePlanConfigUpdate,
} = require('../src/services/subscriptions/subscriptionPlans')
const {
  computeDiscountForPrice,
  getPromotionStatus,
  resolveBestPromotionForPlanCycle,
  validatePromotionInput,
} = require('../src/services/subscriptions/subscriptionPromotions')
const {
  adminAssignSubscription,
  checkoutSubscription,
  expireOverdueSubscriptions,
  getAdminSubscriptionsOverview,
  isSandboxCheckoutEnabled,
  setSubscriptionCancelAtPeriodEnd,
} = require('../src/services/subscriptions/subscription.service')

test('subscription plans catalog exposes 3 ordered tiers with progressive entitlements', () => {
  assert.deepEqual(PLAN_TIERS, ['free', 'plus', 'pro'])
  const catalog = getPublicPlansCatalog()
  assert.equal(catalog.length, 3)

  const [free, plus, pro] = catalog
  assert.equal(free.prices.monthly, 0)
  assert.equal(plus.prices.monthly, 49000)
  assert.equal(pro.prices.monthly, 99000)
  assert.ok(plus.prices.yearly < plus.prices.monthly * 12)
  assert.ok(pro.prices.yearly < pro.prices.monthly * 12)

  assert.ok(free.entitlements.maxAttachmentSizeMB < plus.entitlements.maxAttachmentSizeMB)
  assert.ok(plus.entitlements.maxAttachmentSizeMB < pro.entitlements.maxAttachmentSizeMB)
  assert.equal(free.entitlements.maxPinnedConversations, 1)
  assert.equal(plus.entitlements.maxPinnedConversations, 3)
  assert.equal(pro.entitlements.maxPinnedConversations, null)
  assert.equal(free.entitlements.maxAttachmentSizeMB, 5)
  assert.equal(plus.entitlements.maxAttachmentSizeMB, 15)
  assert.equal(pro.entitlements.maxAttachmentSizeMB, 50)
  assert.equal(free.entitlements.maxPostMedia, 2)
  assert.equal(plus.entitlements.maxPostMedia, 4)
  assert.equal(pro.entitlements.maxPostMedia, 10)
  assert.equal(free.entitlements.maxPostLength, 500)
  assert.equal(plus.entitlements.maxPostLength, 1000)
  assert.equal(pro.entitlements.maxPostLength, 2000)
  assert.equal(free.entitlements.maxGroupMembers, 10)
  assert.equal(plus.entitlements.maxGroupMembers, 25)
  assert.equal(pro.entitlements.maxGroupMembers, 200)
  assert.equal(free.entitlements.maxFloatingBubblesDesktop, 1)
  assert.equal(free.entitlements.maxFloatingBubblesMobile, 0)
  assert.equal(plus.entitlements.maxFloatingBubblesDesktop, 2)
  assert.equal(plus.entitlements.maxFloatingBubblesMobile, 0)
  assert.equal(pro.entitlements.maxFloatingBubblesDesktop, 5)
  assert.equal(pro.entitlements.maxFloatingBubblesMobile, 3)
  assert.equal(free.entitlements.maxStoryHighlights, 0)
  assert.equal(plus.entitlements.maxStoryHighlights, 3)
  assert.equal(pro.entitlements.maxStoryHighlights, null)
  assert.equal(free.entitlements.customChatTheme, false)
  assert.equal(plus.entitlements.customChatTheme, false)
  assert.equal(pro.entitlements.customChatTheme, true)
  assert.equal(free.entitlements.tierBadge, false)
  assert.equal(plus.entitlements.tierBadge, true)
  assert.equal(free.entitlements.prioritySupport, false)
  assert.equal(plus.entitlements.prioritySupport, false)
  assert.equal(pro.entitlements.prioritySupport, true)
})

test('resolveEffectiveTier normalizes invalid values and grants admin/owner pro entitlements', () => {
  assert.equal(normalizePlanTier('PRO'), 'pro')
  assert.equal(normalizePlanTier('unknown'), 'free')
  assert.equal(resolveEffectiveTier('free', 'user'), 'free')
  assert.equal(resolveEffectiveTier('plus', 'user'), 'plus')
  assert.equal(resolveEffectiveTier('free', 'admin'), 'pro')
  assert.equal(resolveEffectiveTier('free', 'owner'), 'pro')
  assert.equal(getEntitlements('free', 'admin').maxGroupMembers, 200)
  assert.equal(getPlanPrice('plus', 'yearly'), 490000)
})

test('calculateNextPeriodEnd handles fresh start, same-tier renewal stacking, and lifetime grants', () => {
  const now = new Date('2026-12-19T00:00:00.000Z')
  const freshMonthly = calculateNextPeriodEnd({ now, nextTier: 'plus', billingCycle: 'monthly' })
  assert.equal(freshMonthly.toISOString(), '2027-01-18T00:00:00.000Z')

  const renewed = calculateNextPeriodEnd({
    now,
    currentSubscription: {
      status: 'active',
      plan_tier: 'plus',
      current_period_end: freshMonthly,
    },
    nextTier: 'plus',
    billingCycle: 'monthly',
  })
  assert.equal(renewed.toISOString(), '2027-02-17T00:00:00.000Z')

  const upgraded = calculateNextPeriodEnd({
    now,
    currentSubscription: {
      status: 'active',
      plan_tier: 'plus',
      current_period_end: freshMonthly,
    },
    nextTier: 'pro',
    billingCycle: 'yearly',
  })
  assert.equal(upgraded.toISOString(), '2027-12-19T00:00:00.000Z')

  assert.equal(calculateNextPeriodEnd({ now, nextTier: 'pro', billingCycle: 'lifetime' }), null)
  assert.equal(calculateNextPeriodEnd({ now, nextTier: 'free', billingCycle: 'monthly' }), null)
})

test('buildUpgradeRequiredPayload returns structured contract', () => {
  const payload = buildUpgradeRequiredPayload({
    feature: 'custom_chat_theme',
    requiredTier: 'pro',
    currentTier: 'plus',
    limit: null,
  })
  assert.equal(payload.code, 'PLAN_UPGRADE_REQUIRED')
  assert.equal(payload.feature, 'custom_chat_theme')
  assert.equal(payload.requiredTier, 'pro')
  assert.equal(payload.currentTier, 'plus')
  assert.match(payload.message, /Pro/)
})

function createMockPool() {
  const state = {
    users: new Map([
      [1, { id: 1, public_id: 'u-1', role: 'user', plan_tier: 'free' }],
      [2, { id: 2, public_id: 'u-2', role: 'admin', plan_tier: 'free' }],
    ]),
    subs: [],
    txs: [],
    promotions: [],
    nextSubId: 1,
    lockOrder: [],
  }

  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim()
      if (
        s.startsWith('SELECT id, user_id, role, plan_tier') ||
        s.startsWith('SELECT id, public_id, role, plan_tier FROM users') ||
        s.startsWith('SELECT id, public_id, email, role, plan_tier FROM users')
      ) {
        const u = state.users.get(Number(params[0]))
        return [u ? [{ ...u }] : []]
      }
      if (s.startsWith('SELECT * FROM payment_intents WHERE idempotency_key')) {
        return [[]]
      }
      if (s.startsWith('SELECT id, role FROM users WHERE id IN')) {
        state.lockOrder.push('users')
        const idSet = new Set(params.map(Number))
        const rows = [...state.users.values()]
          .filter((u) => idSet.has(u.id))
          .sort((a, b) => a.id - b.id)
          .map((u) => ({ id: u.id, role: u.role }))
        return [rows]
      }
      if (s.startsWith('SELECT * FROM subscription_transactions WHERE idempotency_key')) {
        const found = state.txs.find((t) => t.idempotency_key === params[0])
        return [found ? [{ ...found }] : []]
      }
      if (s.startsWith('SELECT * FROM user_subscriptions WHERE user_id = ?') && s.includes("status = 'active'")) {
        const found = [...state.subs]
          .reverse()
          .find(
            (sub) =>
              sub.user_id === Number(params[0]) &&
              sub.status === 'active' &&
              (!sub.current_period_end || new Date(sub.current_period_end).getTime() > Date.now()),
          )
        return [found ? [{ ...found }] : []]
      }
      if (s.startsWith('SELECT * FROM user_subscriptions WHERE id = ?')) {
        const found = state.subs.find((sub) => sub.id === Number(params[0]))
        return [found ? [{ ...found }] : []]
      }
      if (s.startsWith('INSERT INTO user_subscriptions')) {
        const row = {
          id: state.nextSubId++,
          public_id: params[0],
          user_id: Number(params[1]),
          plan_tier: params[2],
          billing_cycle: params[3],
          status: 'active',
          current_period_start: params[4],
          current_period_end: params[5],
          cancel_at_period_end: 0,
          source: params[6] || 'sandbox',
          source_provider: params[7] || null,
          canceled_at: null,
        }
        state.subs.push(row)
        return [{ insertId: row.id }]
      }
      if (s.startsWith('UPDATE user_subscriptions SET status = \'canceled\'')) {
        const sub = state.subs.find((x) => x.id === Number(params[1]))
        if (sub) {
          sub.status = 'canceled'
          sub.canceled_at = params[0]
        }
        return [{ affectedRows: sub ? 1 : 0 }]
      }
      if (s.startsWith('UPDATE user_subscriptions SET billing_cycle = ?')) {
        const sub = state.subs.find((x) => x.id === Number(params[4]))
        if (sub) {
          sub.billing_cycle = params[0]
          sub.current_period_end = params[1]
          sub.source = params[2] || sub.source
          sub.source_provider = params[3] || sub.source_provider
          sub.cancel_at_period_end = 0
        }
        return [{ affectedRows: sub ? 1 : 0 }]
      }
      if (s.startsWith('UPDATE user_subscriptions SET cancel_at_period_end = ?')) {
        const sub = state.subs.find((x) => x.id === Number(params[2]))
        if (sub) {
          sub.cancel_at_period_end = params[0]
          sub.canceled_at = params[1]
        }
        return [{ affectedRows: sub ? 1 : 0 }]
      }
      if (s.startsWith('UPDATE users SET plan_tier = ?, updated_at = CURRENT_TIMESTAMP WHERE id IN')) {
        const tier = params[0]
        const ids = params.slice(1).map(Number)
        for (const uid of ids) {
          const u = state.users.get(uid)
          if (u) u.plan_tier = tier
        }
        return [{ affectedRows: ids.length }]
      }
      if (s.startsWith('UPDATE users SET plan_tier = ?')) {
        const u = state.users.get(Number(params[1]))
        if (u) u.plan_tier = params[0]
        return [{ affectedRows: u ? 1 : 0 }]
      }
      if (s.startsWith('SELECT id, public_id, name_vi, name_en, occasion, discount_type, discount_value')) {
        const nowTs = new Date(params[0]).getTime()
        const active = state.promotions.filter(
          (p) =>
            Boolean(p.is_active) &&
            new Date(p.starts_at).getTime() <= nowTs &&
            new Date(p.ends_at).getTime() >= nowTs,
        )
        return [active.map((p) => ({ ...p }))]
      }
      if (s.startsWith('INSERT INTO subscription_transactions')) {
        const tx = {
          id: state.txs.length + 1,
          public_id: params[0],
          user_id: Number(params[1]),
          subscription_id: params[2],
          plan_tier: params[3],
          billing_cycle: params[4],
          amount: params[5],
          original_amount: params[6],
          discount_amount: params[7],
          proration_credit: params[8],
          currency: params[9],
          provider: params[10],
          gateway_provider: params[11],
          external_tx_id: params[12],
          idempotency_key: params[13],
          status: 'succeeded',
          note: params[14],
          promotion_id: params[15],
          promotion_name: params[16],
          coupon_code: params[17],
          created_by: params[18],
        }
        state.txs.push(tx)
        return [{ insertId: tx.id }]
      }
      if (s.startsWith('SELECT * FROM subscription_transactions WHERE id = ?')) {
        const found = state.txs.find((t) => t.id === Number(params[0]))
        return [found ? [{ ...found }] : []]
      }
      if (s.startsWith('SELECT * FROM subscription_transactions WHERE public_id = ?')) {
        const found = state.txs.find((t) => t.public_id === params[0])
        return [found ? [{ ...found }] : []]
      }
      if (s.startsWith('SELECT id, user_id, plan_tier FROM user_subscriptions WHERE status = \'active\'')) {
        const now = params[0]
        if (s.includes('FOR UPDATE')) {
          state.lockOrder.push('user_subscriptions')
          const userFilter = new Set(params.slice(1).map(Number))
          const overdue = state.subs.filter(
            (sub) =>
              sub.status === 'active' &&
              sub.current_period_end &&
              new Date(sub.current_period_end) <= now &&
              userFilter.has(sub.user_id),
          )
          return [overdue.map((x) => ({ id: x.id, user_id: x.user_id, plan_tier: x.plan_tier }))]
        }
        const overdue = state.subs.filter(
          (sub) => sub.status === 'active' && sub.current_period_end && new Date(sub.current_period_end) <= now,
        )
        return [overdue.map((x) => ({ id: x.id, user_id: x.user_id, plan_tier: x.plan_tier }))]
      }
      if (s.startsWith('UPDATE user_subscriptions SET status = \'expired\'')) {
        const idSet = new Set(params.map(Number))
        for (const sub of state.subs) {
          if (idSet.has(sub.id)) {
            sub.status = 'expired'
            sub.cancel_at_period_end = 0
          }
        }
        return [{ affectedRows: idSet.size }]
      }
      if (s.startsWith('SELECT user_id, plan_tier FROM user_subscriptions WHERE user_id IN')) {
        const now = params[params.length - 1]
        const uidSet = new Set(params.slice(0, -1).map(Number))
        const activeRows = [...state.subs]
          .reverse()
          .filter((sub) => uidSet.has(sub.user_id) && sub.status === 'active' && (!sub.current_period_end || new Date(sub.current_period_end) > now))
          .map((sub) => ({ user_id: sub.user_id, plan_tier: sub.plan_tier }))
        return [activeRows]
      }
      if (s.startsWith('SELECT plan_tier FROM user_subscriptions WHERE user_id = ?')) {
        const uid = Number(params[0])
        const now = params[1]
        const active = [...state.subs]
          .reverse()
          .find((sub) => sub.user_id === uid && sub.status === 'active' && (!sub.current_period_end || new Date(sub.current_period_end) > now))
        return [active ? [{ plan_tier: active.plan_tier }] : []]
      }
      throw new Error(`Unexpected mock SQL: ${s}`)
    },
  }

  return {
    state,
    pool: {
      async getConnection() {
        return connection
      },
    },
  }
}

test('checkout handles upgrade, idempotent replay, cancel/resume, and blocks immediate downgrade', async () => {
  const { pool, state } = createMockPool()
  const now = new Date('2026-12-19T00:00:00.000Z')

  const first = await checkoutSubscription({
    userId: 1,
    planTier: 'pro',
    billingCycle: 'monthly',
    idempotencyKey: 'idem-key-0001',
    pool,
    skipReadiness: true,
    now,
  })
  assert.equal(first.idempotentReplay, false)
  assert.equal(first.planTier, 'pro')
  assert.equal(state.txs.length, 1)
  assert.equal(state.txs[0].amount, 99000)

  const replay = await checkoutSubscription({
    userId: 1,
    planTier: 'pro',
    billingCycle: 'monthly',
    idempotencyKey: 'idem-key-0001',
    pool,
    skipReadiness: true,
    now,
  })
  assert.equal(replay.idempotentReplay, true)
  assert.ok(replay.entitlements && replay.entitlements.maxAttachmentSizeMB === 50)
  assert.equal(state.txs.length, 1)

  await assert.rejects(
    checkoutSubscription({
      userId: 2,
      planTier: 'pro',
      billingCycle: 'monthly',
      idempotencyKey: 'idem-key-0001',
      pool,
      skipReadiness: true,
      now,
    }),
    (err) => err.statusCode === 409 && err.code === 'IDEMPOTENCY_KEY_CONFLICT',
  )

  await assert.rejects(
    checkoutSubscription({
      userId: 1,
      planTier: 'plus',
      billingCycle: 'monthly',
      idempotencyKey: 'idem-key-0002',
      pool,
      skipReadiness: true,
      now,
    }),
    /hủy gia hạn/,
  )

  await assert.rejects(
    checkoutSubscription({
      userId: 1,
      planTier: 'pro',
      billingCycle: 'monthly',
      idempotencyKey: 'idem-key-0003',
      pool,
      skipReadiness: true,
      now,
    }),
    (err) => err.statusCode === 409 && err.code === 'SUBSCRIPTION_ALREADY_ACTIVE',
  )
  assert.equal(state.txs.length, 1)

  const canceled = await setSubscriptionCancelAtPeriodEnd({
    userId: 1,
    cancelAtPeriodEnd: true,
    pool,
    skipReadiness: true,
    now,
  })
  assert.equal(canceled.cancelAtPeriodEnd, true)

  // Even after manual cancel, duplicate same-cycle purchase is still blocked
  await assert.rejects(
    checkoutSubscription({
      userId: 1,
      planTier: 'pro',
      billingCycle: 'monthly',
      idempotencyKey: 'idem-key-0004',
      pool,
      skipReadiness: true,
      now,
    }),
    (err) => err.statusCode === 409 && err.code === 'SUBSCRIPTION_ALREADY_ACTIVE',
  )
  assert.equal(state.txs.length, 1)

  // Upgrading billing cycle on the same tier (monthly -> yearly) is allowed and clears cancelAtPeriodEnd
  const upgradedCycle = await checkoutSubscription({
    userId: 1,
    planTier: 'pro',
    billingCycle: 'yearly',
    idempotencyKey: 'idem-key-0004-yearly',
    pool,
    skipReadiness: true,
    now,
  })
  assert.equal(upgradedCycle.idempotentReplay, false)
  assert.equal(upgradedCycle.subscription.billingCycle, 'yearly')
  assert.equal(upgradedCycle.subscription.cancelAtPeriodEnd, false)
  assert.equal(state.txs.length, 2)

  // Downgrading yearly -> monthly on the same tier remains blocked
  await assert.rejects(
    checkoutSubscription({
      userId: 1,
      planTier: 'pro',
      billingCycle: 'monthly',
      idempotencyKey: 'idem-key-0004-downgrade',
      pool,
      skipReadiness: true,
      now,
    }),
    (err) => err.statusCode === 409 && err.code === 'SUBSCRIPTION_ALREADY_ACTIVE',
  )

  const resumed = await setSubscriptionCancelAtPeriodEnd({
    userId: 1,
    cancelAtPeriodEnd: false,
    pool,
    skipReadiness: true,
    now,
  })
  assert.equal(resumed.cancelAtPeriodEnd, false)

  const sweep = await expireOverdueSubscriptions({
    pool,
    skipReadiness: true,
    now: new Date('2028-02-01T00:00:00.000Z'),
  })
  assert.equal(sweep.expiredCount, 1)
  assert.deepEqual(state.lockOrder, ['users', 'user_subscriptions'])
  assert.equal(sweep.affectedUsers[0].role, 'user')
  assert.equal(state.users.get(1).plan_tier, 'free')

  const emptySweep = await expireOverdueSubscriptions({
    pool,
    skipReadiness: true,
    now: new Date('2028-02-01T00:00:00.000Z'),
  })
  assert.deepEqual(emptySweep, { expiredCount: 0, affectedUsers: [] })

  // After expiry, user may subscribe to the same plan tier again
  const resubscribed = await checkoutSubscription({
    userId: 1,
    planTier: 'pro',
    billingCycle: 'monthly',
    idempotencyKey: 'idem-key-0005',
    pool,
    skipReadiness: true,
    now: new Date('2028-02-02T00:00:00.000Z'),
  })
  assert.equal(resubscribed.idempotentReplay, false)
  assert.equal(resubscribed.planTier, 'pro')
  assert.equal(state.txs.length, 3)

  // Admin who holds an active paid subscription cannot buy duplicate same-tier either
  const adminFirst = await checkoutSubscription({
    userId: 2,
    planTier: 'pro',
    billingCycle: 'monthly',
    idempotencyKey: 'idem-admin-0001',
    pool,
    skipReadiness: true,
    now,
  })
  assert.equal(adminFirst.planTier, 'pro')
  await assert.rejects(
    checkoutSubscription({
      userId: 2,
      planTier: 'pro',
      billingCycle: 'monthly',
      idempotencyKey: 'idem-admin-0002',
      pool,
      skipReadiness: true,
      now,
    }),
    (err) => err.statusCode === 409 && err.code === 'SUBSCRIPTION_ALREADY_ACTIVE',
  )

  const granted = await adminAssignSubscription({
    targetUserId: 2,
    actorUserId: 2,
    planTier: 'plus',
    billingCycle: 'lifetime',
    note: 'QA grant',
    pool,
    skipReadiness: true,
    now,
  })
  assert.equal(granted.planTier, 'plus')
  assert.equal(granted.effectiveTier, 'pro')
  assert.equal(state.users.get(2).plan_tier, 'plus')
})

test('validatePlanConfigUpdate, applyPlanOverrides, and resetPlanOverrides manage dynamic plan catalog', () => {
  try {
    const updated = validatePlanConfigUpdate('plus', {
      names: { vi: 'Plus Nâng Cao', en: 'Plus Advanced' },
      descriptions: { vi: 'Gói mở rộng cho cá nhân', en: 'Extended personal tier' },
      prices: { monthly: 59000, yearly: 590000 },
      yearlyDiscountPercent: 17,
      highlighted: true,
      entitlements: {
        maxPinnedConversations: 5,
        maxAttachmentSizeMB: 20,
        maxPostMedia: 6,
        maxPostLength: 1500,
        maxGroupMembers: 50,
        maxFloatingBubblesDesktop: 3,
        maxFloatingBubblesMobile: 1,
        maxStoryHighlights: 5,
        customChatTheme: true,
        tierBadge: true,
        prioritySupport: false,
      },
    })
    assert.equal(updated.planTier, 'plus')
    assert.equal(updated.priceMonthly, 59000)
    assert.equal(updated.entitlements.maxAttachmentSizeMB, 20)

    const freeLocked = validatePlanConfigUpdate('free', {
      prices: { monthly: 99000, yearly: 990000 },
      yearlyDiscountPercent: 50,
    })
    assert.equal(freeLocked.priceMonthly, 0)
    assert.equal(freeLocked.priceYearly, 0)
    assert.equal(freeLocked.yearlyDiscountPercent, 0)

    assert.throws(
      () => validatePlanConfigUpdate('pro', { entitlements: { maxAttachmentSizeMB: 99 } }),
      /từ 1 đến 50/,
    )
    assert.throws(
      () => validatePlanConfigUpdate('invalid', {}),
      /không hợp lệ/,
    )

    applyPlanOverrides([
      {
        plan_tier: 'plus',
        display_name_vi: updated.displayNameVi,
        display_name_en: updated.displayNameEn,
        description_vi: updated.descriptionVi,
        description_en: updated.descriptionEn,
        price_monthly: updated.priceMonthly,
        price_yearly: updated.priceYearly,
        yearly_discount_percent: updated.yearlyDiscountPercent,
        highlighted: 1,
        entitlements_json: JSON.stringify(updated.entitlements),
        updated_at: '2026-12-23T06:00:00.000Z',
      },
    ])
    const customPlus = getPlanDefinition('plus')
    assert.equal(customPlus.isCustomized, true)
    assert.equal(customPlus.names.vi, 'Plus Nâng Cao')
    assert.equal(customPlus.prices.monthly, 59000)
    assert.equal(getPlanPrice('plus', 'monthly'), 59000)
    assert.equal(getEntitlements('plus', 'user').maxGroupMembers, 50)

    resetPlanOverrides()
    const restoredPlus = getPlanDefinition('plus')
    assert.equal(restoredPlus.isCustomized, false)
    assert.equal(restoredPlus.prices.monthly, 49000)
    assert.equal(getEntitlements('plus', 'user').maxGroupMembers, 25)
  } finally {
    resetPlanOverrides()
  }
})

test('validatePromotionInput, discount math, overlap selection, and dynamic catalog enrichment', () => {
  try {
    const valid = validatePromotionInput({
      nameVi: 'Ưu đãi Tết 2027',
      nameEn: 'Lunar New Year 2027',
      occasion: 'Tết Nguyên Đán',
      discountType: 'percent',
      discountValue: 25,
      targetPlans: ['plus', 'pro', 'free'],
      targetCycles: ['monthly', 'yearly'],
      startsAt: '2026-12-20T00:00:00.000Z',
      endsAt: '2026-12-30T23:59:59.000Z',
      isActive: true,
    })
    assert.deepEqual(valid.targetPlans, ['plus', 'pro'])
    assert.equal(valid.discountValue, 25)

    assert.throws(() => validatePromotionInput({ nameVi: '' }), /tên chương trình/)
    assert.throws(
      () =>
        validatePromotionInput({
          nameVi: 'Bad pct',
          discountType: 'percent',
          discountValue: 95,
          targetPlans: ['plus'],
          targetCycles: ['monthly'],
          startsAt: '2026-12-20T00:00:00.000Z',
          endsAt: '2026-12-25T00:00:00.000Z',
        }),
      /1% đến 90%/,
    )
    assert.throws(
      () =>
        validatePromotionInput({
          nameVi: 'Bad window',
          discountType: 'fixed',
          discountValue: 10000,
          targetPlans: ['pro'],
          targetCycles: ['yearly'],
          startsAt: '2026-12-25T00:00:00.000Z',
          endsAt: '2026-12-20T00:00:00.000Z',
        }),
      /kết thúc phải sau/,
    )

    const fixedFloor = computeDiscountForPrice(49000, { discountType: 'fixed', discountValue: 100000 })
    assert.equal(fixedFloor.finalAmount, 0)
    assert.equal(fixedFloor.discountAmount, 49000)

    const now = new Date('2026-12-23T12:00:00.000Z')
    const promoRows = [
      {
        id: 1,
        public_id: 'promo-small',
        name_vi: 'Giảm 10%',
        name_en: '10% off',
        occasion: 'Winter',
        discount_type: 'percent',
        discount_value: 10,
        target_plans_json: JSON.stringify(['plus', 'pro']),
        target_cycles_json: JSON.stringify(['monthly', 'yearly']),
        starts_at: '2026-12-20T00:00:00.000Z',
        ends_at: '2026-12-30T00:00:00.000Z',
        is_active: 1,
      },
      {
        id: 2,
        public_id: 'promo-best',
        name_vi: 'Giáng sinh 30%',
        name_en: 'Christmas 30%',
        occasion: 'Giáng sinh',
        discount_type: 'percent',
        discount_value: 30,
        target_plans_json: JSON.stringify(['pro']),
        target_cycles_json: JSON.stringify(['monthly']),
        starts_at: '2026-12-20T00:00:00.000Z',
        ends_at: '2026-12-26T00:00:00.000Z',
        is_active: 1,
      },
      {
        id: 3,
        public_id: 'promo-disabled',
        name_vi: 'Tắt 50%',
        discount_type: 'percent',
        discount_value: 50,
        target_plans_json: JSON.stringify(['plus', 'pro']),
        target_cycles_json: JSON.stringify(['monthly', 'yearly']),
        starts_at: '2026-12-20T00:00:00.000Z',
        ends_at: '2026-12-30T00:00:00.000Z',
        is_active: 0,
      },
      {
        id: 4,
        public_id: 'promo-future',
        name_vi: 'Năm mới 40%',
        discount_type: 'percent',
        discount_value: 40,
        target_plans_json: JSON.stringify(['plus', 'pro']),
        target_cycles_json: JSON.stringify(['monthly', 'yearly']),
        starts_at: '2027-01-01T00:00:00.000Z',
        ends_at: '2027-01-05T00:00:00.000Z',
        is_active: 1,
      },
    ]

    assert.equal(getPromotionStatus(promoRows[1], now), 'active')
    assert.equal(getPromotionStatus(promoRows[2], now), 'disabled')
    assert.equal(getPromotionStatus(promoRows[3], now), 'scheduled')

    const bestProMonthly = resolveBestPromotionForPlanCycle(promoRows, 'pro', 'monthly', 99000, now)
    assert.equal(bestProMonthly.applied.id, 'promo-best')
    assert.equal(bestProMonthly.applied.finalAmount, 69300)

    const bestPlusMonthly = resolveBestPromotionForPlanCycle(promoRows, 'plus', 'monthly', 49000, now)
    assert.equal(bestPlusMonthly.applied.id, 'promo-small')
    assert.equal(bestPlusMonthly.applied.finalAmount, 44100)

    applyPromotionsOverrides(promoRows)
    const activeCatalog = getPublicPlansCatalog(now)
    const proPlan = activeCatalog.find((p) => p.id === 'pro')
    const freePlan = activeCatalog.find((p) => p.id === 'free')
    assert.equal(freePlan.promotions.monthly, null)
    assert.equal(proPlan.promotions.monthly.id, 'promo-best')
    assert.equal(proPlan.promotions.monthly.finalAmount, 69300)
    assert.equal(proPlan.promotions.yearly.id, 'promo-small')

    // After promo window ends, catalog automatically drops expired promos without DB reload.
    const afterExpiry = getPublicPlansCatalog(new Date('2026-12-31T00:00:00.000Z'))
    assert.equal(afterExpiry.find((p) => p.id === 'pro').promotions.monthly, null)
  } finally {
    resetPromotionsOverrides()
  }
})

test('checkoutSubscription applies active promotion and snapshots original & discount amounts', async () => {
  const { pool, state } = createMockPool()
  const now = new Date('2026-12-25T10:00:00.000Z')
  state.promotions.push({
    id: 7,
    public_id: 'promo-xmas-2026',
    name_vi: 'Giáng sinh 20%',
    name_en: 'Christmas 20%',
    occasion: 'Giáng sinh',
    discount_type: 'percent',
    discount_value: 20,
    target_plans_json: JSON.stringify(['plus']),
    target_cycles_json: JSON.stringify(['monthly']),
    starts_at: '2026-12-24T00:00:00.000Z',
    ends_at: '2026-12-26T23:59:59.000Z',
    is_active: 1,
  })

  const result = await checkoutSubscription({
    userId: 1,
    planTier: 'plus',
    billingCycle: 'monthly',
    idempotencyKey: 'idem-promo-0001',
    pool,
    skipReadiness: true,
    now,
  })

  assert.equal(result.transaction.amount, 39200)
  assert.equal(result.transaction.originalAmount, 49000)
  assert.equal(result.transaction.discountAmount, 9800)
  assert.equal(result.transaction.promotionName, 'Giáng sinh 20%')
  assert.equal(state.txs[0].promotion_id, 7)
  assert.match(state.txs[0].note, /Giáng sinh 20%/)
})

test('checkoutSubscription blocks sandbox activation in production unless explicitly allowed', async () => {
  const prevNodeEnv = process.env.NODE_ENV
  const prevAllow = process.env.ALLOW_SANDBOX_CHECKOUT
  try {
    process.env.NODE_ENV = 'production'
    delete process.env.ALLOW_SANDBOX_CHECKOUT
    assert.equal(isSandboxCheckoutEnabled(), false)

    const fakePool = { getConnection() { throw new Error('Should reject before opening DB connection') } }
    await assert.rejects(
      () =>
        checkoutSubscription({
          userId: 42,
          planTier: 'pro',
          billingCycle: 'monthly',
          idempotencyKey: 'prod-sandbox-block-1',
          pool: fakePool,
          skipReadiness: true,
        }),
      (err) => err.statusCode === 503 && err.code === 'SANDBOX_CHECKOUT_DISABLED',
    )

    process.env.ALLOW_SANDBOX_CHECKOUT = 'true'
    assert.equal(isSandboxCheckoutEnabled(), true)
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = prevNodeEnv
    if (prevAllow === undefined) delete process.env.ALLOW_SANDBOX_CHECKOUT
    else process.env.ALLOW_SANDBOX_CHECKOUT = prevAllow
  }
})

test('getAdminSubscriptionsOverview returns exact pagination.total from COUNT(*) query', async () => {
  const fakePool = {
    async execute(sql) {
      const s = sql.replace(/\s+/g, ' ').trim()
      if (s.includes('GROUP BY plan_tier')) {
        return [[
          { plan_tier: 'free', cnt: 3 },
          { plan_tier: 'plus', cnt: 1 },
          { plan_tier: 'pro', cnt: 2 },
        ]]
      }
      if (s.includes('SUM(amount)')) {
        return [[{ total_revenue: 148000, revenue_30d: 148000, tx_count: 2 }]]
      }
      if (s.startsWith('SELECT COUNT(*) AS cnt FROM user_subscriptions')) {
        return [[{ cnt: 2 }]]
      }
      if (s.startsWith('SELECT COUNT(*) AS total FROM users u')) {
        return [[{ total: 6 }]]
      }
      if (s.includes('FROM users u LEFT JOIN user_subscriptions s')) {
        return [[
          {
            user_public_id: 'u-1',
            full_name: 'Owner',
            display_name: 'System Owner',
            email: 'owner@example.com',
            avatar_url: null,
            role: 'owner',
            is_verified_badge: 1,
            plan_tier: 'pro',
            sub_public_id: null,
          },
        ]]
      }
      if (s.includes('FROM subscription_transactions t')) {
        return [[
          {
            public_id: 'tx-1',
            user_public_id: 'u-1',
            user_name: 'System Owner',
            user_email: 'owner@example.com',
            user_avatar_url: 'https://cdn.example.com/owner.png',
            plan_tier: 'pro',
            billing_cycle: 'monthly',
            amount: 99000,
            original_amount: 99000,
            discount_amount: 0,
            proration_credit: 0,
            currency: 'VND',
            provider: 'sandbox',
            status: 'succeeded',
            created_at: '2026-12-25T10:00:00.000Z',
          },
        ]]
      }
      if (s.includes('FROM subscription_promotions')) {
        return [[]]
      }
      if (s.includes('FROM subscription_coupons')) {
        return [[]]
      }
      throw new Error(`Unexpected mock SQL: ${s}`)
    },
  }

  const overview = await getAdminSubscriptionsOverview({
    pool: fakePool,
    skipReadiness: true,
    page: 1,
    limit: 20,
  })
  assert.equal(overview.pagination.total, 6)
  assert.equal(overview.pagination.totalPages, 1)
  assert.equal(overview.stats.counts.free + overview.stats.counts.plus + overview.stats.counts.pro, 6)
  assert.equal(overview.recentTransactions[0].userAvatarUrl, 'https://cdn.example.com/owner.png')
})
