type DisconnectHandler = () => void

let registeredDisconnect: DisconnectHandler | null = null

export function registerRealtimeDisconnect(handler: DisconnectHandler): void {
  registeredDisconnect = handler
}

export function invokeRealtimeDisconnect(): void {
  registeredDisconnect?.()
}
