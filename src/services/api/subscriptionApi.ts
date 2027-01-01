import { apiFetch, requestJson } from './apiClient'
import i18n from '../../i18n'
import type {
  AdminBillingCycle,
  BillingCycle,
  PlanEntitlements,
  PlanTier,
  PromotionDiscountType,
  SubscriptionPlanDefinition,
  SubscriptionPromotion,
} from '../../utils/subscriptionPlans'

export type SubscriptionStatus = 'active' | 'canceled' | 'expired'

export type UserBillingProfile = {
  companyName: string
  taxId: string
  billingAddress: string
  billingEmail: string
  updatedAt?: string | null
}

export type SubscriptionRefundRequest = {
  id: string
  transactionId: string
  reason: string
  status: 'pending' | 'approved' | 'rejected'
  adminNote: string | null
  reviewedAt: string | null
  createdAt: string | null
}

export type SubscriptionRecord = {
  id: string
  planTier: PlanTier
  status: SubscriptionStatus
  billingCycle: AdminBillingCycle
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  scheduledPlanTier?: PlanTier | null
  scheduledBillingCycle?: BillingCycle | null
  cancelReason?: string | null
  cancelFeedback?: string | null
  source: string
  canceledAt?: string | null
  createdAt?: string | null
  updatedAt?: string | null
}

export type PaymentProviderId = 'sandbox' | 'vnpay' | 'momo' | 'stripe'

export type PaymentProviderInfo = {
  id: PaymentProviderId
  label: string
  mode: 'instant' | 'redirect'
  configured: boolean
}

export type PaymentIntentRecord = {
  id: string
  planTier: Exclude<PlanTier, 'free'>
  billingCycle: BillingCycle
  provider: PaymentProviderId
  status: 'pending' | 'succeeded' | 'failed' | 'canceled' | 'expired' | 'refunded'
  amount: number
  originalAmount: number
  discountAmount: number
  prorationCredit: number
  promotionName: string | null
  couponCode: string | null
  currency: string
  checkoutUrl: string | null
  externalTxId: string | null
  failureReason: string | null
  expiresAt: string | null
  completedAt: string | null
  createdAt: string | null
}

export type SubscriptionCoupon = {
  id: string
  code: string
  descriptionVi: string | null
  descriptionEn: string | null
  discountType: PromotionDiscountType
  discountValue: number
  maxDiscountAmount: number | null
  minOrderAmount: number
  targetPlans: Array<Exclude<PlanTier, 'free'>>
  targetCycles: BillingCycle[]
  stackable: boolean
  maxUses: number | null
  usesCount: number
  perUserLimit: number
  startsAt: string | null
  endsAt: string | null
  isActive: boolean
  runtimeStatus: 'active' | 'disabled' | 'expired' | 'scheduled' | 'exhausted'
  createdAt: string | null
  updatedAt: string | null
}

export type SubscriptionTransaction = {
  id: string
  userId?: string
  userName?: string
  userEmail?: string
  userAvatarUrl?: string | null
  planTier: PlanTier
  billingCycle: AdminBillingCycle
  amount: number
  originalAmount?: number | null
  discountAmount?: number
  prorationCredit?: number
  promotionName?: string | null
  couponCode?: string | null
  currency: string
  status: 'pending' | 'succeeded' | 'failed' | 'refunded'
  provider: string
  externalTxId?: string | null
  note: string | null
  refundedAt?: string | null
  refundReason?: string | null
  createdAt: string | null
}

export type SubscriptionUsage = {
  pinnedConversations: number
  storyHighlights: number
}

export type SubscriptionSummary = {
  planTier: PlanTier
  effectiveTier: PlanTier
  isAdminBypass: boolean
  entitlements: PlanEntitlements
  subscription: SubscriptionRecord | null
  usage: SubscriptionUsage
  transactions: SubscriptionTransaction[]
  pendingIntents?: PaymentIntentRecord[]
  billingProfile?: UserBillingProfile
  refundRequests?: SubscriptionRefundRequest[]
  providers?: PaymentProviderInfo[]
  plans?: SubscriptionPlanDefinition[]
}

export type CheckoutQuoteResponse = {
  planTier: Exclude<PlanTier, 'free'>
  billingCycle: BillingCycle
  currency: string
  originalAmount: number
  promotionName: string | null
  promotionDiscount: number
  couponCode: string | null
  couponDiscount: number
  couponError: string | null
  couponErrorCode: string | null
  prorationCredit: number
  prorationRemainingDays: number
  finalAmount: number
  providers: PaymentProviderInfo[]
}

export type CheckoutSubscriptionPayload = {
  planTier: Exclude<PlanTier, 'free'>
  billingCycle: BillingCycle
  provider?: PaymentProviderId
  couponCode?: string
  idempotencyKey: string
}

export type CheckoutSubscriptionResponse = {
  message: string
  pending?: boolean
  replayed?: boolean
  checkoutUrl?: string | null
  intent?: PaymentIntentRecord | null
  subscription: SubscriptionSummary
  activeRecord?: SubscriptionRecord | null
  transaction?: SubscriptionTransaction | null
}

export type AdminSubscriptionSubscriber = {
  userId: string
  name: string
  email: string
  role: string
  isVerifiedBadge?: boolean
  avatarUrl: string | null
  planTier: PlanTier
  effectiveTier: PlanTier
  subscription: SubscriptionRecord | null
}

export type AdminSubscriptionsOverview = {
  stats: {
    counts: {
      free: number
      plus: number
      pro: number
    }
    activePaidSubscriptions: number
    totalRevenue: number
    revenue30d: number
    totalTransactions: number
    currency: string
  }
  subscribers: AdminSubscriptionSubscriber[]
  recentTransactions: SubscriptionTransaction[]
  plans?: SubscriptionPlanDefinition[]
  promotions?: SubscriptionPromotion[]
  coupons?: SubscriptionCoupon[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

export type AdminUpdateSubscriptionPayload = {
  planTier: PlanTier
  billingCycle: AdminBillingCycle
  durationDays?: number | null
  note?: string | null
}

export async function fetchSubscriptionPlansApi(): Promise<{
  plans: SubscriptionPlanDefinition[]
  providers?: PaymentProviderInfo[]
}> {
  const response = await apiFetch('/subscriptions/plans', { method: 'GET', auth: false })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(
      body?.message ||
        i18n.t('subscription.errors.loadSummaryFailed', {
          ns: 'common',
          defaultValue: 'Không thể tải danh sách gói đăng ký',
        }),
    )
  }
  return body as { plans: SubscriptionPlanDefinition[]; providers?: PaymentProviderInfo[] }
}

export async function fetchMySubscription() {
  return requestJson<SubscriptionSummary>(
    '/subscriptions/me',
    { method: 'GET' },
    i18n.t('subscription.errors.loadSummaryFailed', { ns: 'common', defaultValue: 'Không thể tải thông tin gói đăng ký' }),
  )
}

export async function quoteSubscriptionCheckoutApi(payload: {
  planTier: Exclude<PlanTier, 'free'>
  billingCycle: BillingCycle
  couponCode?: string
}) {
  return requestJson<CheckoutQuoteResponse>(
    '/subscriptions/quote',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    i18n.t('subscription.errors.quoteFailed', { ns: 'common', defaultValue: 'Không thể tính toán chi phí' }),
  )
}

export async function downloadTransactionInvoicePdfApi(transactionId: string): Promise<{ blob: Blob; filename: string }> {
  const response = await apiFetch(
    `/subscriptions/transactions/${encodeURIComponent(transactionId)}/invoice`,
    { method: 'GET' },
  )
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(
      body?.message ||
        i18n.t('billingPage.downloadPdfError', { ns: 'common', defaultValue: 'Không thể tải hóa đơn PDF' }),
    )
  }
  const disposition = response.headers.get('content-disposition') || ''
  const match = disposition.match(/filename="?([^";]+)"?/i)
  const filename = match?.[1] || `TDuyyMessage-Invoice-${transactionId}.pdf`
  const blob = await response.blob()
  return { blob, filename }
}

export async function checkoutSubscriptionApi(payload: CheckoutSubscriptionPayload) {
  return requestJson<CheckoutSubscriptionResponse>(
    '/subscriptions/checkout',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    i18n.t('subscription.errors.checkoutFailed', { ns: 'common', defaultValue: 'Không thể nâng cấp gói đăng ký' }),
  )
}

export async function cancelSubscriptionApi(payload?: { reason?: string; feedback?: string }) {
  return requestJson<{ message: string; subscription: SubscriptionSummary }>(
    '/subscriptions/cancel',
    {
      method: 'POST',
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    },
    i18n.t('subscription.errors.cancelFailed', { ns: 'common', defaultValue: 'Không thể hủy gia hạn tự động' }),
  )
}

export async function updateBillingProfileApi(payload: {
  companyName?: string
  taxId?: string
  billingAddress?: string
  billingEmail?: string
}) {
  return requestJson<{
    message: string
    billingProfile: UserBillingProfile
    subscription: SubscriptionSummary
  }>(
    '/subscriptions/billing-profile',
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    i18n.t('billingPage.vatSaveError', { ns: 'common', defaultValue: 'Không thể lưu thông tin hóa đơn VAT' }),
  )
}

export async function scheduleSubscriptionPlanChangeApi(payload: {
  planTier: Exclude<PlanTier, 'free'> | null
  billingCycle?: BillingCycle | null
}) {
  return requestJson<{
    message: string
    subscription: SubscriptionSummary
    activeRecord: SubscriptionRecord
  }>(
    '/subscriptions/schedule-change',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    i18n.t('subscription.errors.scheduleChangeFailed', { ns: 'common', defaultValue: 'Không thể lên lịch chuyển đổi gói' }),
  )
}

export async function requestTransactionRefundApi(transactionId: string, reason: string) {
  return requestJson<{
    message: string
    refundRequest: SubscriptionRefundRequest
    subscription: SubscriptionSummary
  }>(
    `/subscriptions/transactions/${encodeURIComponent(transactionId)}/refund-request`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
    i18n.t('billingPage.refundRequestError', { ns: 'common', defaultValue: 'Không thể gửi yêu cầu hoàn tiền' }),
  )
}

export async function openBillingPortalApi() {
  return requestJson<{ url: string }>(
    '/subscriptions/billing-portal',
    { method: 'POST' },
    i18n.t('billingPage.portalError', { ns: 'common', defaultValue: 'Không thể mở cổng quản lý phương thức thanh toán' }),
  )
}

export async function resumeSubscriptionApi() {
  return requestJson<{ message: string; subscription: SubscriptionSummary }>(
    '/subscriptions/resume',
    { method: 'POST' },
    i18n.t('subscription.errors.resumeFailed', { ns: 'common', defaultValue: 'Không thể khôi phục gia hạn' }),
  )
}

export async function fetchAdminSubscriptions(params: {
  page?: number
  limit?: number
  tier?: 'all' | PlanTier
  search?: string
} = {}) {
  const query = new URLSearchParams()
  if (params.page) query.set('page', String(params.page))
  if (params.limit) query.set('limit', String(params.limit))
  if (params.tier && params.tier !== 'all') query.set('tier', params.tier)
  if (params.search?.trim()) query.set('search', params.search.trim())
  const suffix = query.toString() ? `?${query.toString()}` : ''
  return requestJson<AdminSubscriptionsOverview>(
    `/admin/subscriptions${suffix}`,
    { method: 'GET' },
    i18n.t('subscription.errors.loadAdminFailed', { ns: 'common', defaultValue: 'Không thể tải danh sách gói người dùng' }),
  )
}

export type AdminUpdatePlanConfigPayload = {
  names: { vi: string | null; en: string | null }
  descriptions: { vi: string | null; en: string | null }
  prices: { monthly: number; yearly: number }
  yearlyDiscountPercent: number
  highlighted: boolean
  entitlements: PlanEntitlements
}

export async function adminUpdateSubscriptionPlan(
  tier: PlanTier,
  payload: AdminUpdatePlanConfigPayload,
) {
  return requestJson<{ message: string; plan: SubscriptionPlanDefinition; plans: SubscriptionPlanDefinition[] }>(
    `/admin/subscriptions/plans/${encodeURIComponent(tier)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    i18n.t('subscription.errors.adminUpdatePlanFailed', {
      ns: 'common',
      defaultValue: 'Không thể cập nhật cấu hình gói đăng ký',
    }),
  )
}

export async function adminResetSubscriptionPlan(tier: PlanTier) {
  return requestJson<{ message: string; plan: SubscriptionPlanDefinition; plans: SubscriptionPlanDefinition[] }>(
    `/admin/subscriptions/plans/${encodeURIComponent(tier)}/reset`,
    { method: 'POST' },
    i18n.t('subscription.errors.adminResetPlanFailed', {
      ns: 'common',
      defaultValue: 'Không thể khôi phục cấu hình gói mặc định',
    }),
  )
}

export type AdminPromotionPayload = {
  nameVi: string
  nameEn?: string | null
  occasion?: string | null
  discountType: PromotionDiscountType
  discountValue: number
  targetPlans: Array<Exclude<PlanTier, 'free'>>
  targetCycles: BillingCycle[]
  startsAt: string
  endsAt: string
  isActive: boolean
}

export type AdminPromotionMutationResponse = {
  message: string
  promotion?: SubscriptionPromotion | null
  promotions: SubscriptionPromotion[]
  plans: SubscriptionPlanDefinition[]
}

export async function fetchAdminPromotions() {
  return requestJson<{ promotions: SubscriptionPromotion[]; plans: SubscriptionPlanDefinition[] }>(
    '/admin/subscriptions/promotions',
    { method: 'GET' },
    i18n.t('subscription.errors.loadPromotionsFailed', {
      ns: 'common',
      defaultValue: 'Không thể tải danh sách khuyến mãi',
    }),
  )
}

export async function adminCreatePromotion(payload: AdminPromotionPayload) {
  return requestJson<AdminPromotionMutationResponse>(
    '/admin/subscriptions/promotions',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    i18n.t('subscription.errors.createPromotionFailed', {
      ns: 'common',
      defaultValue: 'Không thể tạo chương trình khuyến mãi',
    }),
  )
}

export async function adminUpdatePromotion(promotionId: string, payload: AdminPromotionPayload) {
  return requestJson<AdminPromotionMutationResponse>(
    `/admin/subscriptions/promotions/${encodeURIComponent(promotionId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    i18n.t('subscription.errors.updatePromotionFailed', {
      ns: 'common',
      defaultValue: 'Không thể cập nhật chương trình khuyến mãi',
    }),
  )
}

export async function adminTogglePromotion(promotionId: string, isActive?: boolean) {
  return requestJson<AdminPromotionMutationResponse>(
    `/admin/subscriptions/promotions/${encodeURIComponent(promotionId)}/toggle`,
    {
      method: 'PATCH',
      body: JSON.stringify(typeof isActive === 'boolean' ? { isActive } : {}),
    },
    i18n.t('subscription.errors.togglePromotionFailed', {
      ns: 'common',
      defaultValue: 'Không thể thay đổi trạng thái khuyến mãi',
    }),
  )
}

export async function adminDeletePromotion(promotionId: string) {
  return requestJson<AdminPromotionMutationResponse>(
    `/admin/subscriptions/promotions/${encodeURIComponent(promotionId)}`,
    { method: 'DELETE' },
    i18n.t('subscription.errors.deletePromotionFailed', {
      ns: 'common',
      defaultValue: 'Không thể xóa chương trình khuyến mãi',
    }),
  )
}

export async function adminUpdateUserSubscription(
  userId: string,
  payload: AdminUpdateSubscriptionPayload,
) {
  return requestJson<{ message: string; subscription: SubscriptionSummary }>(
    `/admin/users/${encodeURIComponent(userId)}/subscription`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    i18n.t('subscription.errors.adminUpdateFailed', { ns: 'common', defaultValue: 'Không thể cập nhật gói đăng ký' }),
  )
}

export async function adminRefundTransaction(
  transactionId: string,
  payload: { reason?: string; downgradeToFree?: boolean } = {},
) {
  return requestJson<{ message: string; transaction: SubscriptionTransaction; nextPlanTier: PlanTier | null }>(
    `/admin/subscriptions/transactions/${encodeURIComponent(transactionId)}/refund`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    i18n.t('subscription.errors.refundFailed', { ns: 'common', defaultValue: 'Không thể hoàn tiền giao dịch' }),
  )
}

export type AdminCouponPayload = {
  code: string
  descriptionVi?: string | null
  descriptionEn?: string | null
  discountType: PromotionDiscountType
  discountValue: number
  maxDiscountAmount?: number | null
  minOrderAmount?: number
  targetPlans: Array<Exclude<PlanTier, 'free'>>
  targetCycles: BillingCycle[]
  stackable?: boolean
  maxUses?: number | null
  perUserLimit?: number
  startsAt?: string | null
  endsAt?: string | null
  isActive?: boolean
}

export async function fetchAdminCoupons() {
  return requestJson<{ coupons: SubscriptionCoupon[] }>(
    '/admin/subscriptions/coupons',
    { method: 'GET' },
    i18n.t('subscription.errors.loadCouponsFailed', { ns: 'common', defaultValue: 'Không thể tải danh sách mã giảm giá' }),
  )
}

export async function adminCreateCoupon(payload: AdminCouponPayload) {
  return requestJson<{ message: string; coupon: SubscriptionCoupon; coupons: SubscriptionCoupon[] }>(
    '/admin/subscriptions/coupons',
    { method: 'POST', body: JSON.stringify(payload) },
    i18n.t('subscription.errors.createCouponFailed', { ns: 'common', defaultValue: 'Không thể tạo mã giảm giá' }),
  )
}

export async function adminUpdateCoupon(couponId: string, payload: AdminCouponPayload) {
  return requestJson<{ message: string; coupon: SubscriptionCoupon; coupons: SubscriptionCoupon[] }>(
    `/admin/subscriptions/coupons/${encodeURIComponent(couponId)}`,
    { method: 'PUT', body: JSON.stringify(payload) },
    i18n.t('subscription.errors.updateCouponFailed', { ns: 'common', defaultValue: 'Không thể cập nhật mã giảm giá' }),
  )
}

export async function adminToggleCoupon(couponId: string, isActive?: boolean) {
  return requestJson<{ message: string; coupon: SubscriptionCoupon; coupons: SubscriptionCoupon[] }>(
    `/admin/subscriptions/coupons/${encodeURIComponent(couponId)}/toggle`,
    { method: 'PATCH', body: JSON.stringify(typeof isActive === 'boolean' ? { isActive } : {}) },
    i18n.t('subscription.errors.toggleCouponFailed', { ns: 'common', defaultValue: 'Không thể thay đổi trạng thái mã giảm giá' }),
  )
}

export async function adminDeleteCoupon(couponId: string) {
  return requestJson<{ message: string; coupons: SubscriptionCoupon[] }>(
    `/admin/subscriptions/coupons/${encodeURIComponent(couponId)}`,
    { method: 'DELETE' },
    i18n.t('subscription.errors.deleteCouponFailed', { ns: 'common', defaultValue: 'Không thể xóa mã giảm giá' }),
  )
}
