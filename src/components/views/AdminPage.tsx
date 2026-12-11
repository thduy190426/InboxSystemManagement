import { USER_ROLES, USER_STATUSES, USER_GENDERS, type UserGenderFilter, formatNumber, getErrorMessage, getStatusLabel, getGenderLabel } from './admin/AdminUtils';
import { AdminUsersTab, type UserSortField } from './admin/AdminUsersTab';
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'

const TrendLineChart = lazy(() => import('./admin/AdminCharts').then((m) => ({ default: m.TrendLineChart })))
const DistributionChart = lazy(() => import('./admin/AdminCharts').then((m) => ({ default: m.DistributionChart })))
const AdminUserDrawer = lazy(() => import('./admin/AdminUserDrawer').then((m) => ({ default: m.AdminUserDrawer })))
const AdminAuditLogsTab = lazy(() => import('./admin/AdminAuditLogsTab').then((m) => ({ default: m.AdminAuditLogsTab })))
const AdminReportsSection = lazy(() => import('./admin/AdminReportsSection').then((m) => ({ default: m.AdminReportsSection })))
const ModerationPanel = lazy(() => import('../panels/ModerationPanel').then((m) => ({ default: m.ModerationPanel })))

function getTimeSubtitle(timeFilter: string, t: any) {
  if (timeFilter === '7days') return t('last7DaysLabel', { defaultValue: '7 ngày gần nhất' })
  if (timeFilter === '30days') return t('last30DaysLabel', { defaultValue: '30 ngày gần nhất' })
  return t('allTimeLabel', { defaultValue: '90 ngày gần nhất' })
}
import {

  AlertCircle,
  BarChart3,
  CheckCircle2,
  Eye,
  EyeOff,
  Flag,
  KeyRound,
  Lock,
  Loader2,
  Mail,
  MessageSquare,
  Phone,
  PieChart,
  Radio,
  Search,
  ShieldCheck,
  Unlock,
  UserPlus,
  Users,
  X,
  Filter,
  FileText,
} from 'lucide-react'
import { exportToCSV } from '../../utils/exportUtils'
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
import { AvatarFallback } from '../ui/AvatarFallback'
import { useTranslation } from 'react-i18next'
import { ConfirmDialog, type ConfirmDialogState } from '../ui/ConfirmDialog'

type AdminPageProps = {
  currentUser: AuthUser | null
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

type EditUserState = {
  user: AdminUser
  fullName: string
  displayName: string
  email: string
  phone: string
  gender: string
  role: AdminUserRole
}

type CreateUserState = {
  fullName: string
  displayName: string
  email: string
  phone: string
  gender: string
  password: string
  role: AdminUserRole
}

const ROLE_RANK: Record<string, number> = { user: 1, agent: 2, admin: 3, owner: 4 }

const USER_PAGE_SIZE = 20
const EDIT_EXIT_DURATION_MS = 140

export type AdminTab = 'dashboard' | 'users' | 'moderation' | 'audit'
const ADMIN_TABS: AdminTab[] = ['dashboard', 'users', 'moderation', 'audit']

const REPORT_STATUSES: Array<MessageReportStatus | 'all'> = ['pending', 'reviewed', 'dismissed', 'all']

const emptyStats: AdminStats = {
  totalUsers: 0,
  activeUsers: 0,
  suspendedUsers: 0,
  onlineUsers: 0,
  alertCount: 0,
  userGrowth: [],
  messageVolume: [],
  roleDistribution: [],
  reportStatusDistribution: [],
  conversationDistribution: [],
}

const emptyCreateUser: CreateUserState = {
  fullName: '',
  displayName: '',
  email: '',
  phone: '',
  gender: 'unknown',
  password: '',
  role: 'user',
}

function createEditState(user: AdminUser): EditUserState {
  return {
    user,
    fullName: user.fullName,
    displayName: user.displayName || '',
    email: user.email,
    phone: user.phone || '',
    gender: user.gender || 'unknown',
    role: user.role,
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
    reportStatus: reportStatusParam && REPORT_STATUSES.includes(reportStatusParam)
      ? reportStatusParam
      : 'pending',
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

  if (params.tab && params.tab !== 'dashboard') {
    query.set('tab', params.tab)
  }

  if (params.search) {
    query.set('search', params.search)
  }

  if (params.page > 1) {
    query.set('page', String(params.page))
  }

  if (params.reportStatus !== 'pending') {
    query.set('reportStatus', params.reportStatus)
  }

  if (params.role !== 'all') {
    query.set('role', params.role)
  }

  if (params.status !== 'all') {
    query.set('status', params.status)
  }

  if (params.gender !== 'all') {
    query.set('gender', params.gender)
  }

  const nextUrl = query.toString() ? `/admin?${query.toString()}` : '/admin'

  if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
    window.history.replaceState(null, '', nextUrl)
  }
}

export function AdminPage({ currentUser, pushToast }: AdminPageProps) {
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
  const [reportStatus, setReportStatus] = useState<MessageReportStatus | 'all'>(
    initialQueryParams.reportStatus,
  )
  const [page, setPage] = useState(initialQueryParams.page)
  const [pageError, setPageError] = useState<string | null>(null)
  const [editUser, setEditUser] = useState<EditUserState | null>(null)
  const [visibleEditUser, setVisibleEditUser] = useState<EditUserState | null>(null)
  const [createUser, setCreateUser] = useState<CreateUserState | null>(null)
  const [isEditExiting, setIsEditExiting] = useState(false)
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
    if (
      lastErrorToastRef.current.message === message &&
      now - lastErrorToastRef.current.timestamp < 2500
    ) {
      return
    }
    lastErrorToastRef.current = { message, timestamp: now }
    pushToast?.(message, 'error')
  }

  const actorRank = ROLE_RANK[currentUser?.role || ''] || 0
  const canMutateUser = (user: AdminUser) =>
    user.id !== currentUser?.id && (ROLE_RANK[user.role] || 0) < actorRank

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

  const handleExportUsers = async () => {
    const headers = [
      'ID',
      t('colUser'),
      t('displayNameLabel'),
      t('emailLabel'),
      t('phoneLabel', { defaultValue: 'Số điện thoại' }),
      t('colRole'),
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
      u.displayName,
      u.email,
      u.phone || '',
      u.role,
      getStatusLabel(u.status, t),
      getGenderLabel(u.gender, t),
      u.lastLogin,
      u.createdAt,
    ])
    exportToCSV('users_export.csv', headers, data)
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

    return () => {
      window.removeEventListener('popstate', handleLocationChange)
    }
  }, [])

  useEffect(() => {
    if (editUser) {
      setVisibleEditUser(editUser)
      setIsEditExiting(false)
      return
    }

    if (!visibleEditUser) {
      return
    }

    setIsEditExiting(true)
    const timer = window.setTimeout(() => {
      setVisibleEditUser(null)
      setIsEditExiting(false)
    }, EDIT_EXIT_DURATION_MS)

    return () => window.clearTimeout(timer)
  }, [editUser, visibleEditUser])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || confirmDialog) return
      if (event.key !== 'Escape') return
      if (createUser && !isCreatingUser) {
        setCreateUser(null)
        setCreateFieldErrors({})
      } else if (editUser && !isSavingUser && !isEditExiting) {
        setEditUser(null)
        setEditFieldErrors({})
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [confirmDialog, createUser, editUser, isCreatingUser, isEditExiting, isSavingUser])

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
    if (activeTab !== 'users') return
    const controller = new AbortController()
    let isMounted = true

    async function loadUsers() {
      setIsUsersLoading(true)

      try {
        const response = await fetchAdminUsers(
          {
            page,
            limit: USER_PAGE_SIZE,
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
  }, [activeTab, debouncedSearch, genderFilter, page, pushToast, roleFilter, sortBy, sortDir, statusFilter])

  async function refreshStats() {
    try {
      setStats(await fetchAdminStats(timeFilter))
      setPageError(null)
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
        limit: USER_PAGE_SIZE,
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

      if (checked) {
        nextSelection.add(userId)
      } else {
        nextSelection.delete(userId)
      }

      return nextSelection
    })
  }

  function toggleCurrentPageSelection(checked: boolean) {
    setSelectedUserIds((currentSelection) => {
      const nextSelection = new Set(currentSelection)

      selectableUserIds.forEach((userId) => {
        if (checked) {
          nextSelection.add(userId)
        } else {
          nextSelection.delete(userId)
        }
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
    if (!createUser) {
      return
    }

    const fullName = createUser.fullName.trim()
    const displayName = createUser.displayName.trim()
    const email = createUser.email.trim()
    const phone = createUser.phone.trim()
    const password = createUser.password
    const nextErrors: Record<string, string> = {}

    if (fullName.length < 2) {
      nextErrors.fullName = t('nameMinLenErr')
    }
    if (!email) {
      nextErrors.email = t('emailEmptyErr')
    }
    if (password.length < 8) {
      nextErrors.password = t('passwordMinErr')
    }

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

      setUsers((currentUsers) => [response.user, ...currentUsers].slice(0, USER_PAGE_SIZE))
      setPagination((currentPagination) => ({
        ...currentPagination,
        total: currentPagination.total + 1,
        totalPages: Math.max(1, Math.ceil((currentPagination.total + 1) / currentPagination.limit)),
      }))
      setCreateUser(null)
      setCreateFieldErrors({})
      setShowCreatePassword(false)
      pushToast?.(t('createUserSuccess'))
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
    if (!editUser || !visibleEditUser) {
      return
    }

    const fullName = visibleEditUser.fullName.trim()
    const displayName = visibleEditUser.displayName.trim()
    const email = visibleEditUser.email.trim()
    const phone = visibleEditUser.phone.trim()
    const nextErrors: Record<string, string> = {}

    if (fullName.length < 2) {
      nextErrors.fullName = t('nameMinLenErr')
    }
    if (!email) {
      nextErrors.email = t('emailEmptyErr')
    }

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
      })

      updateUserInList(response.user)
      setEditUser(null)
      setEditFieldErrors({})
      pushToast?.(t('updateUserSuccess'))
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
      description: isLocked ? t('unlockAccountConfirmDesc', { name: user.name }) : t('lockAccountConfirmDesc', { name: user.name }),
      confirmLabel: isLocked ? t('unlockBtn') : t('lockBtn'),
      cancelLabel: t('cancelBtn'),
      tone: isLocked ? 'default' : 'danger',
      onConfirm: async () => {
        setBusyLockUserId(user.id)

        try {
          const response = isLocked ? await unlockAdminUser(user.id) : await lockAdminUser(user.id)

          updateUserInList(response.user)
          pushToast?.(isLocked ? t('unlockedSuccess') : t('lockedSuccess'))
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
        pushToast?.(t('deleteAccountSuccess'))
        void refreshStats()
      },
    })
  }

  function openBulkLockDialog(shouldLock: boolean) {
    const targetUsers = selectedUsers.filter((user) => shouldLock ? user.isActive : !user.isActive)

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
              'info',
            )
          }
          if (failed > 0) {
            pushToast?.(t('bulkPartialFailed', { defaultValue: '{{count}} thao tác thất bại hoặc không đủ quyền.', count: failed }), 'error')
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
    if (selectedUsers.length === 0) {
      return
    }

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
            pushToast?.(t('bulkPartialFailed', { defaultValue: '{{count}} thao tác thất bại hoặc không đủ quyền.', count: failed }), 'error')
          }
        } finally {
          setBusyBulkAction(null)
        }
      },
    })
  }

  async function handleConfirmDialog() {
    if (!confirmDialog) {
      return
    }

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

  return (
    <div className="admin-page-container">
      <header className="admin-header">
        <div className="admin-header-title">
          <h1>{t('pageTitle')}</h1>
          <p>{t('welcomeMsg', { name: currentUser?.displayName || currentUser?.fullName || 'Admin' })}</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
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


      {/* Admin 4 Navigation Tabs */}
      <nav className="admin-nav-tabs" aria-label="Admin Navigation Tabs">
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
          className={`admin-nav-tab ${activeTab === 'audit' ? 'active' : ''}`}
          onClick={() => setActiveTab('audit')}
        >
          <FileText size={17} />
          <span>{t('tabAudit')}</span>
        </button>
      </nav>

      {/* Tab 1: Dashboard & Charts */}
      {activeTab === 'dashboard' && (
        <div className="admin-tab-pane admin-tab-dashboard">
          <div className="admin-dashboard-cards">
            <div className="stat-card">
              <div className="stat-icon users-icon"><Users size={24} /></div>
              <div className="stat-info">
                <h3>{t('totalUsersTitle')}</h3>
                <div className="stat-value">{isStatsLoading ? <span className="skeleton skeleton-text" style={{ display: 'block', width: '80px', height: '28px', marginTop: '4px' }} /> : formatNumber(stats.totalUsers)}</div>
                <span className="stat-trend positive">{isStatsLoading ? <span className="skeleton skeleton-text" style={{ display: 'inline-block', width: '120px', height: '14px', marginTop: '4px' }} /> : t('suspendedCount', { count: formatNumber(stats.suspendedUsers) })}</span>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon active-icon"><CheckCircle2 size={24} /></div>
              <div className="stat-info">
                <h3>{t('unlockedUsersTitle')}</h3>
                <div className="stat-value">{isStatsLoading ? <span className="skeleton skeleton-text" style={{ display: 'block', width: '80px', height: '28px', marginTop: '4px' }} /> : formatNumber(stats.activeUsers)}</div>
                <span className="stat-trend positive">{isStatsLoading ? <span className="skeleton skeleton-text" style={{ display: 'inline-block', width: '100px', height: '14px', marginTop: '4px' }} /> : t('unlockedStatusSubtitle', { defaultValue: 'Hoạt động bình thường' })}</span>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon online-icon"><Radio size={24} /></div>
              <div className="stat-info">
                <h3>{t('onlineUsersTitle', { defaultValue: 'Đang trực tuyến' })}</h3>
                <div className="stat-value">{isStatsLoading ? <span className="skeleton skeleton-text" style={{ display: 'block', width: '80px', height: '28px', marginTop: '4px' }} /> : formatNumber(stats.onlineUsers)}</div>
                <span className="stat-trend positive">{isStatsLoading ? <span className="skeleton skeleton-text" style={{ display: 'inline-block', width: '100px', height: '14px', marginTop: '4px' }} /> : t('onlineCount', { count: formatNumber(stats.onlineUsers) as unknown as number })}</span>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon alert-icon"><AlertCircle size={24} /></div>
              <div className="stat-info">
                <h3>{t('systemAlertsTitle')}</h3>
                <div className="stat-value">{isStatsLoading ? <span className="skeleton skeleton-text" style={{ display: 'block', width: '80px', height: '28px', marginTop: '4px' }} /> : formatNumber(stats.alertCount)}</div>
                <span className="stat-trend negative">{isStatsLoading ? <span className="skeleton skeleton-text" style={{ display: 'inline-block', width: '60px', height: '14px', marginTop: '4px' }} /> : t('needsAction')}</span>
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
      )}

      {/* Tab 2: User Management */}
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
            handleExportUsers={() => void handleExportUsers()}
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

      {/* Tab 3: Moderation & Message/User Reports */}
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

      {/* Tab 4: Audit Logs & Settings */}
      {activeTab === 'audit' && (
        <Suspense fallback={<div className="admin-chart-placeholder">{t('chartLoading')}</div>}>
          <div className="admin-tab-pane admin-tab-audit">
            <AdminAuditLogsTab pushToast={pushToast} />
          </div>
        </Suspense>
      )}

      {/* User Detail Drawer */}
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


      {createUser ? (
        <div
          className="admin-edit-backdrop"
          role="presentation"
          onClick={() => {
            if (!isCreatingUser) {
              setCreateUser(null)
              setCreateFieldErrors({})
            }
          }}
        >
          <section
            aria-labelledby="admin-create-title"
            aria-modal="true"
            className="admin-edit-modal"
            role="dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="admin-edit-close"
              disabled={isCreatingUser}
              title={t('closeBtnTitle')}
              type="button"
              onClick={() => {
                setCreateUser(null)
                setCreateFieldErrors({})
              }}
            >
              <X size={18} />
            </button>
            <div className="admin-edit-hero">
              <div className="admin-edit-avatar"><UserPlus size={24} /></div>
              <div>
                <span className="admin-lock-pill is-open">
                  <Unlock size={13} />
                  {t('newAccountBadge')}
                </span>
                <h2 id="admin-create-title">{t('createAccountTitle')}</h2>
                <p>{t('createAccountDesc')}</p>
              </div>
            </div>

            <div className="admin-edit-grid">
              <label>
                {t('fullNameLabel')}
                <input
                  value={createUser.fullName}
                  onChange={(event) => {
                    setCreateFieldErrors((prev) => ({ ...prev, fullName: '' }))
                    setCreateUser((current) =>
                      current ? { ...current, fullName: event.target.value } : current,
                    )
                  }}
                />
                {createFieldErrors.fullName ? <span className="admin-field-error">{createFieldErrors.fullName}</span> : null}
              </label>
              <label>
                {t('displayNameLabel')}
                <input
                  placeholder={t('displayNamePlaceholder')}
                  value={createUser.displayName}
                  onChange={(event) => {
                    setCreateFieldErrors((prev) => ({ ...prev, displayName: '' }))
                    setCreateUser((current) =>
                      current ? { ...current, displayName: event.target.value } : current,
                    )
                  }}
                />
                {createFieldErrors.displayName ? <span className="admin-field-error">{createFieldErrors.displayName}</span> : null}
              </label>
              <label>
                {t('emailLabel')}
                <span className="admin-input-with-icon">
                  <Mail size={16} />
                  <input
                    type="email"
                    value={createUser.email}
                    onChange={(event) => {
                      setCreateFieldErrors((prev) => ({ ...prev, email: '' }))
                      setCreateUser((current) =>
                        current ? { ...current, email: event.target.value } : current,
                      )
                    }}
                  />
                </span>
                {createFieldErrors.email ? <span className="admin-field-error">{createFieldErrors.email}</span> : null}
              </label>
              <label>
                {t('phoneLabel', { defaultValue: 'Số điện thoại' })}
                <span className="admin-input-with-icon">
                  <Phone size={16} />
                  <input
                    type="tel"
                    placeholder={t('phonePlaceholder', { defaultValue: 'Tùy chọn' })}
                    value={createUser.phone}
                    onChange={(event) => {
                      setCreateFieldErrors((prev) => ({ ...prev, phone: '' }))
                      setCreateUser((current) =>
                        current ? { ...current, phone: event.target.value } : current,
                      )
                    }}
                  />
                </span>
                {createFieldErrors.phone ? <span className="admin-field-error">{createFieldErrors.phone}</span> : null}
              </label>
              <label>
                {t('passwordLabel')}
                <span className="admin-input-with-icon">
                  <KeyRound size={16} />
                  <input
                    autoComplete="new-password"
                    type={showCreatePassword ? 'text' : 'password'}
                    style={{ paddingRight: '38px' }}
                    value={createUser.password}
                    onChange={(event) => {
                      setCreateFieldErrors((prev) => ({ ...prev, password: '' }))
                      setCreateUser((current) =>
                        current ? { ...current, password: event.target.value } : current,
                      )
                    }}
                  />
                  <button
                    type="button"
                    className="admin-password-eye"
                    onClick={() => setShowCreatePassword((prev) => !prev)}
                    aria-label={showCreatePassword ? t('hidePassword', { defaultValue: 'Ẩn mật khẩu' }) : t('showPassword', { defaultValue: 'Hiện mật khẩu' })}
                  >
                    {showCreatePassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </span>
                {createFieldErrors.password ? <span className="admin-field-error">{createFieldErrors.password}</span> : null}
              </label>
              <label>
                {t('genderFilterLabel')}
                <select
                  value={createUser.gender}
                  onChange={(event) =>
                    setCreateUser((current) =>
                      current ? { ...current, gender: event.target.value } : current,
                    )
                  }
                >
                  <option value="unknown">{t('genderUnknown')}</option>
                  <option value="male">{t('genderMale')}</option>
                  <option value="female">{t('genderFemale')}</option>
                  <option value="other">{t('genderOther')}</option>
                  <option value="prefer_not_to_say">{t('genderHidden')}</option>
                </select>
                {createFieldErrors.gender ? <span className="admin-field-error">{createFieldErrors.gender}</span> : null}
              </label>
              <label style={{ gridColumn: '1 / -1' }}>
                {t('roleLabel')}
                <span className="admin-input-with-icon">
                  <ShieldCheck size={16} />
                  <select
                    value={createUser.role}
                    onChange={(event) =>
                      setCreateUser((current) =>
                        current ? { ...current, role: event.target.value as AdminUserRole } : current,
                      )
                    }
                  >
                    <option value="user">user</option>
                    <option value="agent">agent</option>
                    {currentUser?.role === 'owner' ? <option value="admin">admin</option> : null}
                  </select>
                </span>
                {createFieldErrors.role ? <span className="admin-field-error">{createFieldErrors.role}</span> : null}
              </label>
            </div>

            <div className="admin-edit-note">
              {t('passwordPolicyDesc')}
            </div>

            <div className="admin-edit-actions">
              <button disabled={isCreatingUser} type="button" onClick={() => { setCreateUser(null); setCreateFieldErrors({}) }}>
                <X size={16} />
                {t('cancelBtn')}
              </button>
              <button disabled={isCreatingUser} type="button" onClick={() => void handleCreateUser()}>
                {isCreatingUser ? <Loader2 size={16} /> : <CheckCircle2 size={16} />}
                {isCreatingUser ? t('creatingBtn') : t('createBtn')}
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {visibleEditUser ? (
        <div
          className={isEditExiting ? 'admin-edit-backdrop is-exiting' : 'admin-edit-backdrop'}
          role="presentation"
          onClick={() => {
            if (!isSavingUser && !isEditExiting) {
              setEditUser(null)
              setEditFieldErrors({})
            }
          }}
        >
          <section
            aria-labelledby="admin-edit-title"
            aria-modal="true"
            className="admin-edit-modal"
            role="dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="admin-edit-close"
              disabled={isSavingUser || isEditExiting}
              title={t('closeBtnTitle')}
              type="button"
              onClick={() => {
                setEditUser(null)
                setEditFieldErrors({})
              }}
            >
              <X size={18} />
            </button>
            <div className="admin-edit-hero">
              <AvatarFallback className="admin-edit-avatar" name={visibleEditUser.user.fullName} src={visibleEditUser.user.avatarUrl} />
              <div>
                <span className={`admin-lock-pill ${visibleEditUser.user.isActive ? 'is-open' : 'is-locked'}`}>
                  {visibleEditUser.user.isActive ? <Unlock size={13} /> : <Lock size={13} />}
                  {visibleEditUser.user.isActive ? t('statusNormalBadge') : t('statusLockedBadge')}
                </span>
                <h2 id="admin-edit-title">{t('editAccountTitle')}</h2>
                <p>{visibleEditUser.user.id}</p>
              </div>
            </div>

            <div className="admin-edit-grid">
              <label>
                {t('fullNameLabel')}
                <input
                  value={visibleEditUser.fullName}
                  onChange={(event) => {
                    setEditFieldErrors((prev) => ({ ...prev, fullName: '' }))
                    setVisibleEditUser((current) =>
                      current ? { ...current, fullName: event.target.value } : current,
                    )
                  }}
                />
                {editFieldErrors.fullName ? <span className="admin-field-error">{editFieldErrors.fullName}</span> : null}
              </label>
              <label>
                {t('displayNameLabel')}
                <input
                  placeholder={t('displayNamePlaceholder')}
                  value={visibleEditUser.displayName}
                  onChange={(event) => {
                    setEditFieldErrors((prev) => ({ ...prev, displayName: '' }))
                    setVisibleEditUser((current) =>
                      current ? { ...current, displayName: event.target.value } : current,
                    )
                  }}
                />
                {editFieldErrors.displayName ? <span className="admin-field-error">{editFieldErrors.displayName}</span> : null}
              </label>
              <label>
                {t('emailLabel')}
                <span className="admin-input-with-icon">
                  <Mail size={16} />
                  <input
                    type="email"
                    value={visibleEditUser.email}
                    onChange={(event) => {
                      setEditFieldErrors((prev) => ({ ...prev, email: '' }))
                      setVisibleEditUser((current) =>
                        current ? { ...current, email: event.target.value } : current,
                      )
                    }}
                  />
                </span>
                {editFieldErrors.email ? <span className="admin-field-error">{editFieldErrors.email}</span> : null}
              </label>
              <label>
                {t('phoneLabel', { defaultValue: 'Số điện thoại' })}
                <span className="admin-input-with-icon">
                  <Phone size={16} />
                  <input
                    type="tel"
                    placeholder={t('phonePlaceholder', { defaultValue: 'Tùy chọn' })}
                    value={visibleEditUser.phone}
                    onChange={(event) => {
                      setEditFieldErrors((prev) => ({ ...prev, phone: '' }))
                      setVisibleEditUser((current) =>
                        current ? { ...current, phone: event.target.value } : current,
                      )
                    }}
                  />
                </span>
                {editFieldErrors.phone ? <span className="admin-field-error">{editFieldErrors.phone}</span> : null}
              </label>
              <label>
                {t('genderFilterLabel')}
                <select
                  value={visibleEditUser.gender}
                  onChange={(event) =>
                    setVisibleEditUser((current) =>
                      current ? { ...current, gender: event.target.value } : current,
                    )
                  }
                >
                  <option value="unknown">{t('genderUnknown')}</option>
                  <option value="male">{t('genderMale')}</option>
                  <option value="female">{t('genderFemale')}</option>
                  <option value="other">{t('genderOther')}</option>
                  <option value="prefer_not_to_say">{t('genderHidden')}</option>
                </select>
                {editFieldErrors.gender ? <span className="admin-field-error">{editFieldErrors.gender}</span> : null}
              </label>
              <label>
                {t('roleLabel')}
                <span className="admin-input-with-icon">
                  <ShieldCheck size={16} />
                  <select
                    disabled={
                      visibleEditUser.user.id === currentUser?.id ||
                      (currentUser?.role !== 'owner' && (visibleEditUser.user.role === 'admin' || visibleEditUser.user.role === 'owner'))
                    }
                    value={visibleEditUser.role}
                    onChange={(event) =>
                      setVisibleEditUser((current) =>
                        current ? { ...current, role: event.target.value as AdminUserRole } : current,
                      )
                    }
                  >
                    <option value="user">user</option>
                    <option value="agent">agent</option>
                    {currentUser?.role === 'owner' || visibleEditUser.role === 'admin' ? (
                      <option value="admin">admin</option>
                    ) : null}
                    {visibleEditUser.role === 'owner' ? <option value="owner">owner</option> : null}
                  </select>
                </span>
                {editFieldErrors.role ? <span className="admin-field-error">{editFieldErrors.role}</span> : null}
              </label>
            </div>

            <div className="admin-edit-note">
              {visibleEditUser.user.isActive
                ? t('editAccountDescNormal')
                : t('editAccountDescLocked')}
            </div>

            <div className="admin-edit-actions">
              <button disabled={isSavingUser || isEditExiting} type="button" onClick={() => { setEditUser(null); setEditFieldErrors({}) }}>
                <X size={16} />
                {t('cancelBtn')}
              </button>
              <button disabled={isSavingUser || isEditExiting} type="button" onClick={() => void handleSaveUser()}>
                {isSavingUser ? <Loader2 size={16} /> : <CheckCircle2 size={16} />}
                {isSavingUser ? t('savingBtn') : t('saveBtn')}
              </button>
            </div>
          </section>
        </div>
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
