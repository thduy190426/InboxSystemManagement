import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { computeAudioRms, isVoiceSignalActive } from '../src/hooks/media/core/useActiveSpeakers.ts'

describe('useActiveSpeakers VAD helpers', () => {
  it('returns 0 RMS for empty or silent centered PCM samples', () => {
    assert.equal(computeAudioRms(new Uint8Array(0)), 0)
    const silence = new Uint8Array(128).fill(128)
    assert.equal(computeAudioRms(silence), 0)
  })

  it('computes expected RMS for a constant offset signal', () => {
    const samples = new Uint8Array(64).fill(128 + 16)
    const rms = computeAudioRms(samples)
    assert.ok(Math.abs(rms - 16 / 128) < 1e-6)
  })

  it('requires onset threshold before marking a participant as speaking', () => {
    assert.equal(isVoiceSignalActive(0.01, false, 1000, 0), false)
    assert.equal(isVoiceSignalActive(0.021, false, 1000, 0), false)
    assert.equal(isVoiceSignalActive(0.022, false, 1000, 0), true)
    assert.equal(isVoiceSignalActive(0.08, false, 1000, 0), true)
  })

  it('holds active speaking state briefly between syllables and turns off after silence', () => {
    assert.equal(isVoiceSignalActive(0.016, true, 1500, 1000), true)
    assert.equal(isVoiceSignalActive(0.005, true, 1200, 1000), true)
    assert.equal(isVoiceSignalActive(0.005, true, 1379, 1000), true)
    assert.equal(isVoiceSignalActive(0.005, true, 1380, 1000), false)
  })
})
