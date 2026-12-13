import { requestJson } from './apiClient'
import type { MusicCategoryId, MusicSearchTrack } from '../../utils/musicHelpers'

export {
  MUSIC_CATEGORIES,
  formatMusicDuration,
  type MusicCategoryId,
  type MusicSearchTrack,
} from '../../utils/musicHelpers'

export type MusicSearchResponse = {
  success: boolean
  query: string
  category: MusicCategoryId
  isPreset: boolean
  source: 'itunes' | 'deezer'
  cached: boolean
  tracks: MusicSearchTrack[]
}

export const musicApi = {
  searchTracks: async (params: {
    query?: string
    category?: MusicCategoryId
    limit?: number
    signal?: AbortSignal
  } = {}): Promise<MusicSearchResponse> => {
    const searchParams = new URLSearchParams()
    if (params.query && params.query.trim()) {
      searchParams.set('q', params.query.trim())
    }
    if (params.category) {
      searchParams.set('category', params.category)
    }
    if (typeof params.limit === 'number' && Number.isFinite(params.limit)) {
      searchParams.set('limit', String(params.limit))
    }
    const qs = searchParams.toString()
    return requestJson(`/music/search${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: params.signal,
    })
  },
}
