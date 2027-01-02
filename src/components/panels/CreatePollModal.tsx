import '../../styles/core/forward-modal-redesign.css'
import React, { useEffect, useMemo, useState } from 'react'
import { X, Plus, Trash2, Clock, Users, CheckSquare, EyeOff, ListPlus, Loader2 } from 'lucide-react'
import type { MessagePoll } from '../../types'
import { useTranslation } from 'react-i18next'

type CreatePollModalProps = {
  onClose: () => void
  onSubmit: (pollData: Omit<MessagePoll, 'id' | 'totalVotes' | 'isClosed'>) => void
}

const POLL_QUESTION_MIN = 2
const POLL_QUESTION_MAX = 200
const POLL_OPTION_MAX = 100
const POLL_MAX_OPTIONS = 10

function toLocalDateTimeInputValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function CreatePollModal({ onClose, onSubmit }: CreatePollModalProps) {
  const { t } = useTranslation('panels')
  const [question, setQuestion] = useState('')
  const [options, setOptions] = useState([{ id: '1', text: '' }, { id: '2', text: '' }])
  const [allowMultipleAnswers, setAllowMultipleAnswers] = useState(false)
  const [isAnonymous, setIsAnonymous] = useState(false)
  const [hideResultsUntilEnd, setHideResultsUntilEnd] = useState(false)
  const [endTimeValue, setEndTimeValue] = useState('')
  const [hasEndTime, setHasEndTime] = useState(false)
  const [isExiting, setIsExiting] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [touchedQuestion, setTouchedQuestion] = useState(false)
  const [touchedOptions, setTouchedOptions] = useState<Record<string, boolean>>({})
  const [touchedEndTime, setTouchedEndTime] = useState(false)

  const handleClose = () => {
    setIsExiting(true)
    setTimeout(() => {
      onClose()
    }, 140)
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !isSubmitting && !isExiting) {
        event.preventDefault()
        handleClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isSubmitting, isExiting])

  const validation = useMemo(() => {
    const trimmedQuestion = question.trim()
    let questionError = ''
    if (!trimmedQuestion) {
      questionError = t('pollQuestionRequired', { defaultValue: 'Vui lòng nhập câu hỏi bình chọn.' })
    } else if (trimmedQuestion.length < POLL_QUESTION_MIN) {
      questionError = t('pollQuestionMinLen', {
        min: POLL_QUESTION_MIN,
        defaultValue: `Câu hỏi phải có ít nhất ${POLL_QUESTION_MIN} ký tự.`,
      })
    } else if (trimmedQuestion.length > POLL_QUESTION_MAX) {
      questionError = t('pollQuestionMaxLen', {
        max: POLL_QUESTION_MAX,
        defaultValue: `Câu hỏi không được vượt quá ${POLL_QUESTION_MAX} ký tự.`,
      })
    }

    const optionErrors: Record<string, string> = {}
    const normalizedCounts = new Map<string, number>()
    const validOptions: Array<{ id: string; text: string }> = []

    for (const opt of options) {
      const trimmed = opt.text.trim()
      if (!trimmed) continue
      validOptions.push(opt)
      const key = trimmed.toLocaleLowerCase()
      normalizedCounts.set(key, (normalizedCounts.get(key) || 0) + 1)
    }

    let hasDuplicate = false
    for (const opt of options) {
      const trimmed = opt.text.trim()
      if (trimmed.length > POLL_OPTION_MAX) {
        optionErrors[opt.id] = t('pollOptionMaxLen', {
          max: POLL_OPTION_MAX,
          defaultValue: `Lựa chọn không được vượt quá ${POLL_OPTION_MAX} ký tự.`,
        })
      } else if (trimmed && (normalizedCounts.get(trimmed.toLocaleLowerCase()) || 0) > 1) {
        optionErrors[opt.id] = t('pollOptionDuplicate', {
          defaultValue: 'Các lựa chọn không được trùng nhau.',
        })
        hasDuplicate = true
      }
    }

    let optionsSummaryError = ''
    if (validOptions.length < 2) {
      optionsSummaryError = t('pollOptionsMinCount', {
        defaultValue: 'Vui lòng nhập ít nhất 2 lựa chọn hợp lệ.',
      })
    } else if (hasDuplicate) {
      optionsSummaryError = t('pollOptionDuplicate', {
        defaultValue: 'Các lựa chọn không được trùng nhau.',
      })
    }

    let endTimeError = ''
    let parsedEndIso: string | undefined
    if (hasEndTime) {
      if (!endTimeValue) {
        endTimeError = t('pollEndTimeRequired', {
          defaultValue: 'Vui lòng chọn thời gian đóng bình chọn.',
        })
      } else {
        const parsedEnd = new Date(endTimeValue)
        if (Number.isNaN(parsedEnd.getTime()) || parsedEnd.getTime() <= Date.now()) {
          endTimeError = t('pollEndTimeInvalid', {
            defaultValue: 'Thời gian kết thúc phải ở tương lai',
          })
        } else {
          parsedEndIso = parsedEnd.toISOString()
        }
      }
    }

    const isValid =
      !questionError &&
      !optionsSummaryError &&
      Object.keys(optionErrors).length === 0 &&
      !endTimeError

    return {
      isValid,
      validOptions,
      questionError,
      optionErrors,
      optionsSummaryError,
      endTimeError,
      parsedEndIso,
    }
  }, [question, options, hasEndTime, endTimeValue, t])

  const canSubmit = validation.isValid && !isSubmitting && !isExiting

  const handleAddOption = () => {
    if (options.length >= POLL_MAX_OPTIONS) return
    setOptions([...options, { id: Math.random().toString(36).substring(7), text: '' }])
  }

  const handleRemoveOption = (id: string) => {
    if (options.length <= 2) return
    setOptions(options.filter((opt) => opt.id !== id))
    setTouchedOptions((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  const handleOptionChange = (id: string, text: string) => {
    setTouchedOptions((prev) => ({ ...prev, [id]: true }))
    setOptions(options.map((opt) => (opt.id === id ? { ...opt, text } : opt)))
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitAttempted(true)
    if (!canSubmit) return

    setIsSubmitting(true)
    setIsExiting(true)
    setTimeout(() => {
      onSubmit({
        question: question.trim(),
        options: validation.validOptions.map((opt) => ({
          id: Math.random().toString(36).substring(7),
          text: opt.text.trim(),
          voterIds: [],
        })),
        allowMultipleAnswers,
        isAnonymous,
        hideResultsUntilEnd,
        endTime: validation.parsedEndIso,
      })
    }, 140)
  }

  const showQuestionError = (touchedQuestion || submitAttempted) && Boolean(validation.questionError)
  const anyOptionTouched = options.some((opt) => touchedOptions[opt.id])
  const showOptionsSummaryError =
    (submitAttempted || (anyOptionTouched && options.filter((o) => o.text.trim()).length < 2)) &&
    Boolean(validation.optionsSummaryError)
  const showEndTimeError =
    hasEndTime && (touchedEndTime || submitAttempted) && Boolean(validation.endTimeError)

  return (
    <div
      className={`forward-dialog-backdrop ${isExiting ? 'is-exiting' : ''}`}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
          handleClose()
        }
      }}
    >
      <section aria-modal="true" className={`forward-dialog create-poll-dialog ${isExiting ? 'is-exiting' : ''}`} role="dialog" style={{ border: '1px solid var(--border-color)', boxShadow: '0 24px 48px -12px rgba(0, 0, 0, 0.3)' }}>
        <header style={{ flexShrink: 0, padding: '20px 24px', background: 'var(--chat-theme-color, var(--accent-color, #0f9f8e))', color: 'white', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ background: 'rgba(255, 255, 255, 0.2)', padding: '8px', borderRadius: '10px' }}>
              <ListPlus size={20} color="white" />
            </div>
            <strong style={{ fontSize: '18px', fontWeight: 600 }}>{t('createPollTitle')}</strong>
          </div>
          <button onClick={handleClose} disabled={isSubmitting} title={t('closeBtn')} type="button" style={{ background: 'transparent', border: 'none', color: 'white', cursor: isSubmitting ? 'not-allowed' : 'pointer', padding: '4px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: 0.85, transition: 'opacity 0.2s' }} onMouseOver={(e) => e.currentTarget.style.opacity = '1'} onMouseOut={(e) => e.currentTarget.style.opacity = '0.85'}>
            <X size={20} />
          </button>
        </header>

        <form className="create-poll-dialog__form" onSubmit={handleSubmit} noValidate>
          <div className="create-poll-dialog__body">
            <div className="poll-input-group" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <label htmlFor="poll-question-input" style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-color)' }}>
                {t('pollQuestionLabel')}
              </label>
              <input
                id="poll-question-input"
                autoFocus
                maxLength={POLL_QUESTION_MAX}
                placeholder={t('pollQuestionPlaceholder')}
                value={question}
                aria-invalid={showQuestionError}
                onChange={(e) => {
                  setTouchedQuestion(true)
                  setQuestion(e.target.value)
                }}
                onBlur={(e) => {
                  setTouchedQuestion(true)
                  e.target.style.borderColor = validation.questionError ? '#ef4444' : 'transparent'
                  e.target.style.background = 'var(--input-bg)'
                }}
                style={{
                  width: '100%',
                  padding: '14px 16px',
                  borderRadius: '12px',
                  border: showQuestionError ? '2px solid #ef4444' : '2px solid transparent',
                  background: 'var(--input-bg)',
                  fontSize: '15px',
                  outline: 'none',
                  transition: 'all 0.2s',
                  boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.05)',
                }}
                onFocus={(e) => {
                  e.target.style.borderColor = showQuestionError ? '#ef4444' : 'var(--chat-theme-color, var(--accent-color, #0f9f8e))'
                  e.target.style.background = 'var(--background-color)'
                }}
              />
              {showQuestionError ? (
                <small role="alert" style={{ color: '#ef4444', fontSize: '12.5px', fontWeight: 500 }}>
                  {validation.questionError}
                </small>
              ) : null}
            </div>

            <div className="poll-options-group" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <label style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-color)' }}>
                {t('pollOptionsLabel')}
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {options.map((opt, index) => {
                  const optErr = validation.optionErrors[opt.id]
                  const showOptErr = (touchedOptions[opt.id] || submitAttempted) && Boolean(optErr)
                  return (
                    <div key={opt.id} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', animation: 'fadeIn 0.3s ease-out' }}>
                        <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: 'var(--input-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 600, color: 'var(--subtle)', flexShrink: 0 }}>
                          {index + 1}
                        </div>
                        <input
                          maxLength={POLL_OPTION_MAX}
                          placeholder={t('pollOptionPlaceholder', { number: index + 1 })}
                          value={opt.text}
                          aria-invalid={showOptErr}
                          onChange={(e) => handleOptionChange(opt.id, e.target.value)}
                          style={{
                            flex: 1,
                            padding: '12px 16px',
                            borderRadius: '12px',
                            border: showOptErr ? '2px solid #ef4444' : '2px solid transparent',
                            background: 'var(--input-bg)',
                            fontSize: '14px',
                            outline: 'none',
                            transition: 'all 0.2s',
                          }}
                          onFocus={(e) => {
                            e.target.style.borderColor = showOptErr ? '#ef4444' : 'var(--chat-theme-color, var(--accent-color, #0f9f8e))'
                            e.target.style.background = 'var(--background-color)'
                          }}
                          onBlur={(e) => {
                            setTouchedOptions((prev) => ({ ...prev, [opt.id]: true }))
                            e.target.style.borderColor = optErr ? '#ef4444' : 'transparent'
                            e.target.style.background = 'var(--input-bg)'
                          }}
                        />
                        {options.length > 2 ? (
                          <button
                            type="button"
                            onClick={() => handleRemoveOption(opt.id)}
                            title={t('removeOption')}
                            style={{ background: 'transparent', border: 'none', color: 'var(--danger-color, #ef4444)', cursor: 'pointer', padding: '8px', borderRadius: '8px', display: 'flex', opacity: 0.72, transition: 'all 0.2s' }}
                            onMouseOver={(e) => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.background = 'rgba(239, 68, 68, 0.12)' }}
                            onMouseOut={(e) => { e.currentTarget.style.opacity = '0.72'; e.currentTarget.style.background = 'transparent' }}
                          >
                            <Trash2 size={18} />
                          </button>
                        ) : null}
                      </div>
                      {showOptErr ? (
                        <small role="alert" style={{ color: '#ef4444', fontSize: '12px', fontWeight: 500, marginLeft: '38px' }}>
                          {optErr}
                        </small>
                      ) : null}
                    </div>
                  )
                })}
              </div>
              {showOptionsSummaryError && !Object.keys(validation.optionErrors).length ? (
                <small role="alert" style={{ color: '#ef4444', fontSize: '12.5px', fontWeight: 500 }}>
                  {validation.optionsSummaryError}
                </small>
              ) : null}
              {options.length < POLL_MAX_OPTIONS ? (
                <button
                  type="button"
                  onClick={handleAddOption}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    color: 'var(--chat-theme-color, var(--accent-color, #0f9f8e))',
                    background: 'color-mix(in srgb, var(--chat-theme-color, var(--accent-color, #0f9f8e)) 10%, transparent)',
                    border: '1px dashed var(--chat-theme-color, var(--accent-color, #0f9f8e))',
                    padding: '12px',
                    borderRadius: '12px',
                    cursor: 'pointer',
                    marginTop: '4px',
                    fontWeight: 600,
                    fontSize: '14px',
                    justifyContent: 'center',
                    transition: 'all 0.2s',
                  }}
                  onMouseOver={(e) => {
                    e.currentTarget.style.background = 'var(--chat-theme-color, var(--accent-color, #0f9f8e))'
                    e.currentTarget.style.color = 'white'
                  }}
                  onMouseOut={(e) => {
                    e.currentTarget.style.background = 'color-mix(in srgb, var(--chat-theme-color, var(--accent-color, #0f9f8e)) 10%, transparent)'
                    e.currentTarget.style.color = 'var(--chat-theme-color, var(--accent-color, #0f9f8e))'
                  }}
                >
                  <Plus size={18} />
                  <span>{t('addPollOption')}</span>
                </button>
              ) : null}
            </div>

            <div className="poll-settings-group" style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px', background: 'var(--input-bg)', padding: '16px', borderRadius: '16px', border: '1px solid var(--border-color)' }}>
              <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', padding: '4px 0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <CheckSquare size={18} style={{ color: 'var(--chat-theme-color, var(--accent-color, #0f9f8e))' }} />
                  <span style={{ fontSize: '14px', fontWeight: 500 }}>{t('allowMultipleAnswers')}</span>
                </div>
                <div className={`cp-toggle ${allowMultipleAnswers ? 'is-active' : ''}`} style={{ width: '40px', height: '24px', borderRadius: '12px', background: allowMultipleAnswers ? 'var(--chat-theme-color, var(--accent-color, #0f9f8e))' : 'var(--border-color)', position: 'relative', transition: 'all 0.3s' }}>
                  <input type="checkbox" checked={allowMultipleAnswers} onChange={(e) => setAllowMultipleAnswers(e.target.checked)} style={{ opacity: 0, position: 'absolute', width: '100%', height: '100%', cursor: 'pointer', margin: 0, zIndex: 2 }} />
                  <div style={{ position: 'absolute', top: '2px', left: allowMultipleAnswers ? '18px' : '2px', width: '20px', height: '20px', borderRadius: '50%', background: 'white', transition: 'all 0.3s', boxShadow: '0 2px 4px rgba(0,0,0,0.2)' }} />
                </div>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', padding: '4px 0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Users size={18} style={{ color: '#06b6d4' }} />
                  <span style={{ fontSize: '14px', fontWeight: 500 }}>{t('anonymousPoll')}</span>
                </div>
                <div className={`cp-toggle ${isAnonymous ? 'is-active' : ''}`} style={{ width: '40px', height: '24px', borderRadius: '12px', background: isAnonymous ? 'var(--chat-theme-color, var(--accent-color, #0f9f8e))' : 'var(--border-color)', position: 'relative', transition: 'all 0.3s' }}>
                  <input type="checkbox" checked={isAnonymous} onChange={(e) => setIsAnonymous(e.target.checked)} style={{ opacity: 0, position: 'absolute', width: '100%', height: '100%', cursor: 'pointer', margin: 0, zIndex: 2 }} />
                  <div style={{ position: 'absolute', top: '2px', left: isAnonymous ? '18px' : '2px', width: '20px', height: '20px', borderRadius: '50%', background: 'white', transition: 'all 0.3s', boxShadow: '0 2px 4px rgba(0,0,0,0.2)' }} />
                </div>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', padding: '4px 0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <EyeOff size={18} style={{ color: '#f59e0b' }} />
                  <span style={{ fontSize: '14px', fontWeight: 500 }}>{t('hideResultsUntilEnd')}</span>
                </div>
                <div className={`cp-toggle ${hideResultsUntilEnd ? 'is-active' : ''}`} style={{ width: '40px', height: '24px', borderRadius: '12px', background: hideResultsUntilEnd ? 'var(--chat-theme-color, var(--accent-color, #0f9f8e))' : 'var(--border-color)', position: 'relative', transition: 'all 0.3s' }}>
                  <input type="checkbox" checked={hideResultsUntilEnd} onChange={(e) => setHideResultsUntilEnd(e.target.checked)} style={{ opacity: 0, position: 'absolute', width: '100%', height: '100%', cursor: 'pointer', margin: 0, zIndex: 2 }} />
                  <div style={{ position: 'absolute', top: '2px', left: hideResultsUntilEnd ? '18px' : '2px', width: '20px', height: '20px', borderRadius: '50%', background: 'white', transition: 'all 0.3s', boxShadow: '0 2px 4px rgba(0,0,0,0.2)' }} />
                </div>
              </label>

              <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '12px', marginTop: '4px' }}>
                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', padding: '4px 0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Clock size={18} style={{ color: '#ef4444' }} />
                    <span style={{ fontSize: '14px', fontWeight: 500 }}>{t('setPollEndTime')}</span>
                  </div>
                  <div className={`cp-toggle ${hasEndTime ? 'is-active' : ''}`} style={{ width: '40px', height: '24px', borderRadius: '12px', background: hasEndTime ? 'var(--chat-theme-color, var(--accent-color, #0f9f8e))' : 'var(--border-color)', position: 'relative', transition: 'all 0.3s' }}>
                    <input
                      type="checkbox"
                      checked={hasEndTime}
                      onChange={(e) => {
                        const checked = e.target.checked
                        setHasEndTime(checked)
                        setTouchedEndTime(false)
                        if (!checked) setEndTimeValue('')
                      }}
                      style={{ opacity: 0, position: 'absolute', width: '100%', height: '100%', cursor: 'pointer', margin: 0, zIndex: 2 }}
                    />
                    <div style={{ position: 'absolute', top: '2px', left: hasEndTime ? '18px' : '2px', width: '20px', height: '20px', borderRadius: '50%', background: 'white', transition: 'all 0.3s', boxShadow: '0 2px 4px rgba(0,0,0,0.2)' }} />
                  </div>
                </label>
                {hasEndTime ? (
                  <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '6px', animation: 'fadeIn 0.3s ease-out' }}>
                    <input
                      type="datetime-local"
                      value={endTimeValue}
                      aria-invalid={showEndTimeError}
                      onChange={(e) => {
                        setTouchedEndTime(true)
                        setEndTimeValue(e.target.value)
                      }}
                      onBlur={() => setTouchedEndTime(true)}
                      style={{
                        width: '100%',
                        padding: '12px',
                        borderRadius: '12px',
                        border: showEndTimeError ? '2px solid #ef4444' : '2px solid var(--chat-theme-color, var(--accent-color, #0f9f8e))',
                        background: 'var(--background-color)',
                        color: 'var(--text-color)',
                        fontSize: '14px',
                        outline: 'none',
                      }}
                      min={toLocalDateTimeInputValue(new Date(Date.now() + 5 * 60000))}
                    />
                    {showEndTimeError ? (
                      <small role="alert" style={{ color: '#ef4444', fontSize: '12.5px', fontWeight: 500 }}>
                        {validation.endTimeError}
                      </small>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          <div className="create-poll-dialog__footer">
            <button
              type="button"
              onClick={handleClose}
              disabled={isSubmitting}
              style={{
                flex: 1,
                padding: '12px',
                borderRadius: '12px',
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.38)',
                cursor: isSubmitting ? 'not-allowed' : 'pointer',
                color: '#ef4444',
                fontWeight: 600,
                fontSize: '15px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '7px',
                transition: 'all 0.2s',
                opacity: isSubmitting ? 0.6 : 1,
              }}
              onMouseOver={(e) => {
                if (isSubmitting) return
                e.currentTarget.style.background = 'rgba(239, 68, 68, 0.22)'
                e.currentTarget.style.borderColor = 'rgba(239, 68, 68, 0.62)'
              }}
              onMouseOut={(e) => {
                e.currentTarget.style.background = 'rgba(239, 68, 68, 0.12)'
                e.currentTarget.style.borderColor = 'rgba(239, 68, 68, 0.38)'
              }}
            >
              <X size={17} aria-hidden="true" />
              <span>{t('cancelBtn')}</span>
            </button>
            <button
              type="submit"
              data-modal-confirm="true"
              disabled={!canSubmit}
              style={{
                flex: 2,
                padding: '12px',
                borderRadius: '12px',
                background: canSubmit
                  ? 'var(--chat-theme-color, var(--accent-color, #0f9f8e))'
                  : 'rgba(148, 163, 184, 0.24)',
                color: canSubmit ? '#ffffff' : 'rgba(148, 163, 184, 0.9)',
                border: canSubmit ? '1px solid transparent' : '1px solid rgba(148, 163, 184, 0.28)',
                cursor: isSubmitting ? 'wait' : canSubmit ? 'pointer' : 'not-allowed',
                fontWeight: 600,
                fontSize: '15px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                boxShadow: canSubmit
                  ? '0 4px 12px color-mix(in srgb, var(--chat-theme-color, var(--accent-color, #0f9f8e)) 28%, transparent)'
                  : 'none',
                transition: 'all 0.2s',
                opacity: canSubmit ? 1 : 0.72,
              }}
              onMouseOver={(e) => {
                if (canSubmit) e.currentTarget.style.transform = 'translateY(-1px)'
              }}
              onMouseOut={(e) => {
                e.currentTarget.style.transform = 'translateY(0)'
              }}
            >
              {isSubmitting ? (
                <Loader2 size={18} className="animate-spin" aria-hidden="true" />
              ) : (
                <ListPlus size={18} aria-hidden="true" />
              )}
              <span>{t('createPollTitle')}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

