import { useState, useMemo, useEffect } from 'react'
import { Check, Clock, Users, PieChart, AlertCircle, CheckSquare, EyeOff, Lock } from 'lucide-react'
import type { Message } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { useTranslation } from 'react-i18next'

type PollMessageProps = {
  message: Message
  currentUserId: string
  members: { id: string; userId: number; fullName: string; avatarUrl: string | null }[]
  canClosePoll?: boolean
  onVote: (messageId: string, optionIds: string[]) => void
  onClosePoll?: (messageId: string) => void
}

export function PollMessage({ message, currentUserId, members, canClosePoll, onVote, onClosePoll }: PollMessageProps) {
  const { t, i18n } = useTranslation('panels')
  const poll = message.poll
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([])
  const [nowMs, setNowMs] = useState(() => Date.now())

  const currentUserIdStr = currentUserId
  const pollOptions = poll?.options ?? []

  const userPreviousVotes = useMemo(() => {
    const votes: string[] = []
    pollOptions.forEach(opt => {
      if (opt.voterIds.includes(currentUserIdStr)) {
        votes.push(opt.id)
      }
    })
    return votes
  }, [pollOptions, currentUserIdStr])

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

  const totalVotes = useMemo(() => {
    const uniqueVoters = new Set<string>()
    pollOptions.forEach(opt => {
      opt.voterIds.forEach(vid => uniqueVoters.add(vid))
    })
    return uniqueVoters.size
  }, [pollOptions])

  if (!poll) return null

  const hasVoted = userPreviousVotes.length > 0
  const canViewResults = isPollEnded || (!poll.hideResultsUntilEnd && hasVoted)

  const handleToggleOption = (optionId: string) => {
    if (isPollEnded) return

    if (poll.allowMultipleAnswers) {
      setSelectedOptionIds(prev => 
        prev.includes(optionId) 
          ? prev.filter(id => id !== optionId)
          : [...prev, optionId]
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

  const renderVoters = (voterIds: string[]) => {
    if (poll.isAnonymous) return null
    if (voterIds.length === 0) return null

    const voters = voterIds
      .map((vid) => members.find((m) => m.id === vid || String(m.userId) === String(vid)))
      .filter(Boolean)
    
    return (
      <div className="poll-voters-list" style={{ display: 'flex', gap: '4px', marginTop: '6px', paddingLeft: '28px', flexWrap: 'wrap' }}>
        {voters.slice(0, 5).map(voter => (
          <div key={voter!.id} title={voter!.fullName} style={{ width: '20px', height: '20px', borderRadius: '50%', overflow: 'hidden', border: '1px solid var(--background-color)', display: 'flex' }}>
            <div style={{ transform: 'scale(0.5)', transformOrigin: 'top left', width: '40px', height: '40px' }}>
              <AvatarFallback name={voter!.fullName} src={voter!.avatarUrl} />
            </div>
          </div>
        ))}
        {voters.length > 5 && (
          <div style={{ width: '20px', height: '20px', borderRadius: '50%', backgroundColor: 'var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', color: 'var(--text-color)' }}>
            +{voters.length - 5}
          </div>
        )}
      </div>
    )
  }

  const isVoteUnchanged =
    selectedOptionIds.length === 0 ||
    JSON.stringify([...selectedOptionIds].sort()) === JSON.stringify([...userPreviousVotes].sort())

  return (
    <div className="poll-message-card" style={{ 
      background: 'var(--surface)', 
      border: '1px solid var(--line)', 
      borderRadius: '16px', 
      padding: '20px',
      minWidth: 'min(300px, 100%)',
      maxWidth: '380px',
      boxShadow: 'var(--shadow)',
      overflow: 'hidden',
      position: 'relative',
      color: 'var(--text)'
    }}>
      <div className="poll-header" style={{ marginBottom: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'color-mix(in srgb, var(--chat-theme-color, var(--primary, #9333ea)) 16%, transparent)', color: 'var(--primary-strong, var(--chat-theme-color, #9333ea))', padding: '4px 10px', borderRadius: '12px', fontSize: '12px', fontWeight: 600 }}>
            <PieChart size={14} />
            <span>{t('pollTitle')}</span>
          </div>
          {isPollEnded && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: 'rgba(239, 68, 68, 0.14)', color: 'var(--sp-danger, #dc2626)', padding: '4px 8px', borderRadius: '8px', fontSize: '11px', fontWeight: 600 }}>
              <AlertCircle size={12} />
              {t('pollEnded')}
            </div>
          )}
        </div>
        <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 600, lineHeight: 1.4, color: 'var(--text)' }}>{poll.question}</h3>
        <div style={{ display: 'flex', gap: '12px', marginTop: '10px', fontSize: '12px', color: 'var(--muted)' }}>
          {poll.allowMultipleAnswers && <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}><CheckSquare size={12} /> {t('multipleChoiceLabel')}</span>}
          {poll.isAnonymous && <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}><Users size={12} /> {t('anonymousLabel')}</span>}
        </div>
      </div>

      <div className="poll-options" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {poll.options.map((option) => {
          const isSelected = selectedOptionIds.includes(option.id)
          const isVotedByMe = userPreviousVotes.includes(option.id)
          const voteCount = option.voterIds.length
          const percentage = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0
          
          let isWinner = false
          if (isPollEnded && totalVotes > 0) {
            const maxVotes = Math.max(...poll.options.map(o => o.voterIds.length))
            isWinner = voteCount === maxVotes && maxVotes > 0
          }

          return (
            <div key={option.id} className="poll-option-item">
              <button
                type="button"
                disabled={isPollEnded}
                onClick={() => handleToggleOption(option.id)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  border: isSelected ? '2px solid var(--chat-theme-color, var(--primary, #9333ea))' : isWinner ? '2px solid #d97706' : '1.5px solid var(--line)',
                  background: isSelected ? 'color-mix(in srgb, var(--chat-theme-color, var(--primary, #9333ea)) 14%, transparent)' : 'var(--surface-soft)',
                  boxShadow: isSelected ? '0 4px 12px color-mix(in srgb, var(--chat-theme-color, var(--primary, #9333ea)) 22%, transparent)' : 'none',
                  cursor: isPollEnded ? 'default' : 'pointer',
                  position: 'relative',
                  overflow: 'hidden',
                  transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
                  textAlign: 'left',
                  color: 'var(--text)'
                }}
                onMouseOver={(e) => {
                  if (!isPollEnded && !isSelected) {
                    e.currentTarget.style.borderColor = 'var(--chat-theme-color, var(--primary, #a855f7))';
                    e.currentTarget.style.transform = 'translateY(-1px)';
                  }
                }}
                onMouseOut={(e) => {
                  if (!isPollEnded && !isSelected) {
                    e.currentTarget.style.borderColor = isWinner ? '#d97706' : 'var(--line)';
                    e.currentTarget.style.transform = 'translateY(0)';
                  }
                }}
              >
                {canViewResults && (
                  <div 
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      bottom: 0,
                      width: `${percentage}%`,
                      background: isWinner ? 'linear-gradient(90deg, rgba(245, 158, 11, 0.22) 0%, rgba(245, 158, 11, 0.08) 100%)' : isVotedByMe ? 'linear-gradient(90deg, color-mix(in srgb, var(--chat-theme-color, var(--primary, #9333ea)) 24%, transparent) 0%, color-mix(in srgb, var(--chat-theme-color, var(--primary, #9333ea)) 7%, transparent) 100%)' : 'rgba(148, 163, 184, 0.16)',
                      transition: 'width 0.8s cubic-bezier(0.34, 1.56, 0.64, 1)'
                    }} 
                  />
                )}
                
                <div style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', width: '100%', gap: '12px' }}>
                  <div style={{ 
                    width: '20px', 
                    height: '20px', 
                    borderRadius: poll.allowMultipleAnswers ? '6px' : '50%', 
                    border: isSelected ? 'none' : isWinner ? '2px solid #d97706' : '2px solid var(--muted)',
                    backgroundColor: isSelected ? 'var(--chat-theme-color, var(--primary, #9333ea))' : isWinner ? '#d97706' : 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    transition: 'all 0.2s'
                  }}>
                    {isSelected && <Check size={14} color="white" strokeWidth={3} />}
                    {!isSelected && isWinner && <Check size={14} color="white" strokeWidth={3} />}
                  </div>
                  
                  <span style={{ flex: 1, fontSize: '14px', fontWeight: isSelected || isWinner ? 600 : 400, color: isWinner ? '#d97706' : 'var(--text)' }}>{option.text}</span>
                  
                  {canViewResults && (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', minWidth: '40px' }}>
                      <span style={{ fontSize: '14px', fontWeight: 700, color: isWinner ? '#d97706' : 'var(--text)' }}>{percentage}%</span>
                      <span style={{ fontSize: '11px', color: 'var(--muted)' }}>{voteCount} {t('pollVotes', { count: voteCount }).split(' ')[1] || 'votes'}</span>
                    </div>
                  )}
                </div>
              </button>
              
              {canViewResults && renderVoters(option.voterIds)}
            </div>
          )
        })}
      </div>

      <div className="poll-footer" style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px dashed var(--line)' }}>
        {!isPollEnded ? (
          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              type="button"
              onClick={handleSubmitVote}
              disabled={isVoteUnchanged}
              style={{
                flex: 1,
                padding: '10px 16px',
                borderRadius: '10px',
                background: isVoteUnchanged ? 'var(--surface-soft)' : 'linear-gradient(135deg, var(--chat-theme-color, var(--primary, #9333ea)) 0%, color-mix(in srgb, var(--chat-theme-color, var(--primary, #a855f7)) 75%, #0f172a) 100%)',
                color: isVoteUnchanged ? 'var(--muted)' : '#ffffff',
                border: isVoteUnchanged ? '1px solid var(--line)' : 'none',
                fontWeight: 600,
                fontSize: '14px',
                cursor: isVoteUnchanged ? 'default' : 'pointer',
                transition: 'all 0.2s',
                boxShadow: isVoteUnchanged ? 'none' : '0 4px 12px rgba(147, 51, 234, 0.32)'
              }}
            >
              {hasVoted ? t('changeVoteBtn') : t('voteBtn')}
            </button>
            {hasVoted && (
              <button
                type="button"
                onClick={handleCancelVote}
                style={{
                  padding: '10px 16px',
                  borderRadius: '10px',
                  background: 'rgba(239, 68, 68, 0.12)',
                  color: 'var(--sp-danger, #dc2626)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  fontWeight: 600,
                  fontSize: '14px',
                  cursor: 'pointer',
                  transition: 'all 0.2s'
                }}
                onMouseOver={(e) => { e.currentTarget.style.background = 'rgba(239, 68, 68, 0.2)'; e.currentTarget.style.border = '1px solid #ef4444'; }}
                onMouseOut={(e) => { e.currentTarget.style.background = 'rgba(239, 68, 68, 0.12)'; e.currentTarget.style.border = '1px solid rgba(239, 68, 68, 0.35)'; }}
              >
                {t('cancelVoteBtn')}
              </button>
            )}
          </div>
        ) : null}
        
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: !isPollEnded ? '16px' : '0', fontSize: '13px', color: 'var(--muted)', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 500 }}>{t('totalVoters', { count: totalVotes })}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {!isPollEnded && canClosePoll && onClosePoll && (
              <button
                type="button"
                onClick={() => onClosePoll(message.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--line)',
                  background: 'var(--surface-soft)',
                  color: 'var(--text)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Lock size={12} />
                <span>{t('closePollBtn', { defaultValue: 'Đóng bình chọn' })}</span>
              </button>
            )}
            {poll.endTime && !isPollEnded && (
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'var(--surface-soft)', border: '1px solid var(--line)', padding: '4px 8px', borderRadius: '6px', color: 'var(--text)' }}>
                <Clock size={12} />
                {new Date(poll.endTime).toLocaleTimeString(i18n.language === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>
        </div>
        {poll.hideResultsUntilEnd && !isPollEnded && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '12px', fontSize: '12px', color: '#b45309', justifyContent: 'center', background: 'rgba(245, 158, 11, 0.14)', padding: '8px', borderRadius: '8px' }}>
            <EyeOff size={14} />
            <span style={{ fontWeight: 500 }}>{t('pollResultsHidden')}</span>
          </div>
        )}
      </div>
    </div>
  )
}
