export type RecaptchaAuthConfig = {
  recaptchaEnabled?: boolean
  recaptchaMisconfigured?: boolean
} | null | undefined

export type RecaptchaResolution =
  | { status: 'disabled'; siteKey: '' }
  | { status: 'enabled'; siteKey: string }
  | { status: 'misconfigured'; reason: 'missing_secret' | 'missing_site_key'; siteKey: '' }

export function resolveRecaptchaState(params: {
  authConfig?: RecaptchaAuthConfig
  viteEnabled?: string | boolean
  siteKey?: string
}): RecaptchaResolution {
  const normalizedSiteKey = String(params.siteKey ?? '').trim()
  const isViteFlagTrue =
    params.viteEnabled === true || String(params.viteEnabled ?? '').trim().toLowerCase() === 'true'

  if (params.authConfig?.recaptchaMisconfigured) {
    return { status: 'misconfigured', reason: 'missing_secret', siteKey: '' }
  }

  if (params.authConfig && typeof params.authConfig.recaptchaEnabled === 'boolean') {
    if (!params.authConfig.recaptchaEnabled) {
      return { status: 'disabled', siteKey: '' }
    }
    if (!normalizedSiteKey) {
      return { status: 'misconfigured', reason: 'missing_site_key', siteKey: '' }
    }
    return { status: 'enabled', siteKey: normalizedSiteKey }
  }

  if (isViteFlagTrue && normalizedSiteKey) {
    return { status: 'enabled', siteKey: normalizedSiteKey }
  }

  return { status: 'disabled', siteKey: '' }
}
