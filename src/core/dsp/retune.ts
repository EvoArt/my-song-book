/**
 * Pulling a voice into tune.
 *
 * Two steps. `correction` says how far to move the pitch at each moment, from what was sung and the notes on the page.
 * `retune` does it, by the usual method for one voice (TD-PSOLA): the sound is cut into pieces around each vibration, and they
 * are laid down again closer together or further apart. What is in each piece stays as it was, and so do the vowels and the
 * person, and everything stays at its own time. With nothing to move, the sound comes out just as it went in.
 *
 * It only works for one note at a time, so never for a strum.
 */

import { median } from './notes'
import { HOP_SECONDS } from './pitch'

/** A note that was meant, in seconds of the recording. */
export interface Aim {
  start: number
  end: number
  /** MIDI, with the singer's own tuning in it, so seldom a whole number. */
  pitch: number
}

/** How closely the pitch is held: `gentle` moves each note as a whole, `hard` irons out every wobble. */
export type Grip = 'gentle' | 'quick' | 'hard'

export interface Retune {
  aims: Aim[]
  /** 0 to 1, how much of the way. */
  amount: number
  grip: Grip
}

/** Seconds over which the pitch is averaged before it is corrected. What is faster than that is left in: vibrato is about 0.18. */
const SMOOTH: Record<Grip, number> = { gentle: 0.12, quick: 0.04, hard: 0 }
/** Further off than this it is not a note out of tune but one that was misread, or a moment of noise. */
const FURTHEST = 7
/** A note may sound on for this long after it is written to end. */
const TAIL = 0.15
/** Further than this from where a note settles, it is on its way there or away again, which says nothing about how it is tuned. */
const ON_ITS_WAY = 0.6
/** Dropouts shorter than this many frames are in the middle of a note. */
const GAP = 3

/** The pitch without its dropouts and single wild frames. `NaN` is still where nothing is sung. */
function settled(pitch: Float32Array): Float32Array {
  const out = pitch.slice()
  let last = -1
  for (let f = 0; f < pitch.length; f++) {
    if (Number.isNaN(pitch[f])) continue
    if (last >= 0 && f - last > 1 && f - last - 1 <= GAP) for (let g = last + 1; g < f; g++) out[g] = pitch[last] + ((pitch[f] - pitch[last]) * (g - last)) / (f - last)
    last = f
  }
  const x = out.slice()
  for (let f = 1; f < x.length - 1; f++) {
    const [a, b, c] = [x[f - 1], x[f], x[f + 1]]
    if (!Number.isNaN(a + b + c)) out[f] = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c))
  }
  return out
}

/** Semitones to move each frame of a pitch track by. */
export function correction(pitch: Float32Array, { aims, amount, grip }: Retune): Float32Array {
  const out = new Float32Array(pitch.length)
  const sung = settled(pitch)
  const width = SMOOTH[grip] / HOP_SECONDS
  const reach = Math.ceil(3 * width)
  aims.forEach((aim, i) => {
    const from = Math.max(0, Math.round(aim.start / HOP_SECONDS))
    const until = Math.min(aim.end + TAIL, aims[i + 1]?.start ?? Infinity)
    const to = Math.min(pitch.length, Math.round(until / HOP_SECONDS))
    const off = (f: number) => sung[f] - aim.pitch
    const usable = (f: number) => Math.abs(off(f)) <= FURTHEST
    const all: number[] = []
    for (let f = from; f < to; f++) if (usable(f)) all.push(off(f))
    if (!all.length) return
    const home = median(all)
    for (let f = from; f < to; f++) {
      if (!usable(f)) continue
      if (!width) {
        out[f] = -amount * off(f)
        continue
      }
      // A little of where it settles, for a moment with nothing but a slide around it.
      let [sum, weight] = [0.01 * home, 0.01]
      for (let k = Math.max(from, f - reach); k <= Math.min(to - 1, f + reach); k++) {
        if (!usable(k) || Math.abs(off(k) - home) > ON_ITS_WAY) continue
        const w = Math.exp(-0.5 * ((k - f) / width) ** 2)
        sum += w * off(k)
        weight += w
      }
      out[f] = (-amount * sum) / weight
    }
  })
  return out
}

/** Less than this nobody hears, and a sound that is left alone is better than one that is not. */
const HEARD = 0.02
/** How far from where it is expected the next vibration is looked for. */
const SEARCH = 0.18

/** The samples moved by `semitones`, which like `pitch` has one value for each frame. Always a copy, of the same length. */
export function retune(samples: Float32Array, sampleRate: number, pitch: Float32Array, semitones: Float32Array): Float32Array<ArrayBuffer> {
  const out = new Float32Array(samples)
  const sung = settled(pitch)
  for (let f = 0; f < sung.length; ) {
    if (Number.isNaN(sung[f])) {
      f++
      continue
    }
    let end = f
    let most = 0
    for (; end < sung.length && !Number.isNaN(sung[end]); end++) most = Math.max(most, Math.abs(semitones[end]))
    if (most > HEARD && end - f > 2) moveRun(samples, out, sampleRate, sung, semitones, f, end)
    f = end
  }
  return out
}

/** One unbroken stretch of voice, frames `first` to `last`. */
function moveRun(x: Float32Array, out: Float32Array, sampleRate: number, pitch: Float32Array, semitones: Float32Array, first: number, last: number): void {
  const hop = HOP_SECONDS * sampleRate
  const from = Math.max(0, Math.round((first - 0.5) * hop))
  const to = Math.min(x.length, Math.round((last - 0.5) * hop))
  const along = (row: Float32Array, at: number) => {
    const f = Math.min(last - 1, Math.max(first, at / hop))
    const i = Math.min(last - 2, Math.floor(f))
    return row[i] + (f - i) * (row[i + 1] - row[i])
  }
  const marks = vibrations(x, from, to, (at) => sampleRate / (440 * 2 ** ((along(pitch, at) - 69) / 12)))
  if (marks.length < 4) return

  const sum = new Float32Array(to - from)
  const weight = new Float32Array(to - from)
  let k = 0
  for (let s = marks[0]; s <= marks[marks.length - 1]; ) {
    while (k < marks.length - 2 && marks[k + 1] <= s) k++
    const period = marks[k + 1] - marks[k]
    // The vibration nearest in time, so that nothing is sung earlier or later than it was.
    const near = s - marks[k] <= marks[k + 1] - s ? k : k + 1
    const middle = marks[near]
    const shift = middle - s
    const before = near ? middle - marks[near - 1] : period
    const after = near < marks.length - 1 ? marks[near + 1] - middle : period
    for (let n = Math.max(from, Math.ceil(s - before)); n < Math.min(to, s + after); n++) {
      const d = n - s
      const w = 0.5 + 0.5 * Math.cos((Math.PI * d) / (d < 0 ? before : after))
      sum[n - from] += w * between(x, n + shift)
      weight[n - from] += w
    }
    s += period * 2 ** (-along(semitones, s) / 12)
  }

  // In and out over a vibration or so, as the moved sound no longer meets the sound around it exactly.
  const a = marks[0]
  const b = marks[marks.length - 1]
  const fade = Math.max(1, Math.min((b - a) / 4, marks[1] - marks[0]))
  for (let n = a; n < b; n++) {
    const i = n - from
    if (weight[i] < 0.05) continue
    const mix = Math.min(1, (n - a) / fade, (b - n) / fade)
    out[n] = mix * (sum[i] / weight[i]) + (1 - mix) * x[n]
  }
}

/** The sound between two samples (cubic). On a sample it is that sample. */
function between(x: Float32Array, at: number): number {
  const i = Math.floor(at)
  const t = at - i
  const p1 = x[i] ?? 0
  if (t === 0) return p1
  const [p0, p2, p3] = [x[i - 1] ?? 0, x[i + 1] ?? 0, x[i + 2] ?? 0]
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))
}

/** The same point of every vibration: first a peak, then wherever the sound is most like it was one vibration ago. */
function vibrations(x: Float32Array, from: number, to: number, periodAt: (at: number) => number): number[] {
  let at = from
  for (let n = from; n < Math.min(to, from + 1.5 * periodAt(from)); n++) if (Math.abs(x[n]) > Math.abs(x[at])) at = n
  const marks = [at]
  for (;;) {
    const period = periodAt(at)
    const half = Math.round(period / 2)
    // Enough to tell, and no more: a low voice has long vibrations.
    const step = Math.max(1, Math.floor(period / 120))
    const reach = Math.max(2, Math.round(period * SEARCH))
    const ahead = Math.round(at + period)
    if (ahead + reach >= to) return marks
    let [best, most] = [ahead, -Infinity]
    for (let c = ahead - reach; c <= ahead + reach; c++) {
      let [xy, yy] = [0, 1e-9]
      for (let i = -half; i <= half; i += step) {
        const v = x[c + i] ?? 0
        xy += (x[at + i] ?? 0) * v
        yy += v * v
      }
      // A slight preference for where the pitch says, for moments that are all alike, such as noise.
      const like = xy / Math.sqrt(yy) * (1 - 0.1 * Math.abs(c - ahead) / reach)
      if (like > most) [best, most] = [c, like]
    }
    marks.push(best)
    at = best
  }
}
