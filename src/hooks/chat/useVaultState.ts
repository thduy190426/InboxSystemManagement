import { useSyncExternalStore } from 'react'
import { vault } from '../../lib/e2ee/vault'

export function useVaultState() {
  return useSyncExternalStore(vault.subscribe.bind(vault), vault.getState.bind(vault), vault.getState.bind(vault))
}
