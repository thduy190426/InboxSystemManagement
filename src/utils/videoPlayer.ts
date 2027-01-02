export function formatVideoTime(rawSeconds: number): string {
  if (!Number.isFinite(rawSeconds) || rawSeconds < 0) return '00:00'
  const totalSeconds = Math.floor(rawSeconds)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`
  }
  return `${pad(minutes)}:${pad(seconds)}`
}

export function clampSeekTime(targetSeconds: number, durationSeconds: number): number {
  if (!Number.isFinite(targetSeconds)) return 0
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return Math.max(0, targetSeconds)
  }
  return Math.max(0, Math.min(durationSeconds, targetSeconds))
}

export function resolveSafeVideoDuration(
  videoDuration: number,
  seekableEnd?: number | null,
): number {
  if (Number.isFinite(videoDuration) && videoDuration > 0) {
    return videoDuration
  }
  if (typeof seekableEnd === 'number' && Number.isFinite(seekableEnd) && seekableEnd > 0) {
    return seekableEnd
  }
  return 0
}

export function extractVideoExtensionFromMime(mimeType: string, isVideo: boolean): string {
  const subtype = (mimeType || '').split('/')[1]?.split(';')[0]?.split('+')[0]?.trim().toLowerCase()
  if (subtype && /^[a-z0-9]{2,12}$/.test(subtype)) {
    return subtype === 'jpeg' ? 'jpg' : subtype === 'quicktime' ? 'mov' : subtype
  }
  return isVideo ? 'mp4' : 'jpg'
}
