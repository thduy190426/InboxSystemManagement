import { useCallback, useEffect, useRef, useState } from 'react'

export type ResizableColumnConfig = {
  key: string
  defaultWidth: number
  minWidth?: number
  maxWidth?: number
  resizable?: boolean
}

const STORAGE_PREFIX = 'admin_table_col_widths_'
const DEFAULT_MIN_WIDTH = 80
const DEFAULT_MAX_WIDTH = 680

function clampWidth(value: number, minWidth: number, maxWidth: number): number {
  return Math.min(maxWidth, Math.max(minWidth, Math.round(value)))
}

function buildDefaultWidths(columns: readonly ResizableColumnConfig[]): Record<string, number> {
  const result: Record<string, number> = {}
  for (const col of columns) {
    result[col.key] = col.defaultWidth
  }
  return result
}

function loadSavedWidths(
  tableKey: string,
  columns: readonly ResizableColumnConfig[],
): Record<string, number> {
  const defaults = buildDefaultWidths(columns)
  if (typeof window === 'undefined') return defaults

  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${tableKey}`)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return defaults

    for (const col of columns) {
      if (col.resizable === false) continue
      const saved = parsed[col.key]
      if (typeof saved === 'number' && Number.isFinite(saved)) {
        const minW = col.minWidth ?? DEFAULT_MIN_WIDTH
        const maxW = col.maxWidth ?? DEFAULT_MAX_WIDTH
        defaults[col.key] = clampWidth(saved, minW, maxW)
      }
    }
  } catch {
    // Ignore malformed persisted column widths
  }
  return defaults
}

export function useResizableColumns(
  tableKey: string,
  columns: readonly ResizableColumnConfig[],
) {
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>(() =>
    loadSavedWidths(tableKey, columns),
  )
  const [resizingKey, setResizingKey] = useState<string | null>(null)
  const columnsRef = useRef(columns)
  columnsRef.current = columns
  const widthsRef = useRef(columnWidths)
  widthsRef.current = columnWidths

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${tableKey}`, JSON.stringify(columnWidths))
    } catch {
      // Ignore storage quota errors
    }
  }, [tableKey, columnWidths])

  const resetColumnWidth = useCallback((key: string) => {
    const col = columnsRef.current.find((item) => item.key === key)
    if (!col) return
    setColumnWidths((prev) => ({
      ...prev,
      [key]: col.defaultWidth,
    }))
  }, [])

  const startResize = useCallback(
    (key: string, event: React.PointerEvent<HTMLElement>) => {
      const col = columnsRef.current.find((item) => item.key === key)
      if (!col || col.resizable === false) return

      event.preventDefault()
      event.stopPropagation()

      const startX = event.clientX
      const thEl = event.currentTarget.closest('th')
      const measuredWidth = thEl ? thEl.getBoundingClientRect().width : undefined
      const initialWidth = widthsRef.current[key] ?? measuredWidth ?? col.defaultWidth
      const minW = col.minWidth ?? DEFAULT_MIN_WIDTH
      const maxW = col.maxWidth ?? DEFAULT_MAX_WIDTH

      setResizingKey(key)
      document.body.classList.add('admin-col-resizing')

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const deltaX = moveEvent.clientX - startX
        const nextWidth = clampWidth(initialWidth + deltaX, minW, maxW)
        setColumnWidths((prev) => {
          if (prev[key] === nextWidth) return prev
          return { ...prev, [key]: nextWidth }
        })
      }

      const stopResize = () => {
        setResizingKey(null)
        document.body.classList.remove('admin-col-resizing')
        window.removeEventListener('pointermove', handlePointerMove)
        window.removeEventListener('pointerup', stopResize)
        window.removeEventListener('pointercancel', stopResize)
      }

      window.addEventListener('pointermove', handlePointerMove)
      window.addEventListener('pointerup', stopResize)
      window.addEventListener('pointercancel', stopResize)
    },
    [],
  )

  return {
    columnWidths,
    resizingKey,
    startResize,
    resetColumnWidth,
  }
}
