export type VatBillingFormValues = {
  companyName: string
  taxId: string
  billingAddress: string
  billingEmail: string
}

export type VatBillingErrorCode =
  | 'companyRequired'
  | 'companyTooShort'
  | 'companyTooLong'
  | 'taxIdInvalid'
  | 'addressTooShort'
  | 'addressTooLong'
  | 'emailInvalid'
  | 'emailTooLong'

export type VatBillingFieldErrors = Partial<Record<keyof VatBillingFormValues, VatBillingErrorCode>>

export type VatBillingValidationResult = {
  normalized: VatBillingFormValues
  isDirty: boolean
  isValid: boolean
  canSave: boolean
  isAllEmpty: boolean
  errors: VatBillingFieldErrors
}

const TAX_ID_RE = /^[A-Za-z0-9-]{8,20}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function normalizeVatBillingValues(values?: Partial<VatBillingFormValues> | null): VatBillingFormValues {
  return {
    companyName: String(values?.companyName ?? '').trim(),
    taxId: String(values?.taxId ?? '').trim(),
    billingAddress: String(values?.billingAddress ?? '').trim(),
    billingEmail: String(values?.billingEmail ?? '').trim(),
  }
}

export function validateVatBillingProfile(
  draft: VatBillingFormValues,
  initial?: Partial<VatBillingFormValues> | null,
): VatBillingValidationResult {
  const normalized = normalizeVatBillingValues(draft)
  const baseline = normalizeVatBillingValues(initial)

  const isDirty =
    normalized.companyName !== baseline.companyName ||
    normalized.taxId !== baseline.taxId ||
    normalized.billingAddress !== baseline.billingAddress ||
    normalized.billingEmail !== baseline.billingEmail

  const isAllEmpty =
    !normalized.companyName &&
    !normalized.taxId &&
    !normalized.billingAddress &&
    !normalized.billingEmail

  const errors: VatBillingFieldErrors = {}

  if (!isAllEmpty) {
    if (!normalized.companyName) {
      if (normalized.taxId || normalized.billingAddress) {
        errors.companyName = 'companyRequired'
      }
    } else if (normalized.companyName.length < 2) {
      errors.companyName = 'companyTooShort'
    } else if (normalized.companyName.length > 180) {
      errors.companyName = 'companyTooLong'
    }

    if (normalized.taxId && !TAX_ID_RE.test(normalized.taxId)) {
      errors.taxId = 'taxIdInvalid'
    }

    if (normalized.billingAddress) {
      if (normalized.billingAddress.length < 5) {
        errors.billingAddress = 'addressTooShort'
      } else if (normalized.billingAddress.length > 320) {
        errors.billingAddress = 'addressTooLong'
      }
    }

    if (normalized.billingEmail) {
      if (normalized.billingEmail.length > 190) {
        errors.billingEmail = 'emailTooLong'
      } else if (!EMAIL_RE.test(normalized.billingEmail)) {
        errors.billingEmail = 'emailInvalid'
      }
    }
  }

  const isValid = Object.keys(errors).length === 0

  return {
    normalized,
    isDirty,
    isValid,
    canSave: isDirty && isValid,
    isAllEmpty,
    errors,
  }
}
