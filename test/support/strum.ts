/** Synthetic strumming with a known key and beat. As with the hums, it proves the structure and not the accuracy. */

import { pluck } from '../../src/core/dsp/synth'
import type { Quality } from '../../src/core/model'
import { voicing } from '../../src/core/music/chords'

export interface Strumming {
  /** One for each bar: pitch class of the root, and quality. */
  chords: [root: number, quality: Quality][]
  beatsPerBar?: number
  tempo: number
  /** Places in the bar that are struck, in beats. An upstroke, between the beats, is softer. */
  pattern: number[]
  detune?: number
  jitter?: number
  drift?: number
  lead?: number
  noise?: number
  seed?: number
}

/** Down, down up, up down up: what most people play first. */
export const CAMPFIRE = [0, 1, 1.5, 2.5, 3, 3.5]

export function strum(how: Strumming, sampleRate = 48000): Float32Array<ArrayBuffer> {
  const { chords, beatsPerBar = 4, tempo, pattern, detune = 0.2, jitter = 0.012, drift = 0.04, lead = 0.5, noise = 0.003, seed = 1 } = how
  const random = mulberry(seed)
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
  const beats = chords.length * beatsPerBar
  // The tempo drifts evenly, so the time of a beat is a sum that can be written down.
  const timeOf = (b: number) => lead + (60 / tempo) * (b - (drift * b * b) / (2 * beats))
  const hits = chords.flatMap(([root, quality], bar) => pattern.map((p) => ({ beat: bar * beatsPerBar + p, root, quality })))
  const end = timeOf(beats)
  const out = new Float32Array(Math.ceil((end + 1) * sampleRate))
  hits.forEach(({ beat, root, quality }, i) => {
    const at = timeOf(beat) + jitter * gauss()
    const until = (hits[i + 1] ? timeOf(hits[i + 1].beat) : end) + 0.03
    const up = beat % 1 !== 0
    const strings = voicing({ root, quality })
    const struck = up ? strings.slice(-4).reverse() : strings
    struck.forEach((midi, k) => {
      const from = Math.round((at + k * 0.008) * sampleRate)
      const y = pluck(midi + detune, Math.round((until - at) * sampleRate), sampleRate, random)
      const level = (up ? 0.11 : 0.18) * (0.85 + 0.3 * random())
      for (let j = 0; j < y.length && from + j < out.length; j++) out[from + j] += level * y[j] * Math.min(1, (y.length - j) / (0.02 * sampleRate))
    })
  })
  for (let i = 0; i < out.length; i++) out[i] += noise * gauss()
  return out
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
