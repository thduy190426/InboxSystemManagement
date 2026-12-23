export type PlanTier = 'free' | 'plus' | 'pro'
export type BillingCycle = 'monthly' | 'yearly'
export type AdminBillingCycle = BillingCycle | 'lifetime'
export type PromotionDiscountType = 'percent' | 'fixed'
export type PromotionStatus = 'active' | 'scheduled' | 'expired' | 'disabled'

export type AppliedPlanPromotion = {
  id: string
  nameVi: string
  nameEn: string | null
  occasion: string | null
  discountType: PromotionDiscountType
  discountValue: number
  originalAmount: number
  discountAmount: number
  finalAmount: number
  discountPercent: number
  startsAt: string | null
  endsAt: string | null
}

export type SubscriptionPromotion = {
  id: string
  nameVi: string
  nameEn: string | null
  occasion: string | null
  discountType: PromotionDiscountType
  discountValue: number
  targetPlans: Array<Exclude<PlanTier, 'free'>>
  targetCycles: BillingCycle[]
  startsAt: string | null
  endsAt: string | null
  isActive: boolean
  status: PromotionStatus
  createdAt: string | null
  updatedAt: string | null
}

export type PromotionOccasionPreset = {
  id: string
  occasion: string
  nameVi: string
  nameEn: string
  suggestedPercent: number
}

export const PROMOTION_OCCASION_PRESETS: readonly PromotionOccasionPreset[] = [
  { id: 'tet', occasion: 'Tết Nguyên Đán', nameVi: 'Ưu đãi Tết Nguyên Đán', nameEn: 'Lunar New Year Sale', suggestedPercent: 25 },
  { id: 'valentine', occasion: 'Valentine 14/2', nameVi: 'Ưu đãi Valentine', nameEn: "Valentine's Day Special", suggestedPercent: 14 },
  { id: 'womens_day', occasion: 'Quốc tế Phụ nữ 8/3', nameVi: 'Ưu đãi mừng 8/3', nameEn: "Women's Day Offer", suggestedPercent: 20 },
  { id: 'reunification', occasion: 'Lễ 30/4 - 1/5', nameVi: 'Siêu ưu đãi Đại lễ 30/4', nameEn: 'Holiday Break Promo', suggestedPercent: 20 },
  { id: 'national_day', occasion: 'Quốc khánh 2/9', nameVi: 'Ưu đãi Quốc khánh 2/9', nameEn: 'National Day Sale', suggestedPercent: 20 },
  { id: 'black_friday', occasion: 'Black Friday', nameVi: 'Black Friday Siêu Giảm Giá', nameEn: 'Black Friday Mega Sale', suggestedPercent: 40 },
  { id: 'christmas', occasion: 'Giáng sinh', nameVi: 'Quà tặng Giáng sinh', nameEn: 'Christmas Special', suggestedPercent: 25 },
  { id: 'new_year', occasion: 'Năm mới', nameVi: 'Chào Năm Mới', nameEn: 'New Year Welcome Deal', suggestedPercent: 20 },
]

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
  names?: {
    vi: string | null
    en: string | null
  }
  descriptions?: {
    vi: string | null
    en: string | null
  }
  prices: {
    monthly: number
    yearly: number
  }
  yearlyDiscountPercent: number
  highlighted: boolean
  entitlements: PlanEntitlements
  promotions?: {
    monthly: AppliedPlanPromotion | null
    yearly: AppliedPlanPromotion | null
  }
  isCustomized?: boolean
  updatedAt?: string | null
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

export const DEFAULT_PLAN_LABELS: Record<
  PlanTier,
  {
    name: { vi: string; en: string }
    description: { vi: string; en: string }
  }
> = {
  free: {
    name: { vi: 'Thường (Free)', en: 'Free' },
    description: {
      vi: 'Trải nghiệm nhắn tin cơ bản, miễn phí trọn đời.',
      en: 'Essential messaging features, free forever.',
    },
  },
  plus: {
    name: { vi: 'Plus', en: 'Plus' },
    description: {
      vi: 'Mở rộng giới hạn tệp, bài đăng, nhóm và huy hiệu thành viên.',
      en: 'Higher limits for uploads, posts, groups, and a member badge.',
    },
  },
  pro: {
    name: { vi: 'Pro', en: 'Pro' },
    description: {
      vi: 'Toàn quyền tùy biến, hạn mức tối đa và hỗ trợ ưu tiên.',
      en: 'Full customization, highest limits, and priority support.',
    },
  },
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
      maxPinnedConversations: 3,
      maxAttachmentSizeMB: 15,
      maxPostMedia: 4,
      maxPostLength: 1000,
      maxGroupMembers: 25,
      maxFloatingBubblesDesktop: 2,
      maxFloatingBubblesMobile: 0,
      customChatTheme: false,
      maxStoryHighlights: 3,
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

export function getPlanPriceFromCatalog(
  plan: SubscriptionPlanDefinition | undefined | null,
  billingCycle: BillingCycle,
): number {
  if (!plan) return 0
  return billingCycle === 'yearly' ? plan.prices.yearly : plan.prices.monthly
}

export function getActivePlanPromotion(
  plan: SubscriptionPlanDefinition | undefined | null,
  billingCycle: BillingCycle,
): AppliedPlanPromotion | null {
  if (!plan || plan.id === 'free') return null
  const promo = plan.promotions?.[billingCycle] ?? null
  if (!promo || promo.discountAmount <= 0) return null
  return promo
}

export function getEffectivePlanPrice(
  plan: SubscriptionPlanDefinition | undefined | null,
  billingCycle: BillingCycle,
): number {
  const promo = getActivePlanPromotion(plan, billingCycle)
  if (promo) return promo.finalAmount
  return getPlanPriceFromCatalog(plan, billingCycle)
}

export function getLocalizedPromotionName(
  promo: Pick<AppliedPlanPromotion, 'nameVi' | 'nameEn'> | Pick<SubscriptionPromotion, 'nameVi' | 'nameEn'>,
  language?: string,
): string {
  const isEn = String(language || '').toLowerCase().startsWith('en')
  if (isEn && promo.nameEn?.trim()) return promo.nameEn.trim()
  return promo.nameVi?.trim() || promo.nameEn?.trim() || ''
}

export function formatPromotionDiscountLabel(
  promo: Pick<SubscriptionPromotion, 'discountType' | 'discountValue'>,
  locale?: string,
): string {
  if (promo.discountType === 'fixed') {
    return `-${formatPlanPriceVnd(promo.discountValue, locale)}`
  }
  return `-${Math.round(promo.discountValue)}%`
}

export function computePromoDiscountPreview(
  basePrice: number,
  discountType: PromotionDiscountType,
  discountValue: number,
): { originalAmount: number; discountAmount: number; finalAmount: number; discountPercent: number } {
  const originalAmount = Number.isFinite(basePrice) ? Math.max(0, Math.round(basePrice)) : 0
  if (originalAmount <= 0 || !Number.isFinite(discountValue) || discountValue <= 0) {
    return { originalAmount, discountAmount: 0, finalAmount: originalAmount, discountPercent: 0 }
  }
  const rawDiscount =
    discountType === 'percent'
      ? Math.round((originalAmount * Math.min(90, Math.round(discountValue))) / 100)
      : Math.round(discountValue)
  const discountAmount = Math.min(originalAmount, Math.max(0, rawDiscount))
  const finalAmount = Math.max(0, originalAmount - discountAmount)
  const discountPercent =
    originalAmount > 0 ? Math.min(100, Math.round((discountAmount / originalAmount) * 100)) : 0
  return { originalAmount, discountAmount, finalAmount, discountPercent }
}

export function getLocalizedPlanName(
  plan: Pick<SubscriptionPlanDefinition, 'id' | 'names'>,
  t: (key: string, options?: Record<string, unknown>) => string,
  language?: string,
): string {
  const isEn = String(language || '').toLowerCase().startsWith('en')
  const custom = isEn ? plan.names?.en || plan.names?.vi : plan.names?.vi || plan.names?.en
  if (custom && custom.trim()) return custom.trim()
  return t(`subscription.tiers.${plan.id}.name`, { defaultValue: plan.id.toUpperCase() })
}

export function getLocalizedPlanDescription(
  plan: Pick<SubscriptionPlanDefinition, 'id' | 'descriptions'>,
  language?: string,
): string {
  const isEn = String(language || '').toLowerCase().startsWith('en')
  const custom = isEn
    ? plan.descriptions?.en || plan.descriptions?.vi
    : plan.descriptions?.vi || plan.descriptions?.en
  if (custom && custom.trim()) return custom.trim()
  const defaults = DEFAULT_PLAN_LABELS[plan.id]
  return defaults ? (isEn ? defaults.description.en : defaults.description.vi) : ''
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
