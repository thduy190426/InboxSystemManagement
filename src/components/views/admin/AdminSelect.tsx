import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { Check, ChevronDown } from 'lucide-react'

export type AdminSelectOption = {
  value: string
  label: string
}

type AdminSelectProps = {
  value: string
  onChange: (value: string) => void
  options: AdminSelectOption[]
  ariaLabel: string
  icon?: ReactNode
  disabled?: boolean
  align?: 'left' | 'right'
  placement?: 'auto' | 'top' | 'bottom'
  className?: string
  triggerClassName?: string
  menuClassName?: string
}

export function AdminSelect({
  value,
  onChange,
  options,
  ariaLabel,
  icon,
  disabled = false,
  align = 'left',
  placement = 'auto',
  className = '',
  triggerClassName = '',
  menuClassName = '',
}: AdminSelectProps) {
  const [open, setOpen] = useState(false)
  const [openUp, setOpenUp] = useState(placement === 'top')
  const [menuMaxHeight, setMenuMaxHeight] = useState<number | undefined>(undefined)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const currentIndex = Math.max(
    0,
    options.findIndex((item) => item.value === value),
  )
  const selected = options[currentIndex] ?? options[0]

  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined' || !triggerRef.current) return undefined

    const updatePlacement = () => {
      if (!triggerRef.current) return
      const rect = triggerRef.current.getBoundingClientRect()
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0
      const margin = 12
      const spaceBelow = Math.max(0, viewportHeight - rect.bottom - margin)
      const spaceAbove = Math.max(0, rect.top - margin)
      const estimatedHeight = Math.min(320, options.length * 40 + 16)

      const shouldOpenUp =
        placement === 'top'
          ? true
          : placement === 'bottom'
            ? false
            : spaceBelow < estimatedHeight && spaceAbove > spaceBelow

      setOpenUp(shouldOpenUp)
      const availableSpace = shouldOpenUp ? spaceAbove : spaceBelow
      setMenuMaxHeight(Math.max(120, Math.min(320, Math.floor(availableSpace))))
    }

    updatePlacement()
    window.addEventListener('resize', updatePlacement)
    window.addEventListener('scroll', updatePlacement, true)
    return () => {
      window.removeEventListener('resize', updatePlacement)
      window.removeEventListener('scroll', updatePlacement, true)
    }
  }, [open, options.length, placement])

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

  const alignClass = align === 'right' ? ' is-align-right' : ''

  return (
    <div
      className={`composer-privacy-picker admin-toolbar-select-picker${className ? ` ${className}` : ''}`}
      ref={rootRef}
    >
      <button
        type="button"
        ref={triggerRef}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className={`composer-privacy-select composer-privacy-trigger admin-toolbar-select-trigger${open ? ' is-open' : ''}${triggerClassName ? ` ${triggerClassName}` : ''}`}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev)
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        {icon ? <span className="admin-toolbar-select-icon">{icon}</span> : null}
        <span className="admin-toolbar-select-value">{selected?.label}</span>
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={`composer-privacy-chevron${open ? ' is-rotated' : ''}`}
        />
      </button>

      {open ? (
        <div
          ref={menuRef}
          aria-label={ariaLabel}
          className={`composer-privacy-menu admin-toolbar-select-menu${alignClass}${openUp ? ' is-open-up' : ''}${menuClassName ? ` ${menuClassName}` : ''}`}
          role="listbox"
          style={menuMaxHeight ? { maxHeight: `${menuMaxHeight}px` } : undefined}
        >
          {options.map((option) => {
            const isSelected = option.value === selected?.value
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`composer-privacy-option${isSelected ? ' is-selected' : ''}`}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                  triggerRef.current?.focus()
                }}
              >
                <span className="composer-privacy-option-label">{option.label}</span>
                {isSelected ? (
                  <Check size={14} className="composer-privacy-check" aria-hidden="true" />
                ) : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
