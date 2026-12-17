import type { PointerEvent } from 'react'
import type { ResizableColumnConfig } from '../../../hooks/ui/useResizableColumns'

type AdminColGroupProps = {
  columns: readonly ResizableColumnConfig[]
  columnWidths: Record<string, number>
}

export function AdminColGroup({ columns, columnWidths }: AdminColGroupProps) {
  return (
    <colgroup className="admin-table-colgroup">
      {columns.map((col) => (
        <col
          key={col.key}
          style={{ width: `${columnWidths[col.key] ?? col.defaultWidth}px` }}
        />
      ))}
    </colgroup>
  )
}

type AdminColResizerProps = {
  columnKey: string
  isResizing: boolean
  onStartResize: (key: string, event: PointerEvent<HTMLElement>) => void
  onResetWidth: (key: string) => void
}

export function AdminColResizer({
  columnKey,
  isResizing,
  onStartResize,
  onResetWidth,
}: AdminColResizerProps) {
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      className={`admin-col-resizer${isResizing ? ' is-resizing' : ''}`}
      onPointerDown={(e) => onStartResize(columnKey, e)}
      onDoubleClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onResetWidth(columnKey)
      }}
      onClick={(e) => e.stopPropagation()}
    />
  )
}
