export type PlanTier = 'free' | 'plus' | 'pro'
export type BillingCycle = 'monthly' | 'yearly'
export type AdminBillingCycle = BillingCycle | 'lifetime'

export type PlanEntitlements = {
  maxPinnedConversations: number | null
  maxAttachmentSizeMB: number
  maxPostMedia: number
  maxPostLength: number
  maxGroupMembers: number
  maxFloatingBubblesDesktop: number
  maxFloatingBubblesMobile: number
  customChatTheme: boolean
  maxStoryHighlights: number | null
  tierBadge: boolean
  prioritySupport: boolean
}

export type SubscriptionPlanDefinition = {
  id: PlanTier
  rank: number
  currency: 'VND'
  prices: {
    monthly: number
    yearly: number
  }
  yearlyDiscountPercent: number
  highlighted: boolean
  entitlements: PlanEntitlements
}

export type SubscriptionUpgradeDetail = {
  feature?: string
  requiredTier?: PlanTier
  currentTier?: PlanTier
  limit?: number | null
  message?: string
}

export const PLAN_TIERS: readonly PlanTier[] = ['free', 'plus', 'pro']

export const PLAN_RANK: Record<PlanTier, number> = {
  free: 0,
  plus: 1,
  pro: 2,
}

export const SUBSCRIPTION_PLANS: readonly SubscriptionPlanDefinition[] = [
  {
    id: 'free',
    rank: 0,
    currency: 'VND',
    prices: { monthly: 0, yearly: 0 },
    yearlyDiscountPercent: 0,
    highlighted: false,
    entitlements: {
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
    },
  },
  {
    id: 'plus',
    rank: 1,
    currency: 'VND',
    prices: { monthly: 49000, yearly: 490000 },
    yearlyDiscountPercent: 17,
    highlighted: true,
    entitlements: {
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
    },
  },
  {
    id: 'pro',
    rank: 2,
    currency: 'VND',
    prices: { monthly: 99000, yearly: 990000 },
    yearlyDiscountPercent: 17,
    highlighted: false,
    entitlements: {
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
    },
  },
]

const PLAN_BY_ID: Record<PlanTier, SubscriptionPlanDefinition> = {
  free: SUBSCRIPTION_PLANS[0],
  plus: SUBSCRIPTION_PLANS[1],
  pro: SUBSCRIPTION_PLANS[2],
}

export function normalizePlanTier(value: unknown): PlanTier {
  const normalized = String(value ?? '').trim().toLowerCase()
  if (normalized === 'plus' || normalized === 'pro') {
    return normalized
  }
  return 'free'
}

export function resolveClientEffectiveTier(rawTier?: string | null, role?: string | null): PlanTier {
  if (role === 'admin' || role === 'owner') {
    return 'pro'
  }
  return normalizePlanTier(rawTier)
}

export function getClientPlanDefinition(planTier?: string | null): SubscriptionPlanDefinition {
  return PLAN_BY_ID[normalizePlanTier(planTier)]
}

export function getClientEntitlements(rawTier?: string | null, role?: string | null): PlanEntitlements {
  const effectiveTier = resolveClientEffectiveTier(rawTier, role)
  return PLAN_BY_ID[effectiveTier].entitlements
}

export function getClientPlanPrice(planTier: PlanTier, billingCycle: BillingCycle): number {
  const plan = PLAN_BY_ID[planTier] ?? PLAN_BY_ID.free
  return billingCycle === 'yearly' ? plan.prices.yearly : plan.prices.monthly
}

export function formatPlanPriceVnd(amount: number, locale?: string): string {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0
  const isEn = String(locale || '').toLowerCase().startsWith('en')
  const formatted = new Intl.NumberFormat(isEn ? 'en-US' : 'vi-VN').format(safeAmount)
  return isEn ? `${formatted} VND` : `${formatted}₫`
}

export function isTierAtLeast(currentTier: PlanTier, requiredTier: PlanTier): boolean {
  return PLAN_RANK[currentTier] >= PLAN_RANK[requiredTier]
}

export function createIdempotencyKey(prefix = 'sub'): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}_${globalThis.crypto.randomUUID()}`
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`
}
