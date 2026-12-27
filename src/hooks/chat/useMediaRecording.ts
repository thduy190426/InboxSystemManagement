import { useCallback, useEffect, useRef, useState } from 'react'
import i18n from '../../i18n'

export function useMediaRecording() {
  const [recordingKind, setRecordingKind] = useState<'audio' | 'video' | null>(null)
  const [recordingDuration, setRecordingDuration] = useState(0)
  const [recordingError, setRecordingError] = useState('')
  
  const [recordedMediaUrl, setRecordedMediaUrl] = useState('')
  const [recordedMediaFile, setRecordedMediaFile] = useState<File | null>(null)
  const [recordedMediaKind, setRecordedMediaKind] = useState<'audio' | 'video' | null>(null)

  const recordingChunksRef = useRef<Blob[]>([])
  const recordingStreamRef = useRef<MediaStream | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const recordingTimerRef = useRef<number | null>(null)
  const videoPreviewRef = useRef<HTMLVideoElement>(null)
  const recordedMediaUrlRef = useRef('')

  useEffect(() => {
    recordedMediaUrlRef.current = recordedMediaUrl
  }, [recordedMediaUrl])

  useEffect(() => {
    if (recordingKind === 'video' && videoPreviewRef.current && recordingStreamRef.current) {
      videoPreviewRef.current.srcObject = recordingStreamRef.current
    }
  }, [recordingKind])

  const isUnmountedRef = useRef(false)

  useEffect(() => {
    isUnmountedRef.current = false
    return () => {
      isUnmountedRef.current = true
      if (recordingTimerRef.current) {
        window.clearInterval(recordingTimerRef.current)
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.onstop = null
        mediaRecorderRef.current.stop()
      }
      recordingStreamRef.current?.getTracks().forEach((track) => track.stop())
      recordingStreamRef.current = null
      if (recordedMediaUrlRef.current) {
        URL.revokeObjectURL(recordedMediaUrlRef.current)
      }
    }
  }, [])

  const clearRecordedMedia = useCallback(() => {
    if (recordedMediaUrl) {
      URL.revokeObjectURL(recordedMediaUrl)
    }

    setRecordedMediaUrl('')
    setRecordedMediaFile(null)
    setRecordedMediaKind(null)
    setRecordingDuration(0)
  }, [recordedMediaUrl])

  const getSupportedAudioMimeType = useCallback(() => {
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
    return candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate)) || ''
  }, [])

  const getSupportedVideoMimeType = useCallback(() => {
    const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    return candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate)) || ''
  }, [])

  const normalizeRecordedMimeType = useCallback((rawType: string, kind: 'audio' | 'video') => {
    const base = String(rawType || '').split(';')[0].trim().toLowerCase()
    if (!base) {
      return kind === 'audio' ? 'audio/webm' : 'video/webm'
    }
    if (base === 'video/x-matroska') {
      return 'video/webm'
    }
    if (base === 'audio/x-matroska') {
      return 'audio/webm'
    }
    return base
  }, [])

  const getMediaFileExtension = useCallback((type: string, kind: 'audio' | 'video') => {
    const base = String(type || '').split(';')[0].trim().toLowerCase()
    if (base.includes('quicktime')) {
      return 'mov'
    }
    if (base.includes('mp4')) {
      return kind === 'audio' ? 'm4a' : 'mp4'
    }
    if (base.includes('ogg')) {
      return 'ogg'
    }
    return 'webm'
  }, [])

  const startMediaRecording = useCallback(async (kind: 'audio' | 'video') => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setRecordingError(i18n.t('chatapp.mediaRecUnsupported', { defaultValue: 'Trình duyệt không hỗ trợ ghi âm/ghi hình!' }))
      return
    }

    const allowMic = localStorage.getItem('allowMicrophone') !== 'false'
    const allowCam = localStorage.getItem('allowCamera') !== 'false'
    if (kind === 'audio' && !allowMic) {
      setRecordingError(i18n.t('chatapp.mediaRecMicDisabled', { defaultValue: 'Bạn đã tắt quyền sử dụng Microphone trong Cài đặt!' }))
      return
    }
    if (kind === 'video' && !allowCam) {
      setRecordingError(i18n.t('chatapp.mediaRecCamDisabled', { defaultValue: 'Bạn đã tắt quyền sử dụng Camera trong Cài đặt!' }))
      return
    }

    let stream: MediaStream | null = null
    try {
      clearRecordedMedia()
      setRecordingError('')

      stream = await navigator.mediaDevices.getUserMedia(
        kind === 'audio' ? { audio: true } : { audio: allowMic, video: true },
      )
      if (isUnmountedRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      const mimeType = kind === 'audio' ? getSupportedAudioMimeType() : getSupportedVideoMimeType()
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)

      recordingChunksRef.current = []
      recordingStreamRef.current = stream
      mediaRecorderRef.current = recorder
      
      if (kind === 'video' && videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream
      }

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recordingChunksRef.current.push(event.data)
        }
      }

      recorder.onstop = () => {
        const rawType = recorder.mimeType || mimeType || (kind === 'audio' ? 'audio/webm' : 'video/webm')
        const baseMime = normalizeRecordedMimeType(rawType, kind)
        const blob = new Blob(recordingChunksRef.current, { type: rawType })
        const extension = getMediaFileExtension(baseMime, kind)
        const file = new File([blob], `${kind}-message-${Date.now()}.${extension}`, { type: baseMime })
        const url = URL.createObjectURL(blob)

        if (!isUnmountedRef.current) {
          setRecordedMediaFile(file)
          setRecordedMediaUrl(url)
          setRecordedMediaKind(kind)
        } else {
          URL.revokeObjectURL(url)
        }
        recordingChunksRef.current = []
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop())
        recordingStreamRef.current = null
        mediaRecorderRef.current = null
      }

      recorder.start()
      setRecordingKind(kind)
      setRecordingDuration(0)
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingDuration((current) => current + 1)
      }, 1000)
    } catch {
      stream?.getTracks().forEach((track) => track.stop())
      if (!isUnmountedRef.current) {
        setRecordingError(i18n.t('chatapp.mediaRecAccessErr', { defaultValue: 'Không thể truy cập micro/camera!' }))
      }
    }
  }, [clearRecordedMedia, getSupportedAudioMimeType, getSupportedVideoMimeType, getMediaFileExtension, normalizeRecordedMimeType])

  const stopMediaRecording = useCallback(() => {
    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current)
      recordingTimerRef.current = null
    }

    setRecordingKind(null)

    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop()
      return
    }

    recordingStreamRef.current?.getTracks().forEach((track) => track.stop())
    recordingStreamRef.current = null
  }, [])

  const cancelMediaRecording = useCallback(() => {
    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current)
      recordingTimerRef.current = null
    }

    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.onstop = null
      mediaRecorderRef.current.stop()
    }

    recordingStreamRef.current?.getTracks().forEach((track) => track.stop())
    recordingStreamRef.current = null
    mediaRecorderRef.current = null
    recordingChunksRef.current = []
    setRecordingKind(null)
    clearRecordedMedia()
  }, [clearRecordedMedia])

  const formatRecordingDuration = useCallback((seconds: number) => {
    const minutes = Math.floor(seconds / 60)
    const remainingSeconds = seconds % 60

    return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`
  }, [])

  return {
    recordingKind,
    recordingDuration,
    recordingError,
    recordedMediaUrl,
    recordedMediaFile,
    recordedMediaKind,
    videoPreviewRef,
    startMediaRecording,
    stopMediaRecording,
    cancelMediaRecording,
    clearRecordedMedia,
    formatRecordingDuration,
    setRecordingError
  }
}
