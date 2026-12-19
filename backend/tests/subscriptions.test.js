const test = require('node:test')
const assert = require('node:assert/strict')
const {
  PLAN_TIERS,
  buildUpgradeRequiredPayload,
  calculateNextPeriodEnd,
  getEntitlements,
  getPlanPrice,
  getPublicPlansCatalog,
  normalizePlanTier,
  resolveEffectiveTier,
} = require('../src/services/subscriptions/subscriptionPlans')
const {
  adminAssignSubscription,
  checkoutSubscription,
  expireOverdueSubscriptions,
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
  assert.equal(plus.entitlements.maxPinnedConversations, 5)
  assert.equal(pro.entitlements.maxPinnedConversations, null)
  assert.equal(free.entitlements.maxAttachmentSizeMB, 5)
  assert.equal(plus.entitlements.maxAttachmentSizeMB, 20)
  assert.equal(pro.entitlements.maxAttachmentSizeMB, 50)
  assert.equal(free.entitlements.maxPostMedia, 2)
  assert.equal(plus.entitlements.maxPostMedia, 6)
  assert.equal(pro.entitlements.maxPostMedia, 10)
  assert.equal(free.entitlements.maxPostLength, 500)
  assert.equal(plus.entitlements.maxPostLength, 1200)
  assert.equal(pro.entitlements.maxPostLength, 2000)
  assert.equal(free.entitlements.maxGroupMembers, 10)
  assert.equal(plus.entitlements.maxGroupMembers, 40)
  assert.equal(pro.entitlements.maxGroupMembers, 200)
  assert.equal(free.entitlements.maxFloatingBubblesDesktop, 1)
  assert.equal(free.entitlements.maxFloatingBubblesMobile, 0)
  assert.equal(plus.entitlements.maxFloatingBubblesDesktop, 3)
  assert.equal(plus.entitlements.maxFloatingBubblesMobile, 1)
  assert.equal(pro.entitlements.maxFloatingBubblesDesktop, 5)
  assert.equal(pro.entitlements.maxFloatingBubblesMobile, 3)
  assert.equal(free.entitlements.maxStoryHighlights, 0)
  assert.equal(plus.entitlements.maxStoryHighlights, 5)
  assert.equal(pro.entitlements.maxStoryHighlights, null)
  assert.equal(free.entitlements.customChatTheme, false)
  assert.equal(plus.entitlements.customChatTheme, true)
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
    requiredTier: 'plus',
    currentTier: 'free',
    limit: null,
  })
  assert.equal(payload.code, 'PLAN_UPGRADE_REQUIRED')
  assert.equal(payload.feature, 'custom_chat_theme')
  assert.equal(payload.requiredTier, 'plus')
  assert.equal(payload.currentTier, 'free')
  assert.match(payload.message, /Plus/)
})

function createMockPool() {
  const state = {
    users: new Map([
      [1, { id: 1, public_id: 'u-1', role: 'user', plan_tier: 'free' }],
      [2, { id: 2, public_id: 'u-2', role: 'admin', plan_tier: 'free' }],
    ]),
    subs: [],
    txs: [],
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
      if (s.startsWith('SELECT id, user_id, role, plan_tier') || s.startsWith('SELECT id, public_id, role, plan_tier FROM users')) {
        const u = state.users.get(Number(params[0]))
        return [u ? [{ ...u }] : []]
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
          .find((sub) => sub.user_id === Number(params[0]) && sub.status === 'active')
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
          source: 'sandbox',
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
        const sub = state.subs.find((x) => x.id === Number(params[2]))
        if (sub) {
          sub.billing_cycle = params[0]
          sub.current_period_end = params[1]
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
      if (s.startsWith('UPDATE users SET plan_tier = ?')) {
        const u = state.users.get(Number(params[1]))
        if (u) u.plan_tier = params[0]
        return [{ affectedRows: u ? 1 : 0 }]
      }
      if (s.startsWith('INSERT INTO subscription_transactions')) {
        state.txs.push({
          public_id: params[0],
          user_id: Number(params[1]),
          subscription_id: params[2],
          plan_tier: params[3],
          billing_cycle: params[4],
          amount: params[5],
          currency: params[6],
          provider: 'sandbox',
          idempotency_key: params[7],
          status: 'succeeded',
          note: params[8],
          created_by: params[9],
        })
        return [{ insertId: state.txs.length }]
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

  const canceled = await setSubscriptionCancelAtPeriodEnd({
    userId: 1,
    cancelAtPeriodEnd: true,
    pool,
    skipReadiness: true,
    now,
  })
  assert.equal(canceled.cancelAtPeriodEnd, true)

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
    now: new Date('2027-02-01T00:00:00.000Z'),
  })
  assert.equal(sweep.expiredCount, 1)
  assert.deepEqual(state.lockOrder, ['users', 'user_subscriptions'])
  assert.equal(sweep.affectedUsers[0].role, 'user')
  assert.equal(state.users.get(1).plan_tier, 'free')

  const emptySweep = await expireOverdueSubscriptions({
    pool,
    skipReadiness: true,
    now: new Date('2027-02-01T00:00:00.000Z'),
  })
  assert.deepEqual(emptySweep, { expiredCount: 0, affectedUsers: [] })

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
