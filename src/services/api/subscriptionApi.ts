import { requestJson } from './apiClient'
import i18n from '../../i18n'
import type {
  AdminBillingCycle,
  BillingCycle,
  PlanEntitlements,
  PlanTier,
  SubscriptionPlanDefinition,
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
    i18n.t('subscription.errors.loadPlansFailed', { defaultValue: 'Không thể tải danh sách gói đăng ký!' }),
  )
}

export async function fetchMySubscription() {
  return requestJson<SubscriptionSummary>(
    '/subscriptions/me',
    { method: 'GET' },
    i18n.t('subscription.errors.loadSummaryFailed', { defaultValue: 'Không thể tải thông tin gói đăng ký!' }),
  )
}

export async function checkoutSubscriptionApi(payload: CheckoutSubscriptionPayload) {
  return requestJson<CheckoutSubscriptionResponse>(
    '/subscriptions/checkout',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    i18n.t('subscription.errors.checkoutFailed', { defaultValue: 'Không thể nâng cấp gói đăng ký!' }),
  )
}

export async function cancelSubscriptionApi() {
  return requestJson<{ message: string; subscription: SubscriptionSummary }>(
    '/subscriptions/cancel',
    { method: 'POST' },
    i18n.t('subscription.errors.cancelFailed', { defaultValue: 'Không thể hủy gia hạn tự động!' }),
  )
}

export async function resumeSubscriptionApi() {
  return requestJson<{ message: string; subscription: SubscriptionSummary }>(
    '/subscriptions/resume',
    { method: 'POST' },
    i18n.t('subscription.errors.resumeFailed', { defaultValue: 'Không thể khôi phục gia hạn!' }),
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
    i18n.t('subscription.errors.loadAdminFailed', { defaultValue: 'Không thể tải danh sách gói người dùng!' }),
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
    i18n.t('subscription.errors.adminUpdateFailed', { defaultValue: 'Không thể cập nhật gói đăng ký!' }),
  )
}
