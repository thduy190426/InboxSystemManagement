const MEDIA_PATH = /^\/api\/users\/posts\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/media\/[1-9][0-9]{0,19}\/(image|video)$/i
const MAX_MEDIA_BYTES = 50 * 1024 * 1024

export type TimelineMediaErrorCode =
  | 'TIMELINE_MEDIA_ROLLOUT_BLOCKED'
  | 'TIMELINE_MEDIA_BLOCKED_URL'
  | 'TIMELINE_MEDIA_SESSION_CHANGED'
  | 'TIMELINE_MEDIA_TOO_LARGE'
  | 'TIMELINE_MEDIA_INVALID_TYPE'
  | 'TIMELINE_MEDIA_LOAD_FAILED'

export class TimelineMediaError extends Error {
  code: TimelineMediaErrorCode
  status?: number

  constructor(code: TimelineMediaErrorCode, message: string, status?: number) {
    super(message)
    this.name = 'TimelineMediaError'
    this.code = code
    this.status = status
  }
}

export function isTimelineVideo(mediaUrl: string): boolean {
  return MEDIA_PATH.exec(mediaUrl)?.[1]?.toLowerCase() === 'video'
}

type MediaDependencies = {
  fetchMedia: (path: string, options: RequestInit) => Promise<Response>
  readSessionToken: () => string | null
}

export async function loadTimelineMediaBlob(
  mediaUrl: string,
  dependencies: MediaDependencies,
  signal: AbortSignal,
): Promise<Blob> {
  // Old persisted feeds must not fall back to public storage URLs or send credentials to them.
  const match = MEDIA_PATH.exec(mediaUrl)
  if (!match) {
    throw new TimelineMediaError(
      'TIMELINE_MEDIA_BLOCKED_URL',
      'Media cũ bị chặn; cần tải lại bài viết và xác minh quyền truy cập.',
    )
  }
  const sessionToken = dependencies.readSessionToken()
  const assertActive = () => {
    if (signal.aborted || !sessionToken || dependencies.readSessionToken() !== sessionToken) {
      throw new TimelineMediaError('TIMELINE_MEDIA_SESSION_CHANGED', 'Phiên truy cập media đã thay đổi.')
    }
  }
  assertActive()
  const response = await dependencies.fetchMedia(mediaUrl.slice('/api'.length), {
    signal, cache: 'no-store', redirect: 'error',
  })
  assertActive()
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    const code: TimelineMediaErrorCode =
      body?.code === 'TIMELINE_MEDIA_ROLLOUT_BLOCKED'
        ? 'TIMELINE_MEDIA_ROLLOUT_BLOCKED'
        : 'TIMELINE_MEDIA_LOAD_FAILED'
    throw new TimelineMediaError(
      code,
      body?.message || 'Không thể tải media bài viết',
      response.status,
    )
  }
  if (Number(response.headers.get('content-length')) > MAX_MEDIA_BYTES) {
    throw new TimelineMediaError('TIMELINE_MEDIA_TOO_LARGE', 'Media vượt quá dung lượng cho phép.')
  }
  const blob = await response.blob()
  assertActive()
  if (blob.size > MAX_MEDIA_BYTES || !blob.type.startsWith(`${match[1].toLowerCase()}/`)) {
    throw new TimelineMediaError('TIMELINE_MEDIA_INVALID_TYPE', 'Nội dung media không hợp lệ.')
  }
  return blob
}

export function createTimelineMediaResource(
  mediaUrl: string,
  dependencies: MediaDependencies & {
    createObjectURL: (blob: Blob) => string
    revokeObjectURL: (url: string) => void
  },
  onReady: (url: string) => void,
  onError: (error: Error) => void,
) {
  const abort = new AbortController()
  let objectUrl: string | null = null
  const ready = loadTimelineMediaBlob(mediaUrl, dependencies, abort.signal)
    .then((blob) => {
      if (abort.signal.aborted) return
      objectUrl = dependencies.createObjectURL(blob)
      onReady(objectUrl)
    })
    .catch((error: unknown) => {
      if (!abort.signal.aborted) {
        onError(
          error instanceof Error
            ? error
            : new TimelineMediaError('TIMELINE_MEDIA_LOAD_FAILED', 'Không thể tải media'),
        )
      }
    })
  return {
    ready,
    release() {
      abort.abort()
      if (objectUrl) dependencies.revokeObjectURL(objectUrl)
      objectUrl = null
    },
  }
}
