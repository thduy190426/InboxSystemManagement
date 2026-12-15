import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react'
import { RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  OTP_LENGTH,
  applyOtpBackspace,
  applyOtpPaste,
  applyOtpSlotInput,
  getOtpSlotDigits,
  sanitizeOtpCode,
} from '../../utils/otpUtils'

type OtpCodeInputProps = {
  idPrefix: string
  value: string
  onChange: (nextCode: string) => void
  disabled?: boolean
  hasError?: boolean
  autoFocus?: boolean
  describedBy?: string
}

/**
 * 6-digit segmented OTP input supporting paste distribution, backspace stepping,
 * and Left/Right/Home/End keyboard navigation with a single focus ring per slot.
 */
export function OtpCodeInput({
  idPrefix,
  value,
  onChange,
  disabled = false,
  hasError = false,
  autoFocus = false,
  describedBy,
}: OtpCodeInputProps) {
  const { t } = useTranslation('auth')
  const inputRefs = useRef<Array<HTMLInputElement | null>>([])

  const sanitized = sanitizeOtpCode(value)
  const digits = getOtpSlotDigits(sanitized)

  function focusSlot(index: number) {
    const clamped = Math.max(0, Math.min(OTP_LENGTH - 1, index))
    inputRefs.current[clamped]?.focus()
    inputRefs.current[clamped]?.select()
  }

  function handleSlotChange(index: number, raw: string) {
    const { nextValue, nextFocusIndex } = applyOtpSlotInput(sanitized, index, raw)
    onChange(nextValue)
    if (nextFocusIndex !== index) {
      focusSlot(nextFocusIndex)
    }
  }

  function handleSlotKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace') {
      event.preventDefault()
      const { nextValue, nextFocusIndex } = applyOtpBackspace(sanitized, index)
      onChange(nextValue)
      if (nextFocusIndex !== index) {
        focusSlot(nextFocusIndex)
      }
      return
    }

    if (event.key === 'Delete') {
      event.preventDefault()
      const next = [...digits]
      next[index] = ''
      onChange(next.join(''))
      return
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      focusSlot(index - 1)
      return
    }

    if (event.key === 'ArrowRight') {
      event.preventDefault()
      focusSlot(index + 1)
      return
    }

    if (event.key === 'Home') {
      event.preventDefault()
      focusSlot(0)
      return
    }

    if (event.key === 'End') {
      event.preventDefault()
      focusSlot(OTP_LENGTH - 1)
    }
  }

  function handleSlotPaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    const result = applyOtpPaste(sanitized, index, event.clipboardData.getData('text'))
    if (!result) return
    event.preventDefault()
    onChange(result.nextValue)
    focusSlot(result.nextFocusIndex)
  }

  return (
    <div className="auth-otp-widget">
      <div
        className={`auth-otp-grid${hasError ? ' is-error' : ''}`}
        role="group"
        aria-label={t('verifyAccount.otpGroupAria', { defaultValue: 'Ô nhập mã xác thực 6 chữ số' })}
        aria-describedby={describedBy}
      >
        {digits.map((digit, index) => (
          <input
            key={`${idPrefix}-${index}`}
            ref={(el) => {
              inputRefs.current[index] = el
            }}
            id={index === 0 ? idPrefix : `${idPrefix}-${index}`}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={index === 0 ? OTP_LENGTH : 1}
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            autoFocus={autoFocus && index === 0}
            aria-label={t('verifyAccount.digitAria', {
              index: index + 1,
              defaultValue: `Chữ số OTP ${index + 1} trên 6`,
            })}
            className={`auth-otp-slot${digit ? ' is-filled' : ''}`}
            disabled={disabled}
            value={digit}
            onChange={(e) => handleSlotChange(index, e.target.value)}
            onKeyDown={(e) => handleSlotKeyDown(index, e)}
            onPaste={(e) => handleSlotPaste(index, e)}
            onFocus={(e) => e.currentTarget.select()}
          />
        ))}
      </div>

      <div className="auth-otp-meta-row">
        <span className={`auth-otp-progress${sanitized.length === OTP_LENGTH ? ' is-complete' : ''}`}>
          {t('verifyAccount.digitsProgress', {
            filled: sanitized.length,
            defaultValue: `${sanitized.length}/6 chữ số`,
          })}
        </span>
        {sanitized.length > 0 && !disabled ? (
          <button
            type="button"
            className="auth-otp-clear-btn"
            onClick={() => {
              onChange('')
              focusSlot(0)
            }}
          >
            <RotateCcw size={12} />
            <span>{t('verifyAccount.clearOtp', { defaultValue: 'Xóa mã' })}</span>
          </button>
        ) : null}
      </div>
    </div>
  )
}
