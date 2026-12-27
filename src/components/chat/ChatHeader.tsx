import { Check, Info, Lock, Menu, Phone, PictureInPicture2, Video, WifiOff, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MessageSearchType } from '../../services/api/chatApi'
import type { CallSession, Conversation, ConversationMember } from '../../types'
import { formatConversationActivityStatus } from '../../utils/presenceFormatters'
import { MessageSearchUi } from '../panels/MessageSearchUi'
import { AvatarFallback } from '../ui/AvatarFallback'
import { VerifiedBadge } from '../ui/VerifiedBadge'

export type ChatHeaderProps = {
  activeConversation: Conversation
  isGroup: boolean
  groupMembers: ConversationMember[]
  totalMembersCount?: number
  onlineMembersCount: number
  isDetailOpen?: boolean
  canInitiateCall: boolean
  socketStatus: 'connected' | 'reconnecting' | 'disconnected'
  isBrowserOffline: boolean
  activeConversationCall?: CallSession | null
  hasActiveCall: boolean
  onOpenConversationList: () => void
  onOpenContactProfile: () => void
  onToggleDetails: () => void
  onStartCall: (type: 'audio' | 'video') => void
  onJoinActiveCall?: () => void
  onOpenChatBubble?: (conversationId: string) => void
  onAcceptMessageRequest?: (conversationId: string) => Promise<void> | void
  onDeclineMessageRequest?: (conversationId: string) => Promise<void> | void
  messageSearch: string
  setMessageSearch: (s: string) => void
  isSearchFilterOpen: boolean
  setIsSearchFilterOpen: (fn: (current: boolean) => boolean) => void
  searchDateFrom: string
  setSearchDateFrom: (s: string) => void
  searchDateTo: string
  setSearchDateTo: (s: string) => void
  searchSenderId: string
  setSearchSenderId: (s: string) => void
  searchType: MessageSearchType
  setSearchType: (s: MessageSearchType) => void
  hasSearchFilters: boolean
  isSearchingMessages: boolean
  hasPendingSearch?: boolean
  hasCompletedSearch?: boolean
  runAdvancedSearch: () => Promise<void>
  searchMatchesLength: number
  searchTotalCount?: number
  activeSearchIndex: number
  moveSearchResult: (direction: 'next' | 'previous') => Promise<void>
  onClearSearch: () => void
}

export function ChatHeader({
  activeConversation,
  isGroup,
  groupMembers,
  totalMembersCount,
  onlineMembersCount,
  isDetailOpen,
  canInitiateCall,
  socketStatus,
  isBrowserOffline,
  activeConversationCall,
  hasActiveCall,
  onOpenConversationList,
  onOpenContactProfile,
  onToggleDetails,
  onStartCall,
  onJoinActiveCall,
  onOpenChatBubble,
  onAcceptMessageRequest,
  onDeclineMessageRequest,
  messageSearch,
  setMessageSearch,
  isSearchFilterOpen,
  setIsSearchFilterOpen,
  searchDateFrom,
  setSearchDateFrom,
  searchDateTo,
  setSearchDateTo,
  searchSenderId,
  setSearchSenderId,
  searchType,
  setSearchType,
  hasSearchFilters,
  isSearchingMessages,
  hasPendingSearch,
  hasCompletedSearch,
  runAdvancedSearch,
  searchMatchesLength,
  searchTotalCount,
  activeSearchIndex,
  moveSearchResult,
  onClearSearch,
}: ChatHeaderProps) {
  const { t } = useTranslation('panels')

  return (
    <>
      <header className="chat-header">
        <div className="chat-header-inner">
        <div key={activeConversation.id} className="chat-identity ui-chat-switch-enter">
          <button
            aria-label={t('openListTitle')}
            className="mobile-menu icon-button"
            onClick={onOpenConversationList}
            title={t('openListTitle')}
            type="button"
          >
            <Menu size={20} />
          </button>
          <button
            className="chat-profile-trigger"
            onClick={isGroup ? onToggleDetails : onOpenContactProfile}
            title={isGroup ? t('chatInfoBtn') : t('viewProfileTitle')}
            type="button"
          >
            <span className="avatar-wrap compact">
              <AvatarFallback name={activeConversation.name} src={activeConversation.avatar} />
              {!isGroup && !activeConversation.restricted ? (
                <span className={`presence-dot ${activeConversation.presence}`} />
              ) : null}
            </span>
            <span className="chat-profile-copy">
              <h2 className="chat-profile-title-row">
                {activeConversation.type === 'secret' ? (
                  <Lock
                    size={15}
                    className="chat-secret-badge-icon"
                    aria-label={t('secretChatBadge', { defaultValue: 'Hội thoại bí mật' })}
                  />
                ) : null}
                <span>{activeConversation.name}</span>
                {!isGroup ? (
                  <VerifiedBadge
                    verified={activeConversation.isVerifiedBadge}
                    role={activeConversation.userRole}
                    size="sm"
                  />
                ) : null}
              </h2>
              {isGroup ? (
                <p>
                  {onlineMembersCount > 0
                    ? t('groupMembersSubtitle', {
                        total: totalMembersCount ?? groupMembers.length,
                        online: onlineMembersCount,
                      })
                    : t('membersCount', { count: totalMembersCount ?? groupMembers.length })}
                </p>
              ) : activeConversation.type === 'secret' ? (
                <p className="chat-secret-subtitle">
                  {t('secretChatSubtitle', { defaultValue: 'Mã hóa đầu cuối (E2EE)' })}
                </p>
              ) : (() => {
                const activityStatus = formatConversationActivityStatus(activeConversation, t)
                return activityStatus ? <p>{activityStatus}</p> : null
              })()}
            </span>
          </button>
        </div>

        <MessageSearchUi
          messageSearch={messageSearch}
          setMessageSearch={setMessageSearch}
          isSearchFilterOpen={isSearchFilterOpen}
          setIsSearchFilterOpen={setIsSearchFilterOpen}
          searchDateFrom={searchDateFrom}
          setSearchDateFrom={setSearchDateFrom}
          searchDateTo={searchDateTo}
          setSearchDateTo={setSearchDateTo}
          searchSenderId={searchSenderId}
          setSearchSenderId={setSearchSenderId}
          searchType={searchType}
          setSearchType={setSearchType}
          members={groupMembers}
          hasSearchFilters={hasSearchFilters}
          isSearchingMessages={isSearchingMessages}
          hasPendingSearch={hasPendingSearch}
          hasCompletedSearch={hasCompletedSearch}
          runAdvancedSearch={runAdvancedSearch}
          searchMatchesLength={searchMatchesLength}
          searchTotalCount={searchTotalCount}
          activeSearchIndex={activeSearchIndex}
          moveSearchResult={moveSearchResult}
          clearSearch={onClearSearch}
        />

        <div className="header-actions" data-tour="chat-header-actions">
          <button
            aria-label={t('callVideoBtn')}
            className="icon-button"
            disabled={!canInitiateCall}
            onClick={() => onStartCall('video')}
            title={t('callVideoBtn')}
            type="button"
          >
            <Video size={20} />
          </button>
          {activeConversation.type !== 'group' && (
            <button
              aria-label={t('callAudioBtn')}
              className="icon-button"
              disabled={!canInitiateCall}
              onClick={() => onStartCall('audio')}
              title={t('callAudioBtn')}
              type="button"
            >
              <Phone size={20} />
            </button>
          )}

          {onOpenChatBubble ? (
            <button
              aria-label={t('minimizeToBubbleBtn', { defaultValue: 'Mở dạng bong bóng chat' })}
              className="icon-button"
              onClick={() => onOpenChatBubble(activeConversation.id)}
              title={t('minimizeToBubbleBtn', { defaultValue: 'Mở dạng bong bóng chat' })}
              type="button"
            >
              <PictureInPicture2 size={19} />
            </button>
          ) : null}

          <button
            aria-label={t('chatInfoBtn')}
            className={isDetailOpen ? 'icon-button is-active' : 'icon-button'}
            onClick={onToggleDetails}
            title={t('chatInfoBtn')}
            type="button"
          >
            <Info size={20} />
          </button>
        </div>
        </div>
      </header>

      {socketStatus !== 'connected' || isBrowserOffline ? (
        <div className="chat-connection-banner" role="status" aria-live="polite">
          <WifiOff size={15} />
          <span>
            {socketStatus === 'reconnecting' && !isBrowserOffline
              ? t('socketReconnecting', { defaultValue: 'Đang kết nối lại máy chủ tin nhắn...' })
              : t('socketDisconnected', { defaultValue: 'Mất kết nối thời gian thực. Tin nhắn sẽ tự đồng bộ khi có mạng.' })}
          </span>
        </div>
      ) : null}

      {activeConversationCall && !hasActiveCall && activeConversation.type === 'group' && !activeConversation.restricted ? (
        <div className="chat-active-call-banner" role="region">
          <div className="chat-active-call-info">
            {activeConversationCall.type === 'video' ? <Video size={16} /> : <Phone size={16} />}
            <span className="chat-active-call-label">
              {t('ongoingGroupCallBanner', {
                count: activeConversationCall.activeParticipants?.length || 1,
                defaultValue: `Cuộc gọi nhóm đang diễn ra (${activeConversationCall.activeParticipants?.length || 1} người)`,
              })}
            </span>
          </div>
          <button
            type="button"
            className="chat-active-call-join-btn"
            onClick={() => onJoinActiveCall?.()}
          >
            {t('joinCallBtn', { defaultValue: 'Tham gia' })}
          </button>
        </div>
      ) : null}

      {activeConversation.messageRequestStatus === 'pending' ? (
        <div className="chat-request-banner" role="region">
          <div className="chat-request-banner-copy">
            <strong>{t('messageRequestTitle', { defaultValue: 'Tin nhắn chờ từ người lạ' })}</strong>
            <span>{t('messageRequestDesc', { defaultValue: 'Bạn có muốn chấp nhận cuộc trò chuyện này? Người gửi sẽ không biết bạn đã xem cho đến khi bạn chấp nhận.' })}</span>
          </div>
          <div className="chat-request-banner-actions">
            <button
              type="button"
              className="chat-request-accept-btn"
              onClick={() => onAcceptMessageRequest?.(activeConversation.id)}
            >
              <Check size={15} />
              <span>{t('acceptRequestBtn', { defaultValue: 'Chấp nhận' })}</span>
            </button>
            <button
              type="button"
              className="chat-request-decline-btn"
              onClick={() => onDeclineMessageRequest?.(activeConversation.id)}
            >
              <X size={15} />
              <span>{t('declineRequestBtn', { defaultValue: 'Từ chối' })}</span>
            </button>
          </div>
        </div>
      ) : null}
    </>
  )
}
