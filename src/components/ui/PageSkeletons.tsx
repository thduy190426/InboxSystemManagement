import { useTranslation } from 'react-i18next'
import { Skeleton } from './Skeleton'

function SkeletonBlock({
  className = '',
  height,
  width = '100%',
  radius,
}: {
  className?: string
  height: number | string
  width?: number | string
  radius?: number | string
}) {
  return (
    <Skeleton
      variant="rectangular"
      width={width}
      height={height}
      className={`lazy-shimmer ${className}`}
      style={radius !== undefined ? { borderRadius: radius } : undefined}
    />
  )
}

function SkeletonText({
  className = '',
  height = 14,
  width = '100%',
}: {
  className?: string
  height?: number | string
  width?: number | string
}) {
  return <Skeleton variant="text" width={width} height={height} className={`lazy-shimmer ${className}`} />
}

function SkeletonCircle({
  size = 40,
  className = '',
}: {
  size?: number
  className?: string
}) {
  return <Skeleton variant="circular" width={size} height={size} className={`lazy-shimmer ${className}`} />
}

export function ContactsSkeleton() {
  const { t } = useTranslation('common')
  return (
    <div className="lazy-page-skeleton lazy-contacts-skeleton" role="status" aria-busy="true" aria-label={t('skeleton.contacts', { defaultValue: 'Đang tải danh bạ' })}>
      <div className="lazy-shell">
        <div className="lazy-card lazy-hero-card">
          <div className="lazy-hero-row">
            <div className="lazy-col-gap">
              <SkeletonBlock width={84} height={22} radius={999} />
              <SkeletonText width={240} height={28} />
              <SkeletonText width={180} height={14} />
            </div>
            <div className="lazy-row-gap">
              <SkeletonBlock width={116} height={36} radius={10} />
              <SkeletonBlock width={110} height={36} radius={10} />
            </div>
          </div>
          <div className="lazy-tabs-row">
            {Array.from({ length: 5 }).map((_, i) => (
              <SkeletonBlock key={i} width={104} height={34} radius={10} />
            ))}
          </div>
        </div>

        <SkeletonBlock height={48} radius={14} />

        <div className="lazy-chips-row">
          <SkeletonBlock width={90} height={32} radius={999} />
          <SkeletonBlock width={120} height={32} radius={999} />
          <SkeletonBlock width={140} height={32} radius={999} />
        </div>

        <div className="lazy-card">
          <div className="lazy-section-grid">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="lazy-subcard">
                <div className="lazy-row-gap-center">
                  <SkeletonCircle size={48} />
                  <div className="lazy-flex-1 lazy-col-gap-sm">
                    <SkeletonText width="62%" height={15} />
                    <SkeletonText width="44%" height={12} />
                  </div>
                </div>
                <div className="lazy-row-gap">
                  <SkeletonBlock height={34} radius={10} />
                  <SkeletonBlock height={34} radius={10} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export function ProfileSkeleton() {
  const { t } = useTranslation('common')
  return (
    <div className="lazy-page-skeleton lazy-profile-skeleton" role="status" aria-busy="true" aria-label={t('skeleton.profile', { defaultValue: 'Đang tải trang cá nhân' })}>
      <div className="lazy-shell lazy-shell--narrow">
        <div className="lazy-card lazy-profile-card">
          <SkeletonBlock height={210} radius={0} className="lazy-cover-block" />
          <div className="lazy-profile-meta">
            <div className="lazy-profile-avatar-slot">
              <SkeletonCircle size={112} />
            </div>
            <div className="lazy-flex-1 lazy-col-gap-sm">
              <SkeletonText width="46%" height={26} />
              <SkeletonText width="30%" height={14} />
              <SkeletonText width="68%" height={14} />
            </div>
            <div className="lazy-row-gap">
              <SkeletonBlock width={118} height={36} radius={10} />
              <SkeletonBlock width={104} height={36} radius={10} />
            </div>
          </div>
          <div className="lazy-tabs-row">
            <SkeletonBlock width={96} height={34} radius={10} />
            <SkeletonBlock width={96} height={34} radius={10} />
            <SkeletonBlock width={96} height={34} radius={10} />
            <SkeletonBlock width={96} height={34} radius={10} />
          </div>
        </div>

        <div className="lazy-card lazy-col-gap">
          <div className="lazy-row-gap-center">
            <SkeletonCircle size={40} />
            <SkeletonBlock height={42} radius={999} className="lazy-flex-1" />
          </div>
        </div>

        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="lazy-card lazy-col-gap">
            <div className="lazy-row-gap-center">
              <SkeletonCircle size={42} />
              <div className="lazy-flex-1 lazy-col-gap-sm">
                <SkeletonText width="35%" height={14} />
                <SkeletonText width="22%" height={11} />
              </div>
            </div>
            <SkeletonText width="92%" height={14} />
            <SkeletonText width="74%" height={14} />
            <SkeletonBlock height={190} radius={14} />
          </div>
        ))}
      </div>
    </div>
  )
}

export function ProfileTabSkeleton() {
  const { t } = useTranslation('common')
  return (
    <div className="lazy-tab-skeleton" role="status" aria-busy="true" aria-label={t('skeleton.content', { defaultValue: 'Đang tải nội dung' })}>
      <div className="lazy-card lazy-col-gap">
        <SkeletonText width="36%" height={18} />
        <div className="lazy-section-grid">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="lazy-subcard">
              <div className="lazy-row-gap-center">
                <SkeletonCircle size={42} />
                <div className="lazy-flex-1 lazy-col-gap-sm">
                  <SkeletonText width="65%" height={14} />
                  <SkeletonText width="45%" height={12} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function SettingsSkeleton() {
  const { t } = useTranslation('common')
  return (
    <div className="lazy-page-skeleton lazy-settings-skeleton" role="status" aria-busy="true" aria-label={t('skeleton.settings', { defaultValue: 'Đang tải cài đặt' })}>
      <div className="lazy-shell">
        <div className="lazy-card lazy-hero-card">
          <div className="lazy-col-gap-sm">
            <SkeletonBlock width={82} height={22} radius={999} />
            <SkeletonText width={180} height={28} />
            <SkeletonText width={280} height={14} />
          </div>
          <SkeletonBlock height={42} width="min(560px, 100%)" radius={12} />
        </div>

        <div className="lazy-settings-layout">
          <div className="lazy-card lazy-settings-nav">
            {Array.from({ length: 6 }).map((_, i) => (
              <SkeletonBlock key={i} height={38} radius={10} />
            ))}
          </div>
          <div className="lazy-col-gap lazy-flex-1">
            <div className="lazy-card lazy-col-gap">
              <SkeletonText width="40%" height={18} />
              <div className="lazy-settings-grid">
                {Array.from({ length: 4 }).map((_, i) => (
                  <SkeletonBlock key={i} height={68} radius={12} />
                ))}
              </div>
            </div>
            <div className="lazy-card lazy-col-gap">
              <SkeletonText width="32%" height={18} />
              <SkeletonBlock height={58} radius={12} />
              <SkeletonBlock height={58} radius={12} />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export function AdminSkeleton() {
  const { t } = useTranslation('common')
  return (
    <div className="lazy-page-skeleton lazy-admin-skeleton" role="status" aria-busy="true" aria-label={t('skeleton.admin', { defaultValue: 'Đang tải trang quản trị' })}>
      <div className="lazy-shell lazy-shell--wide">
        <div className="lazy-hero-row">
          <div className="lazy-col-gap-sm">
            <SkeletonText width={220} height={28} />
            <SkeletonText width={160} height={14} />
          </div>
          <SkeletonBlock width={220} height={38} radius={10} />
        </div>

        <div className="lazy-card lazy-tabs-row-compact">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonBlock key={i} width={128} height={36} radius={10} />
          ))}
        </div>

        <div className="lazy-kpi-grid">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="lazy-card lazy-col-gap-sm">
              <SkeletonText width="48%" height={12} />
              <SkeletonText width="38%" height={28} />
              <SkeletonText width="65%" height={11} />
            </div>
          ))}
        </div>

        <AdminTabSkeleton />
      </div>
    </div>
  )
}

export function AdminTabSkeleton() {
  const { t } = useTranslation('common')
  return (
    <div className="lazy-card lazy-admin-tab-skeleton" role="status" aria-busy="true" aria-label={t('skeleton.adminData', { defaultValue: 'Đang tải dữ liệu quản trị' })}>
      <div className="lazy-hero-row">
        <div className="lazy-col-gap-sm">
          <SkeletonText width={200} height={18} />
          <SkeletonText width={290} height={12} />
        </div>
        <div className="lazy-row-gap">
          <SkeletonBlock width={180} height={36} radius={10} />
          <SkeletonBlock width={104} height={36} radius={10} />
          <SkeletonBlock width={94} height={36} radius={10} />
        </div>
      </div>

      <div className="lazy-table-rows">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="lazy-table-row">
            <SkeletonCircle size={34} />
            <SkeletonText width="26%" height={13} />
            <SkeletonText width="18%" height={13} />
            <SkeletonText width="24%" height={13} />
            <SkeletonBlock width={72} height={24} radius={999} />
          </div>
        ))}
      </div>
    </div>
  )
}

export function SearchSkeleton() {
  const { t } = useTranslation('common')
  return (
    <div className="lazy-page-skeleton lazy-search-skeleton" role="status" aria-busy="true" aria-label={t('skeleton.search', { defaultValue: 'Đang tải tìm kiếm' })}>
      <div className="lazy-shell lazy-shell--narrow">
        <div className="lazy-card lazy-col-gap">
          <SkeletonBlock height={44} radius={14} />
          <div className="lazy-tabs-row-compact">
            <SkeletonBlock width={86} height={34} radius={999} />
            <SkeletonBlock width={104} height={34} radius={999} />
            <SkeletonBlock width={92} height={34} radius={999} />
          </div>
        </div>

        <div className="lazy-card lazy-col-gap">
          <SkeletonText width={110} height={16} />
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="lazy-row-gap-center">
              <SkeletonCircle size={44} />
              <div className="lazy-flex-1 lazy-col-gap-sm">
                <SkeletonText width="40%" height={14} />
                <SkeletonText width="26%" height={12} />
              </div>
              <SkeletonBlock width={88} height={32} radius={10} />
            </div>
          ))}
        </div>

        <div className="lazy-card lazy-col-gap">
          <SkeletonText width={96} height={16} />
          <SkeletonText width="88%" height={14} />
          <SkeletonText width="72%" height={14} />
          <SkeletonBlock height={160} radius={12} />
        </div>
      </div>
    </div>
  )
}

export function CallsSkeleton() {
  const { t } = useTranslation('common')
  return (
    <div className="lazy-page-skeleton lazy-calls-skeleton" role="status" aria-busy="true" aria-label={t('skeleton.calls', { defaultValue: 'Đang tải lịch sử cuộc gọi' })}>
      <div className="lazy-shell lazy-shell--narrow">
        <div className="lazy-card lazy-col-gap">
          <div className="lazy-hero-row">
            <div className="lazy-row-gap-center">
              <SkeletonBlock width={44} height={44} radius={13} />
              <div className="lazy-col-gap-sm">
                <SkeletonText width={180} height={22} />
                <SkeletonText width={240} height={13} />
              </div>
            </div>
            <SkeletonBlock width={96} height={38} radius={10} />
          </div>
          <SkeletonBlock height={40} radius={10} />
          <div className="lazy-tabs-row-compact">
            {Array.from({ length: 5 }).map((_, i) => (
              <SkeletonBlock key={i} width={88} height={34} radius={999} />
            ))}
          </div>
        </div>

        <div className="lazy-card lazy-col-gap">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="lazy-row-gap-center">
              <SkeletonCircle size={44} />
              <div className="lazy-flex-1 lazy-col-gap-sm">
                <SkeletonText width={i % 2 === 0 ? '48%' : '36%'} height={14} />
                <SkeletonText width="32%" height={12} />
              </div>
              <div className="lazy-row-gap">
                <SkeletonBlock width={36} height={36} radius={10} />
                <SkeletonBlock width={36} height={36} radius={10} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function NotificationsSkeleton() {
  const { t } = useTranslation('common')
  return (
    <div className="lazy-page-skeleton lazy-notifications-skeleton" role="status" aria-busy="true" aria-label={t('skeleton.notifications', { defaultValue: 'Đang tải thông báo' })}>
      <div className="lazy-shell lazy-shell--narrow">
        <div className="lazy-card lazy-hero-card">
          <div className="lazy-hero-row">
            <div className="lazy-col-gap-sm">
              <SkeletonBlock width={88} height={22} radius={999} />
              <SkeletonText width={190} height={28} />
            </div>
            <SkeletonBlock width={140} height={36} radius={10} />
          </div>
          <div className="lazy-tabs-row">
            <SkeletonBlock width={86} height={32} radius={999} />
            <SkeletonBlock width={96} height={32} radius={999} />
            <SkeletonBlock width={110} height={32} radius={999} />
          </div>
        </div>

        <div className="lazy-card lazy-col-gap">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="lazy-notif-row">
              <SkeletonCircle size={44} />
              <div className="lazy-flex-1 lazy-col-gap-sm">
                <SkeletonText width={i % 2 === 0 ? '72%' : '58%'} height={14} />
                <SkeletonText width="28%" height={11} />
              </div>
              <SkeletonCircle size={10} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
