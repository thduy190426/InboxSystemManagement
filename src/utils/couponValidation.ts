import type { BillingCycle, PlanTier, PromotionDiscountType } from './subscriptionPlans'

export const COUPON_CODE_RE = /^[A-Z0-9_-]{3,32}$/

export const COUPON_LIMITS = {
  codeMin: 3,
  codeMax: 32,
  descMax: 200,
  percentMin: 1,
  percentMax: 100,
  fixedMin: 1000,
  fixedMax: 100000000,
  perUserMin: 1,
  perUserMax: 100,
} as const

export type CouponFormValues = {
  code: string
  descriptionVi: string
  descriptionEn: string
  discountType: PromotionDiscountType
  discountValue: string
  maxDiscountAmount: string
  minOrderAmount: string
  targetPlans: Array<Exclude<PlanTier, 'free'>>
  targetCycles: BillingCycle[]
  stackable: boolean
  maxUses: string
  perUserLimit: string
  startsAt: string
  endsAt: string
  isActive: boolean
}

export type CouponFieldKey = keyof CouponFormValues

export type CouponFieldErrorCode =
  | 'codeRequired'
  | 'codeInvalid'
  | 'codeDuplicate'
  | 'descTooLong'
  | 'discountInvalid'
  | 'percentRange'
  | 'fixedRange'
  | 'maxDiscountInvalid'
  | 'minOrderInvalid'
  | 'targetPlansRequired'
  | 'targetCyclesRequired'
  | 'maxUsesInvalid'
  | 'perUserRange'
  | 'perUserExceedsMax'
  | 'dateInvalid'
  | 'endAfterStart'

export type CouponFieldErrors = Partial<Record<CouponFieldKey, CouponFieldErrorCode>>

export function normalizeCouponCodeInput(raw: string): string {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/\s+/g, '')
    .slice(0, COUPON_LIMITS.codeMax)
}

export function buildCouponSnapshot(form: CouponFormValues): string {
  return JSON.stringify({
    ...form,
    code: normalizeCouponCodeInput(form.code),
    descriptionVi: form.descriptionVi.trim(),
    descriptionEn: form.descriptionEn.trim(),
    discountValue: form.discountValue.trim(),
    maxDiscountAmount: form.maxDiscountAmount.trim(),
    minOrderAmount: form.minOrderAmount.trim(),
    targetPlans: [...form.targetPlans].sort(),
    targetCycles: [...form.targetCycles].sort(),
    maxUses: form.maxUses.trim(),
    perUserLimit: form.perUserLimit.trim(),
  })
}

export function validateCouponForm(
  form: CouponFormValues,
  options?: {
    existingCodes?: string[]
    initialForm?: CouponFormValues | null
    isEditing?: boolean
  },
): {
  normalizedCode: string
  errors: CouponFieldErrors
  hasErrors: boolean
  isDirty: boolean
  canSave: boolean
} {
  const normalizedCode = normalizeCouponCodeInput(form.code)
  const errors: CouponFieldErrors = {}

  if (!normalizedCode) {
    errors.code = 'codeRequired'
  } else if (!COUPON_CODE_RE.test(normalizedCode)) {
    errors.code = 'codeInvalid'
  } else if (
    Array.isArray(options?.existingCodes) &&
    options.existingCodes.some((c) => normalizeCouponCodeInput(c) === normalizedCode)
  ) {
    errors.code = 'codeDuplicate'
  }

  if (form.descriptionVi.trim().length > COUPON_LIMITS.descMax) {
    errors.descriptionVi = 'descTooLong'
  }
  if (form.descriptionEn.trim().length > COUPON_LIMITS.descMax) {
    errors.descriptionEn = 'descTooLong'
  }

  const rawDiscount = form.discountValue.trim()
  if (!/^\d+$/.test(rawDiscount)) {
    errors.discountValue = 'discountInvalid'
  } else {
    const val = Number(rawDiscount)
    if (form.discountType === 'percent' && (val < COUPON_LIMITS.percentMin || val > COUPON_LIMITS.percentMax)) {
      errors.discountValue = 'percentRange'
    } else if (form.discountType === 'fixed' && (val < COUPON_LIMITS.fixedMin || val > COUPON_LIMITS.fixedMax)) {
      errors.discountValue = 'fixedRange'
    }
  }

  const rawMaxDiscount = form.maxDiscountAmount.trim()
  if (rawMaxDiscount) {
    if (!/^\d+$/.test(rawMaxDiscount) || Number(rawMaxDiscount) <= 0 || Number(rawMaxDiscount) > COUPON_LIMITS.fixedMax) {
      errors.maxDiscountAmount = 'maxDiscountInvalid'
    }
  }

  const rawMinOrder = form.minOrderAmount.trim()
  if (rawMinOrder) {
    if (!/^\d+$/.test(rawMinOrder) || Number(rawMinOrder) > COUPON_LIMITS.fixedMax) {
      errors.minOrderAmount = 'minOrderInvalid'
    }
  }

  if (form.targetPlans.length === 0) {
    errors.targetPlans = 'targetPlansRequired'
  }
  if (form.targetCycles.length === 0) {
    errors.targetCycles = 'targetCyclesRequired'
  }

  const rawMaxUses = form.maxUses.trim()
  let parsedMaxUses: number | null = null
  if (rawMaxUses) {
    if (!/^\d+$/.test(rawMaxUses) || Number(rawMaxUses) < 1) {
      errors.maxUses = 'maxUsesInvalid'
    } else {
      parsedMaxUses = Number(rawMaxUses)
    }
  }

  const rawPerUser = form.perUserLimit.trim()
  if (!/^\d+$/.test(rawPerUser)) {
    errors.perUserLimit = 'perUserRange'
  } else {
    const perUser = Number(rawPerUser)
    if (perUser < COUPON_LIMITS.perUserMin || perUser > COUPON_LIMITS.perUserMax) {
      errors.perUserLimit = 'perUserRange'
    } else if (parsedMaxUses !== null && perUser > parsedMaxUses) {
      errors.perUserLimit = 'perUserExceedsMax'
    }
  }

  const startDate = form.startsAt ? new Date(form.startsAt) : null
  const endDate = form.endsAt ? new Date(form.endsAt) : null
  if (startDate && Number.isNaN(startDate.getTime())) {
    errors.startsAt = 'dateInvalid'
  }
  if (endDate && Number.isNaN(endDate.getTime())) {
    errors.endsAt = 'dateInvalid'
  } else if (startDate && !Number.isNaN(startDate.getTime()) && endDate && endDate.getTime() <= startDate.getTime()) {
    errors.endsAt = 'endAfterStart'
  }

  const hasErrors = Object.keys(errors).length > 0
  const isDirty = options?.initialForm
    ? buildCouponSnapshot(form) !== buildCouponSnapshot(options.initialForm)
    : true
  const canSave = !hasErrors && (!options?.isEditing || isDirty)

  return {
    normalizedCode,
    errors,
    hasErrors,
    isDirty,
    canSave,
  }
}
