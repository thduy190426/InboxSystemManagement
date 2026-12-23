export type VideoPlaybackEntry = {
  currentTime: number
  ended: boolean
}

type AutoPlayController = {
  id: string
  ratio: number
  canAutoPlay: () => boolean
  play: () => void
  pause: () => void
}

const MAX_PROGRESS_ENTRIES = 200
const PLAY_ENTER_RATIO = 0.55
const PAUSE_EXIT_RATIO = 0.35
const END_EPSILON_SECONDS = 0.15

const playbackProgressMap = new Map<string, VideoPlaybackEntry>()
const controllers = new Map<string, AutoPlayController>()

let activeControllerId: string | null = null
let externalPauseCount = 0

function touchProgress(mediaKey: string, entry: VideoPlaybackEntry): VideoPlaybackEntry {
  if (playbackProgressMap.has(mediaKey)) {
    playbackProgressMap.delete(mediaKey)
  }
  playbackProgressMap.set(mediaKey, entry)
  while (playbackProgressMap.size > MAX_PROGRESS_ENTRIES) {
    const oldest = playbackProgressMap.keys().next().value
    if (oldest === undefined) break
    playbackProgressMap.delete(oldest)
  }
  return entry
}

export function getVideoPlaybackState(mediaKey: string): VideoPlaybackEntry {
  if (!mediaKey) return { currentTime: 0, ended: false }
  return playbackProgressMap.get(mediaKey) ?? { currentTime: 0, ended: false }
}

export function saveVideoPlaybackProgress(
  mediaKey: string,
  currentTime: number,
  duration?: number,
): VideoPlaybackEntry {
  if (!mediaKey) return { currentTime: 0, ended: false }
  const existing = playbackProgressMap.get(mediaKey)
  if (!Number.isFinite(currentTime) || currentTime < 0) {
    return existing ?? { currentTime: 0, ended: false }
  }
  if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
    if (currentTime >= Math.max(0, duration - END_EPSILON_SECONDS)) {
      return touchProgress(mediaKey, { currentTime: 0, ended: true })
    }
  }
  return touchProgress(mediaKey, { currentTime, ended: false })
}

export function markVideoPlaybackCompleted(mediaKey: string): VideoPlaybackEntry {
  if (!mediaKey) return { currentTime: 0, ended: false }
  return touchProgress(mediaKey, { currentTime: 0, ended: true })
}

export function resetVideoPlaybackState(mediaKey: string): void {
  if (!mediaKey) return
  playbackProgressMap.delete(mediaKey)
}

export function clearAllVideoPlaybackStates(): void {
  playbackProgressMap.clear()
  if (activeControllerId) {
    const current = controllers.get(activeControllerId)
    activeControllerId = null
    current?.pause()
  }
}

export function reconcileAutoPlayControllers(): string | null {
  if (externalPauseCount > 0) {
    if (activeControllerId) {
      const prev = controllers.get(activeControllerId)
      activeControllerId = null
      prev?.pause()
    }
    return null
  }

  let best: AutoPlayController | null = null
  const currentActive = activeControllerId ? controllers.get(activeControllerId) ?? null : null

  for (const ctrl of controllers.values()) {
    if (!ctrl.canAutoPlay()) continue
    const threshold = ctrl.id === activeControllerId ? PAUSE_EXIT_RATIO : PLAY_ENTER_RATIO
    if (ctrl.ratio < threshold) continue
    if (!best || ctrl.ratio > best.ratio) {
      best = ctrl
    }
  }

  if (best && currentActive && best.id !== currentActive.id) {
    // Hysteresis: keep current playing video unless another eligible video is clearly more visible.
    if (currentActive.canAutoPlay() && currentActive.ratio >= PAUSE_EXIT_RATIO && best.ratio < currentActive.ratio + 0.15) {
      best = currentActive
    }
  }

  if (best?.id === activeControllerId) {
    return activeControllerId
  }

  if (currentActive) {
    activeControllerId = null
    currentActive.pause()
  }

  if (best) {
    activeControllerId = best.id
    best.play()
  } else {
    activeControllerId = null
  }

  return activeControllerId
}

export function registerAutoPlayVideo(
  id: string,
  callbacks: Omit<AutoPlayController, 'id' | 'ratio'>,
): void {
  const existing = controllers.get(id)
  controllers.set(id, {
    id,
    ratio: existing?.ratio ?? 0,
    ...callbacks,
  })
}

export function updateAutoPlayVideoRatio(id: string, ratio: number): string | null {
  const ctrl = controllers.get(id)
  if (!ctrl) return activeControllerId
  ctrl.ratio = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0
  if (activeControllerId === id && ctrl.ratio < PAUSE_EXIT_RATIO) {
    activeControllerId = null
    ctrl.pause()
  }
  return reconcileAutoPlayControllers()
}

export function notifyAutoPlayVideoCompleted(id: string): string | null {
  if (activeControllerId === id) {
    activeControllerId = null
  }
  return reconcileAutoPlayControllers()
}

export function unregisterAutoPlayVideo(id: string): void {
  const wasActive = activeControllerId === id
  controllers.delete(id)
  if (wasActive) {
    activeControllerId = null
    reconcileAutoPlayControllers()
  }
}

export function acquireExternalVideoPause(): () => void {
  externalPauseCount += 1
  reconcileAutoPlayControllers()
  let released = false
  return () => {
    if (released) return
    released = true
    externalPauseCount = Math.max(0, externalPauseCount - 1)
    reconcileAutoPlayControllers()
  }
}

export function resetAutoPlayCoordinatorForTests(): void {
  controllers.clear()
  playbackProgressMap.clear()
  activeControllerId = null
  externalPauseCount = 0
}
