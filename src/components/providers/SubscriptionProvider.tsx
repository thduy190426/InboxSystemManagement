import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AuthUser } from '../../services/api/authApi'
import { fetchMySubscription, type SubscriptionSummary } from '../../services/api/subscriptionApi'
import {
  getClientEntitlements,
  resolveClientEffectiveTier,
  type PlanEntitlements,
  type PlanTier,
  type SubscriptionUpgradeDetail,
} from '../../utils/subscriptionPlans'
import { SubscriptionUpgradeModal } from '../modals/SubscriptionUpgradeModal'

export const SUBSCRIPTION_UPGRADE_EVENT = 'subscription:upgrade-required'
export const SUBSCRIPTION_UPDATED_EVENT = 'user:subscription_updated'

type SubscriptionContextValue = {
  summary: SubscriptionSummary | null
  isLoading: boolean
  planTier: PlanTier
  effectiveTier: PlanTier
  isRoleBypass: boolean
  entitlements: PlanEntitlements
  refreshSubscription: () => Promise<SubscriptionSummary | null>
  openUpgradeModal: (detail?: SubscriptionUpgradeDetail | null) => void
  applySubscriptionSummary: (nextSummary: SubscriptionSummary) => void
}

const SubscriptionContext = createContext<SubscriptionContextValue | null>(null)

type SubscriptionProviderProps = {
  currentUser: AuthUser | null
  onUserChange?: (user: AuthUser) => void
  pushToast?: (message: string, tone?: 'info' | 'error') => void
  children: ReactNode
}

export function SubscriptionProvider({
  currentUser,
  onUserChange,
  pushToast,
  children,
}: SubscriptionProviderProps) {
  const [summary, setSummary] = useState<SubscriptionSummary | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false)
  const [upgradeDetail, setUpgradeDetail] = useState<SubscriptionUpgradeDetail | null>(null)

  const syncUserTier = useCallback(
    (nextPlanTier: PlanTier, nextEffectiveTier: PlanTier) => {
      if (!currentUser || !onUserChange) return
      if (currentUser.planTier === nextPlanTier && currentUser.effectivePlanTier === nextEffectiveTier) {
        return
      }
      onUserChange({
        ...currentUser,
        planTier: nextPlanTier,
        effectivePlanTier: nextEffectiveTier,
      })
    },
    [currentUser, onUserChange],
  )

  const applySubscriptionSummary = useCallback(
    (nextSummary: SubscriptionSummary) => {
      setSummary(nextSummary)
      syncUserTier(nextSummary.planTier, nextSummary.effectiveTier)
    },
    [syncUserTier],
  )

  const refreshSubscription = useCallback(async () => {
    if (!currentUser?.id) {
      setSummary(null)
      return null
    }
    setIsLoading(true)
    try {
      const next = await fetchMySubscription()
      setSummary(next)
      syncUserTier(next.planTier, next.effectiveTier)
      return next
    } catch {
      return null
    } finally {
      setIsLoading(false)
    }
  }, [currentUser?.id, syncUserTier])

    useEffect(() => {
    if (!currentUser?.id) {
      setSummary(null)
      return
    }
    void refreshSubscription()
  }, [currentUser?.id, refreshSubscription])

  useEffect(() => {
    const handleUpgradeRequired = (event: Event) => {
      const detail = (event as CustomEvent<SubscriptionUpgradeDetail>).detail
      setUpgradeDetail(detail || null)
      setUpgradeModalOpen(true)
    }

    const handleRealtimeSubscriptionUpdated = () => {
      void refreshSubscription()
    }

    window.addEventListener(SUBSCRIPTION_UPGRADE_EVENT, handleUpgradeRequired)
    window.addEventListener(SUBSCRIPTION_UPDATED_EVENT, handleRealtimeSubscriptionUpdated)
    return () => {
      window.removeEventListener(SUBSCRIPTION_UPGRADE_EVENT, handleUpgradeRequired)
      window.removeEventListener(SUBSCRIPTION_UPDATED_EVENT, handleRealtimeSubscriptionUpdated)
    }
  }, [refreshSubscription])

  const openUpgradeModal = useCallback((detail?: SubscriptionUpgradeDetail | null) => {
    setUpgradeDetail(detail || null)
    setUpgradeModalOpen(true)
  }, [])

  const planTier: PlanTier = summary?.planTier ?? (currentUser?.planTier as PlanTier) ?? 'free'
  const effectiveTier: PlanTier =
    summary?.effectiveTier ?? resolveClientEffectiveTier(planTier, currentUser?.role)
  const isRoleBypass = Boolean(
    summary?.isAdminBypass || currentUser?.role === 'admin' || currentUser?.role === 'owner',
  )
  const entitlements = useMemo(
    () => summary?.entitlements ?? getClientEntitlements(planTier, currentUser?.role),
    [summary?.entitlements, planTier, currentUser?.role],
  )

  const value = useMemo<SubscriptionContextValue>(
    () => ({
      summary,
      isLoading,
      planTier,
      effectiveTier,
      isRoleBypass,
      entitlements,
      refreshSubscription,
      openUpgradeModal,
      applySubscriptionSummary,
    }),
    [
      summary,
      isLoading,
      planTier,
      effectiveTier,
      isRoleBypass,
      entitlements,
      refreshSubscription,
      openUpgradeModal,
      applySubscriptionSummary,
    ],
  )

  return (
    <SubscriptionContext.Provider value={value}>
      {children}
      <SubscriptionUpgradeModal
        isOpen={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
        currentTier={planTier}
        isRoleBypass={isRoleBypass}
        initialDetail={upgradeDetail}
        onUpgraded={applySubscriptionSummary}
        pushToast={pushToast}
      />
    </SubscriptionContext.Provider>
  )
}

export function useSubscription() {
  const ctx = useContext(SubscriptionContext)
  if (ctx) return ctx
  const fallbackEntitlements = getClientEntitlements('free', 'user')
  return {
    summary: null,
    isLoading: false,
    planTier: 'free' as PlanTier,
    effectiveTier: 'free' as PlanTier,
    isRoleBypass: false,
    entitlements: fallbackEntitlements,
    refreshSubscription: async () => null,
    openUpgradeModal: (detail?: SubscriptionUpgradeDetail | null) => {
      window.dispatchEvent(new CustomEvent(SUBSCRIPTION_UPGRADE_EVENT, { detail: detail || {} }))
    },
    applySubscriptionSummary: () => undefined,
  }
}
