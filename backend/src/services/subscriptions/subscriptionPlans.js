const PLAN_TIERS = Object.freeze(['free', 'plus', 'pro'])
const PLAN_RANK = Object.freeze({ free: 0, plus: 1, pro: 2 })
const PAID_PLAN_TIERS = new Set(['plus', 'pro'])
const ALLOWED_PLAN_TIERS = new Set(PLAN_TIERS)
const CHECKOUT_BILLING_CYCLES = new Set(['monthly', 'yearly'])
const ADMIN_BILLING_CYCLES = new Set(['monthly', 'yearly', 'lifetime'])
const CURRENCY = 'VND'

const BILLING_DURATION_DAYS = Object.freeze({
  monthly: 30,
  yearly: 365,
})

const SUBSCRIPTION_PLANS = Object.freeze([
  Object.freeze({
    id: 'free',
    rank: 0,
    currency: CURRENCY,
    prices: Object.freeze({ monthly: 0, yearly: 0 }),
    yearlyDiscountPercent: 0,
    highlighted: false,
    entitlements: Object.freeze({
      maxPinnedConversations: 1,
      maxAttachmentSizeMB: 5,
      maxPostMedia: 2,
      maxPostLength: 500,
      maxGroupMembers: 10,
      maxFloatingBubblesDesktop: 1,
      maxFloatingBubblesMobile: 0,
      customChatTheme: false,
      maxStoryHighlights: 0,
      tierBadge: false,
      prioritySupport: false,
    }),
  }),
  Object.freeze({
    id: 'plus',
    rank: 1,
    currency: CURRENCY,
    prices: Object.freeze({ monthly: 49000, yearly: 490000 }),
    yearlyDiscountPercent: 17,
    highlighted: true,
    entitlements: Object.freeze({
      maxPinnedConversations: 5,
      maxAttachmentSizeMB: 20,
      maxPostMedia: 6,
      maxPostLength: 1200,
      maxGroupMembers: 40,
      maxFloatingBubblesDesktop: 3,
      maxFloatingBubblesMobile: 1,
      customChatTheme: true,
      maxStoryHighlights: 5,
      tierBadge: true,
      prioritySupport: false,
    }),
  }),
  Object.freeze({
    id: 'pro',
    rank: 2,
    currency: CURRENCY,
    prices: Object.freeze({ monthly: 99000, yearly: 990000 }),
    yearlyDiscountPercent: 17,
    highlighted: false,
    entitlements: Object.freeze({
      maxPinnedConversations: null,
      maxAttachmentSizeMB: 50,
      maxPostMedia: 10,
      maxPostLength: 2000,
      maxGroupMembers: 200,
      maxFloatingBubblesDesktop: 5,
      maxFloatingBubblesMobile: 3,
      customChatTheme: true,
      maxStoryHighlights: null,
      tierBadge: true,
      prioritySupport: true,
    }),
  }),
])

const PLAN_BY_ID = Object.freeze(
  Object.fromEntries(SUBSCRIPTION_PLANS.map((plan) => [plan.id, plan])),
)

function normalizePlanTier(value) {
  const normalized = String(value || '').trim().toLowerCase()
  return ALLOWED_PLAN_TIERS.has(normalized) ? normalized : 'free'
}

function isPrivilegedPlanBypassRole(role) {
  return role === 'admin' || role === 'owner'
}

function resolveEffectiveTier(rawTier, role) {
  if (isPrivilegedPlanBypassRole(role)) {
    return 'pro'
  }
  return normalizePlanTier(rawTier)
}

function getPlanDefinition(planTier) {
  return PLAN_BY_ID[normalizePlanTier(planTier)] || PLAN_BY_ID.free
}

function getEntitlements(rawTier, role) {
  const effectiveTier = resolveEffectiveTier(rawTier, role)
  return getPlanDefinition(effectiveTier).entitlements
}

function getPlanPrice(planTier, billingCycle) {
  const plan = getPlanDefinition(planTier)
  if (billingCycle === 'yearly') return plan.prices.yearly
  if (billingCycle === 'monthly') return plan.prices.monthly
  return 0
}

function getPublicPlansCatalog() {
  return SUBSCRIPTION_PLANS.map((plan) => ({
    id: plan.id,
    rank: plan.rank,
    currency: plan.currency,
    prices: { ...plan.prices },
    yearlyDiscountPercent: plan.yearlyDiscountPercent,
    highlighted: plan.highlighted,
    entitlements: { ...plan.entitlements },
  }))
}

function calculateNextPeriodEnd({
  now = new Date(),
  currentSubscription = null,
  nextTier,
  billingCycle,
  durationDaysOverride = null,
}) {
  if (nextTier === 'free' || billingCycle === 'lifetime') {
    return null
  }

  const baseDays =
    Number.isInteger(durationDaysOverride) && durationDaysOverride > 0
      ? durationDaysOverride
      : BILLING_DURATION_DAYS[billingCycle] || BILLING_DURATION_DAYS.monthly

  const nowDate = now instanceof Date ? now : new Date(now)
  let anchorMs = nowDate.getTime()

  if (
    currentSubscription &&
    currentSubscription.status === 'active' &&
    currentSubscription.plan_tier === nextTier &&
    currentSubscription.current_period_end
  ) {
    const existingEndMs = new Date(currentSubscription.current_period_end).getTime()
    if (!Number.isNaN(existingEndMs) && existingEndMs > anchorMs) {
      anchorMs = existingEndMs
    }
  }

  return new Date(anchorMs + baseDays * 24 * 60 * 60 * 1000)
}

function buildUpgradeRequiredPayload({
  feature,
  requiredTier = 'plus',
  currentTier = 'free',
  limit = null,
  message,
}) {
  const tierLabel = requiredTier === 'pro' ? 'Pro' : 'Plus'
  return {
    code: 'PLAN_UPGRADE_REQUIRED',
    feature,
    requiredTier,
    currentTier,
    limit,
    message:
      message ||
      `Tính năng này yêu cầu nâng cấp lên gói ${tierLabel} để tiếp tục sử dụng!`,
  }
}

module.exports = {
  ADMIN_BILLING_CYCLES,
  ALLOWED_PLAN_TIERS,
  BILLING_DURATION_DAYS,
  CHECKOUT_BILLING_CYCLES,
  CURRENCY,
  PAID_PLAN_TIERS,
  PLAN_BY_ID,
  PLAN_RANK,
  PLAN_TIERS,
  SUBSCRIPTION_PLANS,
  buildUpgradeRequiredPayload,
  calculateNextPeriodEnd,
  getEntitlements,
  getPlanDefinition,
  getPlanPrice,
  getPublicPlansCatalog,
  isPrivilegedPlanBypassRole,
  normalizePlanTier,
  resolveEffectiveTier,
}
