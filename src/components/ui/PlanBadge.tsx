import { Crown, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PlanTier } from '../../utils/subscriptionPlans'
import { normalizePlanTier } from '../../utils/subscriptionPlans'

type PlanBadgeProps = {
  tier?: string | null
  showFree?: boolean
  size?: 'xs' | 'sm' | 'md'
  className?: string
}

export function PlanBadge({ tier, showFree = false, size = 'sm', className = '' }: PlanBadgeProps) {
  const { t } = useTranslation('common')
  const normalized: PlanTier = normalizePlanTier(tier)

  if (normalized === 'free' && !showFree) {
    return null
  }

  const label =
    normalized === 'pro'
      ? t('subscription.tiers.pro.shortName', { defaultValue: 'PRO' })
      : normalized === 'plus'
        ? t('subscription.tiers.plus.shortName', { defaultValue: 'PLUS' })
        : t('subscription.tiers.free.shortName', { defaultValue: 'FREE' })

  const Icon = normalized === 'pro' ? Crown : normalized === 'plus' ? Sparkles : null
  const iconSize = size === 'xs' ? 10 : size === 'sm' ? 11 : 13

  return (
    <span
      className={`plan-badge plan-badge--${normalized} plan-badge--${size} ${className}`.trim()}
      title={t(`subscription.tiers.${normalized}.name`, { defaultValue: label })}
      aria-label={t(`subscription.tiers.${normalized}.name`, { defaultValue: label })}
    >
      {Icon ? <Icon size={iconSize} strokeWidth={2.3} aria-hidden="true" /> : null}
      <span>{label}</span>
    </span>
  )
}
