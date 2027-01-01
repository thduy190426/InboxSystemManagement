import { useEffect, useRef, useState } from 'react'
import {
  Bug,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  CreditCard,
  Headset,
  HelpCircle,
  Inbox,
  KeyRound,
  Lock,
  MessageSquare,
  ShieldAlert,
  User,
  XCircle,
  Zap,
} from 'lucide-react'

export type SharedTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed'

export type SharedTicketMessage = {
  id: number
  senderRole: 'user' | 'admin'
  body: string
  createdAt: string
}

export function getTicketCategoryIcon(category: string, size = 12) {
  switch (category) {
    case '2fa_recovery':
      return <KeyRound size={size} aria-hidden="true" />
    case 'e2ee_verify':
      return <Lock size={size} aria-hidden="true" />
    case 'account_appeal':
      return <ShieldAlert size={size} aria-hidden="true" />
    case 'bug_report':
      return <Bug size={size} aria-hidden="true" />
    case 'billing':
      return <CreditCard size={size} aria-hidden="true" />
    default:
      return <HelpCircle size={size} aria-hidden="true" />
  }
}

export function getTicketStatusIcon(status: SharedTicketStatus, size = 12) {
  switch (status) {
    case 'open':
      return <Inbox size={size} aria-hidden="true" />
    case 'in_progress':
      return <Clock3 size={size} aria-hidden="true" />
    case 'resolved':
      return <CheckCircle2 size={size} aria-hidden="true" />
    case 'closed':
      return <XCircle size={size} aria-hidden="true" />
  }
}

type TicketCodeBadgeProps = {
  code: string
  copyAriaLabel: string
  copiedTitle?: string
  large?: boolean
  onCopied?: (code: string) => void
}

export function TicketCodeBadge({
  code,
  copyAriaLabel,
  copiedTitle,
  large = false,
  onCopied,
}: TicketCodeBadgeProps) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
    }
  }, [])

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code)
      } else {
        const el = document.createElement('textarea')
        el.value = code
        el.style.position = 'fixed'
        el.style.opacity = '0'
        document.body.appendChild(el)
        el.select()
        document.execCommand('copy')
        document.body.removeChild(el)
      }
      setCopied(true)
      onCopied?.(code)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard unavailable in restricted context
    }
  }

  return (
    <span className="support-ticket-code-wrap">
      <code className={`support-ticket-code${large ? ' is-lg' : ''}`}>{code}</code>
      <button
        type="button"
        className={`support-ticket-copy-btn${copied ? ' is-copied' : ''}`}
        onClick={() => void handleCopy()}
        aria-label={copyAriaLabel}
        title={copied && copiedTitle ? copiedTitle : copyAriaLabel}
      >
        {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
      </button>
    </span>
  )
}

export function TicketCategoryBadge({
  category,
  label,
}: {
  category: string
  label: string
}) {
  return (
    <span className={`support-category-badge cat-${category}`}>
      {getTicketCategoryIcon(category, 12)}
      <span>{label}</span>
    </span>
  )
}

export function TicketStatusBadge({
  status,
  label,
}: {
  status: SharedTicketStatus
  label: string
}) {
  return (
    <span className={`support-status-badge status-${status}`}>
      {getTicketStatusIcon(status, 12)}
      <span>{label}</span>
    </span>
  )
}

export function TicketPriorityPill({ label }: { label: string }) {
  return (
    <span className="support-priority-pill">
      <Zap size={11} aria-hidden="true" />
      <span>{label}</span>
    </span>
  )
}

export function TicketThreadList({
  messages,
  heading,
  adminLabel,
  userLabel,
  formatTime,
}: {
  messages: SharedTicketMessage[]
  heading: string
  adminLabel: string
  userLabel: string
  formatTime: (iso: string) => string
}) {
  if (!Array.isArray(messages) || messages.length === 0) return null
  return (
    <div className="support-thread-box">
      <small className="support-thread-heading">
        <MessageSquare size={12} aria-hidden="true" />
        <span>{heading}</span>
      </small>
      {messages.map((msg) => {
        const isAdmin = msg.senderRole === 'admin'
        return (
          <div
            key={msg.id}
            className={`support-thread-msg ${isAdmin ? 'is-admin' : 'is-user'}`}
          >
            <div className="support-thread-msg__head">
              <span className="support-thread-msg__sender">
                {isAdmin ? <Headset size={12} aria-hidden="true" /> : <User size={12} aria-hidden="true" />}
                <strong>{isAdmin ? adminLabel : userLabel}</strong>
              </span>
              <span>{formatTime(msg.createdAt)}</span>
            </div>
            <p>{msg.body}</p>
          </div>
        )
      })}
    </div>
  )
}
