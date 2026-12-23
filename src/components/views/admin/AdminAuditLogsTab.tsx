import { useCallback, useEffect, useRef, useState } from 'react'
import {
  FileText,
  Search,
  Filter,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Shield,
  Lock,
  Unlock,
  Trash2,
  Edit3,
  Flag,
  Settings,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  UserPlus,
  LogOut,
  ShieldCheck,
  ShieldOff,
  MailCheck,
  LifeBuoy,
  UserX,
} from 'lucide-react'
import {
  type AdminAuditLog,
  type AdminPlatformSystemSettings,
  type AdminUsersPagination,
  fetchAdminAuditLogs,
  fetchAdminSystemSettings,
  updateAdminSystemSettings,
} from '../../../services/api/adminApi'
import { useResizableColumns, type ResizableColumnConfig } from '../../../hooks/ui/useResizableColumns'
import { AdminColGroup, AdminColResizer } from './AdminResizableTableParts'
import { AdminSelect } from './AdminSelect'
import {
  AdminSystemConfigPanel,
  DEFAULT_ADMIN_SYSTEM_SETTINGS,
} from './AdminSystemConfigPanel'

const AUDIT_TABLE_COLUMNS: readonly ResizableColumnConfig[] = [
  { key: 'admin', defaultWidth: 210, minWidth: 150, maxWidth: 360 },
  { key: 'action', defaultWidth: 175, minWidth: 130, maxWidth: 320 },
  { key: 'target', defaultWidth: 175, minWidth: 120, maxWidth: 340 },
  { key: 'details', defaultWidth: 280, minWidth: 180, maxWidth: 560 },
  { key: 'ip', defaultWidth: 135, minWidth: 105, maxWidth: 240 },
  { key: 'time', defaultWidth: 165, minWidth: 120, maxWidth: 260 },
]
import { exportToCSV, exportToExcel } from '../../../utils/exportUtils'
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
  const [isExporting, setIsExporting] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [actionFilter, setActionFilter] = useState<string>('all')

  const [systemSettings, setSystemSettings] = useState<AdminPlatformSystemSettings>(
    DEFAULT_ADMIN_SYSTEM_SETTINGS,
  )
  const [isSavingSetting, setIsSavingSetting] = useState(false)
  const { columnWidths, resizingKey, startResize, resetColumnWidth } = useResizableColumns(
    'admin-audit',
    AUDIT_TABLE_COLUMNS,
  )

  const settingsRef = useRef(systemSettings)
  settingsRef.current = systemSettings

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
          setSystemSettings({ ...DEFAULT_ADMIN_SYSTEM_SETTINGS, ...res.settings })
        }
      })
      .catch(() => undefined)

    const onSystemSettingsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ settings?: Partial<AdminPlatformSystemSettings> }>).detail
      if (!detail?.settings) return
      setSystemSettings((prev) => ({
        ...prev,
        ...detail.settings,
      }))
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
    const nextSettings: AdminPlatformSystemSettings = {
      ...currentSettings,
      [key]: !currentSettings[key],
    }

    setSystemSettings(nextSettings)
    setIsSavingSetting(true)

    try {
      const response = await updateAdminSystemSettings(nextSettings)
      const confirmed = response?.settings
        ? { ...DEFAULT_ADMIN_SYSTEM_SETTINGS, ...response.settings }
        : nextSettings
      setSystemSettings(confirmed)
      window.dispatchEvent(new CustomEvent('system:settings-updated', { detail: { settings: confirmed } }))
      pushToast?.(t('settingUpdated', { setting: label }), 'info')
      void loadLogs()
    } catch (error) {
      setSystemSettings(currentSettings)
      pushToast?.(
        getErrorMessage(error, t('settingUpdateErr', { defaultValue: 'Không thể lưu cấu hình hệ thống!' })),
        'error',
      )
    } finally {
      setIsSavingSetting(false)
    }
  }

  const handleSaveAdvancedSettings = async (partial: Partial<AdminPlatformSystemSettings>) => {
    if (isSavingSetting) return
    const currentSettings = settingsRef.current
    const nextSettings: AdminPlatformSystemSettings = {
      ...currentSettings,
      ...partial,
    }
    setIsSavingSetting(true)
    try {
      const response = await updateAdminSystemSettings(nextSettings)
      const confirmed = response?.settings
        ? { ...DEFAULT_ADMIN_SYSTEM_SETTINGS, ...response.settings }
        : nextSettings
      setSystemSettings(confirmed)
      window.dispatchEvent(new CustomEvent('system:settings-updated', { detail: { settings: confirmed } }))
      pushToast?.(
        t('settingsSavedSuccess', { defaultValue: 'Đã lưu thông số cấu hình hệ thống!' }),
        'info',
      )
      void loadLogs()
    } catch (error) {
      pushToast?.(
        getErrorMessage(error, t('settingUpdateErr', { defaultValue: 'Không thể lưu cấu hình hệ thống!' })),
        'error',
      )
    } finally {
      setIsSavingSetting(false)
    }
  }

  const getAuditActionLabel = (action: string) => {
    switch (action) {
      case 'create_user':
        return t('auditActionCreateUser', { defaultValue: 'Tạo tài khoản' })
      case 'update_user':
        return t('auditActionUpdateUser', { defaultValue: 'Cập nhật thông tin' })
      case 'lock_user':
        return t('auditActionLockUser', { defaultValue: 'Khóa tài khoản' })
      case 'unlock_user':
        return t('auditActionUnlockUser', { defaultValue: 'Mở khóa tài khoản' })
      case 'delete_user':
        return t('auditActionDeleteUser', { defaultValue: 'Xóa tài khoản' })
      case 'revoke_sessions':
        return t('auditActionRevokeSessions', { defaultValue: 'Thu hồi phiên' })
      case 'resolve_report':
        return t('auditActionResolveReport', { defaultValue: 'Xử lý báo cáo tin nhắn' })
      case 'resolve_user_report':
        return t('auditActionResolveUserReport', { defaultValue: 'Xử lý báo cáo user' })
      case 'update_moderation':
        return t('auditActionUpdateModeration', { defaultValue: 'Cấu hình kiểm duyệt' })
      case 'update_settings':
        return t('auditActionUpdateSettings', { defaultValue: 'Cấu hình hệ thống' })
      case 'verify_user_email':
        return t('auditActionVerifyEmail', { defaultValue: 'Xác minh email' })
      case 'reset_2fa':
        return t('auditActionReset2FA', { defaultValue: 'Gỡ 2FA khẩn cấp' })
      case 'resolve_support_ticket':
        return t('auditActionResolveSupportTicket', { defaultValue: 'Xử lý phiếu hỗ trợ' })
      default:
        return action
    }
  }

  const handleExportAuditLogs = (format: 'csv' | 'xlsx') => {
    if (isExporting || logs.length === 0) return
    setIsExporting(true)
    try {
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
        getAuditActionLabel(l.action),
        l.targetId ? `${l.targetType} #${l.targetId}` : l.targetType,
        formatAuditDetailsText(l.details, t),
        l.ipAddress || '',
        formatLastLogin(l.createdAt, t),
      ])
      const dateStamp = new Date().toISOString().slice(0, 10)
      if (format === 'xlsx') {
        exportToExcel(`admin_audit_logs_${dateStamp}.xlsx`, headers, data, {
          sheetName: t('auditSheetName', { defaultValue: 'Nhật ký Quản trị' }),
        })
        pushToast?.(
          t('exportAuditExcelSuccess', {
            count: logs.length,
            defaultValue: `Đã xuất ${logs.length} dòng nhật ký ra file Excel!`,
          }),
          'info',
        )
      } else {
        exportToCSV(`admin_audit_logs_${dateStamp}.csv`, headers, data)
        pushToast?.(t('exportAuditCSV'), 'info')
      }
    } finally {
      window.setTimeout(() => setIsExporting(false), 250)
    }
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
      case 'verify_user_email':
        return (
          <span className="audit-action-badge unlock">
            <MailCheck size={12} />
            {t('auditActionVerifyEmail', { defaultValue: 'Xác minh email' })}
          </span>
        )
      case 'reset_2fa':
        return (
          <span className="audit-action-badge delete">
            <ShieldOff size={12} />
            {t('auditActionReset2FA', { defaultValue: 'Gỡ 2FA khẩn cấp' })}
          </span>
        )
      case 'resolve_support_ticket':
        return (
          <span className="audit-action-badge report">
            <LifeBuoy size={12} />
            {t('auditActionResolveSupportTicket', { defaultValue: 'Xử lý phiếu hỗ trợ' })}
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
          {(
            [
              {
                key: 'maintenanceMode' as const,
                title: t('maintenanceMode'),
                desc: t('maintenanceModeDesc'),
                checked: systemSettings.maintenanceMode,
              },
              {
                key: 'allowRegistration' as const,
                title: t('allowRegistration'),
                desc: t('allowRegistrationDesc'),
                checked: systemSettings.allowRegistration,
              },
              {
                key: 'autoModeration' as const,
                title: t('autoModeration'),
                desc: t('autoModerationDesc'),
                checked: systemSettings.autoModeration,
              },
            ]
          ).map((item) => (
            <label key={item.key} className="admin-setting-card admin-setting-card--toggle">
              <div className="setting-info">
                <h4>{item.title}</h4>
                <p>{item.desc}</p>
              </div>
              <div className="sp-toggle-switch">
                <input
                  type="checkbox"
                  checked={item.checked}
                  disabled={isSavingSetting}
                  aria-label={item.title}
                  onChange={() => void handleToggle(item.key, item.title)}
                />
                <div className="sp-toggle-track">
                  <div className="sp-toggle-thumb" />
                </div>
              </div>
            </label>
          ))}
        </div>

        <AdminSystemConfigPanel
          settings={systemSettings}
          isSaving={isSavingSetting}
          onSave={handleSaveAdvancedSettings}
          onNotify={pushToast}
        />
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

            <AdminSelect
              value={actionFilter}
              ariaLabel={t('filterAllActions')}
              icon={<Filter size={15} />}
              className="audit-action-filter-picker"
              menuClassName="audit-action-filter-menu"
              onChange={(nextAction) => {
                setActionFilter(nextAction)
                setPage(1)
              }}
              options={[
                { value: 'all', label: t('filterAllActions') },
                { value: 'create_user', label: t('auditActionCreateUser', { defaultValue: 'Tạo tài khoản' }) },
                { value: 'update_user', label: t('auditActionUpdateUser', { defaultValue: 'Cập nhật thông tin' }) },
                { value: 'lock_user', label: t('auditActionLockUser', { defaultValue: 'Khóa tài khoản' }) },
                { value: 'unlock_user', label: t('auditActionUnlockUser', { defaultValue: 'Mở khóa tài khoản' }) },
                { value: 'delete_user', label: t('auditActionDeleteUser', { defaultValue: 'Xóa tài khoản' }) },
                { value: 'revoke_sessions', label: t('auditActionRevokeSessions', { defaultValue: 'Thu hồi phiên' }) },
                { value: 'resolve_report', label: t('auditActionResolveReport', { defaultValue: 'Xử lý báo cáo tin nhắn' }) },
                { value: 'resolve_user_report', label: t('auditActionResolveUserReport', { defaultValue: 'Xử lý báo cáo user' }) },
                { value: 'update_moderation', label: t('auditActionUpdateModeration', { defaultValue: 'Cấu hình kiểm duyệt' }) },
                { value: 'update_settings', label: t('auditActionUpdateSettings', { defaultValue: 'Cấu hình hệ thống' }) },
                { value: 'verify_user_email', label: t('auditActionVerifyEmail', { defaultValue: 'Xác minh email' }) },
                { value: 'reset_2fa', label: t('auditActionReset2FA', { defaultValue: 'Gỡ 2FA khẩn cấp' }) },
                { value: 'resolve_support_ticket', label: t('auditActionResolveSupportTicket', { defaultValue: 'Xử lý phiếu hỗ trợ' }) },
              ]}
            />

            <button
              type="button"
              className="btn-secondary audit-btn"
              onClick={() => handleExportAuditLogs('csv')}
              disabled={isLoading || isExporting || logs.length === 0}
            >
              {isExporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
              {t('exportCSVBtn')}
            </button>

            <button
              type="button"
              className="btn-secondary admin-btn-excel audit-btn"
              onClick={() => handleExportAuditLogs('xlsx')}
              disabled={isLoading || isExporting || logs.length === 0}
            >
              {isExporting ? <Loader2 size={15} className="animate-spin" /> : <FileSpreadsheet size={15} />}
              {t('exportExcelBtn', { defaultValue: 'Xuất Excel' })}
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
          <table className="admin-table admin-table--resizable audit-table">
            <AdminColGroup columns={AUDIT_TABLE_COLUMNS} columnWidths={columnWidths} />
            <thead>
              <tr>
                <th className="admin-th-resizable">
                  <span>{t('colAdmin')}</span>
                  <AdminColResizer columnKey="admin" isResizing={resizingKey === 'admin'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('colAction')}</span>
                  <AdminColResizer columnKey="action" isResizing={resizingKey === 'action'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('colTarget')}</span>
                  <AdminColResizer columnKey="target" isResizing={resizingKey === 'target'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('colDetails')}</span>
                  <AdminColResizer columnKey="details" isResizing={resizingKey === 'details'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('colIpAddress', { defaultValue: 'Địa chỉ IP' })}</span>
                  <AdminColResizer columnKey="ip" isResizing={resizingKey === 'ip'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
                <th className="admin-th-resizable">
                  <span>{t('colTime')}</span>
                  <AdminColResizer columnKey="time" isResizing={resizingKey === 'time'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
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
              <ChevronLeft size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>{t('prevBtn')}</span>
            </button>
            <span>
              {t('pageIndicator', { page: pagination.page, totalPages: pagination.totalPages })}
            </span>
            <button
              disabled={isLoading || page >= pagination.totalPages}
              type="button"
              onClick={() => setPage((p) => p + 1)}
            >
              <span>{t('nextBtn')}</span>
              <ChevronRight size={15} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
