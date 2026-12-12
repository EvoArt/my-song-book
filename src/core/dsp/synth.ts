/** Sounds made from nothing. */

import { midiToHz } from './pitch'

/** A picked string (Karplus-Strong, as in sam's `synth.py`): a burst of noise going round a loop that dulls it. */
export function pluck(midi: number, samples: number, sampleRate: number, random: () => number = Math.random): Float32Array {
  const period = sampleRate / midiToHz(midi)
  const size = Math.floor(period - 0.5)
  const frac = period - 0.5 - size
  const burst = size + 2
  const y = new Float32Array(Math.max(samples, 0) + burst)
  for (let i = 0; i < burst; i++) y[i] = random() * 2 - 1
  for (let pass = 0; pass < 3; pass++) for (let i = 1; i < burst; i++) y[i] = 0.5 * (y[i] + y[i - 1])
  for (let i = burst; i < y.length; i++) {
    const now = (1 - frac) * y[i - size] + frac * y[i - size - 1]
    const before = (1 - frac) * y[i - size - 1] + frac * y[i - size - 2]
    y[i] = 0.998 * 0.5 * (now + before)
  }
  return y.subarray(0, Math.max(samples, 0))
}

export interface TimedNote {
  start: number
  end: number
  /** May be fractional, to match a singer who is not at A = 440. */
  midi: number
  /** Loudness, 1 for a tune. */
  level?: number
}

/** Picked notes as one buffer. They may overlap. */
export function renderLine(notes: TimedNote[], sampleRate: number): Float32Array<ArrayBuffer> {
  const release = 0.08
  const total = notes.reduce((m, n) => Math.max(m, n.end), 0) + release
  const out = new Float32Array(Math.ceil(total * sampleRate))
  for (const n of notes) {
    const from = Math.round(n.start * sampleRate)
    const held = (n.end - n.start) * sampleRate
    const tail = release * sampleRate
    const y = pluck(n.midi, Math.round(held + tail), sampleRate)
    for (let i = 0; i < y.length && from + i < out.length; i++) {
      out[from + i] += 0.6 * (n.level ?? 1) * y[i] * Math.min(1, (y.length - i) / tail)
    }
  }
  return out
}
