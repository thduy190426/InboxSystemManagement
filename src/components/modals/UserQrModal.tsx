import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import {
  Camera,
  CameraOff,
  Check,
  Copy,
  Download,
  ImagePlus,
  Loader2,
  MessageCircle,
  QrCode,
  RefreshCw,
  ScanLine,
  Search,
  UserCheck,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AuthUser } from '../../services/api/authApi'
import { fetchPublicProfile } from '../../services/api/userApi'
import { sendFriendRequest } from '../../services/api/contactApi'
import type { ContactUser } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { buildProfileSlug } from '../../utils/profileSlug'
import { buildUserQrValue, parseScannedUserQr } from '../../utils/userQr'

export type UserQrModalMode = 'my-qr' | 'scan'

type ScannedProfileResult = AuthUser & {
  friendshipStatus?: ContactUser['friendshipStatus']
  requestDirection?: 'incoming' | 'outgoing' | null
  contactId?: string | null
}

type UserQrModalProps = {
  isOpen: boolean
  initialMode?: UserQrModalMode
  targetUser?: AuthUser | ContactUser | null
  currentUser: AuthUser | null
  onClose: () => void
  onOpenProfile: (user: AuthUser | ContactUser) => void
  onSendMessage?: (user: AuthUser | ContactUser) => void
  onFriendUpdated?: () => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

const MODAL_EXIT_MS = 160

export function UserQrModal({
  isOpen,
  initialMode = 'my-qr',
  targetUser,
  currentUser,
  onClose,
  onOpenProfile,
  onSendMessage,
  onFriendUpdated,
  pushToast,
}: UserQrModalProps) {
  const { t } = useTranslation('panels')
  const [shouldRender, setShouldRender] = useState(isOpen)
  const [isClosing, setIsClosing] = useState(false)
  const [mode, setMode] = useState<UserQrModalMode>(initialMode)
  const [qrDataUrl, setQrDataUrl] = useState<string>('')
  const [copiedLink, setCopiedLink] = useState(false)

  const [cameraActive, setCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [manualInput, setManualInput] = useState('')
  const [isLookingUp, setIsLookingUp] = useState(false)
  const [scanError, setScanError] = useState('')
  const [scannedUser, setScannedUser] = useState<ScannedProfileResult | null>(null)
  const [isSendingFriend, setIsSendingFriend] = useState(false)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const lastScannedCodeRef = useRef<string>('')
  const closeTimerRef = useRef<number | null>(null)
  const shouldRenderRef = useRef(shouldRender)
  shouldRenderRef.current = shouldRender

  const qrSubject = targetUser || currentUser
  const isViewingOwnQr = !targetUser || (currentUser && String(targetUser.id) === String(currentUser.id))

  const qrValue = useMemo(() => buildUserQrValue(qrSubject), [qrSubject])
  const qrSlug = useMemo(() => buildProfileSlug(qrSubject), [qrSubject])

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setCameraActive(false)
  }, [])

  const requestClose = useCallback(() => {
    if (closeTimerRef.current !== null) return
    stopCamera()
    setIsClosing(true)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setShouldRender(false)
      setIsClosing(false)
      onClose()
    }, MODAL_EXIT_MS)
  }, [onClose, stopCamera])

  useEffect(() => {
    if (isOpen) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
      setShouldRender(true)
      setIsClosing(false)
      setMode(initialMode)
      setScannedUser(null)
      setScanError('')
      setCameraError('')
      setManualInput('')
      lastScannedCodeRef.current = ''
      setCameraActive(initialMode === 'scan')
      return
    }

    stopCamera()
    if (shouldRenderRef.current && closeTimerRef.current === null) {
      setIsClosing(true)
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null
        setShouldRender(false)
        setIsClosing(false)
      }, MODAL_EXIT_MS)
    }
  }, [isOpen, initialMode, stopCamera])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!isOpen || !qrValue) {
      setQrDataUrl('')
      return
    }
    let cancelled = false
    QRCode.toDataURL(qrValue, {
      width: 260,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url)
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('')
      })
    return () => {
      cancelled = true
    }
  }, [isOpen, qrValue])

  useEffect(() => {
    if (!shouldRender) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        requestClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [shouldRender, requestClose])

  const resolveScannedPayload = useCallback(
    async (rawText: string) => {
      const identifier = parseScannedUserQr(rawText)
      if (!identifier) {
        setScanError(
          t('qrInvalidCode', {
            defaultValue: 'Mã QR không thuộc người dùng hợp lệ trong hệ thống.',
          }),
        )
        return
      }

      stopCamera()
      setIsLookingUp(true)
      setScanError('')
      setScannedUser(null)

      try {
        const { user } = await fetchPublicProfile(identifier)
        setScannedUser(user as ScannedProfileResult)
      } catch (err) {
        setScanError(
          err instanceof Error
            ? err.message
            : t('qrUserNotFound', { defaultValue: 'Không tìm thấy người dùng từ mã QR này.' }),
        )
      } finally {
        setIsLookingUp(false)
      }
    },
    [stopCamera, t],
  )

  useEffect(() => {
    if (!shouldRender || mode !== 'scan' || !cameraActive) {
      stopCamera()
      return
    }

    let cancelled = false
    let scanTimer: number | null = null

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          t('qrCameraUnsupported', {
            defaultValue: 'Trình duyệt không hỗ trợ camera trực tiếp. Hãy tải ảnh mã QR hoặc nhập mã bên dưới.',
          }),
        )
        setCameraActive(false)
        return
      }

      try {
        setCameraError('')
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }

        const { default: jsQR } = await import('jsqr')
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }

        streamRef.current = stream
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play().catch(() => undefined)
        }

        scanTimer = window.setInterval(() => {
          const vid = videoRef.current
          const canvas = canvasRef.current
          if (!vid || !canvas || vid.readyState < 2 || vid.videoWidth === 0 || vid.videoHeight === 0) {
            return
          }

          canvas.width = vid.videoWidth
          canvas.height = vid.videoHeight
          const ctx = canvas.getContext('2d', { willReadFrequently: true })
          if (!ctx) return

          ctx.drawImage(vid, 0, 0, canvas.width, canvas.height)
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'dontInvert',
          })

          if (decoded?.data && decoded.data !== lastScannedCodeRef.current) {
            lastScannedCodeRef.current = decoded.data
            void resolveScannedPayload(decoded.data)
          }
        }, 180)
      } catch (err) {
        if (cancelled) return
        const isPermissionDenied = err instanceof DOMException && err.name === 'NotAllowedError'
        setCameraError(
          isPermissionDenied
            ? t('qrCameraDenied', {
                defaultValue: 'Bạn chưa cấp quyền truy cập camera. Hãy cho phép camera hoặc tải ảnh QR lên.',
              })
            : t('qrCameraUnavailable', {
                defaultValue: 'Không tìm thấy camera khả dụng. Bạn có thể tải ảnh mã QR lên để quét nhanh.',
              }),
        )
        setCameraActive(false)
      }
    }

    void startCamera()

    return () => {
      cancelled = true
      if (scanTimer !== null) {
        window.clearInterval(scanTimer)
      }
      stopCamera()
    }
  }, [shouldRender, mode, cameraActive, resolveScannedPayload, stopCamera, t])

  if (!shouldRender) return null

  function handleSwitchMode(nextMode: UserQrModalMode) {
    setMode(nextMode)
    setScanError('')
    setCameraError('')
    if (nextMode === 'scan') {
      lastScannedCodeRef.current = ''
      if (!scannedUser) {
        setCameraActive(true)
      }
    } else {
      stopCamera()
    }
  }

  async function handleCopyQrLink() {
    if (!qrValue) return
    try {
      await navigator.clipboard.writeText(qrValue)
      setCopiedLink(true)
      pushToast?.(t('qrCopySuccess', { defaultValue: 'Đã sao chép liên kết hồ sơ QR!' }), 'info')
      window.setTimeout(() => setCopiedLink(false), 1800)
    } catch {
      pushToast?.(t('qrCopyFailed', { defaultValue: 'Không thể sao chép liên kết!' }), 'error')
    }
  }

  function handleDownloadQr() {
    if (!qrDataUrl) return
    const anchor = document.createElement('a')
    anchor.href = qrDataUrl
    anchor.download = `qr-${qrSlug || 'profile'}.png`
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
  }

  function handleUploadQrImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setScanError('')
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = async () => {
        const canvas = document.createElement('canvas')
        const maxSide = 1024
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
        canvas.width = Math.max(1, Math.round(img.width * scale))
        canvas.height = Math.max(1, Math.round(img.height * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          setScanError(t('qrReadImageErr', { defaultValue: 'Không thể đọc ảnh mã QR này!' }))
          return
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const { default: jsQR } = await import('jsqr')
        const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'attemptBoth',
        })
        if (!decoded?.data) {
          setScanError(
            t('qrNoCodeInImage', {
              defaultValue: 'Không tìm thấy mã QR rõ nét trong ảnh. Hãy thử ảnh khác!',
            }),
          )
          return
        }
        void resolveScannedPayload(decoded.data)
      }
      img.onerror = () => {
        setScanError(t('qrReadImageErr', { defaultValue: 'Không thể đọc ảnh mã QR này!' }))
      }
      img.src = String(reader.result || '')
    }
    reader.readAsDataURL(file)
  }

  function handleManualSubmit(event: FormEvent) {
    event.preventDefault()
    if (!manualInput.trim()) return
    void resolveScannedPayload(manualInput)
  }

  async function handleQuickAddFriend() {
    if (!scannedUser || isSendingFriend) return
    setIsSendingFriend(true)
    try {
      await sendFriendRequest(String(scannedUser.id))
      setScannedUser((prev) =>
        prev
          ? { ...prev, friendshipStatus: 'pending', requestDirection: 'outgoing' }
          : prev,
      )
      onFriendUpdated?.()
      pushToast?.(t('reqSent'), 'info')
    } catch (err) {
      pushToast?.(
        err instanceof Error
          ? err.message
          : t('reqHandleErr'),
        'error',
      )
    } finally {
      setIsSendingFriend(false)
    }
  }

  const subjectName =
    (qrSubject && 'displayName' in qrSubject && qrSubject.displayName) ||
    qrSubject?.fullName ||
    'User'
  const subjectHandle = qrSubject && 'handle' in qrSubject && qrSubject.handle
    ? `@${String(qrSubject.handle).replace(/^@/, '')}`
    : null

  const isScannedSelf =
    scannedUser && currentUser && String(scannedUser.id) === String(currentUser.id)

  return createPortal(
    <div
      className={`modal-backdrop qr-modal-backdrop${isClosing ? ' is-exiting' : ''}`}
      onClick={requestClose}
      role="presentation"
    >
      <section
        aria-labelledby="qr-modal-title"
        aria-modal="true"
        className="qr-modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
      >
        <header className="qr-modal-header">
          <div className="qr-modal-title-wrap">
            <span className="qr-modal-badge">
              <QrCode size={16} />
            </span>
            <div>
              <h2 id="qr-modal-title">
                {t('qrModalTitle', { defaultValue: 'Mã QR Kết nối' })}
              </h2>
              <p>
                {t('qrModalSubtitle', {
                  defaultValue: 'Chia sẻ mã cá nhân hoặc quét QR để tìm người dùng ngay lập tức.',
                })}
              </p>
            </div>
          </div>
          <button
            aria-label={t('closeBtn', { defaultValue: 'Đóng' })}
            className="qr-modal-close"
            onClick={requestClose}
            type="button"
          >
            <X size={18} />
          </button>
        </header>

        <div className="qr-mode-tabs" role="tablist">
          <button
            aria-selected={mode === 'my-qr'}
            className={`qr-mode-tab${mode === 'my-qr' ? ' is-active' : ''}`}
            onClick={() => handleSwitchMode('my-qr')}
            role="tab"
            type="button"
          >
            <QrCode size={15} />
            <span>
              {isViewingOwnQr
                ? t('qrTabMine', { defaultValue: 'Mã QR của tôi' })
                : t('qrTabProfile', { defaultValue: 'Mã QR hồ sơ' })}
            </span>
          </button>
          <button
            aria-selected={mode === 'scan'}
            className={`qr-mode-tab${mode === 'scan' ? ' is-active' : ''}`}
            onClick={() => handleSwitchMode('scan')}
            role="tab"
            type="button"
          >
            <ScanLine size={15} />
            <span>{t('qrTabScan', { defaultValue: 'Quét mã QR' })}</span>
          </button>
        </div>

        {mode === 'my-qr' ? (
          <div className="qr-mine-body">
            <div className="qr-identity-card">
              <div className="qr-identity-head">
                <AvatarFallback
                  className="qr-identity-avatar"
                  name={subjectName}
                  src={qrSubject?.avatarUrl}
                />
                <div className="qr-identity-meta">
                  <strong>{subjectName}</strong>
                  {subjectHandle ? <span>{subjectHandle}</span> : <span>/profile/{qrSlug}</span>}
                </div>
              </div>

              <div className="qr-frame-box">
                {qrDataUrl ? (
                  <img
                    alt={`QR code ${subjectName}`}
                    className="qr-code-image"
                    decoding="async"
                    src={qrDataUrl}
                  />
                ) : (
                  <div className="qr-code-loading">
                    <Loader2 size={24} className="animate-spin" />
                  </div>
                )}
              </div>

              <p className="qr-helper-note">
                {t('qrShareHint', {
                  defaultValue: 'Mỗi người dùng có một mã QR định danh riêng biệt. Quét để mở nhanh hồ sơ hoặc nhắn tin.',
                })}
              </p>
            </div>

            <div className="qr-action-row">
              <button
                className="cp-btn cp-btn--secondary"
                onClick={handleDownloadQr}
                type="button"
              >
                <Download size={15} />
                <span>{t('qrDownloadBtn', { defaultValue: 'Tải ảnh QR' })}</span>
              </button>
              <button
                className="cp-btn cp-btn--primary"
                onClick={() => void handleCopyQrLink()}
                type="button"
              >
                {copiedLink ? <Check size={15} /> : <Copy size={15} />}
                <span>
                  {copiedLink
                    ? t('qrCopiedBtn', { defaultValue: 'Đã sao chép' })
                    : t('qrCopyLinkBtn', { defaultValue: 'Sao chép liên kết' })}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="qr-scan-body">
            {!scannedUser && (
              <>
                <div className="qr-camera-stage">
                  {cameraActive ? (
                    <>
                      <video
                        ref={videoRef}
                        autoPlay
                        muted
                        playsInline
                        className="qr-camera-video"
                      />
                      <div className="qr-camera-reticle" aria-hidden="true">
                        <span className="qr-corner qr-corner--tl" />
                        <span className="qr-corner qr-corner--tr" />
                        <span className="qr-corner qr-corner--bl" />
                        <span className="qr-corner qr-corner--br" />
                      </div>
                    </>
                  ) : (
                    <div className="qr-camera-placeholder">
                      <CameraOff size={28} />
                      <p>
                        {cameraError ||
                          t('qrCameraPaused', {
                            defaultValue: 'Camera đang tạm dừng. Bật camera hoặc chọn ảnh QR từ thiết bị.',
                          })}
                      </p>
                      <button
                        className="cp-btn cp-btn--primary cp-btn--sm"
                        onClick={() => {
                          lastScannedCodeRef.current = ''
                          setScanError('')
                          setCameraActive(true)
                        }}
                        type="button"
                      >
                        <Camera size={14} />
                        <span>{t('qrStartCameraBtn', { defaultValue: 'Bật camera quét' })}</span>
                      </button>
                    </div>
                  )}
                  <canvas ref={canvasRef} style={{ display: 'none' }} />
                </div>

                <div className="qr-scan-tools">
                  <input
                    ref={fileInputRef}
                    accept="image/*"
                    onChange={handleUploadQrImage}
                    style={{ display: 'none' }}
                    type="file"
                  />
                  <button
                    className="cp-btn cp-btn--secondary"
                    onClick={() => fileInputRef.current?.click()}
                    type="button"
                  >
                    <ImagePlus size={15} />
                    <span>{t('qrUploadImageBtn', { defaultValue: 'Chọn ảnh có mã QR' })}</span>
                  </button>
                  {cameraActive && (
                    <button
                      className="cp-btn cp-btn--ghost"
                      onClick={stopCamera}
                      type="button"
                    >
                      <CameraOff size={15} />
                      <span>{t('qrStopCameraBtn', { defaultValue: 'Tắt camera' })}</span>
                    </button>
                  )}
                </div>

                <form className="qr-manual-form" onSubmit={handleManualSubmit}>
                  <input
                    aria-label={t('qrManualPlaceholder', { defaultValue: 'Hoặc dán link / @handle / mã người dùng' })}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder={t('qrManualPlaceholder', {
                      defaultValue: 'Hoặc dán liên kết / @handle từ mã QR...',
                    })}
                    type="text"
                    value={manualInput}
                  />
                  <button
                    className="cp-btn cp-btn--primary cp-btn--sm"
                    disabled={isLookingUp || manualInput.trim().length < 2}
                    type="submit"
                  >
                    <Search size={14} />
                    <span>{t('qrLookupBtn', { defaultValue: 'Tìm' })}</span>
                  </button>
                </form>
              </>
            )}

            {isLookingUp && (
              <div className="qr-lookup-status">
                <Loader2 size={18} className="animate-spin" />
                <span>{t('qrLookingUp', { defaultValue: 'Đang tra cứu thông tin người dùng...' })}</span>
              </div>
            )}

            {scanError && (
              <div className="qr-scan-error" role="alert">
                {scanError}
              </div>
            )}

            {scannedUser && (
              <div className="qr-found-card">
                <div className="qr-found-head">
                  <AvatarFallback
                    className="qr-found-avatar"
                    name={scannedUser.displayName || scannedUser.fullName}
                    src={scannedUser.avatarUrl}
                  />
                  <div className="qr-found-meta">
                    <strong>{scannedUser.displayName || scannedUser.fullName}</strong>
                    {scannedUser.handle && (
                      <span>@{String(scannedUser.handle).replace(/^@/, '')}</span>
                    )}
                    {isScannedSelf ? (
                      <span className="qr-found-badge is-self">
                        {t('qrSelfBadge', { defaultValue: 'Đây là tài khoản của bạn' })}
                      </span>
                    ) : scannedUser.friendshipStatus === 'accepted' ? (
                      <span className="qr-found-badge is-friend">
                        <UserCheck size={12} /> {t('qrFriendBadge', { defaultValue: 'Bạn bè' })}
                      </span>
                    ) : scannedUser.friendshipStatus === 'pending' ? (
                      <span className="qr-found-badge">
                        {t('qrPendingBadge', { defaultValue: 'Đang chờ kết bạn' })}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="qr-found-actions">
                  <button
                    className="cp-btn cp-btn--secondary"
                    onClick={() => {
                      onOpenProfile(scannedUser)
                      requestClose()
                    }}
                    type="button"
                  >
                    <UserRound size={15} />
                    <span>{t('qrViewProfileBtn', { defaultValue: 'Xem trang cá nhân' })}</span>
                  </button>

                  {!isScannedSelf && onSendMessage && scannedUser.friendshipStatus !== 'blocked' && (
                    <button
                      className="cp-btn cp-btn--primary"
                      onClick={() => {
                        onSendMessage(scannedUser)
                        requestClose()
                      }}
                      type="button"
                    >
                      <MessageCircle size={15} />
                      <span>{t('qrMessageBtn', { defaultValue: 'Nhắn tin' })}</span>
                    </button>
                  )}

                  {!isScannedSelf && (!scannedUser.friendshipStatus || scannedUser.friendshipStatus === 'none') && (
                    <button
                      className="cp-btn cp-btn--secondary"
                      disabled={isSendingFriend}
                      onClick={() => void handleQuickAddFriend()}
                      type="button"
                    >
                      <UserPlus size={15} />
                      <span>
                        {isSendingFriend
                          ? t('qrAddingFriend', { defaultValue: 'Đang gửi...' })
                          : t('qrAddFriendBtn', { defaultValue: 'Kết bạn' })}
                      </span>
                    </button>
                  )}
                </div>

                <button
                  className="qr-rescan-btn"
                  onClick={() => {
                    setScannedUser(null)
                    setScanError('')
                    lastScannedCodeRef.current = ''
                    setCameraActive(true)
                  }}
                  type="button"
                >
                  <RefreshCw size={13} />
                  <span>{t('qrScanAnotherBtn', { defaultValue: 'Quét mã QR khác' })}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>,
    document.body,
  )
}
