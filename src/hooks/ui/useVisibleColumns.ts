import { useCallback, useEffect, useMemo, useState } from 'react'

export type ColumnVisibilityDef = {
  key: string
  label: string
  locked?: boolean
}

const STORAGE_PREFIX = 'inbox-admin-hidden-cols:'

function readStoredHiddenKeys(storageKey: string, allowedKeys: ReadonlySet<string>, lockedKeys: ReadonlySet<string>, fallback: readonly string[]): string[] {
  if (typeof window === 'undefined') return [...fallback]
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${storageKey}`)
    if (!raw) return [...fallback]
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return [...fallback]
    return parsed.filter(
      (key): key is string =>
        typeof key === 'string' && allowedKeys.has(key) && !lockedKeys.has(key),
    )
  } catch {
    return [...fallback]
  }
}

export function useVisibleColumns<T extends { key: string }>(
  storageKey: string,
  allColumns: readonly T[],
  lockedKeys: readonly string[] = [],
  defaultHiddenKeys: readonly string[] = [],
) {
  const lockedKeyStr = lockedKeys.join(',')
  const defaultHiddenStr = defaultHiddenKeys.join(',')
  const allowedKeyStr = allColumns.map((col) => col.key).join(',')

  const allowedSet = useMemo(() => new Set(allColumns.map((col) => col.key)), [allowedKeyStr])
  const lockedSet = useMemo(() => new Set(lockedKeys), [lockedKeyStr])
  const sanitizedDefaults = useMemo(
    () => defaultHiddenKeys.filter((k) => allowedSet.has(k) && !lockedSet.has(k)),
    [allowedSet, lockedSet, defaultHiddenStr],
  )

  const [hiddenList, setHiddenList] = useState<string[]>(() =>
    readStoredHiddenKeys(storageKey, allowedSet, lockedSet, sanitizedDefaults),
  )

  useEffect(() => {
    try {
      const cleaned = hiddenList.filter((k) => allowedSet.has(k) && !lockedSet.has(k))
      if (cleaned.length === 0) {
        window.localStorage.removeItem(`${STORAGE_PREFIX}${storageKey}`)
      } else {
        window.localStorage.setItem(`${STORAGE_PREFIX}${storageKey}`, JSON.stringify(cleaned))
      }
    } catch {
      // Ignore storage quota or private-mode restrictions.
    }
  }, [allowedSet, hiddenList, lockedSet, storageKey])

  const hiddenSet = useMemo(() => new Set(hiddenList), [hiddenList])

  const isVisible = useCallback(
    (key: string) => lockedSet.has(key) || !hiddenSet.has(key),
    [hiddenSet, lockedSet],
  )

  const visibleColumns = useMemo(
    () => allColumns.filter((col) => isVisible(col.key)),
    [allColumns, isVisible],
  )

  const toggleColumn = useCallback(
    (key: string) => {
      if (!allowedSet.has(key) || lockedSet.has(key)) return
      setHiddenList((prev) => {
        const next = new Set(prev)
        if (next.has(key)) {
          next.delete(key)
        } else {
          // Ensure at least one column always remains visible.
          const remainingVisible = allColumns.filter(
            (col) => col.key !== key && (lockedSet.has(col.key) || !next.has(col.key)),
          ).length
          if (remainingVisible === 0) return prev
          next.add(key)
        }
        return Array.from(next)
      })
    },
    [allColumns, allowedSet, lockedSet],
  )

  const showAllColumns = useCallback(() => {
    setHiddenList([])
  }, [])

  const resetColumns = useCallback(() => {
    setHiddenList(sanitizedDefaults)
  }, [sanitizedDefaults])

  const totalCount = allColumns.length
  const visibleCount = visibleColumns.length
  const hasHiddenColumns = hiddenList.length > 0

  return {
    hiddenColumns: hiddenSet,
    visibleColumns,
    isVisible,
    toggleColumn,
    showAllColumns,
    resetColumns,
    totalCount,
    visibleCount,
    hasHiddenColumns,
  }
}
