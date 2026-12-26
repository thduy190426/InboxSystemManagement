import type { ReactNode } from 'react'
import { ChevronDown, Laptop, LogOut } from 'lucide-react'
import type { UserSession } from '../../services/api/userApi'

export type SessionViewModel = UserSession & {
  viewGroup: 'current' | 'active' | 'history'
  isCollapsible?: boolean
}

export function formatDateTime(value: string | null, t: any, lng?: string) {
  if (!value) return t('notAvailable')
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const locale = lng?.startsWith('en') ? 'en-US' : 'vi-VN'
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

export function getSessionTitle(session: UserSession, t: any) {
  if (session.deviceName) return session.deviceName
  if (!session.userAgent) return t('sessionUnknown')
  if (/Mobile|Android|iPhone|iPad/i.test(session.userAgent)) return t('sessionMobile')
  return t('sessionWeb')
}

type ToggleRowProps = {
  icon?: ReactNode
  label: string
  description?: string
  checked: boolean
  disabled?: boolean
  onChange: (value: boolean) => void
}

export function ToggleRow({ icon, label, description, checked, disabled, onChange }: ToggleRowProps) {
  return (
    <label className="sp-toggle-row">
      <div className="sp-toggle-text">
        <strong>
          {icon && <span className="sp-label-icon">{icon}</span>}
          <span>{label}</span>
        </strong>
        {description && <small>{description}</small>}
      </div>
      <div className="sp-toggle-switch">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <div className="sp-toggle-track">
          <div className="sp-toggle-thumb" />
        </div>
      </div>
    </label>
  )
}

type CardProps = {
  icon: ReactNode
  iconVariant?: 'default' | 'neutral' | 'danger' | 'warning'
  title: string
  description: string
  children: ReactNode
  footer?: ReactNode
  dangerBorder?: boolean
  warningBorder?: boolean
  isHighlighted?: boolean
  id?: string
  dataTour?: string
  collapsible?: boolean
  isExpanded?: boolean
  onToggleExpand?: () => void
  itemCount?: number
  itemCountLabel?: string
  expandLabel?: string
  collapseLabel?: string
}

export function Card({
  id,
  icon,
  iconVariant = 'default',
  title,
  description,
  children,
  footer,
  dangerBorder,
  warningBorder,
  isHighlighted,
  dataTour,
  collapsible = false,
  isExpanded = true,
  onToggleExpand,
  itemCount,
  itemCountLabel,
  expandLabel,
  collapseLabel,
}: CardProps) {
  const borderClass = dangerBorder ? ' sp-card--danger' : warningBorder ? ' sp-card--warning' : ''
  const flashClass = isHighlighted ? ' sp-card--flash' : ''
  const collapsibleClass = collapsible
    ? ` sp-card--collapsible${isExpanded ? ' is-expanded' : ' is-collapsed'}`
    : ''
  const headingId = id ? `${id}-title` : undefined
  const contentId = id ? `${id}-content` : undefined

  const handleToggle = () => {
    if (collapsible && onToggleExpand) {
      onToggleExpand()
    }
  }

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      data-tour={dataTour}
      className={`sp-card${borderClass}${flashClass}${collapsibleClass}`}
    >
      <div
        className={`sp-card-header${collapsible ? ' sp-card-header--interactive' : ''}`}
        onClick={collapsible ? handleToggle : undefined}
      >
        <div className={`sp-card-icon sp-card-icon--${iconVariant}`}>{icon}</div>
        <div className="sp-card-header-text">
          {collapsible ? (
            <h2 id={headingId}>
              <button
                type="button"
                className="sp-card-collapse-trigger"
                aria-expanded={isExpanded}
                aria-controls={contentId}
                aria-label={`${isExpanded ? collapseLabel || 'Collapse' : expandLabel || 'Expand'}: ${title}`}
                onClick={(event) => {
                  event.stopPropagation()
                  handleToggle()
                }}
              >
                <span>{title}</span>
              </button>
            </h2>
          ) : (
            <h2 id={headingId}>{title}</h2>
          )}
          <p>{description}</p>
        </div>
        {collapsible ? (
          <div className="sp-card-collapse-aside" aria-hidden="true">
            {itemCountLabel || (typeof itemCount === 'number' && itemCount > 0) ? (
              <span className="sp-card-count-badge">
                {itemCountLabel || itemCount}
              </span>
            ) : null}
            <span className={`sp-card-chevron${isExpanded ? ' is-expanded' : ''}`}>
              <ChevronDown size={16} />
            </span>
          </div>
        ) : null}
      </div>

      {collapsible ? (
        <div
          id={contentId}
          className={`sp-card-collapse${isExpanded ? ' is-expanded' : ''}`}
          aria-hidden={!isExpanded}
        >
          <div
            className="sp-card-collapse-inner"
            inert={!isExpanded ? true : undefined}
          >
            <div className="sp-card-body">{children}</div>
            {footer && <div className="sp-card-footer">{footer}</div>}
          </div>
        </div>
      ) : (
        <>
          <div className="sp-card-body">{children}</div>
          {footer && <div className="sp-card-footer">{footer}</div>}
        </>
      )}
    </section>
  )
}

type SessionItemProps = {
  session: SessionViewModel
  isRevoking: boolean
  showAllSessions: boolean
  onRevoke: (session: UserSession) => void
  t: any
  lng?: string
}

export function SessionItem({ session, isRevoking, showAllSessions, onRevoke, t, lng }: SessionItemProps) {
  const classNames = [
    'sp-session-item',
    session.revokedAt ? 'sp-session-item--revoked' : '',
    session.isCurrent ? 'sp-session-item--current' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <article className={classNames}>
      <div className="sp-session-icon">
        <Laptop size={16} />
      </div>
      <div className="sp-session-main">
        <div className="sp-session-title-row">
          <strong>{getSessionTitle(session, t)}</strong>
          {session.isCurrent && <span className="sp-badge sp-badge--current">{t('sessionCurrent')}</span>}
          {session.revokedAt && <span className="sp-badge sp-badge--revoked">{t('sessionRevoked')}</span>}
        </div>
        <div className="sp-session-meta">
          <span>{t('ip')}: {session.ipAddress || t('sessionUnknown')}</span>
          <span>{t('createdAt')}: {formatDateTime(session.createdAt, t, lng)}</span>
          <span>{t('expiresAt')}: {formatDateTime(session.expiresAt, t, lng)}</span>
        </div>
      </div>
      <button
        className="sp-btn sp-btn--danger sp-btn--sm"
        disabled={Boolean(session.revokedAt) || isRevoking}
        onClick={() => onRevoke(session)}
        tabIndex={session.isCollapsible && !showAllSessions ? -1 : undefined}
        type="button"
      >
        <LogOut size={13} />
        {isRevoking ? t('revoking') : t('revokeBtn')}
      </button>
    </article>
  )
}
