import { Cake, CalendarHeart, MessageCircleHeart } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { UpcomingMilestone } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { NotificationSection } from './NotificationSection'

type MilestoneHighlightsCardProps = {
  milestones: UpcomingMilestone[]
  onOpenConversation: (conversationId: string) => void
  onOpenContacts: () => void
}

function formatShortDayMonth(isoDate: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(isoDate || ''))
  if (!match) return isoDate
  return `${match[2]}/${match[1]}`
}

export function MilestoneHighlightsCard({
  milestones,
  onOpenConversation,
  onOpenContacts,
}: MilestoneHighlightsCardProps) {
  const { t } = useTranslation('notifications')

  if (!milestones || milestones.length === 0) {
    return null
  }

  return (
    <NotificationSection
      icon={<Cake size={15} />}
      title={t('upcomingMilestonesTitle', { defaultValue: 'Sự kiện & Cột mốc sắp tới' })}
      count={milestones.length}
      emptyText=""
    >
      <div className="np-milestones-list">
        {milestones.map((item) => {
          const isBirthday = item.eventType === 'birthday'
          const shortDate = formatShortDayMonth(item.eventDate)
          const whenLabel =
            item.daysUntil === 0
              ? t('milestoneTodayBadge', { defaultValue: 'Hôm nay' })
              : t('milestoneInDaysBadge', {
                  count: item.daysUntil,
                  defaultValue: `Còn ${item.daysUntil} ngày`,
                })

          const desc = isBirthday
            ? t('upcomingBirthdayDesc', {
                date: shortDate,
                defaultValue: `Sinh nhật (${shortDate})`,
              })
            : t('upcomingAnniversaryDesc', {
                years: item.yearsCount || 1,
                date: shortDate,
                defaultValue: `Kỷ niệm ${item.yearsCount || 1} năm kết bạn (${shortDate})`,
              })

          return (
            <div
              key={`${item.eventType}-${item.peerUserId}-${item.milestoneYear}`}
              className={`np-row np-milestone-row${item.daysUntil === 0 ? ' is-today' : ''}`}
            >
              <div className="np-milestone-main">
                <div className="np-row-avatar">
                  <AvatarFallback name={item.peerName} src={item.peerAvatarUrl} />
                  <span
                    className={`np-milestone-type-dot ${isBirthday ? 'is-birthday' : 'is-anniversary'}`}
                    aria-hidden="true"
                  >
                    {isBirthday ? <Cake size={10} /> : <CalendarHeart size={10} />}
                  </span>
                </div>
                <div className="np-row-content">
                  <div className="np-milestone-head-row">
                    <strong>{item.peerName}</strong>
                    <span className={`np-milestone-when${item.daysUntil === 0 ? ' is-today' : ''}`}>
                      {whenLabel}
                    </span>
                  </div>
                  <span>{desc}</span>
                </div>
              </div>

              <div className="np-row-actions">
                <button
                  type="button"
                  className="np-toolbar-btn np-toolbar-btn--primary np-milestone-wish-btn"
                  onClick={() => {
                    if (item.directConversationId) {
                      onOpenConversation(item.directConversationId)
                    } else {
                      onOpenContacts()
                    }
                  }}
                >
                  <MessageCircleHeart size={14} />
                  <span>{t('sendWishesBtn', { defaultValue: 'Gửi lời chúc' })}</span>
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </NotificationSection>
  )
}
