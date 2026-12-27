import { useState } from 'react'
import { ChevronDown, ChevronUp, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from 'lucide-react'
import type { CallHistoryItem, CallType } from '../../../types'
import { formatLocalizedCallDuration } from '../../../utils/callFormatters'

const MAX_RECENT_CALL_HISTORY = 3

type DetailCallHistorySectionProps = {
  callHistory: CallHistoryItem[]
  isEnglishLocale: boolean
  canCallInDetail: boolean
  onStartCall?: (type: CallType) => void
  onOpenAllCalls?: () => void
  t: any
}

export function DetailCallHistorySection({
  callHistory,
  isEnglishLocale,
  canCallInDetail,
  onStartCall,
  onOpenAllCalls,
  t,
}: DetailCallHistorySectionProps) {
  const [showAll, setShowAll] = useState(false)
  const hasMore = callHistory.length > MAX_RECENT_CALL_HISTORY
  const visibleCallHistory = showAll ? callHistory : callHistory.slice(0, MAX_RECENT_CALL_HISTORY)

  return (
    <section className="detail-section detail-call-history-section">
      <div className="detail-section-title">
        <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Phone size={16} /> {t('callHistoryTitle', { defaultValue: 'Lịch sử cuộc gọi' })}
        </h3>
        <span>{callHistory.length}</span>
      </div>
      <div className="detail-call-history-list">
        {visibleCallHistory.map((item) => {
          const isVideo = item.type === 'video'
          const isMissedOrFailed = item.isMissed || item.status === 'declined' || item.status === 'cancelled'
          const endedLabel = isVideo
            ? t('chat:videoCallEnded', {
                defaultValue: isEnglishLocale ? 'Video Call Ended' : 'Cuộc gọi video đã kết thúc',
              })
            : t('chat:voiceCallEnded', {
                defaultValue: isEnglishLocale ? 'Voice Call Ended' : 'Cuộc gọi thoại đã kết thúc',
              })
          const statusText =
            item.isMissed
              ? t('missedCallShort', { defaultValue: 'Cuộc gọi nhỡ' })
              : item.status === 'declined'
                ? t('inboxDeclined', { defaultValue: 'Đã từ chối!' })
                : item.status === 'cancelled'
                  ? t('inboxCanceled', { defaultValue: 'Đã hủy!' })
                  : item.durationSeconds > 0
                    ? `${endedLabel} · ${formatLocalizedCallDuration(item.durationLabel, isEnglishLocale)}`
                    : endedLabel

          return (
            <div className={`detail-call-history-row ${isMissedOrFailed ? 'is-missed' : ''}`} key={item.id}>
              <span className={`detail-call-history-icon ${isMissedOrFailed ? 'is-danger' : ''}`}>
                {isMissedOrFailed ? (
                  <PhoneMissed size={15} />
                ) : item.direction === 'outgoing' ? (
                  <PhoneOutgoing size={15} />
                ) : (
                  <PhoneIncoming size={15} />
                )}
              </span>
              <div className="detail-call-history-meta">
                <strong>
                  {isVideo ? t('callVideoBtn') : t('callAudioBtn')} · {item.caller.fullName}
                </strong>
                <small>
                  {statusText} · {item.time}
                </small>
              </div>
              {onStartCall ? (
                <button
                  type="button"
                  className="detail-call-redial-btn"
                  disabled={!canCallInDetail}
                  onClick={() => onStartCall(item.type)}
                  title={t('callAgain')}
                >
                  {isVideo ? <Video size={14} /> : <Phone size={14} />}
                </button>
              ) : null}
            </div>
          )
        })}
        {hasMore ? (
          <button
            type="button"
            className="detail-call-history-toggle"
            onClick={() => setShowAll((prev) => !prev)}
          >
            {showAll ? (
              <>
                <ChevronUp size={14} aria-hidden="true" />
                <span>{t('collapseCallHistory', { defaultValue: 'Thu gọn' })}</span>
              </>
            ) : (
              <>
                <ChevronDown size={14} aria-hidden="true" />
                <span>
                  {t('expandCallHistory', {
                    count: callHistory.length - MAX_RECENT_CALL_HISTORY,
                    defaultValue: `Xem thêm ${callHistory.length - MAX_RECENT_CALL_HISTORY} cuộc gọi`,
                  })}
                </span>
              </>
            )}
          </button>
        ) : null}
        {onOpenAllCalls && callHistory.length > 0 ? (
          <button
            type="button"
            className="detail-call-history-toggle"
            onClick={onOpenAllCalls}
          >
            <Phone size={13} aria-hidden="true" />
            <span>{t('viewAllCallsPage', { defaultValue: 'Xem tất cả cuộc gọi' })}</span>
          </button>
        ) : null}
        {callHistory.length === 0 ? (
          <div className="detail-empty-state">
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
              <Phone size={22} strokeWidth={1.5} style={{ opacity: 0.45 }} />
              <span>{t('noCallHistory', { defaultValue: 'Chưa có cuộc gọi nào' })}</span>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  )
}
