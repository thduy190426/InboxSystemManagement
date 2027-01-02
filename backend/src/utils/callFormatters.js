function formatCallDateTime(value, emptyFallback = '') {
  if (!value) {
    return emptyFallback
  }

  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function formatCallDuration(seconds, includeSecondsWhenOverHour = false) {
  const safeSeconds = Math.max(Number(seconds || 0), 0)
  const minutes = Math.floor(safeSeconds / 60)
  const remainingSeconds = safeSeconds % 60

  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60)
    const remainingMinutes = minutes % 60

    return includeSecondsWhenOverHour
      ? `${hours} giờ ${remainingMinutes} phút ${remainingSeconds} giây`
      : `${hours} giờ ${remainingMinutes} phút`
  }

  if (minutes > 0) {
    return `${minutes} phút ${remainingSeconds} giây`
  }

  return `${remainingSeconds} giây`
}

function getCallStatusLabel(status, participantStatus) {
  if (participantStatus === 'missed') {
    return 'Không bắt máy'
  }

  if (status === 'missed') {
    return 'Cuộc gọi nhỡ'
  }

  if (participantStatus === 'declined' || status === 'declined') {
    return 'Đã từ chối'
  }

  if (status === 'cancelled') {
    return 'Đã hủy'
  }

  if (status === 'ongoing') {
    return 'Đang diễn ra'
  }

  if (status === 'ringing') {
    return 'Đang đổ chuông'
  }

  return 'Đã kết thúc'
}

function getRealtimeCallStatusLabel(status) {
  if (status === 'missed') {
    return 'Cuộc gọi nhỡ'
  }

  if (status === 'completed') {
    return 'Đã kết thúc'
  }

  if (status === 'declined') {
    return 'Đã từ chối'
  }

  if (status === 'cancelled') {
    return 'Đã hủy'
  }

  return status
}

function getCallMediaLabel(type) {
  return type === 'video' ? 'Cuộc gọi video' : 'Cuộc gọi thoại'
}

function isCallSummaryMessageBody(body) {
  if (typeof body !== 'string') {
    return false
  }
  const trimmed = body.trim()
  if (!trimmed) {
    return false
  }
  return /^Cuộc gọi (thoại|video)\b/i.test(trimmed)
}

module.exports = {
  formatCallDateTime,
  formatCallDuration,
  getCallMediaLabel,
  getCallStatusLabel,
  getRealtimeCallStatusLabel,
  isCallSummaryMessageBody,
}
