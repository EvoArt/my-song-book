/**
 * A rough ear for anything, strums and taps included: when it starts and stops, when it is struck, and how much of each
 * pitch class is in it, over the whole and from moment to moment. Enough to fit one scrap to another by key and beat, and
 * for `chart.ts` to say which chords were strummed.
 */

import { decimate, fft, HOP_SECONDS, hzToMidi } from './pitch'

export interface Rough {
  /** Where the sound begins and ends in the recording, in seconds. */
  from: number
  to: number
  /** When something was struck, in seconds. */
  attacks: number[]
  /** How much of each pitch class is heard, C first, against a guitar's own tuning. They add up to 1, or are all 0. */
  chroma: number[]
  /** Cents from A = 440, judged from everything that rings. */
  tuning: number
  ringing: Ringing
}

/** What rings from moment to moment: one frame each `CHROMA_HOP`, the first heard around `from`. */
export interface Ringing {
  from: number
  /** Twelve for each frame, C first. They add up to 1, or are all 0 where it is quiet. */
  chroma: Float32Array
  /** The same for the lowest notes only, where the root of a chord usually is. */
  bass: Float32Array
}

/** Long enough to tell a low E from the F above it, near enough, when the place of each peak is interpolated. */
const CHROMA_SECONDS = 0.34
export const CHROMA_HOP = 0.1
const LOWEST = 75
const HIGHEST = 1300
/** The octave from the lowest string up, E to the E flat above, so that every note is in it once. */
const BASS_TOP = 160

/** Bands for hearing attacks, each about a third of an octave. A ringing chord hides a new strum in some, not in all. */
const BANDS = 24

/** What counts as an attack. */
export interface Ear {
  /** The range it listens to, in Hz. */
  low: number
  top: number
  /** How much it looks at at once, in seconds. */
  window: number
  /** Frames either side of which an attack must be the sharpest rise. */
  spacing: number
  /** How far it must rise above what is usual around it, and what share of the sharpest in the take it must be. */
  aboveUsual: number
  aboveLoudest: number
}
/**
 * Stricter finds fewer false ones in synthetic strums, but loses the beat of a real guitar. `npm run measure:strum` tries both.
 */
const STRUMS: Ear = { low: 80, top: 5000, window: 0.023, spacing: 9, aboveUsual: 2.3, aboveLoudest: 0.12 }

export function roughly(samples: Float32Array, sampleRate: number): Rough {
  const factor = Math.max(1, Math.floor(sampleRate / 11025))
  const x = decimate(samples, factor)
  const sr = sampleRate / factor
  const [from, to] = edges(x, sr)
  return { from, to, attacks: findStrikes(x, sr, from, to, STRUMS), ...colours(x, sr, from, to) }
}

/** The first and last moments above the noise. A recording has a breath before it and a reach for the button after. */
export function edges(x: Float32Array, sr: number): [number, number] {
  const size = Math.round(sr * 0.02)
  const level: number[] = []
  for (let i = 0; i + size <= x.length; i += size) {
    let sum = 0
    for (let k = i; k < i + size; k++) sum += x[k] * x[k]
    level.push(Math.sqrt(sum / size))
  }
  const gate = Math.max(0.002, level.reduce((a, b) => Math.max(a, b), 0) * 0.04)
  // Two in a row, so that one click is not taken for the start.
  const loud = (i: number) => level[i] > gate && ((level[i + 1] ?? 0) > gate || (level[i - 1] ?? 0) > gate)
  let a = 0
  while (a < level.length && !loud(a)) a++
  if (a === level.length) return [0, x.length / sr]
  let b = level.length - 1
  while (!loud(b)) b--
  return [(a * size) / sr, ((b + 1) * size) / sr]
}

/** Hann-windowed magnitudes of `size` samples around `centre`. */
function spectrum(x: Float32Array, centre: number, size: number, re: Float64Array, im: Float64Array): void {
  re.fill(0)
  im.fill(0)
  const start = centre - (size >> 1)
  for (let i = 0; i < size; i++) re[i] = (x[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / size))
  fft(re, im)
  for (let k = 0; k <= re.length >> 1; k++) re[k] = Math.hypot(re[k], im[k])
}

const powerOfTwo = (n: number) => 2 ** Math.ceil(Math.log2(n))

/** Where the sound suddenly gets louder in many bands at once. */
export function findStrikes(x: Float32Array, sr: number, from: number, to: number, ear: Ear): number[] {
  const { low, spacing } = ear
  const size = Math.round(ear.window * sr)
  const N = powerOfTwo(size)
  const [re, im] = [new Float64Array(N), new Float64Array(N)]
  const top = Math.min(sr / 2, ear.top)
  const edge = Array.from({ length: BANDS + 1 }, (_, b) => Math.round((low * (top / low) ** (b / BANDS) * N) / sr))
  const frames = Math.floor(x.length / sr / HOP_SECONDS)
  const loud = new Float64Array(frames * BANDS)
  let most = 0
  for (let f = 0; f < frames; f++) {
    spectrum(x, Math.round(f * HOP_SECONDS * sr), size, re, im)
    for (let b = 0; b < BANDS; b++) {
      let sum = 0
      const last = Math.max(edge[b] + 1, edge[b + 1])
      for (let k = edge[b]; k < last; k++) sum += re[k]
      loud[f * BANDS + b] = sum / (last - edge[b])
      most = Math.max(most, loud[f * BANDS + b])
    }
  }
  if (!most) return []
  for (let i = 0; i < loud.length; i++) loud[i] = Math.log1p((300 * loud[i]) / most)

  const rise = new Float64Array(frames)
  for (let f = 2; f < frames; f++) {
    for (let b = 0; b < BANDS; b++) rise[f] += Math.max(0, loud[f * BANDS + b] - loud[(f - 2) * BANDS + b])
  }
  const sharpest = rise.reduce((a, b) => Math.max(a, b), 0)
  const out: number[] = []
  for (let f = 1; f < frames; f++) {
    const t = f * HOP_SECONDS
    if (t < from - 0.05 || t > to || rise[f] < sharpest * ear.aboveLoudest) continue
    let peak = true
    for (let g = Math.max(0, f - spacing); g <= Math.min(frames - 1, f + spacing); g++) {
      if (rise[g] > rise[f] || (rise[g] === rise[f] && g < f)) peak = false
    }
    if (!peak) continue
    const around = Array.from(rise.subarray(Math.max(0, f - 40), f + 41)).sort((a, b) => a - b)
    if (rise[f] > ear.aboveUsual * around[around.length >> 1]) out.push(Math.max(from, t - HOP_SECONDS))
  }
  return out
}

/** Pitch classes and tuning, from the peaks of long spectra. */
function colours(x: Float32Array, sr: number, from: number, to: number): Pick<Rough, 'chroma' | 'tuning' | 'ringing'> {
  const size = Math.round(CHROMA_SECONDS * sr)
  const N = powerOfTwo(size)
  const [re, im] = [new Float64Array(N), new Float64Array(N)]
  const peaks: { midi: number; weight: number; size: number; frame: number }[] = []
  const first = from + CHROMA_SECONDS / 2
  let frames = 0
  for (let t = first; t < Math.max(to, from + CHROMA_SECONDS); t = first + frames * CHROMA_HOP) {
    const frame = frames++
    spectrum(x, Math.round(t * sr), size, re, im)
    const [low, high] = [Math.ceil((LOWEST * N) / sr), Math.floor((HIGHEST * N) / sr)]
    let loudest = 0
    for (let k = low; k <= high; k++) loudest = Math.max(loudest, re[k])
    if (loudest < 1e-3) continue
    const here: { hz: number; size: number }[] = []
    for (let k = low; k <= high; k++) {
      if (re[k] < loudest * 0.05 || re[k] < re[k - 1] || re[k] <= re[k + 1]) continue
      const [a, b, c] = [Math.log(re[k - 1] + 1e-12), Math.log(re[k]), Math.log(re[k + 1] + 1e-12)]
      const at = k + (0.5 * (a - c)) / (a - 2 * b + c)
      here.push({ hz: (at * sr) / N, size: re[k] })
    }
    for (const p of here) {
      // The third and fifth harmonics of a string are other notes: a twelfth up, and a major third, which would turn a
      // minor chord into a major one. A peak with something that explains it below counts for less.
      const explained = [3, 5, 6].some((h) => here.some((q) => q.size > p.size * 0.5 && Math.abs(q.hz * h - p.hz) < p.hz * 0.012))
      // A square root, so that one booming string does not count for more than the rest of the chord.
      peaks.push({ midi: hzToMidi(p.hz), weight: Math.sqrt(p.size / loudest) * (explained ? 0.3 : 1), size: p.size, frame })
    }
  }
  let c = 0
  let s = 0
  for (const p of peaks) {
    c += p.weight * Math.cos(2 * Math.PI * p.midi)
    s += p.weight * Math.sin(2 * Math.PI * p.midi)
  }
  const tuning = c || s ? Math.atan2(s, c) / (2 * Math.PI) : 0
  const chroma = new Array<number>(12).fill(0)
  const ringing = { from: first, chroma: new Float32Array(12 * frames), bass: new Float32Array(12 * frames) }
  const lowest = hzToMidi(BASS_TOP)
  for (const p of peaks) {
    const near = p.midi - tuning
    const note = Math.round(near)
    const at = ((note % 12) + 12) % 12
    const weight = p.weight * Math.max(0, 1 - 2 * Math.abs(near - note))
    chroma[at] += weight
    ringing.chroma[12 * p.frame + at] += weight
    // Here the loudest should win, so by size. The note above the root must not count for as much as the root.
    if (p.midi < lowest) ringing.bass[12 * p.frame + at] += p.size
  }
  for (const all of [ringing.chroma, ringing.bass]) for (let i = 0; i < all.length; i += 12) share(all.subarray(i, i + 12))
  share(chroma)
  return { chroma, tuning: Math.round(tuning * 100), ringing }
}

/** Makes them add up to 1, unless there is nothing. */
function share(x: number[] | Float32Array): void {
  let total = 0
  for (const v of x) total += v
  if (total) for (let i = 0; i < x.length; i++) x[i] /= total
}
