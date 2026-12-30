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
  Crown,
  RotateCcw,
  Tag,
  Power,
  Megaphone,
  Eye,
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
import { AdminColumnVisibilityMenu } from './AdminColumnVisibilityMenu'
import { useVisibleColumns } from '../../../hooks/ui/useVisibleColumns'
import { AdminBroadcastPanel } from './AdminBroadcastPanel'
import {
  AdminSystemConfigPanel,
  DEFAULT_ADMIN_SYSTEM_SETTINGS,
} from './AdminSystemConfigPanel'

const AUDIT_TABLE_COLUMNS: readonly ResizableColumnConfig[] = [
  { key: 'admin', defaultWidth: 195, minWidth: 150, maxWidth: 320 },
  { key: 'action', defaultWidth: 185, minWidth: 135, maxWidth: 300 },
  { key: 'target', defaultWidth: 165, minWidth: 120, maxWidth: 300 },
  { key: 'details', defaultWidth: 310, minWidth: 200, maxWidth: 520 },
  { key: 'ip', defaultWidth: 125, minWidth: 100, maxWidth: 220 },
  { key: 'time', defaultWidth: 160, minWidth: 120, maxWidth: 240 },
]
import { exportToCSV, exportToExcel } from '../../../utils/exportUtils'
import {
  formatAuditDetailsText,
  formatLastLogin,
  formatNumber,
  formatShortAuditId,
  getAuditSummary,
  getErrorMessage,
} from './AdminUtils'
import { AdminAuditLogDetailDrawer } from './AdminAuditLogDetailDrawer'
import { useTranslation } from 'react-i18next'

type AdminAuditLogsTabProps = {
  currentUserRole?: string
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

const AUDIT_TABLE_LOCKED_COLUMNS = ['action'] as const
const AUDIT_PAGE_SIZE = 20
const AUDIT_PAGE_SIZE_OPTIONS = [5, 10, 20] as const

export function AdminAuditLogsTab({ currentUserRole, pushToast }: AdminAuditLogsTabProps) {
  const isOwner = currentUserRole === 'owner'
  const { t } = useTranslation('admin')
  const [logs, setLogs] = useState<AdminAuditLog[]>([])
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(AUDIT_PAGE_SIZE)
  const [pagination, setPagination] = useState<AdminUsersPagination>({
    page: 1,
    limit: AUDIT_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  })
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selectedLog, setSelectedLog] = useState<AdminAuditLog | null>(null)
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
  const colVis = useVisibleColumns('admin-audit', AUDIT_TABLE_COLUMNS, AUDIT_TABLE_LOCKED_COLUMNS)
  const columnDefs = [
    { key: 'admin', label: t('colAdmin') },
    { key: 'action', label: t('colAction'), locked: true },
    { key: 'target', label: t('colTarget') },
    { key: 'details', label: t('colDetails') },
    { key: 'ip', label: t('colIpAddress', { defaultValue: 'Địa chỉ IP' }) },
    { key: 'time', label: t('colTime') },
  ]

  const settingsRef = useRef(systemSettings)
  settingsRef.current = systemSettings
  const logsSeqRef = useRef(0)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim())
      setPage(1)
    }, 350)
    return () => window.clearTimeout(timer)
  }, [searchQuery])

  const loadLogs = useCallback(async () => {
    const seq = ++logsSeqRef.current
    setIsLoading(true)
    try {
      const data = await fetchAdminAuditLogs({
        page,
        limit: pageSize,
        action: actionFilter,
        search: debouncedSearch,
      })
      if (logsSeqRef.current !== seq) return
      setLogs(data.logs || [])
      if (data.pagination) {
        setPagination(data.pagination)
      }
      setLoadError(null)
    } catch (err) {
      if (logsSeqRef.current !== seq) return
      const errMsg = getErrorMessage(err, t('auditLoadErr', { defaultValue: 'Không thể tải nhật ký hoạt động' }))
      setLoadError(errMsg)
      pushToast?.(errMsg, 'error')
      setLogs([])
    } finally {
      if (logsSeqRef.current === seq) {
        setIsLoading(false)
      }
    }
  }, [actionFilter, debouncedSearch, page, pageSize, pushToast, t])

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
    if (!isOwner || isSavingSetting) return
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
        getErrorMessage(error, t('settingUpdateErr', { defaultValue: 'Không thể lưu cấu hình hệ thống' })),
        'error',
      )
    } finally {
      setIsSavingSetting(false)
    }
  }

  const handleSaveAdvancedSettings = async (
    partial: Partial<AdminPlatformSystemSettings>,
  ): Promise<boolean> => {
    if (!isOwner || isSavingSetting) return false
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
        t('settingsSavedSuccess', { defaultValue: 'Đã lưu thông số cấu hình hệ thống' }),
        'info',
      )
      void loadLogs()
      return true
    } catch (error) {
      pushToast?.(
        getErrorMessage(error, t('settingUpdateErr', { defaultValue: 'Không thể lưu cấu hình hệ thống' })),
        'error',
      )
      return false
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
      case 'user_subscription_updated':
        return t('auditActionUserSubscriptionUpdated', { defaultValue: 'Cập nhật gói user' })
      case 'subscription_plan_updated':
        return t('auditActionSubscriptionPlanUpdated', { defaultValue: 'Chỉnh sửa gói đăng ký' })
      case 'subscription_plan_reset':
        return t('auditActionSubscriptionPlanReset', { defaultValue: 'Khôi phục gói mặc định' })
      case 'subscription_promotion_created':
        return t('auditActionPromotionCreated', { defaultValue: 'Tạo khuyến mãi' })
      case 'subscription_promotion_updated':
        return t('auditActionPromotionUpdated', { defaultValue: 'Cập nhật khuyến mãi' })
      case 'subscription_promotion_toggled':
        return t('auditActionPromotionToggled', { defaultValue: 'Bật/tắt khuyến mãi' })
      case 'subscription_promotion_deleted':
        return t('auditActionPromotionDeleted', { defaultValue: 'Xóa khuyến mãi' })
      case 'send_announcement':
        return t('auditActionSendAnnouncement', { defaultValue: 'Thông báo hệ thống' })
      default:
        return action
    }
  }

  const handleExportAuditLogs = async (format: 'csv' | 'xlsx') => {
    if (isExporting || logs.length === 0) return
    setIsExporting(true)
    try {
      const exportRows: AdminAuditLog[] = []
      const maxPages = 10
      const batchLimit = 100
      for (let p = 1; p <= maxPages; p += 1) {
        const res = await fetchAdminAuditLogs({
          page: p,
          limit: batchLimit,
          action: actionFilter,
          search: debouncedSearch,
        })
        const chunk = Array.isArray(res.logs) ? res.logs : []
        exportRows.push(...chunk)
        if (!res.pagination || p >= res.pagination.totalPages || chunk.length < batchLimit) {
          break
        }
      }
      const rowsToExport = exportRows.length > 0 ? exportRows : logs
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
      const data = rowsToExport.map((l) => [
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
            count: rowsToExport.length,
            defaultValue: `Đã xuất ${rowsToExport.length} dòng nhật ký ra file Excel`,
          }),
          'info',
        )
      } else {
        exportToCSV(`admin_audit_logs_${dateStamp}.csv`, headers, data)
        pushToast?.(t('exportAuditCSV'), 'info')
      }
    } catch (err) {
      pushToast?.(
        getErrorMessage(err, t('auditLoadErr', { defaultValue: 'Không thể xuất nhật ký hoạt động' })),
        'error',
      )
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
      case 'user_subscription_updated':
        return (
          <span className="audit-action-badge update">
            <Crown size={12} />
            {t('auditActionUserSubscriptionUpdated', { defaultValue: 'Cập nhật gói user' })}
          </span>
        )
      case 'subscription_plan_updated':
        return (
          <span className="audit-action-badge update">
            <Crown size={12} />
            {t('auditActionSubscriptionPlanUpdated', { defaultValue: 'Chỉnh sửa gói đăng ký' })}
          </span>
        )
      case 'subscription_plan_reset':
        return (
          <span className="audit-action-badge generic">
            <RotateCcw size={12} />
            {t('auditActionSubscriptionPlanReset', { defaultValue: 'Khôi phục gói mặc định' })}
          </span>
        )
      case 'subscription_promotion_created':
        return (
          <span className="audit-action-badge unlock">
            <Tag size={12} />
            {t('auditActionPromotionCreated', { defaultValue: 'Tạo khuyến mãi' })}
          </span>
        )
      case 'subscription_promotion_updated':
        return (
          <span className="audit-action-badge update">
            <Tag size={12} />
            {t('auditActionPromotionUpdated', { defaultValue: 'Cập nhật khuyến mãi' })}
          </span>
        )
      case 'subscription_promotion_toggled':
        return (
          <span className="audit-action-badge report">
            <Power size={12} />
            {t('auditActionPromotionToggled', { defaultValue: 'Bật/tắt khuyến mãi' })}
          </span>
        )
      case 'subscription_promotion_deleted':
        return (
          <span className="audit-action-badge delete">
            <Trash2 size={12} />
            {t('auditActionPromotionDeleted', { defaultValue: 'Xóa khuyến mãi' })}
          </span>
        )
      case 'send_announcement':
        return (
          <span className="audit-action-badge report">
            <Megaphone size={12} />
            {t('auditActionSendAnnouncement', { defaultValue: 'Thông báo hệ thống' })}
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
          {!isOwner ? (
            <span className="admin-owner-only-pill">
              <Lock size={13} aria-hidden="true" />
              <span>{t('ownerOnlyBadge', { defaultValue: 'Chỉ Owner' })}</span>
            </span>
          ) : null}
        </div>

        {!isOwner ? (
          <div className="admin-owner-only-banner" role="note">
            <Lock size={15} aria-hidden="true" />
            <span>
              {t('ownerOnlySettingsBanner', {
                defaultValue:
                  'Chế độ chỉ xem — Chỉ Chủ sở hữu (Owner) mới có quyền thay đổi cấu hình hệ thống hoặc gửi thông báo toàn hệ thống.',
              })}
            </span>
          </div>
        ) : null}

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
            <label
              key={item.key}
              className={`admin-setting-card admin-setting-card--toggle${!isOwner ? ' is-readonly' : ''}`}
              title={!isOwner ? t('ownerOnlyActionTooltip', { defaultValue: 'Chỉ Chủ sở hữu (Owner) mới có quyền thực hiện thao tác này.' }) : undefined}
            >
              <div className="setting-info">
                <h4>{item.title}</h4>
                <p>{item.desc}</p>
              </div>
              <div className="sp-toggle-switch">
                <input
                  type="checkbox"
                  checked={item.checked}
                  disabled={!isOwner || isSavingSetting}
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
          isOwner={isOwner}
          onSave={handleSaveAdvancedSettings}
          onNotify={pushToast}
        />

        <AdminBroadcastPanel isOwner={isOwner} pushToast={pushToast} onSent={() => void loadLogs()} />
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
                placeholder={t('searchAuditPlaceholder', { defaultValue: 'Tìm theo admin, chi tiết, IP' })}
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
                { value: 'user_subscription_updated', label: t('auditActionUserSubscriptionUpdated', { defaultValue: 'Cập nhật gói user' }) },
                { value: 'subscription_plan_updated', label: t('auditActionSubscriptionPlanUpdated', { defaultValue: 'Chỉnh sửa gói đăng ký' }) },
                { value: 'subscription_plan_reset', label: t('auditActionSubscriptionPlanReset', { defaultValue: 'Khôi phục gói mặc định' }) },
                { value: 'subscription_promotion_created', label: t('auditActionPromotionCreated', { defaultValue: 'Tạo khuyến mãi' }) },
                { value: 'subscription_promotion_updated', label: t('auditActionPromotionUpdated', { defaultValue: 'Cập nhật khuyến mãi' }) },
                { value: 'subscription_promotion_toggled', label: t('auditActionPromotionToggled', { defaultValue: 'Bật/tắt khuyến mãi' }) },
                { value: 'subscription_promotion_deleted', label: t('auditActionPromotionDeleted', { defaultValue: 'Xóa khuyến mãi' }) },
                { value: 'send_announcement', label: t('auditActionSendAnnouncement', { defaultValue: 'Thông báo hệ thống' }) },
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

            <AdminColumnVisibilityMenu
              columns={columnDefs}
              isVisible={colVis.isVisible}
              onToggle={colVis.toggleColumn}
              onShowAll={colVis.showAllColumns}
              visibleCount={colVis.visibleCount}
              totalCount={colVis.totalCount}
              hasHiddenColumns={colVis.hasHiddenColumns}
            />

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
            <AdminColGroup columns={colVis.visibleColumns} columnWidths={columnWidths} />
            <thead>
              <tr>
                {colVis.isVisible('admin') ? (
                  <th className="admin-th-resizable">
                    <span>{t('colAdmin')}</span>
                    <AdminColResizer columnKey="admin" isResizing={resizingKey === 'admin'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                  </th>
                ) : null}
                {colVis.isVisible('action') ? (
                  <th className="admin-th-resizable">
                    <span>{t('colAction')}</span>
                    <AdminColResizer columnKey="action" isResizing={resizingKey === 'action'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                  </th>
                ) : null}
                {colVis.isVisible('target') ? (
                  <th className="admin-th-resizable">
                    <span>{t('colTarget')}</span>
                    <AdminColResizer columnKey="target" isResizing={resizingKey === 'target'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                  </th>
                ) : null}
                {colVis.isVisible('details') ? (
                  <th className="admin-th-resizable">
                    <span>{t('colDetails')}</span>
                    <AdminColResizer columnKey="details" isResizing={resizingKey === 'details'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                  </th>
                ) : null}
                {colVis.isVisible('ip') ? (
                  <th className="admin-th-resizable">
                    <span>{t('colIpAddress', { defaultValue: 'Địa chỉ IP' })}</span>
                    <AdminColResizer columnKey="ip" isResizing={resizingKey === 'ip'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                  </th>
                ) : null}
                {colVis.isVisible('time') ? (
                  <th className="admin-th-resizable">
                    <span>{t('colTime')}</span>
                    <AdminColResizer columnKey="time" isResizing={resizingKey === 'time'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="skeleton-row">
                    {colVis.isVisible('admin') ? <td><div className="skeleton skeleton-text" style={{ width: '120px', height: '16px' }} /></td> : null}
                    {colVis.isVisible('action') ? <td><div className="skeleton skeleton-text" style={{ width: '90px', height: '24px', borderRadius: '12px' }} /></td> : null}
                    {colVis.isVisible('target') ? <td><div className="skeleton skeleton-text" style={{ width: '80px', height: '16px' }} /></td> : null}
                    {colVis.isVisible('details') ? <td><div className="skeleton skeleton-text" style={{ width: '220px', height: '16px' }} /></td> : null}
                    {colVis.isVisible('ip') ? <td><div className="skeleton skeleton-text" style={{ width: '80px', height: '16px' }} /></td> : null}
                    {colVis.isVisible('time') ? <td><div className="skeleton skeleton-text" style={{ width: '100px', height: '16px' }} /></td> : null}
                  </tr>
                ))
              ) : loadError ? (
                <tr>
                  <td colSpan={colVis.visibleCount}>
                    <div className="admin-empty-row" role="alert">
                      <FileText size={32} />
                      <p>{loadError}</p>
                      <button type="button" className="btn-secondary" onClick={() => void loadLogs()}>
                        {t('retryBtn', { defaultValue: 'Thử lại' })}
                      </button>
                    </div>
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={colVis.visibleCount}>
                    <div className="admin-empty-row">
                      <FileText size={32} />
                      <p>{t('noAuditLogs')}</p>
                    </div>
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const summary = getAuditSummary(log.details, t)
                  return (
                    <tr
                      key={log.id}
                      className="audit-log-row"
                      onClick={() => setSelectedLog(log)}
                    >
                      {colVis.isVisible('admin') ? (
                        <td data-label={t('colAdmin')}>
                          <div className="audit-admin-cell">
                            <div className="admin-badge-circle">
                              <CheckCircle size={14} />
                            </div>
                            <div className="audit-admin-meta">
                              <strong>{log.adminName}</strong>
                              <span className="audit-admin-id-short text-muted" title={`ID: ${log.adminId}`}>
                                ID: {formatShortAuditId(log.adminId)}
                              </span>
                            </div>
                          </div>
                        </td>
                      ) : null}
                      {colVis.isVisible('action') ? (
                        <td data-label={t('colAction')}>{renderActionBadge(log.action)}</td>
                      ) : null}
                      {colVis.isVisible('target') ? (
                        <td data-label={t('colTarget')}>
                          <span
                            className="audit-target-pill"
                            title={`${log.targetType}${log.targetId ? ` #${log.targetId}` : ''}`}
                          >
                            {log.targetType} {log.targetId ? `#${formatShortAuditId(log.targetId)}` : ''}
                          </span>
                        </td>
                      ) : null}
                      {colVis.isVisible('details') ? (
                        <td className="audit-details-cell" data-label={t('colDetails')}>
                          <div className="audit-summary-cell">
                            <span
                              className={`audit-summary-pill tone-${summary.tone}`}
                              title={formatAuditDetailsText(log.details, t)}
                            >
                              {summary.primaryLabel ? (
                                <strong className="audit-summary-label">{summary.primaryLabel}:</strong>
                              ) : null}
                              <span className="audit-summary-value">{summary.primaryValue}</span>
                            </span>
                            {summary.extraCount > 0 ? (
                              <span className="audit-summary-more-badge" aria-hidden="true">
                                +{summary.extraCount}
                              </span>
                            ) : null}
                            <button
                              type="button"
                              className="audit-view-detail-btn"
                              aria-label={t('viewAuditDetailAria', {
                                id: log.id,
                                defaultValue: `Xem chi tiết nhật ký #${log.id}`,
                              })}
                              title={t('viewAuditDetailTitle', { defaultValue: 'Xem chi tiết đầy đủ' })}
                              onClick={(e) => {
                                e.stopPropagation()
                                setSelectedLog(log)
                              }}
                            >
                              <Eye size={13} aria-hidden="true" />
                              <span>{t('auditViewBtn', { defaultValue: 'Chi tiết' })}</span>
                            </button>
                          </div>
                        </td>
                      ) : null}
                      {colVis.isVisible('ip') ? (
                        <td
                          className="audit-ip-cell text-muted"
                          data-label={t('colIpAddress', { defaultValue: 'Địa chỉ IP' })}
                        >
                          <code>{log.ipAddress || '—'}</code>
                        </td>
                      ) : null}
                      {colVis.isVisible('time') ? (
                        <td className="audit-time-cell text-muted" data-label={t('colTime')}>
                          {log.createdAt ? formatLastLogin(log.createdAt, t) : '—'}
                        </td>
                      ) : null}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="admin-pagination">
          <div className="admin-pagination-info">
            <span>
              {isLoading
                ? t('loadingTxt')
                : t('auditLogsCount', {
                    defaultValue: '{{count}} bản ghi',
                    count: formatNumber(pagination.total) as unknown as number,
                  })}
            </span>
            <div className="admin-sub-page-size">
              <span>{t('rowsPerPage', { defaultValue: 'Hiển thị' })}</span>
              <AdminSelect
                value={String(pageSize)}
                ariaLabel={t('rowsPerPage', { defaultValue: 'Hiển thị' })}
                disabled={isLoading}
                className="admin-sub-pagesize-picker"
                onChange={(nextValue) => {
                  setPageSize(Number(nextValue))
                  setPage(1)
                }}
                options={AUDIT_PAGE_SIZE_OPTIONS.map((size) => ({
                  value: String(size),
                  label: String(size),
                }))}
              />
            </div>
          </div>
          <div className="admin-pagination-actions">
            <button
              disabled={isLoading || page <= 1}
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>{t('prevBtn')}</span>
            </button>
            <span className="admin-page-indicator">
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
      <AdminAuditLogDetailDrawer
        log={selectedLog}
        actionBadge={selectedLog ? renderActionBadge(selectedLog.action) : null}
        onClose={() => setSelectedLog(null)}
        pushToast={pushToast}
      />
    </div>
  )
}
