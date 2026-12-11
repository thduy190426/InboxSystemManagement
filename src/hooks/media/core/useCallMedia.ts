import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { getDevicePermissions } from '../../../services/storage/devicePermissions'

type DeviceOption = {
  id: string
  label: string
}

export function useCallMedia(
  callType: 'audio' | 'video',
  onError: (msg: string) => void,
  t: any,
  peersRef: RefObject<Map<number, any>>
) {
  const initialPerms = getDevicePermissions()
  const [isMicOn, setIsMicOn] = useState(initialPerms.allowMicrophone)
  const [isSpeakerOn, setIsSpeakerOn] = useState(true)
  const [isCameraOn, setIsCameraOn] = useState(callType === 'video' && initialPerms.allowCamera)
  const [isScreenSharing, setIsScreenSharing] = useState(false)

  const isMicOnRef = useRef(initialPerms.allowMicrophone)
  const isCameraOnRef = useRef(callType === 'video' && initialPerms.allowCamera)
  const isScreenSharingRef = useRef(false)
  const isStoppedRef = useRef(false)
  
  const [audioInputs, setAudioInputs] = useState<DeviceOption[]>([])
  const [audioOutputs, setAudioOutputs] = useState<DeviceOption[]>([])
  const [videoInputs, setVideoInputs] = useState<DeviceOption[]>([])
  
  const [selectedAudioInputId, setSelectedAudioInputId] = useState('')
  const [selectedAudioOutputId, setSelectedAudioOutputId] = useState('default')
  const [selectedVideoInputId, setSelectedVideoInputId] = useState('')

  const localVideoRef = useRef<HTMLVideoElement | null>(null)
  const localStreamRef = useRef<MediaStream | null>(null)

  const canSelectAudioOutput =
    typeof HTMLMediaElement !== 'undefined' &&
    'setSinkId' in HTMLMediaElement.prototype

  async function refreshMediaDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) {
      return
    }

    const devices = await navigator.mediaDevices.enumerateDevices()
    const nextAudioInputs = devices
      .filter((device) => device.kind === 'audioinput')
      .map((device, index) => ({
        id: device.deviceId,
        label: device.label || `${t('defaultMic', { defaultValue: 'Micro' })} ${index + 1}`,
      }))
    const nextVideoInputs = devices
      .filter((device) => device.kind === 'videoinput')
      .map((device, index) => ({
        id: device.deviceId,
        label: device.label || `${t('defaultCamera', { defaultValue: 'Camera' })} ${index + 1}`,
      }))
    const nextAudioOutputs = devices
      .filter((device) => device.kind === 'audiooutput')
      .map((device, index) => ({
        id: device.deviceId || 'default',
        label: device.label || `${t('defaultSpeaker', { defaultValue: 'Loa' })} ${index + 1}`,
      }))

    setAudioInputs(nextAudioInputs)
    setAudioOutputs(nextAudioOutputs.filter((device) => device.id !== 'default'))
    setVideoInputs(nextVideoInputs)
    setSelectedAudioInputId((current) =>
      current && nextAudioInputs.some((device) => device.id === current)
        ? current
        : nextAudioInputs[0]?.id || '',
    )
    setSelectedAudioOutputId((current) => {
      if (current && (current === 'default' || nextAudioOutputs.some((device) => device.id === current))) {
        return current
      }
      return nextAudioOutputs[0]?.id || 'default'
    })
    setSelectedVideoInputId((current) =>
      current && nextVideoInputs.some((device) => device.id === current)
        ? current
        : nextVideoInputs[0]?.id || '',
    )
  }

  useEffect(() => {
    const mediaDevices = navigator.mediaDevices
    if (!mediaDevices?.addEventListener) return

    const handleDeviceChange = () => {
      refreshMediaDevices().catch(() => undefined)
    }
    mediaDevices.addEventListener('devicechange', handleDeviceChange)
    return () => {
      mediaDevices.removeEventListener('devicechange', handleDeviceChange)
    }
  }, [])

  function attachVideoTrackToPeers(nextTrack: MediaStreamTrack) {
    if (!peersRef.current || !localStreamRef.current) return
    const stream = localStreamRef.current
    peersRef.current.forEach(({ peer }: any) => {
      const videoSender = peer.getSenders().find((s: any) => s.track?.kind === 'video')
      if (videoSender) {
        videoSender.replaceTrack(nextTrack).catch(() => undefined)
      } else {
        peer.addTrack(nextTrack, stream)
      }
    })
  }

  function replacePeerVideoTrack(nextTrack: MediaStreamTrack) {
    attachVideoTrackToPeers(nextTrack)
  }

  async function ensureLocalStream() {
    if (localStreamRef.current) {
      return localStreamRef.current
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(t('errBrowserNotSupport', { defaultValue: 'Trình duyệt không hỗ trợ gọi audio/video!' }))
    }

    const { allowCamera, allowMicrophone } = getDevicePermissions()
    const requestAudio = allowMicrophone
    const requestVideo = callType === 'video' && allowCamera
    if (!requestAudio && !requestVideo) {
      throw new Error(
        t('errDevicesDisabledInSettings', {
          defaultValue: 'Bạn đã tắt quyền sử dụng Micro và Camera trong Cài đặt!',
        }),
      )
    }
    if (callType === 'audio' && !requestAudio) {
      throw new Error(
        t('errMicDisabledInSettings', {
          defaultValue: 'Bạn đã tắt quyền sử dụng Micro trong Cài đặt!',
        }),
      )
    }

    isMicOnRef.current = requestAudio
    setIsMicOn(requestAudio)
    isCameraOnRef.current = requestVideo
    setIsCameraOn(requestVideo)

    isStoppedRef.current = false
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: requestAudio
        ? selectedAudioInputId
          ? { deviceId: { exact: selectedAudioInputId }, noiseSuppression: true, echoCancellation: true }
          : { noiseSuppression: true, echoCancellation: true }
        : false,
      video: requestVideo
        ? selectedVideoInputId
          ? { deviceId: { exact: selectedVideoInputId } }
          : true
        : false,
    })

    if (isStoppedRef.current) {
      stream.getTracks().forEach((track) => track.stop())
      return stream
    }

    stream.getAudioTracks().forEach((track) => {
      track.enabled = isMicOnRef.current
    })
    stream.getVideoTracks().forEach((track) => {
      track.enabled = isCameraOnRef.current
    })

    localStreamRef.current = stream
    refreshMediaDevices().catch(() => undefined)

    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream
    }

    return stream
  }

  function stopMedia() {
    isStoppedRef.current = true
    isScreenSharingRef.current = false
    setIsScreenSharing(false)
    localStreamRef.current?.getTracks().forEach((track) => track.stop())
    localStreamRef.current = null
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null
    }
  }

  async function toggleCamera() {
    const nextEnabled = !isCameraOnRef.current
    if (nextEnabled && !getDevicePermissions().allowCamera) {
      onError(
        t('errCameraDisabledInSettings', {
          defaultValue: 'Bạn đã tắt quyền sử dụng Camera trong Cài đặt!',
        }),
      )
      return false
    }
    const existingVideoTracks = localStreamRef.current?.getVideoTracks() || []

    if (nextEnabled && localStreamRef.current && existingVideoTracks.length === 0) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: selectedVideoInputId ? { deviceId: { exact: selectedVideoInputId } } : true,
        })
        const camTrack = camStream.getVideoTracks()[0]
        if (camTrack && localStreamRef.current && !isStoppedRef.current) {
          camTrack.enabled = true
          localStreamRef.current.addTrack(camTrack)
          attachVideoTrackToPeers(camTrack)
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = localStreamRef.current
          }
          isCameraOnRef.current = true
          setIsCameraOn(true)
          refreshMediaDevices().catch(() => undefined)
          return true
        }
        camStream.getTracks().forEach((track) => track.stop())
      } catch {
        onError(t('errNoCamMic', { defaultValue: 'Không thể truy cập camera/micro!' }))
        return false
      }
    }

    isCameraOnRef.current = nextEnabled
    existingVideoTracks.forEach((track) => {
      track.enabled = nextEnabled
    })
    setIsCameraOn(nextEnabled)
    return nextEnabled
  }

  function toggleSpeaker() {
    setIsSpeakerOn((current) => !current)
  }

  async function replaceDeviceTrack() {
    if (!localStreamRef.current) return
    try {
      const { allowCamera, allowMicrophone } = getDevicePermissions()
      const wantCameraVideo = allowCamera && (callType === 'video' || isCameraOnRef.current) && !isScreenSharingRef.current
      if (!allowMicrophone && !wantCameraVideo) {
        return
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: allowMicrophone
          ? selectedAudioInputId
            ? { deviceId: { exact: selectedAudioInputId }, noiseSuppression: true, echoCancellation: true }
            : { noiseSuppression: true, echoCancellation: true }
          : false,
        video: wantCameraVideo
          ? selectedVideoInputId
            ? { deviceId: { exact: selectedVideoInputId } }
            : true
          : false,
      })

      if (isStoppedRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      stream.getAudioTracks().forEach((track) => {
        track.enabled = isMicOnRef.current
      })

      const newAudioTrack = stream.getAudioTracks()[0]
      if (newAudioTrack) {
        localStreamRef.current.getAudioTracks().forEach((oldAudio) => {
          localStreamRef.current?.removeTrack(oldAudio)
          oldAudio.stop()
        })
        localStreamRef.current.addTrack(newAudioTrack)
        if (peersRef.current) {
          peersRef.current.forEach(({ peer }: any) => {
            const audioSender = peer.getSenders().find((s: any) => s.track?.kind === 'audio')
            if (audioSender) audioSender.replaceTrack(newAudioTrack).catch(() => undefined)
          })
        }
      }

      const newCameraTrack = stream.getVideoTracks()[0]
      if (newCameraTrack && wantCameraVideo) {
        newCameraTrack.enabled = isCameraOnRef.current
        localStreamRef.current.getVideoTracks().forEach((oldVideo) => {
          localStreamRef.current?.removeTrack(oldVideo)
          oldVideo.stop()
        })
        localStreamRef.current.addTrack(newCameraTrack)
        replacePeerVideoTrack(newCameraTrack)
      }

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current
      }
    } catch (e) {
      console.error('Failed to replace track', e)
    }
  }

  async function stopScreenShare() {
    if (!isScreenSharingRef.current) return
    isScreenSharingRef.current = false
    setIsScreenSharing(false)

    const currentStream = localStreamRef.current
    const screenVideoTrack = currentStream?.getVideoTracks()[0]
    if (screenVideoTrack) {
      screenVideoTrack.onended = null
      currentStream?.removeTrack(screenVideoTrack)
      screenVideoTrack.stop()
    }

    if ((callType !== 'video' && !isCameraOnRef.current) || !getDevicePermissions().allowCamera) {
      if (localVideoRef.current && currentStream) {
        localVideoRef.current.srcObject = currentStream
      }
      return
    }

    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: selectedVideoInputId ? { deviceId: { exact: selectedVideoInputId } } : true,
      })
      const camTrack = camStream.getVideoTracks()[0]
      if (camTrack && localStreamRef.current && !isStoppedRef.current) {
        camTrack.enabled = isCameraOnRef.current
        localStreamRef.current.addTrack(camTrack)
        replacePeerVideoTrack(camTrack)
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current
        }
      } else {
        camStream.getTracks().forEach((track) => track.stop())
      }
    } catch {
      isCameraOnRef.current = false
      setIsCameraOn(false)
    }
  }

  async function startScreenShare() {
    if (isScreenSharingRef.current) return

    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true })
      const screenTrack = screenStream.getVideoTracks()[0]
      if (!screenTrack || isStoppedRef.current) {
        screenStream.getTracks().forEach((track) => track.stop())
        return
      }

      screenTrack.onended = () => {
        void stopScreenShare()
      }

      const stream = localStreamRef.current || (await ensureLocalStream())
      if (isStoppedRef.current) {
        screenStream.getTracks().forEach((track) => track.stop())
        return
      }
      const oldVideo = stream.getVideoTracks()[0]
      if (oldVideo) {
        stream.removeTrack(oldVideo)
        oldVideo.stop()
      }
      stream.addTrack(screenTrack)
      replacePeerVideoTrack(screenTrack)

      isCameraOnRef.current = true
      setIsCameraOn(true)
      isScreenSharingRef.current = true
      setIsScreenSharing(true)

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream
      }
    } catch {
      onError(t('errScreenShare', { defaultValue: 'Không thể chia sẻ màn hình' }))
    }
  }

  async function toggleScreenShare() {
    if (isScreenSharingRef.current) {
      await stopScreenShare()
    } else {
      await startScreenShare()
    }
  }

  return {
    isMicOn,
    setIsMicOn: (next: boolean | ((prev: boolean) => boolean)) => {
      if (typeof next === 'function') {
        setIsMicOn((prev) => {
          const val = next(prev)
          isMicOnRef.current = val
          return val
        })
      } else {
        isMicOnRef.current = next
        setIsMicOn(next)
      }
    },
    isSpeakerOn,
    setIsSpeakerOn,
    isCameraOn,
    setIsCameraOn: (next: boolean | ((prev: boolean) => boolean)) => {
      if (typeof next === 'function') {
        setIsCameraOn((prev) => {
          const val = next(prev)
          isCameraOnRef.current = val
          return val
        })
      } else {
        isCameraOnRef.current = next
        setIsCameraOn(next)
      }
    },
    isScreenSharing,
    setIsScreenSharing,
    audioInputs,
    audioOutputs,
    videoInputs,
    setAudioInputs,
    setAudioOutputs,
    setVideoInputs,
    selectedAudioInputId,
    selectedAudioOutputId,
    selectedVideoInputId,
    setSelectedAudioInputId,
    setSelectedAudioOutputId,
    setSelectedVideoInputId,
    localVideoRef,
    localStreamRef,
    canSelectAudioOutput,
    refreshMediaDevices,
    ensureLocalStream,
    stopMedia,
    toggleCamera,
    toggleSpeaker,
    replaceDeviceTrack,
    toggleScreenShare,
  }
}
