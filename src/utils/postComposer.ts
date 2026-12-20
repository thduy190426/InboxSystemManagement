import { PROFILE_LIMITS } from './profileValidation.ts'

export type PostFeelingId =
  | 'happy'
  | 'grateful'
  | 'excited'
  | 'relaxed'
  | 'motivated'
  | 'celebrating'
  | 'working'
  | 'coffee'
  | 'music'
  | 'traveling'

export type PostFeelingOption = {
  id: PostFeelingId
  emoji: string
  category: 'feeling' | 'activity'
  i18nKey: string
  defaultVi: string
  defaultEn: string
}

export const POST_COMPOSER_FEELINGS: PostFeelingOption[] = [
  { id: 'happy', emoji: '😊', category: 'feeling', i18nKey: 'feelingHappy', defaultVi: 'hạnh phúc', defaultEn: 'happy' },
  { id: 'grateful', emoji: '🙏', category: 'feeling', i18nKey: 'feelingGrateful', defaultVi: 'biết ơn', defaultEn: 'grateful' },
  { id: 'excited', emoji: '🤩', category: 'feeling', i18nKey: 'feelingExcited', defaultVi: 'hào hứng', defaultEn: 'excited' },
  { id: 'relaxed', emoji: '😌', category: 'feeling', i18nKey: 'feelingRelaxed', defaultVi: 'thư giãn', defaultEn: 'relaxed' },
  { id: 'motivated', emoji: '💪', category: 'feeling', i18nKey: 'feelingMotivated', defaultVi: 'tràn đầy động lực', defaultEn: 'motivated' },
  { id: 'celebrating', emoji: '🎉', category: 'activity', i18nKey: 'activityCelebrating', defaultVi: 'đang ăn mừng', defaultEn: 'celebrating' },
  { id: 'working', emoji: '💻', category: 'activity', i18nKey: 'activityWorking', defaultVi: 'đang làm việc', defaultEn: 'working' },
  { id: 'coffee', emoji: '☕', category: 'activity', i18nKey: 'activityCoffee', defaultVi: 'đang uống cà phê', defaultEn: 'having coffee' },
  { id: 'music', emoji: '🎧', category: 'activity', i18nKey: 'activityMusic', defaultVi: 'đang nghe nhạc', defaultEn: 'listening to music' },
  { id: 'traveling', emoji: '✈️', category: 'activity', i18nKey: 'activityTraveling', defaultVi: 'đang du lịch', defaultEn: 'traveling' },
]

export const QUICK_POST_EMOJIS = ['😊', '❤️', '🎉', '🔥', '👏', '✨', '🤩', '🙌'] as const

export function findPostFeelingById(id: PostFeelingId | null | undefined): PostFeelingOption | null {
  if (!id) return null
  return POST_COMPOSER_FEELINGS.find((item) => item.id === id) ?? null
}

export function buildPostSubmissionContent(
  rawContent: string,
  feelingTag?: string | null,
): string {
  const trimmedBody = rawContent.trim()
  const trimmedTag = feelingTag ? feelingTag.trim() : ''

  if (!trimmedTag) {
    return trimmedBody
  }
  if (!trimmedBody) {
    return trimmedTag
  }
  return `${trimmedTag}\n\n${trimmedBody}`
}

export function getComposerMaxBodyLength(feelingTag?: string | null): number {
  const trimmedTag = feelingTag ? feelingTag.trim() : ''
  if (!trimmedTag) {
    return PROFILE_LIMITS.POST_CONTENT_MAX
  }
  // Reserve space for tag + "\n\n" separator
  return Math.max(0, PROFILE_LIMITS.POST_CONTENT_MAX - trimmedTag.length - 2)
}

export function getEffectivePostLength(rawContent: string, feelingTag?: string | null): number {
  const trimmedTag = feelingTag ? feelingTag.trim() : ''
  if (!trimmedTag) {
    return rawContent.length
  }
  if (!rawContent.trim()) {
    return trimmedTag.length + rawContent.length
  }
  return trimmedTag.length + 2 + rawContent.length
}

export function insertTextAtCursor(
  currentValue: string,
  insertion: string,
  selectionStart?: number | null,
  selectionEnd?: number | null,
  maxLength: number = PROFILE_LIMITS.POST_CONTENT_MAX,
): { nextValue: string; nextCursor: number } {
  const start =
    typeof selectionStart === 'number' && selectionStart >= 0 && selectionStart <= currentValue.length
      ? selectionStart
      : currentValue.length
  const end =
    typeof selectionEnd === 'number' && selectionEnd >= start && selectionEnd <= currentValue.length
      ? selectionEnd
      : start

  const candidate = `${currentValue.slice(0, start)}${insertion}${currentValue.slice(end)}`
  if (candidate.length > maxLength) {
    return { nextValue: currentValue, nextCursor: end }
  }

  return {
    nextValue: candidate,
    nextCursor: start + insertion.length,
  }
}

export function extractDroppedMediaFiles(dataTransfer: DataTransfer | null | undefined): File[] {
  if (!dataTransfer) return []
  const extracted: File[] = []

  if (dataTransfer.files && dataTransfer.files.length > 0) {
    for (let i = 0; i < dataTransfer.files.length; i += 1) {
      const file = dataTransfer.files[i]
      if (file) extracted.push(file)
    }
    return extracted
  }

  if (dataTransfer.items && dataTransfer.items.length > 0) {
    for (let i = 0; i < dataTransfer.items.length; i += 1) {
      const item = dataTransfer.items[i]
      if (item.kind === 'file') {
        const file = item.getAsFile()
        if (file) extracted.push(file)
      }
    }
  }

  return extracted
}

export function extractClipboardMediaFiles(clipboardData: DataTransfer | null | undefined): File[] {
  if (!clipboardData) return []
  const extracted: File[] = []
  if (clipboardData.items && clipboardData.items.length > 0) {
    for (let i = 0; i < clipboardData.items.length; i += 1) {
      const item = clipboardData.items[i]
      if (item.kind === 'file' && (item.type.startsWith('image/') || item.type.startsWith('video/'))) {
        const file = item.getAsFile()
        if (file) extracted.push(file)
      }
    }
  }
  return extracted
}

export function formatMediaFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function getShortAuthorLabel(displayName?: string | null, fullName?: string | null): string {
  const base = (displayName || fullName || '').trim()
  if (!base) return ''
  if (base.length <= 24) return base
  return `${base.slice(0, 22).trimEnd()}…`
}

export function parsePostFeelingFromContent(rawContent: string): {
  feelingId: PostFeelingId | null
  body: string
} {
  const source = typeof rawContent === 'string' ? rawContent : ''
  const trimmedStart = source.trimStart()
  if (!trimmedStart) {
    return { feelingId: null, body: '' }
  }

  for (const item of POST_COMPOSER_FEELINGS) {
    const candidates =
      item.category === 'feeling'
        ? [
            `Đang cảm thấy ${item.emoji} ${item.defaultVi}`,
            `Feeling ${item.emoji} ${item.defaultEn}`,
            `đang cảm thấy ${item.emoji} ${item.defaultVi}`,
          ]
        : [
            `${item.emoji} ${item.defaultVi}`,
            `${item.emoji} ${item.defaultEn}`,
          ]

    for (const tag of candidates) {
      if (trimmedStart === tag) {
        return { feelingId: item.id, body: '' }
      }
      if (trimmedStart.startsWith(`${tag}\n\n`)) {
        return { feelingId: item.id, body: trimmedStart.slice(tag.length + 2) }
      }
      if (trimmedStart.startsWith(`${tag}\n`)) {
        return { feelingId: item.id, body: trimmedStart.slice(tag.length + 1) }
      }
    }
  }

  return { feelingId: null, body: source }
}

export function haveSameMediaUrls(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}
