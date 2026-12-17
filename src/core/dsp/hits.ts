/**
 * An ear for beats: when something was hit, how hard, and what colour it has. A table, a mouth or muted strings will do.
 *
 * Strums are heard in `strum.ts`, which stops at 5 kHz. Most of a "ts" lies above that.
 */

import { decimate, fft } from './pitch'
import { findStrikes } from './strum'

export interface Hit {
  /** In seconds of the recording. */
  time: number
  /** Loudness, 0..1 against the loudest of the take. */
  level: number
  /** How its sound is shared out between `HIT_BANDS`, in decibels below the whole. Says nothing of how loud it is. */
  colour: number[]
}

/** Hz. About an octave each, from the thump of a table to the hiss of a "ts". */
const EDGES = [45, 110, 220, 440, 880, 1760, 3500, 6500, 11000]
/** The middle of each band, as octaves above 1 Hz, so that brightness can be averaged. */
export const HIT_BANDS = EDGES.slice(1).map((top, i) => Math.log2(Math.sqrt(EDGES[i] * top)))
/** Anything quieter than this is as good as not there. */
const FLOOR = -36

/** From the hit on, this much of it is listened to. What comes later is the room, or the next one. */
const LENGTH = 0.05
/**
 * Sixteenths at 170 are 88 ms apart, so two hits may be nearer than two strums. And a "ts" makes a far smaller stir than a
 * "boom", as it is quieter and in few of the bands, so little is asked of it. `npm run measure:beat` tries quiet ones, and a noisy room.
 */
const EAR = { low: 45, top: 11000, window: 0.023, spacing: 5, aboveUsual: 2.8, aboveLoudest: 0.05 }
/** Quieter than this against the loudest, it is the room. */
const ROOM = 0.08

export function findHits(samples: Float32Array, sampleRate: number): Hit[] {
  const factor = Math.max(1, Math.floor(sampleRate / 22050))
  const x = decimate(samples, factor)
  const sr = sampleRate / factor
  const size = Math.round(LENGTH * sr)
  const N = 2 ** Math.ceil(Math.log2(size))
  const [re, im] = [new Float64Array(N), new Float64Array(N)]
  /** Power in each band of the stretch that starts at `at`. */
  const bands = (at: number) => {
    re.fill(0)
    im.fill(0)
    for (let i = 0; i < size; i++) re[i] = (x[at + i] ?? 0) * Math.sin((Math.PI * (i + 0.5)) / size)
    fft(re, im)
    return EDGES.slice(1).map((top, b) => {
      let sum = 0
      for (let k = Math.ceil((EDGES[b] * N) / sr); k < Math.min(N / 2, (top * N) / sr); k++) sum += re[k] * re[k] + im[k] * im[k]
      return sum
    })
  }

  const hits = findStrikes(x, sr, 0, x.length / sr, EAR).map((near) => {
    const { at, level } = startOf(x, sr, near)
    const now = bands(at)
    // Less what still rings from the one before.
    const before = bands(at - size)
    const own = now.map((p, b) => Math.max(p - before[b], p * 0.05))
    const all = own.reduce((a, b) => a + b, 0)
    return { time: at / sr, level, colour: own.map((p) => Math.round(10 * Math.max(FLOOR, all ? 10 * Math.log10(p / all) : FLOOR)) / 10) }
  })
  const loudest = Math.max(0, ...hits.map((h) => h.level))
  return hits.filter((h) => h.level > ROOM * loudest).map((h) => ({ ...h, level: h.level / loudest }))
}

/**
 * The sample a hit starts on, and how far it stands out from what was sounding. An attack is only known to within 10 ms or so,
 * and how far off the beat somebody plays is what makes it a groove.
 */
function startOf(x: Float32Array, sr: number, near: number): { at: number; level: number } {
  const step = Math.max(1, Math.round(sr * 0.001))
  const a = Math.max(0, Math.round((near - 0.015) * sr))
  const loud = Array.from({ length: 50 }, (_, i) => {
    let most = 0
    for (let k = a + i * step; k < a + (i + 1) * step; k++) most = Math.max(most, Math.abs(x[k] ?? 0))
    return most
  })
  const top = Math.max(...loud)
  // What still rings from the one before. The attack is not in these, as it is heard at most a few milliseconds early.
  const rings = Math.min(0.8 * top, Math.max(...loud.slice(0, 8)))
  // Loudness by the peak, as a fingernail is over long before a "boom" of the same height is.
  return { at: a + Math.max(0, loud.findIndex((v) => v >= rings + 0.25 * (top - rings))) * step, level: top - rings }
}
