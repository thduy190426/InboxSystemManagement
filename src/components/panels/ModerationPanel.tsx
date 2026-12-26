import { useTranslation } from 'react-i18next'
import { useEffect, useId, useMemo, useState } from 'react'
import { HardDrive, Plus, ShieldCheck, X } from 'lucide-react'
import { useModerationSettings } from '../../hooks/useModerationSettings'
import {
  BANNED_WORDS_MAX_COUNT,
  BANNED_WORD_MAX_LENGTH,
  BANNED_WORD_MIN_LENGTH,
  BLOCKED_EXT_MAX_COUNT,
  BLOCKED_EXT_MAX_LENGTH,
  validateBannedWordsInput,
  validateBlockedExtensionsInput,
} from '../../utils/moderationValidation'
import { AdminSelect } from '../views/admin/AdminSelect'

export function ModerationPanel({ pushToast }: { pushToast?: (text: string, tone?: 'info' | 'error') => void }) {
  const { t } = useTranslation('panels')
  const { settings, updateSettings } = useModerationSettings()
  const fieldId = useId()
  const [bannedWordsInput, setBannedWordsInput] = useState('')
  const [bannedWordsDirty, setBannedWordsDirty] = useState(false)
  const [blockedFileInput, setBlockedFileInput] = useState('')
  const [blockedFileDirty, setBlockedFileDirty] = useState(false)
  const [maxSizeInput, setMaxSizeInput] = useState<number>(settings.maxAttachmentSizeMB || 10)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    setMaxSizeInput(settings.maxAttachmentSizeMB || 10)
  }, [settings.maxAttachmentSizeMB])

  const bannedValidation = useMemo(
    () => validateBannedWordsInput(bannedWordsInput, settings.bannedWords),
    [bannedWordsInput, settings.bannedWords],
  )

  const blockedValidation = useMemo(
    () => validateBlockedExtensionsInput(blockedFileInput, settings.blockedFileTypes),
    [blockedFileInput, settings.blockedFileTypes],
  )

  const getBannedErrorText = (): string | null => {
    if (!bannedWordsDirty || bannedValidation.isValid || bannedValidation.reason === 'empty') {
      return null
    }
    switch (bannedValidation.reason) {
      case 'too_short':
        return t('keywordMinLengthErr', {
          min: BANNED_WORD_MIN_LENGTH,
          defaultValue: `Mỗi từ khóa phải có ít nhất ${BANNED_WORD_MIN_LENGTH} ký tự!`,
        })
      case 'too_long':
        return t('keywordMaxLengthErr', {
          max: BANNED_WORD_MAX_LENGTH,
          defaultValue: `Mỗi từ khóa tối đa ${BANNED_WORD_MAX_LENGTH} ký tự!`,
        })
      case 'invalid_format':
        return t('keywordInvalidErr', {
          defaultValue: 'Từ khóa không hợp lệ (phải chứa chữ cái hoặc chữ số)!',
        })
      case 'duplicate':
        return t('keywordExistsErr')
      case 'limit_exceeded':
        return t('keywordLimitErr', {
          max: BANNED_WORDS_MAX_COUNT,
          current: settings.bannedWords.length,
          defaultValue: `Tối đa ${BANNED_WORDS_MAX_COUNT} từ khóa cấm (hiện có ${settings.bannedWords.length}/${BANNED_WORDS_MAX_COUNT})!`,
        })
      default:
        return null
    }
  }

  const getBlockedFileErrorText = (): string | null => {
    if (!blockedFileDirty || blockedValidation.isValid || blockedValidation.reason === 'empty') {
      return null
    }
    switch (blockedValidation.reason) {
      case 'too_long':
        return t('formatMaxLengthErr', {
          max: BLOCKED_EXT_MAX_LENGTH,
          defaultValue: `Đuôi tệp tối đa ${BLOCKED_EXT_MAX_LENGTH} ký tự!`,
        })
      case 'invalid_format':
        return t('formatInvalidErr', {
          max: BLOCKED_EXT_MAX_LENGTH,
          defaultValue: `Định dạng tệp không hợp lệ (chỉ gồm chữ và số, vd: .exe, .bat, tối đa ${BLOCKED_EXT_MAX_LENGTH} ký tự)!`,
        })
      case 'duplicate':
        return t('formatExistsErr')
      case 'limit_exceeded':
        return t('formatLimitErr', {
          max: BLOCKED_EXT_MAX_COUNT,
          current: settings.blockedFileTypes.length,
          defaultValue: `Tối đa ${BLOCKED_EXT_MAX_COUNT} định dạng tệp chặn (hiện có ${settings.blockedFileTypes.length}/${BLOCKED_EXT_MAX_COUNT})!`,
        })
      default:
        return null
    }
  }

  const bannedErrorText = getBannedErrorText()
  const blockedFileErrorText = getBlockedFileErrorText()
  const canAddBannedWord = !isSaving && bannedValidation.isValid
  const canAddBlockedFile = !isSaving && blockedValidation.isValid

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
    if (!canAddBannedWord) return
    const ok = await saveModerationPatch(
      { bannedWords: [...settings.bannedWords, ...bannedValidation.normalizedItems] },
      t('keywordAdded'),
    )
    if (ok) {
      setBannedWordsInput('')
      setBannedWordsDirty(false)
    }
  }

  const handleRemoveBannedWord = async (word: string) => {
    await saveModerationPatch(
      { bannedWords: settings.bannedWords.filter((w) => w !== word) },
      t('keywordRemoved', { defaultValue: 'Đã xóa từ khóa cấm' }),
    )
  }

  const handleAddBlockedFile = async () => {
    if (!canAddBlockedFile) return
    const ok = await saveModerationPatch(
      { blockedFileTypes: [...settings.blockedFileTypes, ...blockedValidation.normalizedItems] },
      t('formatAdded'),
    )
    if (ok) {
      setBlockedFileInput('')
      setBlockedFileDirty(false)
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

          <AdminSelect
            ariaLabel={t('modPanelTitle')}
            disabled={isSaving}
            align="right"
            value={settings.bannedWordAction}
            onChange={(nextAction) => {
              void saveModerationPatch(
                { bannedWordAction: nextAction as 'mask' | 'block' },
                t('modActionUpdated', { defaultValue: 'Đã cập nhật chế độ xử lý từ khóa cấm' }),
              )
            }}
            options={[
              { value: 'mask', label: t('actionMask') },
              { value: 'block', label: t('actionBlock') },
            ]}
          />
        </div>
      </div>

      {!settings.autoModeration ? (
        <div className="admin-edit-note" style={{ margin: '16px 24px 0' }}>
          {t('autoModerationPausedNote', { defaultValue: 'Lưu ý: Tự động kiểm duyệt hiện đang TẮT trong tab Nhật ký & Cài đặt. Từ khóa và đuôi tệp chặn chỉ áp dụng lại khi bật lại Tự động kiểm duyệt.' })}
        </div>
      ) : null}

      <div className="moderation-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: '20px', padding: '20px 24px 24px', minWidth: 0 }}>
        <div className="moderation-card">
          <div className="moderation-card-head">
            <h3>{t('bannedWordsTitle')}</h3>
            <span className="moderation-card-count">
              {settings.bannedWords.length}/{BANNED_WORDS_MAX_COUNT}
            </span>
          </div>
          <p className="moderation-card-desc">{t('bannedWordsDesc')}</p>

          <div className="moderation-input-group">
            <div className="moderation-input-row">
              <input
                type="text"
                disabled={isSaving}
                value={bannedWordsInput}
                onChange={(e) => {
                  const next = e.target.value
                  setBannedWordsInput(next)
                  setBannedWordsDirty(next.length > 0)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && canAddBannedWord) {
                    e.preventDefault()
                    void handleAddBannedWord()
                  }
                }}
                placeholder={t('keywordPlaceholder')}
                aria-label={t('bannedWordsTitle')}
                aria-invalid={Boolean(bannedErrorText)}
                aria-describedby={bannedErrorText ? `${fieldId}-banned-err` : undefined}
                className={`moderation-text-input${bannedErrorText ? ' is-invalid' : ''}`}
              />
              <button
                onClick={() => void handleAddBannedWord()}
                disabled={!canAddBannedWord}
                type="button"
                className={`moderation-add-btn${canAddBannedWord ? ' is-ready' : ''}`}
              >
                <Plus size={16} aria-hidden="true" />
                <span>{t('addBtn')}</span>
              </button>
            </div>
            {bannedErrorText ? (
              <span id={`${fieldId}-banned-err`} className="moderation-field-error" role="alert">
                {bannedErrorText}
              </span>
            ) : null}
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

        <div className="moderation-card">
          <div className="moderation-card-head">
            <h3>{t('blockedFilesTitle')}</h3>
            <span className="moderation-card-count">
              {settings.blockedFileTypes.length}/{BLOCKED_EXT_MAX_COUNT}
            </span>
          </div>
          <p className="moderation-card-desc">{t('blockedFilesDesc')}</p>

          <div className="moderation-input-group">
            <div className="moderation-input-row">
              <input
                type="text"
                disabled={isSaving}
                value={blockedFileInput}
                onChange={(e) => {
                  const next = e.target.value
                  setBlockedFileInput(next)
                  setBlockedFileDirty(next.length > 0)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && canAddBlockedFile) {
                    e.preventDefault()
                    void handleAddBlockedFile()
                  }
                }}
                placeholder={t('formatPlaceholder')}
                aria-label={t('blockedFilesTitle')}
                aria-invalid={Boolean(blockedFileErrorText)}
                aria-describedby={blockedFileErrorText ? `${fieldId}-blocked-err` : undefined}
                className={`moderation-text-input${blockedFileErrorText ? ' is-invalid' : ''}`}
              />
              <button
                onClick={() => void handleAddBlockedFile()}
                disabled={!canAddBlockedFile}
                type="button"
                className={`moderation-add-btn${canAddBlockedFile ? ' is-ready' : ''}`}
              >
                <Plus size={16} aria-hidden="true" />
                <span>{t('addBtn')}</span>
              </button>
            </div>
            {blockedFileErrorText ? (
              <span id={`${fieldId}-blocked-err`} className="moderation-field-error" role="alert">
                {blockedFileErrorText}
              </span>
            ) : null}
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
