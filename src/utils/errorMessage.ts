import { localizeServerMessage } from './localizeServerMessage'

export function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? localizeServerMessage(error.message) || fallback : fallback
}
