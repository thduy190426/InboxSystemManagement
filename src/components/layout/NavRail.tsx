import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { preloadAppView } from '../../services/core/lazyRouteLoader'
import { createPortal } from 'react-dom'
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  LogOut,
  MessageCircle,
  MoreHorizontal,
  Moon,
  Newspaper,
  PhoneCall,
  Settings,
  Shield,
  Sun,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import { useTheme } from '../providers/ThemeProvider'
import type { AuthUser } from '../../services/api/authApi'
import type { AppView } from '../../types'
import type { SavedAccount } from '../../services/storage/authStorage'
import { AccountSwitcherMenu } from '../auth/AccountSwitcherMenu'
import { GlobalSearchBar } from '../search/GlobalSearchBar'
import type { SearchSuggestionUser } from '../../services/api/searchApi'
import { useTranslation } from 'react-i18next'
import {
  formatNavBadgeCount,
  reconcileAcknowledgedNavCounts,
  shouldNavItemRing,
  type NavBadgeCounts,
  type NavBadgeKey,
} from '../../utils/navBadges'

type NavItemDef = {
  value: AppView | 'more'
  icon: typeof MessageCircle
  desktopOnly?: boolean
  mobileOnly?: boolean
}

const navItemsConfig: NavItemDef[] = [
  { value: 'chat', icon: MessageCircle },
  { value: 'feed', icon: Newspaper, desktopOnly: true },
  { value: 'calls', icon: PhoneCall, desktopOnly: true },
  { value: 'contacts', icon: Users },
  { value: 'profile', icon: UserRound },
  { value: 'admin', icon: Shield, desktopOnly: true },
  { value: 'notifications', icon: Bell },
  { value: 'settings', icon: Settings, desktopOnly: true },
  { value: 'more', icon: MoreHorizontal, mobileOnly: true },
]

type NavRailProps = {
  activeView: AppView
  currentUser: AuthUser | null
  isOpen: boolean
  notificationCount?: number
  badgeCounts?: Partial<NavBadgeCounts>
  onChangeView: (view: AppView) => void
  onToggleOpen: () => void
  onLogout: () => void
  onUserChange: (user: AuthUser) => void
  onSwitchAccount?: (account: SavedAccount) => Promise<boolean> | void
  onAddAccount?: () => void
  routeSearchQuery?: string
  onOpenSearch?: (query: string) => void
  onOpenUserProfile?: (user: SearchSuggestionUser) => void
}

export function NavRail({
  activeView,
  currentUser,
  isOpen,
  notificationCount = 0,
  badgeCounts,
  onChangeView,
  onToggleOpen,
  onLogout,
  onSwitchAccount,
  onAddAccount,
  routeSearchQuery,
  onOpenSearch,
  onOpenUserProfile,
}: NavRailProps) {
  const { t } = useTranslation('nav')
  const { theme, toggleTheme } = useTheme()
  const [acknowledgedCounts, setAcknowledgedCounts] = useState<Partial<Record<NavBadgeKey, number>>>({})
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false)
  const [isMoreSheetOpen, setIsMoreSheetOpen] = useState(false)
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 1024px)').matches
      : false,
  )
  const avatarButtonRef = useRef<HTMLButtonElement>(null)
  const isAdminOrOwner = currentUser?.role === 'admin' || currentUser?.role === 'owner'

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(max-width: 1024px)')
    const handleChange = () => setIsCompactViewport(mq.matches)
    handleChange()
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', handleChange)
      return () => mq.removeEventListener('change', handleChange)
    }
    mq.addListener(handleChange)
    return () => mq.removeListener(handleChange)
  }, [])

  const resolvedCounts = useMemo<Record<NavBadgeKey, number>>(
    () => ({
      chat: Math.max(0, Number(badgeCounts?.chat ?? 0)),
      contacts: Math.max(0, Number(badgeCounts?.contacts ?? 0)),
      profile: Math.max(0, Number(badgeCounts?.profile ?? 0)),
      admin: isAdminOrOwner ? Math.max(0, Number(badgeCounts?.admin ?? 0)) : 0,
      notifications: Math.max(0, Number(badgeCounts?.notifications ?? notificationCount ?? 0)),
      settings: Math.max(0, Number(badgeCounts?.settings ?? 0)),
      more:
        (isAdminOrOwner ? Math.max(0, Number(badgeCounts?.admin ?? 0)) : 0) +
        Math.max(0, Number(badgeCounts?.settings ?? 0)),
    }),
    [
      badgeCounts?.admin,
      badgeCounts?.chat,
      badgeCounts?.contacts,
      badgeCounts?.notifications,
      badgeCounts?.profile,
      badgeCounts?.settings,
      isAdminOrOwner,
      notificationCount,
    ],
  )

  useEffect(() => {
    setAcknowledgedCounts({})
  }, [currentUser?.id])

  useEffect(() => {
    setAcknowledgedCounts((current) => reconcileAcknowledgedNavCounts(current, resolvedCounts))
  }, [resolvedCounts])

  const ringingItems = useMemo<Record<NavBadgeKey, boolean>>(
    () => ({
      chat: shouldNavItemRing(resolvedCounts.chat, acknowledgedCounts.chat),
      contacts: shouldNavItemRing(resolvedCounts.contacts, acknowledgedCounts.contacts),
      profile: shouldNavItemRing(resolvedCounts.profile, acknowledgedCounts.profile),
      admin: shouldNavItemRing(resolvedCounts.admin, acknowledgedCounts.admin),
      notifications: shouldNavItemRing(
        resolvedCounts.notifications,
        acknowledgedCounts.notifications,
      ),
      settings: shouldNavItemRing(resolvedCounts.settings, acknowledgedCounts.settings),
      more: shouldNavItemRing(resolvedCounts.more, acknowledgedCounts.more),
    }),
    [acknowledgedCounts, resolvedCounts],
  )

  const acknowledgeNavItem = useCallback(
    (key: NavBadgeKey) => {
      const count = resolvedCounts[key] || 0
      if (count <= 0) return
      setAcknowledgedCounts((current) => {
        if ((current[key] ?? 0) >= count) return current
        return { ...current, [key]: count }
      })
    },
    [resolvedCounts],
  )

  useEffect(() => {
    if (!isMoreSheetOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMoreSheetOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isMoreSheetOpen])

  const [dragStartX, setDragStartX] = useState<number | null>(null)
  const [dragCurrentX, setDragCurrentX] = useState<number | null>(null)
  const asideRef = useRef<HTMLElement>(null)

  function handlePointerDown(e: React.PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (window.innerWidth <= 1024) return;
    const target = e.target as HTMLElement | null
    if (target?.closest('input, textarea, select, button, .nav-rail-search-slot, .gsearch-dropdown')) {
      return
    }

    setDragStartX(e.clientX)
    setDragCurrentX(e.clientX)
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (dragStartX !== null) {
      const currentX = e.clientX
      setDragCurrentX(currentX)
      const diffX = currentX - dragStartX

      if (Math.abs(diffX) > 5 && asideRef.current && !asideRef.current.hasPointerCapture(e.pointerId)) {
        asideRef.current.setPointerCapture(e.pointerId)
      }

      const appShell = document.querySelector('.app-shell') as HTMLElement | null
      if (appShell) {
        if (isOpen && diffX < 0) {
          appShell.style.setProperty('--sidebar-width', `${Math.max(76, 228 + diffX)}px`)
          appShell.style.transition = 'none'
        } else if (!isOpen && diffX > 0) {
          appShell.style.setProperty('--sidebar-width', `${Math.min(228, 76 + diffX)}px`)
          appShell.style.transition = 'none'
        }
      }
    }
  }

  function handlePointerUp(e: React.PointerEvent) {
    if (dragStartX !== null && dragCurrentX !== null) {
      const diffX = dragCurrentX - dragStartX
      if (isOpen && diffX < -40) {
        onToggleOpen()
      } else if (!isOpen && diffX > 40) {
        onToggleOpen()
      }
    }
    setDragStartX(null)
    setDragCurrentX(null)
    
    if (asideRef.current && asideRef.current.hasPointerCapture(e.pointerId)) {
      asideRef.current.releasePointerCapture(e.pointerId)
    }

    const appShell = document.querySelector('.app-shell') as HTMLElement | null
    if (appShell) {
      appShell.style.removeProperty('--sidebar-width')
      appShell.style.removeProperty('transition')
    }
  }

  return (
    <>
      <aside
      ref={asideRef}
      className={isOpen ? 'nav-rail is-open' : 'nav-rail'}
      data-tour="nav-rail"
      aria-label={t('mainNav')}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <div className="nav-rail-header">
        <div className="nav-brand-lockup" aria-hidden={!isOpen}>
          <span className="nav-brand-logo">
            <img src="/Favicon.png" alt="" width={24} height={24} decoding="async" />
          </span>
          <span className="nav-brand-title">TDuyyMessage</span>
        </div>
        <button
          className="sidebar-toggle"
          onClick={onToggleOpen}
          title={isOpen ? t('collapseSidebar') : t('expandSidebar')}
          aria-label={isOpen ? t('collapseSidebar') : t('expandSidebar')}
          aria-expanded={isOpen}
          type="button"
        >
          {isOpen ? <ChevronLeft size={17} strokeWidth={2.2} /> : <ChevronRight size={18} strokeWidth={2.2} />}
        </button>
      </div>

      <button
        ref={avatarButtonRef}
        className="nav-account-trigger"
        onClick={() => setIsAccountMenuOpen((prev) => !prev)}
        title={t('switchAccounts')}
        aria-label={t('switchAccounts')}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isAccountMenuOpen}
      >
        <span className="nav-account-avatar-wrap">
          <span className="profile-avatar-button nav-account-avatar">
            {currentUser?.avatarUrl ? (
              <img alt="" src={currentUser.avatarUrl} decoding="async" />
            ) : (
              <span>{currentUser?.displayName?.[0] || currentUser?.fullName?.[0] || 'T'}</span>
            )}
          </span>
          <span className="nav-account-presence" aria-hidden="true" />
        </span>
        <span className="nav-account-meta">
          <strong>{currentUser?.displayName || currentUser?.fullName || 'TDuyyMessage'}</strong>
          <small>
            {currentUser?.handle
              ? `@${currentUser.handle}`
              : currentUser?.role === 'owner'
                ? t('roleOwner')
                : currentUser?.role === 'admin'
                  ? t('roleAdmin')
                  : t('roleMember')}
          </small>
        </span>
        <RefreshCw size={15} className="nav-account-chevron" aria-hidden="true" />
      </button>

      <AccountSwitcherMenu
        isOpen={isAccountMenuOpen}
        currentUser={currentUser}
        anchorEl={avatarButtonRef.current}
        onClose={() => setIsAccountMenuOpen(false)}
        onSwitchAccount={async (account) => {
          const result = await onSwitchAccount?.(account)
          if (result !== false) {
            setIsAccountMenuOpen(false)
          }
          return result !== false
        }}
        onAddAccount={() => {
          setIsAccountMenuOpen(false)
          onAddAccount?.()
        }}
        onViewProfile={() => {
          setIsAccountMenuOpen(false)
          onChangeView('profile')
        }}
      />

      {onOpenSearch && onOpenUserProfile ? (
        <div className={`nav-rail-search-slot${!isOpen || isCompactViewport ? ' is-compact' : ''}`}>
          <GlobalSearchBar
            currentUserId={currentUser?.id}
            isActive={activeView === 'search'}
            isCompact={!isOpen || isCompactViewport}
            onSelectPerson={onOpenUserProfile}
            onSubmitSearch={onOpenSearch}
            syncQuery={activeView === 'search' ? (routeSearchQuery ?? '') : ''}
            variant="rail"
          />
        </div>
      ) : null}

      <div className="nav-section-label" aria-hidden="true">
        <span>{t('mainNav')}</span>
      </div>

      <nav className="nav-items" aria-label={t('mainNav')}>
        {navItemsConfig.map((item) => {
          if (item.value === 'admin' && !isAdminOrOwner) {
            return null
          }

          const Icon = item.icon
          const itemKey = item.value as NavBadgeKey
          const badgeCount = itemKey in resolvedCounts ? (resolvedCounts[itemKey] || 0) : 0
          const isItemRinging = itemKey in ringingItems ? Boolean(ringingItems[itemKey]) : false
          const isActive = item.value === 'more'
            ? (activeView === 'admin' || activeView === 'settings' || activeView === 'feed' || activeView === 'calls' || activeView === 'billing' || isMoreSheetOpen)
            : activeView === item.value

          const badgeAriaLabel = (() => {
            if (badgeCount <= 0) return undefined
            switch (itemKey) {
              case 'chat':
                return t('unreadMessages', { count: badgeCount, defaultValue: '{{count}} tin nhắn chưa đọc' })
              case 'contacts':
                return t('pendingContactUpdates', { count: badgeCount, defaultValue: '{{count}} cập nhật danh bạ mới' })
              case 'profile':
                return t('newProfileUpdates', { count: badgeCount, defaultValue: '{{count}} tương tác hồ sơ mới' })
              case 'admin':
                return t('pendingAdminAlerts', { count: badgeCount, defaultValue: '{{count}} cảnh báo cần xử lý' })
              case 'settings':
                return t('newSettingsUpdates', { count: badgeCount, defaultValue: '{{count}} cập nhật cài đặt mới' })
              case 'more':
                return t('pendingMoreItems', { count: badgeCount, defaultValue: '{{count}} mục cần chú ý' })
              default:
                return t('newNotifications', { count: badgeCount })
            }
          })()

          const itemClasses = [
            'nav-button',
            `nav-item--${item.value}`,
            item.desktopOnly ? 'nav-item--desktop-only' : '',
            item.mobileOnly ? 'nav-item--mobile-only' : '',
            isActive ? 'is-active' : '',
            isItemRinging ? 'is-ringing' : '',
          ].filter(Boolean).join(' ')

          const handleClick = () => {
            acknowledgeNavItem(itemKey)
            if (item.value === 'more') {
              setIsMoreSheetOpen((prev) => !prev)
              return
            }
            setIsMoreSheetOpen(false)
            onChangeView(item.value as AppView)
          }

          return (
            <button
              className={itemClasses}
              key={item.value}
              onClick={handleClick}
              onMouseEnter={() => {
                if (item.value !== 'more') preloadAppView(item.value as AppView)
              }}
              onFocus={() => {
                if (item.value !== 'more') preloadAppView(item.value as AppView)
              }}
              aria-label={badgeAriaLabel ? `${t(item.value)} (${badgeAriaLabel})` : t(item.value)}
              aria-current={isActive ? 'page' : undefined}
              type="button"
              aria-expanded={item.value === 'more' ? isMoreSheetOpen : undefined}
            >
              <i className="nav-icon-wrap">
                <Icon
                  size={20}
                  strokeWidth={isActive ? 2.25 : 1.95}
                  className={isItemRinging ? 'animate-ring' : undefined}
                />
                {badgeCount > 0 ? (
                  <strong
                    className={isItemRinging ? 'nav-count-badge is-ringing' : 'nav-count-badge'}
                    aria-label={badgeAriaLabel}
                  >
                    {formatNavBadgeCount(badgeCount)}
                  </strong>
                ) : null}
              </i>
              <span>{t(item.value)}</span>
            </button>
          )
        })}
      </nav>
      <div className="nav-bottom-actions">
        <button
          className="nav-button nav-theme-toggle"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? t('switchToLight') : t('switchToDark')}
          aria-pressed={theme === 'dark'}
          type="button"
        >
          {theme === 'dark' ? <Sun size={21} strokeWidth={2.1} /> : <Moon size={21} strokeWidth={2.1} />}
          <span>{theme === 'dark' ? t('lightModeShort') : t('darkModeShort')}</span>
        </button>
        <button
          className="nav-button nav-settings"
          onClick={onLogout}
          aria-label={t('logout')}
          type="button"
        >
          <LogOut size={22} strokeWidth={2.1} />
          <span>{t('logout')}</span>
        </button>
      </div>
    </aside>

      {typeof document !== 'undefined' && createPortal(
        <div 
          className={`nav-mobile-sheet-overlay ${isMoreSheetOpen ? 'is-open' : ''}`}
          aria-hidden={!isMoreSheetOpen}
        >
          <div 
            className="nav-mobile-backdrop" 
            onClick={() => setIsMoreSheetOpen(false)} 
          />
          <div 
            className="nav-mobile-sheet" 
            role="dialog" 
            aria-modal={isMoreSheetOpen ? 'true' : undefined} 
            aria-label={t('moreMenuTitle', { defaultValue: 'Tùy chọn mở rộng' })}
          >
            <div 
              className="nav-sheet-handle-bar" 
              onClick={() => setIsMoreSheetOpen(false)}
              role="presentation"
            >
              <div className="nav-sheet-handle" />
            </div>
            
            <div className="nav-sheet-header">
              <span className="nav-sheet-title">{t('moreMenuTitle', { defaultValue: 'Tùy chọn mở rộng' })}</span>
              <button 
                type="button" 
                className="nav-sheet-close-btn" 
                onClick={() => setIsMoreSheetOpen(false)}
                aria-label={t('closeMoreMenu', { defaultValue: 'Đóng menu' })}
              >
                <X size={18} />
              </button>
            </div>

            <div className="nav-sheet-user-card">
              <div className="nav-sheet-user-avatar">
                {currentUser?.avatarUrl ? (
                  <img src={currentUser.avatarUrl} alt="" decoding="async" />
                ) : (
                  <span>{currentUser?.displayName?.[0] || currentUser?.fullName?.[0] || 'U'}</span>
                )}
              </div>
              <div className="nav-sheet-user-info">
                <div className="nav-sheet-user-name-row">
                  <span className="nav-sheet-user-name">
                    {currentUser?.displayName || currentUser?.fullName || 'User'}
                  </span>
                  <span className={`nav-sheet-role-badge ${currentUser?.role === 'admin' || currentUser?.role === 'owner' ? 'is-admin' : ''}`}>
                    {currentUser?.role === 'owner' ? t('roleOwner') : currentUser?.role === 'admin' ? t('roleAdmin') : t('roleMember')}
                  </span>
                </div>
                <span className="nav-sheet-user-handle">
                  {currentUser?.handle ? `@${currentUser.handle}` : currentUser?.email || ''}
                </span>
              </div>
              <button
                type="button"
                className="nav-sheet-switch-btn"
                onClick={() => {
                  setIsMoreSheetOpen(false)
                  setIsAccountMenuOpen(true)
                }}
                title={t('switchAccounts')}
              >
                <Users size={15} />
                <span>{t('switchShort')}</span>
              </button>
            </div>

            <div className="nav-sheet-menu-list">
              <button
                type="button"
                className="nav-sheet-menu-item"
                onClick={toggleTheme}
                aria-pressed={theme === 'dark'}
              >
                <div className="nav-sheet-menu-item-left">
                  <span className="nav-sheet-menu-icon nav-sheet-menu-icon--theme">
                    {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
                  </span>
                  <div className="nav-sheet-menu-text">
                    <span className="nav-sheet-menu-title">
                      {theme === 'dark' ? t('lightMode') : t('darkMode')}
                    </span>
                    <span className="nav-sheet-menu-desc">
                      {theme === 'dark' ? t('switchToLight') : t('switchToDark')}
                    </span>
                  </div>
                </div>
                <ChevronRight size={18} className="nav-sheet-chevron" />
              </button>

              <button
                type="button"
                className={`nav-sheet-menu-item ${activeView === 'feed' ? 'is-active' : ''}`}
                onMouseEnter={() => preloadAppView('feed')}
                onFocus={() => preloadAppView('feed')}
                onClick={() => {
                  onChangeView('feed')
                  setIsMoreSheetOpen(false)
                }}
              >
                <div className="nav-sheet-menu-item-left">
                  <span className="nav-sheet-menu-icon is-feed">
                    <Newspaper size={20} />
                  </span>
                  <div className="nav-sheet-menu-text">
                    <span className="nav-sheet-menu-title">{t('feed', { defaultValue: 'Bảng tin' })}</span>
                    <span className="nav-sheet-menu-desc">{t('feedDesc', { defaultValue: 'Bài viết mới từ bạn bè & người theo dõi' })}</span>
                  </div>
                </div>
                <ChevronRight size={18} className="nav-sheet-chevron" />
              </button>

              <button
                type="button"
                className={`nav-sheet-menu-item ${activeView === 'calls' ? 'is-active' : ''}`}
                onMouseEnter={() => preloadAppView('calls')}
                onFocus={() => preloadAppView('calls')}
                onClick={() => {
                  onChangeView('calls')
                  setIsMoreSheetOpen(false)
                }}
              >
                <div className="nav-sheet-menu-item-left">
                  <span className="nav-sheet-menu-icon is-calls">
                    <PhoneCall size={20} />
                  </span>
                  <div className="nav-sheet-menu-text">
                    <span className="nav-sheet-menu-title">{t('calls', { defaultValue: 'Cuộc gọi' })}</span>
                    <span className="nav-sheet-menu-desc">{t('callsDesc', { defaultValue: 'Toàn bộ lịch sử cuộc gọi thoại & video' })}</span>
                  </div>
                </div>
                <ChevronRight size={18} className="nav-sheet-chevron" />
              </button>

              {(currentUser?.role === 'admin' || currentUser?.role === 'owner') && (
                <button
                  type="button"
                  className={`nav-sheet-menu-item ${activeView === 'admin' ? 'is-active' : ''}`}
                  onMouseEnter={() => preloadAppView('admin')}
                  onFocus={() => preloadAppView('admin')}
                  onClick={() => {
                    acknowledgeNavItem('admin')
                    onChangeView('admin')
                    setIsMoreSheetOpen(false)
                  }}
                >
                  <div className="nav-sheet-menu-item-left">
                    <span className="nav-sheet-menu-icon is-admin">
                      <Shield size={20} className={ringingItems.admin ? 'animate-ring' : undefined} />
                    </span>
                    <div className="nav-sheet-menu-text">
                      <span className="nav-sheet-menu-title">{t('admin')}</span>
                      <span className="nav-sheet-menu-desc">{t('adminDesc', { defaultValue: 'Quản trị hệ thống & phân quyền' })}</span>
                    </div>
                  </div>
                  <div className="nav-sheet-menu-item-right">
                    {resolvedCounts.admin > 0 ? (
                      <strong className={ringingItems.admin ? 'nav-sheet-badge is-ringing' : 'nav-sheet-badge'}>
                        {formatNavBadgeCount(resolvedCounts.admin)}
                      </strong>
                    ) : null}
                    <ChevronRight size={18} className="nav-sheet-chevron" />
                  </div>
                </button>
              )}

              <button
                type="button"
                className={`nav-sheet-menu-item ${activeView === 'settings' ? 'is-active' : ''}`}
                onMouseEnter={() => preloadAppView('settings')}
                onFocus={() => preloadAppView('settings')}
                onClick={() => {
                  acknowledgeNavItem('settings')
                  onChangeView('settings')
                  setIsMoreSheetOpen(false)
                }}
              >
                <div className="nav-sheet-menu-item-left">
                  <span className="nav-sheet-menu-icon is-settings">
                    <Settings size={20} className={ringingItems.settings ? 'animate-ring' : undefined} />
                  </span>
                  <div className="nav-sheet-menu-text">
                    <span className="nav-sheet-menu-title">{t('settings')}</span>
                    <span className="nav-sheet-menu-desc">{t('settingsDesc', { defaultValue: 'Bảo mật tài khoản & cài đặt' })}</span>
                  </div>
                </div>
                <div className="nav-sheet-menu-item-right">
                  {resolvedCounts.settings > 0 ? (
                    <strong className={ringingItems.settings ? 'nav-sheet-badge is-ringing' : 'nav-sheet-badge'}>
                      {formatNavBadgeCount(resolvedCounts.settings)}
                    </strong>
                  ) : null}
                  <ChevronRight size={18} className="nav-sheet-chevron" />
                </div>
              </button>

              <div className="nav-sheet-divider" />

              <button
                type="button"
                className="nav-sheet-logout-btn"
                onClick={() => {
                  setIsMoreSheetOpen(false)
                  onLogout()
                }}
              >
                <LogOut size={18} />
                <span>{t('logout')}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  )
}
