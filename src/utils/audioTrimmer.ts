export const MIN_STORY_CLIP_SECONDS = 3
export const DEFAULT_STORY_CLIP_SECONDS = 15
export const MAX_STORY_CLIP_SECONDS = 60
export const MAX_UPLOADED_CLIP_BYTES = 9.5 * 1024 * 1024

export interface TrimRange {
  startTime: number
  endTime: number
  duration: number
}

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10
}

export function clampTrimRange(
  rawStart: number,
  rawEnd: number,
  totalDuration: number,
  minClip: number = MIN_STORY_CLIP_SECONDS,
  maxClip: number = MAX_STORY_CLIP_SECONDS,
): TrimRange {
  const safeTotal = Number.isFinite(totalDuration) && totalDuration > 0 ? totalDuration : 30
  const effectiveMin = Math.min(minClip, safeTotal)
  const effectiveMax = Math.min(Math.max(effectiveMin, maxClip), safeTotal)

  let start = Number.isFinite(rawStart) ? Math.max(0, rawStart) : 0
  let end = Number.isFinite(rawEnd) ? Math.min(safeTotal, rawEnd) : Math.min(safeTotal, start + DEFAULT_STORY_CLIP_SECONDS)

  if (end < start) {
    const swap = start
    start = end
    end = swap
  }

  let clipLen = end - start
  if (clipLen < effectiveMin) {
    end = Math.min(safeTotal, start + effectiveMin)
    if (end - start < effectiveMin) {
      start = Math.max(0, end - effectiveMin)
    }
    clipLen = end - start
  } else if (clipLen > effectiveMax) {
    end = start + effectiveMax
    clipLen = effectiveMax
  }

  if (end > safeTotal) {
    end = safeTotal
    start = Math.max(0, end - clipLen)
  }

  const finalStart = roundTenth(start)
  const finalEnd = roundTenth(end)
  const finalDuration = roundTenth(Math.max(0.5, finalEnd - finalStart))

  return {
    startTime: finalStart,
    endTime: finalEnd,
    duration: finalDuration,
  }
}

export function shiftTrimWindow(
  clipDuration: number,
  newStart: number,
  totalDuration: number,
): TrimRange {
  const safeTotal = Number.isFinite(totalDuration) && totalDuration > 0 ? totalDuration : 30
  const len = Math.min(safeTotal, Math.max(Math.min(MIN_STORY_CLIP_SECONDS, safeTotal), clipDuration))
  const clampedStart = Math.max(0, Math.min(Math.max(0, safeTotal - len), newStart))
  return clampTrimRange(clampedStart, clampedStart + len, safeTotal)
}

export function formatPreciseAudioTime(seconds?: number | null): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '0:00'
  }
  const whole = Math.floor(seconds)
  const mins = Math.floor(whole / 60)
  const secs = whole % 60
  return `${mins}:${secs < 10 ? `0${secs}` : secs}`
}

export function buildFallbackWaveform(seed: string, barCount: number = 56): number[] {
  let hash = 2166136261
  const text = seed || 'story-music'
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  const bars: number[] = []
  let state = hash >>> 0
  for (let i = 0; i < barCount; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const rand = (state & 0xffff) / 0xffff
    // Musical envelope contour with chorus swell around center
    const envelope = 0.55 + 0.35 * Math.sin((i / Math.max(1, barCount - 1)) * Math.PI)
    const val = Math.max(0.16, Math.min(0.98, envelope * (0.45 + rand * 0.65)))
    bars.push(Math.round(val * 100) / 100)
  }
  return bars
}

export function extractPeaksFromSamples(samples: Float32Array, barCount: number = 56): number[] {
  if (!samples || samples.length === 0 || barCount <= 0) {
    return buildFallbackWaveform('empty', Math.max(1, barCount))
  }
  const blockSize = Math.max(1, Math.floor(samples.length / barCount))
  const rawBars: number[] = []
  let maxPeak = 0

  for (let i = 0; i < barCount; i += 1) {
    const start = i * blockSize
    const end = i === barCount - 1 ? samples.length : Math.min(samples.length, start + blockSize)
    let sumSq = 0
    let count = 0
    // Sample with small stride for long files so UI stays instant
    const stride = Math.max(1, Math.floor((end - start) / 256))
    for (let j = start; j < end; j += stride) {
      const s = samples[j]
      sumSq += s * s
      count += 1
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0
    if (rms > maxPeak) maxPeak = rms
    rawBars.push(rms)
  }

  const divisor = maxPeak > 0.01 ? maxPeak : 1
  return rawBars.map((v) => {
    const normalized = Math.max(0.14, Math.min(1, v / divisor))
    return Math.round(normalized * 100) / 100
  })
}

export function encodePcm16WavBuffer(channels: Float32Array[], sampleRate: number): ArrayBuffer {
  const numChannels = Math.max(1, Math.min(2, channels.length))
  const frameCount = channels[0]?.length || 0
  const bytesPerSample = 2
  const blockAlign = numChannels * bytesPerSample
  const dataByteLength = frameCount * blockAlign
  const buffer = new ArrayBuffer(44 + dataByteLength)
  const view = new DataView(buffer)

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i))
    }
  }

  writeString(0, 'RIFF')
  view.setUint32(4, 36 + dataByteLength, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // PCM format = 1
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true) // 16-bit
  writeString(36, 'data')
  view.setUint32(40, dataByteLength, true)

  let offset = 44
  for (let i = 0; i < frameCount; i += 1) {
    for (let ch = 0; ch < numChannels; ch += 1) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] || 0))
      const int16 = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff)
      view.setInt16(offset, int16, true)
      offset += 2
    }
  }

  return buffer
}

function mixOrDownsampleChannels(
  channels: Float32Array[],
  sampleRate: number,
  maxBytes: number,
): { channels: Float32Array[]; sampleRate: number } {
  const frameCount = channels[0]?.length || 0
  const estimatedBytes = (numCh: number, frames: number) => 44 + frames * numCh * 2

  let currentChannels = channels
  let currentRate = sampleRate

  // Step 1: If stereo exceeds budget, mix cleanly down to mono (cuts size 50%)
  if (currentChannels.length > 1 && estimatedBytes(currentChannels.length, frameCount) > maxBytes) {
    const left = currentChannels[0]
    const right = currentChannels[1]
    const mono = new Float32Array(frameCount)
    for (let i = 0; i < frameCount; i += 1) {
      mono[i] = (left[i] + right[i]) * 0.5
    }
    currentChannels = [mono]
  }

  // Step 2: If still above budget, decimate sample rate by factor 2 (still >= 22kHz clear audio)
  if (estimatedBytes(currentChannels.length, currentChannels[0]?.length || 0) > maxBytes && currentRate > 24000) {
    const factor = 2
    currentChannels = currentChannels.map((ch) => {
      const nextLen = Math.floor(ch.length / factor)
      const next = new Float32Array(nextLen)
      for (let i = 0; i < nextLen; i += 1) {
        next[i] = (ch[i * 2] + ch[i * 2 + 1]) * 0.5
      }
      return next
    })
    currentRate = Math.round(currentRate / factor)
  }

  return { channels: currentChannels, sampleRate: currentRate }
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null
  return window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext || null
}

export async function decodeAudioFileWaveform(
  file: File,
  barCount: number = 56,
): Promise<{ durationSeconds: number; peaks: number[] } | null> {
  const AudioCtx = getAudioContextConstructor()
  if (!AudioCtx) return null
  const ctx = new AudioCtx()
  try {
    const arrBuf = await file.arrayBuffer()
    const audioBuf = await ctx.decodeAudioData(arrBuf.slice(0))
    const monoData = audioBuf.getChannelData(0)
    return {
      durationSeconds: roundTenth(audioBuf.duration),
      peaks: extractPeaksFromSamples(monoData, barCount),
    }
  } catch {
    return null
  } finally {
    await ctx.close().catch(() => {})
  }
}

export async function trimAudioFileToWav(
  file: File,
  startTime: number,
  duration: number,
  maxOutputBytes: number = MAX_UPLOADED_CLIP_BYTES,
): Promise<{ file: File; startTime: number; duration: number; wasPhysicallyTrimmed: boolean }> {
  const AudioCtx = getAudioContextConstructor()
  if (!AudioCtx) {
    return { file, startTime, duration, wasPhysicallyTrimmed: false }
  }

  const ctx = new AudioCtx()
  try {
    const arrBuf = await file.arrayBuffer()
    const decoded = await ctx.decodeAudioData(arrBuf.slice(0))

    const totalSec = decoded.duration || duration
    const range = clampTrimRange(startTime, startTime + duration, totalSec)
    const sampleRate = decoded.sampleRate || 44100
    const startFrame = Math.max(0, Math.min(decoded.length - 1, Math.floor(range.startTime * sampleRate)))
    const endFrame = Math.max(startFrame + 1, Math.min(decoded.length, Math.floor(range.endTime * sampleRate)))
    const numChannels = Math.min(2, decoded.numberOfChannels || 1)

    const rawChannels: Float32Array[] = []
    for (let ch = 0; ch < numChannels; ch += 1) {
      rawChannels.push(decoded.getChannelData(ch).slice(startFrame, endFrame))
    }

    const sized = mixOrDownsampleChannels(rawChannels, sampleRate, maxOutputBytes)
    const wavBuffer = encodePcm16WavBuffer(sized.channels, sized.sampleRate)

    if (wavBuffer.byteLength > maxOutputBytes) {
      return { file, startTime: range.startTime, duration: range.duration, wasPhysicallyTrimmed: false }
    }

    const baseName = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_') || 'story_clip'
    const wavFile = new File([wavBuffer], `${baseName}_trim.wav`, {
      type: 'audio/wav',
      lastModified: Date.now(),
    })

    return {
      file: wavFile,
      startTime: 0,
      duration: range.duration,
      wasPhysicallyTrimmed: true,
    }
  } catch {
    return { file, startTime, duration, wasPhysicallyTrimmed: false }
  } finally {
    await ctx.close().catch(() => {})
  }
}
