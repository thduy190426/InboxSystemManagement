import { createPortal } from 'react-dom'
import '../../styles/core/call-redesign.css'
import {
  Mic,
  MicOff,
  Phone,
  Volume2,
  VolumeX,
  Video,
  VideoOff,
  X,
  MonitorUp,
  Minimize2,
  Maximize2,
  PictureInPicture,
  SlidersHorizontal,
  Users,
} from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CallParticipant, CallSession } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { AdminSelect } from '../views/admin/AdminSelect'
import { useCallOverlayController } from '../../hooks/media/useCallOverlayController'
import { useActiveSpeakers } from '../../hooks/media/core/useActiveSpeakers'

export type CallOverlayProps = {
  call: CallSession
  currentUserId: string
  onClear: () => void
  onError: (message: string) => void
}

type RemotePeerState = {
  participant: CallParticipant
  stream: MediaStream
  hasVideo: boolean
  connectionState: RTCPeerConnectionState
  isAudioMuted?: boolean
}

type SinkSelectableMediaElement = HTMLMediaElement & {
  setSinkId?: (sinkId: string) => Promise<void>
}

function attachStream(node: HTMLMediaElement | null, stream: MediaStream) {
  if (!node || node.srcObject === stream) {
    return
  }
  node.srcObject = stream
}

type RemoteAudioProps = {
  stream: MediaStream
  isSpeakerOn: boolean
  selectedAudioOutputId: string
  canSelectAudioOutput: boolean
}

const RemoteAudio = memo(function RemoteAudio({
  stream,
  isSpeakerOn,
  selectedAudioOutputId,
  canSelectAudioOutput,
}: RemoteAudioProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    attachStream(audioRef.current, stream)
  }, [stream])

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = !isSpeakerOn
    }
  }, [isSpeakerOn])

  useEffect(() => {
    if (!canSelectAudioOutput || !audioRef.current) {
      return
    }
    const media = audioRef.current as SinkSelectableMediaElement
    media.setSinkId?.(selectedAudioOutputId || 'default').catch(() => undefined)
  }, [canSelectAudioOutput, selectedAudioOutputId])

  return <audio ref={audioRef} autoPlay hidden />
})

function SpeakingBars({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`call-speaking-bars${compact ? ' is-compact' : ''}`} aria-hidden="true">
      <span className="call-speaking-bar" />
      <span className="call-speaking-bar" />
      <span className="call-speaking-bar" />
    </span>
  )
}

type RemoteVideoTileProps = {
  remotePeer: RemotePeerState
  isSpeaking: boolean
}

const RemoteVideoTile = memo(function RemoteVideoTile({ remotePeer, isSpeaking }: RemoteVideoTileProps) {
  const { t } = useTranslation()
  const videoRef = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    attachStream(videoRef.current, remotePeer.stream)
  }, [remotePeer.stream])

  const showSpeaking = isSpeaking && !remotePeer.isAudioMuted

  return (
    <div
      className={`remote-video-tile${showSpeaking ? ' is-speaking' : ''}`}
      data-speaking={showSpeaking ? 'true' : undefined}
    >
      <video
        className={remotePeer.hasVideo ? 'remote-video' : 'remote-video is-hidden'}
        ref={videoRef}
        autoPlay
        muted
        playsInline
      />
      {!remotePeer.hasVideo ? (
        <div className="call-video-avatar">
          <div className={`call-video-avatar-ring${showSpeaking ? ' is-speaking' : ''}`}>
            <AvatarFallback name={remotePeer.participant.fullName} src={remotePeer.participant.avatarUrl || null} />
          </div>
          <strong>{remotePeer.participant.fullName}</strong>
          {remotePeer.isAudioMuted ? (
            <div className="call-audio-muted-pill">
              <MicOff size={14} />
              <span>{t('micOff', { defaultValue: 'Đã tắt Mic' })}</span>
            </div>
          ) : null}
        </div>
      ) : (
        <div className={`remote-tile-badge${showSpeaking ? ' is-speaking' : ''}`}>
          {showSpeaking ? <SpeakingBars compact /> : null}
          <span>{remotePeer.participant.fullName}</span>
          {remotePeer.isAudioMuted ? <MicOff size={13} /> : null}
        </div>
      )}
    </div>
  )
})

function formatCallDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function CallOverlay(props: CallOverlayProps) {
  const {
    audioInputs,
    audioOutputs,
    activeParticipants,
    callShellRef,
    callStatus,
    canSelectAudioOutput,
    canShowVideo,
    closeOverlay,
    currentUserNumericId,
    dragOverlay,
    dragPosition,
    elapsedSeconds,
    fullStatusLabel,
    handleAccept,
    hangUp,
    isCaller,
    isCameraOn,
    isDragging,
    isEnded,
    isMicOn,
    isMinimized,
    isOverlayClosing,
    isPiPMode,
    pipContainer,
    isResizing,
    isScreenSharing,
    isSpeakerOn,
    localAvatarName,
    localAvatarUrl,
    localStreamRef,
    localVideoRef,
    overlaySize,
    primaryRemote,
    rejectCall,
    remoteAvatarUrl,
    remoteName,
    remotePeerList,
    resizeOverlay,
    selectedAudioInputId,
    selectedAudioOutputId,
    selectedVideoInputId,
    setIsMinimized,
    setSelectedAudioInputId,
    setSelectedAudioOutputId,
    setSelectedVideoInputId,
    startDraggingOverlay,
    startResizingOverlay,
    stopDraggingOverlay,
    stopResizingOverlay,
    t,
    toggleCamera,
    toggleMic,
    togglePiP,
    toggleScreenShare,
    toggleSpeaker,
    videoInputs,
  } = useCallOverlayController(props)

  const [showDevices, setShowDevices] = useState(false)

  const speakerPeers = useMemo(
    () =>
      remotePeerList.map((peer) => ({
        userId: peer.participant.userId,
        stream: peer.stream,
        isAudioMuted: peer.isAudioMuted,
      })),
    [remotePeerList],
  )

  const speakingIds = useActiveSpeakers({
    enabled: !isEnded,
    localStreamRef,
    isLocalMicOn: isMicOn,
    remotePeers: speakerPeers,
  })

  const isLocalSpeaking = isMicOn && speakingIds.has('local')
  const isAnyRemoteSpeaking = remotePeerList.some(
    (peer) => !peer.isAudioMuted && speakingIds.has(String(peer.participant.userId)),
  )

  useEffect(() => {
    if (isEnded || isMinimized) {
      setShowDevices(false)
    }
  }, [isEnded, isMinimized])

  useEffect(() => {
    if (isMinimized || isOverlayClosing) return undefined
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (showDevices) {
        setShowDevices(false)
      } else if (isEnded) {
        closeOverlay()
      } else if (!isPiPMode) {
        setIsMinimized(true)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isMinimized, isOverlayClosing, showDevices, isEnded, isPiPMode, closeOverlay, setIsMinimized])

  const { call } = props
  const isGroupCall = call.participants.length > 2
  const activeParticipantIds = new Set(activeParticipants.map((p) => p.userId))
  const waitingParticipants = isGroupCall
    ? call.participants.filter((p) => p.userId !== currentUserNumericId && !activeParticipantIds.has(p.userId))
    : []

  const videoGridClass =
    remotePeerList.length <= 1
      ? 'remote-video-grid is-single'
      : remotePeerList.length === 2
        ? 'remote-video-grid is-two'
        : remotePeerList.length <= 4
          ? 'remote-video-grid is-quad'
          : 'remote-video-grid is-many'

  const callKindLabel = isGroupCall
    ? canShowVideo
      ? t('groupVideoCall', { defaultValue: 'Video nhóm' })
      : t('groupAudioCall', { defaultValue: 'Gọi nhóm' })
    : canShowVideo
      ? t('videoCall', { defaultValue: 'Gọi video' })
      : t('audioCall', { defaultValue: 'Gọi thoại' })

  const CallKindIcon = isGroupCall ? Users : canShowVideo ? Video : Phone
  const isDangerOutcome = ['declined', 'missed', 'timeout', 'failed'].includes(callStatus)
  const statusDotClass = isEnded
    ? isDangerOutcome
      ? 'call-status-dot is-ended-danger'
      : 'call-status-dot'
    : callStatus === 'ongoing'
      ? 'call-status-dot is-ongoing'
      : 'call-status-dot is-ringing'

  const callWindowShell = (
      <div
        className={[
          'call-window-shell',
          canShowVideo && !isEnded ? 'is-video' : '',
          isGroupCall && !isEnded ? (canShowVideo ? 'is-group-video' : 'is-group-audio') : '',
          isEnded ? 'is-ended' : '',
          isMinimized ? 'is-minimized' : '',
          dragPosition && !isEnded && !isMinimized && !isPiPMode ? 'is-positioned' : '',
          overlaySize && !isEnded && !isMinimized && !isPiPMode ? 'is-sized' : '',
          isDragging ? 'is-dragging' : '',
          isResizing ? 'is-resizing' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        ref={callShellRef}
        style={{
          ...(dragPosition && !isEnded && !isMinimized && !isPiPMode
            ? { left: `${dragPosition.x}px`, top: `${dragPosition.y}px` }
            : {}),
          ...(overlaySize && !isEnded && !isMinimized && !isPiPMode
            ? { width: `${overlaySize.width}px`, height: `${overlaySize.height}px` }
            : {}),
        }}
      >
        <section className={canShowVideo && !isEnded ? 'call-window is-video' : 'call-window'}>
          <header
            className="call-header"
            onPointerCancel={stopDraggingOverlay}
            onPointerDown={startDraggingOverlay}
            onPointerMove={dragOverlay}
            onPointerUp={stopDraggingOverlay}
          >
            <div className="call-header-meta">
              <div className="call-header-avatar">
                <AvatarFallback name={remoteName} src={remoteAvatarUrl} />
              </div>
              <div className="call-header-text">
                <div className="call-header-title-row">
                  <strong>{remoteName}</strong>
                  {!isMinimized && (
                    <span className="call-type-pill">
                      <CallKindIcon size={11} />
                      <span>{callKindLabel}</span>
                    </span>
                  )}
                </div>
                <div className="call-header-status-row">
                  <span className={statusDotClass} aria-hidden="true" />
                  <span className="call-header-status-text">{fullStatusLabel}</span>
                </div>
              </div>
            </div>

            <div className="call-header-actions">
              {isEnded ? (
                <button
                  className="call-header-btn"
                  onClick={closeOverlay}
                  title={t('close', { defaultValue: 'Đóng' })}
                  aria-label={t('close', { defaultValue: 'Đóng' })}
                  type="button"
                >
                  <X size={17} />
                </button>
              ) : isMinimized ? (
                <>
                  <button
                    className={`call-header-btn ${!isMicOn ? 'is-muted' : ''}`}
                    onClick={toggleMic}
                    title={isMicOn ? t('turnOffMic', { defaultValue: 'Tắt mic' }) : t('turnOnMic', { defaultValue: 'Bật mic' })}
                    aria-label={isMicOn ? t('turnOffMic', { defaultValue: 'Tắt mic' }) : t('turnOnMic', { defaultValue: 'Bật mic' })}
                    type="button"
                  >
                    {isMicOn ? <Mic size={16} /> : <MicOff size={16} />}
                  </button>
                  <button
                    className="call-header-btn"
                    onClick={() => setIsMinimized(false)}
                    title={t('maximize', { defaultValue: 'Phóng to' })}
                    aria-label={t('maximize', { defaultValue: 'Phóng to' })}
                    type="button"
                  >
                    <Maximize2 size={16} />
                  </button>
                  <button
                    className="call-header-btn is-danger"
                    onClick={hangUp}
                    title={t('endCall', { defaultValue: 'Kết thúc' })}
                    aria-label={t('endCall', { defaultValue: 'Kết thúc' })}
                    type="button"
                  >
                    <Phone size={15} fill="currentColor" style={{ transform: 'rotate(135deg)' }} />
                  </button>
                </>
              ) : (
                <>
                  {canShowVideo && (
                    <button
                      className={`call-header-btn ${isPiPMode ? 'is-active' : ''}`}
                      onClick={togglePiP}
                      title={isPiPMode ? t('closePip', { defaultValue: 'Đóng PiP' }) : t('openPip', { defaultValue: 'Mở PiP (Picture-in-Picture)' })}
                      aria-label={isPiPMode ? t('closePip', { defaultValue: 'Đóng PiP' }) : t('openPip', { defaultValue: 'Mở PiP (Picture-in-Picture)' })}
                      type="button"
                    >
                      <PictureInPicture size={17} />
                    </button>
                  )}
                  {!isPiPMode && (
                    <button
                      className="call-header-btn"
                      onClick={() => setIsMinimized(true)}
                      title={t('minimize', { defaultValue: 'Thu nhỏ' })}
                      aria-label={t('minimize', { defaultValue: 'Thu nhỏ' })}
                      type="button"
                    >
                      <Minimize2 size={17} />
                    </button>
                  )}
                  <button
                    className="call-header-btn"
                    onClick={hangUp}
                    title={t('close', { defaultValue: 'Đóng' })}
                    aria-label={t('close', { defaultValue: 'Đóng' })}
                    type="button"
                  >
                    <X size={17} />
                  </button>
                </>
              )}
            </div>
          </header>

          {isEnded ? (
            <footer className="call-ended-footer">
              <div className="call-ended-meta">
                <CallKindIcon size={14} />
                <span>{callKindLabel}</span>
                {elapsedSeconds > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{t('callDurationLabel', { time: formatCallDuration(elapsedSeconds), defaultValue: `Thời lượng: ${formatCallDuration(elapsedSeconds)}` })}</span>
                  </>
                )}
              </div>
              <button type="button" className="call-ended-close-btn" data-modal-close="true" onClick={closeOverlay}>
                {t('closeCallCard', { defaultValue: 'Đóng' })}
              </button>
            </footer>
          ) : (
            <>
              {isGroupCall && (waitingParticipants.length > 0 || activeParticipants.length > 0) && !isMinimized && (
                <div className="call-group-status-strip">
                  <span className="call-group-chip is-joined">
                    {t('joinedCountLabel', { count: activeParticipants.length, defaultValue: `${activeParticipants.length} đã tham gia` })}
                  </span>
                  {waitingParticipants.slice(0, 4).map((p) => (
                    <span key={p.userId} className="call-group-chip is-ringing">
                      {p.fullName} · {t('ringingShort', { defaultValue: 'Đang gọi' })}
                    </span>
                  ))}
                  {waitingParticipants.length > 4 && (
                    <span className="call-group-chip is-ringing">+{waitingParticipants.length - 4}</span>
                  )}
                </div>
              )}

              <div className={canShowVideo ? 'call-stage is-grid' : 'call-stage'}>
                {remotePeerList.map((remotePeer) => (
                  <RemoteAudio
                    key={`audio-${remotePeer.participant.userId}`}
                    stream={remotePeer.stream}
                    isSpeakerOn={isSpeakerOn}
                    selectedAudioOutputId={selectedAudioOutputId}
                    canSelectAudioOutput={canSelectAudioOutput}
                  />
                ))}

                {canShowVideo ? (
                  <>
                    <div className={videoGridClass}>
                      {remotePeerList.length ? (
                        remotePeerList.map((remotePeer) => (
                          <RemoteVideoTile
                            key={remotePeer.participant.userId}
                            remotePeer={remotePeer}
                            isSpeaking={speakingIds.has(String(remotePeer.participant.userId))}
                          />
                        ))
                      ) : (
                        <div className="remote-video-tile">
                          <div className="call-video-avatar">
                            <AvatarFallback name={remoteName} src={remoteAvatarUrl} />
                            <strong>{remoteName}</strong>
                            <span className="call-video-waiting-text">
                              {fullStatusLabel || t('waitingToJoin', { defaultValue: 'Đang chờ kết nối' })}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    <div
                      className={`local-video-frame${isLocalSpeaking ? ' is-speaking' : ''}`}
                      data-speaking={isLocalSpeaking ? 'true' : undefined}
                    >
                      <video
                        className={[
                          'local-video',
                          !isCameraOn && !isScreenSharing ? 'is-hidden' : '',
                          isScreenSharing ? 'is-screen-sharing' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        ref={localVideoRef}
                        autoPlay
                        muted
                        playsInline
                      />
                      {!isCameraOn && !isScreenSharing && (
                        <div className="local-video-avatar">
                          <AvatarFallback name={localAvatarName} src={localAvatarUrl} />
                        </div>
                      )}
                      {isLocalSpeaking ? (
                        <span
                          className="call-local-speaking-badge"
                          aria-label={t('speakingLabel', { defaultValue: 'Đang nói' })}
                        >
                          <SpeakingBars compact />
                        </span>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <div className="audio-call-stage">
                    <div
                      className={`audio-call-avatar-ring${callStatus === 'ringing' ? ' is-ringing' : ''}${isAnyRemoteSpeaking || isLocalSpeaking ? ' is-speaking' : ''}`}
                    >
                      <AvatarFallback name={remoteName} src={remoteAvatarUrl} />
                    </div>
                    <div className="audio-call-identity">
                      <strong>{remoteName}</strong>
                      <span>{fullStatusLabel}</span>
                    </div>
                    {isGroupCall && (
                      <div className="call-group-avatar-cluster">
                        {call.participants.slice(0, 5).map((p) => {
                          const memberSpeaking =
                            p.userId === currentUserNumericId
                              ? isLocalSpeaking
                              : speakingIds.has(String(p.userId))
                          return (
                            <div
                              key={p.id}
                              className={`call-group-mini-avatar${memberSpeaking ? ' is-speaking' : ''}`}
                              title={memberSpeaking ? `${p.fullName} · ${t('speakingLabel', { defaultValue: 'Đang nói' })}` : p.fullName}
                            >
                              <AvatarFallback name={p.fullName} src={p.avatarUrl || null} />
                            </div>
                          )
                        })}
                        {call.participants.length > 5 && (
                          <span className="call-group-mini-more">+{call.participants.length - 5}</span>
                        )}
                      </div>
                    )}
                    {primaryRemote?.isAudioMuted ? (
                      <div className="call-audio-muted-pill">
                        <MicOff size={14} />
                        <span>{t('micOff', { defaultValue: 'Đã tắt Mic' })}</span>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>

              <div className={`call-device-drawer ${showDevices ? 'is-open' : ''}`} aria-hidden={!showDevices}>
                <div className="call-device-drawer-inner">
                  <div className="call-device-panel" data-device-count={canShowVideo ? 3 : 2}>
                    <div className="call-device-field">
                      <span className="call-device-label">
                        <Mic size={12} aria-hidden="true" />
                        <span>{t('micDeviceLabel', { defaultValue: 'Micro' })}</span>
                      </span>
                      <AdminSelect
                        className="call-device-select"
                        placement="top"
                        align="left"
                        ariaLabel={t('micDeviceLabel', { defaultValue: 'Micro' })}
                        disabled={!showDevices}
                        value={selectedAudioInputId}
                        onChange={(val) => setSelectedAudioInputId(val)}
                        options={
                          audioInputs.length
                            ? audioInputs.map((device) => ({ value: device.id, label: device.label }))
                            : [{ value: '', label: t('defaultMic', { defaultValue: 'Micro mặc định' }) }]
                        }
                      />
                    </div>

                    <div className="call-device-field">
                      <span className="call-device-label">
                        <Volume2 size={12} aria-hidden="true" />
                        <span>{t('speakerDeviceLabel', { defaultValue: 'Loa' })}</span>
                      </span>
                      <AdminSelect
                        className="call-device-select"
                        placement="top"
                        align={canShowVideo ? 'left' : 'right'}
                        ariaLabel={t('speakerDeviceLabel', { defaultValue: 'Loa' })}
                        disabled={!showDevices || !canSelectAudioOutput}
                        value={selectedAudioOutputId}
                        onChange={(val) => setSelectedAudioOutputId(val)}
                        options={[
                          { value: 'default', label: t('defaultSpeaker', { defaultValue: 'Loa mặc định' }) },
                          ...audioOutputs.map((device) => ({ value: device.id, label: device.label })),
                        ]}
                      />
                    </div>

                    {canShowVideo && (
                      <div className="call-device-field">
                        <span className="call-device-label">
                          <Video size={12} aria-hidden="true" />
                          <span>{t('cameraDeviceLabel', { defaultValue: 'Camera' })}</span>
                        </span>
                        <AdminSelect
                          className="call-device-select"
                          placement="top"
                          align="right"
                          ariaLabel={t('cameraDeviceLabel', { defaultValue: 'Camera' })}
                          disabled={!showDevices}
                          value={selectedVideoInputId}
                          onChange={(val) => setSelectedVideoInputId(val)}
                          options={
                            videoInputs.length
                              ? videoInputs.map((device) => ({ value: device.id, label: device.label }))
                              : [{ value: '', label: t('defaultCamera', { defaultValue: 'Camera mặc định' }) }]
                          }
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <footer className="call-controls">
                <button
                  className={`call-control ${!isMicOn ? 'is-muted' : ''}`}
                  onClick={toggleMic}
                  title={isMicOn ? t('turnOffMic', { defaultValue: 'Tắt mic' }) : t('turnOnMic', { defaultValue: 'Bật mic' })}
                  aria-label={isMicOn ? t('turnOffMic', { defaultValue: 'Tắt mic' }) : t('turnOnMic', { defaultValue: 'Bật mic' })}
                  type="button"
                >
                  {isMicOn ? <Mic size={20} /> : <MicOff size={20} />}
                </button>
                <button
                  className={`call-control ${!isSpeakerOn ? 'is-muted' : ''}`}
                  onClick={toggleSpeaker}
                  title={isSpeakerOn ? t('turnOffSpeaker', { defaultValue: 'Tắt loa' }) : t('turnOnSpeaker', { defaultValue: 'Bật loa' })}
                  aria-label={isSpeakerOn ? t('turnOffSpeaker', { defaultValue: 'Tắt loa' }) : t('turnOnSpeaker', { defaultValue: 'Bật loa' })}
                  type="button"
                >
                  {isSpeakerOn ? <Volume2 size={20} /> : <VolumeX size={20} />}
                </button>
                {(callStatus !== 'ringing' || isCaller || canShowVideo) && (
                  <button
                    className={`call-control ${isCameraOn ? 'is-active' : callStatus === 'ringing' && !isCaller ? 'is-muted' : ''}`}
                    onClick={() => void toggleCamera()}
                    title={isCameraOn ? t('turnOffCam', { defaultValue: 'Tắt camera' }) : t('turnOnCam', { defaultValue: 'Bật camera' })}
                    aria-label={isCameraOn ? t('turnOffCam', { defaultValue: 'Tắt camera' }) : t('turnOnCam', { defaultValue: 'Bật camera' })}
                    type="button"
                  >
                    {isCameraOn ? <Video size={20} /> : <VideoOff size={20} />}
                  </button>
                )}
                {callStatus === 'ongoing' && (
                  isScreenSharing ? (
                    <button
                      className="call-control is-danger is-pill"
                      onClick={toggleScreenShare}
                      title={t('stopShare', { defaultValue: 'Dừng chia sẻ' })}
                      aria-label={t('stopShare', { defaultValue: 'Dừng chia sẻ' })}
                      type="button"
                    >
                      <MonitorUp size={18} />
                      <span>{t('stopShare', { defaultValue: 'Dừng chia sẻ' })}</span>
                    </button>
                  ) : (
                    <button
                      className="call-control"
                      onClick={toggleScreenShare}
                      title={t('shareScreen', { defaultValue: 'Chia sẻ màn hình' })}
                      aria-label={t('shareScreen', { defaultValue: 'Chia sẻ màn hình' })}
                      type="button"
                    >
                      <MonitorUp size={20} />
                    </button>
                  )
                )}
                <button
                  className={`call-control ${showDevices ? 'is-active' : ''}`}
                  onClick={() => setShowDevices((prev) => !prev)}
                  title={t('callDevices', { defaultValue: 'Thiết bị âm thanh & hình ảnh' })}
                  aria-label={t('callDevices', { defaultValue: 'Thiết bị âm thanh & hình ảnh' })}
                  aria-expanded={showDevices}
                  type="button"
                >
                  <SlidersHorizontal size={19} />
                </button>
                {callStatus === 'ringing' && !isCaller ? (
                  <>
                    <button
                      className="call-control is-danger"
                      onClick={rejectCall}
                      title={t('decline', { defaultValue: 'Từ chối' })}
                      aria-label={t('decline', { defaultValue: 'Từ chối' })}
                      type="button"
                    >
                      <Phone size={20} fill="currentColor" style={{ transform: 'rotate(135deg)' }} />
                    </button>
                    <button
                      className="call-control is-accept"
                      data-modal-confirm="true"
                      onClick={handleAccept}
                      title={t('accept', { defaultValue: 'Nhận' })}
                      aria-label={t('accept', { defaultValue: 'Nhận' })}
                      type="button"
                    >
                      <Phone size={20} fill="currentColor" />
                    </button>
                  </>
                ) : (
                  <button
                    className="call-control is-danger"
                    onClick={hangUp}
                    title={t('endCall', { defaultValue: 'Kết thúc' })}
                    aria-label={t('endCall', { defaultValue: 'Kết thúc' })}
                    type="button"
                  >
                    <Phone size={20} fill="currentColor" style={{ transform: 'rotate(135deg)' }} />
                  </button>
                )}
              </footer>
            </>
          )}

          {!isEnded && !isMinimized && (
            <button
              aria-label={t('resize', { defaultValue: 'Thay đổi kích thước' })}
              className="call-resize-handle"
              onPointerCancel={stopResizingOverlay}
              onPointerDown={startResizingOverlay}
              onPointerMove={resizeOverlay}
              onPointerUp={stopResizingOverlay}
              title={t('resize', { defaultValue: 'Thay đổi kích thước' })}
              type="button"
            />
          )}
        </section>
      </div>
  )

  if (isPiPMode && pipContainer) {
    return createPortal(callWindowShell, pipContainer)
  }

  return (
    <div
      className={`call-overlay ${isOverlayClosing ? 'is-exiting' : ''} ${isMinimized ? 'is-minimized' : ''}`}
      role="dialog"
      aria-modal={!isMinimized}
      aria-label={remoteName}
    >
      {callWindowShell}
    </div>
  )
}
