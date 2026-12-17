import { Phone, PhoneMissed, PhoneOff, RotateCcw, Video } from 'lucide-react'
import type { TFunction } from 'i18next'
import type { Message } from '../../types'
import { formatLocalizedCallDuration, parseCallSummaryText } from '../../utils/callFormatters'
import { formatMessageTime } from '../../utils/messageDateFormatters'

interface CallMessageCardProps {
  message: Message
  t: TFunction
  isEnglish: boolean
  canCallback: boolean
  onStartCall: (type: 'audio' | 'video') => void
}

export function CallMessageCard({
  message,
  t,
  isEnglish,
  canCallback,
  onStartCall,
}: CallMessageCardProps) {
  const parsed = parseCallSummaryText(message.text)
  if (!parsed) return null

  const isVideo = parsed.isVideo
  const typeLabel = isVideo ? t('callTypeVideo') : t('callTypeVoice')
  const isMissed = parsed.status === 'missed'
  const isCanceled = parsed.status === 'canceled'
  const isDeclined = parsed.status === 'declined'

  let title = t('callTitle')
  let subtitle = formatMessageTime(message, t as never, isEnglish ? 'en-US' : 'vi-VN')

  if (isMissed) {
    title = t('missedCall', { type: typeLabel })
  } else if (isDeclined) {
    title = t('declinedCallTitle', {
      type: typeLabel,
      defaultValue: isEnglish ? `Declined ${typeLabel} call` : `Cuộc gọi ${typeLabel} bị từ chối`,
    })
  } else if (isCanceled) {
    title = t('canceledCall', { type: typeLabel })
  } else if (parsed.status === 'ongoing' || parsed.status === 'ended') {
    title = t('callDurationTitle', { type: typeLabel })
    if (parsed.durationRaw) {
      subtitle = formatLocalizedCallDuration(parsed.durationRaw, isEnglish)
    }
  }

  const isFailed = isMissed || isCanceled || isDeclined

  return (
    <div
      className={`message-call-card ${isMissed ? 'is-missed' : ''} ${isCanceled ? 'is-canceled' : ''} ${isDeclined ? 'is-declined' : ''} ${isFailed ? 'is-failed' : ''}`}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <div className={`call-icon ${isFailed ? 'is-danger' : ''}`}>
          {isMissed ? (
            <PhoneMissed size={20} />
          ) : isDeclined ? (
            <PhoneOff size={20} />
          ) : isCanceled ? (
            <Phone size={20} />
          ) : isVideo ? (
            <Video size={20} />
          ) : (
            <Phone size={20} />
          )}
        </div>
        <div className="call-info">
          <strong>{title}</strong>
          <small>{subtitle}</small>
        </div>
      </div>
      <button
        className="call-action-btn"
        disabled={!canCallback}
        onClick={() => onStartCall(isVideo ? 'video' : 'audio')}
        type="button"
      >
        <RotateCcw size={15} aria-hidden="true" />
        <span>{t('callAgain')}</span>
      </button>
    </div>
  )
}
