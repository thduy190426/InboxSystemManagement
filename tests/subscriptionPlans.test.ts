import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PLAN_TIERS,
  SUBSCRIPTION_PLANS,
  createIdempotencyKey,
  formatPlanPriceVnd,
  getClientEntitlements,
  getClientPlanPrice,
  isTierAtLeast,
  normalizePlanTier,
  resolveClientEffectiveTier,
} from '../src/utils/subscriptionPlans.ts'

test('frontend subscription catalog matches 3 ordered tiers with progressive entitlements', () => {
  assert.deepEqual(PLAN_TIERS, ['free', 'plus', 'pro'])
  const [free, plus, pro] = SUBSCRIPTION_PLANS

  assert.equal(free.prices.monthly, 0)
  assert.equal(plus.prices.monthly, 49000)
  assert.equal(plus.prices.yearly, 490000)
  assert.equal(pro.prices.monthly, 99000)
  assert.equal(pro.prices.yearly, 990000)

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

test('resolveClientEffectiveTier grants admin and owner pro entitlements', () => {
  assert.equal(normalizePlanTier('UNKNOWN'), 'free')
  assert.equal(normalizePlanTier('PLUS'), 'plus')
  assert.equal(resolveClientEffectiveTier('free', 'user'), 'free')
  assert.equal(resolveClientEffectiveTier('plus', 'user'), 'plus')
  assert.equal(resolveClientEffectiveTier('free', 'admin'), 'pro')
  assert.equal(resolveClientEffectiveTier('plus', 'owner'), 'pro')
  assert.equal(getClientEntitlements('free', 'admin').maxAttachmentSizeMB, 50)
})

test('formatPlanPriceVnd, getClientPlanPrice, isTierAtLeast, and idempotency keys work', () => {
  assert.equal(getClientPlanPrice('plus', 'monthly'), 49000)
  assert.equal(getClientPlanPrice('pro', 'yearly'), 990000)
  assert.match(formatPlanPriceVnd(49000, 'vi'), /49\.000₫/)
  assert.match(formatPlanPriceVnd(49000, 'en'), /49,000 VND/)
  assert.equal(isTierAtLeast('pro', 'plus'), true)
  assert.equal(isTierAtLeast('plus', 'pro'), false)
  const keyA = createIdempotencyKey('sub')
  const keyB = createIdempotencyKey('sub')
  assert.ok(keyA.startsWith('sub_'))
  assert.notEqual(keyA, keyB)
})
