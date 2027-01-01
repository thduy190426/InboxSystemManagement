import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateVatBillingProfile } from '../src/utils/vatBillingValidation.ts'

describe('VAT billing profile validation', () => {
  it('stays disabled (not dirty) when draft matches saved profile', () => {
    const saved = {
      companyName: 'Cong ty TNHH ABC',
      taxId: '0101234567',
      billingAddress: 'Quan 1, TP. Ho Chi Minh',
      billingEmail: 'finance@abc.vn',
    }
    const res = validateVatBillingProfile({ ...saved, companyName: '  Cong ty TNHH ABC  ' }, saved)
    assert.equal(res.isDirty, false)
    assert.equal(res.isValid, true)
    assert.equal(res.canSave, false)
  })

  it('requires company name when taxId or billingAddress is filled', () => {
    const res = validateVatBillingProfile(
      { companyName: '', taxId: '0101234567', billingAddress: '', billingEmail: '' },
      null,
    )
    assert.equal(res.isDirty, true)
    assert.equal(res.isValid, false)
    assert.equal(res.canSave, false)
    assert.equal(res.errors.companyName, 'companyRequired')
  })

  it('rejects invalid MST/VAT format and invalid email', () => {
    const res = validateVatBillingProfile(
      {
        companyName: 'Cong ty ABC',
        taxId: '123',
        billingAddress: 'Q1',
        billingEmail: 'bad-email',
      },
      null,
    )
    assert.equal(res.errors.taxId, 'taxIdInvalid')
    assert.equal(res.errors.billingAddress, 'addressTooShort')
    assert.equal(res.errors.billingEmail, 'emailInvalid')
    assert.equal(res.canSave, false)
  })

  it('enables save for valid VN 10/13-digit MST or clearing a saved profile', () => {
    const valid = validateVatBillingProfile(
      {
        companyName: 'Cong ty TNHH TDuyy',
        taxId: '0101234567-001',
        billingAddress: '123 Nguyen Hue, Quan 1, TP. HCM',
        billingEmail: 'billing@tduyy.vn',
      },
      null,
    )
    assert.equal(valid.isValid, true)
    assert.equal(valid.isDirty, true)
    assert.equal(valid.canSave, true)

    const cleared = validateVatBillingProfile(
      { companyName: '', taxId: '', billingAddress: '', billingEmail: '' },
      { companyName: 'Old Co', taxId: '0101234567', billingAddress: 'District 1, HCMC', billingEmail: '' },
    )
    assert.equal(cleared.isAllEmpty, true)
    assert.equal(cleared.isDirty, true)
    assert.equal(cleared.isValid, true)
    assert.equal(cleared.canSave, true)
  })
})
