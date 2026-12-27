import { useMemo } from 'react';
import {
  RefreshCw,
  Loader2,
  Download,
  FileSpreadsheet,
  Plus,
  Lock,
  Unlock,
  Trash2,
  X,
  Edit2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crown,
  Headset,
  ShieldCheck,
  User,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import type { AdminUser, AdminUserRole, AdminUserStatus, AdminUsersPagination } from '../../../services/api/adminApi';
import {
  getRoleLabel,
  getUserStatusFilterLabel,
  getGenderFilterLabel,
  getStatusLabel,
  formatLastLogin,
  USER_GENDERS,
  USER_ROLES,
  USER_STATUSES,
  type UserGenderFilter,
} from './AdminUtils';
import { AvatarFallback } from '../../ui/AvatarFallback';
import { PlanBadge } from '../../ui/PlanBadge';
import { VerifiedBadge } from '../../ui/VerifiedBadge';
import { useResizableColumns, type ResizableColumnConfig } from '../../../hooks/ui/useResizableColumns';
import { AdminColGroup, AdminColResizer } from './AdminResizableTableParts';
import { AdminSelect } from './AdminSelect';
import { AdminColumnVisibilityMenu } from './AdminColumnVisibilityMenu';
import { useVisibleColumns } from '../../../hooks/ui/useVisibleColumns';

const USERS_TABLE_LOCKED_COLUMNS = ['select', 'user', 'actions'] as const;

const USERS_TABLE_COLUMNS: readonly ResizableColumnConfig[] = [
  { key: 'select', defaultWidth: 48, minWidth: 44, maxWidth: 64, resizable: false },
  { key: 'user', defaultWidth: 290, minWidth: 210, maxWidth: 480 },
  { key: 'role', defaultWidth: 165, minWidth: 145, maxWidth: 260 },
  { key: 'account', defaultWidth: 145, minWidth: 110, maxWidth: 240 },
  { key: 'createdAt', defaultWidth: 195, minWidth: 175, maxWidth: 280 },
  { key: 'lastLogin', defaultWidth: 195, minWidth: 175, maxWidth: 280 },
  { key: 'actions', defaultWidth: 145, minWidth: 120, maxWidth: 220 },
];

export type UserSortField = 'createdAt' | 'lastLogin' | 'name' | 'role';

const USER_PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;

type Props = {
  users: AdminUser[];
  isUsersLoading: boolean;
  isExporting?: boolean;
  selectedUsers: AdminUser[];
  selectedUserIds: Set<string>;
  selectableUserIds: string[];
  isAllCurrentPageSelected: boolean;
  canEditUser?: (user: AdminUser) => boolean;
  canMutateUser: (user: AdminUser) => boolean;
  roleFilter: AdminUserRole | 'all';
  statusFilter: AdminUserStatus | 'all';
  genderFilter: UserGenderFilter;
  hasUserFilters: boolean;
  pagination: AdminUsersPagination;
  page: number;
  pageSize: number;
  onPageSizeChange: (nextSize: number) => void;
  sortBy: UserSortField;
  sortDir: 'asc' | 'desc';
  onSortChange: (field: UserSortField) => void;
  busyBulkAction: 'lock' | 'unlock' | 'delete' | null;
  busyLockUserId: string | null;
  debouncedSearch: string;
  setRoleFilter: (role: AdminUserRole | 'all') => void;
  setStatusFilter: (status: AdminUserStatus | 'all') => void;
  setGenderFilter: (gender: UserGenderFilter) => void;
  setPage: (page: number | ((p: number) => number)) => void;
  refreshUsers: (showSuccess?: boolean) => Promise<void>;
  handleExportUsers: (format?: 'csv' | 'xlsx') => void;
  setCreateUser: (state: any) => void;
  emptyCreateUser: any;
  handleUserFilterChange: (setter: any, value: any) => void;
  openBulkLockDialog: (shouldLock: boolean) => void;
  openBulkDeleteDialog: () => void;
  toggleCurrentPageSelection: (checked: boolean) => void;
  toggleUserSelection: (id: string, checked: boolean) => void;
  setEditUser: (user: any) => void;
  createEditState: (user: AdminUser) => any;
  openLockDialog: (user: AdminUser) => void;
  openDeleteDialog: (user: AdminUser) => void;
  t: any;
  formatNumber: (n: number) => string;
  onSelectUser?: (user: AdminUser) => void;
};

export function AdminUsersTab({
  users,
  isUsersLoading,
  isExporting = false,
  selectedUsers,
  selectedUserIds,
  selectableUserIds,
  isAllCurrentPageSelected,
  canEditUser,
  canMutateUser,
  roleFilter,
  statusFilter,
  genderFilter,
  hasUserFilters,
  pagination,
  page,
  pageSize,
  onPageSizeChange,
  sortBy,
  sortDir,
  onSortChange,
  busyBulkAction,
  busyLockUserId,
  debouncedSearch,
  setRoleFilter,
  setStatusFilter,
  setGenderFilter,
  setPage,
  refreshUsers,
  handleExportUsers,
  setCreateUser,
  emptyCreateUser,
  handleUserFilterChange,
  openBulkLockDialog,
  openBulkDeleteDialog,
  toggleCurrentPageSelection,
  toggleUserSelection,
  setEditUser,
  createEditState,
  openLockDialog,
  openDeleteDialog,
  t,
  formatNumber,
  onSelectUser,
}: Props) {
  const { columnWidths, resizingKey, startResize, resetColumnWidth } = useResizableColumns(
    'admin-users',
    USERS_TABLE_COLUMNS,
  );
  const colVis = useVisibleColumns('admin-users', USERS_TABLE_COLUMNS, USERS_TABLE_LOCKED_COLUMNS);
  const columnDefs = useMemo(
    () => [
      { key: 'select', label: t('selectUserLabel'), locked: true },
      { key: 'user', label: t('colUser'), locked: true },
      { key: 'role', label: t('colRole') },
      { key: 'account', label: t('colAccount') },
      { key: 'createdAt', label: t('colCreatedAt') },
      { key: 'lastLogin', label: t('colLastLogin') },
      { key: 'actions', label: t('colActions'), locked: true },
    ],
    [t],
  );

  const renderSortIcon = (field: UserSortField) => {
    if (sortBy !== field) return <ArrowUpDown size={13} style={{ opacity: 0.45 }} />;
    return sortDir === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />;
  };

  const tableContent = useMemo(() => {
    if (isUsersLoading) {
      return Array.from({ length: 5 }).map((_, i) => (
        <tr key={i} className="skeleton-row">
          {colVis.isVisible('select') ? (
            <td data-label={t('selectUserLabel')}><div className="skeleton skeleton-icon" /></td>
          ) : null}
          {colVis.isVisible('user') ? (
            <td data-label={t('colUser')}>
              <div className="user-cell">
                <div className="skeleton skeleton-avatar" />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="skeleton skeleton-text" style={{ width: '120px', height: '16px' }} />
                  <div className="skeleton skeleton-text" style={{ width: '160px', height: '12px' }} />
                </div>
              </div>
            </td>
          ) : null}
          {colVis.isVisible('role') ? (
            <td data-label={t('colRole')}><div className="skeleton skeleton-text" style={{ width: '80px', height: '24px', borderRadius: '12px' }} /></td>
          ) : null}
          {colVis.isVisible('account') ? (
            <td data-label={t('colAccount')}><div className="skeleton skeleton-text" style={{ width: '100px', height: '24px', borderRadius: '12px' }} /></td>
          ) : null}
          {colVis.isVisible('createdAt') ? (
            <td data-label={t('colCreatedAt')}><div className="skeleton skeleton-text" style={{ width: '140px', height: '16px' }} /></td>
          ) : null}
          {colVis.isVisible('lastLogin') ? (
            <td data-label={t('colLastLogin')}><div className="skeleton skeleton-text" style={{ width: '140px', height: '16px' }} /></td>
          ) : null}
          {colVis.isVisible('actions') ? (
            <td data-label={t('colActions')} onClick={(e) => e.stopPropagation()}>
              <div className="action-buttons">
                <div className="skeleton skeleton-icon" />
                <div className="skeleton skeleton-icon" />
                <div className="skeleton skeleton-icon" />
              </div>
            </td>
          ) : null}
        </tr>
      ));
    }

    if (users.length === 0) {
      return (
        <tr>
          <td colSpan={colVis.visibleCount}>
            <div className="admin-empty-row">
              {debouncedSearch ? t('noMatchingUsers') : t('noUsers')}
            </div>
          </td>
        </tr>
      );
    }

    return users.map((user) => {
      const isLocked = !user.isActive;
      const isLockBusy = busyLockUserId === user.id;
      const mutable = canMutateUser(user);
      const editable = canEditUser ? canEditUser(user) : true;

      return (
        <tr key={user.id} className="admin-user-row clickable" onClick={() => onSelectUser?.(user)} style={{ cursor: 'pointer' }}>
          {colVis.isVisible('select') ? (
            <td className="admin-select-cell" data-label={t('selectUserLabel')} onClick={(e) => e.stopPropagation()}>
              <input
                aria-label={t('selectUserAria', { name: user.name })}
                checked={selectedUserIds.has(user.id)}
                disabled={!mutable}
                type="checkbox"
                onChange={(event) => toggleUserSelection(user.id, event.target.checked)}
              />
            </td>
          ) : null}
          {colVis.isVisible('user') ? (
            <td data-label={t('colUser')}>
              <div className="user-cell">
                <AvatarFallback className="user-avatar" name={user.fullName} src={user.avatarUrl} />
                <div>
                  <strong className="user-cell-name-row">
                    <span className="user-cell-name-text" title={user.name}>{user.name}</span>
                    <VerifiedBadge verified={user.isVerifiedBadge} role={user.role} size="xs" />
                    <PlanBadge tier={user.effectivePlanTier || user.planTier} size="xs" />
                  </strong>
                  <span title={user.email}>{user.email}</span>
                </div>
              </div>
            </td>
          ) : null}
          {colVis.isVisible('role') ? (
            <td data-label={t('colRole')}>
              <span className={`role-badge role-${user.role}`}>
                {user.role === 'owner' ? (
                  <Crown size={12} aria-hidden="true" />
                ) : user.role === 'admin' ? (
                  <ShieldCheck size={12} aria-hidden="true" />
                ) : user.role === 'agent' ? (
                  <Headset size={12} aria-hidden="true" />
                ) : (
                  <User size={12} aria-hidden="true" />
                )}
                <span>{getRoleLabel(user.role, t)}</span>
              </span>
            </td>
          ) : null}
          {colVis.isVisible('account') ? (
            <td data-label={t('colAccount')}>
              <span className={`status-badge status-${user.status}`}>
                {isLocked ? <Lock size={12} /> : <CheckCircle2 size={12} />}
                {getStatusLabel(user.status, t)}
              </span>
            </td>
          ) : null}
          {colVis.isVisible('createdAt') ? (
            <td className="text-muted admin-date-cell" data-label={t('colCreatedAt')}>{user.createdAt ? formatLastLogin(user.createdAt, t) : t('na')}</td>
          ) : null}
          {colVis.isVisible('lastLogin') ? (
            <td className="text-muted admin-date-cell" data-label={t('colLastLogin')}>{formatLastLogin(user.lastLogin, t)}</td>
          ) : null}
          {colVis.isVisible('actions') ? (
            <td data-label={t('colActions')} onClick={(e) => e.stopPropagation()}>
              <div className="action-buttons">
                <button
                  disabled={!editable}
                  title={t('editTitle')}
                  type="button"
                  onClick={() => setEditUser(createEditState(user))}
                >
                  <Edit2 size={16} />
                </button>
                <button
                  className={isLocked ? 'text-success' : 'text-warning'}
                  disabled={isLockBusy || !mutable}
                  title={isLocked ? t('unlockAccountTitle') : t('lockAccountTitle')}
                  aria-label={isLocked ? t('unlockAccountTitle') : t('lockAccountTitle')}
                  type="button"
                  onClick={() => openLockDialog(user)}
                >
                  {isLockBusy ? <Loader2 size={16} /> : isLocked ? <Lock size={16} /> : <Unlock size={16} />}
                </button>
                <button
                  title={t('deleteTitle')}
                  className="text-danger"
                  disabled={!mutable}
                  type="button"
                  onClick={() => openDeleteDialog(user)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </td>
          ) : null}
        </tr>
      );
    });
  }, [
    busyLockUserId,
    canEditUser,
    canMutateUser,
    colVis.isVisible,
    colVis.visibleCount,
    createEditState,
    debouncedSearch,
    isUsersLoading,
    onSelectUser,
    openDeleteDialog,
    openLockDialog,
    selectedUserIds,
    setEditUser,
    t,
    toggleUserSelection,
    users,
  ]);

  return (
    <div className="admin-content-section">
      <div className="section-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
        <h2>{t('userListSection')}</h2>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <AdminColumnVisibilityMenu
            columns={columnDefs}
            isVisible={colVis.isVisible}
            onToggle={colVis.toggleColumn}
            onShowAll={colVis.showAllColumns}
            visibleCount={colVis.visibleCount}
            totalCount={colVis.totalCount}
            hasHiddenColumns={colVis.hasHiddenColumns}
          />
          <button className="btn-secondary" disabled={isUsersLoading} onClick={() => void refreshUsers(true)} type="button">
            {isUsersLoading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
            {t('refreshBtn')}
          </button>
          <button className="btn-secondary" disabled={isExporting || isUsersLoading} onClick={() => handleExportUsers('csv')} type="button">
            {isExporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
            {selectedUsers.length > 0 ? t('exportSelectedBtn') : t('exportCSVBtn')}
          </button>
          <button className="btn-secondary admin-btn-excel" disabled={isExporting || isUsersLoading} onClick={() => handleExportUsers('xlsx')} type="button">
            {isExporting ? <Loader2 size={15} className="animate-spin" /> : <FileSpreadsheet size={15} />}
            {selectedUsers.length > 0
              ? t('exportSelectedExcelBtn', { defaultValue: 'Xuất Excel đã chọn' })
              : t('exportExcelBtn', { defaultValue: 'Xuất Excel' })}
          </button>
          <button className="btn-primary" onClick={() => setCreateUser(emptyCreateUser)} type="button">
            <Plus size={16} />
            {t('addUserBtn')}
          </button>
        </div>
      </div>

      <div className="admin-user-toolbar">
        <div className="admin-user-filters">
          <div className="admin-user-filter-item">
            <span>{t('roleFilterLabel')}</span>
            <AdminSelect
              value={roleFilter}
              ariaLabel={t('roleFilterLabel')}
              onChange={(nextRole) => handleUserFilterChange(setRoleFilter, nextRole as AdminUserRole | 'all')}
              options={USER_ROLES.map((role) => ({
                value: role,
                label: getRoleLabel(role, t),
              }))}
            />
          </div>
          <div className="admin-user-filter-item">
            <span>{t('accountFilterLabel')}</span>
            <AdminSelect
              value={statusFilter}
              ariaLabel={t('accountFilterLabel')}
              onChange={(nextStatus) => handleUserFilterChange(setStatusFilter, nextStatus as AdminUserStatus | 'all')}
              options={USER_STATUSES.map((status) => ({
                value: status,
                label: getUserStatusFilterLabel(status, t),
              }))}
            />
          </div>
          <div className="admin-user-filter-item">
            <span>{t('genderFilterLabel')}</span>
            <AdminSelect
              value={genderFilter}
              ariaLabel={t('genderFilterLabel')}
              onChange={(nextGender) => handleUserFilterChange(setGenderFilter, nextGender as UserGenderFilter)}
              options={USER_GENDERS.map((gender) => ({
                value: gender,
                label: getGenderFilterLabel(gender, t),
              }))}
            />
          </div>
          <button
            disabled={!hasUserFilters}
            type="button"
            onClick={() => {
              setRoleFilter('all');
              setStatusFilter('all');
              setGenderFilter('all');
              setPage(1);
            }}
          >
            <X size={14} />
            {t('clearFiltersBtn')}
          </button>
        </div>

        <div className="admin-bulk-actions">
          <span>{t('selectedUsersCount', { count: selectedUsers.length })}</span>
          <button disabled={selectedUsers.length === 0 || Boolean(busyBulkAction)} type="button" onClick={() => openBulkLockDialog(true)}>
            {busyBulkAction === 'lock' ? <Loader2 size={14} /> : <Lock size={14} />}
            {t('lockSelectedBtn')}
          </button>
          <button disabled={selectedUsers.length === 0 || Boolean(busyBulkAction)} type="button" onClick={() => openBulkLockDialog(false)}>
            {busyBulkAction === 'unlock' ? <Loader2 size={14} /> : <Unlock size={14} />}
            {t('unlockSelectedBtn')}
          </button>
          <button className="is-danger" disabled={selectedUsers.length === 0 || Boolean(busyBulkAction)} type="button" onClick={openBulkDeleteDialog}>
            {busyBulkAction === 'delete' ? <Loader2 size={14} /> : <Trash2 size={14} />}
            {t('deleteSelectedBtn')}
          </button>
        </div>
      </div>

      <div className="admin-table-wrapper">
        <table className="admin-table admin-table--resizable">
          <AdminColGroup columns={colVis.visibleColumns} columnWidths={columnWidths} />
          <thead>
            <tr>
              {colVis.isVisible('select') ? (
                <th className="admin-select-cell">
                  <input
                    aria-label={t('selectAllUsersAria')}
                    checked={isAllCurrentPageSelected}
                    disabled={selectableUserIds.length === 0}
                    type="checkbox"
                    onChange={(event) => toggleCurrentPageSelection(event.target.checked)}
                  />
                </th>
              ) : null}
              {colVis.isVisible('user') ? (
                <th className="admin-th-resizable">
                  <button type="button" className="admin-sort-btn" onClick={() => onSortChange('name')}>
                    {t('colUser')} {renderSortIcon('name')}
                  </button>
                  <AdminColResizer columnKey="user" isResizing={resizingKey === 'user'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
              ) : null}
              {colVis.isVisible('role') ? (
                <th className="admin-th-resizable">
                  <button type="button" className="admin-sort-btn" onClick={() => onSortChange('role')}>
                    {t('colRole')} {renderSortIcon('role')}
                  </button>
                  <AdminColResizer columnKey="role" isResizing={resizingKey === 'role'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
              ) : null}
              {colVis.isVisible('account') ? (
                <th className="admin-th-resizable">
                  <span>{t('colAccount')}</span>
                  <AdminColResizer columnKey="account" isResizing={resizingKey === 'account'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
              ) : null}
              {colVis.isVisible('createdAt') ? (
                <th className="admin-th-resizable">
                  <button type="button" className="admin-sort-btn" onClick={() => onSortChange('createdAt')}>
                    {t('colCreatedAt')} {renderSortIcon('createdAt')}
                  </button>
                  <AdminColResizer columnKey="createdAt" isResizing={resizingKey === 'createdAt'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
              ) : null}
              {colVis.isVisible('lastLogin') ? (
                <th className="admin-th-resizable">
                  <button type="button" className="admin-sort-btn" onClick={() => onSortChange('lastLogin')}>
                    {t('colLastLogin')} {renderSortIcon('lastLogin')}
                  </button>
                  <AdminColResizer columnKey="lastLogin" isResizing={resizingKey === 'lastLogin'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
              ) : null}
              {colVis.isVisible('actions') ? (
                <th className="admin-th-resizable">
                  <span>{t('colActions')}</span>
                  <AdminColResizer columnKey="actions" isResizing={resizingKey === 'actions'} onStartResize={startResize} onResetWidth={resetColumnWidth} />
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>{tableContent}</tbody>
        </table>
      </div>

      <div className="admin-pagination">
        <div className="admin-pagination-info">
          <span>
            {isUsersLoading ? t('loadingTxt') : t('usersCount', { count: formatNumber(pagination.total) as unknown as number })}
          </span>
          <div className="admin-sub-page-size">
            <span>{t('rowsPerPage', { defaultValue: 'Hiển thị' })}</span>
            <AdminSelect
              value={String(pageSize)}
              ariaLabel={t('rowsPerPage', { defaultValue: 'Hiển thị' })}
              disabled={isUsersLoading}
              className="admin-sub-pagesize-picker"
              onChange={(nextValue) => onPageSizeChange(Number(nextValue))}
              options={USER_PAGE_SIZE_OPTIONS.map((size) => ({
                value: String(size),
                label: String(size),
              }))}
            />
          </div>
        </div>
        <div className="admin-pagination-actions">
          <button
            disabled={isUsersLoading || page <= 1}
            type="button"
            onClick={() => setPage((currentPage) => Math.max(1, currentPage - 1))}
          >
            <ChevronLeft size={15} strokeWidth={2.2} aria-hidden="true" />
            <span>{t('prevBtn')}</span>
          </button>
          <span className="admin-page-indicator">
            {t('pageIndicator', { page: pagination.page, totalPages: pagination.totalPages })}
          </span>
          <button
            disabled={isUsersLoading || page >= pagination.totalPages}
            type="button"
            onClick={() => setPage((currentPage) => currentPage + 1)}
          >
            <span>{t('nextBtn')}</span>
            <ChevronRight size={15} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
