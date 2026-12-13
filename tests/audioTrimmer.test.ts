import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildFallbackWaveform,
  clampTrimRange,
  encodePcm16WavBuffer,
  extractPeaksFromSamples,
  formatPreciseAudioTime,
  shiftTrimWindow,
} from '../src/utils/audioTrimmer.ts'

describe('audioTrimmer utilities', () => {
  it('clamps and adjusts trim ranges safely within song boundaries', () => {
    const r1 = clampTrimRange(45, 60, 210)
    assert.deepEqual(r1, { startTime: 45, endTime: 60, duration: 15 })

    // Too short -> expands to 3s min
    const rShort = clampTrimRange(10, 10.5, 60)
    assert.deepEqual(rShort, { startTime: 10, endTime: 13, duration: 3 })

    // Short track near end -> pulls start backward cleanly
    const rNearEnd = clampTrimRange(29, 30, 30)
    assert.deepEqual(rNearEnd, { startTime: 27, endTime: 30, duration: 3 })

    // Over maxClip (60s) -> caps at 60s
    const rLong = clampTrimRange(10, 120, 200)
    assert.deepEqual(rLong, { startTime: 10, endTime: 70, duration: 60 })
  })

  it('shifts trim window without altering duration across song timeline', () => {
    const shifted = shiftTrimWindow(15, 190, 200)
    assert.deepEqual(shifted, { startTime: 185, endTime: 200, duration: 15 })
  })

  it('generates fallback waveforms and extracts normalized PCM sample peaks', () => {
    const bars = buildFallbackWaveform('test-track', 40)
    assert.equal(bars.length, 40)
    assert.ok(bars.every((v) => v >= 0.16 && v <= 0.98))

    const samples = new Float32Array([0.1, -0.5, 0.8, -0.8, 0.05, 0.1, 0.9, 0.9])
    const peaks = extractPeaksFromSamples(samples, 4)
    assert.equal(peaks.length, 4)
    assert.ok(peaks.every((v) => v >= 0.14 && v <= 1))
    assert.equal(peaks[3], 1)
  })

  it('encodes valid RIFF/WAVE PCM16 header matching upload validation magic bytes', () => {
    const ch = new Float32Array([0, 0.5, -0.5, 0])
    const buf = encodePcm16WavBuffer([ch], 44100)
    const bytes = new Uint8Array(buf)
    const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3])
    const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11])
    assert.equal(riff, 'RIFF')
    assert.equal(wave, 'WAVE')
    assert.equal(buf.byteLength, 44 + 8)
  })

  it('formats timestamps accurately', () => {
    assert.equal(formatPreciseAudioTime(0), '0:00')
    assert.equal(formatPreciseAudioTime(75.9), '1:15')
  })
})
