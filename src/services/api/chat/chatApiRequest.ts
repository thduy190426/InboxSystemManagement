import type { Conversation } from '../../../types'
import i18n from '../../../i18n'
import { ApiRequestError, apiFetch } from '../apiClient'
import { assertAuthSnapshot, captureAuthSnapshot } from '../../../lib/e2ee/vaultSession'
import { localizeFieldErrors, localizeServerMessage } from '../../../utils/localizeServerMessage'

export const conversationTypes = new Map<string, Conversation['type']>()

export async function request<T>(path: string, options: RequestInit = {}) {
  const session = captureAuthSnapshot()
  const response = await apiFetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })

  const body = await response.json().catch(() => ({}))
  assertAuthSnapshot(session)

  if (!response.ok) {
    throw new ApiRequestError(
      localizeServerMessage(body.message) || i18n.t('api.error', { defaultValue: 'Không thể tải dữ liệu từ máy chủ!' }),
      response.status,
      localizeFieldErrors(body.errors),
      body.retryAfterSeconds,
      body.code,
    )
  }

  return body as T
}
