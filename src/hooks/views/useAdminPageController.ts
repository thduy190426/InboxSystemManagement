import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  USER_GENDERS,
  USER_ROLES,
  USER_STATUSES,
  formatLastLogin,
  getErrorMessage,
  getGenderLabel,
  getRoleLabel,
  getStatusLabel,
  type UserGenderFilter,
} from '../../components/views/admin/AdminUtils'
import type { UserSortField } from '../../components/views/admin/AdminUsersTab'
import { exportToCSV, exportToExcel } from '../../utils/exportUtils'
import {
  createAdminUser,
  deleteUser,
  fetchAdminStats,
  fetchAdminUserDetails,
  fetchAdminUsers,
  lockAdminUser,
  unlockAdminUser,
  updateAdminUser,
  type AdminStats,
  type AdminUser,
  type AdminUserRole,
  type AdminUserStatus,
  type AdminUsersPagination,
  type MessageReportStatus,
} from '../../services/api/adminApi'
import { ApiRequestError } from '../../services/api/apiClient'
import type { AuthUser } from '../../services/api/authApi'
import type { ConfirmDialogState } from '../../components/ui/ConfirmDialog'

export type EditUserState = {
  user: AdminUser
  fullName: string
  displayName: string
  email: string
  phone: string
  gender: string
  role: AdminUserRole
  isVerifiedBadge: boolean
}

export type CreateUserState = {
  fullName: string
  displayName: string
  email: string
  phone: string
  gender: string
  password: string
  role: AdminUserRole
}

export type AdminTab = 'dashboard' | 'users' | 'subscriptions' | 'moderation' | 'support' | 'audit'

const ROLE_RANK: Record<string, number> = { user: 1, agent: 2, admin: 3, owner: 4 }
const USER_PAGE_SIZE = 20
const EDIT_EXIT_DURATION_MS = 180
const ADMIN_TABS: AdminTab[] = ['dashboard', 'users', 'subscriptions', 'moderation', 'support', 'audit']
const REPORT_STATUSES: Array<MessageReportStatus | 'all'> = ['pending', 'reviewed', 'dismissed', 'all']

const emptyStats: AdminStats = {
  totalUsers: 0,
  activeUsers: 0,
  suspendedUsers: 0,
  onlineUsers: 0,
  pendingMessageReports: 0,
  pendingUserReports: 0,
  openSupportTickets: 0,
  alertCount: 0,
  userGrowth: [],
  messageVolume: [],
  roleDistribution: [],
  reportStatusDistribution: [],
  conversationDistribution: [],
}

export const emptyCreateUser: CreateUserState = {
  fullName: '',
  displayName: '',
  email: '',
  phone: '',
  gender: 'unknown',
  password: '',
  role: 'user',
}

export function createEditState(user: AdminUser): EditUserState {
  return {
    user,
    fullName: user.fullName,
    displayName: user.displayName || '',
    email: user.email,
    phone: user.phone || '',
    gender: user.gender || 'unknown',
    role: user.role,
    isVerifiedBadge: Boolean(
      user.isVerifiedBadge || user.role === 'admin' || user.role === 'owner',
    ),
  }
}

function readAdminQueryParams() {
  const params = new URLSearchParams(window.location.search)
  const tabParam = params.get('tab') as AdminTab | null
  const pageParam = Number(params.get('page'))
  const reportStatusParam = params.get('reportStatus') as MessageReportStatus | 'all' | null
  const roleParam = params.get('role') as AdminUserRole | 'all' | null
  const statusParam = params.get('status') as AdminUserStatus | 'all' | null
  const genderParam = params.get('gender') as UserGenderFilter | null

  return {
    tab: tabParam && ADMIN_TABS.includes(tabParam) ? tabParam : ('dashboard' as AdminTab),
    page: Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1,
    search: params.get('search')?.trim() ?? '',
    reportStatus:
      reportStatusParam && REPORT_STATUSES.includes(reportStatusParam) ? reportStatusParam : 'pending',
    role: roleParam && USER_ROLES.includes(roleParam) ? roleParam : 'all',
    status: statusParam && USER_STATUSES.includes(statusParam) ? statusParam : 'all',
    gender: genderParam && USER_GENDERS.includes(genderParam) ? genderParam : 'all',
  }
}

function updateAdminQueryParams(params: {
  tab: AdminTab
  page: number
  search: string
  reportStatus: MessageReportStatus | 'all'
  role: AdminUserRole | 'all'
  status: AdminUserStatus | 'all'
  gender: UserGenderFilter
}) {
  if (window.location.pathname !== '/admin') {
    return
  }

  const query = new URLSearchParams()

  if (params.tab && params.tab !== 'dashboard') query.set('tab', params.tab)
  if (params.search) query.set('search', params.search)
  if (params.page > 1) query.set('page', String(params.page))
  if (params.reportStatus !== 'pending') query.set('reportStatus', params.reportStatus)
  if (params.role !== 'all') query.set('role', params.role)
  if (params.status !== 'all') query.set('status', params.status)
  if (params.gender !== 'all') query.set('gender', params.gender)

  const nextUrl = query.toString() ? `/admin?${query.toString()}` : '/admin'

  if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
    window.history.replaceState(null, '', nextUrl)
  }
}

type UseAdminPageControllerParams = {
  currentUser: AuthUser | null
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

export function useAdminPageController({ currentUser, pushToast }: UseAdminPageControllerParams) {
  const { t } = useTranslation('admin')
  const initialQueryParams = readAdminQueryParams()
  const [activeTab, setActiveTab] = useState<AdminTab>(initialQueryParams.tab)
  const [selectedDetailUser, setSelectedDetailUser] = useState<AdminUser | null>(null)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [timeFilter, setTimeFilter] = useState('30days')
  const [searchQuery, setSearchQuery] = useState(initialQueryParams.search)
  const [debouncedSearch, setDebouncedSearch] = useState(initialQueryParams.search)
  const [roleFilter, setRoleFilter] = useState<AdminUserRole | 'all'>(initialQueryParams.role)
  const [statusFilter, setStatusFilter] = useState<AdminUserStatus | 'all'>(initialQueryParams.status)
  const [genderFilter, setGenderFilter] = useState<UserGenderFilter>(initialQueryParams.gender)
  const [stats, setStats] = useState<AdminStats>(emptyStats)
  const [users, setUsers] = useState<AdminUser[]>([])
  const [pagination, setPagination] = useState<AdminUsersPagination>({
    page: 1,
    limit: USER_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  })
  const [isStatsLoading, setIsStatsLoading] = useState(true)
  const [isUsersLoading, setIsUsersLoading] = useState(true)
  const [reportStatus, setReportStatus] = useState<MessageReportStatus | 'all'>(initialQueryParams.reportStatus)
  const [page, setPage] = useState(initialQueryParams.page)
  const [pageSize, setPageSize] = useState<number>(USER_PAGE_SIZE)
  const [pageError, setPageError] = useState<string | null>(null)
  const [editUser, setEditUser] = useState<EditUserState | null>(null)
  const [visibleEditUser, setVisibleEditUser] = useState<EditUserState | null>(null)
  const visibleEditUserRef = useRef<EditUserState | null>(null)
  visibleEditUserRef.current = visibleEditUser
  const [createUser, setCreateUser] = useState<CreateUserState | null>(null)
  const [visibleCreateUser, setVisibleCreateUser] = useState<CreateUserState | null>(null)
  const visibleCreateUserRef = useRef<CreateUserState | null>(null)
  visibleCreateUserRef.current = visibleCreateUser
  const [isEditExiting, setIsEditExiting] = useState(false)
  const [isCreateExiting, setIsCreateExiting] = useState(false)
  const [isSavingUser, setIsSavingUser] = useState(false)
  const [isCreatingUser, setIsCreatingUser] = useState(false)
  const [isExportingUsers, setIsExportingUsers] = useState(false)
  const [showCreatePassword, setShowCreatePassword] = useState(false)
  const [createFieldErrors, setCreateFieldErrors] = useState<Record<string, string>>({})
  const [editFieldErrors, setEditFieldErrors] = useState<Record<string, string>>({})
  const [sortBy, setSortBy] = useState<UserSortField>('createdAt')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [busyLockUserId, setBusyLockUserId] = useState<string | null>(null)
  const [busyBulkAction, setBusyBulkAction] = useState<'lock' | 'unlock' | 'delete' | null>(null)
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(() => new Set())
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [isConfirmWorking, setIsConfirmWorking] = useState(false)
  const hasMountedSearchEffectRef = useRef(false)
  const suppressSearchEffectRef = useRef(false)
  const lastErrorToastRef = useRef<{ message: string; timestamp: number }>({ message: '', timestamp: 0 })

  function pushErrorToastDeduped(message: string) {
    const now = Date.now()
    if (lastErrorToastRef.current.message === message && now - lastErrorToastRef.current.timestamp < 2500) {
      return
    }
    lastErrorToastRef.current = { message, timestamp: now }
    pushToast?.(message, 'error')
  }

  const actorRank = ROLE_RANK[currentUser?.role || ''] || 0
  const canMutateUser = (user: AdminUser) =>
    user.id !== currentUser?.id && (ROLE_RANK[user.role] || 0) < actorRank
  const canEditUser = (user: AdminUser) =>
    user.id === currentUser?.id || (ROLE_RANK[user.role] || 0) < actorRank

  const selectedUsers = useMemo(
    () => users.filter((user) => selectedUserIds.has(user.id) && canMutateUser(user)),
    [selectedUserIds, users, currentUser?.id, actorRank],
  )
  const selectableUserIds = useMemo(
    () => users.filter((user) => canMutateUser(user)).map((user) => user.id),
    [users, currentUser?.id, actorRank],
  )
  const isAllCurrentPageSelected =
    selectableUserIds.length > 0 && selectableUserIds.every((userId) => selectedUserIds.has(userId))
  const hasUserFilters = roleFilter !== 'all' || statusFilter !== 'all' || genderFilter !== 'all'

  const handleSortChange = (field: UserSortField) => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(field)
      setSortDir(field === 'name' || field === 'role' ? 'asc' : 'desc')
    }
    setPage(1)
  }

  const handleExportUsers = async (format: 'csv' | 'xlsx' = 'csv') => {
    const headers = [
      'ID',
      t('colUser'),
      t('displayNameLabel'),
      t('emailLabel'),
      t('phoneLabel', { defaultValue: 'Số điện thoại' }),
      t('colRole'),
      t('verifiedBadgeLabel', { defaultValue: 'Tick xanh xác minh' }),
      t('planLabel', { defaultValue: 'Gói đăng ký' }),
      t('colAccount'),
      t('colGender'),
      t('colLastLogin'),
      t('colCreatedAt'),
    ]

    let sourceUsers = selectedUsers
    if (sourceUsers.length === 0) {
      if (pagination.total <= users.length) {
        sourceUsers = users
      } else {
        setIsExportingUsers(true)
        try {
          const allCollected: AdminUser[] = []
          const totalExportPages = Math.min(10, Math.ceil(pagination.total / 100))
          for (let p = 1; p <= totalExportPages; p += 1) {
            const res = await fetchAdminUsers({
              page: p,
              limit: 100,
              search: debouncedSearch,
              role: roleFilter,
              status: statusFilter,
              gender: genderFilter,
              sortBy,
              sortDir,
            })
            allCollected.push(...res.users)
            if (p >= res.pagination.totalPages) break
          }
          sourceUsers = allCollected
        } catch (error) {
          pushToast?.(getErrorMessage(error, t('usersLoadErr')), 'error')
          setIsExportingUsers(false)
          return
        } finally {
          setIsExportingUsers(false)
        }
      }
    }

    const data = sourceUsers.map((u) => [
      u.id,
      u.fullName,
      u.displayName || '',
      u.email,
      u.phone || '',
      getRoleLabel(u.role, t),
      u.isVerifiedBadge || u.role === 'admin' || u.role === 'owner'
        ? t('yesLabel', { defaultValue: 'Có' })
        : t('noLabel', { defaultValue: 'Không' }),
      (u.effectivePlanTier || u.planTier || 'free').toUpperCase(),
      getStatusLabel(u.status, t),
      getGenderLabel(u.gender, t),
      formatLastLogin(u.lastLogin, t),
      u.createdAt ? formatLastLogin(u.createdAt, t) : t('na'),
    ])
    const dateStamp = new Date().toISOString().slice(0, 10)
    if (format === 'xlsx') {
      exportToExcel(`users_export_${dateStamp}.xlsx`, headers, data, {
        sheetName: t('userListSection', { defaultValue: 'Users' }),
      })
    } else {
      exportToCSV(`users_export_${dateStamp}.csv`, headers, data)
    }
    pushToast?.(
      selectedUsers.length > 0
        ? t('exportSelectedUsersSuccess', { count: selectedUsers.length })
        : t('exportUsersSuccess'),
      'info',
    )
  }

  useEffect(() => {
    function handleLocationChange() {
      const params = readAdminQueryParams()
      suppressSearchEffectRef.current = true
      setActiveTab(params.tab)
      setSearchQuery(params.search)
      setDebouncedSearch(params.search)
      setPage(params.page)
      setReportStatus(params.reportStatus)
      setRoleFilter(params.role)
      setStatusFilter(params.status)
      setGenderFilter(params.gender)
    }

    window.addEventListener('popstate', handleLocationChange)
    return () => window.removeEventListener('popstate', handleLocationChange)
  }, [])

  useEffect(() => {
    if (editUser) {
      setVisibleEditUser(editUser)
      setIsEditExiting(false)
      return
    }

    if (!visibleEditUserRef.current) {
      return
    }

    setIsEditExiting(true)
    const timer = window.setTimeout(() => {
      setVisibleEditUser(null)
      setIsEditExiting(false)
    }, EDIT_EXIT_DURATION_MS)

    return () => window.clearTimeout(timer)
  }, [editUser])

  useEffect(() => {
    if (createUser) {
      setVisibleCreateUser(createUser)
      setIsCreateExiting(false)
      return
    }

    if (!visibleCreateUserRef.current) {
      return
    }

    setIsCreateExiting(true)
    const timer = window.setTimeout(() => {
      setVisibleCreateUser(null)
      setIsCreateExiting(false)
    }, EDIT_EXIT_DURATION_MS)

    return () => window.clearTimeout(timer)
  }, [createUser])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || confirmDialog) return
      if (event.key !== 'Escape') return
      if (createUser && !isCreatingUser && !isCreateExiting) {
        setCreateUser(null)
        setCreateFieldErrors({})
      } else if (editUser && !isSavingUser && !isEditExiting) {
        setEditUser(null)
        setEditFieldErrors({})
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [confirmDialog, createUser, editUser, isCreateExiting, isCreatingUser, isEditExiting, isSavingUser])

  useEffect(() => {
    if (!hasMountedSearchEffectRef.current) {
      hasMountedSearchEffectRef.current = true
      return
    }

    if (suppressSearchEffectRef.current) {
      suppressSearchEffectRef.current = false
      return
    }

    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim())
      setPage(1)
    }, 350)

    return () => window.clearTimeout(timer)
  }, [searchQuery])

  useEffect(() => {
    updateAdminQueryParams({
      tab: activeTab,
      page,
      reportStatus,
      search: debouncedSearch,
      role: roleFilter,
      status: statusFilter,
      gender: genderFilter,
    })
  }, [activeTab, debouncedSearch, genderFilter, page, reportStatus, roleFilter, statusFilter])

  useEffect(() => {
    setSelectedUserIds(new Set())
  }, [debouncedSearch, genderFilter, page, roleFilter, statusFilter])

  useEffect(() => {
    const controller = new AbortController()
    let isMounted = true

    async function loadStats() {
      setIsStatsLoading(true)
      try {
        const nextStats = await fetchAdminStats(timeFilter, { signal: controller.signal })
        if (isMounted && !controller.signal.aborted) {
          setStats(nextStats)
          window.dispatchEvent(new CustomEvent('admin:alerts-changed', {
            detail: { count: (nextStats.alertCount || 0) + (nextStats.openSupportTickets ?? 0) },
          }))
        }
      } catch (error) {
        if (controller.signal.aborted) return
        const message = getErrorMessage(error, t('statsLoadErr'))
        if (isMounted) {
          setPageError(message)
          pushErrorToastDeduped(message)
        }
      } finally {
        if (isMounted && !controller.signal.aborted) {
          setIsStatsLoading(false)
        }
      }
    }

    void loadStats()
    return () => {
      isMounted = false
      controller.abort()
    }
  }, [pushToast, timeFilter])

  useEffect(() => {
    const handleAlertsSynced = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          alertCount?: number
          pendingMessageReports?: number
          pendingUserReports?: number
          openSupportTickets?: number
        }>
      ).detail
      if (!detail) return
      setStats((current) => ({
        ...current,
        alertCount: typeof detail.alertCount === 'number' ? detail.alertCount : current.alertCount,
        pendingMessageReports:
          typeof detail.pendingMessageReports === 'number'
            ? detail.pendingMessageReports
            : current.pendingMessageReports,
        pendingUserReports:
          typeof detail.pendingUserReports === 'number'
            ? detail.pendingUserReports
            : current.pendingUserReports,
        openSupportTickets:
          typeof detail.openSupportTickets === 'number'
            ? detail.openSupportTickets
            : current.openSupportTickets,
      }))
    }
    window.addEventListener('admin:alerts-synced', handleAlertsSynced)
    return () => window.removeEventListener('admin:alerts-synced', handleAlertsSynced)
  }, [])

  useEffect(() => {
    if (activeTab !== 'users') return
    const controller = new AbortController()
    let isMounted = true

    async function loadUsers() {
      setIsUsersLoading(true)
      try {
        const response = await fetchAdminUsers(
          {
            page,
            limit: pageSize,
            search: debouncedSearch,
            role: roleFilter,
            status: statusFilter,
            gender: genderFilter,
            sortBy,
            sortDir,
          },
          { signal: controller.signal },
        )

        if (isMounted && !controller.signal.aborted) {
          setUsers(response.users)
          setPagination(response.pagination)
          setPageError(null)
        }
      } catch (error) {
        if (controller.signal.aborted) return
        const message = getErrorMessage(error, t('usersLoadErr'))
        if (isMounted) {
          setUsers([])
          setPageError(message)
          pushErrorToastDeduped(message)
        }
      } finally {
        if (isMounted && !controller.signal.aborted) {
          setIsUsersLoading(false)
        }
      }
    }

    void loadUsers()
    return () => {
      isMounted = false
      controller.abort()
    }
  }, [activeTab, debouncedSearch, genderFilter, page, pageSize, pushToast, roleFilter, sortBy, sortDir, statusFilter])

  async function refreshStats() {
    try {
      const nextStats = await fetchAdminStats(timeFilter)
      setStats(nextStats)
      setPageError(null)
      window.dispatchEvent(new CustomEvent('admin:alerts-changed', {
        detail: { count: (nextStats.alertCount || 0) + (nextStats.openSupportTickets ?? 0) },
      }))
    } catch (error) {
      pushErrorToastDeduped(getErrorMessage(error, t('statsRefreshErr')))
    }
  }

  async function handleOpenUserById(publicId: string) {
    const inList = users.find((item) => item.id === publicId)
    if (inList) {
      setSelectedDetailUser(inList)
      setIsDrawerOpen(true)
      return
    }
    try {
      const detail = await fetchAdminUserDetails(publicId)
      setSelectedDetailUser(detail.user)
      setIsDrawerOpen(true)
    } catch (error) {
      pushToast?.(getErrorMessage(error, t('usersLoadErr')), 'error')
    }
  }

  async function refreshUsers(showSuccess = false) {
    setIsUsersLoading(true)
    try {
      const response = await fetchAdminUsers({
        page,
        limit: pageSize,
        search: debouncedSearch,
        role: roleFilter,
        status: statusFilter,
        gender: genderFilter,
        sortBy,
        sortDir,
      })

      setUsers(response.users)
      setPagination(response.pagination)
      setPageError(null)
      if (showSuccess) {
        pushToast?.(t('usersRefreshSuccess'), 'info')
      }
    } catch (error) {
      const message = getErrorMessage(error, t('usersRefreshErr'))
      setUsers([])
      setPageError(message)
      pushErrorToastDeduped(message)
    } finally {
      setIsUsersLoading(false)
    }
  }

  function toggleUserSelection(userId: string, checked: boolean) {
    setSelectedUserIds((currentSelection) => {
      const nextSelection = new Set(currentSelection)
      if (checked) nextSelection.add(userId)
      else nextSelection.delete(userId)
      return nextSelection
    })
  }

  function toggleCurrentPageSelection(checked: boolean) {
    setSelectedUserIds((currentSelection) => {
      const nextSelection = new Set(currentSelection)
      selectableUserIds.forEach((userId) => {
        if (checked) nextSelection.add(userId)
        else nextSelection.delete(userId)
      })
      return nextSelection
    })
  }

  function handleUserFilterChange(
    setter: (value: any) => void,
    value: AdminUserRole | AdminUserStatus | UserGenderFilter | 'all',
  ) {
    setter(value)
    setPage(1)
  }

  function updateUserInList(updatedUser: AdminUser) {
    setUsers((currentUsers) =>
      currentUsers.map((user) => (user.id === updatedUser.id ? updatedUser : user)),
    )
    setSelectedDetailUser((currentSelected) =>
      currentSelected && currentSelected.id === updatedUser.id ? updatedUser : currentSelected,
    )
  }

  async function handleCreateUser() {
    if (!createUser) return

    const fullName = createUser.fullName.trim()
    const displayName = createUser.displayName.trim()
    const email = createUser.email.trim()
    const phone = createUser.phone.trim()
    const password = createUser.password
    const nextErrors: Record<string, string> = {}

    if (fullName.length < 2) nextErrors.fullName = t('nameMinLenErr')
    if (!email) nextErrors.email = t('emailEmptyErr')
    if (password.length < 8) nextErrors.password = t('passwordMinErr')

    if (Object.keys(nextErrors).length > 0) {
      setCreateFieldErrors(nextErrors)
      pushToast?.(Object.values(nextErrors)[0], 'error')
      return
    }

    setCreateFieldErrors({})
    setIsCreatingUser(true)

    try {
      const response = await createAdminUser({
        fullName,
        displayName: displayName || null,
        email,
        phone: phone || null,
        gender: createUser.gender === 'unknown' ? null : createUser.gender,
        password,
        role: createUser.role,
      })

      setUsers((currentUsers) => [response.user, ...currentUsers].slice(0, pageSize))
      setPagination((currentPagination) => ({
        ...currentPagination,
        total: currentPagination.total + 1,
        totalPages: Math.max(1, Math.ceil((currentPagination.total + 1) / currentPagination.limit)),
      }))
      setCreateUser(null)
      setCreateFieldErrors({})
      setShowCreatePassword(false)
      pushToast?.(t('createUserSuccess'), 'info')
      void refreshStats()
    } catch (error) {
      if (error instanceof ApiRequestError && error.errors) {
        setCreateFieldErrors(error.errors)
      }
      pushToast?.(getErrorMessage(error, t('createUserErr')), 'error')
    } finally {
      setIsCreatingUser(false)
    }
  }

  async function handleSaveUser() {
    if (!editUser || !visibleEditUser) return

    const fullName = visibleEditUser.fullName.trim()
    const displayName = visibleEditUser.displayName.trim()
    const email = visibleEditUser.email.trim()
    const phone = visibleEditUser.phone.trim()
    const nextErrors: Record<string, string> = {}

    if (fullName.length < 2) nextErrors.fullName = t('nameMinLenErr')
    if (!email) nextErrors.email = t('emailEmptyErr')

    if (Object.keys(nextErrors).length > 0) {
      setEditFieldErrors(nextErrors)
      pushToast?.(Object.values(nextErrors)[0], 'error')
      return
    }

    setEditFieldErrors({})
    setIsSavingUser(true)

    try {
      const response = await updateAdminUser(editUser.user.id, {
        fullName,
        displayName: displayName || null,
        email,
        phone: phone || null,
        gender: visibleEditUser.gender === 'unknown' ? null : visibleEditUser.gender,
        role: visibleEditUser.role,
        isVerifiedBadge:
          visibleEditUser.role === 'admin' || visibleEditUser.role === 'owner'
            ? true
            : Boolean(visibleEditUser.isVerifiedBadge),
      })

      updateUserInList(response.user)
      setEditUser(null)
      setEditFieldErrors({})
      pushToast?.(t('updateUserSuccess'), 'info')
      void refreshStats()
    } catch (error) {
      if (error instanceof ApiRequestError && error.errors) {
        setEditFieldErrors(error.errors)
      }
      pushToast?.(getErrorMessage(error, t('updateUserErr')), 'error')
    } finally {
      setIsSavingUser(false)
    }
  }

  function openLockDialog(user: AdminUser) {
    const isLocked = !user.isActive
    setConfirmDialog({
      title: isLocked ? t('unlockAccountConfirmTitle') : t('lockAccountConfirmTitle'),
      description: isLocked
        ? t('unlockAccountConfirmDesc', { name: user.name })
        : t('lockAccountConfirmDesc', { name: user.name }),
      confirmLabel: isLocked ? t('unlockBtn') : t('lockBtn'),
      cancelLabel: t('cancelBtn'),
      tone: isLocked ? 'default' : 'danger',
      onConfirm: async () => {
        setBusyLockUserId(user.id)
        try {
          const response = isLocked ? await unlockAdminUser(user.id) : await lockAdminUser(user.id)
          updateUserInList(response.user)
          pushToast?.(
            isLocked ? t('unlockedSuccess') : t('lockedSuccess'),
            isLocked ? 'info' : 'error',
          )
          void refreshStats()
        } finally {
          setBusyLockUserId(null)
        }
      },
    })
  }

  function openDeleteDialog(user: AdminUser) {
    setConfirmDialog({
      title: t('deleteAccountConfirmTitle'),
      description: t('deleteAccountConfirmDesc', { name: user.name }),
      confirmLabel: t('deleteBtn'),
      cancelLabel: t('cancelBtn'),
      tone: 'danger',
      onConfirm: async () => {
        await deleteUser(user.id)
        if (selectedDetailUser?.id === user.id) {
          setIsDrawerOpen(false)
          setSelectedDetailUser(null)
        }
        setUsers((currentUsers) => currentUsers.filter((item) => item.id !== user.id))
        setPagination((currentPagination) => ({
          ...currentPagination,
          total: Math.max(0, currentPagination.total - 1),
        }))
        if (users.length === 1 && page > 1) {
          setPage(page - 1)
        }
        pushToast?.(t('deleteAccountSuccess'), 'info')
        void refreshStats()
      },
    })
  }

  function openBulkLockDialog(shouldLock: boolean) {
    const targetUsers = selectedUsers.filter((user) => (shouldLock ? user.isActive : !user.isActive))
    if (targetUsers.length === 0) {
      pushToast?.(shouldLock ? t('bulkNoUnlockedUsers') : t('bulkNoLockedUsers'), 'error')
      return
    }

    setConfirmDialog({
      title: shouldLock ? t('bulkLockConfirmTitle') : t('bulkUnlockConfirmTitle'),
      description: shouldLock
        ? t('bulkLockConfirmDesc', { count: targetUsers.length })
        : t('bulkUnlockConfirmDesc', { count: targetUsers.length }),
      confirmLabel: shouldLock ? t('lockBtn') : t('unlockBtn'),
      cancelLabel: t('cancelBtn'),
      tone: shouldLock ? 'danger' : 'default',
      onConfirm: async () => {
        setBusyBulkAction(shouldLock ? 'lock' : 'unlock')
        try {
          const results = await Promise.allSettled(
            targetUsers.map((user) => (shouldLock ? lockAdminUser(user.id) : unlockAdminUser(user.id))),
          )
          let succeeded = 0
          let failed = 0
          results.forEach((result) => {
            if (result.status === 'fulfilled') {
              succeeded += 1
              updateUserInList(result.value.user)
            } else {
              failed += 1
            }
          })

          setSelectedUserIds(new Set())
          if (succeeded > 0) {
            pushToast?.(
              shouldLock
                ? t('bulkLockSuccess', { count: succeeded })
                : t('bulkUnlockSuccess', { count: succeeded }),
              shouldLock ? 'error' : 'info',
            )
          }
          if (failed > 0) {
            pushToast?.(
              t('bulkPartialFailed', { defaultValue: '{{count}} thao tác thất bại hoặc không đủ quyền.', count: failed }),
              'error',
            )
          }
          void refreshUsers(false)
          void refreshStats()
        } finally {
          setBusyBulkAction(null)
        }
      },
    })
  }

  function openBulkDeleteDialog() {
    if (selectedUsers.length === 0) return

    setConfirmDialog({
      title: t('bulkDeleteConfirmTitle'),
      description: t('bulkDeleteConfirmDesc', { count: selectedUsers.length }),
      confirmLabel: t('deleteBtn'),
      cancelLabel: t('cancelBtn'),
      tone: 'danger',
      onConfirm: async () => {
        setBusyBulkAction('delete')
        try {
          const results = await Promise.allSettled(selectedUsers.map((user) => deleteUser(user.id)))
          const deletedIds = new Set<string>()
          let failed = 0
          results.forEach((result, index) => {
            if (result.status === 'fulfilled') {
              deletedIds.add(selectedUsers[index].id)
            } else {
              failed += 1
            }
          })

          if (selectedDetailUser && deletedIds.has(selectedDetailUser.id)) {
            setIsDrawerOpen(false)
            setSelectedDetailUser(null)
          }

          setUsers((currentUsers) => currentUsers.filter((item) => !deletedIds.has(item.id)))
          setSelectedUserIds(new Set())

          if (deletedIds.size > 0) {
            pushToast?.(t('bulkDeleteSuccess', { count: deletedIds.size }), 'info')
            if (deletedIds.size >= users.length && page > 1) {
              setPage(page - 1)
            } else {
              void refreshUsers(false)
            }
            void refreshStats()
          }
          if (failed > 0) {
            pushToast?.(
              t('bulkPartialFailed', { defaultValue: '{{count}} thao tác thất bại hoặc không đủ quyền.', count: failed }),
              'error',
            )
          }
        } finally {
          setBusyBulkAction(null)
        }
      },
    })
  }

  async function handleConfirmDialog() {
    if (!confirmDialog) return
    setIsConfirmWorking(true)
    try {
      await confirmDialog.onConfirm()
      setConfirmDialog(null)
    } catch (error) {
      pushToast?.(getErrorMessage(error, t('actionErr')), 'error')
    } finally {
      setIsConfirmWorking(false)
    }
  }

  return {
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
    createUser,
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
  }
}
