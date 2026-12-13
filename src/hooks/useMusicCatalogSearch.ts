import { useCallback, useEffect, useRef, useState } from 'react'
import {
  musicApi,
  type MusicCategoryId,
  type MusicSearchTrack,
} from '../services/api/musicApi'

interface UseMusicCatalogSearchOptions {
  enabled: boolean
  initialCategory?: MusicCategoryId
  limit?: number
  debounceMs?: number
}

export function useMusicCatalogSearch({
  enabled,
  initialCategory = 'trending',
  limit = 18,
  debounceMs = 340,
}: UseMusicCatalogSearchOptions) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<MusicCategoryId>(initialCategory)
  const [tracks, setTracks] = useState<MusicSearchTrack[]>([])
  const [source, setSource] = useState<'itunes' | 'deezer' | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null)
  const [audioError, setAudioError] = useState<string | null>(null)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const requestSeqRef = useRef(0)

  const stopPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.onended = null
      audioRef.current.onerror = null
    }
    setPlayingTrackId(null)
  }, [])

  const togglePreview = useCallback(
    (trackId: string, previewUrl: string | undefined | null, fallbackErrorMsg: string) => {
      setAudioError(null)
      if (!previewUrl) {
        setAudioError(fallbackErrorMsg)
        return
      }

      if (playingTrackId === trackId) {
        stopPreview()
        return
      }

      if (!audioRef.current) {
        audioRef.current = new Audio()
      }

      const audio = audioRef.current
      audio.pause()
      audio.onended = () => {
        setPlayingTrackId(null)
      }
      audio.onerror = () => {
        setPlayingTrackId(null)
        setAudioError(fallbackErrorMsg)
      }
      audio.src = previewUrl
      audio.currentTime = 0

      audio
        .play()
        .then(() => {
          setPlayingTrackId(trackId)
        })
        .catch(() => {
          setPlayingTrackId(null)
          setAudioError(fallbackErrorMsg)
        })
    },
    [playingTrackId, stopPreview],
  )

  const reload = useCallback(() => {
    setReloadTick((prev) => prev + 1)
  }, [])

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort()
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.onended = null
        audioRef.current.onerror = null
        audioRef.current.src = ''
      }
    }
  }, [])

  useEffect(() => {
    if (!enabled) {
      stopPreview()
      return
    }

    const trimmedQuery = query.trim()
    const delay = trimmedQuery ? debounceMs : 0
    const timer = window.setTimeout(async () => {
      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller
      const seq = ++requestSeqRef.current

      setIsLoading(true)
      setError(null)

      try {
        const res = await musicApi.searchTracks({
          query: trimmedQuery,
          category,
          limit,
          signal: controller.signal,
        })
        if (controller.signal.aborted || seq !== requestSeqRef.current) return
        setTracks(Array.isArray(res.tracks) ? res.tracks : [])
        setSource(res.source || null)
      } catch (err: any) {
        if (err?.name === 'AbortError' || controller.signal.aborted) return
        if (seq !== requestSeqRef.current) return
        setError(err?.message || 'MUSIC_LOAD_FAILED')
      } finally {
        if (!controller.signal.aborted && seq === requestSeqRef.current) {
          setIsLoading(false)
        }
      }
    }, delay)

    return () => {
      window.clearTimeout(timer)
    }
  }, [enabled, query, category, limit, debounceMs, reloadTick, stopPreview])

  return {
    query,
    setQuery,
    category,
    setCategory,
    tracks,
    source,
    isLoading,
    error,
    reload,
    playingTrackId,
    audioError,
    setAudioError,
    togglePreview,
    stopPreview,
  }
}
