const {
  buildPlanPromotionsMap,
  normalizePromotionRow,
} = require('./subscriptionPromotions')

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

const DEFAULT_SUBSCRIPTION_PLANS = Object.freeze([
  Object.freeze({
    id: 'free',
    rank: 0,
    currency: CURRENCY,
    names: Object.freeze({ vi: null, en: null }),
    descriptions: Object.freeze({ vi: null, en: null }),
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
    names: Object.freeze({ vi: null, en: null }),
    descriptions: Object.freeze({ vi: null, en: null }),
    prices: Object.freeze({ monthly: 49000, yearly: 490000 }),
    yearlyDiscountPercent: 17,
    highlighted: true,
    entitlements: Object.freeze({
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
    }),
  }),
  Object.freeze({
    id: 'pro',
    rank: 2,
    currency: CURRENCY,
    names: Object.freeze({ vi: null, en: null }),
    descriptions: Object.freeze({ vi: null, en: null }),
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

const DEFAULT_PLAN_BY_ID = Object.freeze(
  Object.fromEntries(DEFAULT_SUBSCRIPTION_PLANS.map((plan) => [plan.id, plan])),
)

function cloneDefaultPlan(plan) {
  return {
    id: plan.id,
    rank: plan.rank,
    currency: plan.currency,
    names: { vi: plan.names.vi, en: plan.names.en },
    descriptions: { vi: plan.descriptions.vi, en: plan.descriptions.en },
    prices: { monthly: plan.prices.monthly, yearly: plan.prices.yearly },
    yearlyDiscountPercent: plan.yearlyDiscountPercent,
    highlighted: plan.highlighted,
    entitlements: { ...plan.entitlements },
    isCustomized: false,
    updatedAt: null,
  }
}

function parseJsonObject(raw) {
  if (!raw) return {}
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch {
      return {}
    }
  }
  return {}
}

function mergePlanRow(basePlan, row) {
  if (!row) return cloneDefaultPlan(basePlan)
  const rawEnt = parseJsonObject(row.entitlements_json)
  const next = cloneDefaultPlan(basePlan)
  next.names = {
    vi: typeof row.display_name_vi === 'string' && row.display_name_vi.trim() ? row.display_name_vi.trim() : null,
    en: typeof row.display_name_en === 'string' && row.display_name_en.trim() ? row.display_name_en.trim() : null,
  }
  next.descriptions = {
    vi: typeof row.description_vi === 'string' && row.description_vi.trim() ? row.description_vi.trim() : null,
    en: typeof row.description_en === 'string' && row.description_en.trim() ? row.description_en.trim() : null,
  }
  if (basePlan.id === 'free') {
    next.prices = { monthly: 0, yearly: 0 }
    next.yearlyDiscountPercent = 0
  } else {
    const monthly = Number(row.price_monthly)
    const yearly = Number(row.price_yearly)
    if (Number.isFinite(monthly) && monthly >= 0) next.prices.monthly = Math.round(monthly)
    if (Number.isFinite(yearly) && yearly >= 0) next.prices.yearly = Math.round(yearly)
    const discount = Number(row.yearly_discount_percent)
    if (Number.isFinite(discount) && discount >= 0 && discount <= 90) {
      next.yearlyDiscountPercent = Math.round(discount)
    }
  }
  next.highlighted = Boolean(row.highlighted)
  const mergedEnt = { ...basePlan.entitlements }
  if (rawEnt.maxPinnedConversations === null || (Number.isInteger(rawEnt.maxPinnedConversations) && rawEnt.maxPinnedConversations >= 0)) {
    mergedEnt.maxPinnedConversations = rawEnt.maxPinnedConversations
  }
  for (const key of [
    'maxAttachmentSizeMB',
    'maxPostMedia',
    'maxPostLength',
    'maxGroupMembers',
    'maxFloatingBubblesDesktop',
    'maxFloatingBubblesMobile',
  ]) {
    if (Number.isInteger(rawEnt[key]) && rawEnt[key] >= 0) {
      mergedEnt[key] = rawEnt[key]
    }
  }
  if (rawEnt.maxStoryHighlights === null || (Number.isInteger(rawEnt.maxStoryHighlights) && rawEnt.maxStoryHighlights >= 0)) {
    mergedEnt.maxStoryHighlights = rawEnt.maxStoryHighlights
  }
  for (const key of ['customChatTheme', 'tierBadge', 'prioritySupport']) {
    if (typeof rawEnt[key] === 'boolean') {
      mergedEnt[key] = rawEnt[key]
    }
  }
  next.entitlements = mergedEnt
  next.isCustomized = true
  next.updatedAt = row.updated_at ? new Date(row.updated_at).toISOString() : null
  return next
}

let activePlans = DEFAULT_SUBSCRIPTION_PLANS.map(cloneDefaultPlan)
let activePlanById = Object.fromEntries(activePlans.map((plan) => [plan.id, plan]))
let activePromotions = []
const SUBSCRIPTION_PLANS = DEFAULT_SUBSCRIPTION_PLANS
const PLAN_BY_ID = DEFAULT_PLAN_BY_ID

function applyPromotionsOverrides(rows = []) {
  activePromotions = (Array.isArray(rows) ? rows : [])
    .map(normalizePromotionRow)
    .filter(Boolean)
  return getPublicPlansCatalog()
}

function resetPromotionsOverrides() {
  activePromotions = []
  return getPublicPlansCatalog()
}

function getActivePromotionsSnapshot() {
  return [...activePromotions]
}

function applyPlanOverrides(rows = []) {
  const rowMap = new Map()
  for (const row of rows || []) {
    if (row && ALLOWED_PLAN_TIERS.has(String(row.plan_tier || '').toLowerCase())) {
      rowMap.set(String(row.plan_tier).toLowerCase(), row)
    }
  }
  activePlans = DEFAULT_SUBSCRIPTION_PLANS.map((basePlan) =>
    mergePlanRow(basePlan, rowMap.get(basePlan.id)),
  )
  activePlanById = Object.fromEntries(activePlans.map((plan) => [plan.id, plan]))
  return getPublicPlansCatalog()
}

function resetPlanOverrides() {
  activePlans = DEFAULT_SUBSCRIPTION_PLANS.map(cloneDefaultPlan)
  activePlanById = Object.fromEntries(activePlans.map((plan) => [plan.id, plan]))
  return getPublicPlansCatalog()
}

function normalizeOptionalString(value, maxLength) {
  if (value === null || value === undefined) return null
  const trimmed = String(value).trim()
  if (!trimmed) return null
  if (trimmed.length > maxLength) {
    throw new Error(`Giá trị văn bản không được vượt quá ${maxLength} ký tự!`)
  }
  return trimmed
}

function assertBoundedInt(value, { label, min, max, allowNull = false }) {
  if (allowNull && (value === null || value === undefined || value === '')) {
    return null
  }
  const num = Number(value)
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new Error(`${label} phải là số nguyên từ ${min} đến ${max}!`)
  }
  return num
}

function validatePlanConfigUpdate(planTier, payload = {}) {
  const tier = String(planTier || '').trim().toLowerCase()
  if (!ALLOWED_PLAN_TIERS.has(tier)) {
    throw new Error('Hạng gói đăng ký không hợp lệ!')
  }
  const basePlan = getPlanDefinition(tier)
  const namesInput = payload.names && typeof payload.names === 'object' ? payload.names : {}
  const descInput = payload.descriptions && typeof payload.descriptions === 'object' ? payload.descriptions : {}
  const pricesInput = payload.prices && typeof payload.prices === 'object' ? payload.prices : {}
  const entInput = payload.entitlements && typeof payload.entitlements === 'object' ? payload.entitlements : {}

  const displayNameVi = normalizeOptionalString(
    Object.hasOwn(namesInput, 'vi') ? namesInput.vi : basePlan.names.vi,
    80,
  )
  const displayNameEn = normalizeOptionalString(
    Object.hasOwn(namesInput, 'en') ? namesInput.en : basePlan.names.en,
    80,
  )
  const descriptionVi = normalizeOptionalString(
    Object.hasOwn(descInput, 'vi') ? descInput.vi : basePlan.descriptions.vi,
    240,
  )
  const descriptionEn = normalizeOptionalString(
    Object.hasOwn(descInput, 'en') ? descInput.en : basePlan.descriptions.en,
    240,
  )

  let priceMonthly = 0
  let priceYearly = 0
  let yearlyDiscountPercent = 0

  if (tier !== 'free') {
    priceMonthly = assertBoundedInt(
      Object.hasOwn(pricesInput, 'monthly') ? pricesInput.monthly : basePlan.prices.monthly,
      { label: 'Giá tháng (VND)', min: 0, max: 100000000 },
    )
    priceYearly = assertBoundedInt(
      Object.hasOwn(pricesInput, 'yearly') ? pricesInput.yearly : basePlan.prices.yearly,
      { label: 'Giá năm (VND)', min: 0, max: 1000000000 },
    )
    if (Object.hasOwn(payload, 'yearlyDiscountPercent') && payload.yearlyDiscountPercent !== '' && payload.yearlyDiscountPercent !== null) {
      yearlyDiscountPercent = assertBoundedInt(payload.yearlyDiscountPercent, {
        label: 'Phần trăm giảm giá năm',
        min: 0,
        max: 90,
      })
    } else if (priceMonthly > 0) {
      yearlyDiscountPercent = Math.max(
        0,
        Math.min(90, Math.round((1 - priceYearly / (priceMonthly * 12)) * 100)),
      )
    }
  }

  const highlighted =
    typeof payload.highlighted === 'boolean' ? payload.highlighted : Boolean(basePlan.highlighted)

  const entitlements = {
    maxPinnedConversations: assertBoundedInt(
      Object.hasOwn(entInput, 'maxPinnedConversations')
        ? entInput.maxPinnedConversations
        : basePlan.entitlements.maxPinnedConversations,
      { label: 'Số hội thoại ghim', min: 0, max: 1000, allowNull: true },
    ),
    maxAttachmentSizeMB: assertBoundedInt(
      Object.hasOwn(entInput, 'maxAttachmentSizeMB')
        ? entInput.maxAttachmentSizeMB
        : basePlan.entitlements.maxAttachmentSizeMB,
      { label: 'Dung lượng tệp tối đa (MB)', min: 1, max: 50 },
    ),
    maxPostMedia: assertBoundedInt(
      Object.hasOwn(entInput, 'maxPostMedia')
        ? entInput.maxPostMedia
        : basePlan.entitlements.maxPostMedia,
      { label: 'Số ảnh/video mỗi bài đăng', min: 1, max: 20 },
    ),
    maxPostLength: assertBoundedInt(
      Object.hasOwn(entInput, 'maxPostLength')
        ? entInput.maxPostLength
        : basePlan.entitlements.maxPostLength,
      { label: 'Số ký tự tối đa mỗi bài', min: 100, max: 10000 },
    ),
    maxGroupMembers: assertBoundedInt(
      Object.hasOwn(entInput, 'maxGroupMembers')
        ? entInput.maxGroupMembers
        : basePlan.entitlements.maxGroupMembers,
      { label: 'Số thành viên nhóm tối đa', min: 2, max: 5000 },
    ),
    maxFloatingBubblesDesktop: assertBoundedInt(
      Object.hasOwn(entInput, 'maxFloatingBubblesDesktop')
        ? entInput.maxFloatingBubblesDesktop
        : basePlan.entitlements.maxFloatingBubblesDesktop,
      { label: 'Số bong bóng chat Desktop', min: 0, max: 10 },
    ),
    maxFloatingBubblesMobile: assertBoundedInt(
      Object.hasOwn(entInput, 'maxFloatingBubblesMobile')
        ? entInput.maxFloatingBubblesMobile
        : basePlan.entitlements.maxFloatingBubblesMobile,
      { label: 'Số bong bóng chat Mobile', min: 0, max: 10 },
    ),
    maxStoryHighlights: assertBoundedInt(
      Object.hasOwn(entInput, 'maxStoryHighlights')
        ? entInput.maxStoryHighlights
        : basePlan.entitlements.maxStoryHighlights,
      { label: 'Số Tin nổi bật (Highlights)', min: 0, max: 1000, allowNull: true },
    ),
    customChatTheme:
      typeof entInput.customChatTheme === 'boolean'
        ? entInput.customChatTheme
        : Boolean(basePlan.entitlements.customChatTheme),
    tierBadge:
      typeof entInput.tierBadge === 'boolean'
        ? entInput.tierBadge
        : Boolean(basePlan.entitlements.tierBadge),
    prioritySupport:
      typeof entInput.prioritySupport === 'boolean'
        ? entInput.prioritySupport
        : Boolean(basePlan.entitlements.prioritySupport),
  }

  return {
    planTier: tier,
    displayNameVi,
    displayNameEn,
    descriptionVi,
    descriptionEn,
    priceMonthly,
    priceYearly,
    yearlyDiscountPercent,
    highlighted,
    entitlements,
  }
}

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
  return activePlanById[normalizePlanTier(planTier)] || activePlanById.free || DEFAULT_PLAN_BY_ID.free
}

function getDefaultPlanDefinition(planTier) {
  return DEFAULT_PLAN_BY_ID[normalizePlanTier(planTier)] || DEFAULT_PLAN_BY_ID.free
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

function getPublicPlansCatalog(now = new Date()) {
  return activePlans.map((plan) => ({
    id: plan.id,
    rank: plan.rank,
    currency: plan.currency,
    names: { ...plan.names },
    descriptions: { ...plan.descriptions },
    prices: { ...plan.prices },
    yearlyDiscountPercent: plan.yearlyDiscountPercent,
    highlighted: Boolean(plan.highlighted),
    entitlements: { ...plan.entitlements },
    promotions: buildPlanPromotionsMap(plan, activePromotions, now),
    isCustomized: Boolean(plan.isCustomized),
    updatedAt: plan.updatedAt || null,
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
  DEFAULT_SUBSCRIPTION_PLANS,
  PAID_PLAN_TIERS,
  PLAN_BY_ID,
  PLAN_RANK,
  PLAN_TIERS,
  SUBSCRIPTION_PLANS,
  applyPlanOverrides,
  applyPromotionsOverrides,
  buildUpgradeRequiredPayload,
  calculateNextPeriodEnd,
  getActivePromotionsSnapshot,
  getDefaultPlanDefinition,
  getEntitlements,
  getPlanDefinition,
  getPlanPrice,
  getPublicPlansCatalog,
  isPrivilegedPlanBypassRole,
  normalizePlanTier,
  resetPlanOverrides,
  resetPromotionsOverrides,
  resolveEffectiveTier,
  validatePlanConfigUpdate,
}
