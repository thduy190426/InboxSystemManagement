import { useEffect, useRef, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import ReCAPTCHA from 'react-google-recaptcha'
import { useTranslation } from 'react-i18next'
import type { RecaptchaResolution } from '../../utils/recaptchaConfig'

export interface AuthRecaptchaFieldProps {
  state: RecaptchaResolution
  theme: 'light' | 'dark'
  language: string
  resetSignal?: number
  className?: string
  hintText?: string
  onTokenChange: (token: string | null) => void
}

export function AuthRecaptchaField({
  state,
  theme,
  language,
  resetSignal = 0,
  className,
  hintText,
  onTokenChange,
}: AuthRecaptchaFieldProps) {
  const { t } = useTranslation('auth')
  const recaptchaRef = useRef<ReCAPTCHA>(null)
  const [notice, setNotice] = useState<'expired' | 'error' | null>(null)
  const prevMountKeyRef = useRef(`${theme}-${language}`)
  const prevResetSignalRef = useRef(resetSignal)
  const mountKey = `${theme}-${language}`

  useEffect(() => {
    if (prevMountKeyRef.current !== mountKey) {
      prevMountKeyRef.current = mountKey
      setNotice(null)
      onTokenChange(null)
    }
  }, [mountKey, onTokenChange])

  useEffect(() => {
    if (prevResetSignalRef.current !== resetSignal) {
      prevResetSignalRef.current = resetSignal
      setNotice(null)
      recaptchaRef.current?.reset()
      onTokenChange(null)
    }
  }, [resetSignal, onTokenChange])

  if (state.status === 'disabled') {
    return null
  }

  if (state.status === 'misconfigured') {
    const message =
      state.reason === 'missing_site_key'
        ? t('recaptcha.missingSiteKey', {
            defaultValue:
              'Máy chủ yêu cầu reCAPTCHA nhưng thiếu VITE_RECAPTCHA_SITE_KEY ở frontend. Vui lòng kiểm tra cấu hình.',
          })
        : t('recaptcha.missingSecret', {
            defaultValue:
              'reCAPTCHA đang bật nhưng máy chủ thiếu RECAPTCHA_SECRET_KEY. Vui lòng thử lại sau.',
          })

    return (
      <div className={`auth-recaptcha-block${className ? ` ${className}` : ''}`}>
        <div className="auth-error-notice auth-recaptcha-notice" role="alert">
          <AlertCircle size={16} />
          <span>{message}</span>
        </div>
      </div>
    )
  }

  return (
    <div className={`auth-recaptcha-block${className ? ` ${className}` : ''}`}>
      {hintText ? <p className="auth-recaptcha-hint">{hintText}</p> : null}
      <div className="auth-recaptcha-wrap">
        <ReCAPTCHA
          key={mountKey}
          ref={recaptchaRef}
          sitekey={state.siteKey}
          theme={theme}
          hl={language}
          onChange={(token) => {
            if (token) setNotice(null)
            onTokenChange(token)
          }}
          onExpired={() => {
            setNotice('expired')
            onTokenChange(null)
          }}
          onErrored={() => {
            setNotice('error')
            onTokenChange(null)
          }}
        />
      </div>
      {notice ? (
        <div className="auth-error-notice auth-recaptcha-notice" role="alert">
          <AlertCircle size={16} />
          <span>
            {notice === 'expired'
              ? t('recaptcha.expired', {
                  defaultValue: 'Mã xác minh reCAPTCHA đã hết hạn. Vui lòng xác nhận lại.',
                })
              : t('recaptcha.error', {
                  defaultValue: 'Không thể tải reCAPTCHA. Kiểm tra kết nối mạng hoặc thử tải lại trang.',
                })}
          </span>
        </div>
      ) : null}
    </div>
  )
}
