import { requestJson } from './apiClient'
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

export type SubscriptionRecord = {
  id: string
  planTier: PlanTier
  status: SubscriptionStatus
  billingCycle: AdminBillingCycle
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  source: string
  canceledAt?: string | null
  createdAt?: string | null
  updatedAt?: string | null
}

export type SubscriptionTransaction = {
  id: string
  userId?: string
  userName?: string
  userEmail?: string
  planTier: PlanTier
  billingCycle: AdminBillingCycle
  amount: number
  originalAmount?: number | null
  discountAmount?: number
  promotionName?: string | null
  currency: string
  status: 'succeeded' | 'failed' | 'refunded'
  provider: string
  note: string | null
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
  plans?: SubscriptionPlanDefinition[]
}

export type CheckoutSubscriptionPayload = {
  planTier: Exclude<PlanTier, 'free'>
  billingCycle: BillingCycle
  idempotencyKey: string
}

export type CheckoutSubscriptionResponse = {
  message: string
  replayed?: boolean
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

export async function fetchSubscriptionPlans() {
  return requestJson<{ plans: SubscriptionPlanDefinition[] }>(
    '/subscriptions/plans',
    { method: 'GET', auth: false },
    i18n.t('subscription.errors.loadPlansFailed', { ns: 'common', defaultValue: 'Không thể tải danh sách gói đăng ký!' }),
  )
}

export async function fetchMySubscription() {
  return requestJson<SubscriptionSummary>(
    '/subscriptions/me',
    { method: 'GET' },
    i18n.t('subscription.errors.loadSummaryFailed', { ns: 'common', defaultValue: 'Không thể tải thông tin gói đăng ký!' }),
  )
}

export async function checkoutSubscriptionApi(payload: CheckoutSubscriptionPayload) {
  return requestJson<CheckoutSubscriptionResponse>(
    '/subscriptions/checkout',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    i18n.t('subscription.errors.checkoutFailed', { ns: 'common', defaultValue: 'Không thể nâng cấp gói đăng ký!' }),
  )
}

export async function cancelSubscriptionApi() {
  return requestJson<{ message: string; subscription: SubscriptionSummary }>(
    '/subscriptions/cancel',
    { method: 'POST' },
    i18n.t('subscription.errors.cancelFailed', { ns: 'common', defaultValue: 'Không thể hủy gia hạn tự động!' }),
  )
}

export async function resumeSubscriptionApi() {
  return requestJson<{ message: string; subscription: SubscriptionSummary }>(
    '/subscriptions/resume',
    { method: 'POST' },
    i18n.t('subscription.errors.resumeFailed', { ns: 'common', defaultValue: 'Không thể khôi phục gia hạn!' }),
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
    i18n.t('subscription.errors.loadAdminFailed', { ns: 'common', defaultValue: 'Không thể tải danh sách gói người dùng!' }),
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
      defaultValue: 'Không thể cập nhật cấu hình gói đăng ký!',
    }),
  )
}

export async function adminResetSubscriptionPlan(tier: PlanTier) {
  return requestJson<{ message: string; plan: SubscriptionPlanDefinition; plans: SubscriptionPlanDefinition[] }>(
    `/admin/subscriptions/plans/${encodeURIComponent(tier)}/reset`,
    { method: 'POST' },
    i18n.t('subscription.errors.adminResetPlanFailed', {
      ns: 'common',
      defaultValue: 'Không thể khôi phục cấu hình gói mặc định!',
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
      defaultValue: 'Không thể tải danh sách khuyến mãi!',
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
      defaultValue: 'Không thể tạo chương trình khuyến mãi!',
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
      defaultValue: 'Không thể cập nhật chương trình khuyến mãi!',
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
      defaultValue: 'Không thể thay đổi trạng thái khuyến mãi!',
    }),
  )
}

export async function adminDeletePromotion(promotionId: string) {
  return requestJson<AdminPromotionMutationResponse>(
    `/admin/subscriptions/promotions/${encodeURIComponent(promotionId)}`,
    { method: 'DELETE' },
    i18n.t('subscription.errors.deletePromotionFailed', {
      ns: 'common',
      defaultValue: 'Không thể xóa chương trình khuyến mãi!',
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
    i18n.t('subscription.errors.adminUpdateFailed', { ns: 'common', defaultValue: 'Không thể cập nhật gói đăng ký!' }),
  )
}
