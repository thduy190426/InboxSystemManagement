export type DevicePermissions = {
  allowCamera: boolean
  allowMicrophone: boolean
}

const CAMERA_KEY = 'allowCamera'
const MIC_KEY = 'allowMicrophone'
const DEVICE_PERM_EVENT = 'inbox:device-permissions-changed'

export function getDevicePermissions(): DevicePermissions {
  try {
    return {
      allowCamera: localStorage.getItem(CAMERA_KEY) !== 'false',
      allowMicrophone: localStorage.getItem(MIC_KEY) !== 'false',
    }
  } catch {
    return { allowCamera: true, allowMicrophone: true }
  }
}

export function setCameraAllowed(allowed: boolean): DevicePermissions {
  try {
    localStorage.setItem(CAMERA_KEY, String(allowed))
  } catch {
    // ignore storage errors
  }
  const next = getDevicePermissions()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DEVICE_PERM_EVENT, { detail: next }))
  }
  return next
}

export function setMicrophoneAllowed(allowed: boolean): DevicePermissions {
  try {
    localStorage.setItem(MIC_KEY, String(allowed))
  } catch {
    // ignore storage errors
  }
  const next = getDevicePermissions()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DEVICE_PERM_EVENT, { detail: next }))
  }
  return next
}
