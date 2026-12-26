import { requestJson } from './apiClient'
import i18n from '../../i18n'
import type { BubbleDockPosition } from '../../utils/floatingChatHeads'

export type SyncedChatHeadsState = {
  bubbleIds: string[]
  dock: BubbleDockPosition | null
}

export type ClientStatePayload = {
  recentSearches: string[]
  chatHeads: SyncedChatHeadsState | null
  updatedAt: string | null
  clientUpdateId?: string | null
}

export function fetchClientState() {
  return requestJson<ClientStatePayload>(
    '/users/me/client-state',
    { method: 'GET' },
    i18n.t('api.clientStateLoadErr', { defaultValue: 'Không thể tải trạng thái đồng bộ!' }),
  )
}

export function patchClientState(body: {
  recentSearches?: string[]
  chatHeads?: SyncedChatHeadsState
  clientUpdateId?: string
}) {
  return requestJson<ClientStatePayload>(
    '/users/me/client-state',
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
    i18n.t('api.clientStateSyncErr', { defaultValue: 'Không thể đồng bộ trạng thái thiết bị!' }),
  )
}
