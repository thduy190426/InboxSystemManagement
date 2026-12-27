export type ParsedCallSummary = {
  isVideo: boolean
  status: 'missed' | 'canceled' | 'declined' | 'ended' | 'ongoing' | 'generic'
  durationRaw: string | null
}

export function isCallSystemText(text: string | null | undefined): boolean {
  if (!text) return false
  const trimmed = text.trim()
  return (
    trimmed.startsWith('Cuộc gọi') ||
    trimmed.toLowerCase().includes('cuộc gọi') ||
    /^Đã từ chối!?$/i.test(trimmed)
  )
}

export function formatLocalizedCallDuration(rawDuration: string, isEnglish: boolean): string {
  if (!isEnglish) return rawDuration
  return rawDuration
    .replace(/\s*giờ\s*/gi, 'h ')
    .replace(/\s*phút\s*/gi, 'm ')
    .replace(/\s*giây\s*/gi, 's')
    .trim()
}

export function parseCallSummaryText(text: string | null | undefined): ParsedCallSummary | null {
  if (!text) return null
  const normalized = text.trim().replace(/\s+/g, ' ')
  const lower = normalized.toLowerCase()
  const isVideo = lower.includes('video')

  if (
    lower.includes('không bắt máy') ||
    lower.includes('nhỡ') ||
    lower.includes('missed') ||
    lower.includes('no answer')
  ) {
    return { isVideo, status: 'missed', durationRaw: null }
  }

  if (lower.includes('từ chối') || lower.includes('declined')) {
    return { isVideo, status: 'declined', durationRaw: null }
  }

  if (lower.includes('đang diễn ra') || lower.includes('in progress')) {
    const match =
      normalized.match(/Thời lượng:\s*(.+)$/i) ||
      normalized.match(/Thời lượng\s+(.+)$/i) ||
      normalized.match(/Duration:\s*(.+)$/i)
    return {
      isVideo,
      status: 'ongoing',
      durationRaw: match ? match[1].trim() : null,
    }
  }

  if (lower.includes('thời lượng') || lower.includes('duration')) {
    const match =
      normalized.match(/Thời lượng:\s*(.+)$/i) ||
      normalized.match(/Thời lượng\s+(.+)$/i) ||
      normalized.match(/Duration:\s*(.+)$/i)
    return {
      isVideo,
      status: 'ended',
      durationRaw: match ? match[1].trim() : null,
    }
  }

  if (lower.includes('đã hủy') || lower.includes('hủy') || lower.includes('canceled') || lower.includes('cancelled')) {
    return { isVideo, status: 'canceled', durationRaw: null }
  }

  if (lower.includes('đã kết thúc') || lower.includes('ended')) {
    return { isVideo, status: 'ended', durationRaw: null }
  }

  if (isCallSystemText(normalized)) {
    return { isVideo, status: 'generic', durationRaw: null }
  }

  return null
}
