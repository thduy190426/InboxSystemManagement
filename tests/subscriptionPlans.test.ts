import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PLAN_TIERS,
  SUBSCRIPTION_PLANS,
  computePromoDiscountPreview,
  createIdempotencyKey,
  formatPlanPriceVnd,
  formatPromotionDiscountLabel,
  getActivePlanPromotion,
  getClientEntitlements,
  getClientPlanPrice,
  getEffectivePlanPrice,
  getLocalizedPlanDescription,
  getLocalizedPlanName,
  getLocalizedPromotionName,
  getPlanPriceFromCatalog,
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

test('catalog localization and price helpers prefer custom DB values and fall back cleanly', () => {
  const customPlan = {
    ...SUBSCRIPTION_PLANS[1],
    names: { vi: 'Plus Đặc Biệt', en: 'Plus Special' },
    descriptions: { vi: 'Dành cho người dùng tích cực', en: 'Built for active users' },
    prices: { monthly: 59000, yearly: 590000 },
  }
  const fakeT = (key: string) => `fallback:${key}`

  assert.equal(getLocalizedPlanName(customPlan, fakeT, 'vi'), 'Plus Đặc Biệt')
  assert.equal(getLocalizedPlanName(customPlan, fakeT, 'en'), 'Plus Special')
  assert.equal(getLocalizedPlanDescription(customPlan, 'vi'), 'Dành cho người dùng tích cực')
  assert.equal(getLocalizedPlanDescription(customPlan, 'en'), 'Built for active users')
  assert.equal(getPlanPriceFromCatalog(customPlan, 'monthly'), 59000)
  assert.equal(getPlanPriceFromCatalog(customPlan, 'yearly'), 590000)

  const defaultPlan = SUBSCRIPTION_PLANS[0]
  assert.equal(getLocalizedPlanName(defaultPlan, fakeT, 'vi'), 'fallback:subscription.tiers.free.name')
  assert.equal(
    getLocalizedPlanDescription(defaultPlan, 'en'),
    'Essential messaging features, free forever.',
  )
  assert.equal(
    getLocalizedPlanDescription(defaultPlan, 'vi'),
    'Trải nghiệm nhắn tin cơ bản, miễn phí trọn đời.',
  )
})

test('promotion helpers return active promo, effective price, labels, and previews', () => {
  const promoMonthly = {
    id: 'promo-1',
    nameVi: 'Ưu đãi Tết',
    nameEn: 'Lunar New Year Sale',
    occasion: 'Tết Nguyên Đán',
    discountType: 'percent' as const,
    discountValue: 25,
    originalAmount: 49000,
    discountAmount: 12250,
    finalAmount: 36750,
    discountPercent: 25,
    startsAt: '2026-12-20T00:00:00.000Z',
    endsAt: '2026-12-30T23:59:59.000Z',
  }
  const promoPlus = {
    ...SUBSCRIPTION_PLANS[1],
    promotions: { monthly: promoMonthly, yearly: null },
  }

  assert.equal(getActivePlanPromotion(promoPlus, 'monthly')?.id, 'promo-1')
  assert.equal(getActivePlanPromotion(promoPlus, 'yearly'), null)
  assert.equal(getEffectivePlanPrice(promoPlus, 'monthly'), 36750)
  assert.equal(getEffectivePlanPrice(promoPlus, 'yearly'), 490000)
  assert.equal(getLocalizedPromotionName(promoMonthly, 'vi'), 'Ưu đãi Tết')
  assert.equal(getLocalizedPromotionName(promoMonthly, 'en'), 'Lunar New Year Sale')
  assert.equal(formatPromotionDiscountLabel({ discountType: 'percent', discountValue: 25 }, 'vi'), '-25%')
  assert.match(
    formatPromotionDiscountLabel({ discountType: 'fixed', discountValue: 15000 }, 'vi'),
    /-15\.000₫/,
  )
  assert.deepEqual(computePromoDiscountPreview(99000, 'percent', 20), {
    originalAmount: 99000,
    discountAmount: 19800,
    finalAmount: 79200,
    discountPercent: 20,
  })
  assert.deepEqual(computePromoDiscountPreview(49000, 'fixed', 80000), {
    originalAmount: 49000,
    discountAmount: 49000,
    finalAmount: 0,
    discountPercent: 100,
  })
})
