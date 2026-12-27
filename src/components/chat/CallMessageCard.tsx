import { Phone, PhoneMissed, PhoneOff, RotateCcw, Video, VideoOff } from 'lucide-react'
import type { TFunction } from 'i18next'
import type { Message } from '../../types'
import { formatLocalizedCallDuration, parseCallSummaryText } from '../../utils/callFormatters'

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
  let subtitle = ''

  if (isMissed) {
    title = t('missedCall', { type: typeLabel })
  } else if (isDeclined) {
    title = t('declinedCallTitle', {
      type: typeLabel,
      defaultValue: isEnglish ? `Declined ${typeLabel} call` : `Cuộc gọi ${typeLabel} bị từ chối`,
    })
  } else if (isCanceled) {
    title = t('canceledCall', { type: typeLabel })
  } else if (parsed.status === 'ended') {
    title = isVideo
      ? t('videoCallEnded', {
          defaultValue: isEnglish ? 'Video Call Ended' : 'Cuộc gọi video đã kết thúc',
        })
      : t('voiceCallEnded', {
          defaultValue: isEnglish ? 'Voice Call Ended' : 'Cuộc gọi thoại đã kết thúc',
        })
    if (parsed.durationRaw) {
      subtitle = formatLocalizedCallDuration(parsed.durationRaw, isEnglish)
    }
  } else if (parsed.status === 'ongoing') {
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
      <div className="call-card-header">
        <div className={`call-icon ${isFailed ? 'is-danger' : ''}`}>
          {isVideo ? (
            isFailed ? (
              <VideoOff size={18} />
            ) : (
              <Video size={18} />
            )
          ) : isMissed ? (
            <PhoneMissed size={18} />
          ) : isDeclined || isCanceled ? (
            <PhoneOff size={18} />
          ) : (
            <Phone size={18} />
          )}
        </div>
        <div className="call-info">
          <strong>{title}</strong>
          {subtitle ? <small>{subtitle}</small> : null}
        </div>
      </div>
      <button
        className="call-action-btn"
        disabled={!canCallback}
        onClick={() => onStartCall(isVideo ? 'video' : 'audio')}
        type="button"
      >
        <RotateCcw size={14} aria-hidden="true" />
        <span>{t('callAgain')}</span>
      </button>
    </div>
  )
}
