import { Suspense, lazy } from 'react'
import { AlertCircle, BarChart3, CheckCircle2, MessageSquare, PieChart, Radio, Users } from 'lucide-react'
import type { AdminStats } from '../../../services/api/adminApi'
import { formatNumber } from './AdminUtils'

const TrendLineChart = lazy(() => import('./AdminCharts').then((m) => ({ default: m.TrendLineChart })))
const DistributionChart = lazy(() => import('./AdminCharts').then((m) => ({ default: m.DistributionChart })))

function getTimeSubtitle(timeFilter: string, t: any) {
  if (timeFilter === '7days') return t('last7DaysLabel', { defaultValue: '7 ngày gần nhất' })
  if (timeFilter === '30days') return t('last30DaysLabel', { defaultValue: '30 ngày gần nhất' })
  return t('allTimeLabel', { defaultValue: '90 ngày gần nhất' })
}

type AdminDashboardTabProps = {
  stats: AdminStats
  isStatsLoading: boolean
  timeFilter: string
  t: any
}

export function AdminDashboardTab({ stats, isStatsLoading, timeFilter, t }: AdminDashboardTabProps) {
  return (
    <div className="admin-tab-pane admin-tab-dashboard">
      <div className="admin-dashboard-cards">
        <div className="stat-card">
          <div className="stat-icon users-icon"><Users size={24} /></div>
          <div className="stat-info">
            <h3>{t('totalUsersTitle')}</h3>
            <div className="stat-value">
              {isStatsLoading ? (
                <span className="skeleton skeleton-text" style={{ display: 'block', width: '80px', height: '28px', marginTop: '4px' }} />
              ) : (
                formatNumber(stats.totalUsers)
              )}
            </div>
            <span className="stat-trend positive">
              {isStatsLoading ? (
                <span className="skeleton skeleton-text" style={{ display: 'inline-block', width: '120px', height: '14px', marginTop: '4px' }} />
              ) : (
                t('suspendedCount', { count: formatNumber(stats.suspendedUsers) })
              )}
            </span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon active-icon"><CheckCircle2 size={24} /></div>
          <div className="stat-info">
            <h3>{t('unlockedUsersTitle')}</h3>
            <div className="stat-value">
              {isStatsLoading ? (
                <span className="skeleton skeleton-text" style={{ display: 'block', width: '80px', height: '28px', marginTop: '4px' }} />
              ) : (
                formatNumber(stats.activeUsers)
              )}
            </div>
            <span className="stat-trend positive">
              {isStatsLoading ? (
                <span className="skeleton skeleton-text" style={{ display: 'inline-block', width: '100px', height: '14px', marginTop: '4px' }} />
              ) : (
                t('unlockedStatusSubtitle', { defaultValue: 'Hoạt động bình thường' })
              )}
            </span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon online-icon"><Radio size={24} /></div>
          <div className="stat-info">
            <h3>{t('onlineUsersTitle', { defaultValue: 'Đang trực tuyến' })}</h3>
            <div className="stat-value">
              {isStatsLoading ? (
                <span className="skeleton skeleton-text" style={{ display: 'block', width: '80px', height: '28px', marginTop: '4px' }} />
              ) : (
                formatNumber(stats.onlineUsers)
              )}
            </div>
            <span className="stat-trend positive">
              {isStatsLoading ? (
                <span className="skeleton skeleton-text" style={{ display: 'inline-block', width: '100px', height: '14px', marginTop: '4px' }} />
              ) : (
                t('onlineCount', { count: formatNumber(stats.onlineUsers) as unknown as number })
              )}
            </span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon alert-icon"><AlertCircle size={24} /></div>
          <div className="stat-info">
            <h3>{t('systemAlertsTitle')}</h3>
            <div className="stat-value">
              {isStatsLoading ? (
                <span className="skeleton skeleton-text" style={{ display: 'block', width: '80px', height: '28px', marginTop: '4px' }} />
              ) : (
                formatNumber(stats.alertCount)
              )}
            </div>
            <span className="stat-trend negative">
              {isStatsLoading ? (
                <span className="skeleton skeleton-text" style={{ display: 'inline-block', width: '60px', height: '14px', marginTop: '4px' }} />
              ) : (
                t('needsAction')
              )}
            </span>
          </div>
        </div>
      </div>

      <Suspense fallback={<div className="admin-chart-placeholder">{t('chartLoading')}</div>}>
        <div className="admin-chart-grid">
          <section className="admin-chart-panel admin-chart-panel-wide">
            <div className="admin-chart-header">
              <div>
                <h2>
                  <BarChart3 size={18} />
                  {t('newUsersLabel')}
                </h2>
                <p>{getTimeSubtitle(timeFilter, t)}</p>
              </div>
              <strong>{formatNumber(stats.userGrowth.reduce((sum, point) => sum + point.value, 0))}</strong>
            </div>
            <TrendLineChart t={t} data={stats.userGrowth} isLoading={isStatsLoading} tone="primary" />
          </section>

          <section className="admin-chart-panel admin-chart-panel-wide">
            <div className="admin-chart-header">
              <div>
                <h2>
                  <MessageSquare size={18} />
                  {t('messageVolumeLabel')}
                </h2>
                <p>{getTimeSubtitle(timeFilter, t)}</p>
              </div>
              <strong>{formatNumber(stats.messageVolume.reduce((sum, point) => sum + point.value, 0))}</strong>
            </div>
            <TrendLineChart t={t} data={stats.messageVolume} isLoading={isStatsLoading} tone="blue" />
          </section>

          <section className="admin-chart-panel">
            <div className="admin-chart-header">
              <div>
                <h2>
                  <PieChart size={18} />
                  {t('roleDistributionTitle')}
                </h2>
                <p>{t('userDistributionLabel')}</p>
              </div>
            </div>
            <DistributionChart t={t} data={stats.roleDistribution} isLoading={isStatsLoading} tone="primary" />
          </section>

          <section className="admin-chart-panel">
            <div className="admin-chart-header">
              <div>
                <h2>
                  <AlertCircle size={18} />
                  {t('reportStatusTitle')}
                </h2>
                <p>{t('allReportsLabel')}</p>
              </div>
            </div>
            <DistributionChart t={t} data={stats.reportStatusDistribution} isLoading={isStatsLoading} tone="orange" />
          </section>

          <section className="admin-chart-panel">
            <div className="admin-chart-header">
              <div>
                <h2>
                  <Users size={18} />
                  {t('conversationTypesTitle')}
                </h2>
                <p>{t('conversationTypesLabel')}</p>
              </div>
            </div>
            <DistributionChart t={t} data={stats.conversationDistribution} isLoading={isStatsLoading} tone="blue" />
          </section>
        </div>
      </Suspense>
    </div>
  )
}
