import { useCallback, useEffect, useRef, useState } from 'react'
import {
  FileText,
  Search,
  Filter,
  Download,
  Loader2,
  RefreshCw,
  Shield,
  Lock,
  Unlock,
  Trash2,
  Edit3,
  Flag,
  Settings,
  ToggleLeft,
  ToggleRight,
  CheckCircle,
  UserPlus,
  LogOut,
  ShieldCheck,
  UserX,
} from 'lucide-react'
import {
  type AdminAuditLog,
  type AdminUsersPagination,
  fetchAdminAuditLogs,
  fetchAdminSystemSettings,
  updateAdminSystemSettings,
} from '../../../services/api/adminApi'
import { exportToCSV } from '../../../utils/exportUtils'
import {
  formatAuditDetailsText,
  formatLastLogin,
  formatNumber,
  getAuditDetailEntries,
  getErrorMessage,
} from './AdminUtils'
import { useTranslation } from 'react-i18next'

type AdminAuditLogsTabProps = {
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

const AUDIT_PAGE_SIZE = 25

export function AdminAuditLogsTab({ pushToast }: AdminAuditLogsTabProps) {
  const { t } = useTranslation('admin')
  const [logs, setLogs] = useState<AdminAuditLog[]>([])
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState<AdminUsersPagination>({
    page: 1,
    limit: AUDIT_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  })
  const [isLoading, setIsLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [actionFilter, setActionFilter] = useState<string>('all')

  const [maintenanceMode, setMaintenanceMode] = useState<boolean>(false)
  const [allowRegistration, setAllowRegistration] = useState<boolean>(true)
  const [autoModeration, setAutoModeration] = useState<boolean>(true)
  const [isSavingSetting, setIsSavingSetting] = useState(false)

  const settingsRef = useRef({ maintenanceMode, allowRegistration, autoModeration })
  settingsRef.current = { maintenanceMode, allowRegistration, autoModeration }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim())
      setPage(1)
    }, 350)
    return () => window.clearTimeout(timer)
  }, [searchQuery])

  const loadLogs = useCallback(async () => {
    setIsLoading(true)
    try {
      const data = await fetchAdminAuditLogs({
        page,
        limit: AUDIT_PAGE_SIZE,
        action: actionFilter,
        search: debouncedSearch,
      })
      setLogs(data.logs || [])
      if (data.pagination) {
        setPagination(data.pagination)
      }
    } catch (err) {
      pushToast?.(getErrorMessage(err, t('auditLoadErr', { defaultValue: 'Không thể tải nhật ký hoạt động!' })), 'error')
      setLogs([])
    } finally {
      setIsLoading(false)
    }
  }, [actionFilter, debouncedSearch, page, pushToast, t])

  useEffect(() => {
    void loadLogs()
  }, [loadLogs])

  useEffect(() => {
    fetchAdminSystemSettings()
      .then((res) => {
        if (res?.settings) {
          setMaintenanceMode(res.settings.maintenanceMode)
          setAllowRegistration(res.settings.allowRegistration)
          setAutoModeration(res.settings.autoModeration)
        }
      })
      .catch(() => undefined)

    const onSystemSettingsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ settings?: Partial<typeof settingsRef.current> }>).detail
      if (!detail?.settings) return
      if (detail.settings.maintenanceMode !== undefined) {
        setMaintenanceMode(Boolean(detail.settings.maintenanceMode))
      }
      if (detail.settings.allowRegistration !== undefined) {
        setAllowRegistration(Boolean(detail.settings.allowRegistration))
      }
      if (detail.settings.autoModeration !== undefined) {
        setAutoModeration(Boolean(detail.settings.autoModeration))
      }
    }
    window.addEventListener('system:settings-updated', onSystemSettingsUpdated)
    return () => window.removeEventListener('system:settings-updated', onSystemSettingsUpdated)
  }, [])

  const handleToggle = async (
    key: 'maintenanceMode' | 'allowRegistration' | 'autoModeration',
    label: string,
  ) => {
    if (isSavingSetting) return
    const currentSettings = settingsRef.current
    const nextSettings = {
      ...currentSettings,
      [key]: !currentSettings[key],
    }

    setMaintenanceMode(nextSettings.maintenanceMode)
    setAllowRegistration(nextSettings.allowRegistration)
    setAutoModeration(nextSettings.autoModeration)
    setIsSavingSetting(true)

    try {
      const response = await updateAdminSystemSettings(nextSettings)
      const confirmed = response?.settings || nextSettings
      setMaintenanceMode(confirmed.maintenanceMode)
      setAllowRegistration(confirmed.allowRegistration)
      setAutoModeration(confirmed.autoModeration)
      window.dispatchEvent(new CustomEvent('system:settings-updated', { detail: { settings: confirmed } }))
      pushToast?.(t('settingUpdated', { setting: label }), 'info')
      void loadLogs()
    } catch (error) {
      setMaintenanceMode(currentSettings.maintenanceMode)
      setAllowRegistration(currentSettings.allowRegistration)
      setAutoModeration(currentSettings.autoModeration)
      pushToast?.(
        getErrorMessage(error, t('settingUpdateErr', { defaultValue: 'Không thể lưu cấu hình hệ thống!' })),
        'error',
      )
    } finally {
      setIsSavingSetting(false)
    }
  }

  const handleExportCSV = () => {
    const headers = [
      'ID',
      t('colAdmin'),
      'Admin ID',
      t('colAction'),
      t('colTarget'),
      t('colDetails'),
      t('colIpAddress', { defaultValue: 'Địa chỉ IP' }),
      t('colTime'),
    ]
    const data = logs.map((l) => [
      l.id,
      l.adminName,
      l.adminId,
      l.action,
      `${l.targetType}:${l.targetId || ''}`,
      formatAuditDetailsText(l.details, t),
      l.ipAddress || '',
      l.createdAt,
    ])
    exportToCSV('admin_audit_logs.csv', headers, data)
    pushToast?.(t('exportAuditCSV'), 'info')
  }

  const renderActionBadge = (action: string) => {
    switch (action) {
      case 'create_user':
        return (
          <span className="audit-action-badge unlock">
            <UserPlus size={12} />
            {t('auditActionCreateUser', { defaultValue: 'Tạo user' })}
          </span>
        )
      case 'lock_user':
        return (
          <span className="audit-action-badge lock">
            <Lock size={12} />
            {t('auditActionLockUser', { defaultValue: 'Khóa user' })}
          </span>
        )
      case 'unlock_user':
        return (
          <span className="audit-action-badge unlock">
            <Unlock size={12} />
            {t('auditActionUnlockUser', { defaultValue: 'Mở khóa user' })}
          </span>
        )
      case 'delete_user':
        return (
          <span className="audit-action-badge delete">
            <Trash2 size={12} />
            {t('auditActionDeleteUser', { defaultValue: 'Xóa user' })}
          </span>
        )
      case 'update_user':
        return (
          <span className="audit-action-badge update">
            <Edit3 size={12} />
            {t('auditActionUpdateUser', { defaultValue: 'Cập nhật user' })}
          </span>
        )
      case 'revoke_sessions':
        return (
          <span className="audit-action-badge lock">
            <LogOut size={12} />
            {t('auditActionRevokeSessions', { defaultValue: 'Thu hồi phiên' })}
          </span>
        )
      case 'resolve_report':
        return (
          <span className="audit-action-badge report">
            <Flag size={12} />
            {t('auditActionResolveReport', { defaultValue: 'Duyệt báo cáo tin nhắn' })}
          </span>
        )
      case 'resolve_user_report':
        return (
          <span className="audit-action-badge report">
            <UserX size={12} />
            {t('auditActionResolveUserReport', { defaultValue: 'Duyệt báo cáo user' })}
          </span>
        )
      case 'update_moderation':
        return (
          <span className="audit-action-badge update">
            <ShieldCheck size={12} />
            {t('auditActionUpdateModeration', { defaultValue: 'Cấu hình kiểm duyệt' })}
          </span>
        )
      case 'update_settings':
        return (
          <span className="audit-action-badge generic">
            <Settings size={12} />
            {t('auditActionUpdateSettings', { defaultValue: 'Cấu hình hệ thống' })}
          </span>
        )
      default:
        return (
          <span className="audit-action-badge generic">
            <Shield size={12} />
            {action}
          </span>
        )
    }
  }

  return (
    <div className="admin-audit-container">
      <div className="admin-content-section admin-settings-section">
        <div className="section-header">
          <div>
            <h2>
              <Settings size={20} />
              {t('systemSettingsTitle')}
            </h2>
            <p className="section-subtitle">{t('systemSettingsSubtitle')}</p>
          </div>
        </div>

        <div className="admin-settings-grid">
          <div className="admin-setting-card">
            <div className="setting-info">
              <h4>{t('maintenanceMode')}</h4>
              <p>{t('maintenanceModeDesc')}</p>
            </div>
            <button
              type="button"
              disabled={isSavingSetting}
              aria-pressed={maintenanceMode}
              aria-label={t('maintenanceMode')}
              className={`toggle-btn ${maintenanceMode ? 'active' : ''}`}
              onClick={() => void handleToggle('maintenanceMode', t('maintenanceMode'))}
            >
              {maintenanceMode ? (
                <ToggleRight size={28} className="text-warning" />
              ) : (
                <ToggleLeft size={28} className="text-muted" />
              )}
            </button>
          </div>

          <div className="admin-setting-card">
            <div className="setting-info">
              <h4>{t('allowRegistration')}</h4>
              <p>{t('allowRegistrationDesc')}</p>
            </div>
            <button
              type="button"
              disabled={isSavingSetting}
              aria-pressed={allowRegistration}
              aria-label={t('allowRegistration')}
              className={`toggle-btn ${allowRegistration ? 'active' : ''}`}
              onClick={() => void handleToggle('allowRegistration', t('allowRegistration'))}
            >
              {allowRegistration ? (
                <ToggleRight size={28} className="text-success" />
              ) : (
                <ToggleLeft size={28} className="text-muted" />
              )}
            </button>
          </div>

          <div className="admin-setting-card">
            <div className="setting-info">
              <h4>{t('autoModeration')}</h4>
              <p>{t('autoModerationDesc')}</p>
            </div>
            <button
              type="button"
              disabled={isSavingSetting}
              aria-pressed={autoModeration}
              aria-label={t('autoModeration')}
              className={`toggle-btn ${autoModeration ? 'active' : ''}`}
              onClick={() => void handleToggle('autoModeration', t('autoModeration'))}
            >
              {autoModeration ? (
                <ToggleRight size={28} className="text-primary" />
              ) : (
                <ToggleLeft size={28} className="text-muted" />
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="admin-content-section admin-audit-section">
        <div className="section-header">
          <div>
            <h2>
              <FileText size={20} />
              {t('auditLogsTitle')}
            </h2>
            <p className="section-subtitle">{t('auditLogsSubtitle')}</p>
          </div>

          <div className="audit-toolbar">
            <div className="audit-search-wrap">
              <Search size={16} className="search-icon" />
              <input
                type="text"
                placeholder={t('searchAuditPlaceholder', { defaultValue: 'Tìm theo admin, chi tiết, IP...' })}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="audit-filter-wrap">
              <Filter size={15} />
              <select
                value={actionFilter}
                onChange={(e) => {
                  setActionFilter(e.target.value)
                  setPage(1)
                }}
              >
                <option value="all">{t('filterAllActions')}</option>
                <option value="create_user">{t('auditActionCreateUser', { defaultValue: 'Tạo tài khoản' })}</option>
                <option value="update_user">{t('auditActionUpdateUser', { defaultValue: 'Cập nhật thông tin' })}</option>
                <option value="lock_user">{t('auditActionLockUser', { defaultValue: 'Khóa tài khoản' })}</option>
                <option value="unlock_user">{t('auditActionUnlockUser', { defaultValue: 'Mở khóa tài khoản' })}</option>
                <option value="delete_user">{t('auditActionDeleteUser', { defaultValue: 'Xóa tài khoản' })}</option>
                <option value="revoke_sessions">{t('auditActionRevokeSessions', { defaultValue: 'Thu hồi phiên' })}</option>
                <option value="resolve_report">{t('auditActionResolveReport', { defaultValue: 'Xử lý báo cáo tin nhắn' })}</option>
                <option value="resolve_user_report">{t('auditActionResolveUserReport', { defaultValue: 'Xử lý báo cáo user' })}</option>
                <option value="update_moderation">{t('auditActionUpdateModeration', { defaultValue: 'Cấu hình kiểm duyệt' })}</option>
                <option value="update_settings">{t('auditActionUpdateSettings', { defaultValue: 'Cấu hình hệ thống' })}</option>
              </select>
            </div>

            <button
              type="button"
              className="btn-secondary audit-btn"
              onClick={handleExportCSV}
              disabled={isLoading || logs.length === 0}
            >
              <Download size={15} />
              {t('exportCSVBtn')}
            </button>

            <button
              type="button"
              className="btn-secondary audit-btn"
              onClick={() => void loadLogs()}
              disabled={isLoading}
            >
              {isLoading ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <RefreshCw size={15} />
              )}
              {t('refreshBtn')}
            </button>
          </div>
        </div>

        <div className="admin-table-wrapper">
          <table className="admin-table audit-table">
            <thead>
              <tr>
                <th>{t('colAdmin')}</th>
                <th>{t('colAction')}</th>
                <th>{t('colTarget')}</th>
                <th>{t('colDetails')}</th>
                <th>{t('colIpAddress', { defaultValue: 'Địa chỉ IP' })}</th>
                <th>{t('colTime')}</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="skeleton-row">
                    <td><div className="skeleton skeleton-text" style={{ width: '120px', height: '16px' }} /></td>
                    <td><div className="skeleton skeleton-text" style={{ width: '90px', height: '24px', borderRadius: '12px' }} /></td>
                    <td><div className="skeleton skeleton-text" style={{ width: '80px', height: '16px' }} /></td>
                    <td><div className="skeleton skeleton-text" style={{ width: '220px', height: '16px' }} /></td>
                    <td><div className="skeleton skeleton-text" style={{ width: '80px', height: '16px' }} /></td>
                    <td><div className="skeleton skeleton-text" style={{ width: '100px', height: '16px' }} /></td>
                  </tr>
                ))
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className="admin-empty-row">
                      <FileText size={32} />
                      <p>{t('noAuditLogs')}</p>
                    </div>
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const detailEntries = getAuditDetailEntries(log.details, t)
                  return (
                    <tr key={log.id}>
                      <td data-label={t('colAdmin')}>
                        <div className="audit-admin-cell">
                          <div className="admin-badge-circle">
                            <CheckCircle size={14} />
                          </div>
                          <div>
                            <strong>{log.adminName}</strong>
                            <span className="text-muted">ID: {log.adminId}</span>
                          </div>
                        </div>
                      </td>
                      <td data-label={t('colAction')}>{renderActionBadge(log.action)}</td>
                      <td data-label={t('colTarget')}>
                        <span className="audit-target-pill">
                          {log.targetType} {log.targetId ? `#${log.targetId}` : ''}
                        </span>
                      </td>
                      <td className="audit-details-cell" data-label={t('colDetails')}>
                        {detailEntries && detailEntries.length > 0 ? (
                          <div className="audit-detail-chips">
                            {detailEntries.map((entry) => (
                              <span
                                key={entry.key}
                                className={`audit-detail-chip tone-${entry.tone || 'neutral'}`}
                              >
                                <strong>{entry.label}:</strong> {entry.value}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="audit-details-text">{log.details || '—'}</span>
                        )}
                      </td>
                      <td
                        className="audit-ip-cell text-muted"
                        data-label={t('colIpAddress', { defaultValue: 'Địa chỉ IP' })}
                      >
                        <code>{log.ipAddress || '—'}</code>
                      </td>
                      <td className="audit-time-cell text-muted" data-label={t('colTime')}>
                        {log.createdAt ? formatLastLogin(log.createdAt, t) : '—'}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="admin-pagination">
          <span>
            {isLoading
              ? t('loadingTxt')
              : t('auditLogsCount', {
                  defaultValue: '{{count}} bản ghi',
                  count: formatNumber(pagination.total) as unknown as number,
                })}
          </span>
          <div>
            <button
              disabled={isLoading || page <= 1}
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              {t('prevBtn')}
            </button>
            <span>
              {t('pageIndicator', { page: pagination.page, totalPages: pagination.totalPages })}
            </span>
            <button
              disabled={isLoading || page >= pagination.totalPages}
              type="button"
              onClick={() => setPage((p) => p + 1)}
            >
              {t('nextBtn')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
