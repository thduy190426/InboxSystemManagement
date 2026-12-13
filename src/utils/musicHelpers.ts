import type { MusicProviderSource } from '../types'

export type MusicCategoryId = 'trending' | 'vpop' | 'usuk' | 'lofi' | 'edm' | 'acoustic'

export type MusicSearchTrack = {
  id: string
  title: string
  artist: string
  album?: string
  previewUrl: string
  url: string
  artworkUrl?: string | null
  durationSeconds?: number | null
  previewDurationSeconds?: number | null
  source: MusicProviderSource
}

export const MUSIC_CATEGORIES: { id: MusicCategoryId; labelKey: string; defaultLabel: string }[] = [
  { id: 'trending', labelKey: 'musicCatTrending', defaultLabel: 'Thịnh hành' },
  { id: 'vpop', labelKey: 'musicCatVpop', defaultLabel: 'V-Pop' },
  { id: 'usuk', labelKey: 'musicCatUsuk', defaultLabel: 'US-UK' },
  { id: 'lofi', labelKey: 'musicCatLofi', defaultLabel: 'Lo-Fi' },
  { id: 'edm', labelKey: 'musicCatEdm', defaultLabel: 'EDM' },
  { id: 'acoustic', labelKey: 'musicCatAcoustic', defaultLabel: 'Acoustic' },
]

export function formatMusicDuration(seconds?: number | null): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return ''
  }
  const total = Math.max(0, Math.round(seconds))
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${secs < 10 ? `0${secs}` : secs}`
}
