import type { Socket } from 'socket.io-client'
import type { CallSession, CallType } from '../../types'
import { getRealtimeSocket } from './realtime'
import i18n from '../../i18n'

type Ack<T = unknown> = {
  ok: boolean
  message?: string
} & T

export type CallSignalPayload = {
  callId: string
  conversationId: string
  toUserId?: number
  from: {
    id: string
    userId: number
    fullName: string
  }
  data:
    | RTCSessionDescriptionInit
    | RTCIceCandidateInit
    | { type: 'mute-state'; isMuted: boolean }
    | { type: 'video-state'; hasVideo: boolean }
}

function getSocketOrThrow() {
  const socket = getRealtimeSocket()

  if (!socket) {
    throw new Error(i18n.t('authRequiredCall', { defaultValue: 'Bạn cần đăng nhập để thực hiện cuộc gọi!' }))
  }

  return socket
}

function emitWithAck<T>(socket: Socket, eventName: string, payload: unknown) {
  return new Promise<Ack<T>>((resolve) => {
    socket.timeout(8000).emit(eventName, payload, (error: Error | null, response: Ack<T>) => {
      if (error) {
        resolve({ ok: false, message: i18n.t('serverTimeoutCall', { defaultValue: 'Máy chủ không phản hồi kịp thời!' }) } as Ack<T>)
        return
      }

      resolve(response)
    })
  })
}

export async function startRealtimeCall(conversationId: string, type: CallType) {
  const socket = getSocketOrThrow()
  const response = await emitWithAck<{ call?: Omit<CallSession, 'direction'> }>(
    socket,
    'call:start',
    { conversationId, type },
  )

  if (!response.ok || !response.call) {
    throw new Error(response.message || i18n.t('startCallErrFallback', { defaultValue: 'Không thể bắt đầu cuộc gọi!' }))
  }

  return response.call
}

export async function acceptRealtimeCall(callId: string) {
  const socket = getSocketOrThrow()
  const response = await emitWithAck<{ call?: Omit<CallSession, 'direction'> }>(socket, 'call:accept', { callId })

  if (!response.ok) {
    throw new Error(response.message || i18n.t('errReceiveCall', { defaultValue: 'Không thể nhận cuộc gọi!' }))
  }

  return response.call
}

export function declineRealtimeCall(callId: string, reason?: 'busy' | 'declined') {
  getRealtimeSocket()?.emit('call:decline', reason ? { callId, reason } : { callId })
}

export function cancelRealtimeCall(callId: string) {
  getRealtimeSocket()?.emit('call:cancel', { callId })
}

export function markRealtimeCallMissed(callId: string) {
  getRealtimeSocket()?.emit('call:miss', { callId })
}

export function endRealtimeCall(callId: string) {
  getRealtimeSocket()?.emit('call:end', { callId })
}

export async function upgradeRealtimeCallToVideo(callId: string) {
  const socket = getRealtimeSocket()
  if (!socket) return false
  const response = await emitWithAck<{ upgraded?: boolean; type?: CallType }>(
    socket,
    'call:upgrade-video',
    { callId },
  )
  return Boolean(response?.ok && response?.type === 'video')
}

export function sendCallSignal(
  callId: string,
  conversationId: string,
  data:
    | RTCSessionDescriptionInit
    | RTCIceCandidateInit
    | { type: 'mute-state'; isMuted: boolean }
    | { type: 'video-state'; hasVideo: boolean },
  toUserId?: number,
) {
  getRealtimeSocket()?.emit('call:signal', { callId, conversationId, data, toUserId })
}
