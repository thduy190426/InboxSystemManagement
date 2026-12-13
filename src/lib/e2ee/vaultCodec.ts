import { VaultError } from './vaultTypes.ts'

// Every node is tagged: application objects cannot impersonate codec metadata.
type Node = [string, ...unknown[]]
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const MAX_DEPTH = 128
const viewNames = [
  'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array',
  'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array',
] as const

function bytes(value: Uint8Array): string {
  let result = ''
  for (const byte of value) result += String.fromCharCode(byte)
  return btoa(result)
}
function unbytes(value: unknown): ArrayBuffer {
  if (typeof value !== 'string') throw new VaultError('invalid-codec')
  const raw = atob(value)
  const result = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) result[i] = raw.charCodeAt(i)
  return result.buffer
}

export function encodeVaultValue(value: unknown): Uint8Array<ArrayBuffer> {
  const seen = new Set<object>()
  function encode(item: unknown, depth: number): Node {
    if (depth > MAX_DEPTH) throw new VaultError('codec-depth')
    if (item === undefined) return ['undefined']
    if (item === null) return ['null']
    if (typeof item === 'string' || typeof item === 'boolean') return [typeof item, item]
    if (typeof item === 'number') return ['number', Object.is(item, -0) ? '-0' : String(item)]
    if (typeof item === 'bigint') return ['bigint', String(item)]
    if (typeof item !== 'object' || seen.has(item)) throw new VaultError('unsupported-value')
    if (item instanceof ArrayBuffer) return ['buffer', bytes(new Uint8Array(item))]
    if (ArrayBuffer.isView(item)) {
      const name = item instanceof DataView ? 'DataView' : item.constructor.name
      if (name !== 'DataView' && !viewNames.includes(name as typeof viewNames[number])) throw new VaultError('unsupported-value')
      return ['view', name, bytes(new Uint8Array(item.buffer, item.byteOffset, item.byteLength))]
    }
    seen.add(item)
    try {
      if (Array.isArray(item)) {
        const entries: unknown[] = []
        for (let i = 0; i < item.length; i++) if (Object.hasOwn(item, i)) entries.push([i, encode(item[i], depth + 1)])
        return ['array', item.length, entries]
      }
      const proto = Object.getPrototypeOf(item)
      if ((proto !== Object.prototype && proto !== null) || Object.getOwnPropertySymbols(item).length) throw new VaultError('unsupported-value')
      const entries: unknown[] = []
      for (const key of Object.keys(item)) {
        const descriptor = Object.getOwnPropertyDescriptor(item, key)!
        if (!('value' in descriptor)) throw new VaultError('unsupported-value')
        entries.push([key, encode(descriptor.value, depth + 1)])
      }
      return ['object', proto === null, entries]
    } finally { seen.delete(item) }
  }
  return encoder.encode(JSON.stringify(['ism-vault-codec', 1, encode(value, 0)]))
}

export function decodeVaultValue(value: ArrayBuffer): unknown {
  function decode(node: unknown, depth: number): unknown {
    if (depth > MAX_DEPTH || !Array.isArray(node)) throw new VaultError('invalid-codec')
    const [tag, data, extra] = node
    switch (tag) {
      case 'undefined': return undefined
      case 'null': return null
      case 'string': if (typeof data === 'string') return data; break
      case 'boolean': if (typeof data === 'boolean') return data; break
      case 'number': if (typeof data === 'string' && /^(?:-?Infinity|NaN|-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)$/i.test(data)) return Number(data); break
      case 'bigint': if (typeof data === 'string') return BigInt(data); break
      case 'buffer': return unbytes(data)
      case 'view': {
        const buffer = unbytes(extra)
        if (data === 'DataView') return new DataView(buffer)
        if (typeof data !== 'string' || !viewNames.includes(data as typeof viewNames[number])) break
        const constructors = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array }
        const Constructor = constructors[data as keyof typeof constructors]
        return new Constructor(buffer)
      }
      case 'array': {
        if (!Number.isSafeInteger(data) || data < 0 || !Array.isArray(extra)) break
        const result = new Array(data)
        for (const entry of extra) {
          if (!Array.isArray(entry) || !Number.isSafeInteger(entry[0]) || entry[0] < 0 || entry[0] >= data) throw new VaultError('invalid-codec')
          result[entry[0]] = decode(entry[1], depth + 1)
        }
        return result
      }
      case 'object': {
        if (typeof data !== 'boolean' || !Array.isArray(extra)) break
        const result = data ? Object.create(null) : {}
        for (const entry of extra) {
          if (!Array.isArray(entry) || typeof entry[0] !== 'string' || Object.hasOwn(result, entry[0])) throw new VaultError('invalid-codec')
          Object.defineProperty(result, entry[0], { value: decode(entry[1], depth + 1), enumerable: true, writable: true, configurable: true })
        }
        return result
      }
    }
    throw new VaultError('invalid-codec')
  }
  try {
    const root = JSON.parse(decoder.decode(value))
    if (!Array.isArray(root) || root[0] !== 'ism-vault-codec' || root[1] !== 1) throw new VaultError('invalid-codec')
    return decode(root[2], 0)
  } catch { throw new VaultError('invalid-codec') }
}
