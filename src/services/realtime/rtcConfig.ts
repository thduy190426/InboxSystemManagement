import i18n from '../../i18n'
import { apiFetch } from '../api/apiClient'

const defaultIceServers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]

function parseIceServers(value: string | undefined): RTCIceServer[] {
  if (!value) {
    return defaultIceServers
  }

  try {
    const parsed = JSON.parse(value) as unknown

    if (!Array.isArray(parsed)) {
      throw new Error(i18n.t('api.genericError', { defaultValue: 'Cấu trúc VITE_RTC_ICE_SERVERS không hợp lệ, phải là một mảng!' }))
    }

    const iceServers = parsed.filter((server): server is RTCIceServer => {
      if (!server || typeof server !== 'object') {
        return false
      }

      const candidate = server as RTCIceServer
      return Boolean(candidate.urls)
    })

    return iceServers.length ? iceServers : defaultIceServers
  } catch (error) {
    console.warn(i18n.t('api.genericError', { defaultValue: 'VITE_RTC_ICE_SERVERS không hợp lệ, mặc định sử dụng STUN server:' }), error)
    return defaultIceServers
  }
}

export const rtcPeerConfig: RTCConfiguration = {
  iceServers: parseIceServers(import.meta.env.VITE_RTC_ICE_SERVERS),
}

let cachedIceConfig: RTCConfiguration | null = null
let cachedIceExpiresAt = 0

export async function loadRtcPeerConfig(): Promise<RTCConfiguration> {
  if (import.meta.env.VITE_RTC_ICE_SERVERS) {
    return rtcPeerConfig
  }

  const now = Date.now()
  if (cachedIceConfig && cachedIceExpiresAt > now) {
    return cachedIceConfig
  }

  try {
    const response = await apiFetch('/conversations/calls/ice-servers')
    if (response.ok) {
      const data = (await response.json()) as { iceServers?: RTCIceServer[] }
      if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        cachedIceConfig = { iceServers: data.iceServers }
        cachedIceExpiresAt = now + 5 * 60_000
        return cachedIceConfig
      }
    }
  } catch {
    // fallback to STUN config
  }

  return rtcPeerConfig
}
