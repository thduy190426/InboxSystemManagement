import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { Check, Columns3, Lock, RotateCcw, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ColumnVisibilityDef } from '../../../hooks/ui/useVisibleColumns'

type AdminColumnVisibilityMenuProps = {
  columns: readonly ColumnVisibilityDef[]
  isVisible: (key: string) => boolean
  onToggle: (key: string) => void
  onShowAll: () => void
  visibleCount: number
  totalCount: number
  hasHiddenColumns: boolean
  disabled?: boolean
  align?: 'left' | 'right'
  className?: string
}

export function AdminColumnVisibilityMenu({
  columns,
  isVisible,
  onToggle,
  onShowAll,
  visibleCount,
  totalCount,
  hasHiddenColumns,
  disabled = false,
  align = 'right',
  className = '',
}: AdminColumnVisibilityMenuProps) {
  const { t } = useTranslation('admin')
  const [open, setOpen] = useState(false)
  const [openUp, setOpenUp] = useState(false)
  const [menuMaxHeight, setMenuMaxHeight] = useState<number | undefined>(undefined)
  const [isMobileSheet, setIsMobileSheet] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const openedByKeyboardRef = useRef(false)
  const triggerId = useId()
  const menuId = useId()

  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined' || !triggerRef.current) return undefined

    const updateLayout = () => {
      const mobile = window.innerWidth <= 640
      setIsMobileSheet(mobile)
      if (mobile || !triggerRef.current) {
        setOpenUp(false)
        setMenuMaxHeight(undefined)
        return
      }
      const rect = triggerRef.current.getBoundingClientRect()
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0
      const margin = 12
      const spaceBelow = Math.max(0, viewportHeight - rect.bottom - margin)
      const spaceAbove = Math.max(0, rect.top - margin)
      const estimatedHeight = Math.min(380, columns.length * 40 + 92)
      const shouldOpenUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow
      setOpenUp(shouldOpenUp)
      const available = shouldOpenUp ? spaceAbove : spaceBelow
      setMenuMaxHeight(Math.max(180, Math.min(400, Math.floor(available))))
    }

    updateLayout()
    window.addEventListener('resize', updateLayout)
    window.addEventListener('scroll', updateLayout, true)
    return () => {
      window.removeEventListener('resize', updateLayout)
      window.removeEventListener('scroll', updateLayout, true)
    }
  }, [columns.length, open])

  useEffect(() => {
    if (!open) return undefined

    if (openedByKeyboardRef.current) {
      openedByKeyboardRef.current = false
      requestAnimationFrame(() => {
        const firstEnabled = menuRef.current?.querySelector<HTMLButtonElement>(
          '[role="menuitemcheckbox"]:not(:disabled)',
        )
        firstEnabled?.focus()
      })
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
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

  const focusMenuItems = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitemcheckbox"]:not(:disabled)',
      ) ?? [],
    )

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!open) {
        openedByKeyboardRef.current = true
        setOpen(true)
      } else {
        focusMenuItems()[0]?.focus()
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (!open) {
        openedByKeyboardRef.current = true
      }
    }
  }

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      setOpen(false)
      return
    }
    const items = focusMenuItems()
    if (items.length === 0) return
    const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement)

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      items[(currentIdx + 1 + items.length) % items.length]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      items[(currentIdx - 1 + items.length) % items.length]?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      items[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      items[items.length - 1]?.focus()
    }
  }

  const ariaLabel = t('columnsHiddenAria', {
    visible: visibleCount,
    total: totalCount,
    defaultValue: `Tùy chỉnh cột hiển thị (${visibleCount}/${totalCount})`,
  })

  return (
    <div
      ref={rootRef}
      className={`admin-col-vis${className ? ` ${className}` : ''}`}
    >
      <button
        id={triggerId}
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={ariaLabel}
        title={ariaLabel}
        className={`btn-secondary audit-btn admin-col-vis__trigger${open ? ' is-open' : ''}${hasHiddenColumns ? ' has-hidden' : ''}`}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev)
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        <Columns3 size={15} aria-hidden="true" />
        <span className="admin-col-vis__trigger-label">
          {t('columnsBtn', { defaultValue: 'Cột' })}
        </span>
        {hasHiddenColumns ? (
          <span className="admin-col-vis__badge" aria-hidden="true">
            {visibleCount}/{totalCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <>
          {isMobileSheet ? (
            <div
              className="admin-col-vis__backdrop"
              aria-hidden="true"
              onClick={() => {
                setOpen(false)
                triggerRef.current?.focus()
              }}
            />
          ) : null}
          <div
            id={menuId}
            ref={menuRef}
            role="menu"
            aria-labelledby={triggerId}
            className={`admin-col-vis__menu${align === 'right' ? ' is-align-right' : ''}${openUp ? ' is-open-up' : ''}${isMobileSheet ? ' is-mobile-sheet' : ''}`}
            style={!isMobileSheet && menuMaxHeight ? { maxHeight: `${menuMaxHeight}px` } : undefined}
            onKeyDown={handleMenuKeyDown}
          >
            <div className="admin-col-vis__header">
              <div className="admin-col-vis__title-wrap">
                <strong className="admin-col-vis__title">
                  {t('columnsMenuTitle', { defaultValue: 'Cột hiển thị' })}
                </strong>
                <span className="admin-col-vis__count">
                  {visibleCount}/{totalCount}
                </span>
              </div>
              <div className="admin-col-vis__header-actions">
                <button
                  type="button"
                  className="admin-col-vis__reset"
                  disabled={!hasHiddenColumns}
                  onClick={() => onShowAll()}
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>{t('columnsShowAllBtn', { defaultValue: 'Hiện tất cả' })}</span>
                </button>
                {isMobileSheet ? (
                  <button
                    type="button"
                    className="admin-col-vis__close"
                    aria-label={t('closeBtn', { defaultValue: 'Đóng' })}
                    onClick={() => {
                      setOpen(false)
                      triggerRef.current?.focus()
                    }}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>

            <div className="admin-col-vis__list">
              {columns.map((col) => {
                const checked = col.locked ? true : isVisible(col.key)
                const isLastVisible = !col.locked && checked && visibleCount <= 1
                const itemDisabled = Boolean(col.locked || isLastVisible)
                return (
                  <button
                    key={col.key}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={checked}
                    disabled={itemDisabled}
                    className={`admin-col-vis__item${checked ? ' is-checked' : ''}${col.locked ? ' is-locked' : ''}`}
                    onClick={() => {
                      if (!itemDisabled) onToggle(col.key)
                    }}
                  >
                    <span className="admin-col-vis__checkbox" aria-hidden="true">
                      {checked ? <Check size={12} strokeWidth={2.8} /> : null}
                    </span>
                    <span className="admin-col-vis__item-label">{col.label}</span>
                    {col.locked ? (
                      <span
                        className="admin-col-vis__lock"
                        title={t('columnsAlwaysShown', { defaultValue: 'Luôn hiển thị' })}
                      >
                        <Lock size={11} aria-hidden="true" />
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>

            {isMobileSheet ? (
              <div className="admin-col-vis__footer">
                <button
                  type="button"
                  className="btn-primary admin-col-vis__done-btn"
                  onClick={() => {
                    setOpen(false)
                    triggerRef.current?.focus()
                  }}
                >
                  {t('columnsCloseBtn', { defaultValue: 'Xong' })}
                </button>
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  )
}
