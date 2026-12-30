import { useEffect, useRef, useState } from 'react'
import type { TFunction } from 'i18next'
import { ExternalLink, Loader2, LocateFixed, MapPin, PlusCircle, Search, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { timelineApi } from '../../services/api/timelineApi'
import type { PostLocation } from '../../types/timeline'
import { isValidLocationSample } from '../../utils/geolocation'
import { buildSafePostLocationUrl, normalizeLocationDraft } from '../../utils/postTagsAndLocation'

type PostLocationPickerPanelProps = {
  location: PostLocation | null
  onChange: (next: PostLocation | null) => void
  disabled?: boolean
  onClose: () => void
  t: TFunction<'profile'>
}

export function PostLocationPickerPanel({
  location,
  onChange,
  disabled = false,
  onClose,
  t,
}: PostLocationPickerPanelProps) {
  const { i18n } = useTranslation('profile')
  const lang = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en') ? 'en' : 'vi'

  const [query, setQuery] = useState('')
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [places, setPlaces] = useState<PostLocation[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isLocating, setIsLocating] = useState(false)
  const [source, setSource] = useState<'nominatim' | 'coordinates' | 'unavailable' | 'empty'>('empty')
  const [geoError, setGeoError] = useState<string | null>(null)
  const isMountedRef = useRef(true)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useEffect(() => {
    const trimmed = query.trim()
    if (!trimmed && !coords) {
      setPlaces([])
      setSource('empty')
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setIsLoading(true)
      timelineApi
        .searchPlaces({
          q: trimmed || undefined,
          lat: coords?.lat ?? null,
          lng: coords?.lng ?? null,
          lang,
          signal: controller.signal,
        })
        .then((res) => {
          if (controller.signal.aborted) return
          setPlaces(Array.isArray(res.places) ? res.places : [])
          setSource(res.source || 'empty')
        })
        .catch(() => {
          if (controller.signal.aborted) return
          setPlaces([])
          setSource('unavailable')
        })
        .finally(() => {
          if (!controller.signal.aborted) setIsLoading(false)
        })
    }, trimmed ? 320 : 0)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, coords, lang])

  function handleUseCurrentLocation() {
    if (disabled || isLocating) return
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setGeoError(
        t('locationInsecureContext', {
          defaultValue: 'Trình duyệt yêu cầu kết nối HTTPS hoặc localhost để lấy vị trí. Bạn vẫn có thể tìm địa điểm theo tên.',
        }),
      )
      return
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoError(t('locationNotSupported', { defaultValue: 'Thiết bị của bạn không hỗ trợ định vị vị trí.' }))
      return
    }
    setIsLocating(true)
    setGeoError(null)

    const acceptPosition = (position: GeolocationPosition) => {
      if (!isMountedRef.current) return
      const sample = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        timestamp: position.timestamp || Date.now(),
      }
      if (!isValidLocationSample(sample)) {
        setGeoError(
          t('locationInvalidSample', {
            defaultValue: 'Không thể lấy tọa độ chính xác. Vui lòng tự tìm theo tên.',
          }),
        )
        setIsLocating(false)
        return
      }
      setCoords({ lat: sample.latitude, lng: sample.longitude })
      setQuery('')
      setIsLocating(false)
    }

    const reportGeoFailure = async (error: GeolocationPositionError) => {
      if (!isMountedRef.current) return
      if (error.code === 1) {
        let permissionState: PermissionState | null = null
        try {
          if (navigator.permissions?.query) {
            const status = await navigator.permissions.query({ name: 'geolocation' })
            permissionState = status.state
          }
        } catch {
          permissionState = null
        }
        if (!isMountedRef.current) return
        if (permissionState === 'granted') {
          setGeoError(
            t('locationOsPermissionBlocked', {
              defaultValue: 'Trình duyệt đã được cấp quyền nhưng hệ điều hành (Windows/macOS) hoặc mạng đang chặn dịch vụ vị trí. Hãy bật Vị trí trong Cài đặt hệ thống hoặc tìm theo tên.',
            }),
          )
        } else {
          setGeoError(
            t('locationPermissionDenied', {
              defaultValue: 'Không thể truy cập vị trí. Hãy cấp quyền hoặc tìm địa điểm theo tên.',
            }),
          )
        }
      } else if (error.code === 3) {
        setGeoError(
          t('locationTimeout', {
            defaultValue: 'Hết thời gian lấy vị trí. Hãy thử lại hoặc tìm địa điểm theo tên.',
          }),
        )
      } else {
        setGeoError(
          t('locationUnavailable', {
            defaultValue: 'Thiết bị chưa xác định được vị trí (GPS/Wi-Fi). Hãy kiểm tra Dịch vụ vị trí trên hệ điều hành hoặc tìm theo tên.',
          }),
        )
      }
      setIsLocating(false)
    }

    // Try high accuracy first, then retry network/low accuracy on POSITION_UNAVAILABLE or TIMEOUT.
    navigator.geolocation.getCurrentPosition(
      acceptPosition,
      (error) => {
        if (!isMountedRef.current) return
        if (error.code === 2 || error.code === 3) {
          navigator.geolocation.getCurrentPosition(
            acceptPosition,
            (fallbackError) => {
              void reportGeoFailure(fallbackError)
            },
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
          )
          return
        }
        void reportGeoFailure(error)
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
    )
  }

  function handleSelectPlace(place: PostLocation) {
    const normalized = normalizeLocationDraft(place)
    if (!normalized) return
    onChange(normalized)
  }

  function handleUseCustomPlace() {
    const normalized = normalizeLocationDraft({ name: query.trim() })
    if (!normalized) return
    onChange(normalized)
  }

  const trimmedQuery = query.trim()
  const selectedUrl = buildSafePostLocationUrl(location)

  return (
    <div className="post-composer-subpanel post-location-picker-panel">
      <div className="post-composer-subpanel__header">
        <span>{t('locationPanelTitle', { defaultValue: 'Check-in địa điểm' })}</span>
        <button
          aria-label={t('close', { defaultValue: 'Đóng' })}
          className="post-composer-subpanel__close"
          onClick={onClose}
          type="button"
        >
          <X size={15} />
        </button>
      </div>

      {location && (
        <div className="post-location-selected-card">
          <span className="post-location-selected-card__icon" aria-hidden="true">
            <MapPin size={16} />
          </span>
          <div className="post-location-selected-card__copy">
            <strong>{location.name}</strong>
            {location.address ? <small>{location.address}</small> : null}
          </div>
          {selectedUrl && (
            <a
              aria-label={t('locationOpenMap', { defaultValue: 'Mở bản đồ' })}
              className="post-location-selected-card__link"
              href={selectedUrl}
              rel="noopener noreferrer"
              target="_blank"
              title={t('locationOpenMap', { defaultValue: 'Mở bản đồ' })}
            >
              <ExternalLink size={14} />
            </a>
          )}
          <button
            aria-label={t('locationRemove', { defaultValue: 'Gỡ địa điểm' })}
            className="post-tag-selected-chip__remove"
            disabled={disabled}
            onClick={() => onChange(null)}
            type="button"
          >
            <X size={12} />
          </button>
        </div>
      )}

      <div className="post-location-controls">
        <div className="post-composer-feeling-search">
          <Search size={14} />
          <input
            aria-label={t('locationSearchPlaceholder', { defaultValue: 'Tìm địa điểm theo tên' })}
            disabled={disabled}
            onChange={(e) => {
              setQuery(e.target.value)
              setGeoError(null)
            }}
            placeholder={t('locationSearchPlaceholder', { defaultValue: 'Tìm địa điểm theo tên' })}
            type="search"
            value={query}
          />
          {query && (
            <button
              aria-label={t('close', { defaultValue: 'Xóa' })}
              className="post-subpanel-clear-btn"
              onClick={() => setQuery('')}
              type="button"
            >
              <X size={13} />
            </button>
          )}
        </div>
        <button
          className="post-composer-mini-btn post-location-gps-btn"
          disabled={disabled || isLocating}
          onClick={handleUseCurrentLocation}
          type="button"
        >
          {isLocating ? <Loader2 className="spin" size={14} /> : <LocateFixed size={14} />}
          <span>{t('locationUseCurrent', { defaultValue: 'Gợi ý theo vị trí' })}</span>
        </button>
      </div>

      {geoError && (
        <div className="post-subpanel-inline-msg is-error" role="alert">
          {geoError}
        </div>
      )}

      {isLoading ? (
        <div className="post-composer-emoji-loading">
          <Loader2 className="spin" size={16} />
          <span>{t('locationSearching', { defaultValue: 'Đang tìm địa điểm' })}</span>
        </div>
      ) : (
        <div className="post-location-results-list">
          {places.map((place, idx) => {
            const isSelected = location?.placeId
              ? location.placeId === place.placeId
              : location?.name === place.name && location?.address === place.address
            return (
              <button
                aria-pressed={isSelected}
                className={`post-location-result-row${isSelected ? ' is-selected' : ''}`}
                disabled={disabled}
                key={place.placeId || `${place.name}-${idx}`}
                onClick={() => handleSelectPlace(place)}
                type="button"
              >
                <span className="post-location-result-row__icon" aria-hidden="true">
                  <MapPin size={15} />
                </span>
                <div className="post-location-result-row__copy">
                  <strong>{place.name}</strong>
                  {place.address ? <small>{place.address}</small> : null}
                </div>
              </button>
            )
          })}

          {trimmedQuery && (
            <button
              className="post-location-result-row is-custom"
              disabled={disabled}
              onClick={handleUseCustomPlace}
              type="button"
            >
              <span className="post-location-result-row__icon" aria-hidden="true">
                <PlusCircle size={15} />
              </span>
              <div className="post-location-result-row__copy">
                <strong>
                  {t('locationUseCustom', {
                    name: trimmedQuery,
                    defaultValue: `Dùng "${trimmedQuery}"`,
                  })}
                </strong>
                <small>
                  {source === 'unavailable'
                    ? t('locationCustomOfflineHint', {
                        defaultValue: 'Không kết nối được dịch vụ bản đồ. Địa điểm sẽ hiển thị kèm liên kết tìm kiếm.',
                      })
                    : t('locationCustomHint', {
                        defaultValue: 'Tự đặt tên địa điểm check-in cho bài viết',
                      })}
                </small>
              </div>
            </button>
          )}

          {!trimmedQuery && !coords && places.length === 0 && (
            <p className="post-subpanel-inline-msg">
              {t('locationEmptyHint', {
                defaultValue: 'Nhấn "Gợi ý theo vị trí" hoặc nhập tên địa điểm để check-in.',
              })}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
