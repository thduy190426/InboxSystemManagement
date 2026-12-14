import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Check, ChevronDown, Globe, Lock, Users } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PostPrivacy } from '../../types/timeline'

type PrivacyOption = {
  value: PostPrivacy
  label: string
  icon: typeof Globe
}

export function PostPrivacySelect({
  value,
  onChange,
  disabled = false,
  ariaLabel,
}: {
  value: PostPrivacy
  onChange: (value: PostPrivacy) => void
  disabled?: boolean
  ariaLabel: string
}) {
  const { t } = useTranslation('profile')
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const options: PrivacyOption[] = [
    { value: 'public', label: t('privacyPublic', { defaultValue: 'Công khai' }), icon: Globe },
    { value: 'friends', label: t('privacyFriends', { defaultValue: 'Bạn bè' }), icon: Users },
    { value: 'only_me', label: t('privacyOnlyMe', { defaultValue: 'Chỉ mình tôi' }), icon: Lock },
  ]

  const currentIndex = Math.max(
    0,
    options.findIndex((item) => item.value === value),
  )
  const selected = options[currentIndex] ?? options[0]
  const SelectedIcon = selected.icon

  useEffect(() => {
    if (!open) return undefined
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex = (currentIndex + delta + options.length) % options.length
      onChange(options[nextIndex].value)
    }
  }

  return (
    <div className="composer-privacy-picker" ref={rootRef}>
      <button
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className={`composer-privacy-select composer-privacy-trigger${open ? ' is-open' : ''}`}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        ref={triggerRef}
        type="button"
      >
        <SelectedIcon size={14} />
        <span>{selected.label}</span>
        <ChevronDown
          size={14}
          className={`composer-privacy-chevron${open ? ' is-rotated' : ''}`}
        />
      </button>

      {open && (
        <div aria-label={ariaLabel} className="composer-privacy-menu" role="listbox">
          {options.map((option) => {
            const OptionIcon = option.icon
            const isSelected = option.value === selected.value
            return (
              <button
                aria-selected={isSelected}
                className={`composer-privacy-option${isSelected ? ' is-selected' : ''}`}
                key={option.value}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                  triggerRef.current?.focus()
                }}
                role="option"
                type="button"
              >
                <OptionIcon size={14} />
                <span className="composer-privacy-option-label">{option.label}</span>
                {isSelected && <Check size={14} className="composer-privacy-check" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
