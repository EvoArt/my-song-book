/**
 * Synthetic beats with a known answer: a mouth or a table, with nothing of the app's own kit in them. Every hit differs a
 * little from the last of its kind, in colour, loudness and time. Far tidier than a person all the same.
 */

import type { Drum } from '../../src/core/model'

export interface Beating {
  /** One bar in sixteenths: k, s, h, or a dot for nothing. */
  bar: string
  bars: number
  tempo: number
  by?: 'mouth' | 'table'
  jitter?: number
  drift?: number
  lead?: number
  noise?: number
  /** How loud the hats are against the rest. A "ts" is seldom as loud as a "boom". */
  hats?: number
  seed?: number
}

const LETTERS: Record<string, Drum> = { k: 'kick', s: 'snare', h: 'hat' }

/** When each hit was played, in seconds, and what it was. */
export interface Played {
  time: number
  slot: number
  drum: Drum
}

export function beatbox(how: Beating, sampleRate = 48000): { samples: Float32Array<ArrayBuffer>; played: Played[] } {
  const { bar, bars, tempo, by = 'mouth', jitter = 0.01, drift = 0.04, lead = 0.5, noise = 0.002, hats = 1, seed = 1 } = how
  const random = mulberry(seed)
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
  const slots = bar.length * bars
  const timeOf = (s: number) => lead + (15 / tempo) * (s - (drift * s * s) / (2 * slots))
  const played = Array.from({ length: slots }, (_, slot) => ({ slot, drum: LETTERS[bar[slot % bar.length]], time: timeOf(slot) + jitter * gauss() })).filter((p) => p.drum)
  const samples = new Float32Array(Math.ceil((timeOf(slots) + 0.6) * sampleRate))
  for (const { time, drum } of played) {
    const y = (by === 'mouth' ? mouth : table)(drum, sampleRate, random)
    const level = 0.4 * (0.6 + 0.4 * random()) * (drum === 'hat' ? hats : 1)
    const from = Math.round(time * sampleRate)
    for (let i = 0; i < y.length && from + i < samples.length; i++) samples[from + i] += level * y[i]
  }
  for (let i = 0; i < samples.length; i++) samples[i] += noise * gauss()
  return { samples, played }
}

/** Noise between two pitches, `hard` at first and gone after about `length` seconds. */
function hiss(low: number, high: number, length: number, sampleRate: number, random: () => number): Float32Array {
  const out = new Float32Array(Math.round(5 * length * sampleRate))
  const [middle, width] = [Math.sqrt(low * high), high - low]
  // A resonance, twice through.
  const r = Math.exp((-Math.PI * width) / sampleRate)
  const c = 2 * r * Math.cos((2 * Math.PI * middle) / sampleRate)
  let x: number[] = [0, 0, 0, 0]
  for (let i = 0; i < out.length; i++) {
    const a = random() * 2 - 1 + c * x[0] - r * r * x[1]
    const b = a - x[0] + c * x[2] - r * r * x[3]
    x = [a, x[0], b, x[2]]
    out[i] = b * Math.min(1, i / (0.002 * sampleRate)) * Math.exp(-i / (length * sampleRate))
  }
  return level(out)
}
function tone(hz: number, length: number, sampleRate: number, falls = 0): Float32Array {
  let phase = 0
  return Float32Array.from({ length: Math.round(5 * length * sampleRate) }, (_, i) => {
    const t = i / sampleRate
    phase += (2 * Math.PI * hz * (1 + falls * Math.exp(-t / 0.03))) / sampleRate
    return Math.sin(phase) * Math.min(1, t / 0.002) * Math.exp(-t / length)
  })
}
function level(x: Float32Array): Float32Array {
  const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9)
  return x.map((v) => v / peak)
}
function add(...parts: [Float32Array, number][]): Float32Array {
  const out = new Float32Array(Math.max(...parts.map(([x]) => x.length)))
  for (const [x, gain] of parts) x.forEach((v, i) => (out[i] += gain * v))
  return level(out)
}

/** "B", "K" and "Ts". */
function mouth(drum: Drum, sr: number, random: () => number): Float32Array {
  const about = (v: number, by = 0.12) => v * (1 + by * (2 * random() - 1))
  if (drum === 'kick') return add([tone(about(85), 0.05, sr, 0.6), 1], [hiss(300, about(1200), 0.008, sr, random), 0.3])
  if (drum === 'snare') return add([hiss(about(1400), about(3200), 0.03, sr, random), 1], [tone(about(220), 0.02, sr), 0.25])
  return add([hiss(about(6500), about(9500), 0.025, sr, random), 0.6])
}

/** The flat of a hand, a knuckle, and a fingernail. */
function table(drum: Drum, sr: number, random: () => number): Float32Array {
  const about = (v: number, by = 0.1) => v * (1 + by * (2 * random() - 1))
  if (drum === 'kick') return add([tone(about(110), 0.06, sr), 1], [tone(about(190), 0.04, sr), 0.4], [hiss(200, 900, 0.01, sr, random), 0.2])
  if (drum === 'snare') return add([tone(about(620), 0.02, sr), 1], [tone(about(1100), 0.015, sr), 0.6], [tone(about(120), 0.03, sr), 0.2], [hiss(800, 2500, 0.006, sr, random), 0.4])
  return add([hiss(about(3200), about(6000), 0.006, sr, random), 1], [tone(about(1900), 0.008, sr), 0.3])
}

function mulberry(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** What people play first, in four and in three. */
export const GROOVES: Record<string, string> = {
  rock: 'k.h.s.h.k.h.s.h.',
  'boom chick': 'k...s...k...s...',
  pushed: 'k.h.s.hkh.k.s.h.',
  disco: 'k.h.k.h.k.h.k.h.',
  sixteenths: 'khhhshhhkhhhshhh',
  'half time': 'k.h.h.h.s.h.h.h.',
  'kick and hat': 'k.h.h.h.k.h.h.h.',
}
export const WALTZ = 'k...s...s...'
