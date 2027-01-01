import '../../styles/core/admin-drawers-and-audit.css'
import '../../styles/core/subscriptions-redesign.css'
import '../../styles/core/rich-announcements.css'
import { Suspense, lazy, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { BarChart3, Check, ChevronDown, Crown, FileText, Filter, Flag, LifeBuoy, Search, Users } from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { AdminTabSkeleton } from '../ui/PageSkeletons'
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
    pageSize,
    setPageSize,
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
  const [hasOpenedDrawer, setHasOpenedDrawer] = useState(isDrawerOpen)

  useEffect(() => {
    if (isDrawerOpen) {
      setHasOpenedDrawer(true)
    }
  }, [isDrawerOpen])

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
            <AdminTimeFilterDropdown
              value={timeFilter}
              onChange={setTimeFilter}
              ariaLabel={t('filterTimeRange', { defaultValue: 'Lọc theo khoảng thời gian' })}
              options={[
                { value: '7days', label: t('filter7Days') },
                { value: '30days', label: t('filter30Days') },
                { value: 'all', label: t('filterAllTime') },
              ]}
            />
          ) : null}
        </div>
      </header>

      {pageError ? (
        <div className="admin-error-message" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <span>{pageError}</span>
          <button type="button" className="btn-secondary" onClick={() => void refreshStats()}>
            {t('retryBtn', { defaultValue: 'Thử lại' })}
          </button>
        </div>
      ) : null}

      <nav
        className="admin-nav-tabs"
        data-tour="admin-nav-tabs"
        role="tablist"
        aria-label={t('navTabsAria', { defaultValue: 'Điều hướng khu vực quản trị' })}
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'dashboard'}
          className={`admin-nav-tab ${activeTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => setActiveTab('dashboard')}
        >
          <BarChart3 size={17} />
          <span>{t('tabDashboard')}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'users'}
          className={`admin-nav-tab ${activeTab === 'users' ? 'active' : ''}`}
          onClick={() => setActiveTab('users')}
        >
          <Users size={17} />
          <span>{t('tabUsers')}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'subscriptions'}
          className={`admin-nav-tab ${activeTab === 'subscriptions' ? 'active' : ''}`}
          onClick={() => setActiveTab('subscriptions')}
        >
          <Crown size={17} />
          <span>{t('tabSubscriptions', { defaultValue: 'Gói đăng ký' })}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'moderation'}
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
          role="tab"
          aria-selected={activeTab === 'support'}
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
          role="tab"
          aria-selected={activeTab === 'audit'}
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
            pageSize={pageSize}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize)
              setPage(1)
            }}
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
        <Suspense fallback={<AdminTabSkeleton />}>
          <div className="admin-tab-pane admin-tab-moderation">
            <ModerationPanel pushToast={pushToast} />

            <AdminReportsSection
              reportStatus={reportStatus}
              onChangeReportStatus={setReportStatus}
              pendingMessageReports={stats.pendingMessageReports}
              pendingUserReports={stats.pendingUserReports}
              pendingContentReports={stats.pendingContentReports}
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
        <Suspense fallback={<AdminTabSkeleton />}>
          <AdminSubscriptionsTab
            currentUserRole={currentUser?.role}
            pushToast={pushToast}
            onOpenUserById={(publicId) => void handleOpenUserById(publicId)}
          />
        </Suspense>
      )}

      {activeTab === 'support' && (
        <Suspense fallback={<AdminTabSkeleton />}>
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
        <Suspense fallback={<AdminTabSkeleton />}>
          <div className="admin-tab-pane admin-tab-audit">
            <AdminAuditLogsTab currentUserRole={currentUser?.role} pushToast={pushToast} />
          </div>
        </Suspense>
      )}
      </div>

      {(hasOpenedDrawer || isDrawerOpen) && (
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

function AdminTimeFilterDropdown({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: string
  onChange: (value: string) => void
  options: Array<{ value: string; label: string }>
  ariaLabel: string
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const currentIndex = Math.max(
    0,
    options.findIndex((item) => item.value === value),
  )
  const selected = options[currentIndex] ?? options[0]

  useEffect(() => {
    if (!open) return undefined
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex = (currentIndex + delta + options.length) % options.length
      onChange(options[nextIndex].value)
    }
  }

  return (
    <div className="composer-privacy-picker admin-time-filter-picker" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className={`composer-privacy-select composer-privacy-trigger${open ? ' is-open' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
      >
        <Filter size={14} aria-hidden="true" />
        <span>{selected?.label}</span>
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={`composer-privacy-chevron${open ? ' is-rotated' : ''}`}
        />
      </button>

      {open ? (
        <div aria-label={ariaLabel} className="composer-privacy-menu" role="listbox">
          {options.map((option) => {
            const isSelected = option.value === selected?.value
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`composer-privacy-option${isSelected ? ' is-selected' : ''}`}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                  triggerRef.current?.focus()
                }}
              >
                <span className="composer-privacy-option-label">{option.label}</span>
                {isSelected ? <Check size={14} className="composer-privacy-check" aria-hidden="true" /> : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
