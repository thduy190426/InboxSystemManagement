import { Suspense, lazy } from 'react'
import { BarChart3, Crown, FileText, Filter, Flag, LifeBuoy, Search, Users } from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { formatNumber } from './admin/AdminUtils'
import { AdminUsersTab } from './admin/AdminUsersTab'
import { AdminDashboardTab } from './admin/AdminDashboardTab'
import { AdminCreateUserModal } from './admin/AdminCreateUserModal'
import { AdminEditUserModal } from './admin/AdminEditUserModal'
import {
  createEditState,
  emptyCreateUser,
  useAdminPageController,
  type AdminTab,
  type CreateUserState,
  type EditUserState,
} from '../../hooks/views/useAdminPageController'
import { useAutoTour } from '../../features/tutorial'

export type { AdminTab }

const AdminUserDrawer = lazy(() => import('./admin/AdminUserDrawer').then((m) => ({ default: m.AdminUserDrawer })))
const AdminAuditLogsTab = lazy(() => import('./admin/AdminAuditLogsTab').then((m) => ({ default: m.AdminAuditLogsTab })))
const AdminReportsSection = lazy(() => import('./admin/AdminReportsSection').then((m) => ({ default: m.AdminReportsSection })))
const AdminSupportTab = lazy(() => import('./admin/AdminSupportTab').then((m) => ({ default: m.AdminSupportTab })))
const AdminSubscriptionsTab = lazy(() => import('./admin/AdminSubscriptionsTab').then((m) => ({ default: m.AdminSubscriptionsTab })))
const ModerationPanel = lazy(() => import('../panels/ModerationPanel').then((m) => ({ default: m.ModerationPanel })))

type AdminPageProps = {
  currentUser: AuthUser | null
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

export function AdminPage({ currentUser, pushToast }: AdminPageProps) {
  const {
    t,
    activeTab,
    setActiveTab,
    selectedDetailUser,
    setSelectedDetailUser,
    isDrawerOpen,
    setIsDrawerOpen,
    timeFilter,
    setTimeFilter,
    searchQuery,
    setSearchQuery,
    debouncedSearch,
    roleFilter,
    setRoleFilter,
    statusFilter,
    setStatusFilter,
    genderFilter,
    setGenderFilter,
    stats,
    users,
    pagination,
    isStatsLoading,
    isUsersLoading,
    reportStatus,
    setReportStatus,
    page,
    setPage,
    pageError,
    setEditUser,
    visibleEditUser,
    setVisibleEditUser,
    visibleCreateUser,
    setCreateUser,
    isEditExiting,
    isCreateExiting,
    isSavingUser,
    isCreatingUser,
    isExportingUsers,
    showCreatePassword,
    setShowCreatePassword,
    createFieldErrors,
    setCreateFieldErrors,
    editFieldErrors,
    setEditFieldErrors,
    sortBy,
    sortDir,
    busyLockUserId,
    busyBulkAction,
    selectedUserIds,
    confirmDialog,
    setConfirmDialog,
    isConfirmWorking,
    canEditUser,
    canMutateUser,
    selectedUsers,
    selectableUserIds,
    isAllCurrentPageSelected,
    hasUserFilters,
    handleSortChange,
    handleExportUsers,
    refreshStats,
    handleOpenUserById,
    refreshUsers,
    toggleUserSelection,
    toggleCurrentPageSelection,
    handleUserFilterChange,
    handleCreateUser,
    handleSaveUser,
    openLockDialog,
    openDeleteDialog,
    openBulkLockDialog,
    openBulkDeleteDialog,
    handleConfirmDialog,
  } = useAdminPageController({ currentUser, pushToast })

  useAutoTour('admin', true, currentUser?.id)

  return (
    <div className="admin-page-container">
      <header className="admin-header">
        <div className="admin-header-title">
          <h1>{t('pageTitle')}</h1>
          <p>{t('welcomeMsg', { name: currentUser?.displayName || currentUser?.fullName || 'Admin' })}</p>
        </div>
        <div className="admin-header-controls" data-tour="admin-header-controls">
          {activeTab === 'users' ? (
            <div className="admin-search">
              <Search size={18} className="search-icon" />
              <input
                type="text"
                placeholder={t('searchPlaceholder')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          ) : null}
          {activeTab === 'dashboard' ? (
            <div className="admin-filter" style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--surface)', padding: '8px 12px', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
              <Filter size={16} color="var(--muted)" />
              <select
                value={timeFilter}
                onChange={(e) => setTimeFilter(e.target.value)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text)', outline: 'none' }}
              >
                <option value="7days">{t('filter7Days')}</option>
                <option value="30days">{t('filter30Days')}</option>
                <option value="all">{t('filterAllTime')}</option>
              </select>
            </div>
          ) : null}
        </div>
      </header>

      {pageError ? <div className="admin-error-message">{pageError}</div> : null}

      <nav className="admin-nav-tabs" data-tour="admin-nav-tabs" aria-label="Admin Navigation Tabs">
        <button
          type="button"
          className={`admin-nav-tab ${activeTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => setActiveTab('dashboard')}
        >
          <BarChart3 size={17} />
          <span>{t('tabDashboard')}</span>
        </button>

        <button
          type="button"
          className={`admin-nav-tab ${activeTab === 'users' ? 'active' : ''}`}
          onClick={() => setActiveTab('users')}
        >
          <Users size={17} />
          <span>{t('tabUsers')}</span>
          {stats.totalUsers > 0 && (
            <span className="admin-tab-count-badge">{formatNumber(stats.totalUsers)}</span>
          )}
        </button>

        <button
          type="button"
          className={`admin-nav-tab ${activeTab === 'subscriptions' ? 'active' : ''}`}
          onClick={() => setActiveTab('subscriptions')}
        >
          <Crown size={17} />
          <span>{t('tabSubscriptions', { defaultValue: 'Gói đăng ký' })}</span>
        </button>

        <button
          type="button"
          className={`admin-nav-tab ${activeTab === 'moderation' ? 'active' : ''}`}
          onClick={() => setActiveTab('moderation')}
        >
          <Flag size={17} />
          <span>{t('tabModeration')}</span>
          {stats.alertCount > 0 && (
            <span className="admin-tab-alert-badge">{stats.alertCount}</span>
          )}
        </button>

        <button
          type="button"
          className={`admin-nav-tab ${activeTab === 'support' ? 'active' : ''}`}
          onClick={() => setActiveTab('support')}
        >
          <LifeBuoy size={17} />
          <span>{t('tabSupport', { defaultValue: 'Phiếu hỗ trợ' })}</span>
          {(stats.openSupportTickets ?? 0) > 0 && (
            <span className="admin-tab-alert-badge">{stats.openSupportTickets}</span>
          )}
        </button>

        <button
          type="button"
          className={`admin-nav-tab ${activeTab === 'audit' ? 'active' : ''}`}
          onClick={() => setActiveTab('audit')}
        >
          <FileText size={17} />
          <span>{t('tabAudit')}</span>
        </button>
      </nav>

      <div className="admin-tab-content-wrap" data-tour="admin-main-content">
      {activeTab === 'dashboard' && (
        <AdminDashboardTab
          stats={stats}
          isStatsLoading={isStatsLoading}
          timeFilter={timeFilter}
          t={t}
        />
      )}

      {activeTab === 'users' && (
        <div className="admin-tab-pane admin-tab-users">
          <AdminUsersTab
            users={users}
            isUsersLoading={isUsersLoading}
            isExporting={isExportingUsers}
            selectedUsers={selectedUsers}
            selectedUserIds={selectedUserIds}
            selectableUserIds={selectableUserIds}
            isAllCurrentPageSelected={isAllCurrentPageSelected}
            canEditUser={canEditUser}
            canMutateUser={canMutateUser}
            roleFilter={roleFilter}
            statusFilter={statusFilter}
            genderFilter={genderFilter}
            hasUserFilters={hasUserFilters}
            pagination={pagination}
            page={page}
            sortBy={sortBy}
            sortDir={sortDir}
            onSortChange={handleSortChange}
            busyBulkAction={busyBulkAction}
            busyLockUserId={busyLockUserId}
            debouncedSearch={debouncedSearch}
            setRoleFilter={setRoleFilter}
            setStatusFilter={setStatusFilter}
            setGenderFilter={setGenderFilter}
            setPage={setPage}
            refreshUsers={refreshUsers}
            handleExportUsers={(format) => void handleExportUsers(format)}
            setCreateUser={(next: CreateUserState | null) => {
              setCreateFieldErrors({})
              setShowCreatePassword(false)
              setCreateUser(next)
            }}
            emptyCreateUser={emptyCreateUser}
            handleUserFilterChange={handleUserFilterChange}
            openBulkLockDialog={openBulkLockDialog}
            openBulkDeleteDialog={openBulkDeleteDialog}
            toggleCurrentPageSelection={toggleCurrentPageSelection}
            toggleUserSelection={toggleUserSelection}
            setEditUser={(next: EditUserState | null) => {
              setEditFieldErrors({})
              setEditUser(next)
            }}
            createEditState={createEditState}
            openLockDialog={openLockDialog}
            openDeleteDialog={openDeleteDialog}
            t={t}
            formatNumber={formatNumber}
            onSelectUser={(u) => {
              setSelectedDetailUser(u)
              setIsDrawerOpen(true)
            }}
          />
        </div>
      )}

      {activeTab === 'moderation' && (
        <Suspense fallback={<div className="admin-chart-placeholder">{t('chartLoading')}</div>}>
          <div className="admin-tab-pane admin-tab-moderation">
            <ModerationPanel pushToast={pushToast} />

            <AdminReportsSection
              reportStatus={reportStatus}
              onChangeReportStatus={setReportStatus}
              pendingMessageReports={stats.pendingMessageReports}
              pendingUserReports={stats.pendingUserReports}
              currentUserId={currentUser?.id}
              onStatsRefresh={() => void refreshStats()}
              onOpenUserById={(publicId) => void handleOpenUserById(publicId)}
              onUserLocked={() => void refreshUsers(false)}
              pushToast={pushToast}
            />
          </div>
        </Suspense>
      )}

      {activeTab === 'subscriptions' && (
        <Suspense fallback={<div className="admin-chart-placeholder">{t('chartLoading')}</div>}>
          <AdminSubscriptionsTab
            pushToast={pushToast}
            onOpenUserById={(publicId) => void handleOpenUserById(publicId)}
          />
        </Suspense>
      )}

      {activeTab === 'support' && (
        <Suspense fallback={<div className="admin-chart-placeholder">{t('chartLoading')}</div>}>
          <div className="admin-tab-pane admin-tab-support">
            <AdminSupportTab
              onStatsRefresh={() => void refreshStats()}
              onOpenUserById={(publicId) => void handleOpenUserById(publicId)}
              pushToast={pushToast}
            />
          </div>
        </Suspense>
      )}

      {activeTab === 'audit' && (
        <Suspense fallback={<div className="admin-chart-placeholder">{t('chartLoading')}</div>}>
          <div className="admin-tab-pane admin-tab-audit">
            <AdminAuditLogsTab pushToast={pushToast} />
          </div>
        </Suspense>
      )}
      </div>

      {isDrawerOpen && (
        <Suspense fallback={null}>
          <AdminUserDrawer
            isOpen={isDrawerOpen}
            user={selectedDetailUser}
            currentUserId={currentUser?.id}
            currentUserRole={currentUser?.role}
            onClose={() => {
              setIsDrawerOpen(false)
              setSelectedDetailUser(null)
            }}
            onEditUser={(u) => {
              setEditFieldErrors({})
              setEditUser(createEditState(u))
            }}
            onLockUser={(u) => {
              openLockDialog(u)
            }}
            onDeleteUser={(u) => {
              openDeleteDialog(u)
            }}
            onSessionsRevoked={() => void refreshUsers(false)}
            pushToast={pushToast}
            isLockBusy={busyLockUserId === selectedDetailUser?.id}
          />
        </Suspense>
      )}

      {visibleCreateUser ? (
        <AdminCreateUserModal
          createUser={visibleCreateUser}
          isCreateExiting={isCreateExiting}
          isCreatingUser={isCreatingUser}
          showCreatePassword={showCreatePassword}
          createFieldErrors={createFieldErrors}
          currentUser={currentUser}
          setCreateUser={setCreateUser}
          setCreateFieldErrors={setCreateFieldErrors}
          setShowCreatePassword={setShowCreatePassword}
          handleCreateUser={handleCreateUser}
          t={t}
        />
      ) : null}

      {visibleEditUser ? (
        <AdminEditUserModal
          visibleEditUser={visibleEditUser}
          isEditExiting={isEditExiting}
          isSavingUser={isSavingUser}
          editFieldErrors={editFieldErrors}
          currentUser={currentUser}
          setEditUser={setEditUser}
          setVisibleEditUser={setVisibleEditUser}
          setEditFieldErrors={setEditFieldErrors}
          handleSaveUser={handleSaveUser}
          t={t}
        />
      ) : null}

      <ConfirmDialog
        dialog={confirmDialog}
        isWorking={isConfirmWorking}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={() => void handleConfirmDialog()}
      />
    </div>
  )
}
