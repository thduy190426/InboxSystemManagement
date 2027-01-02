import '../../styles/core/public-pages.css'
import { useCallback, useEffect, useState, type MouseEvent } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Database,
  HardDrive,
  Loader2,
  Radio,
  RefreshCw,
  Server,
  Wrench,
  XCircle,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'
import { apiFetch } from '../../services/api/apiClient'

type ComponentState = 'operational' | 'degraded' | 'outage' | 'disabled'

type LiveSystemStatusPayload = {
  status?: 'operational' | 'maintenance' | 'degraded'
  uptimeSeconds?: number
  checkedAt?: string
  components?: {
    api?: ComponentState
    database?: ComponentState
    redis?: ComponentState
    realtime?: ComponentState
    media?: ComponentState
  }
  settings?: {
    maintenanceMode?: boolean
    maintenanceMessage?: string
    allowRegistration?: boolean
  }
}

type StatusPageProps = {
  isAuthenticated?: boolean
  onNavigate?: (path: string) => void
}

function formatUptime(seconds?: number) {
  if (!seconds || seconds < 0) return '—'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h ${mins}m`
  if (hours > 0) return `${hours}h ${mins}m`
  return `${mins}m`
}

export function StatusPage({ isAuthenticated = false, onNavigate }: StatusPageProps) {
  const { t } = useTranslation('common')
  const [data, setData] = useState<LiveSystemStatusPayload | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  const loadStatus = useCallback(async () => {
    setIsLoading(true)
    setError('')
    try {
      const response = await apiFetch('/system/status', { method: 'GET', auth: false })
      const payload = await response.json().catch(() => null)
      if (!response.ok || !payload) {
        throw new Error(t('statusPage.loadError', { defaultValue: 'Không thể kết nối tới máy chủ kiểm tra trạng thái' }))
      }
      setData(payload)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('statusPage.loadError', { defaultValue: 'Không thể kết nối tới máy chủ kiểm tra trạng thái' }),
      )
    } finally {
      setIsLoading(false)
    }
  }, [t])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  const go = (path: string, event?: MouseEvent<HTMLAnchorElement>) => {
    if (onNavigate) {
      event?.preventDefault()
      onNavigate(path)
    }
  }

  const overall = error
    ? 'degraded'
    : data?.settings?.maintenanceMode || data?.status === 'maintenance'
      ? 'maintenance'
      : data?.status || 'operational'

  const getComponentBadge = (state: ComponentState = 'operational') => {
    if (state === 'operational') {
      return {
        cls: 'is-operational',
        icon: CheckCircle2,
        label: t('statusPage.stateOperational', { defaultValue: 'Hoạt động bình thường' }),
      }
    }
    if (state === 'degraded') {
      return {
        cls: 'is-degraded',
        icon: AlertTriangle,
        label: t('statusPage.stateDegraded', { defaultValue: 'Hiệu năng suy giảm' }),
      }
    }
    if (state === 'outage') {
      return {
        cls: 'is-outage',
        icon: XCircle,
        label: t('statusPage.stateOutage', { defaultValue: 'Gián đoạn' }),
      }
    }
    return {
      cls: 'is-disabled',
      icon: Activity,
      label: t('statusPage.stateStandalone', { defaultValue: 'Chế độ đơn nút (tùy chọn)' }),
    }
  }

  const components = [
    {
      key: 'api',
      icon: Server,
      name: t('statusPage.compApi', { defaultValue: 'API Gateway & Xác thực' }),
      state: error ? ('outage' as ComponentState) : (data?.components?.api ?? 'operational'),
    },
    {
      key: 'database',
      icon: Database,
      name: t('statusPage.compDb', { defaultValue: 'Cơ sở dữ liệu MySQL' }),
      state: error ? ('degraded' as ComponentState) : (data?.components?.database ?? 'operational'),
    },
    {
      key: 'realtime',
      icon: Radio,
      name: t('statusPage.compRealtime', { defaultValue: 'Nhắn tin thời gian thực & Tín hiệu cuộc gọi (Socket.IO)' }),
      state: error ? ('degraded' as ComponentState) : (data?.components?.realtime ?? 'operational'),
    },
    {
      key: 'redis',
      icon: Activity,
      name: t('statusPage.compRedis', { defaultValue: 'Redis Adapter & Bộ nhớ đệm đa nút' }),
      state: error ? ('disabled' as ComponentState) : (data?.components?.redis ?? 'disabled'),
    },
    {
      key: 'media',
      icon: HardDrive,
      name: t('statusPage.compMedia', { defaultValue: 'Lưu trữ Ảnh, Video & Hóa đơn PDF' }),
      state: error ? ('degraded' as ComponentState) : (data?.components?.media ?? 'operational'),
    },
  ]

  return (
    <div className="pub-shell">
      <header className="pub-nav">
        <div className="pub-nav__inner pub-nav__inner--compact">
          <a className="pub-brand" href={isAuthenticated ? '/chat' : '/'} onClick={(e) => go(isAuthenticated ? '/chat' : '/', e)}>
            <span className="pub-brand__logo" aria-hidden="true">
              <img src="/Favicon.png" alt="" width={22} height={22} />
            </span>
            <span>TDuyyMessage Status</span>
          </a>
          <div className="pub-nav__actions">
            <AuthLanguageSwitcher />
            <a
              className="pub-btn pub-btn--ghost"
              href={isAuthenticated ? '/chat' : '/'}
              onClick={(e) => go(isAuthenticated ? '/chat' : '/', e)}
            >
              <ArrowLeft size={14} />
              <span>{t('pricing.backToApp', { defaultValue: 'Quay lại' })}</span>
            </a>
          </div>
        </div>
      </header>

      <main className="pub-container" style={{ maxWidth: 860, paddingTop: 36, paddingBottom: 40 }}>
        <div
          className={`pub-status-banner${
            overall === 'maintenance' ? ' is-maintenance' : overall === 'degraded' ? ' is-degraded' : ''
          }`}
          role="status"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            {overall === 'maintenance' ? (
              <Wrench size={26} color="#d97706" />
            ) : overall === 'degraded' ? (
              <AlertTriangle size={26} color="#dc2626" />
            ) : (
              <CheckCircle2 size={26} color="#10b981" />
            )}
            <div>
              <h1 style={{ margin: 0, fontSize: '1.3rem' }}>
                {overall === 'maintenance'
                  ? t('statusPage.bannerMaintenance', { defaultValue: 'Hệ thống đang bảo trì định kỳ' })
                  : overall === 'degraded'
                    ? t('statusPage.bannerDegraded', { defaultValue: 'Một số thành phần đang gặp sự cố' })
                    : t('statusPage.bannerOperational', { defaultValue: 'Tất cả hệ thống đang hoạt động bình thường' })}
              </h1>
              <p style={{ margin: '4px 0 0', fontSize: '0.86rem', opacity: 0.85 }}>
                {error ||
                  data?.settings?.maintenanceMessage ||
                  t('statusPage.uptimeSummary', {
                    uptime: formatUptime(data?.uptimeSeconds),
                    defaultValue: `Thời gian hoạt động liên tục: ${formatUptime(data?.uptimeSeconds)}`,
                  })}
              </p>
            </div>
          </div>

          <button
            type="button"
            className="pub-btn pub-btn--ghost"
            disabled={isLoading}
            onClick={() => void loadStatus()}
          >
            {isLoading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
            <span>{t('statusPage.refreshBtn', { defaultValue: 'Kiểm tra lại' })}</span>
          </button>
        </div>

        <div className="pub-status-list">
          {components.map((comp) => {
            const Icon = comp.icon
            const badge = getComponentBadge(comp.state)
            const BadgeIcon = badge.icon
            return (
              <div className="pub-status-row" key={comp.key}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <Icon size={18} style={{ opacity: 0.78 }} />
                  <strong style={{ fontSize: '0.94rem' }}>{comp.name}</strong>
                </div>
                <span className={`pub-status-pill ${badge.cls}`}>
                  <BadgeIcon size={14} />
                  <span>{badge.label}</span>
                </span>
              </div>
            )
          })}
        </div>

        <div style={{ marginTop: 24, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, fontSize: '0.84rem', opacity: 0.78 }}>
          <span>
            {data?.checkedAt
              ? t('statusPage.lastChecked', {
                  time: new Date(data.checkedAt).toLocaleTimeString(),
                  defaultValue: `Cập nhật lúc ${new Date(data.checkedAt).toLocaleTimeString()}`,
                })
              : ''}
          </span>
          <a href="/help" style={{ color: 'var(--primary, #14b8a6)', fontWeight: 600 }} onClick={(e) => go('/help', e)}>
            {t('statusPage.reportIssueLink', { defaultValue: 'Gặp sự cố? Gửi phiếu hỗ trợ →' })}
          </a>
        </div>
      </main>
    </div>
  )
}
