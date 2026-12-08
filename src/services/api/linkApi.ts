import { requestJson } from './apiClient'

export interface LinkPreviewData {
  url: string
  title?: string
  siteName?: string
  description?: string
  mediaType?: string
  contentType?: string
  images?: string[]
  videos?: { url: string; secureUrl?: string; type?: string; width?: string; height?: string }[]
  favicons?: string[]
}

export async function fetchLinkPreview(
  url: string,
  signal?: AbortSignal,
): Promise<LinkPreviewData | null> {
  const response = await requestJson<{ success: boolean; data: LinkPreviewData | null }>(
    `/link-preview?url=${encodeURIComponent(url)}`,
    { signal },
  )
  if (response.success && response.data) {
    return response.data
  }
  return null
}
