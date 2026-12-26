import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  LogIn,
  MessageSquare,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import loginBg from '../../bg-images/LoginBG.jpg'
import { AuthLanguageSwitcher } from '../../components/auth/AuthLanguageSwitcher'
import {
  fetchGroupInvitePreview,
  requestGroupJoin,
  type GroupInvitePreview,
} from '../../services/api/chatApi'
import { localizeServerMessage } from '../../utils/localizeServerMessage'
import type { Conversation } from '../../types'

type GroupJoinLandingPageProps = {
  token: string
  isAuthenticated: boolean
  allowRegistration?: boolean
  onRequireLogin: (token: string) => void
  onRequireRegister: (token: string) => void
  onOpenConversation: (conversationId: string, conversation?: Conversation) => void
  onBackToApp: () => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

function getGroupInitials(title: string) {
  const words = title.trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) {
    return `${words[0][0] ?? ''}${words[words.length - 1][0] ?? ''}`.toUpperCase()
  }
  return (title.trim().slice(0, 2) || 'GR').toUpperCase()
}

export function GroupJoinLandingPage({
  token,
  isAuthenticated,
  allowRegistration = true,
  onRequireLogin,
  onRequireRegister,
  onOpenConversation,
  onBackToApp,
  pushToast,
}: GroupJoinLandingPageProps) {
  const { t } = useTranslation('auth')
  const tRef = useRef(t)
  tRef.current = t
  const [preview, setPreview] = useState<GroupInvitePreview | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    let cancelled = false
    setIsLoading(true)
    setActionError('')

    fetchGroupInvitePreview(token)
      .then((result) => {
        if (!cancelled) {
          setPreview(result)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const translate = tRef.current
          const rawMessage = err instanceof Error ? err.message : ''
          const isNetworkError =
            err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(rawMessage)
          setPreview({
            status: 'invalid',
            message: isNetworkError
              ? translate('groupJoin.networkError', {
                  defaultValue: 'Không thể kết nối tới máy chủ để kiểm tra liên kết mời. Vui lòng thử lại sau.',
                })
              : rawMessage ||
                translate('groupJoin.invalidDesc', {
                  defaultValue: 'Link mời đã hết hạn, bị thu hồi hoặc không tồn tại.',
                }),
          })
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [token, isAuthenticated])

  async function handleJoinGroup() {
    if (isSubmitting) return
    setIsSubmitting(true)
    setActionError('')

    try {
      const response = await requestGroupJoin(token)
      if (response.status === 'joined' && response.conversation) {
        pushToast?.(
          localizeServerMessage(response.message) || t('groupJoin.joinedSuccess', { defaultValue: 'Đã tham gia nhóm thành công!' }),
          'info',
        )
        onOpenConversation(response.conversation.id, response.conversation)
        return
      }

      setPreview((prev) =>
        prev
          ? {
              ...prev,
              status: 'pending',
              message: localizeServerMessage(response.message),
            }
          : prev,
      )
      pushToast?.(
        localizeServerMessage(response.message) || t('groupJoin.requestSent', { defaultValue: 'Đã gửi yêu cầu tham gia nhóm!' }),
        'info',
      )
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t('groupJoin.joinFailed', { defaultValue: 'Không thể tham gia nhóm lúc này.' })
      setActionError(msg)
      pushToast?.(msg, 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  const invite = preview?.invite
  const status = preview?.status ?? 'invalid'

  return (
    <main
      className="auth-shell"
      style={{
        backgroundImage: `url(${loginBg})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
    >
      <AuthLanguageSwitcher />
      <section className="auth-card group-join-card" aria-labelledby="group-join-title">
        {(isLoading || (status !== 'invalid' && invite)) && (
          <button
            type="button"
            className="group-join-back-btn"
            onClick={onBackToApp}
          >
            <ArrowLeft size={15} />
            <span>
              {isAuthenticated
                ? t('groupJoin.backToChat', { defaultValue: 'Quay lại trò chuyện' })
                : t('groupJoin.backToLogin', { defaultValue: 'Quay lại đăng nhập' })}
            </span>
          </button>
        )}

        {isLoading ? (
          <div className="group-join-skeleton" aria-busy="true">
            <div className="group-join-skeleton-avatar skeleton-loader" />
            <div className="group-join-skeleton-title skeleton-loader" />
            <div className="group-join-skeleton-meta skeleton-loader" />
            <div className="group-join-skeleton-btn skeleton-loader" />
          </div>
        ) : status === 'invalid' || !invite ? (
          <div className="group-join-body group-join-body--invalid">
            <div className="group-join-status-icon is-invalid" aria-hidden="true">
              <AlertCircle size={28} />
            </div>
            <h1 id="group-join-title" className="group-join-title">
              {t('groupJoin.invalidTitle', { defaultValue: 'Liên kết mời không khả dụng' })}
            </h1>
            <p className="group-join-subtitle">
              {preview?.message ||
                t('groupJoin.invalidDesc', {
                  defaultValue: 'Link mời đã hết hạn, bị thu hồi bởi quản trị viên hoặc không tồn tại.',
                })}
            </p>
            <div className="group-join-actions">
              <button
                type="button"
                className="auth-primary"
                onClick={onBackToApp}
              >
                {isAuthenticated
                  ? t('groupJoin.backToChat', { defaultValue: 'Quay lại trò chuyện' })
                  : t('groupJoin.backToLogin', { defaultValue: 'Quay lại đăng nhập' })}
              </button>
            </div>
          </div>
        ) : (
          <div className="group-join-body">
            <span className="section-kicker group-join-kicker">
              <Users size={13} />
              <span>{t('groupJoin.kicker', { defaultValue: 'Lời mời tham gia nhóm' })}</span>
            </span>

            <div className="group-join-avatar-wrap">
              {invite.avatarUrl ? (
                <img
                  src={invite.avatarUrl}
                  alt={invite.title}
                  className="group-join-avatar-img"
                  decoding="async"
                />
              ) : (
                <div className="group-join-avatar-fallback" aria-hidden="true">
                  {getGroupInitials(invite.title)}
                </div>
              )}
            </div>

            <h1 id="group-join-title" className="group-join-title">
              {invite.title}
            </h1>

            <div className="group-join-meta-row">
              <span className="group-join-pill">
                <Users size={13} />
                <span>
                  {t('groupJoin.memberCount', {
                    count: invite.memberCount,
                    defaultValue: `${invite.memberCount} thành viên`,
                  })}
                </span>
              </span>
              <span className="group-join-pill">
                <ShieldCheck size={13} />
                <span>
                  {invite.requireJoinApproval
                    ? t('groupJoin.approvalRequired', { defaultValue: 'Cần quản trị viên duyệt' })
                    : t('groupJoin.openJoin', { defaultValue: 'Tham gia trực tiếp' })}
                </span>
              </span>
            </div>

            {actionError ? (
              <div className="auth-error-notice" role="alert" style={{ width: '100%' }}>
                {actionError}
              </div>
            ) : null}

            {status === 'unauthenticated' ? (
              <>
                <div className="group-join-notice is-info">
                  <LogIn size={16} />
                  <span>
                    {t('groupJoin.loginRequiredDesc', {
                      defaultValue: 'Bạn cần đăng nhập tài khoản để tham gia hoặc gửi yêu cầu vào nhóm này.',
                    })}
                  </span>
                </div>
                <div className="group-join-actions">
                  <button
                    type="button"
                    className="auth-primary"
                    onClick={() => onRequireLogin(token)}
                  >
                    <LogIn size={16} />
                    <span>{t('groupJoin.loginToJoin', { defaultValue: 'Đăng nhập để tham gia' })}</span>
                  </button>
                  {allowRegistration ? (
                    <button
                      type="button"
                      className="group-join-secondary-btn"
                      onClick={() => onRequireRegister(token)}
                    >
                      <UserPlus size={15} />
                      <span>{t('groupJoin.registerToJoin', { defaultValue: 'Chưa có tài khoản? Đăng ký' })}</span>
                    </button>
                  ) : null}
                </div>
              </>
            ) : status === 'joined' ? (
              <>
                <div className="group-join-notice is-success">
                  <CheckCircle2 size={16} />
                  <span>
                    {t('groupJoin.alreadyMember', {
                      defaultValue: 'Bạn đã là thành viên của nhóm trò chuyện này.',
                    })}
                  </span>
                </div>
                <div className="group-join-actions">
                  <button
                    type="button"
                    className="auth-primary"
                    onClick={() => {
                      if (invite.conversationId) {
                        onOpenConversation(invite.conversationId)
                      } else {
                        onBackToApp()
                      }
                    }}
                  >
                    <MessageSquare size={16} />
                    <span>{t('groupJoin.openConversation', { defaultValue: 'Mở cuộc trò chuyện' })}</span>
                  </button>
                </div>
              </>
            ) : status === 'pending' ? (
              <>
                <div className="group-join-notice is-pending">
                  <Clock3 size={16} />
                  <span>
                    {t('groupJoin.pendingApproval', {
                      defaultValue: 'Yêu cầu tham gia của bạn đang chờ quản trị viên nhóm phê duyệt.',
                    })}
                  </span>
                </div>
                <div className="group-join-actions">
                  <button
                    type="button"
                    className="group-join-secondary-btn"
                    onClick={onBackToApp}
                  >
                    <MessageSquare size={15} />
                    <span>{t('groupJoin.backToChat', { defaultValue: 'Quay lại trò chuyện' })}</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="group-join-actions">
                <button
                  type="button"
                  className="auth-primary"
                  disabled={isSubmitting}
                  onClick={() => void handleJoinGroup()}
                >
                  <Users size={16} />
                  <span>
                    {isSubmitting
                      ? t('groupJoin.joining', { defaultValue: 'Đang xử lý...' })
                      : invite.requireJoinApproval
                        ? t('groupJoin.requestJoinBtn', { defaultValue: 'Gửi yêu cầu tham gia' })
                        : t('groupJoin.joinNowBtn', { defaultValue: 'Tham gia nhóm ngay' })}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </main>
  )
}
