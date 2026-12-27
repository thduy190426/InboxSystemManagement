const {
  BILLING_DURATION_DAYS,
  PLAN_RANK,
  getPlanPrice,
  normalizePlanTier,
} = require('./subscriptionPlans')
const { resolveBestPromotionForPlanCycle } = require('./subscriptionPromotions')

const MS_PER_DAY = 24 * 60 * 60 * 1000
const COUPON_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,31}$/

function parseJsonStringArray(raw, fallback = []) {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item || '').trim().toLowerCase()).filter(Boolean)
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item || '').trim().toLowerCase()).filter(Boolean)
      }
    } catch {
      return fallback
    }
  }
  return fallback
}

function normalizeCouponCode(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase()
  return code || ''
}

function calculateProrationCredit({
  currentSubscription,
  nextTier,
  now = new Date(),
  maxCredit = null,
}) {
  if (!currentSubscription) return { creditAmount: 0, remainingDays: 0 }
  const currentTier = normalizePlanTier(currentSubscription.plan_tier)
  const targetTier = normalizePlanTier(nextTier)
  if ((PLAN_RANK[targetTier] ?? 0) <= (PLAN_RANK[currentTier] ?? 0)) {
    return { creditAmount: 0, remainingDays: 0 }
  }
  if (currentSubscription.status !== 'active') {
    return { creditAmount: 0, remainingDays: 0 }
  }
  const cycle = String(currentSubscription.billing_cycle || 'monthly').toLowerCase()
  if (cycle === 'lifetime' || !currentSubscription.current_period_end) {
    return { creditAmount: 0, remainingDays: 0 }
  }
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime()
  const endMs = new Date(currentSubscription.current_period_end).getTime()
  if (!Number.isFinite(nowMs) || !Number.isFinite(endMs) || endMs <= nowMs) {
    return { creditAmount: 0, remainingDays: 0 }
  }

  const startMs = currentSubscription.current_period_start
    ? new Date(currentSubscription.current_period_start).getTime()
    : endMs - (BILLING_DURATION_DAYS[cycle] || 30) * MS_PER_DAY
  const totalPeriodMs = Math.max(
    MS_PER_DAY,
    Number.isFinite(startMs) && endMs > startMs
      ? endMs - startMs
      : (BILLING_DURATION_DAYS[cycle] || 30) * MS_PER_DAY,
  )
  const remainingMs = Math.min(totalPeriodMs, Math.max(0, endMs - nowMs))
  const currentPlanPrice = Math.max(0, Math.round(Number(getPlanPrice(currentTier, cycle) || 0)))
  // Exact integer floor math to avoid floating point drift on VND totals.
  const rawCredit = Number((BigInt(currentPlanPrice) * BigInt(Math.floor(remainingMs))) / BigInt(Math.floor(totalPeriodMs)))
  const cappedCredit =
    maxCredit !== null && Number.isFinite(Number(maxCredit))
      ? Math.min(rawCredit, Math.max(0, Math.round(Number(maxCredit))))
      : rawCredit
  const remainingDays = Math.ceil(remainingMs / MS_PER_DAY)

  return {
    creditAmount: Math.max(0, Math.floor(cappedCredit)),
    remainingDays,
  }
}

function toCouponDto(row, now = new Date()) {
  if (!row) return null
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime()
  const startsMs = row.starts_at ? new Date(row.starts_at).getTime() : null
  const endsMs = row.ends_at ? new Date(row.ends_at).getTime() : null
  const maxUses = row.max_uses === null || row.max_uses === undefined ? null : Number(row.max_uses)
  const usesCount = Number(row.uses_count || 0)
  let runtimeStatus = 'active'
  if (!row.is_active) runtimeStatus = 'disabled'
  else if (endsMs && nowMs > endsMs) runtimeStatus = 'expired'
  else if (startsMs && nowMs < startsMs) runtimeStatus = 'scheduled'
  else if (maxUses !== null && usesCount >= maxUses) runtimeStatus = 'exhausted'

  return {
    id: row.public_id,
    code: String(row.code || '').toUpperCase(),
    descriptionVi: row.description_vi || null,
    descriptionEn: row.description_en || null,
    discountType: row.discount_type === 'fixed' ? 'fixed' : 'percent',
    discountValue: Number(row.discount_value || 0),
    maxDiscountAmount:
      row.max_discount_amount === null || row.max_discount_amount === undefined
        ? null
        : Number(row.max_discount_amount),
    minOrderAmount: Number(row.min_order_amount || 0),
    targetPlans: parseJsonStringArray(row.target_plans_json, ['plus', 'pro']),
    targetCycles: parseJsonStringArray(row.target_cycles_json, ['monthly', 'yearly']),
    stackable: Boolean(row.stackable),
    maxUses,
    usesCount,
    perUserLimit: Number(row.per_user_limit || 1),
    startsAt: row.starts_at || null,
    endsAt: row.ends_at || null,
    isActive: Boolean(row.is_active),
    runtimeStatus,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  }
}

function validateCouponInput(payload = {}) {
  const code = normalizeCouponCode(payload.code)
  if (!COUPON_CODE_RE.test(code)) {
    return { error: 'Mã giảm giá phải gồm 3-32 ký tự chữ in hoa, số, dấu gạch ngang hoặc gạch dưới!' }
  }
  const discountType = String(payload.discountType || 'percent').trim().toLowerCase()
  if (discountType !== 'percent' && discountType !== 'fixed') {
    return { error: 'Loại giảm giá phải là percent hoặc fixed!' }
  }
  const discountValue = Math.round(Number(payload.discountValue))
  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    return { error: 'Giá trị giảm giá phải lớn hơn 0!' }
  }
  if (discountType === 'percent' && discountValue > 100) {
    return { error: 'Giảm giá phần trăm không được vượt quá 100%!' }
  }
  const maxDiscountAmount =
    payload.maxDiscountAmount === null || payload.maxDiscountAmount === undefined || payload.maxDiscountAmount === ''
      ? null
      : Math.round(Number(payload.maxDiscountAmount))
  if (maxDiscountAmount !== null && (!Number.isFinite(maxDiscountAmount) || maxDiscountAmount <= 0)) {
    return { error: 'Mức giảm tối đa phải lớn hơn 0!' }
  }
  const minOrderAmount = Math.max(0, Math.round(Number(payload.minOrderAmount || 0)))
  const targetPlans = parseJsonStringArray(payload.targetPlans, ['plus', 'pro']).filter(
    (p) => p === 'plus' || p === 'pro',
  )
  const targetCycles = parseJsonStringArray(payload.targetCycles, ['monthly', 'yearly']).filter(
    (c) => c === 'monthly' || c === 'yearly',
  )
  if (targetPlans.length === 0) {
    return { error: 'Vui lòng chọn ít nhất 1 gói áp dụng (Plus hoặc Pro)!' }
  }
  if (targetCycles.length === 0) {
    return { error: 'Vui lòng chọn ít nhất 1 chu kỳ áp dụng (Tháng hoặc Năm)!' }
  }
  const maxUses =
    payload.maxUses === null || payload.maxUses === undefined || payload.maxUses === ''
      ? null
      : Math.round(Number(payload.maxUses))
  if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) {
    return { error: 'Tổng lượt sử dụng tối đa phải là số nguyên >= 1!' }
  }
  const perUserLimit = Math.max(1, Math.min(100, Math.round(Number(payload.perUserLimit || 1))))
  const startsAt = payload.startsAt ? new Date(payload.startsAt) : null
  const endsAt = payload.endsAt ? new Date(payload.endsAt) : null
  if (startsAt && Number.isNaN(startsAt.getTime())) {
    return { error: 'Thời gian bắt đầu không hợp lệ!' }
  }
  if (endsAt && Number.isNaN(endsAt.getTime())) {
    return { error: 'Thời gian kết thúc không hợp lệ!' }
  }
  if (startsAt && endsAt && endsAt.getTime() <= startsAt.getTime()) {
    return { error: 'Thời gian kết thúc phải sau thời gian bắt đầu!' }
  }

  return {
    value: {
      code,
      descriptionVi: typeof payload.descriptionVi === 'string' ? payload.descriptionVi.trim().slice(0, 200) || null : null,
      descriptionEn: typeof payload.descriptionEn === 'string' ? payload.descriptionEn.trim().slice(0, 200) || null : null,
      discountType,
      discountValue,
      maxDiscountAmount,
      minOrderAmount,
      targetPlans: [...new Set(targetPlans)],
      targetCycles: [...new Set(targetCycles)],
      stackable: Boolean(payload.stackable),
      maxUses,
      perUserLimit,
      startsAt,
      endsAt,
      isActive: payload.isActive === undefined ? true : Boolean(payload.isActive),
    },
  }
}

function evaluateCoupon({
  coupon,
  userUsageCount = 0,
  planTier,
  billingCycle,
  amountBeforeCoupon,
  hasAutoPromotion = false,
  now = new Date(),
}) {
  if (!coupon) {
    return { valid: false, code: 'COUPON_NOT_FOUND', message: 'Mã giảm giá không tồn tại!' }
  }
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime()
  if (!coupon.is_active) {
    return { valid: false, code: 'COUPON_DISABLED', message: 'Mã giảm giá hiện đã bị tạm ngưng!' }
  }
  if (coupon.starts_at && nowMs < new Date(coupon.starts_at).getTime()) {
    return { valid: false, code: 'COUPON_NOT_STARTED', message: 'Mã giảm giá chưa đến thời gian áp dụng!' }
  }
  if (coupon.ends_at && nowMs > new Date(coupon.ends_at).getTime()) {
    return { valid: false, code: 'COUPON_EXPIRED', message: 'Mã giảm giá đã hết hạn!' }
  }
  if (coupon.max_uses !== null && coupon.max_uses !== undefined && Number(coupon.uses_count || 0) >= Number(coupon.max_uses)) {
    return { valid: false, code: 'COUPON_EXHAUSTED', message: 'Mã giảm giá đã hết lượt sử dụng!' }
  }
  const perUserLimit = Math.max(1, Number(coupon.per_user_limit || 1))
  if (Number(userUsageCount || 0) >= perUserLimit) {
    return { valid: false, code: 'COUPON_USER_LIMIT_REACHED', message: 'Bạn đã dùng hết số lượt cho phép của mã giảm giá này!' }
  }
  const targetPlans = parseJsonStringArray(coupon.target_plans_json, ['plus', 'pro'])
  if (!targetPlans.includes(String(planTier || '').toLowerCase())) {
    return { valid: false, code: 'COUPON_PLAN_MISMATCH', message: 'Mã giảm giá không áp dụng cho gói đăng ký này!' }
  }
  const targetCycles = parseJsonStringArray(coupon.target_cycles_json, ['monthly', 'yearly'])
  if (!targetCycles.includes(String(billingCycle || '').toLowerCase())) {
    return { valid: false, code: 'COUPON_CYCLE_MISMATCH', message: 'Mã giảm giá không áp dụng cho chu kỳ thanh toán này!' }
  }
  const minOrderAmount = Math.max(0, Math.round(Number(coupon.min_order_amount || 0)))
  const baseCheckAmount = Math.max(0, Math.round(Number(amountBeforeCoupon || 0)))
  if (baseCheckAmount < minOrderAmount) {
    return {
      valid: false,
      code: 'COUPON_MIN_ORDER_NOT_MET',
      message: `Đơn hàng tối thiểu ${minOrderAmount.toLocaleString('vi-VN')}₫ để áp dụng mã này!`,
    }
  }
  if (hasAutoPromotion && !coupon.stackable) {
    return {
      valid: false,
      code: 'COUPON_NOT_STACKABLE',
      message: 'Mã này không được cộng dồn với chương trình khuyến mãi tự động hiện tại!',
    }
  }

  let discountAmount = 0
  if (coupon.discount_type === 'percent') {
    const pct = Math.max(0, Math.min(100, Math.round(Number(coupon.discount_value || 0))))
    discountAmount = Math.floor((baseCheckAmount * pct) / 100)
  } else {
    discountAmount = Math.max(0, Math.round(Number(coupon.discount_value || 0)))
  }

  if (coupon.max_discount_amount !== null && coupon.max_discount_amount !== undefined) {
    discountAmount = Math.min(discountAmount, Math.max(0, Math.round(Number(coupon.max_discount_amount))))
  }
  discountAmount = Math.min(discountAmount, baseCheckAmount)

  return {
    valid: true,
    discountAmount,
    couponCode: String(coupon.code || '').toUpperCase(),
  }
}

function calculateFinalCheckoutPricing({
  planTier,
  billingCycle,
  currentSubscription = null,
  activePromotionRows = [],
  coupon = null,
  couponUserUsageCount = 0,
  now = new Date(),
}) {
  const originalAmount = Math.max(0, Math.round(Number(getPlanPrice(planTier, billingCycle) || 0)))
  const matchedPromo = resolveBestPromotionForPlanCycle(
    activePromotionRows,
    planTier,
    billingCycle,
    originalAmount,
    now,
  )
  const promoDiscount = matchedPromo ? Math.max(0, Math.round(matchedPromo.applied.discountAmount)) : 0
  const afterPromo = Math.max(0, originalAmount - promoDiscount)

  let couponDiscount = 0
  let appliedCouponCode = null
  let couponError = null
  if (coupon) {
    const evalResult = evaluateCoupon({
      coupon,
      userUsageCount: couponUserUsageCount,
      planTier,
      billingCycle,
      amountBeforeCoupon: coupon.stackable ? afterPromo : originalAmount,
      hasAutoPromotion: Boolean(matchedPromo),
      now,
    })
    if (!evalResult.valid) {
      couponError = evalResult
    } else {
      couponDiscount = evalResult.discountAmount
      appliedCouponCode = evalResult.couponCode
    }
  }

  const totalDiscount = Math.min(originalAmount, promoDiscount + couponDiscount)
  const afterDiscounts = Math.max(0, originalAmount - totalDiscount)
  const proration = calculateProrationCredit({
    currentSubscription,
    nextTier: planTier,
    now,
    maxCredit: afterDiscounts,
  })
  const finalAmount = Math.max(0, afterDiscounts - proration.creditAmount)

  return {
    originalAmount,
    promotion: matchedPromo ? matchedPromo.promotion : null,
    promotionName: matchedPromo ? matchedPromo.applied.nameVi : null,
    promotionDiscount: promoDiscount,
    couponDiscount,
    couponCode: appliedCouponCode,
    couponError,
    totalDiscount,
    prorationCredit: proration.creditAmount,
    prorationRemainingDays: proration.remainingDays,
    finalAmount,
  }
}

module.exports = {
  COUPON_CODE_RE,
  calculateFinalCheckoutPricing,
  calculateProrationCredit,
  evaluateCoupon,
  normalizeCouponCode,
  toCouponDto,
  validateCouponInput,
}
