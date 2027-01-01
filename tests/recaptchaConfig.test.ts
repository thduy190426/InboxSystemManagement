import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { resolveRecaptchaState } from '../src/utils/recaptchaConfig.ts'

describe('resolveRecaptchaState', () => {
  it('stays disabled when backend disables reCAPTCHA even if Vite env is set', () => {
    const state = resolveRecaptchaState({
      authConfig: { recaptchaEnabled: false, recaptchaMisconfigured: false },
      viteEnabled: 'true',
      siteKey: 'site-key-123',
    })
    assert.deepEqual(state, { status: 'disabled', siteKey: '' })
  })

  it('enables widget when backend enforces reCAPTCHA and site key is present even without VITE_RECAPTCHA_ENABLED', () => {
    const state = resolveRecaptchaState({
      authConfig: { recaptchaEnabled: true, recaptchaMisconfigured: false },
      viteEnabled: 'false',
      siteKey: '  site-key-123  ',
    })
    assert.deepEqual(state, { status: 'enabled', siteKey: 'site-key-123' })
  })

  it('reports missing_site_key instead of hiding widget when backend enforces reCAPTCHA without site key', () => {
    const state = resolveRecaptchaState({
      authConfig: { recaptchaEnabled: true, recaptchaMisconfigured: false },
      viteEnabled: 'true',
      siteKey: '   ',
    })
    assert.deepEqual(state, { status: 'misconfigured', reason: 'missing_site_key', siteKey: '' })
  })

  it('reports missing_secret when backend flags recaptchaMisconfigured', () => {
    const state = resolveRecaptchaState({
      authConfig: { recaptchaEnabled: false, recaptchaMisconfigured: true },
      viteEnabled: 'true',
      siteKey: 'site-key-123',
    })
    assert.deepEqual(state, { status: 'misconfigured', reason: 'missing_secret', siteKey: '' })
  })

  it('avoids flashing widget before /auth/config resolves unless VITE_RECAPTCHA_ENABLED is explicitly true', () => {
    assert.deepEqual(
      resolveRecaptchaState({ authConfig: undefined, viteEnabled: undefined, siteKey: 'site-key-123' }),
      { status: 'disabled', siteKey: '' },
    )
    assert.deepEqual(
      resolveRecaptchaState({ authConfig: undefined, viteEnabled: 'true', siteKey: 'site-key-123' }),
      { status: 'enabled', siteKey: 'site-key-123' },
    )
    assert.deepEqual(
      resolveRecaptchaState({ authConfig: undefined, viteEnabled: 'true', siteKey: '' }),
      { status: 'disabled', siteKey: '' },
    )
  })
})
