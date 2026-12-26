import { useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Clock,
  Code2,
  Copy,
  FileText,
  Globe,
  Hash,
  Target,
  UserCheck,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AdminAuditLog } from '../../../services/api/adminApi'
import { useFocusTrap } from '../../../hooks/ui/useFocusTrap'
import { copyTextWithFallback } from '../../../utils/postShare'
import { formatLastLogin, getAuditSummary } from './AdminUtils'

type AdminAuditLogDetailDrawerProps = {
  log: AdminAuditLog | null
  actionBadge: ReactNode
  onClose: () => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

export function AdminAuditLogDetailDrawer({
  log,
  actionBadge,
  onClose,
  pushToast,
}: AdminAuditLogDetailDrawerProps) {
  const { t } = useTranslation('admin')
  const panelRef = useRef<HTMLElement>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  useFocusTrap(panelRef, Boolean(log), { onEscape: onClose })

  if (!log) return null

  const summary = getAuditSummary(log.details, t)
  const isChangedFieldsList =
    summary.entries.length > 0 && summary.entries.every((e) => e.key.startsWith('field:'))

  const handleCopy = async (key: string, value: string, label: string) => {
    const ok = await copyTextWithFallback(value)
    if (ok) {
      setCopiedKey(key)
      pushToast?.(
        t('auditCopiedSuccess', {
          label,
          defaultValue: `Đã sao chép ${label}!`,
        }),
        'info',
      )
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current))
      }, 1600)
    }
  }

  return createPortal(
    <div className="admin-drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        ref={panelRef}
        className="admin-drawer-panel audit-detail-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="audit-detail-drawer-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="audit-drawer-header">
          <div className="audit-drawer-header-copy">
            <div className="audit-drawer-header-badges">
              {actionBadge}
              <span className="audit-drawer-id-pill">
                <Hash size={11} aria-hidden="true" />
                {log.id}
              </span>
            </div>
            <h3 id="audit-detail-drawer-title">
              {t('auditDrawerTitle', { defaultValue: 'Chi tiết nhật ký thao tác' })}
            </h3>
            <p className="audit-drawer-subtitle">
              <Clock size={13} aria-hidden="true" />
              <span>{log.createdAt ? formatLastLogin(log.createdAt, t) : '—'}</span>
            </p>
          </div>
          <button
            type="button"
            className="audit-drawer-close-btn"
            aria-label={t('closeBtnTitle', { defaultValue: 'Đóng' })}
            title={t('closeBtnTitle', { defaultValue: 'Đóng' })}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>

        <div className="audit-drawer-body">
          <section className="audit-drawer-section">
            <h4 className="audit-drawer-section-title">
              {t('auditDrawerMetaTitle', { defaultValue: 'Thông tin ngữ cảnh' })}
            </h4>
            <div className="audit-drawer-meta-grid">
              <div className="audit-drawer-meta-card">
                <span className="audit-drawer-meta-label">
                  <UserCheck size={13} aria-hidden="true" />
                  {t('colAdmin')}
                </span>
                <strong className="audit-drawer-meta-value">{log.adminName}</strong>
                <div className="audit-drawer-copy-row">
                  <code className="audit-drawer-mono">{log.adminId}</code>
                  <button
                    type="button"
                    className="audit-drawer-copy-btn"
                    aria-label={t('copyAdminIdAria', { defaultValue: 'Sao chép ID quản trị viên' })}
                    onClick={() =>
                      void handleCopy(
                        'adminId',
                        String(log.adminId),
                        t('auditLabelAdminId', { defaultValue: 'ID quản trị viên' }),
                      )
                    }
                  >
                    {copiedKey === 'adminId' ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                </div>
              </div>

              <div className="audit-drawer-meta-card">
                <span className="audit-drawer-meta-label">
                  <Target size={13} aria-hidden="true" />
                  {t('colTarget')}
                </span>
                <div className="audit-drawer-copy-row">
                  <code className="audit-drawer-mono">
                    {log.targetType}
                    {log.targetId ? ` #${log.targetId}` : ''}
                  </code>
                  {log.targetId ? (
                    <button
                      type="button"
                      className="audit-drawer-copy-btn"
                      aria-label={t('copyTargetIdAria', { defaultValue: 'Sao chép mã đối tượng' })}
                      onClick={() =>
                        void handleCopy(
                          'targetId',
                          `${log.targetType} #${log.targetId}`,
                          t('colTarget', { defaultValue: 'đối tượng' }),
                        )
                      }
                    >
                      {copiedKey === 'targetId' ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="audit-drawer-meta-card">
                <span className="audit-drawer-meta-label">
                  <Globe size={13} aria-hidden="true" />
                  {t('colIpAddress', { defaultValue: 'Địa chỉ IP' })}
                </span>
                <div className="audit-drawer-copy-row">
                  <code className="audit-drawer-mono">{log.ipAddress || '—'}</code>
                  {log.ipAddress ? (
                    <button
                      type="button"
                      className="audit-drawer-copy-btn"
                      aria-label={t('copyIpAria', { defaultValue: 'Sao chép địa chỉ IP' })}
                      onClick={() => void handleCopy('ip', String(log.ipAddress), 'IP')}
                    >
                      {copiedKey === 'ip' ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </section>

          <section className="audit-drawer-section">
            <div className="audit-drawer-section-head">
              <h4 className="audit-drawer-section-title">
                <FileText size={13} aria-hidden="true" />
                {isChangedFieldsList
                  ? t('auditDrawerChangedFieldsTitle', {
                      count: summary.entries.length,
                      defaultValue: `Các mục đã thay đổi (${summary.entries.length})`,
                    })
                  : t('auditDrawerDetailsTitle', { defaultValue: 'Chi tiết thay đổi' })}
              </h4>
            </div>

            {summary.entries.length === 0 ? (
              <p className="audit-drawer-empty">
                {t('auditDrawerNoDetails', { defaultValue: 'Không có dữ liệu chi tiết bổ sung.' })}
              </p>
            ) : isChangedFieldsList ? (
              <ul className="audit-drawer-fields-list">
                {summary.entries.map((entry) => (
                  <li key={entry.key} className="audit-drawer-field-item">
                    <span className="audit-drawer-field-name">{entry.value}</span>
                    {entry.rawKey && entry.rawKey !== entry.value ? (
                      <code className="audit-drawer-field-raw">{entry.rawKey}</code>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <dl className="audit-drawer-kv-list">
                {summary.entries.map((entry) => (
                  <div key={entry.key} className="audit-drawer-kv-row">
                    <dt>{entry.label}</dt>
                    <dd>
                      <span className={`audit-detail-chip tone-${entry.tone || 'neutral'}`}>
                        {entry.value}
                      </span>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          {summary.rawPrettyJson ? (
            <section className="audit-drawer-section">
              <details className="audit-drawer-raw-details">
                <summary>
                  <span className="audit-drawer-raw-summary-left">
                    <Code2 size={14} aria-hidden="true" />
                    <span>{t('auditDrawerRawJson', { defaultValue: 'Dữ liệu gốc (JSON)' })}</span>
                  </span>
                </summary>
                <div className="audit-drawer-raw-box">
                  <button
                    type="button"
                    className="audit-drawer-raw-copy"
                    onClick={() => void handleCopy('json', summary.rawPrettyJson || '', 'JSON')}
                  >
                    {copiedKey === 'json' ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedKey === 'json' ? t('copied', { defaultValue: 'Đã chép' }) : t('copyJson', { defaultValue: 'Sao chép JSON' })}</span>
                  </button>
                  <pre>
                    <code>{summary.rawPrettyJson}</code>
                  </pre>
                </div>
              </details>
            </section>
          ) : null}
        </div>
      </aside>
    </div>,
    document.body,
  )
}
