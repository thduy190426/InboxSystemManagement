const PROMOTION_DISCOUNT_TYPES = Object.freeze(['percent', 'fixed'])
const PROMOTION_TARGET_PLANS = Object.freeze(['plus', 'pro'])
const PROMOTION_TARGET_CYCLES = Object.freeze(['monthly', 'yearly'])

const DISCOUNT_TYPE_SET = new Set(PROMOTION_DISCOUNT_TYPES)
const TARGET_PLAN_SET = new Set(PROMOTION_TARGET_PLANS)
const TARGET_CYCLE_SET = new Set(PROMOTION_TARGET_CYCLES)

function parseJsonArray(raw, allowedSet) {
  let list = []
  if (Array.isArray(raw)) {
    list = raw
  } else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) list = parsed
    } catch {
      list = []
    }
  }
  const seen = new Set()
  const result = []
  for (const item of list) {
    const normalized = String(item || '').trim().toLowerCase()
    if (allowedSet.has(normalized) && !seen.has(normalized)) {
      seen.add(normalized)
      result.push(normalized)
    }
  }
  return result
}

function toValidDate(value) {
  if (!value) return null
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function toIsoOrNull(value) {
  const date = toValidDate(value)
  return date ? date.toISOString() : null
}

function normalizePromotionRow(row) {
  if (!row) return null
  const discountType = DISCOUNT_TYPE_SET.has(String(row.discount_type || '').toLowerCase())
    ? String(row.discount_type).toLowerCase()
    : 'percent'
  const rawValue = Number(row.discount_value)
  const discountValue = Number.isFinite(rawValue) && rawValue > 0 ? Math.round(rawValue) : 0
  return {
    internalId: Number(row.id || 0),
    publicId: String(row.public_id || row.id || ''),
    nameVi: typeof row.name_vi === 'string' ? row.name_vi.trim() : '',
    nameEn: typeof row.name_en === 'string' && row.name_en.trim() ? row.name_en.trim() : null,
    occasion: typeof row.occasion === 'string' && row.occasion.trim() ? row.occasion.trim() : null,
    discountType,
    discountValue,
    targetPlans: parseJsonArray(row.target_plans_json ?? row.targetPlans, TARGET_PLAN_SET),
    targetCycles: parseJsonArray(row.target_cycles_json ?? row.targetCycles, TARGET_CYCLE_SET),
    startsAt: toValidDate(row.starts_at ?? row.startsAt),
    endsAt: toValidDate(row.ends_at ?? row.endsAt),
    isActive: Boolean(row.is_active ?? row.isActive),
    createdAt: toValidDate(row.created_at ?? row.createdAt),
    updatedAt: toValidDate(row.updated_at ?? row.updatedAt),
  }
}

function getPromotionStatus(promo, now = new Date()) {
  if (!promo) return 'disabled'
  const active = Boolean(promo.isActive ?? promo.is_active)
  if (!active) return 'disabled'
  const nowDate = toValidDate(now) || new Date()
  const startsAt = toValidDate(promo.startsAt ?? promo.starts_at)
  const endsAt = toValidDate(promo.endsAt ?? promo.ends_at)
  if (!startsAt || !endsAt) return 'disabled'
  const nowMs = nowDate.getTime()
  if (nowMs < startsAt.getTime()) return 'scheduled'
  if (nowMs > endsAt.getTime()) return 'expired'
  return 'active'
}

function toPromotionDto(row, now = new Date()) {
  const normalized = row && typeof row.publicId === 'string' ? row : normalizePromotionRow(row)
  if (!normalized) return null
  return {
    id: normalized.publicId,
    nameVi: normalized.nameVi,
    nameEn: normalized.nameEn,
    occasion: normalized.occasion,
    discountType: normalized.discountType,
    discountValue: normalized.discountValue,
    targetPlans: [...normalized.targetPlans],
    targetCycles: [...normalized.targetCycles],
    startsAt: toIsoOrNull(normalized.startsAt),
    endsAt: toIsoOrNull(normalized.endsAt),
    isActive: Boolean(normalized.isActive),
    status: getPromotionStatus(normalized, now),
    createdAt: toIsoOrNull(normalized.createdAt),
    updatedAt: toIsoOrNull(normalized.updatedAt),
  }
}

function normalizeOptionalText(value, maxLength, label) {
  if (value === null || value === undefined) return null
  const trimmed = String(value).trim()
  if (!trimmed) return null
  if (trimmed.length > maxLength) {
    throw new Error(`${label} không được vượt quá ${maxLength} ký tự!`)
  }
  return trimmed
}

function validatePromotionInput(payload = {}) {
  const nameVi = String(payload.nameVi ?? payload.name_vi ?? '').trim()
  if (!nameVi) {
    throw new Error('Vui lòng nhập tên chương trình khuyến mãi (Tiếng Việt)!')
  }
  if (nameVi.length > 120) {
    throw new Error('Tên chương trình khuyến mãi (Tiếng Việt) không được vượt quá 120 ký tự!')
  }
  const nameEn = normalizeOptionalText(
    payload.nameEn ?? payload.name_en,
    120,
    'Tên chương trình khuyến mãi (English)',
  )
  const occasion = normalizeOptionalText(payload.occasion, 80, 'Tên dịp lễ / sự kiện')

  const discountType = String(payload.discountType ?? payload.discount_type ?? 'percent')
    .trim()
    .toLowerCase()
  if (!DISCOUNT_TYPE_SET.has(discountType)) {
    throw new Error('Loại giảm giá phải là phần trăm (percent) hoặc số tiền cố định (fixed)!')
  }

  const rawDiscountValue = Number(payload.discountValue ?? payload.discount_value)
  if (!Number.isInteger(rawDiscountValue)) {
    throw new Error('Giá trị giảm giá phải là số nguyên!')
  }
  if (discountType === 'percent' && (rawDiscountValue < 1 || rawDiscountValue > 90)) {
    throw new Error('Phần trăm giảm giá phải từ 1% đến 90%!')
  }
  if (discountType === 'fixed' && (rawDiscountValue < 1000 || rawDiscountValue > 100000000)) {
    throw new Error('Mức giảm cố định phải từ 1.000₫ đến 100.000.000₫!')
  }

  const targetPlans = parseJsonArray(payload.targetPlans ?? payload.target_plans, TARGET_PLAN_SET)
  if (targetPlans.length === 0) {
    throw new Error('Vui lòng chọn ít nhất 1 gói áp dụng (Plus hoặc Pro)!')
  }

  const targetCycles = parseJsonArray(payload.targetCycles ?? payload.target_cycles, TARGET_CYCLE_SET)
  if (targetCycles.length === 0) {
    throw new Error('Vui lòng chọn ít nhất 1 chu kỳ áp dụng (Hàng tháng hoặc Hàng năm)!')
  }

  const startsAt = toValidDate(payload.startsAt ?? payload.starts_at)
  const endsAt = toValidDate(payload.endsAt ?? payload.ends_at)
  if (!startsAt || !endsAt) {
    throw new Error('Vui lòng chọn thời gian bắt đầu và kết thúc hợp lệ!')
  }
  if (endsAt.getTime() <= startsAt.getTime()) {
    throw new Error('Thời gian kết thúc phải sau thời gian bắt đầu!')
  }

  const isActive =
    typeof payload.isActive === 'boolean'
      ? payload.isActive
      : typeof payload.is_active === 'boolean'
        ? payload.is_active
        : true

  return {
    nameVi,
    nameEn,
    occasion,
    discountType,
    discountValue: rawDiscountValue,
    targetPlans,
    targetCycles,
    startsAt,
    endsAt,
    isActive,
  }
}

function computeDiscountForPrice(basePrice, promo) {
  const originalAmount = Number.isFinite(Number(basePrice)) ? Math.max(0, Math.round(Number(basePrice))) : 0
  if (originalAmount <= 0 || !promo) {
    return {
      originalAmount,
      discountAmount: 0,
      finalAmount: originalAmount,
      discountPercent: 0,
    }
  }
  const discountType = promo.discountType ?? promo.discount_type
  const discountValue = Number(promo.discountValue ?? promo.discount_value ?? 0)
  let rawDiscount = 0
  if (discountType === 'percent') {
    const pct = Math.max(0, Math.min(90, Math.round(discountValue)))
    rawDiscount = Math.round((originalAmount * pct) / 100)
  } else if (discountType === 'fixed') {
    rawDiscount = Math.max(0, Math.round(discountValue))
  }
  const discountAmount = Math.min(originalAmount, rawDiscount)
  const finalAmount = Math.max(0, originalAmount - discountAmount)
  const discountPercent =
    originalAmount > 0 ? Math.min(100, Math.round((discountAmount / originalAmount) * 100)) : 0
  return {
    originalAmount,
    discountAmount,
    finalAmount,
    discountPercent,
  }
}

function resolveBestPromotionForPlanCycle(promotions, planTier, billingCycle, basePrice, now = new Date()) {
  const tier = String(planTier || '').trim().toLowerCase()
  const cycle = String(billingCycle || '').trim().toLowerCase()
  const originalAmount = Number.isFinite(Number(basePrice)) ? Math.max(0, Math.round(Number(basePrice))) : 0

  if (!TARGET_PLAN_SET.has(tier) || !TARGET_CYCLE_SET.has(cycle) || originalAmount <= 0) {
    return null
  }
  if (!Array.isArray(promotions) || promotions.length === 0) {
    return null
  }

  const nowDate = toValidDate(now) || new Date()
  let best = null

  for (const rawPromo of promotions) {
    const promo = rawPromo && typeof rawPromo.publicId === 'string'
      ? rawPromo
      : normalizePromotionRow(rawPromo)
    if (!promo) continue
    if (getPromotionStatus(promo, nowDate) !== 'active') continue
    if (!promo.targetPlans.includes(tier)) continue
    if (!promo.targetCycles.includes(cycle)) continue

    const calc = computeDiscountForPrice(originalAmount, promo)
    if (calc.discountAmount <= 0) continue

    if (!best) {
      best = { promo, calc }
      continue
    }

    if (calc.discountAmount > best.calc.discountAmount) {
      best = { promo, calc }
      continue
    }

    if (calc.discountAmount === best.calc.discountAmount) {
      const currEnd = promo.endsAt ? promo.endsAt.getTime() : Number.POSITIVE_INFINITY
      const bestEnd = best.promo.endsAt ? best.promo.endsAt.getTime() : Number.POSITIVE_INFINITY
      if (currEnd < bestEnd || (currEnd === bestEnd && promo.internalId > best.promo.internalId)) {
        best = { promo, calc }
      }
    }
  }

  if (!best) return null

  return {
    promotion: best.promo,
    applied: {
      id: best.promo.publicId,
      nameVi: best.promo.nameVi,
      nameEn: best.promo.nameEn,
      occasion: best.promo.occasion,
      discountType: best.promo.discountType,
      discountValue: best.promo.discountValue,
      originalAmount: best.calc.originalAmount,
      discountAmount: best.calc.discountAmount,
      finalAmount: best.calc.finalAmount,
      discountPercent: best.calc.discountPercent,
      startsAt: toIsoOrNull(best.promo.startsAt),
      endsAt: toIsoOrNull(best.promo.endsAt),
    },
  }
}

function buildPlanPromotionsMap(plan, promotions, now = new Date()) {
  if (!plan || plan.id === 'free') {
    return { monthly: null, yearly: null }
  }
  const monthlyBest = resolveBestPromotionForPlanCycle(
    promotions,
    plan.id,
    'monthly',
    plan.prices?.monthly ?? 0,
    now,
  )
  const yearlyBest = resolveBestPromotionForPlanCycle(
    promotions,
    plan.id,
    'yearly',
    plan.prices?.yearly ?? 0,
    now,
  )
  return {
    monthly: monthlyBest ? monthlyBest.applied : null,
    yearly: yearlyBest ? yearlyBest.applied : null,
  }
}

module.exports = {
  PROMOTION_DISCOUNT_TYPES,
  PROMOTION_TARGET_CYCLES,
  PROMOTION_TARGET_PLANS,
  buildPlanPromotionsMap,
  computeDiscountForPrice,
  getPromotionStatus,
  normalizePromotionRow,
  resolveBestPromotionForPlanCycle,
  toPromotionDto,
  validatePromotionInput,
}
