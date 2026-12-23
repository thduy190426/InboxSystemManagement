import { lazy, Suspense, useRef } from 'react'
import {
  BadgeCheck,
  Ban,
  BookUser,
  Check,
  ChevronDown,
  EyeOff,
  Filter,
  Ghost,
  IdCard,
  Inbox,
  MapPin,
  QrCode,
  RotateCcw,
  ScanLine,
  Search,
  SearchX,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import type { CallType, ContactUser } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import type { AuthUser } from '../../services/api/authApi'
const UserQrModal = lazy(() => import('../modals/UserQrModal').then((m) => ({ default: m.UserQrModal })))
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { MutualFriendsBadge } from '../ui/MutualFriendsBadge'
import { MutualFriendsModal } from '../ui/MutualFriendsModal'
import { ContactProfile } from '../contacts/ContactProfile'
import { ContactCard } from '../contacts/ContactCard'
import { AdminSelect } from '../views/admin/AdminSelect'
import { ContactSection } from '../contacts/ContactSection'
import { useContactsController } from '../../hooks/views/useContactsController'
import { useAutoTour } from '../../features/tutorial'
import {
  getActionLabel,
  getContactDisplayTitle,
  getGenderLabel,
  getPrimaryContactName,
} from '../../utils/contactFormatters'
import type { ContactGenderFilter, ContactSortOrder } from '../../utils/contactFilters'

export { ContactProfile }

type ContactsPanelProps = {
  currentUser?: AuthUser | null
  contactToOpen?: ContactUser | null
  restrictedUsers?: ContactUser[]
  onAccepted: (conversationId: string) => void
  onCallContact?: (user: ContactUser, type: CallType) => Promise<void> | void
  onMessage: (user: ContactUser) => Promise<boolean | void> | void
  onStartSecretChat?: (user: ContactUser) => Promise<boolean | void> | void
  onProfileOpened?: () => void
  onToggleRestricted?: (targetId: string) => Promise<void> | void
  onViewFullProfile?: (user: ContactUser) => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
}

export function ContactsPanel({
  currentUser = null,
  contactToOpen = null,
  restrictedUsers = [],
  onAccepted,
  onCallContact,
  onMessage,
  onStartSecretChat,
  onProfileOpened,
  onToggleRestricted,
  onViewFullProfile,
  pushToast,
}: ContactsPanelProps) {
  const {
    t,
    activeTab,
    setActiveTab,
    qrModalMode,
    setQrModalMode,
    hasOpenedQrModal,
    statusFilter,
    setStatusFilter,
    sortOrder,
    setSortOrder,
    advancedFilters,
    updateAdvancedFilter,
    isAdvancedFilterOpen,
    setIsAdvancedFilterOpen,
    activeAdvancedFilterCount,
    hasActiveFilters,
    resetAllFilters,
    query,
    results,
    friends,
    requests,
    sentRequests,
    suggestions,
    blockedUsers,
    isDirectoryLoading,
    isLoading,
    busyId,
    message,
    selectedUser,
    isProfileClosing,
    confirmDialog,
    setConfirmDialog,
    isConfirming,
    mutualModalUser,
    setMutualModalUser,
    onlineCount,
    recentCount,
    offlineCount,
    activeListCount,
    filteredFriends,
    filteredSuggestions,
    filteredRequests,
    filteredSentRequests,
    filteredBlockedUsers,
    filteredRestrictedUsers,
    handleViewFullProfile,
    openMutualModal,
    loadDirectory,
    handleSearch,
    handleQueryChange,
    handleSendRequest,
    handleCancelOutgoingRequest,
    handleAcceptRequest,
    handleDeclineRequest,
    confirmUnblockUser,
    handleMessageUser,
    handleStartSecretChatUser,
    handleConfirmDialog,
    confirmUnfriend,
    closeContactProfile,
    handleTabKeyDown,
  } = useContactsController({
    contactToOpen,
    restrictedUsers,
    onAccepted,
    onMessage,
    onStartSecretChat,
    onProfileOpened,
    onViewFullProfile,
    pushToast,
  })

  const totalBlockedCount = blockedUsers.length + restrictedUsers.length
  const showAdvancedToolbar = activeTab !== 'blocked'
  const hasFilterOrSort = hasActiveFilters || sortOrder !== 'default'
  const pageRef = useRef<HTMLElement | null>(null)
  useAutoTour('contacts', true, currentUser?.id)

  return (
    <section ref={pageRef} className="cp-page" aria-labelledby="contacts-title">
      <div className="cp-page-shell">
        <div className="cp-page-head">
          <header className="cp-page-header cp-page-header-row">
            <div className="cp-hero-copy">
              <div className="cp-page-kicker">
                <BookUser size={12} />
                {t('contactsTitle')}
              </div>
              <h1 id="contacts-title">{t('contactsHeader')}</h1>
              <p className="cp-page-subtitle">
                {t('contactsSubtitle', { friends: friends.length, requests: requests.length })}
              </p>
            </div>
            <div className="cp-header-aside">
              <div className="cp-qr-actions" data-tour="contacts-qr-actions">
                <button
                  className="cp-btn cp-btn--secondary cp-btn--sm"
                  onClick={() => setQrModalMode('scan')}
                  type="button"
                >
                  <ScanLine size={15} />
                  <span>{t('qrScanBtn', { defaultValue: 'Quét mã QR' })}</span>
                </button>
                <button
                  className="cp-btn cp-btn--ghost cp-btn--sm"
                  onClick={() => setQrModalMode('my-qr')}
                  type="button"
                >
                  <QrCode size={15} />
                  <span>{t('qrMyBtn', { defaultValue: 'QR của tôi' })}</span>
                </button>
              </div>
            </div>
          </header>

          <div className="cp-tabs-bar" data-tour="contacts-tabs" role="tablist">
        <button
          aria-controls="cp-tabpanel"
          aria-selected={activeTab === 'friends'}
          className={`cp-tab-btn ${activeTab === 'friends' ? 'is-active' : ''}`}
          id="cp-tab-friends"
          onClick={() => setActiveTab('friends')}
          onKeyDown={(e) => handleTabKeyDown(e, 'friends')}
          role="tab"
          tabIndex={activeTab === 'friends' ? 0 : -1}
          type="button"
        >
          <Users size={16} />
          <span>{t('tabFriends', { defaultValue: 'Tất cả bạn bè' })}</span>
          <span className="cp-tab-badge">{friends.length}</span>
        </button>

        <button
          aria-controls="cp-tabpanel"
          aria-selected={activeTab === 'requests'}
          className={`cp-tab-btn ${activeTab === 'requests' ? 'is-active' : ''}`}
          id="cp-tab-requests"
          onClick={() => setActiveTab('requests')}
          onKeyDown={(e) => handleTabKeyDown(e, 'requests')}
          role="tab"
          tabIndex={activeTab === 'requests' ? 0 : -1}
          type="button"
        >
          <Inbox size={16} />
          <span>{t('tabRequests', { defaultValue: 'Lời mời kết bạn' })}</span>
          {requests.length > 0 && (
            <span className="cp-tab-badge cp-tab-badge--highlight">{requests.length}</span>
          )}
        </button>

        <button
          aria-controls="cp-tabpanel"
          aria-selected={activeTab === 'sent'}
          className={`cp-tab-btn ${activeTab === 'sent' ? 'is-active' : ''}`}
          id="cp-tab-sent"
          onClick={() => setActiveTab('sent')}
          onKeyDown={(e) => handleTabKeyDown(e, 'sent')}
          role="tab"
          tabIndex={activeTab === 'sent' ? 0 : -1}
          type="button"
        >
          <Send size={16} />
          <span>{t('tabSentRequests', { defaultValue: 'Đã gửi' })}</span>
          {sentRequests.length > 0 && (
            <span className="cp-tab-badge">{sentRequests.length}</span>
          )}
        </button>

        <button
          aria-controls="cp-tabpanel"
          aria-selected={activeTab === 'suggestions'}
          className={`cp-tab-btn ${activeTab === 'suggestions' ? 'is-active' : ''}`}
          id="cp-tab-suggestions"
          onClick={() => setActiveTab('suggestions')}
          onKeyDown={(e) => handleTabKeyDown(e, 'suggestions')}
          role="tab"
          tabIndex={activeTab === 'suggestions' ? 0 : -1}
          type="button"
        >
          <UserPlus size={16} />
          <span>{t('tabSuggestions', { defaultValue: 'Gợi ý' })}</span>
          <span className="cp-tab-badge">{suggestions.length}</span>
        </button>

        <button
          aria-controls="cp-tabpanel"
          aria-selected={activeTab === 'blocked'}
          className={`cp-tab-btn ${activeTab === 'blocked' ? 'is-active' : ''}`}
          id="cp-tab-blocked"
          onClick={() => setActiveTab('blocked')}
          onKeyDown={(e) => handleTabKeyDown(e, 'blocked')}
          role="tab"
          tabIndex={activeTab === 'blocked' ? 0 : -1}
          type="button"
        >
          <Ban size={16} />
          <span>{t('tabBlocked', { defaultValue: 'Đã chặn' })}</span>
          {totalBlockedCount > 0 && (
            <span className="cp-tab-badge">{totalBlockedCount}</span>
          )}
        </button>
      </div>
    </div>

    <main className="cp-page-body">
      <div className="cp-toolbar" data-tour="contacts-search-toolbar">
        <form className="cp-search" onSubmit={handleSearch}>
          <span className="cp-search-icon"><Search size={16} /></span>
          <input
            aria-label={t('searchAriaLabel', { defaultValue: 'Tìm kiếm danh bạ' })}
            className="cp-search-input"
            onChange={(e) => handleQueryChange(e.target.value)}
            placeholder={
              activeTab === 'friends'
                ? t('searchPlaceholderFriends', { defaultValue: 'Tìm nhanh trong bạn bè hoặc tìm toàn hệ thống...' })
                : activeTab === 'requests'
                ? t('searchPlaceholderRequests', { defaultValue: 'Tìm trong danh sách lời mời...' })
                : activeTab === 'sent'
                ? t('searchPlaceholderSent', { defaultValue: 'Tìm trong lời mời đã gửi...' })
                : activeTab === 'blocked'
                ? t('searchPlaceholderBlocked', { defaultValue: 'Tìm trong danh sách đã chặn...' })
                : activeTab === 'suggestions'
                ? t('searchPlaceholderSuggestions', { defaultValue: 'Tìm trong danh sách gợi ý...' })
                : t('searchPlaceholderContact', { defaultValue: 'Tìm theo tên hoặc số điện thoại...' })
            }
            value={query}
          />
          {query.trim().length > 0 && (
            <button
              aria-label={t('clearSearchBtn', { defaultValue: 'Xóa tìm kiếm' })}
              className="cp-btn cp-btn--ghost cp-btn--sm"
              onClick={() => handleQueryChange('')}
              title={t('clearSearchBtn', { defaultValue: 'Xóa tìm kiếm' })}
              type="button"
            >
              <X size={14} />
            </button>
          )}
          <button
            aria-label={t('searchGlobalBtn', { defaultValue: 'Tìm kiếm toàn hệ thống' })}
            className="cp-btn cp-btn--primary cp-btn--sm cp-search-submit-btn"
            disabled={isLoading || query.trim().length < 2}
            title={t('searchGlobalBtn', { defaultValue: 'Tìm kiếm toàn hệ thống' })}
            type="submit"
          >
            <Search size={14} />
            <span className="cp-search-submit-label">
              {isLoading ? t('searchingBtn') : t('searchGlobalBtn', { defaultValue: 'Tìm kiếm toàn hệ thống' })}
            </span>
          </button>
        </form>

        {message && <p className="cp-search-hint">{message}</p>}

        {showAdvancedToolbar ? (
          <>
            <div className="cp-toolbar-actions">
              <div className="cp-filter-chips" role="group" aria-label={t('statusFilterLabel', { defaultValue: 'Lọc theo trạng thái' })}>
                <button
                  className={`cp-filter-chip ${statusFilter === 'all' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('all')}
                  type="button"
                >
                  {t('filterAll', { defaultValue: 'Tất cả' })} ({activeListCount})
                </button>
                <button
                  className={`cp-filter-chip ${statusFilter === 'online' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('online')}
                  type="button"
                >
                  <span className="cp-status-dot cp-status-dot--online" />
                  {t('filterOnline', { defaultValue: 'Đang online' })} ({onlineCount})
                </button>
                <button
                  className={`cp-filter-chip ${statusFilter === 'recent' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('recent')}
                  type="button"
                >
                  <span className="cp-status-dot cp-status-dot--recent" />
                  {t('filterRecent', { defaultValue: 'Hoạt động gần đây' })} ({recentCount})
                </button>
                <button
                  className={`cp-filter-chip ${statusFilter === 'offline' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('offline')}
                  type="button"
                >
                  <span className="cp-status-dot cp-status-dot--offline" />
                  {t('filterOffline', { defaultValue: 'Ngoại tuyến' })} ({offlineCount})
                </button>
              </div>

              <div className="cp-toolbar-controls">
                <button
                  aria-controls="cp-advanced-filters-panel"
                  aria-expanded={isAdvancedFilterOpen}
                  className={`cp-adv-toggle-btn ${isAdvancedFilterOpen || activeAdvancedFilterCount > 0 ? 'is-active' : ''}`}
                  onClick={() => setIsAdvancedFilterOpen((prev) => !prev)}
                  type="button"
                >
                  <Filter size={14} aria-hidden="true" />
                  <span>{t('advancedFiltersBtn', { defaultValue: 'Bộ lọc nâng cao' })}</span>
                  {activeAdvancedFilterCount > 0 && (
                    <span className="cp-adv-badge">{activeAdvancedFilterCount}</span>
                  )}
                  <ChevronDown
                    size={14}
                    aria-hidden="true"
                    className={`cp-adv-chevron ${isAdvancedFilterOpen ? 'is-open' : ''}`}
                  />
                </button>

                <div className="cp-sort-container">
                  <SlidersHorizontal size={14} className="cp-sort-icon" aria-hidden="true" />
                  <span className="cp-sort-label">
                    {t('sortLabel', { defaultValue: 'Sắp xếp:' })}
                  </span>
                  <AdminSelect
                    value={sortOrder}
                    align="right"
                    ariaLabel={t('sortLabel', { defaultValue: 'Sắp xếp:' })}
                    onChange={(nextOrder) => setSortOrder(nextOrder as ContactSortOrder)}
                    options={[
                      { value: 'default', label: t('sortDefault', { defaultValue: 'Mặc định' }) },
                      { value: 'recent_active', label: t('sortRecentActive', { defaultValue: 'Hoạt động gần đây' }) },
                      { value: 'mutual_desc', label: t('sortMutualDesc', { defaultValue: 'Nhiều bạn chung nhất' }) },
                      { value: 'newest', label: t('sortNewest', { defaultValue: 'Mới nhất' }) },
                      { value: 'az', label: t('sortAZ', { defaultValue: 'Tên A → Z' }) },
                      { value: 'za', label: t('sortZA', { defaultValue: 'Tên Z → A' }) },
                    ]}
                  />
                </div>
              </div>
            </div>

            <div
              id="cp-advanced-filters-panel"
              className={`cp-adv-panel-wrap ${isAdvancedFilterOpen ? 'is-open' : ''}`}
              aria-hidden={!isAdvancedFilterOpen}
            >
              <div className="cp-adv-panel-inner">
                <div className="cp-adv-panel">
                  <div className="cp-adv-grid">
                    <div className="cp-adv-field">
                      <label htmlFor="cp-filter-gender" className="cp-adv-field-label">
                        {t('filterGenderLabel', { defaultValue: 'Giới tính' })}
                      </label>
                      <select
                        id="cp-filter-gender"
                        className="cp-adv-select"
                        tabIndex={isAdvancedFilterOpen ? 0 : -1}
                        value={advancedFilters.gender}
                        onChange={(e) =>
                          updateAdvancedFilter('gender', e.target.value as ContactGenderFilter)
                        }
                      >
                        <option value="all">{t('filterGenderAll', { defaultValue: 'Tất cả giới tính' })}</option>
                        <option value="male">{t('genderM', { defaultValue: 'Nam' })}</option>
                        <option value="female">{t('genderF', { defaultValue: 'Nữ' })}</option>
                        <option value="other">{t('genderO', { defaultValue: 'Khác' })}</option>
                      </select>
                    </div>

                    <div className="cp-adv-field">
                      <label htmlFor="cp-filter-location" className="cp-adv-field-label">
                        {t('filterLocationLabel', { defaultValue: 'Khu vực / Địa chỉ' })}
                      </label>
                      <div className="cp-adv-input-wrap">
                        <MapPin size={14} className="cp-adv-input-icon" aria-hidden="true" />
                        <input
                          id="cp-filter-location"
                          type="text"
                          className="cp-adv-input"
                          tabIndex={isAdvancedFilterOpen ? 0 : -1}
                          placeholder={t('filterLocationPlaceholder', { defaultValue: 'VD: Đà Lạt, Hà Nội...' })}
                          value={advancedFilters.location}
                          onChange={(e) => updateAdvancedFilter('location', e.target.value)}
                        />
                        {advancedFilters.location && (
                          <button
                            type="button"
                            className="cp-adv-input-clear"
                            tabIndex={isAdvancedFilterOpen ? 0 : -1}
                            aria-label={t('clearSearchBtn', { defaultValue: 'Xóa' })}
                            onClick={() => updateAdvancedFilter('location', '')}
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="cp-adv-field">
                      <span className="cp-adv-field-label">
                        {t('filterAccountTraitsLabel', { defaultValue: 'Đặc điểm tài khoản' })}
                      </span>
                      <div className="cp-adv-toggle-group">
                        <button
                          type="button"
                          tabIndex={isAdvancedFilterOpen ? 0 : -1}
                          aria-pressed={advancedFilters.verifiedOnly}
                          className={`cp-adv-trait-chip ${advancedFilters.verifiedOnly ? 'is-active' : ''}`}
                          onClick={() => updateAdvancedFilter('verifiedOnly', !advancedFilters.verifiedOnly)}
                        >
                          <BadgeCheck size={14} aria-hidden="true" />
                          <span>{t('filterVerifiedOnly', { defaultValue: 'Đã xác minh' })}</span>
                        </button>
                        <button
                          type="button"
                          tabIndex={isAdvancedFilterOpen ? 0 : -1}
                          aria-pressed={advancedFilters.mutualOnly}
                          className={`cp-adv-trait-chip ${advancedFilters.mutualOnly ? 'is-active' : ''}`}
                          onClick={() => updateAdvancedFilter('mutualOnly', !advancedFilters.mutualOnly)}
                        >
                          <Users size={14} aria-hidden="true" />
                          <span>{t('filterMutualOnly', { defaultValue: 'Có bạn chung' })}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {hasFilterOrSort && (activeAdvancedFilterCount > 0 || statusFilter !== 'all' || sortOrder !== 'default') && (
              <div className="cp-active-filters" aria-label={t('activeFiltersLabel', { defaultValue: 'Bộ lọc đang áp dụng' })}>
                <span className="cp-active-filters-label">
                  {t('activeFiltersLabel', { defaultValue: 'Đang lọc:' })}
                </span>
                {statusFilter !== 'all' && (
                  <button
                    type="button"
                    className="cp-active-tag"
                    onClick={() => setStatusFilter('all')}
                  >
                    <span>
                      {statusFilter === 'online'
                        ? t('filterOnline', { defaultValue: 'Đang online' })
                        : statusFilter === 'recent'
                        ? t('filterRecent', { defaultValue: 'Hoạt động gần đây' })
                        : t('filterOffline', { defaultValue: 'Ngoại tuyến' })}
                    </span>
                    <X size={12} aria-hidden="true" />
                  </button>
                )}
                {advancedFilters.gender !== 'all' && (
                  <button
                    type="button"
                    className="cp-active-tag"
                    onClick={() => updateAdvancedFilter('gender', 'all')}
                  >
                    <span>{getGenderLabel(advancedFilters.gender, t)}</span>
                    <X size={12} aria-hidden="true" />
                  </button>
                )}
                {advancedFilters.verifiedOnly && (
                  <button
                    type="button"
                    className="cp-active-tag"
                    onClick={() => updateAdvancedFilter('verifiedOnly', false)}
                  >
                    <BadgeCheck size={12} aria-hidden="true" />
                    <span>{t('filterVerifiedOnly', { defaultValue: 'Đã xác minh' })}</span>
                    <X size={12} aria-hidden="true" />
                  </button>
                )}
                {advancedFilters.mutualOnly && (
                  <button
                    type="button"
                    className="cp-active-tag"
                    onClick={() => updateAdvancedFilter('mutualOnly', false)}
                  >
                    <Users size={12} aria-hidden="true" />
                    <span>{t('filterMutualOnly', { defaultValue: 'Có bạn chung' })}</span>
                    <X size={12} aria-hidden="true" />
                  </button>
                )}
                {advancedFilters.location.trim() && (
                  <button
                    type="button"
                    className="cp-active-tag"
                    onClick={() => updateAdvancedFilter('location', '')}
                  >
                    <MapPin size={12} aria-hidden="true" />
                    <span>{advancedFilters.location.trim()}</span>
                    <X size={12} aria-hidden="true" />
                  </button>
                )}
                {sortOrder !== 'default' && (
                  <button
                    type="button"
                    className="cp-active-tag"
                    onClick={() => setSortOrder('default')}
                  >
                    <span>
                      {t('sortLabel', { defaultValue: 'Sắp xếp:' })}{' '}
                      {sortOrder === 'az'
                        ? t('sortAZ', { defaultValue: 'Tên A → Z' })
                        : sortOrder === 'za'
                        ? t('sortZA', { defaultValue: 'Tên Z → A' })
                        : sortOrder === 'recent_active'
                        ? t('sortRecentActive', { defaultValue: 'Hoạt động gần đây' })
                        : sortOrder === 'mutual_desc'
                        ? t('sortMutualDesc', { defaultValue: 'Nhiều bạn chung nhất' })
                        : t('sortNewest', { defaultValue: 'Mới nhất' })}
                    </span>
                    <X size={12} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  className="cp-active-reset-btn"
                  onClick={resetAllFilters}
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>{t('resetFiltersBtn', { defaultValue: 'Đặt lại' })}</span>
                </button>
              </div>
            )}
          </>
        ) : null}
      </div>

      <div
        key={activeTab}
        aria-labelledby={`cp-tab-${activeTab}`}
        className="cp-tab-pane ui-tab-pane-enter"
        data-tour="contacts-list-pane"
        id="cp-tabpanel"
        role="tabpanel"
      >
        {results.length > 0 && (
          <ContactSection
            icon={<Search size={15} />}
            title={t('searchResultsSection')}
            count={results.length}
            emptyIcon={<SearchX size={28} strokeWidth={1.5} />}
            emptyText={t('noSearchResults')}
          >
            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 16px 8px' }}>
              <button
                className="cp-btn cp-btn--ghost cp-btn--sm"
                onClick={() => handleQueryChange('')}
                type="button"
              >
                <X size={14} />
                {t('clearSearchBtn', { defaultValue: 'Xóa kết quả tìm kiếm' })}
              </button>
            </div>
            <div className="cp-cards-grid">
              {results.map((user) => (
                <ContactCard
                  key={user.id}
                  user={user}
                  busyId={busyId}
                  onProfile={handleViewFullProfile}
                  onMessage={handleMessageUser}
                  onStartSecretChat={onStartSecretChat ? handleStartSecretChatUser : undefined}
                  onOpenMutualModal={openMutualModal}
                  action={
                    <button
                      className={`cp-btn cp-btn--sm ${user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing' ? 'cp-btn--danger' : 'cp-btn--primary'}`}
                      disabled={busyId === user.id || user.friendshipStatus === 'accepted'}
                      onClick={() => handleSendRequest(user)}
                      title={getActionLabel(user, t)}
                      type="button"
                    >
                      {user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing' ? <X size={14} /> : <UserPlus size={14} />}
                      <span>{busyId === user.id ? t('processingBtn') : getActionLabel(user, t)}</span>
                    </button>
                  }
                />
              ))}
            </div>
          </ContactSection>
        )}

        {activeTab === 'friends' && (
          <ContactSection
            icon={<Users size={15} />}
            title={t('friendsSection')}
            count={filteredFriends.length}
            isLoading={isDirectoryLoading}
            loadingText={t('loadingDirectory', { defaultValue: 'Đang tải danh bạ...' })}
            emptyIcon={<Users size={28} strokeWidth={1.5} />}
            emptyText={
              hasActiveFilters
                ? t('noFilteredFriends', { defaultValue: 'Không tìm thấy bạn bè phù hợp!' })
                : t('noFriends')
            }
          >
            <div className="cp-cards-grid">
              {filteredFriends.map((friend) => (
                <ContactCard
                  key={friend.id}
                  user={friend}
                  busyId={busyId}
                  onProfile={handleViewFullProfile}
                  onMessage={handleMessageUser}
                  onStartSecretChat={onStartSecretChat ? handleStartSecretChatUser : undefined}
                  onCallContact={onCallContact ? (u, type) => void onCallContact(u, type) : undefined}
                  onUnfriend={confirmUnfriend}
                  onOpenMutualModal={openMutualModal}
                />
              ))}
            </div>
          </ContactSection>
        )}

        {activeTab === 'requests' && (
          <ContactSection
            icon={<Inbox size={15} />}
            title={t('friendRequestsSection')}
            count={filteredRequests.length}
            isLoading={isDirectoryLoading}
            loadingText={t('loadingDirectory', { defaultValue: 'Đang tải danh bạ...' })}
            emptyIcon={<Ghost size={28} strokeWidth={1.5} />}
            emptyText={
              hasActiveFilters
                ? t('noFilteredContacts', { defaultValue: 'Không tìm thấy tài khoản phù hợp với bộ lọc.' })
                : t('noFriendRequests')
            }
          >
            <div className="cp-cards-grid">
              {filteredRequests.map((request) => {
                const requestDisplayName = getPrimaryContactName(request)
                return (
                <article className="cp-card" key={request.id}>
                  <div className="cp-card-main">
                    <div
                      aria-label={`${t('profileBtn')}: ${requestDisplayName}`}
                      className="cp-card-avatar-wrap"
                      onClick={() => handleViewFullProfile(request)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleViewFullProfile(request)
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      title={t('profileBtn')}
                    >
                      <AvatarFallback name={requestDisplayName} src={request.avatarUrl} />
                    </div>
                    <div className="cp-card-info">
                      <div className="cp-card-title-row">
                        <strong
                          className="cp-card-name"
                          onClick={() => handleViewFullProfile(request)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              handleViewFullProfile(request)
                            }
                          }}
                          role="button"
                          tabIndex={0}
                          title={requestDisplayName}
                        >
                          {requestDisplayName}
                        </strong>
                        {request.gender && request.gender !== 'unknown' && (
                          <span className="cp-card-badge">{getGenderLabel(request.gender, t)}</span>
                        )}
                      </div>
                      <MutualFriendsBadge
                        mutualCount={request.mutualCount}
                        mutualPreviews={request.mutualPreviews}
                        targetUserId={request.id}
                        targetName={requestDisplayName}
                        onOpenModal={openMutualModal}
                      />
                      <small className="cp-card-bio" title={request.address || t('addressEmptyCompact')}>
                        {request.address ? (
                          <>
                            <MapPin size={12} className="cp-card-bio-icon" />
                            <span>{request.address}</span>
                          </>
                        ) : (
                          <span>{t('addressEmptyCompact')}</span>
                        )}
                      </small>
                    </div>
                  </div>
                  <div className="cp-card-actions">
                    <button
                      aria-label={`${t('profileBtn')}: ${requestDisplayName}`}
                      className="cp-btn cp-btn--ghost cp-btn--sm cp-btn--icon"
                      onClick={() => handleViewFullProfile(request)}
                      title={t('profileBtn')}
                      type="button"
                    >
                      <IdCard size={15} />
                    </button>
                    <button className="cp-btn cp-btn--primary cp-btn--sm" disabled={busyId === request.id} onClick={() => handleAcceptRequest(request)} type="button">
                      <Check size={14} />
                      <span>{busyId === request.id ? t('processingBtn') : t('statusAcceptReq')}</span>
                    </button>
                    <button className="cp-btn cp-btn--danger cp-btn--sm" disabled={busyId === request.id} onClick={() => handleDeclineRequest(request)} type="button">
                      <X size={14} />
                      <span>{t('rejectBtn')}</span>
                    </button>
                  </div>
                </article>
                )
              })}
            </div>
          </ContactSection>
        )}

        {activeTab === 'sent' && (
          <ContactSection
            icon={<Send size={15} />}
            title={t('sentRequestsSection', { defaultValue: 'Lời mời đã gửi' })}
            count={filteredSentRequests.length}
            isLoading={isDirectoryLoading}
            loadingText={t('loadingDirectory', { defaultValue: 'Đang tải danh bạ...' })}
            emptyIcon={<Send size={28} strokeWidth={1.5} />}
            emptyText={
              hasActiveFilters
                ? t('noFilteredContacts', { defaultValue: 'Không tìm thấy tài khoản phù hợp với bộ lọc.' })
                : t('noSentRequests', { defaultValue: 'Bạn chưa gửi lời mời kết bạn nào đang chờ.' })
            }
          >
            <div className="cp-cards-grid">
              {filteredSentRequests.map((reqUser) => (
                <ContactCard
                  key={reqUser.id}
                  user={reqUser}
                  busyId={busyId}
                  onProfile={handleViewFullProfile}
                  onMessage={handleMessageUser}
                  onOpenMutualModal={openMutualModal}
                  action={
                    <button
                      className="cp-btn cp-btn--danger cp-btn--sm"
                      disabled={busyId === reqUser.id}
                      onClick={() => handleCancelOutgoingRequest(reqUser)}
                      title={t('statusCancelReq')}
                      type="button"
                    >
                      <X size={14} />
                      <span>{busyId === reqUser.id ? t('processingBtn') : t('statusCancelReq')}</span>
                    </button>
                  }
                />
              ))}
            </div>
          </ContactSection>
        )}

        {activeTab === 'suggestions' && (
          <ContactSection
            icon={<UserPlus size={15} />}
            title={t('suggestionsSection')}
            count={filteredSuggestions.length}
            isLoading={isDirectoryLoading}
            loadingText={t('loadingDirectory', { defaultValue: 'Đang tải danh bạ...' })}
            emptyIcon={<UserPlus size={28} strokeWidth={1.5} />}
            emptyText={
              hasActiveFilters
                ? t('noFilteredContacts', { defaultValue: 'Không tìm thấy tài khoản phù hợp với bộ lọc.' })
                : t('noSuggestions')
            }
          >
            <div className="cp-cards-grid">
              {filteredSuggestions.map((user) => (
                <ContactCard
                  key={user.id}
                  user={user}
                  busyId={busyId}
                  onProfile={handleViewFullProfile}
                  onMessage={handleMessageUser}
                  onOpenMutualModal={openMutualModal}
                  action={
                    <button
                      className={`cp-btn cp-btn--sm ${user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing' ? 'cp-btn--danger' : 'cp-btn--primary'}`}
                      disabled={busyId === user.id || user.friendshipStatus === 'accepted'}
                      onClick={() => handleSendRequest(user)}
                      title={getActionLabel(user, t)}
                      type="button"
                    >
                      {user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing' ? <X size={14} /> : <UserPlus size={14} />}
                      <span>{busyId === user.id ? t('processingBtn') : getActionLabel(user, t)}</span>
                    </button>
                  }
                />
              ))}
            </div>
          </ContactSection>
        )}

        {activeTab === 'blocked' && (
          <div className="cp-blocked-stack">
            <ContactSection
              icon={<Ban size={15} />}
              title={t('blockedSection', { defaultValue: 'Người dùng đã chặn' })}
              count={filteredBlockedUsers.length}
              isLoading={isDirectoryLoading}
              loadingText={t('loadingDirectory', { defaultValue: 'Đang tải danh bạ...' })}
              emptyIcon={<ShieldCheck size={28} strokeWidth={1.5} />}
              emptyText={t('noBlockedUsers', { defaultValue: 'Bạn chưa chặn người dùng nào.' })}
            >
              <div className="cp-cards-grid">
                {filteredBlockedUsers.map((blocked) => {
                  const blockedName = getPrimaryContactName(blocked)
                  return (
                  <article className="cp-card" key={blocked.id}>
                    <div className="cp-card-main">
                      <div className="cp-card-avatar-wrap">
                        <AvatarFallback name={blockedName} src={blocked.avatarUrl} />
                      </div>
                      <div className="cp-card-info">
                        <div className="cp-card-title-row">
                          <strong className="cp-card-name">{blockedName}</strong>
                        </div>
                        {blocked.handle && <small className="cp-card-bio">@{blocked.handle}</small>}
                      </div>
                    </div>
                    <div className="cp-card-actions">
                      <button
                        className="cp-btn cp-btn--primary cp-btn--sm"
                        disabled={busyId === blocked.id}
                        onClick={() => confirmUnblockUser(blocked)}
                        type="button"
                      >
                        <UserCheck size={14} />
                        <span>{busyId === blocked.id ? t('processingBtn') : t('unblockBtn', { defaultValue: 'Bỏ chặn' })}</span>
                      </button>
                    </div>
                  </article>
                  )
                })}
              </div>
            </ContactSection>

            {restrictedUsers.length > 0 && onToggleRestricted && (
              <ContactSection
                icon={<EyeOff size={15} />}
                title={t('restrictedAccTitle', { defaultValue: 'Tài khoản đã hạn chế' })}
                count={filteredRestrictedUsers.length}
                emptyIcon={<ShieldCheck size={28} strokeWidth={1.5} />}
                emptyText={t('noRestrictedAcc', { defaultValue: 'Không có tài khoản bị hạn chế.' })}
              >
                <div className="cp-cards-grid">
                  {filteredRestrictedUsers.map((restricted) => {
                    const restrictedName = getContactDisplayTitle(restricted)
                    return (
                    <article className="cp-card" key={restricted.id}>
                      <div className="cp-card-main">
                        <div className="cp-card-avatar-wrap">
                          <AvatarFallback name={restrictedName} src={restricted.avatarUrl} />
                        </div>
                        <div className="cp-card-info">
                          <div className="cp-card-title-row">
                            <strong className="cp-card-name">{restrictedName}</strong>
                          </div>
                          {restricted.handle && <small className="cp-card-bio">@{restricted.handle}</small>}
                        </div>
                      </div>
                      <div className="cp-card-actions">
                        <button
                          className="cp-btn cp-btn--ghost cp-btn--sm"
                          onClick={() => {
                            void onToggleRestricted(restricted.contactId || restricted.id)
                          }}
                          type="button"
                        >
                          <ShieldCheck size={14} />
                          <span>{t('unrestrictBtn', { defaultValue: 'Bỏ hạn chế' })}</span>
                        </button>
                      </div>
                    </article>
                    )
                  })}
                </div>
              </ContactSection>
            )}
          </div>
        )}
      </div>
    </main>
    </div>

      {selectedUser && (
        <ContactProfile
          user={selectedUser}
          isClosing={isProfileClosing}
          onClose={closeContactProfile}
          onCallContact={onCallContact}
          onOpenMutualModal={openMutualModal}
          onViewFullProfile={handleViewFullProfile}
        />
      )}

      {mutualModalUser && (
        <MutualFriendsModal
          targetUserId={mutualModalUser.id}
          targetName={mutualModalUser.name}
          isOpen={Boolean(mutualModalUser)}
          onClose={() => setMutualModalUser(null)}
          onMessage={handleMessageUser}
          onProfile={(user) => {
            setMutualModalUser(null)
            handleViewFullProfile(user)
          }}
        />
      )}

      <ConfirmDialog
        dialog={confirmDialog}
        isWorking={isConfirming}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={() => void handleConfirmDialog()}
      />

      {(qrModalMode || hasOpenedQrModal) && (
        <Suspense fallback={null}>
          <UserQrModal
            currentUser={currentUser}
            initialMode={qrModalMode || 'scan'}
            isOpen={Boolean(qrModalMode)}
            onClose={() => setQrModalMode(null)}
            onFriendUpdated={() => void loadDirectory()}
            onOpenProfile={(user) => handleViewFullProfile(user as ContactUser)}
            onSendMessage={(user) => void handleMessageUser(user as ContactUser)}
            pushToast={pushToast}
            targetUser={currentUser}
          />
        </Suspense>
      )}
    </section>
  )
}
