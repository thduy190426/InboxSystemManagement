import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AuthUser } from '../../services/api/authApi'
import { fetchMySubscription, type SubscriptionSummary } from '../../services/api/subscriptionApi'
import {
  SUBSCRIPTION_PLANS,
  getClientEntitlements,
  resolveClientEffectiveTier,
  type PlanEntitlements,
  type PlanTier,
  type SubscriptionPlanDefinition,
  type SubscriptionUpgradeDetail,
} from '../../utils/subscriptionPlans'

const SubscriptionUpgradeModal = lazy(() =>
  import('../modals/SubscriptionUpgradeModal').then((m) => ({ default: m.SubscriptionUpgradeModal })),
)

export const SUBSCRIPTION_UPGRADE_EVENT = 'subscription:upgrade-required'
export const SUBSCRIPTION_UPDATED_EVENT = 'user:subscription_updated'
export const SUBSCRIPTION_PLANS_UPDATED_EVENT = 'subscription:plans_updated'

type SubscriptionContextValue = {
  summary: SubscriptionSummary | null
  plans: readonly SubscriptionPlanDefinition[]
  isLoading: boolean
  planTier: PlanTier
  effectiveTier: PlanTier
  isRoleBypass: boolean
  entitlements: PlanEntitlements
  refreshSubscription: (options?: { silent?: boolean }) => Promise<SubscriptionSummary | null>
  openUpgradeModal: (detail?: SubscriptionUpgradeDetail | null) => void
  applySubscriptionSummary: (nextSummary: SubscriptionSummary) => void
  applyPlansCatalog: (nextPlans: SubscriptionPlanDefinition[]) => void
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
  const [plans, setPlans] = useState<readonly SubscriptionPlanDefinition[]>(SUBSCRIPTION_PLANS)
  const [isLoading, setIsLoading] = useState(false)
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false)
  const [upgradeDetail, setUpgradeDetail] = useState<SubscriptionUpgradeDetail | null>(null)
  const inFlightRefreshRef = useRef<Promise<SubscriptionSummary | null> | null>(null)
  const lastFetchedAtRef = useRef<number>(0)
  const currentUserRef = useRef<AuthUser | null>(currentUser)
  currentUserRef.current = currentUser

  const syncUserTier = useCallback(
    (nextPlanTier: PlanTier, nextEffectiveTier: PlanTier) => {
      const latestUser = currentUserRef.current
      if (!latestUser || !onUserChange) return
      if (latestUser.planTier === nextPlanTier && latestUser.effectivePlanTier === nextEffectiveTier) {
        return
      }
      onUserChange({
        ...latestUser,
        planTier: nextPlanTier,
        effectivePlanTier: nextEffectiveTier,
      })
    },
    [onUserChange],
  )

  const applyPlansCatalog = useCallback((nextPlans: SubscriptionPlanDefinition[]) => {
    if (Array.isArray(nextPlans) && nextPlans.length > 0) {
      setPlans(nextPlans)
    }
  }, [])

  const applySubscriptionSummary = useCallback(
    (nextSummary: SubscriptionSummary) => {
      setSummary(nextSummary)
      if (Array.isArray(nextSummary.plans) && nextSummary.plans.length > 0) {
        setPlans(nextSummary.plans)
      }
      syncUserTier(nextSummary.planTier, nextSummary.effectiveTier)
    },
    [syncUserTier],
  )

  const refreshSubscription = useCallback(async (options?: { silent?: boolean }) => {
    if (!currentUser?.id) {
      setSummary(null)
      return null
    }
    if (inFlightRefreshRef.current) {
      return inFlightRefreshRef.current
    }
    const silent = Boolean(options?.silent)
    if (!silent) {
      setIsLoading(true)
    }
    const promise = (async () => {
      try {
        const next = await fetchMySubscription()
        lastFetchedAtRef.current = Date.now()
        setSummary(next)
        if (Array.isArray(next.plans) && next.plans.length > 0) {
          setPlans(next.plans)
        }
        syncUserTier(next.planTier, next.effectiveTier)
        return next
      } catch {
        return null
      } finally {
        inFlightRefreshRef.current = null
        if (!silent) {
          setIsLoading(false)
        }
      }
    })()
    inFlightRefreshRef.current = promise
    return promise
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
      void refreshSubscription({ silent: true })
    }

    const handlePlansCatalogUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ plans?: SubscriptionPlanDefinition[] }>).detail
      if (Array.isArray(detail?.plans) && detail.plans.length > 0) {
        setPlans(detail.plans)
      }
      void refreshSubscription({ silent: true })
    }

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return
      if (Date.now() - lastFetchedAtRef.current < 60_000) return
      void refreshSubscription({ silent: true })
    }

    window.addEventListener(SUBSCRIPTION_UPGRADE_EVENT, handleUpgradeRequired)
    window.addEventListener(SUBSCRIPTION_UPDATED_EVENT, handleRealtimeSubscriptionUpdated)
    window.addEventListener(SUBSCRIPTION_PLANS_UPDATED_EVENT, handlePlansCatalogUpdated)
    window.addEventListener('auth:role-updated', handleRealtimeSubscriptionUpdated)
    window.addEventListener('realtime:reconnected', handleRealtimeSubscriptionUpdated)
    window.addEventListener('focus', handleVisibilityOrFocus)
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)
    return () => {
      window.removeEventListener(SUBSCRIPTION_UPGRADE_EVENT, handleUpgradeRequired)
      window.removeEventListener(SUBSCRIPTION_UPDATED_EVENT, handleRealtimeSubscriptionUpdated)
      window.removeEventListener(SUBSCRIPTION_PLANS_UPDATED_EVENT, handlePlansCatalogUpdated)
      window.removeEventListener('auth:role-updated', handleRealtimeSubscriptionUpdated)
      window.removeEventListener('realtime:reconnected', handleRealtimeSubscriptionUpdated)
      window.removeEventListener('focus', handleVisibilityOrFocus)
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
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
  const entitlements = useMemo(() => {
    if (summary?.entitlements) return summary.entitlements
    const matched = plans.find((p) => p.id === effectiveTier)
    return matched?.entitlements ?? getClientEntitlements(planTier, currentUser?.role)
  }, [summary?.entitlements, plans, effectiveTier, planTier, currentUser?.role])

  const value = useMemo<SubscriptionContextValue>(
    () => ({
      summary,
      plans,
      isLoading,
      planTier,
      effectiveTier,
      isRoleBypass,
      entitlements,
      refreshSubscription,
      openUpgradeModal,
      applySubscriptionSummary,
      applyPlansCatalog,
    }),
    [
      summary,
      plans,
      isLoading,
      planTier,
      effectiveTier,
      isRoleBypass,
      entitlements,
      refreshSubscription,
      openUpgradeModal,
      applySubscriptionSummary,
      applyPlansCatalog,
    ],
  )

  return (
    <SubscriptionContext.Provider value={value}>
      {children}
      {upgradeModalOpen ? (
        <Suspense fallback={null}>
          <SubscriptionUpgradeModal
            isOpen={upgradeModalOpen}
            onClose={() => setUpgradeModalOpen(false)}
            currentTier={planTier}
            activeSubscription={summary?.subscription ?? null}
            isRoleBypass={isRoleBypass}
            plans={plans}
            initialDetail={upgradeDetail}
            onUpgraded={applySubscriptionSummary}
            pushToast={pushToast}
          />
        </Suspense>
      ) : null}
    </SubscriptionContext.Provider>
  )
}

export function useSubscription() {
  const ctx = useContext(SubscriptionContext)
  if (ctx) return ctx
  const fallbackEntitlements = getClientEntitlements('free', 'user')
  return {
    summary: null,
    plans: SUBSCRIPTION_PLANS,
    isLoading: false,
    planTier: 'free' as PlanTier,
    effectiveTier: 'free' as PlanTier,
    isRoleBypass: false,
    entitlements: fallbackEntitlements,
    refreshSubscription: async (_options?: { silent?: boolean }) => null,
    openUpgradeModal: (detail?: SubscriptionUpgradeDetail | null) => {
      window.dispatchEvent(new CustomEvent(SUBSCRIPTION_UPGRADE_EVENT, { detail: detail || {} }))
    },
    applySubscriptionSummary: () => undefined,
    applyPlansCatalog: () => undefined,
  }
}
