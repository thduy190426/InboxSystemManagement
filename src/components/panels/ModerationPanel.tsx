import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import { HardDrive, Plus, ShieldCheck, X } from 'lucide-react'
import { useModerationSettings } from '../../hooks/useModerationSettings'

export function ModerationPanel({ pushToast }: { pushToast?: (text: string, tone?: 'info' | 'error') => void }) {
  const { t } = useTranslation('panels')
  const { settings, updateSettings } = useModerationSettings()
  const [bannedWordsInput, setBannedWordsInput] = useState('')
  const [blockedFileInput, setBlockedFileInput] = useState('')
  const [maxSizeInput, setMaxSizeInput] = useState<number>(settings.maxAttachmentSizeMB || 10)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    setMaxSizeInput(settings.maxAttachmentSizeMB || 10)
  }, [settings.maxAttachmentSizeMB])

  const saveModerationPatch = async (
    patch: Parameters<typeof updateSettings>[0],
    successMessage?: string,
  ) => {
    setIsSaving(true)
    try {
      await updateSettings(patch)
      if (successMessage) {
        pushToast?.(successMessage, 'info')
      }
      return true
    } catch (error) {
      pushToast?.(
        error instanceof Error ? error.message : t('moderationSaveErr', { defaultValue: 'Không thể lưu cấu hình kiểm duyệt!' }),
        'error',
      )
      return false
    } finally {
      setIsSaving(false)
    }
  }

  const handleAddBannedWord = async () => {
    const candidates = bannedWordsInput
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
    if (candidates.length === 0) return

    const uniqueNew = candidates.filter((word, idx) => candidates.indexOf(word) === idx && !settings.bannedWords.includes(word))
    if (uniqueNew.length === 0) {
      pushToast?.(t('keywordExistsErr'), 'error')
      return
    }

    const ok = await saveModerationPatch(
      { bannedWords: [...settings.bannedWords, ...uniqueNew] },
      t('keywordAdded'),
    )
    if (ok) {
      setBannedWordsInput('')
    }
  }

  const handleRemoveBannedWord = async (word: string) => {
    await saveModerationPatch(
      { bannedWords: settings.bannedWords.filter((w) => w !== word) },
      t('keywordRemoved', { defaultValue: 'Đã xóa từ khóa cấm' }),
    )
  }

  const handleAddBlockedFile = async () => {
    const candidates = blockedFileInput
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
      .map((ext) => (ext.startsWith('.') ? ext : `.${ext}`))
    if (candidates.length === 0) return

    const uniqueNew = candidates.filter((ext, idx) => candidates.indexOf(ext) === idx && !settings.blockedFileTypes.includes(ext))
    if (uniqueNew.length === 0) {
      pushToast?.(t('formatExistsErr'), 'error')
      return
    }

    const ok = await saveModerationPatch(
      { blockedFileTypes: [...settings.blockedFileTypes, ...uniqueNew] },
      t('formatAdded'),
    )
    if (ok) {
      setBlockedFileInput('')
    }
  }

  const handleRemoveBlockedFile = async (ext: string) => {
    await saveModerationPatch(
      { blockedFileTypes: settings.blockedFileTypes.filter((e) => e !== ext) },
      t('formatRemoved', { defaultValue: 'Đã xóa định dạng tệp chặn' }),
    )
  }

  const handleSaveMaxSize = async () => {
    const normalized = Math.min(100, Math.max(1, Math.round(Number(maxSizeInput) || 10)))
    setMaxSizeInput(normalized)
    await saveModerationPatch(
      { maxAttachmentSizeMB: normalized },
      t('maxSizeUpdated', { defaultValue: 'Đã cập nhật giới hạn dung lượng tệp ({{size}} MB)', size: normalized }),
    )
  }

  return (
    <div className="admin-content-section moderation-section">
      <div className="section-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
        <h2>
          <ShieldCheck size={18} />
          {t('modPanelTitle')}
        </h2>
        <div className="section-actions" style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: 'var(--muted)' }}>
            <HardDrive size={15} />
            <span>{t('maxAttachmentSizeLabel', { defaultValue: 'Tệp tối đa (MB)' })}</span>
            <input
              type="number"
              min={1}
              max={100}
              disabled={isSaving}
              value={maxSizeInput}
              onChange={(e) => setMaxSizeInput(Number(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  void handleSaveMaxSize()
                }
              }}
              style={{ width: '68px', padding: '6px 8px', borderRadius: '8px', background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border-color)' }}
            />
            <button
              type="button"
              disabled={isSaving || maxSizeInput === settings.maxAttachmentSizeMB}
              onClick={() => void handleSaveMaxSize()}
              className="btn-secondary"
              style={{ padding: '6px 10px', fontSize: '12.5px' }}
            >
              {t('saveBtn', { defaultValue: 'Lưu' })}
            </button>
          </label>

          <select
            aria-label={t('modPanelTitle')}
            disabled={isSaving}
            value={settings.bannedWordAction}
            onChange={(e) => {
              const nextAction = e.target.value as 'mask' | 'block'
              void saveModerationPatch(
                { bannedWordAction: nextAction },
                t('modActionUpdated', { defaultValue: 'Đã cập nhật chế độ xử lý từ khóa cấm' }),
              )
            }}
            style={{ height: '38px', minHeight: '38px', padding: '0 12px', lineHeight: '36px', borderRadius: '8px', background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border-color)', boxSizing: 'border-box' }}
          >
            <option value="mask">{t('actionMask')}</option>
            <option value="block">{t('actionBlock')}</option>
          </select>
        </div>
      </div>

      {!settings.autoModeration ? (
        <div className="admin-edit-note" style={{ margin: '16px 24px 0' }}>
          {t('autoModerationPausedNote', { defaultValue: 'Lưu ý: Tự động kiểm duyệt hiện đang TẮT trong tab Nhật ký & Cài đặt. Từ khóa và đuôi tệp chặn chỉ áp dụng lại khi bật lại Tự động kiểm duyệt.' })}
        </div>
      ) : null}

      <div className="moderation-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: '20px', padding: '20px 24px 24px', minWidth: 0 }}>
        <div className="moderation-card" style={{ minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', background: 'var(--surface-hover)', padding: '16px', borderRadius: '12px', border: '1px solid var(--line)' }}>
          <h3>{t('bannedWordsTitle')}</h3>
          <p style={{ fontSize: '14px', color: 'var(--muted)', marginBottom: '16px' }}>{t('bannedWordsDesc')}</p>

          <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
            <input
              type="text"
              disabled={isSaving}
              value={bannedWordsInput}
              onChange={(e) => setBannedWordsInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleAddBannedWord()}
              placeholder={t('keywordPlaceholder')}
              style={{ flex: 1, minWidth: 0, padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--surface)', color: 'var(--text)' }}
            />
            <button onClick={() => void handleAddBannedWord()} disabled={isSaving} type="button" className="primary-button" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '8px 14px', borderRadius: '8px', background: 'var(--accent-color)', color: 'white', border: 'none', cursor: 'pointer', flexShrink: 0, fontWeight: 600 }}>
              <Plus size={16} aria-hidden="true" />
              {t('addBtn')}
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {settings.bannedWords.map((word) => (
              <span key={word} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'var(--surface)', padding: '4px 8px', borderRadius: '6px', fontSize: '13px', border: '1px solid var(--border-color)' }}>
                {word}
                <button
                  type="button"
                  disabled={isSaving}
                  aria-label={`${t('deleteTitle', { defaultValue: 'Xóa' })} ${word}`}
                  onClick={() => void handleRemoveBannedWord(word)}
                  style={{ display: 'inline-flex', alignItems: 'center', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--error-color)' }}
                >
                  <X size={14} />
                </button>
              </span>
            ))}
            {settings.bannedWords.length === 0 && <span style={{ color: 'var(--muted)', fontSize: '14px' }}>{t('noKeywords')}</span>}
          </div>
        </div>

        <div className="moderation-card" style={{ minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', background: 'var(--surface-hover)', padding: '16px', borderRadius: '12px', border: '1px solid var(--line)' }}>
          <h3>{t('blockedFilesTitle')}</h3>
          <p style={{ fontSize: '14px', color: 'var(--muted)', marginBottom: '16px' }}>{t('blockedFilesDesc')}</p>

          <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
            <input
              type="text"
              disabled={isSaving}
              value={blockedFileInput}
              onChange={(e) => setBlockedFileInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleAddBlockedFile()}
              placeholder={t('formatPlaceholder')}
              style={{ flex: 1, minWidth: 0, padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--surface)', color: 'var(--text)' }}
            />
            <button onClick={() => void handleAddBlockedFile()} disabled={isSaving} type="button" className="primary-button" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '8px 14px', borderRadius: '8px', background: 'var(--accent-color)', color: 'white', border: 'none', cursor: 'pointer', flexShrink: 0, fontWeight: 600 }}>
              <Plus size={16} aria-hidden="true" />
              {t('addBtn')}
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {settings.blockedFileTypes.map((ext) => (
              <span key={ext} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'var(--surface)', padding: '4px 8px', borderRadius: '6px', fontSize: '13px', border: '1px solid var(--border-color)' }}>
                {ext}
                <button
                  type="button"
                  disabled={isSaving}
                  aria-label={`${t('deleteTitle', { defaultValue: 'Xóa' })} ${ext}`}
                  onClick={() => void handleRemoveBlockedFile(ext)}
                  style={{ display: 'inline-flex', alignItems: 'center', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--error-color)' }}
                >
                  <X size={14} />
                </button>
              </span>
            ))}
            {settings.blockedFileTypes.length === 0 && <span style={{ color: 'var(--muted)', fontSize: '14px' }}>{t('noFormats')}</span>}
          </div>
        </div>
      </div>
    </div>
  )
}
