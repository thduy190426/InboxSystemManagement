import { io, type Socket } from 'socket.io-client'
import { getStoredRefreshToken } from '../storage/authStorage'
import { captureAuthSnapshot, assertAuthSnapshot } from '../../lib/e2ee/vaultSession'

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:4000/api'
const SOCKET_URL = API_BASE_URL.replace(/\/api\/?$/, '')

let socket: Socket | null = null
let socketToken: string | null = null

export function getRealtimeSocket() {
  const session = captureAuthSnapshot()
  const token = getStoredRefreshToken()
  assertAuthSnapshot(session)
  if (socket && socketToken !== token) disconnectRealtimeSocket()

  if (!token) {
    return null
  }

  if (socket) {
    socket.auth = { token }
    if (socket.connected || socket.active) {
      return socket
    }
  }

  socketToken = token
  socket = io(SOCKET_URL, {
    auth: {
      token,
    },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000, 
    reconnectionDelayMax: 8000, 
    randomizationFactor: 0.1, 
    reconnectionAttempts: Infinity,
  })

  return socket
}

export function disconnectRealtimeSocket() {
  socket?.disconnect()
  socket = null
  socketToken = null
}

export function emitTypingStart(conversationId: string) {
  const currentSocket = getRealtimeSocket()
  if (currentSocket?.connected) {
    currentSocket.emit('typing:start', { conversationId })
  }
}

export function emitTypingStop(conversationId: string) {
  const currentSocket = getRealtimeSocket()
  if (currentSocket?.connected) {
    currentSocket.emit('typing:stop', { conversationId })
  }
}
