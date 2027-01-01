import { io, type Socket } from 'socket.io-client'
import { getAccessToken } from '../storage/authStorage'
import { refreshAccessToken } from '../api/apiClient'
import { captureAuthSnapshot, assertAuthSnapshot } from '../../lib/e2ee/vaultSession'
import { registerRealtimeDisconnect } from './realtimeDisconnect'

const API_BASE_URL =
  import.meta.env.VITE_API_URL ?? '/api'
const SOCKET_URL = API_BASE_URL.startsWith('/') ? window.location.origin : API_BASE_URL.replace(/\/api\/?$/, '')

let socket: Socket | null = null
let socketUserId: string | null = null
const socketChangeListeners = new Set<() => void>()

function notifySocketChanged() {
  for (const listener of socketChangeListeners) {
    listener()
  }
}

export function subscribeRealtimeSocketChange(listener: () => void) {
  socketChangeListeners.add(listener)
  return () => {
    socketChangeListeners.delete(listener)
  }
}

export function isRealtimeSocketConnected() {
  return Boolean(socket?.connected)
}

export function getRealtimeSocket() {
  const session = captureAuthSnapshot()
  const token = getAccessToken()
  assertAuthSnapshot(session)
  const currentUserId = session?.accountId ?? null

  // Only replace the live socket when the authenticated account changes.
  // Same-account access token rotation must update auth in place so listeners
  // attached by useChatRealtime (and other hooks) are never orphaned.
  if (socket && socketUserId !== null && currentUserId !== null && socketUserId !== currentUserId) {
    disconnectRealtimeSocket()
  }

  if (!token) {
    return null
  }

  if (socket) {
    socket.auth = { token }
    if (!socket.connected && !socket.active) {
      socket.connect()
    }
    return socket
  }

  socketUserId = currentUserId
  socket = io(SOCKET_URL, {
    auth: {
      token,
    },
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000, 
    reconnectionDelayMax: 8000, 
    randomizationFactor: 0.5, 
    reconnectionAttempts: Infinity,
  })

  socket.on('connect_error', (err) => {
    if (!err || !/token|auth/i.test(String(err.message || ''))) return
    void refreshAccessToken(true).then((nextToken) => {
      if (nextToken && socket) {
        socket.auth = { token: nextToken }
        if (!socket.connected) {
          socket.connect()
        }
      }
    })
  })

  notifySocketChanged()
  return socket
}

export function disconnectRealtimeSocket() {
  const hadSocket = Boolean(socket)
  socket?.disconnect()
  socket = null
  socketUserId = null
  if (hadSocket) {
    notifySocketChanged()
  }
}

registerRealtimeDisconnect(disconnectRealtimeSocket)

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
