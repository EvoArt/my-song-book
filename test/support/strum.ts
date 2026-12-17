/** Synthetic strumming with a known key and beat. As with the hums, it proves the structure and not the accuracy. */

import { pluck } from '../../src/core/dsp/synth'
import type { Quality } from '../../src/core/model'
import { TONES } from '../../src/core/music/chords'
import { pc } from '../../src/core/music/key'
import { OPEN_STRINGS } from '../../src/core/music/tab'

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
  /** How each chord is held. The app's own shapes, barred ones and ones above a capo too, are `strummed` in `shapes.ts`. */
  held?: (root: number, quality: Quality) => number[]
}

/** Frets a chord near the nut may use. */
const REACH = 4

/**
 * MIDI pitches for a strum near the nut, lowest string first: the root in the bass, every note of the chord, and after
 * that as many strings and as low as possible. It may ask for more fingers than a hand has. The app strums real shapes,
 * from `shapes.ts`. This one stays as it is, so that what was measured with it can be measured again.
 */
function voicing(root: number, quality: Quality): number[] {
  const strings = [...OPEN_STRINGS].reverse()
  const tones = TONES[quality].map((t) => pc(root + t))
  const bass = strings.findIndex((open) => pc(root - open) <= REACH)
  let best: number[] = []
  let least = Infinity
  const search = (k: number, held: number[], cost: number) => {
    if (k === strings.length) {
      const missing = tones.filter((t) => !held.some((p) => pc(p) === t)).length
      if (cost + 100 * missing < least) [best, least] = [held, cost + 100 * missing]
      return
    }
    for (const t of tones) {
      const fret = pc(t - strings[k])
      const pitch = strings[k] + fret
      if (fret <= REACH && pitch > held[held.length - 1]) search(k + 1, [...held, pitch], cost + fret)
    }
    search(k + 1, held, cost + 5)
  }
  search(bass + 1, [strings[bass] + pc(root - strings[bass])], 0)
  return best
}

/** Down, down up, up down up: what most people play first. */
export const CAMPFIRE = [0, 1, 1.5, 2.5, 3, 3.5]

export function strum(how: Strumming, sampleRate = 48000): Float32Array<ArrayBuffer> {
  const { chords, beatsPerBar = 4, tempo, pattern, detune = 0.2, jitter = 0.012, drift = 0.04, lead = 0.5, noise = 0.003, seed = 1, held = voicing } = how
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
    const strings = held(root, quality)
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
