import { requestJson } from './apiClient'
import i18n from '../../i18n'
import type { EncryptedVaultBackupEnvelope } from '../../lib/e2ee/vaultTypes'

export type VaultBackupMeta = {
  exists: boolean
  version: number | null
  recordCount: number
  deviceLabel: string | null
  updatedAt: string | null
}

export type VaultBackupDownloadResponse = {
  exists: boolean
  backup: EncryptedVaultBackupEnvelope | null
}

export function fetchVaultBackupMeta() {
  return requestJson<VaultBackupMeta>(
    '/e2ee/vault-backup/meta',
    { method: 'GET' },
    i18n.t('api.vaultBackupCheckErr', { defaultValue: 'Không thể kiểm tra bản sao lưu kho mã hóa!' }),
  )
}

export function fetchVaultBackup() {
  return requestJson<VaultBackupDownloadResponse>(
    '/e2ee/vault-backup',
    { method: 'GET' },
    i18n.t('api.vaultBackupFetchErr', { defaultValue: 'Không thể tải bản sao lưu kho mã hóa!' }),
  )
}

export function uploadVaultBackup(payload: EncryptedVaultBackupEnvelope) {
  return requestJson<VaultBackupMeta & { ok: boolean }>(
    '/e2ee/vault-backup',
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    i18n.t('api.vaultBackupUploadErr', { defaultValue: 'Không thể sao lưu kho mã hóa lên máy chủ!' }),
  )
}

export function deleteVaultBackup() {
  return requestJson<{ ok: boolean; exists: boolean }>(
    '/e2ee/vault-backup',
    { method: 'DELETE' },
    i18n.t('api.vaultBackupDeleteErr', { defaultValue: 'Không thể xóa bản sao lưu kho mã hóa!' }),
  )
}
