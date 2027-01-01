import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateCouponForm, type CouponFormValues } from '../src/utils/couponValidation.ts'

const baseForm = (overrides?: Partial<CouponFormValues>): CouponFormValues => ({
  code: 'WELCOME20',
  descriptionVi: 'Ưu đãi chào mừng',
  descriptionEn: 'Welcome offer',
  discountType: 'percent',
  discountValue: '20',
  maxDiscountAmount: '',
  minOrderAmount: '0',
  targetPlans: ['plus', 'pro'],
  targetCycles: ['monthly', 'yearly'],
  stackable: false,
  maxUses: '',
  perUserLimit: '1',
  startsAt: '',
  endsAt: '',
  isActive: true,
  ...overrides,
})

test('validateCouponForm blocks submit when code is empty or duplicate', () => {
  const empty = validateCouponForm(baseForm({ code: '' }))
  assert.equal(empty.errors.code, 'codeRequired')
  assert.equal(empty.canSave, false)

  const short = validateCouponForm(baseForm({ code: 'AB' }))
  assert.equal(short.errors.code, 'codeInvalid')
  assert.equal(short.canSave, false)

  const dup = validateCouponForm(baseForm({ code: 'welcome20' }), {
    existingCodes: ['WELCOME20'],
  })
  assert.equal(dup.errors.code, 'codeDuplicate')
  assert.equal(dup.canSave, false)
})

test('validateCouponForm enforces discount ranges and optional bounds', () => {
  assert.equal(validateCouponForm(baseForm({ discountValue: '101' })).errors.discountValue, 'percentRange')
  assert.equal(
    validateCouponForm(baseForm({ discountType: 'fixed', discountValue: '500' })).errors.discountValue,
    'fixedRange',
  )
  assert.equal(
    validateCouponForm(baseForm({ maxDiscountAmount: '0' })).errors.maxDiscountAmount,
    'maxDiscountInvalid',
  )
  assert.equal(
    validateCouponForm(baseForm({ minOrderAmount: '-10' })).errors.minOrderAmount,
    'minOrderInvalid',
  )
})

test('validateCouponForm checks scope, usage limits, and date order', () => {
  assert.equal(validateCouponForm(baseForm({ targetPlans: [] })).errors.targetPlans, 'targetPlansRequired')
  assert.equal(validateCouponForm(baseForm({ targetCycles: [] })).errors.targetCycles, 'targetCyclesRequired')
  assert.equal(
    validateCouponForm(baseForm({ maxUses: '2', perUserLimit: '5' })).errors.perUserLimit,
    'perUserExceedsMax',
  )
  assert.equal(
    validateCouponForm(
      baseForm({ startsAt: '2027-02-10T10:00', endsAt: '2027-02-09T10:00' }),
    ).errors.endsAt,
    'endAfterStart',
  )
})

test('validateCouponForm enables save only when valid (and dirty in edit mode)', () => {
  const validCreate = validateCouponForm(baseForm())
  assert.equal(validCreate.canSave, true)

  const init = baseForm()
  assert.equal(validateCouponForm(init, { initialForm: init, isEditing: true }).canSave, false)
  assert.equal(
    validateCouponForm({ ...init, discountValue: '25' }, { initialForm: init, isEditing: true }).canSave,
    true,
  )
})
