import { io, type Socket } from 'socket.io-client'
import { getAccessToken } from '../storage/authStorage'
import { refreshAccessToken } from '../api/apiClient'
import { captureAuthSnapshot, assertAuthSnapshot } from '../../lib/e2ee/vaultSession'

const API_BASE_URL =
  import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? '/api' : 'http://127.0.0.1:4000/api')
const SOCKET_URL = API_BASE_URL.startsWith('/') ? window.location.origin : API_BASE_URL.replace(/\/api\/?$/, '')

let socket: Socket | null = null
let socketToken: string | null = null

export function getRealtimeSocket() {
  const session = captureAuthSnapshot()
  const token = getAccessToken()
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
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000, 
    reconnectionDelayMax: 8000, 
    randomizationFactor: 0.1, 
    reconnectionAttempts: Infinity,
  })

  socket.on('connect_error', (err) => {
    if (!err || !/token|auth/i.test(String(err.message || ''))) return
    void refreshAccessToken(true).then((nextToken) => {
      if (nextToken && socket) {
        socketToken = nextToken
        socket.auth = { token: nextToken }
        if (!socket.connected) {
          socket.connect()
        }
      }
    })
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
