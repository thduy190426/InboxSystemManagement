import { useState, useEffect, useRef } from 'react'
import { Check, Clock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { storyApi } from '../../services/api/storyApi'
import type { PollStats, SliderStats } from '../../types'

interface InteractivePollProps {
  storyId?: string
  overlayId?: string
  pollData: {
    question: string
    options: [string, string]
  }
  isStudioPreview?: boolean
  disabled?: boolean
}

export function InteractivePollWidget({
  storyId,
  overlayId,
  pollData,
  isStudioPreview = false,
  disabled = false,
}: InteractivePollProps) {
  const { t } = useTranslation('story')
  const [stats, setStats] = useState<PollStats | null>(null)
  const [isVoting, setIsVoting] = useState(false)

  useEffect(() => {
    if (!storyId || isStudioPreview) return
    let active = true
    storyApi.getPollStats(storyId, overlayId)
      .then(res => {
        if (active && res.success && res.pollStats) {
          setStats(res.pollStats)
        }
      })
      .catch(err => console.warn('[InteractivePoll] Stats fetch error:', err))
    return () => { active = false }
  }, [storyId, overlayId, isStudioPreview])

  const handleVote = async (e: React.MouseEvent, optionIdx: 0 | 1) => {
    e.stopPropagation()
    if (isStudioPreview || disabled || !storyId || isVoting) return

    setIsVoting(true)
    try {
      const res = await storyApi.votePoll(storyId, optionIdx, overlayId)
      if (res.success && res.pollStats) {
        setStats(res.pollStats)
      }
    } catch (err) {
      console.warn('[InteractivePoll] Vote error:', err)
    } finally {
      setIsVoting(false)
    }
  }

  const hasVoted = stats?.myVote !== null && stats?.myVote !== undefined
  const optA = pollData.options[0] || t('pollDefaultYes', { defaultValue: 'Có' })
  const optB = pollData.options[1] || t('pollDefaultNo', { defaultValue: 'Không' })

  return (
    <div
      className="story-interactive-poll-card"
      onClick={e => { if (!isStudioPreview) e.stopPropagation() }}
      onPointerDown={e => { if (!isStudioPreview) e.stopPropagation() }}
    >
      <div className="story-interactive-poll-question">
        <span>{pollData.question || t('pollDefaultQuestion', { defaultValue: 'Bạn nghĩ thế nào?' })}</span>
      </div>

      <div className="story-interactive-poll-options">
        <button
          type="button"
          className={`story-poll-option-btn ${stats?.myVote === 0 ? 'is-my-choice' : ''}`}
          onClick={e => handleVote(e, 0)}
          disabled={isStudioPreview || disabled || isVoting}
        >
          {(hasVoted || disabled) && stats && stats.total > 0 && (
            <div
              className="story-poll-fill story-poll-fill-a"
              style={{ width: `${stats.percentA}%` }}
            />
          )}
          <span className="story-poll-text">{optA}</span>
          {(hasVoted || disabled) && stats && stats.total > 0 && (
            <span className="story-poll-percent">
              {stats.myVote === 0 && <Check size={14} className="story-poll-check" />}
              {stats.percentA}%
            </span>
          )}
        </button>

        <button
          type="button"
          className={`story-poll-option-btn ${stats?.myVote === 1 ? 'is-my-choice' : ''}`}
          onClick={e => handleVote(e, 1)}
          disabled={isStudioPreview || disabled || isVoting}
        >
          {(hasVoted || disabled) && stats && stats.total > 0 && (
            <div
              className="story-poll-fill story-poll-fill-b"
              style={{ width: `${stats.percentB}%` }}
            />
          )}
          <span className="story-poll-text">{optB}</span>
          {(hasVoted || disabled) && stats && stats.total > 0 && (
            <span className="story-poll-percent">
              {stats.myVote === 1 && <Check size={14} className="story-poll-check" />}
              {stats.percentB}%
            </span>
          )}
        </button>
      </div>
      {stats && stats.total > 0 && (
        <div style={{ fontSize: '0.72rem', textAlign: 'center', opacity: 0.8, marginTop: '4px' }}>
          {t('pollVotesCount', { count: stats.total, defaultValue: '{{count}} lượt bình chọn' })}
        </div>
      )}
    </div>
  )
}

interface InteractiveSliderProps {
  storyId?: string
  overlayId?: string
  sliderData: {
    question: string
    emoji: string
  }
  isStudioPreview?: boolean
  disabled?: boolean
}

export function InteractiveSliderWidget({
  storyId,
  overlayId,
  sliderData,
  isStudioPreview = false,
  disabled = false,
}: InteractiveSliderProps) {
  const { t } = useTranslation('story')
  const [currentVal, setCurrentVal] = useState(50)
  const [stats, setStats] = useState<SliderStats | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [showBurst, setShowBurst] = useState(false)
  const burstTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (burstTimerRef.current) {
        window.clearTimeout(burstTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!storyId || isStudioPreview) return
    let active = true
    storyApi.getSliderStats(storyId, overlayId)
      .then(res => {
        if (active && res.success && res.sliderStats) {
          setStats(res.sliderStats)
          if (res.sliderStats.myValue !== null) {
            setCurrentVal(res.sliderStats.myValue)
          }
        }
      })
      .catch(err => console.warn('[InteractiveSlider] Stats fetch error:', err))
    return () => { active = false }
  }, [storyId, overlayId, isStudioPreview])

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation()
    setCurrentVal(Number(e.target.value))
    setIsDragging(true)
  }

  const handleRelease = async (e: React.SyntheticEvent) => {
    e.stopPropagation()
    setIsDragging(false)
    if (isStudioPreview || disabled || !storyId) return

    setShowBurst(true)
    if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current)
    burstTimerRef.current = window.setTimeout(() => setShowBurst(false), 1500)

    try {
      const res = await storyApi.voteSlider(storyId, currentVal, overlayId)
      if (res.success && res.sliderStats) {
        setStats(res.sliderStats)
      }
    } catch (err) {
      console.warn('[InteractiveSlider] Vote error:', err)
    }
  }

  const emoji = sliderData.emoji || '😍'

  return (
    <div
      className="story-interactive-slider-card"
      onClick={e => { if (!isStudioPreview) e.stopPropagation() }}
      onPointerDown={e => { if (!isStudioPreview) e.stopPropagation() }}
    >
      <div className="story-interactive-slider-question">
        <span>{sliderData.question || t('sliderDefaultQuestion', { defaultValue: 'Mức độ yêu thích?' })}</span>
      </div>

      <div className="story-interactive-slider-track-wrap">
        {showBurst && (
          <div className="story-slider-burst-container">
            <span className="story-slider-particle p1">{emoji}</span>
            <span className="story-slider-particle p2">{emoji}</span>
            <span className="story-slider-particle p3">{emoji}</span>
            <span className="story-slider-particle p4">{emoji}</span>
          </div>
        )}

        <input
          type="range"
          min={0}
          max={100}
          value={currentVal}
          onChange={handleSliderChange}
          onPointerUp={handleRelease}
          onPointerCancel={handleRelease}
          onKeyUp={handleRelease}
          disabled={isStudioPreview || disabled}
          className="story-interactive-slider-input"
          aria-label={sliderData.question || t('sliderDefaultQuestion', { defaultValue: 'Mức độ yêu thích?' })}
          style={{
            background: `linear-gradient(to right, var(--chat-theme-color, #0f9f8e) 0%, var(--chat-theme-color, #0f9f8e) ${currentVal}%, rgba(255, 255, 255, 0.25) ${currentVal}%, rgba(255, 255, 255, 0.25) 100%)`,
          }}
        />

        <div
          className={`story-slider-thumb-emoji ${isDragging ? 'is-dragging' : ''}`}
          style={{
            left: `calc(${currentVal}% + (${(50 - currentVal) * 0.25}px))`,
          }}
        >
          {emoji}
        </div>

        {stats && stats.total > 0 && stats.average !== null && (
          <div
            className="story-slider-average-marker"
            style={{ left: `${stats.average}%` }}
            title={t('sliderAverageTooltip', { avg: stats.average, count: stats.total, defaultValue: 'Trung bình: {{avg}}% ({{count}} lượt)' })}
          >
            <div className="story-slider-avg-label">{stats.average}%</div>
            <div className="story-slider-avg-line" />
          </div>
        )}
      </div>
    </div>
  )
}

interface InteractiveCountdownProps {
  countdownData: {
    title: string
    targetDate: string
  }
  isStudioPreview?: boolean
}

export function InteractiveCountdownWidget({
  countdownData,
  isStudioPreview = false,
}: InteractiveCountdownProps) {
  const { t } = useTranslation('story')
  const [timeLeft, setTimeLeft] = useState<{ days: number; hours: number; minutes: number; seconds: number; isPast: boolean }>({
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    isPast: false,
  })

  useEffect(() => {
    let intervalId: number | null = null
    const calculateTime = () => {
      const target = new Date(countdownData.targetDate).getTime()
      const now = Date.now()
      const diff = target - now

      if (Number.isNaN(target) || diff <= 0) {
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0, isPast: true })
        if (intervalId !== null) {
          clearInterval(intervalId)
          intervalId = null
        }
        return false
      }

      const days = Math.floor(diff / (1000 * 60 * 60 * 24))
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24)
      const minutes = Math.floor((diff / 1000 / 60) % 60)
      const seconds = Math.floor((diff / 1000) % 60)

      setTimeLeft({ days, hours, minutes, seconds, isPast: false })
      return true
    }

    if (calculateTime()) {
      intervalId = window.setInterval(calculateTime, 1000)
    }
    return () => {
      if (intervalId !== null) clearInterval(intervalId)
    }
  }, [countdownData.targetDate])

  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`)

  return (
    <div
      className="story-interactive-countdown-card"
      onClick={e => { if (!isStudioPreview) e.stopPropagation() }}
      onPointerDown={e => { if (!isStudioPreview) e.stopPropagation() }}
    >
      <div className="story-countdown-header">
        <Clock size={16} color="#38bdf8" />
        <span className="story-countdown-title">{countdownData.title || t('countdownDefaultTitle', { defaultValue: 'Sự kiện đặc biệt' })}</span>
      </div>

      {timeLeft.isPast ? (
        <div className="story-countdown-finished">
          <span>{t('countdownStarted', { defaultValue: 'Sự kiện đã bắt đầu!' })}</span>
        </div>
      ) : (
        <div className="story-countdown-grid">
          <div className="story-countdown-unit">
            <span className="story-countdown-num">{pad(timeLeft.days)}</span>
            <span className="story-countdown-lbl">{t('countdownDays', { defaultValue: 'Ngày' })}</span>
          </div>
          <span className="story-countdown-colon">:</span>
          <div className="story-countdown-unit">
            <span className="story-countdown-num">{pad(timeLeft.hours)}</span>
            <span className="story-countdown-lbl">{t('countdownHours', { defaultValue: 'Giờ' })}</span>
          </div>
          <span className="story-countdown-colon">:</span>
          <div className="story-countdown-unit">
            <span className="story-countdown-num">{pad(timeLeft.minutes)}</span>
            <span className="story-countdown-lbl">{t('countdownMinutes', { defaultValue: 'Phút' })}</span>
          </div>
          <span className="story-countdown-colon">:</span>
          <div className="story-countdown-unit">
            <span className="story-countdown-num">{pad(timeLeft.seconds)}</span>
            <span className="story-countdown-lbl">{t('countdownSeconds', { defaultValue: 'Giây' })}</span>
          </div>
        </div>
      )}
    </div>
  )
}
