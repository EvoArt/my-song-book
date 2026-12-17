/** A drum kit made from nothing: a kick, a snare and a closed hat. */

import type { Drum } from '../model'
import { heardAt, type Warp } from '../music/grid'

export interface Stroke {
  /** In seconds. */
  at: number
  drum: Drum
  /** 0..1. */
  level: number
}

const LENGTH: Record<Drum, number> = { kick: 0.32, snare: 0.22, hat: 0.07 }
const GAIN: Record<Drum, number> = { kick: 0.85, snare: 0.6, hat: 0.3 }

const made = new Map<string, Float32Array>()

/** One stroke. Always the same one, so that what is played twice sounds the same twice. */
function drumSound(drum: Drum, sampleRate: number): Float32Array {
  const key = `${drum} ${sampleRate}`
  let out = made.get(key)
  if (out) return out
  out = new Float32Array(Math.round(LENGTH[drum] * sampleRate))
  let seed = 7
  const noise = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x3fffffff) - 1
  let phase = 0
  let [last, low, dull] = [0, 0, 0]
  const smooth = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / sampleRate)
  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate
    const n = noise()
    if (drum === 'kick') {
      // A skin struck hard starts high and falls.
      phase += (2 * Math.PI * (48 + 110 * Math.exp(-t / 0.025))) / sampleRate
      dull += smooth(3000) * (n - dull)
      out[i] = Math.sin(phase) * Math.exp(-t / 0.1) + 0.5 * dull * Math.exp(-t / 0.004)
    } else if (drum === 'snare') {
      phase += (2 * Math.PI * (185 + 60 * Math.exp(-t / 0.01))) / sampleRate
      low += smooth(900) * (n - low)
      dull += smooth(7000) * (n - low - dull)
      out[i] = 0.5 * Math.sin(phase) * Math.exp(-t / 0.04) + 0.9 * dull * Math.exp(-t / 0.06)
    } else {
      // Twice through, as a hat has next to nothing below 6 kHz.
      low += smooth(7000) * (n - low)
      const high = n - low
      last += smooth(7000) * (high - last)
      out[i] = (high - last) * Math.exp(-t / 0.018)
    }
  }
  const fade = Math.round(0.01 * sampleRate)
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  for (let i = 0; i < out.length; i++) out[i] /= peak
  made.set(key, out)
  return out
}

/**
 * Strokes given as moments of a recording, at the times they are heard when that is moved and goes at another speed. So a kit
 * is never stretched, which would blur it. `before` is how long the first starts before the recording does, or 0.
 */
export function strokesHeard(strokes: Stroke[], warp: Warp, rate: number): { strokes: Stroke[]; before: number } {
  const heard = strokes.map((s) => ({ ...s, at: heardAt(warp, s.at) / rate }))
  const before = Math.max(0, ...heard.map((s) => -s.at))
  return { strokes: heard.map((s) => ({ ...s, at: s.at + before })), before }
}

/** Strokes as one buffer, no louder than 1. Those before its start are left out. */
export function renderKit(strokes: Stroke[], sampleRate: number): Float32Array<ArrayBuffer> {
  const heard = strokes.filter((s) => s.at >= 0)
  const out = new Float32Array(Math.ceil(Math.max(0, ...heard.map((s) => s.at + LENGTH[s.drum])) * sampleRate))
  for (const { at, drum, level } of heard) {
    const sound = drumSound(drum, sampleRate)
    const from = Math.round(at * sampleRate)
    for (let i = 0; i < sound.length && from + i < out.length; i++) out[from + i] += GAIN[drum] * level * sound[i]
  }
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  if (peak > 1) for (let i = 0; i < out.length; i++) out[i] /= peak
  return out
}
