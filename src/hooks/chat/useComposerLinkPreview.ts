import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchLinkPreview, type LinkPreviewData } from '../../services/api/linkApi'
import { extractFirstUrl } from '../../utils/urlExtract'
import { toSafeHttpUrl } from '../../components/ui/LinkPreview'

export const LINK_PREVIEW_DEBOUNCE_MS = 500
export const LINK_PREVIEW_STALE_MS = 24 * 60 * 60 * 1000

export type ComposerLinkPreviewMetadata = {
  linkPreviewDisabled?: boolean
  linkPreview?: LinkPreviewData | null
}

export type ComposerLinkPreviewState = {
  firstUrl: string | null
  debouncedUrl: string | null
  preview: LinkPreviewData | null
  isLoading: boolean
  isDismissed: boolean
  dismiss: () => void
  reset: () => void
  getSubmitMetadata: (text?: string) => ComposerLinkPreviewMetadata | null
}

export function useComposerLinkPreview(
  draft: string,
  options: { disabled?: boolean; conversationId?: string } = {},
): ComposerLinkPreviewState {
  const { disabled = false, conversationId } = options
  const firstUrl = disabled ? null : extractFirstUrl(draft)
  const safeFirstUrl = firstUrl ? toSafeHttpUrl(firstUrl) : null

  const [debouncedUrl, setDebouncedUrl] = useState<string | null>(null)
  const [dismissedUrl, setDismissedUrl] = useState<string | null>(null)

  useEffect(() => {
    setDismissedUrl(null)
    setDebouncedUrl(null)
  }, [conversationId])

  useEffect(() => {
    if (!safeFirstUrl) {
      setDebouncedUrl(null)
      setDismissedUrl(null)
      return
    }
    if (dismissedUrl && dismissedUrl !== safeFirstUrl) {
      setDismissedUrl(null)
    }
    const timer = window.setTimeout(() => {
      setDebouncedUrl(safeFirstUrl)
    }, LINK_PREVIEW_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [safeFirstUrl, dismissedUrl])

  const isDismissed = Boolean(safeFirstUrl && dismissedUrl === safeFirstUrl)
  const activeFetchUrl = !disabled && debouncedUrl && !isDismissed ? debouncedUrl : null

  const { data: previewData, isLoading: isQueryLoading } = useQuery({
    queryKey: ['linkPreview', activeFetchUrl],
    queryFn: ({ signal }) => fetchLinkPreview(activeFetchUrl!, signal),
    enabled: Boolean(activeFetchUrl),
    staleTime: LINK_PREVIEW_STALE_MS,
    retry: 1,
    refetchOnWindowFocus: false,
  })

  const isWaitingDebounce = Boolean(safeFirstUrl && !isDismissed && debouncedUrl !== safeFirstUrl)
  const preview = activeFetchUrl ? previewData ?? null : null
  const isLoading = Boolean(safeFirstUrl && !isDismissed && (isWaitingDebounce || isQueryLoading))

  const latestRef = useRef({
    safeFirstUrl,
    dismissedUrl,
    preview,
    disabled,
  })
  latestRef.current = { safeFirstUrl, dismissedUrl, preview, disabled }

  const dismiss = useCallback(() => {
    if (safeFirstUrl) {
      setDismissedUrl(safeFirstUrl)
    }
  }, [safeFirstUrl])

  const reset = useCallback(() => {
    setDismissedUrl(null)
    setDebouncedUrl(null)
  }, [])

  const getSubmitMetadata = useCallback((textOverride?: string): ComposerLinkPreviewMetadata | null => {
    const snap = latestRef.current
    if (snap.disabled) return null
    const targetUrl = textOverride !== undefined ? extractFirstUrl(textOverride) : snap.safeFirstUrl
    const safeTargetUrl = targetUrl ? toSafeHttpUrl(targetUrl) : null
    if (!safeTargetUrl) return null
    if (snap.dismissedUrl && snap.dismissedUrl === safeTargetUrl) {
      return { linkPreviewDisabled: true }
    }
    if (snap.preview && snap.safeFirstUrl === safeTargetUrl) {
      return { linkPreview: snap.preview }
    }
    return null
  }, [])

  return {
    firstUrl: safeFirstUrl,
    debouncedUrl: activeFetchUrl,
    preview,
    isLoading,
    isDismissed,
    dismiss,
    reset,
    getSubmitMetadata,
  }
}
