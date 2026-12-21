import type { ReactNode } from 'react'
import { Loader2 } from 'lucide-react'

export type ContactSectionProps = {
  icon: ReactNode
  title: string
  count: number
  isLoading?: boolean
  loadingText?: string
  emptyIcon: ReactNode
  emptyText: string
  emptyAction?: ReactNode
  children: ReactNode
}

export function ContactSection({
  icon,
  title,
  count,
  isLoading = false,
  loadingText,
  emptyIcon,
  emptyText,
  emptyAction,
  children,
}: ContactSectionProps) {
  return (
    <section className="cp-section">
      <div className="cp-section-header">
        <span className="cp-section-icon">{icon}</span>
        <h2>{title}</h2>
        <span className="cp-section-count">{count}</span>
      </div>
      <div className="cp-section-body">
        {isLoading && count === 0 ? (
          <div className="cp-empty">
            <Loader2 size={24} className="mf-spinner" />
            <span>{loadingText || '...'}</span>
          </div>
        ) : count > 0 ? (
          children
        ) : (
          <div className="cp-empty">
            <span className="cp-empty-icon">{emptyIcon}</span>
            <span>{emptyText}</span>
            {emptyAction ? <div className="cp-empty-action">{emptyAction}</div> : null}
          </div>
        )}
      </div>
    </section>
  )
}
