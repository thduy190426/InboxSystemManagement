import { lazy, Suspense } from 'react'
import {
  Archive,
  Check,
  Inbox,
  Lock,
  MessageCircle,
  MessageSquare,
  MessageSquareOff,
  MoreHorizontal,
  Plus,
  ScanLine,
  Search,
  Users,
  X,
} from 'lucide-react'
import { Virtuoso } from 'react-virtuoso'
import {
  useInboxController,
  type ConversationFilter,
  type DirectMessageUser,
} from '../../hooks/views/useInboxController'
import type { ContactUser, Conversation, Message } from '../../types'
import { ConversationContextMenu } from '../inbox/ConversationContextMenu'
import { ConversationRow } from '../inbox/ConversationRow'
import { FriendStatusStrip } from '../inbox/FriendStatusStrip'
import { InboxSearchDropdown } from '../inbox/InboxSearchDropdown'
import { StoryFeed } from '../story/StoryFeed'

const CreateGroupModal = lazy(() => import('./modals/CreateGroupModal').then((m) => ({ default: m.CreateGroupModal })))
const StoryCreatorModal = lazy(() => import('../story/StoryCreatorModal').then((m) => ({ default: m.StoryCreatorModal })))
const StoryViewerOverlay = lazy(() => import('../story/StoryViewerOverlay').then((m) => ({ default: m.StoryViewerOverlay })))

export type { ConversationFilter }

type InboxPanelProps = {
  activeConversation?: Conversation | null
  activeFilter: ConversationFilter
  conversations: Conversation[]
  allConversations?: Conversation[]
  friends: ContactUser[]
  isCompact?: boolean
  messagesByConversation?: Record<string, Message[]>
  isCollapsed?: boolean
  isCreatingGroup?: boolean
  query: string
  onCreateGroup: (payload: {
    title: string
    description?: string
    memberIds: string[]
    avatar?: File | null
  }) => Promise<void> | void
  onStartDirectMessage: (user: DirectMessageUser) => Promise<boolean | void> | void
  onFilterChange: (filter: ConversationFilter) => void
  onClosePanel?: () => void
  onDeleteConversation: (conversationId: string) => void
  onArchiveConversation?: (conversationId: string) => void
  onRestoreConversation: (conversationId: string) => Promise<void> | void
  onToggleMuteConversation?: (conversationId: string) => void
  onToggleMarkUnread?: (conversationId: string) => void
  onQueryChange: (query: string) => void
  onSelectConversation: (conversationId: string) => void
  onSelectMessageFromSearch?: (conversationId: string, messageId: string) => Promise<void> | void
  onTogglePinConversation: (conversationId: string, pinned: boolean) => void
  onToggleChatBubble?: (conversationId: string) => void
  bubbleIds?: string[]
  onOpenQrScanner?: () => void
  onResizeStart?: (e: React.MouseEvent) => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

export function InboxPanel({
  activeConversation,
  activeFilter,
  conversations,
  allConversations,
  friends,
  messagesByConversation,
  isCompact = false,
  isCollapsed = false,
  isCreatingGroup = false,
  query,
  onCreateGroup,
  onStartDirectMessage,
  onClosePanel,
  onResizeStart,
  onDeleteConversation,
  onArchiveConversation,
  onFilterChange,
  onRestoreConversation,
  onToggleMuteConversation,
  onToggleMarkUnread,
  onQueryChange,
  onSelectConversation,
  onSelectMessageFromSearch,
  onTogglePinConversation,
  onToggleChatBubble,
  bubbleIds = [],
  onOpenQrScanner,
  pushToast,
}: InboxPanelProps) {
  const {
    t,
    isCreateGroupOpen,
    setIsCreateGroupOpen,
    isCreateGroupClosing,
    setIsCreateGroupClosing,
    closeCreateGroup,
    globalResults,
    isGlobalSearchOpen,
    setIsGlobalSearchOpen,
    isSearchingGlobally,
    hasGlobalResults,
    globalSearchError,
    activeSearchIndex,
    showStoryCreator,
    setShowStoryCreator,
    isStoryCreatorClosing,
    handleCloseStoryCreator,
    viewingStoryGroup,
    setViewingStoryGroup,
    isStoryViewerClosing,
    handleCloseStoryViewer,
    allStoryGroups,
    setAllStoryGroups,
    isMoreFiltersOpen,
    setIsMoreFiltersOpen,
    quickFiltersRef,
    searchInputRef,
    searchFieldRef,
    globalSearchPanelRef,
    conversationMenu,
    setConversationMenu,
    filterBadgeCounts,
    stripConversations,
    getStripLabel,
    handleQueryChange,
    handleSearchInputKeyDown,
    openConversationFromSearch,
    openMessageFromSearch,
    openUserFromSearch,
    openConversationMenu,
    clearLongPressTimer,
    startConversationLongPress,
    handleDeleteConversation,
  } = useInboxController({
    activeFilter,
    conversations,
    allConversations,
    query,
    onStartDirectMessage,
    onDeleteConversation,
    onQueryChange,
    onSelectConversation,
    onSelectMessageFromSearch,
    pushToast,
  })

  return (
    <section className={`inbox-panel ${isCollapsed ? 'is-collapsed' : ''}`} aria-label={t('inboxLabel')}>
      <header className="panel-header">
        <div>
          <span className="section-kicker">
            <MessageSquare size={14} />
            Inbox
          </span>
          <h1 className="panel-title inbox-brand-title">TDuyyMessage</h1>
        </div>
        <div className="panel-header-actions">
          {onOpenQrScanner ? (
            <button
              aria-label={t('scanQrTitle', { defaultValue: 'Quét mã QR tìm người dùng' })}
              className="icon-button"
              onClick={onOpenQrScanner}
              title={t('scanQrTitle', { defaultValue: 'Quét mã QR tìm người dùng' })}
              type="button"
            >
              <ScanLine size={19} />
            </button>
          ) : null}
          <button
            aria-label={t('createGroupTitle')}
            className="icon-button"
            onClick={() => {
              setIsCreateGroupClosing(false)
              setIsCreateGroupOpen(true)
            }}
            title={t('createGroupTitle')}
            type="button"
          >
            <Plus size={20} />
          </button>
          {onClosePanel ? (
            <button aria-label={t('closeList')} className="icon-button inbox-close-btn" onClick={onClosePanel} title={t('closeList')} type="button">
              <X size={18} />
            </button>
          ) : null}
        </div>
      </header>

      <label className="search-field" data-tour="inbox-search-filter" ref={searchFieldRef}>
        <Search size={17} />
        <input
          ref={searchInputRef}
          aria-controls="global-search-panel"
          aria-expanded={isGlobalSearchOpen}
          aria-label={t('searchConvLabel')}
          onChange={handleQueryChange}
          onFocus={() => {
            if (query.trim().length >= 2) {
              setIsGlobalSearchOpen(true)
            }
          }}
          onKeyDown={handleSearchInputKeyDown}
          placeholder={t('searchPlaceholder')}
          type="search"
          value={query}
        />
        {query ? (
          <button
            aria-label={t('closeBtn')}
            className="inbox-search-clear"
            onClick={(e) => {
              e.preventDefault()
              onQueryChange('')
              setIsGlobalSearchOpen(false)
              searchInputRef.current?.focus()
            }}
            type="button"
          >
            <X size={13} />
          </button>
        ) : (
          <kbd className="inbox-search-kbd" aria-hidden="true">Ctrl K</kbd>
        )}
      </label>

      <StoryFeed
        onCreateClick={() => setShowStoryCreator(true)}
        onStoryClick={(group, allGroups) => {
          setViewingStoryGroup(group)
          setAllStoryGroups(allGroups)
        }}
        pushToast={pushToast}
      />

      {isGlobalSearchOpen ? (
        <InboxSearchDropdown
          panelRef={globalSearchPanelRef}
          query={query}
          globalResults={globalResults}
          isSearchingGlobally={isSearchingGlobally}
          globalSearchError={globalSearchError}
          hasGlobalResults={hasGlobalResults}
          activeSearchIndex={activeSearchIndex}
          onClose={() => setIsGlobalSearchOpen(false)}
          onOpenConversation={openConversationFromSearch}
          onOpenMessage={openMessageFromSearch}
          onOpenUser={openUserFromSearch}
        />
      ) : null}

      {stripConversations.length > 0 ? (
        <FriendStatusStrip
          stripConversations={stripConversations}
          activeConversationId={activeConversation?.id}
          activeFilter={activeFilter}
          getStripLabel={getStripLabel}
          onSelectConversation={onSelectConversation}
          onRestoreConversation={onRestoreConversation}
        />
      ) : null}

      <div className="quick-filters-wrap" ref={quickFiltersRef}>
        <div className="quick-filters" aria-label={t('quickFiltersLabel')}>
          <button
            className={activeFilter === 'all' ? 'is-active' : ''}
            onClick={() => {
              setIsMoreFiltersOpen(false)
              onFilterChange('all')
            }}
            type="button"
            title={t('filterAll')}
            aria-label={t('filterAll')}
          >
            <Inbox size={18} />
          </button>
          <button
            className={activeFilter === 'unread' ? 'is-active' : ''}
            onClick={() => {
              setIsMoreFiltersOpen(false)
              onFilterChange('unread')
            }}
            type="button"
            title={t('filterUnread')}
            aria-label={t('filterUnread')}
          >
            <MessageCircle size={18} />
            {filterBadgeCounts.unread > 0 ? (
              <span className="quick-filter-badge">{filterBadgeCounts.unread > 99 ? '99+' : filterBadgeCounts.unread}</span>
            ) : null}
          </button>
          <button
            className={activeFilter === 'group' ? 'is-active' : ''}
            onClick={() => {
              setIsMoreFiltersOpen(false)
              onFilterChange('group')
            }}
            type="button"
            title={t('filterGroup')}
            aria-label={t('filterGroup')}
          >
            <Users size={18} />
          </button>
          <button
            aria-expanded={isMoreFiltersOpen}
            aria-haspopup="menu"
            className={
              activeFilter === 'requests' || activeFilter === 'secret' || activeFilter === 'archived' || isMoreFiltersOpen
                ? 'is-active'
                : ''
            }
            onClick={() => setIsMoreFiltersOpen((prev) => !prev)}
            type="button"
            title={
              activeFilter === 'requests'
                ? t('filterWait')
                : activeFilter === 'secret'
                  ? t('filterSecret', { defaultValue: 'Hội thoại bí mật' })
                  : activeFilter === 'archived'
                    ? t('filterArchived')
                    : t('moreFilters', { defaultValue: 'Bộ lọc khác' })
            }
            aria-label={t('moreFilters', { defaultValue: 'Bộ lọc khác' })}
          >
            {activeFilter === 'requests' ? (
              <MessageSquare size={18} />
            ) : activeFilter === 'secret' ? (
              <Lock size={18} />
            ) : activeFilter === 'archived' ? (
              <Archive size={18} />
            ) : (
              <MoreHorizontal size={18} />
            )}
            {filterBadgeCounts.requests > 0 ? (
              <span className="quick-filter-badge">{filterBadgeCounts.requests > 99 ? '99+' : filterBadgeCounts.requests}</span>
            ) : null}
          </button>
        </div>

        {isMoreFiltersOpen ? (
          <div className="quick-filters-menu" role="menu">
            <button
              className={`quick-filters-menu-item${activeFilter === 'requests' ? ' is-active' : ''}`}
              onClick={() => {
                setIsMoreFiltersOpen(false)
                onFilterChange('requests')
              }}
              role="menuitem"
              type="button"
            >
              <MessageSquare size={15} />
              <span className="quick-filters-menu-label">{t('filterWait')}</span>
              {filterBadgeCounts.requests > 0 ? (
                <span className="quick-filters-menu-badge">
                  {filterBadgeCounts.requests > 99 ? '99+' : filterBadgeCounts.requests}
                </span>
              ) : activeFilter === 'requests' ? (
                <Check size={14} className="quick-filters-menu-check" />
              ) : null}
            </button>
            <button
              className={`quick-filters-menu-item${activeFilter === 'secret' ? ' is-active' : ''}`}
              onClick={() => {
                setIsMoreFiltersOpen(false)
                onFilterChange('secret')
              }}
              role="menuitem"
              type="button"
            >
              <Lock size={15} />
              <span className="quick-filters-menu-label">{t('filterSecret', { defaultValue: 'Hội thoại bí mật' })}</span>
              {activeFilter === 'secret' ? <Check size={14} className="quick-filters-menu-check" /> : null}
            </button>
            <button
              className={`quick-filters-menu-item${activeFilter === 'archived' ? ' is-active' : ''}`}
              onClick={() => {
                setIsMoreFiltersOpen(false)
                onFilterChange('archived')
              }}
              role="menuitem"
              type="button"
            >
              <Archive size={15} />
              <span className="quick-filters-menu-label">{t('filterArchived')}</span>
              {activeFilter === 'archived' ? <Check size={14} className="quick-filters-menu-check" /> : null}
            </button>
          </div>
        ) : null}
      </div>

      <div className="conversation-list" data-tour="inbox-conversation-list" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {conversations.length > 0 ? (
          <Virtuoso
            style={{ height: '100%', width: '100%' }}
            data={conversations}
            computeItemKey={(_index, conversation) => conversation.id}
            itemContent={(_index, conversation) => (
              <ConversationRow
                conversation={conversation}
                isActive={conversation.id === activeConversation?.id}
                activeFilter={activeFilter}
                messagesByConversation={messagesByConversation}
                onSelect={onSelectConversation}
                onRestore={onRestoreConversation}
                onOpenMenu={openConversationMenu}
                onStartLongPress={startConversationLongPress}
                onClearLongPress={clearLongPressTimer}
              />
            )}
          />
        ) : (
          <div key={activeFilter} className="empty-state ui-tab-pane-enter">
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
              <MessageSquareOff size={32} strokeWidth={1.5} />
              <span>{t('noMatchingConv')}</span>
            </div>
          </div>
        )}
      </div>

      {conversationMenu ? (
        <ConversationContextMenu
          conversationMenu={conversationMenu}
          targetConversation={conversations.find((c) => c.id === conversationMenu.conversationId)}
          activeFilter={activeFilter}
          onCloseMenu={() => setConversationMenu(null)}
          onTogglePinConversation={onTogglePinConversation}
          onToggleChatBubble={onToggleChatBubble}
          isBubbleOpen={bubbleIds.includes(conversationMenu.conversationId)}
          onToggleMuteConversation={onToggleMuteConversation}
          onToggleMarkUnread={onToggleMarkUnread}
          onArchiveConversation={onArchiveConversation}
          onRestoreConversation={onRestoreConversation}
          onDeleteConversation={handleDeleteConversation}
        />
      ) : null}

      {isCreateGroupOpen ? (
        <Suspense fallback={null}>
          <CreateGroupModal
            friends={friends}
            isClosing={isCreateGroupClosing}
            isCreating={Boolean(isCreatingGroup)}
            isOpen={isCreateGroupOpen}
            onClose={closeCreateGroup}
            onSubmit={async (payload) => {
              await onCreateGroup(payload)
              closeCreateGroup()
            }}
          />
        </Suspense>
      ) : null}

      {onResizeStart && !isCompact && (
        <div
          className="inbox-resizer"
          onMouseDown={onResizeStart}
        />
      )}
      {showStoryCreator && (
        <Suspense fallback={null}>
          <StoryCreatorModal
            onClose={handleCloseStoryCreator}
            onSuccess={handleCloseStoryCreator}
            pushToast={pushToast || (() => {})}
            isClosing={isStoryCreatorClosing}
          />
        </Suspense>
      )}

      {viewingStoryGroup && (
        <Suspense fallback={null}>
          <StoryViewerOverlay
            initialGroup={viewingStoryGroup}
            allGroups={allStoryGroups}
            onClose={handleCloseStoryViewer}
            isClosing={isStoryViewerClosing}
            pushToast={pushToast}
            onStoryDeleted={(deletedStoryId) => {
              setAllStoryGroups((prev) =>
                prev
                  .map((g) => ({
                    ...g,
                    items: g.items.filter((it) => it.id !== deletedStoryId),
                  }))
                  .filter((g) => g.items.length > 0),
              )
            }}
          />
        </Suspense>
      )}
    </section>
  )
}
