import { useState, useRef, useEffect, useCallback } from 'react'
import { X, RefreshCw, Upload, Video, StopCircle, AlertCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'

type StoryCameraViewfinderProps = {
  onCapture: (file: File) => void
  onSelectFile: (file: File) => void
  onClose: () => void
}

export function StoryCameraViewfinder({
  onCapture,
  onSelectFile,
  onClose,
}: StoryCameraViewfinderProps) {
  const { t } = useTranslation('story')
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const recordedChunksRef = useRef<Blob[]>([])
  const recordingTimerRef = useRef<number | null>(null)
  const recordingSecondsRef = useRef(0)
  const cameraSessionRef = useRef(0)

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user')
  const [hasPermission, setHasPermission] = useState<boolean | null>(null)
  const [isRecording, setIsRecording] = useState(false)
  const [recordingSeconds, setRecordingSeconds] = useState(0)
  const [isCameraActive, setIsCameraActive] = useState(false)

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setIsCameraActive(false)
  }, [])

  const startCamera = useCallback(async (mode: 'user' | 'environment') => {
    const sessionId = ++cameraSessionRef.current
    stopStream()
    try {
      const allowCamera = localStorage.getItem('allowCamera') !== 'false'
      const allowMicrophone = localStorage.getItem('allowMicrophone') !== 'false'
      if (!navigator.mediaDevices?.getUserMedia || !allowCamera) {
        setHasPermission(false)
        return
      }

      let stream: MediaStream | null = null
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: mode, width: { ideal: 1080 }, height: { ideal: 1920 } },
          audio: allowMicrophone,
        })
      } catch {
        // Fallback without audio (e.g. mic denied or unavailable) so photo capture still works
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: mode, width: { ideal: 1080 }, height: { ideal: 1920 } },
            audio: false,
          })
        } catch {
          if (mode === 'environment') {
            // Desktop/laptop without rear camera: fall back to front camera
            stream = await navigator.mediaDevices.getUserMedia({
              video: { width: { ideal: 1080 }, height: { ideal: 1920 } },
              audio: false,
            })
            if (cameraSessionRef.current === sessionId) {
              setFacingMode('user')
            }
          } else {
            throw new Error('Camera unavailable')
          }
        }
      }

      if (cameraSessionRef.current !== sessionId) {
        stream.getTracks().forEach(track => track.stop())
        return
      }

      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        videoRef.current.play().catch(e => console.warn('Video play error:', e))
      }
      setHasPermission(true)
      setIsCameraActive(true)
    } catch (err) {
      if (cameraSessionRef.current !== sessionId) return
      console.warn('Camera access error:', err)
      setHasPermission(false)
    }
  }, [stopStream])

  useEffect(() => {
    startCamera(facingMode)
    return () => {
      cameraSessionRef.current += 1
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.onstop = null
        mediaRecorderRef.current.stop()
      }
      stopStream()
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current)
        recordingTimerRef.current = null
      }
    }
  }, [facingMode, startCamera, stopStream])

  const handleFlipCamera = () => {
    setFacingMode(prev => (prev === 'user' ? 'environment' : 'user'))
  }

  const handleTakePhoto = () => {
    if (!videoRef.current) return
    const video = videoRef.current
    if (!video.videoWidth || !video.videoHeight) return

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    if (facingMode === 'user') {
      ctx.translate(canvas.width, 0)
      ctx.scale(-1, 1)
    }

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    canvas.toBlob(blob => {
      if (blob) {
        const file = new File([blob], `story_photo_${Date.now()}.jpg`, { type: 'image/jpeg' })
        stopStream()
        onCapture(file)
      }
    }, 'image/jpeg', 0.92)
  }

  const stopRecording = useCallback(() => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current)
      recordingTimerRef.current = null
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop()
    }
    setIsRecording(false)
  }, [])

  const startRecording = () => {
    if (!streamRef.current || typeof MediaRecorder === 'undefined') return
    recordedChunksRef.current = []

    const candidateMimes = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4',
    ]
    const supportedMime = candidateMimes.find(m => MediaRecorder.isTypeSupported(m))

    try {
      const recorder = new MediaRecorder(
        streamRef.current,
        supportedMime ? { mimeType: supportedMime } : undefined,
      )
      mediaRecorderRef.current = recorder

      recorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data)
        }
      }

      recorder.onstop = () => {
        const actualMime = (recorder.mimeType || supportedMime || 'video/webm').split(';')[0].trim()
        const isMp4 = actualMime === 'video/mp4'
        const finalMime = isMp4 ? 'video/mp4' : 'video/webm'
        const finalExt = isMp4 ? 'mp4' : 'webm'
        const blob = new Blob(recordedChunksRef.current, { type: finalMime })
        const file = new File([blob], `story_video_${Date.now()}.${finalExt}`, { type: finalMime })
        stopStream()
        onCapture(file)
      }

      recorder.start(100)
      setIsRecording(true)
      recordingSecondsRef.current = 0
      setRecordingSeconds(0)

      recordingTimerRef.current = window.setInterval(() => {
        const nextSec = recordingSecondsRef.current + 1
        recordingSecondsRef.current = nextSec
        setRecordingSeconds(nextSec)
        if (nextSec >= 15) {
          stopRecording()
        }
      }, 1000)
    } catch (err) {
      console.error('Failed to start MediaRecorder:', err)
    }
  }

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) {
      stopStream()
      onSelectFile(file)
    }
  }

  return (
    <div className="story-camera-viewfinder-overlay" role="dialog" aria-modal="true" aria-label={t('openCamera', { defaultValue: 'Chụp / Quay Camera' })}>
      <header className="story-camera-header">
        <button
          className="story-camera-circle-btn"
          data-modal-close="true"
          onClick={onClose}
          type="button"
          title={t('close', { defaultValue: 'Đóng' })}
          aria-label={t('close', { defaultValue: 'Đóng' })}
        >
          <X size={24} />
        </button>

        {isRecording && (
          <div className="story-camera-rec-badge">
            <span className="story-camera-rec-dot" />
            <span>00:{recordingSeconds < 10 ? `0${recordingSeconds}` : recordingSeconds} / 00:15</span>
          </div>
        )}

        {isCameraActive && !isRecording && (
          <button
            className="story-camera-circle-btn"
            onClick={handleFlipCamera}
            type="button"
            title={t('flipCamera', { defaultValue: 'Đổi camera' })}
            aria-label={t('flipCamera', { defaultValue: 'Đổi camera' })}
          >
            <RefreshCw size={22} />
          </button>
        )}
      </header>

      <div className="story-camera-viewport">
        {hasPermission === false ? (
          <div className="story-camera-fallback">
            <AlertCircle size={48} color="#f59e0b" style={{ marginBottom: '16px' }} />
            <h3>{t('cameraAccessDeniedTitle', { defaultValue: 'Không thể truy cập Camera' })}</h3>
            <p>{t('cameraAccessDeniedDesc', { defaultValue: 'Trình duyệt chưa được cấp quyền camera hoặc thiết bị không có webcam khả dụng.' })}</p>
            <button
              className="cp-btn cp-btn--primary"
              onClick={() => fileInputRef.current?.click()}
              type="button"
              style={{ marginTop: '16px', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <Upload size={18} />
              <span>{t('chooseMediaFromDevice', { defaultValue: 'Chọn ảnh hoặc video từ máy' })}</span>
            </button>
          </div>
        ) : (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`story-camera-stream ${facingMode === 'user' ? 'is-mirrored' : ''}`}
          />
        )}
      </div>

      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileInputChange}
        accept="image/*,video/*"
        hidden
      />

      <footer className="story-camera-footer">
        <button
          className="story-camera-side-btn"
          onClick={() => fileInputRef.current?.click()}
          type="button"
          title={t('chooseMediaFromDevice', { defaultValue: 'Chọn ảnh hoặc video từ máy' })}
          aria-label={t('chooseMediaFromDevice', { defaultValue: 'Chọn ảnh hoặc video từ máy' })}
          disabled={isRecording}
        >
          <Upload size={22} />
        </button>

        {hasPermission !== false && (
          <div className="story-camera-shutter-wrap">
            {isRecording ? (
              <button
                type="button"
                className="story-camera-shutter is-recording"
                onClick={stopRecording}
                title={t('stopRecording', { defaultValue: 'Dừng quay video' })}
                aria-label={t('stopRecording', { defaultValue: 'Dừng quay video' })}
              >
                <StopCircle size={36} color="#ef4444" fill="#ef4444" />
              </button>
            ) : (
              <button
                type="button"
                className="story-camera-shutter"
                onClick={handleTakePhoto}
                title={t('takePhoto', { defaultValue: 'Chụp ảnh' })}
                aria-label={t('takePhoto', { defaultValue: 'Chụp ảnh' })}
              >
                <div className="story-camera-shutter-inner" />
              </button>
            )}
          </div>
        )}

        {hasPermission !== false && (
          <button
            className={`story-camera-side-btn ${isRecording ? 'is-active-rec' : ''}`}
            onClick={isRecording ? stopRecording : startRecording}
            type="button"
            title={isRecording ? t('stopRecording', { defaultValue: 'Dừng quay video' }) : t('recordVideo', { defaultValue: 'Quay video' })}
            aria-label={isRecording ? t('stopRecording', { defaultValue: 'Dừng quay video' }) : t('recordVideo', { defaultValue: 'Quay video' })}
          >
            <Video size={22} />
          </button>
        )}
      </footer>
    </div>
  )
}
