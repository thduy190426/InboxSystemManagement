import { useTranslation } from 'react-i18next'

export type VerifiedBadgeSize = 'xs' | 'sm' | 'md'

type VerifiedBadgeProps = {
  verified?: boolean | null
  role?: string | null
  size?: VerifiedBadgeSize
  className?: string
  title?: string
}

export function isAccountVerified(
  isVerified?: boolean | null,
  role?: string | null,
): boolean {
  const normalizedRole = typeof role === 'string' ? role.trim().toLowerCase() : ''
  if (normalizedRole === 'admin' || normalizedRole === 'owner') {
    return true
  }
  return Boolean(isVerified)
}

export function VerifiedBadge({
  verified,
  role,
  size = 'sm',
  className = '',
  title,
}: VerifiedBadgeProps) {
  const { t } = useTranslation('common')

  if (!isAccountVerified(verified, role)) {
    return null
  }

  const label =
    title || t('translation:verifiedBadge.label', { defaultValue: 'Tài khoản đã xác minh' })

  return (
    <span
      className={`verified-badge verified-badge--${size} ${className}`.trim()}
      role="img"
      aria-label={label}
      title={label}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34Z"
          className="verified-badge__seal"
        />
        <path
          d="M8.5 12.4L10.9 14.8L15.75 9.6"
          className="verified-badge__check"
          strokeWidth="2.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}
