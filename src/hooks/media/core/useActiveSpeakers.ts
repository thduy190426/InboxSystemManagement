import { useEffect, useRef, useState, type MutableRefObject } from 'react'

type AudioWindow = Window & {
  AudioContext?: typeof AudioContext
  webkitAudioContext?: typeof AudioContext
}

export type ActiveSpeakerRemotePeer = {
  userId: number
  stream: MediaStream
  isAudioMuted?: boolean
}

type AnalyserEntry = {
  trackId: string
  source: MediaStreamAudioSourceNode
  analyser: AnalyserNode
  buffer: Uint8Array<ArrayBuffer>
}

const POLL_INTERVAL_MS = 100
const SPEAK_ON_THRESHOLD = 0.022
const SPEAK_OFF_THRESHOLD = 0.015
const SPEAK_HOLD_MS = 380

export function computeAudioRms(samples: Uint8Array): number {
  if (samples.length === 0) return 0
  let sumSquares = 0
  for (let i = 0; i < samples.length; i += 1) {
    const normalized = (samples[i] - 128) / 128
    sumSquares += normalized * normalized
  }
  return Math.sqrt(sumSquares / samples.length)
}

export function isVoiceSignalActive(
  rms: number,
  wasSpeaking: boolean,
  nowMs: number,
  lastActiveMs: number,
): boolean {
  if (wasSpeaking) {
    if (rms >= SPEAK_OFF_THRESHOLD) return true
    return nowMs - lastActiveMs < SPEAK_HOLD_MS
  }
  return rms >= SPEAK_ON_THRESHOLD
}

function areSetsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false
  for (const item of a) {
    if (!b.has(item)) return false
  }
  return true
}

function disposeAnalyserEntry(entry: AnalyserEntry) {
  try {
    entry.source.disconnect()
  } catch {
    // Source may already be disconnected.
  }
  try {
    entry.analyser.disconnect()
  } catch {
    // Analyser may already be disconnected.
  }
}

export function useActiveSpeakers({
  enabled,
  localStreamRef,
  isLocalMicOn,
  remotePeers,
}: {
  enabled: boolean
  localStreamRef: MutableRefObject<MediaStream | null>
  isLocalMicOn: boolean
  remotePeers: readonly ActiveSpeakerRemotePeer[]
}): ReadonlySet<string> {
  const [speakingIds, setSpeakingIds] = useState<ReadonlySet<string>>(() => new Set())
  const remotePeersRef = useRef(remotePeers)
  remotePeersRef.current = remotePeers
  const isLocalMicOnRef = useRef(isLocalMicOn)
  isLocalMicOnRef.current = isLocalMicOn

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      setSpeakingIds((prev) => (prev.size === 0 ? prev : new Set()))
      return undefined
    }

    const audioWindow = window as AudioWindow
    const AudioContextCtor = audioWindow.AudioContext || audioWindow.webkitAudioContext
    if (!AudioContextCtor) {
      return undefined
    }

    let context: AudioContext | null = null
    try {
      context = new AudioContextCtor()
    } catch {
      return undefined
    }

    const entries = new Map<string, AnalyserEntry>()
    const lastActiveAt = new Map<string, number>()
    const activeState = new Map<string, boolean>()

    const ensureAnalyser = (key: string, track: MediaStreamTrack | undefined | null): AnalyserEntry | null => {
      if (!context || !track || track.readyState === 'ended') {
        const existing = entries.get(key)
        if (existing) {
          disposeAnalyserEntry(existing)
          entries.delete(key)
        }
        return null
      }

      const existing = entries.get(key)
      if (existing && existing.trackId === track.id) {
        return existing
      }

      if (existing) {
        disposeAnalyserEntry(existing)
        entries.delete(key)
      }

      try {
        const source = context.createMediaStreamSource(new MediaStream([track]))
        const analyser = context.createAnalyser()
        analyser.fftSize = 256
        analyser.smoothingTimeConstant = 0.55
        // Intentionally not connected to context.destination so there is no audio echo.
        source.connect(analyser)
        const buffer = new Uint8Array(new ArrayBuffer(analyser.fftSize))
        const nextEntry: AnalyserEntry = {
          trackId: track.id,
          source,
          analyser,
          buffer,
        }
        entries.set(key, nextEntry)
        return nextEntry
      } catch {
        return null
      }
    }

    const resumeIfSuspended = () => {
      if (context && context.state === 'suspended') {
        context.resume().catch(() => undefined)
      }
    }

    const poll = () => {
      if (typeof document !== 'undefined' && document.hidden) return
      if (!context || context.state === 'closed') return
      if (context.state === 'suspended') {
        resumeIfSuspended()
      }

      const nowMs = performance.now()
      const activeKeys = new Set<string>()
      const nextSpeaking = new Set<string>()

      const evaluateSource = (
        key: string,
        stream: MediaStream | null,
        isMuted: boolean,
      ) => {
        activeKeys.add(key)
        if (isMuted || !stream) {
          activeState.set(key, false)
          lastActiveAt.delete(key)
          return
        }

        const audioTrack = stream.getAudioTracks()[0]
        if (!audioTrack || !audioTrack.enabled || audioTrack.readyState === 'ended') {
          activeState.set(key, false)
          lastActiveAt.delete(key)
          return
        }

        const entry = ensureAnalyser(key, audioTrack)
        if (!entry) {
          activeState.set(key, false)
          return
        }

        entry.analyser.getByteTimeDomainData(entry.buffer)
        const rms = computeAudioRms(entry.buffer)
        const wasSpeaking = activeState.get(key) === true
        const threshold = wasSpeaking ? SPEAK_OFF_THRESHOLD : SPEAK_ON_THRESHOLD

        if (rms >= threshold) {
          lastActiveAt.set(key, nowMs)
        }

        const lastMs = lastActiveAt.get(key) ?? -Infinity
        const isNowSpeaking = isVoiceSignalActive(rms, wasSpeaking, nowMs, lastMs)
        activeState.set(key, isNowSpeaking)

        if (isNowSpeaking) {
          nextSpeaking.add(key)
        }
      }

      evaluateSource('local', localStreamRef.current, !isLocalMicOnRef.current)

      for (const peer of remotePeersRef.current) {
        evaluateSource(
          String(peer.userId),
          peer.stream,
          Boolean(peer.isAudioMuted),
        )
      }

      for (const [key, entry] of entries.entries()) {
        if (!activeKeys.has(key)) {
          disposeAnalyserEntry(entry)
          entries.delete(key)
          lastActiveAt.delete(key)
          activeState.delete(key)
        }
      }

      setSpeakingIds((prev) => (areSetsEqual(prev, nextSpeaking) ? prev : nextSpeaking))
    }

    resumeIfSuspended()
    window.addEventListener('pointerdown', resumeIfSuspended, { passive: true })
    window.addEventListener('keydown', resumeIfSuspended, { passive: true })
    const timerId = window.setInterval(poll, POLL_INTERVAL_MS)

    return () => {
      window.clearInterval(timerId)
      window.removeEventListener('pointerdown', resumeIfSuspended)
      window.removeEventListener('keydown', resumeIfSuspended)
      entries.forEach(disposeAnalyserEntry)
      entries.clear()
      lastActiveAt.clear()
      activeState.clear()
      if (context && context.state !== 'closed') {
        context.close().catch(() => undefined)
      }
      setSpeakingIds((prev) => (prev.size === 0 ? prev : new Set()))
    }
  }, [enabled, localStreamRef])

  return speakingIds
}
