import type { ReactNode } from 'react'
import { Bell } from 'lucide-react'

export type NotificationSectionProps = {
  icon: ReactNode
  title: string
  count: number
  emptyText: string
  children: ReactNode
}

export function NotificationSection({ icon, title, count, emptyText, children }: NotificationSectionProps) {
  return (
    <section className="np-section">
      <div className="np-section-header">
        <span className="np-section-icon">{icon}</span>
        <h2>{title}</h2>
        <span className="np-section-count">{count}</span>
      </div>
      <div className="np-section-body">
        {count > 0 ? children : (
          <div className="np-empty">
            <Bell size={26} strokeWidth={1.5} />
            <span>{emptyText}</span>
          </div>
        )}
      </div>
    </section>
  )
}
