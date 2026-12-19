import { AlertTriangle, ExternalLink, Loader2, MapPin, RefreshCw, Send, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  buildGoogleMapsUrl,
  classifyLocationAccuracy,
  formatAccuracyMeters,
  formatCoordinates,
  type LocationSample,
} from '../../utils/geolocation'

export type LocationShareState = {
  status: 'idle' | 'locating' | 'preview'
  sample: LocationSample | null
  address: string | null
  isGeocoding: boolean
}

type LocationShareBarProps = {
  state: LocationShareState
  onRetry: () => void
  onCancel: () => void
  onConfirmSend: () => void
}

export function LocationShareBar({
  state,
  onRetry,
  onCancel,
  onConfirmSend,
}: LocationShareBarProps) {
  const { t } = useTranslation('panels')

  if (state.status === 'idle') {
    return null
  }

  if (state.status === 'locating') {
    const liveAcc = state.sample ? formatAccuracyMeters(state.sample.accuracy) : null
    return (
      <div className="location-share-bar is-locating" role="status" aria-live="polite">
        <div className="location-share-bar__icon is-loading" aria-hidden="true">
          <Loader2 size={16} className="spin" />
        </div>
        <div className="location-share-bar__body">
          <strong>{t('geoLocatingTitle', { defaultValue: 'Đang lấy vị trí thực từ thiết bị...' })}</strong>
          <span>
            {liveAcc
              ? t('geoLocatingRefining', {
                  accuracy: liveAcc,
                  defaultValue: `Đang tinh chỉnh độ chính xác (hiện tại ±${liveAcc})`,
                })
              : t('geoLocatingHint', {
                  defaultValue: 'Hãy giữ GPS/Wi-Fi bật để có tọa độ chính xác nhất.',
                })}
          </span>
        </div>
        <button
          type="button"
          className="location-share-bar__icon-btn"
          onClick={onCancel}
          aria-label={t('geoCancelBtn', { defaultValue: 'Hủy' })}
        >
          <X size={16} />
        </button>
      </div>
    )
  }

  const sample = state.sample
  if (!sample) return null

  const tier = classifyLocationAccuracy(sample.accuracy)
  const accuracyText = formatAccuracyMeters(sample.accuracy)
  const coordsText = formatCoordinates(sample.latitude, sample.longitude)
  const mapsUrl = buildGoogleMapsUrl(sample.latitude, sample.longitude)

  const tierLabel =
    tier === 'high'
      ? t('geoAccuracyHigh', { defaultValue: 'Rất chính xác' })
      : tier === 'medium'
        ? t('geoAccuracyMedium', { defaultValue: 'Khá chính xác' })
        : t('geoAccuracyLow', { defaultValue: 'Sai số cao' })

  return (
    <div className={`location-share-bar is-preview is-${tier}`} role="region" aria-label={t('geoPreviewAria', { defaultValue: 'Xem trước vị trí hiện tại' })}>
      <div className="location-share-bar__top">
        <div className={`location-share-bar__icon is-${tier}`} aria-hidden="true">
          {tier === 'low' ? <AlertTriangle size={16} /> : <MapPin size={16} />}
        </div>
        <div className="location-share-bar__body">
          <div className="location-share-bar__title-row">
            <strong>{t('geoPreviewTitle', { defaultValue: 'Vị trí thực của thiết bị' })}</strong>
            <span className={`location-accuracy-pill is-${tier}`}>
              {tierLabel} · ±{accuracyText}
            </span>
          </div>
          <div className="location-share-bar__coords">
            <span>{coordsText}</span>
            {mapsUrl ? (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="location-share-bar__map-link"
              >
                <span>{t('geoOpenMapCheck', { defaultValue: 'Kiểm tra bản đồ' })}</span>
                <ExternalLink size={12} aria-hidden="true" />
              </a>
            ) : null}
          </div>
          {state.isGeocoding ? (
            <small className="location-share-bar__address is-loading">
              {t('geoResolvingAddress', { defaultValue: 'Đang tra cứu địa chỉ tham khảo...' })}
            </small>
          ) : state.address ? (
            <small className="location-share-bar__address">{state.address}</small>
          ) : null}
          {tier === 'low' ? (
            <small className="location-share-bar__warning">
              {t('geoLowAccuracyWarning', {
                accuracy: accuracyText,
                defaultValue: `Độ chính xác đang thấp (±${accuracyText}). Hãy kiểm tra trên bản đồ hoặc thử lấy lại khi bật Wi-Fi/GPS.`,
              })}
            </small>
          ) : null}
        </div>
        <button
          type="button"
          className="location-share-bar__icon-btn"
          onClick={onCancel}
          aria-label={t('geoCancelBtn', { defaultValue: 'Hủy' })}
        >
          <X size={16} />
        </button>
      </div>

      <div className="location-share-bar__actions">
        <button
          type="button"
          className="location-share-bar__btn is-secondary"
          onClick={onRetry}
        >
          <RefreshCw size={14} aria-hidden="true" />
          <span>{t('geoRefreshBtn', { defaultValue: 'Lấy lại' })}</span>
        </button>
        <button
          type="button"
          className="location-share-bar__btn is-primary"
          onClick={onConfirmSend}
        >
          <Send size={14} aria-hidden="true" />
          <span>{t('geoSendBtn', { defaultValue: 'Gửi vị trí' })}</span>
        </button>
      </div>
    </div>
  )
}
