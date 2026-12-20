import { useState, useMemo, useEffect, type CSSProperties } from 'react'
import {
  AlertCircle,
  BarChart3,
  Check,
  CheckSquare,
  Clock,
  EyeOff,
  ListChecks,
  Lock,
  PieChart,
  RefreshCw,
  Trophy,
  Users,
  Vote,
  XCircle,
} from 'lucide-react'
import type { Message } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { useTranslation } from 'react-i18next'
import {
  buildPollDonutSegments,
  computePollAnalytics,
  type PollMemberInput,
} from '../../utils/pollAnalytics'

type PollMessageProps = {
  message: Message
  currentUserId: string
  members: PollMemberInput[]
  canClosePoll?: boolean
  onVote: (messageId: string, optionIds: string[]) => void
  onClosePoll?: (messageId: string) => void
}

type PollViewTab = 'vote' | 'chart' | 'voters'

const DONUT_RADIUS = 38
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS

export function PollMessage({
  message,
  currentUserId,
  members,
  canClosePoll,
  onVote,
  onClosePoll,
}: PollMessageProps) {
  const { t, i18n } = useTranslation('panels')
  const poll = message.poll
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([])
  const [activeTab, setActiveTab] = useState<PollViewTab>('vote')
  const [voterFilter, setVoterFilter] = useState<string>('all')
  const [focusedChartOptionId, setFocusedChartOptionId] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())

  const pollOptions = poll?.options ?? []

  const userPreviousVotes = useMemo(() => {
    const votes: string[] = []
    for (const opt of pollOptions) {
      if (opt.voterIds.some((vid) => String(vid) === String(currentUserId))) {
        votes.push(opt.id)
      }
    }
    return votes
  }, [pollOptions, currentUserId])

  useEffect(() => {
    setSelectedOptionIds(userPreviousVotes)
  }, [userPreviousVotes])

  useEffect(() => {
    if (!poll?.endTime || poll.isClosed) return
    const endMs = new Date(poll.endTime).getTime()
    if (!Number.isFinite(endMs) || endMs <= Date.now()) return
    const timer = window.setInterval(() => {
      setNowMs(Date.now())
    }, 15_000)
    return () => window.clearInterval(timer)
  }, [poll?.endTime, poll?.isClosed])

  const isPollEnded = useMemo(() => {
    if (!poll) return true
    if (poll.isClosed) return true
    if (poll.endTime && new Date(poll.endTime).getTime() <= nowMs) return true
    return false
  }, [poll, nowMs])

  const analytics = useMemo(() => {
    if (!poll) return null
    return computePollAnalytics(
      poll,
      members,
      currentUserId,
      t('pollUnknownVoter', { defaultValue: 'Thành viên' }),
    )
  }, [poll, members, currentUserId, t])

  const donutSegments = useMemo(() => {
    if (!analytics) return []
    return buildPollDonutSegments(analytics.options, DONUT_CIRCUMFERENCE)
  }, [analytics])

  if (!poll || !analytics) return null

  const hasVoted = userPreviousVotes.length > 0
  const canViewResults = isPollEnded || !poll.hideResultsUntilEnd
  const totalVotes = analytics.uniqueVoterCount

  const handleToggleOption = (optionId: string) => {
    if (isPollEnded) return

    if (poll.allowMultipleAnswers) {
      setSelectedOptionIds((prev) =>
        prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId],
      )
    } else {
      setSelectedOptionIds([optionId])
    }
  }

  const handleSubmitVote = () => {
    if (isPollEnded || selectedOptionIds.length === 0) return
    onVote(message.id, selectedOptionIds)
  }

  const handleCancelVote = () => {
    if (isPollEnded) return
    onVote(message.id, [])
    setSelectedOptionIds([])
  }

  const openVotersForOption = (optionId: string) => {
    setVoterFilter(optionId)
    setActiveTab('voters')
  }

  const isVoteUnchanged =
    selectedOptionIds.length === 0 ||
    JSON.stringify([...selectedOptionIds].sort()) === JSON.stringify([...userPreviousVotes].sort())

  const focusedSegment =
    donutSegments.find((seg) => seg.optionId === focusedChartOptionId) ?? null

  const locale = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en')
    ? 'en-US'
    : 'vi-VN'

  return (
    <div className={`poll-message-card${isPollEnded ? ' is-ended' : ''}`}>
      <div className="poll-header">
        <div className="poll-header-badges">
          <span className="poll-type-badge">
            <PieChart size={13} />
            <span>{t('pollTitle')}</span>
          </span>
          <span className={`poll-status-badge ${isPollEnded ? 'is-ended' : 'is-live'}`}>
            {isPollEnded ? <AlertCircle size={11} /> : <span className="poll-live-dot" aria-hidden="true" />}
            <span>
              {isPollEnded
                ? t('pollEnded')
                : t('pollActiveStatus', { defaultValue: 'Đang mở' })}
            </span>
          </span>
        </div>

        <h3 className="poll-question">{poll.question}</h3>

        {(poll.allowMultipleAnswers || poll.isAnonymous || (poll.endTime && !isPollEnded)) && (
          <div className="poll-meta-chips">
            {poll.allowMultipleAnswers && (
              <span className="poll-meta-chip">
                <CheckSquare size={11} />
                <span>{t('multipleChoiceLabel')}</span>
              </span>
            )}
            {poll.isAnonymous && (
              <span className="poll-meta-chip">
                <Users size={11} />
                <span>{t('anonymousLabel')}</span>
              </span>
            )}
            {poll.endTime && !isPollEnded && (
              <span className="poll-meta-chip">
                <Clock size={11} />
                <span>
                  {t('pollEndsAt', {
                    time: new Date(poll.endTime).toLocaleTimeString(locale, {
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                  })}
                </span>
              </span>
            )}
          </div>
        )}

        <div className="poll-view-tabs" role="tablist" aria-label={t('pollTitle')}>
          <button
            aria-selected={activeTab === 'vote'}
            className={`poll-view-tab${activeTab === 'vote' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('vote')}
            role="tab"
            type="button"
          >
            <ListChecks size={13} />
            <span>{t('pollTabVote', { defaultValue: 'Bình chọn' })}</span>
          </button>
          <button
            aria-selected={activeTab === 'chart'}
            className={`poll-view-tab${activeTab === 'chart' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('chart')}
            role="tab"
            type="button"
          >
            <BarChart3 size={13} />
            <span>{t('pollTabChart', { defaultValue: 'Biểu đồ' })}</span>
          </button>
          <button
            aria-selected={activeTab === 'voters'}
            className={`poll-view-tab${activeTab === 'voters' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('voters')}
            role="tab"
            type="button"
          >
            <Users size={13} />
            <span>{t('pollTabVoters', { defaultValue: 'Góc nhìn' })}</span>
            {canViewResults && totalVotes > 0 && (
              <span className="poll-tab-badge">{totalVotes}</span>
            )}
          </button>
        </div>
      </div>

      {activeTab === 'vote' && (
        <div className="poll-options" role="tabpanel">
          {analytics.options.map((option) => {
            const isSelected = selectedOptionIds.includes(option.id)
            const isWinner = isPollEnded && option.isLeading
            const isLeadingLive = !isPollEnded && option.isLeading && totalVotes > 0

            return (
              <div
                key={option.id}
                className="poll-option-item"
                style={{ '--poll-opt-color': option.color } as CSSProperties}
              >
                <button
                  type="button"
                  disabled={isPollEnded}
                  onClick={() => handleToggleOption(option.id)}
                  className={[
                    'poll-option-btn',
                    isSelected ? 'is-selected' : '',
                    option.isVotedByMe ? 'is-voted-by-me' : '',
                    isWinner ? 'is-winner' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {canViewResults && (
                    <div
                      aria-hidden="true"
                      className="poll-option-fill"
                      style={{ width: `${option.voterSharePct}%` }}
                    />
                  )}

                  <div className="poll-option-content">
                    <span
                      aria-hidden="true"
                      className={`poll-option-check${poll.allowMultipleAnswers ? ' is-multi' : ''}${
                        isSelected ? ' is-checked' : ''
                      }`}
                    >
                      {(isSelected || (!isSelected && isWinner)) && (
                        <Check size={12} strokeWidth={3} />
                      )}
                    </span>

                    <div className="poll-option-label-group">
                      <span className="poll-option-dot" aria-hidden="true" />
                      <span className="poll-option-text">{option.text}</span>
                      {(isWinner || isLeadingLive) && canViewResults && (
                        <span className="poll-leading-pill" title={t('pollLeadingLabel', { defaultValue: 'Dẫn đầu' })}>
                          <Trophy size={10} />
                        </span>
                      )}
                    </div>

                    {canViewResults && (
                      <div className="poll-option-stats">
                        <strong className="poll-option-pct">{option.voterSharePct}%</strong>
                        <span className="poll-option-votes">
                          {t('pollVotes', { count: option.voteCount })}
                        </span>
                      </div>
                    )}
                  </div>
                </button>

                {canViewResults && !poll.isAnonymous && option.voters.length > 0 && (
                  <button
                    className="poll-voters-strip"
                    onClick={() => openVotersForOption(option.id)}
                    title={t('pollViewOptionVoters', {
                      defaultValue: 'Xem danh sách người chọn phương án này',
                    })}
                    type="button"
                  >
                    <div className="poll-voters-avatars">
                      {option.voters.slice(0, 5).map((voter, idx) => (
                        <span
                          key={`${option.id}-${voter.id}-${idx}`}
                          className="poll-voter-avatar"
                          title={voter.displayName}
                        >
                          <AvatarFallback name={voter.displayName} src={voter.avatarUrl} />
                        </span>
                      ))}
                      {option.voters.length > 5 && (
                        <span className="poll-voter-more">+{option.voters.length - 5}</span>
                      )}
                    </div>
                    <span className="poll-voters-names">
                      {option.voters
                        .slice(0, 2)
                        .map((v) =>
                          v.isCurrentUser ? t('pollYouLabel', { defaultValue: 'Bạn' }) : v.displayName,
                        )
                        .join(', ')}
                      {option.voters.length > 2 ? ` +${option.voters.length - 2}` : ''}
                    </span>
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {activeTab === 'chart' && (
        <div className="poll-chart-panel" role="tabpanel">
          {!canViewResults ? (
            <div className="poll-locked-state">
              <EyeOff size={20} />
              <span>{t('pollResultsHidden')}</span>
            </div>
          ) : (
            <>
              <div className="poll-donut-section">
                <div className="poll-donut-wrap">
                  <svg className="poll-donut-svg" viewBox="0 0 100 100" role="img" aria-label={t('pollTabChart', { defaultValue: 'Biểu đồ' })}>
                    <g transform="rotate(-90 50 50)">
                      <circle
                        className="poll-donut-track"
                        cx="50"
                        cy="50"
                        fill="none"
                        r={DONUT_RADIUS}
                        strokeWidth="10"
                      />
                      {donutSegments.map((segment) => {
                        const isFocused = focusedChartOptionId === segment.optionId
                        const isDimmed =
                          Boolean(focusedChartOptionId) && focusedChartOptionId !== segment.optionId
                        return (
                          <circle
                            key={segment.optionId}
                            className="poll-donut-segment"
                            cx="50"
                            cy="50"
                            fill="none"
                            r={DONUT_RADIUS}
                            stroke={segment.color}
                            strokeDasharray={segment.dashArray}
                            strokeDashoffset={segment.dashOffset}
                            strokeLinecap="round"
                            strokeWidth={isFocused ? 12.5 : 10}
                            style={{ opacity: isDimmed ? 0.3 : 1 }}
                            onMouseEnter={() => setFocusedChartOptionId(segment.optionId)}
                            onMouseLeave={() => setFocusedChartOptionId(null)}
                            onClick={() =>
                              setFocusedChartOptionId((prev) =>
                                prev === segment.optionId ? null : segment.optionId,
                              )
                            }
                          />
                        )
                      })}
                    </g>
                  </svg>
                  <div className="poll-donut-center">
                    <strong>
                      {focusedSegment
                        ? `${focusedSegment.ballotSharePct}%`
                        : analytics.totalBallots > 0
                          ? totalVotes
                          : '0%'}
                    </strong>
                    <span>
                      {focusedSegment
                        ? t('pollVotes', { count: focusedSegment.voteCount })
                        : analytics.totalBallots > 0
                          ? t('pollParticipantsShort', { defaultValue: 'người bầu' })
                          : t('pollNoVotesShort', { defaultValue: 'Chưa có' })}
                    </span>
                  </div>
                </div>

                <div className="poll-chart-legend">
                  {analytics.options.map((option) => {
                    const isFocused = focusedChartOptionId === option.id
                    return (
                      <button
                        key={option.id}
                        className={`poll-legend-row${isFocused ? ' is-active' : ''}`}
                        onClick={() =>
                          setFocusedChartOptionId((prev) => (prev === option.id ? null : option.id))
                        }
                        onMouseEnter={() => setFocusedChartOptionId(option.id)}
                        onMouseLeave={() => setFocusedChartOptionId(null)}
                        type="button"
                      >
                        <span
                          className="poll-legend-dot"
                          style={{ backgroundColor: option.color }}
                        />
                        <span className="poll-legend-label">{option.text}</span>
                        <span className="poll-legend-value">
                          {option.voterSharePct}% ({option.voteCount})
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="poll-bars-breakdown">
                {analytics.options.map((option) => (
                  <div key={option.id} className="poll-bar-metric-row">
                    <div className="poll-bar-metric-head">
                      <span>{option.text}</span>
                      <strong>
                        {t('pollVotes', { count: option.voteCount })} · {option.voterSharePct}%
                      </strong>
                    </div>
                    <div className="poll-bar-track">
                      <div
                        className="poll-bar-fill"
                        style={{
                          width: `${option.voterSharePct}%`,
                          backgroundColor: option.color,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {analytics.participantCount > 0 && (
                <div className="poll-participation-card">
                  <div className="poll-participation-head">
                    <span>
                      {t('pollParticipationLabel', { defaultValue: 'Tỷ lệ tham gia nhóm' })}
                    </span>
                    <strong>
                      {analytics.uniqueVoterCount}/{analytics.participantCount} ({analytics.participationRate ?? 0}%)
                    </strong>
                  </div>
                  <div className="poll-bar-track is-participation">
                    <div
                      className="poll-bar-fill is-theme"
                      style={{ width: `${analytics.participationRate ?? 0}%` }}
                    />
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === 'voters' && (
        <div className="poll-voters-panel" role="tabpanel">
          {!canViewResults ? (
            <div className="poll-locked-state">
              <EyeOff size={20} />
              <span>{t('pollResultsHidden')}</span>
            </div>
          ) : poll.isAnonymous ? (
            <div className="poll-anonymous-summary">
              <div className="poll-locked-state is-compact">
                <Users size={18} />
                <span>
                  {t('pollAnonymousBreakdownHint', {
                    defaultValue: 'Bình chọn ẩn danh — danh tính người bầu được giữ bí mật.',
                  })}
                </span>
              </div>
              <div className="poll-anonymous-counts">
                {analytics.options.map((option) => (
                  <div key={option.id} className="poll-anon-row">
                    <span className="poll-legend-dot" style={{ backgroundColor: option.color }} />
                    <span className="poll-anon-label">{option.text}</span>
                    <strong>{t('pollVotes', { count: option.voteCount })}</strong>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="poll-perspective-filters">
                <button
                  className={`poll-filter-chip${voterFilter === 'all' ? ' is-active' : ''}`}
                  onClick={() => setVoterFilter('all')}
                  type="button"
                >
                  {t('pollFilterAll', { defaultValue: 'Tất cả' })} ({totalVotes})
                </button>
                {analytics.options.map((option) => (
                  <button
                    key={option.id}
                    className={`poll-filter-chip${voterFilter === option.id ? ' is-active' : ''}`}
                    onClick={() => setVoterFilter(option.id)}
                    type="button"
                  >
                    <span
                      className="poll-legend-dot"
                      style={{ backgroundColor: option.color }}
                    />
                    <span className="poll-filter-chip-text">{option.text}</span>
                    <span>({option.voteCount})</span>
                  </button>
                ))}
                {analytics.participantCount > 0 && (
                  <button
                    className={`poll-filter-chip${voterFilter === 'unvoted' ? ' is-active' : ''}`}
                    onClick={() => setVoterFilter('unvoted')}
                    type="button"
                  >
                    {t('pollFilterUnvoted', { defaultValue: 'Chưa bầu' })} (
                    {analytics.unvotedMembers.length})
                  </button>
                )}
              </div>

              <div className="poll-perspective-list">
                {voterFilter === 'unvoted' ? (
                  analytics.unvotedMembers.length === 0 ? (
                    <div className="poll-empty-perspective">
                      {t('pollEveryoneVoted', {
                        defaultValue: 'Tất cả thành viên đã tham gia bình chọn.',
                      })}
                    </div>
                  ) : (
                    <div className="poll-perspective-group">
                      <div className="poll-perspective-group-head">
                        <span>
                          {t('pollUnvotedMembersTitle', {
                            defaultValue: 'Thành viên chưa bình chọn',
                          })}
                        </span>
                        <strong>{analytics.unvotedMembers.length}</strong>
                      </div>
                      <div className="poll-voter-chips">
                        {analytics.unvotedMembers.map((member) => (
                          <span key={`unvoted-${member.id}`} className="poll-voter-chip is-muted">
                            <span className="poll-voter-chip-avatar">
                              <AvatarFallback name={member.displayName} src={member.avatarUrl} />
                            </span>
                            <span>
                              {member.isCurrentUser
                                ? t('pollYouLabel', { defaultValue: 'Bạn' })
                                : member.displayName}
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )
                ) : totalVotes === 0 && voterFilter === 'all' ? (
                  <div className="poll-empty-perspective">
                    <Vote size={18} />
                    <span>
                      {t('pollNoVotesYet', {
                        defaultValue: 'Chưa có thành viên nào bình chọn cho khảo sát này.',
                      })}
                    </span>
                  </div>
                ) : (
                  analytics.options
                    .filter((opt) => voterFilter === 'all' || opt.id === voterFilter)
                    .map((option) => (
                      <div key={option.id} className="poll-perspective-group">
                        <div className="poll-perspective-group-head">
                          <div className="poll-perspective-group-title">
                            <span
                              className="poll-legend-dot"
                              style={{ backgroundColor: option.color }}
                            />
                            <span>{option.text}</span>
                          </div>
                          <strong>
                            {option.voterSharePct}% · {t('pollVotes', { count: option.voteCount })}
                          </strong>
                        </div>
                        {option.voters.length === 0 ? (
                          <span className="poll-perspective-empty-opt">
                            {t('pollNoVotesOption', { defaultValue: 'Chưa có lượt chọn' })}
                          </span>
                        ) : (
                          <div className="poll-voter-chips">
                            {option.voters.map((voter, idx) => (
                              <span
                                key={`${option.id}-${voter.id}-${idx}`}
                                className={`poll-voter-chip${voter.isCurrentUser ? ' is-self' : ''}`}
                              >
                                <span className="poll-voter-chip-avatar">
                                  <AvatarFallback
                                    name={voter.displayName}
                                    src={voter.avatarUrl}
                                  />
                                </span>
                                <span>
                                  {voter.isCurrentUser
                                    ? t('pollYouLabel', { defaultValue: 'Bạn' })
                                    : voter.displayName}
                                </span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                )}
              </div>
            </>
          )}
        </div>
      )}

      <div className="poll-footer">
        {!isPollEnded && activeTab === 'vote' && (
          <div className="poll-actions-row">
            <button
              className="poll-submit-btn"
              disabled={isVoteUnchanged}
              onClick={handleSubmitVote}
              type="button"
            >
              {hasVoted ? <RefreshCw size={14} /> : <Vote size={14} />}
              <span>{hasVoted ? t('changeVoteBtn') : t('voteBtn')}</span>
            </button>
            {hasVoted && (
              <button
                className="poll-cancel-btn"
                onClick={handleCancelVote}
                type="button"
              >
                <XCircle size={14} />
                <span>{t('cancelVoteBtn')}</span>
              </button>
            )}
          </div>
        )}

        <div className="poll-footer-summary">
          <div className="poll-footer-count">
            <Users size={13} />
            <span>
              {t('totalVoters', { count: totalVotes })}
              {analytics.participantCount > 0 && ` / ${analytics.participantCount}`}
            </span>
          </div>

          {!isPollEnded && canClosePoll && onClosePoll && (
            <button
              className="poll-close-btn"
              onClick={() => onClosePoll(message.id)}
              type="button"
            >
              <Lock size={12} />
              <span>{t('closePollBtn', { defaultValue: 'Đóng bình chọn' })}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
