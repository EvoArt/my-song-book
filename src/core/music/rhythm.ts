/**
 * From note times in seconds to places in the bar.
 *
 * Nobody hums to a metronome, so no single tempo fits a whole take. This is a Viterbi search over (place in the
 * bar, tempo): each step to the next note asks how many sixteenths went by, at a tempo close to the last one.
 *
 * Double and half tempo describe the same performance equally well on timing alone. What decides between them is
 * how likely notes are to fall on (and to skip) beats, half-beats and sixteenths, plus a mild preference for
 * ordinary tempos. It will sometimes choose wrongly, which is why the tempo hint exists.
 */

import { PPQ, SIXTEENTH, type BeatMark, type HeardNote, type WrittenNote } from '../model'

const SLOWEST = 50
const FASTEST = 200
const TEMPO_STEP = 1.03
const USUAL_TEMPO = 96
const TEMPO_SPREAD = 0.4
/** Per note, so that a long take does not drown the preference out. */
const TEMPO_WEIGHT = 0.35
const DRIFT_COST = 1
const MAX_DRIFT = 2
/** Timing looseness: a fixed part, and a part that grows with the length of the note. */
const LOOSE_SECONDS = 0.03
const LOOSE_SHARE = 0.05

export interface Rhythm {
  notes: WrittenNote[]
  beats: BeatMark[]
  tempo: number
}

export interface RhythmOptions {
  beatsPerBar: number
  tempo?: number
  barShift?: number
}

/** Chance that a note starts on this sixteenth of the bar. */
function onsetChance(slot: number, beatsPerBar: number): number {
  if (slot === 0) return 0.75
  if (slot % 4 === 0) return beatsPerBar === 4 && slot === 8 ? 0.62 : 0.55
  return slot % 2 === 0 ? 0.3 : 0.07
}

export function findRhythm(heard: HeardNote[], options: RhythmOptions): Rhythm {
  const { beatsPerBar } = options
  if (heard.length === 0) return { notes: [], beats: [], tempo: options.tempo ?? USUAL_TEMPO }

  const bar = beatsPerBar * 4
  const centre = options.tempo ?? USUAL_TEMPO
  const spread = options.tempo ? 0.08 : TEMPO_SPREAD
  const weight = options.tempo ? 1 : TEMPO_WEIGHT
  const tempos: number[] = []
  const [low, high] = options.tempo ? [centre * 0.8, centre * 1.25] : [SLOWEST, FASTEST]
  for (let t = low; t <= high; t *= TEMPO_STEP) tempos.push(t)
  const T = tempos.length
  const tempoCost = tempos.map((t) => weight * 0.5 * (Math.log(t / centre) / spread) ** 2)

  const land = Array.from({ length: bar }, (_, s) => -Math.log(onsetChance(s, beatsPerBar)))
  const skip = Array.from({ length: bar }, (_, s) => -Math.log(1 - onsetChance(s, beatsPerBar)))
  const barSkip = skip.reduce((a, b) => a + b, 0)
  /** skipped[p][d]: cost of passing silently from slot p over the next d-1 slots, d within one bar. */
  const skipped = land.map((_, p) => {
    const row = [0, 0]
    for (let d = 2; d <= bar; d++) row[d] = row[d - 1] + skip[(p + d - 1) % bar]
    return row
  })

  const S = bar * T
  // Where the first note falls: the top of the bar unless the rest of the tune argues otherwise.
  let acc = new Float64Array(S)
  for (let p = 0; p < bar; p++) {
    const pickup = p === 0 ? 0 : p % 4 === 0 ? 1.2 : p % 2 === 0 ? 1.8 : 4
    for (let q = 0; q < T; q++) acc[p * T + q] = pickup + tempoCost[q]
  }
  const fromState: Int32Array[] = []
  const stepOf: Int32Array[] = []

  for (let i = 1; i < heard.length; i++) {
    const gap = heard[i].start - heard[i - 1].start
    const sigma = Math.hypot(LOOSE_SECONDS, LOOSE_SHARE * gap)
    const next = new Float64Array(S).fill(Infinity)
    const from = new Int32Array(S).fill(-1)
    const steps = new Int32Array(S)
    for (let q = 0; q < T; q++) {
      const slot = 15 / tempos[q]
      const nearest = Math.round(gap / slot)
      for (let d = Math.max(1, nearest - 1); d <= Math.max(1, nearest + 1); d++) {
        const timing = 0.5 * ((gap - d * slot) / sigma) ** 2
        const bars = Math.floor((d - 1) / bar)
        const rest = d - bars * bar
        for (let p = 0; p < bar; p++) {
          const to = ((p + d) % bar) * T + q
          const here = timing + tempoCost[q] + bars * barSkip + skipped[p][rest] + land[(p + d) % bar]
          for (let dq = -MAX_DRIFT; dq <= MAX_DRIFT; dq++) {
            const q0 = q + dq
            if (q0 < 0 || q0 >= T) continue
            const total = acc[p * T + q0] + here + DRIFT_COST * dq * dq
            if (total < next[to]) {
              next[to] = total
              from[to] = p * T + q0
              steps[to] = d
            }
          }
        }
      }
    }
    acc = next
    fromState.push(from)
    stepOf.push(steps)
  }

  let state = 0
  for (let s = 1; s < S; s++) if (acc[s] < acc[state]) state = s
  const advance: number[] = []
  for (let i = heard.length - 2; i >= 0; i--) {
    advance[i] = stepOf[i][state]
    state = fromState[i][state]
  }

  const shift = (((options.barShift ?? 0) % beatsPerBar) + beatsPerBar) % beatsPerBar
  const firstSlot = (Math.floor(state / T) + shift * 4) % bar
  const ticks = [firstSlot * SIXTEENTH]
  for (const d of advance) ticks.push(ticks[ticks.length - 1] + d * SIXTEENTH)

  const last = heard.length - 1
  const tempo = last > 0
    ? ((ticks[last] - ticks[0]) / PPQ) * (60 / (heard[last].start - heard[0].start))
    : options.tempo ?? USUAL_TEMPO
  const beats = heard.map((n, i) => ({ time: n.start, tick: ticks[i] }))
  const notes = heard.map((n, i) => ({ tick: ticks[i], length: lengthOf(heard, ticks, i, tempo), pitch: n.pitch }))
  return { notes, beats, tempo }
}

/** Written length. Small gaps are breath or articulation and are closed; real rests survive. */
function lengthOf(heard: HeardNote[], ticks: number[], i: number, tempo: number): number {
  const sung = heard[i].end - heard[i].start
  if (i === heard.length - 1) {
    return Math.max(PPQ, Math.round((sung * tempo) / 60) * PPQ)
  }
  const room = ticks[i + 1] - ticks[i]
  const gap = heard[i + 1].start - heard[i].start
  const gapTicks = ((gap - sung) / gap) * room
  if (gapTicks <= PPQ / 2 + SIXTEENTH / 2 || gap - sung < 0.12) return room
  const grid = room % (PPQ / 2) === 0 ? PPQ / 2 : SIXTEENTH
  return Math.min(room, Math.max(grid, Math.round((room - gapTicks) / grid) * grid))
}

/** Where a moment of the recording falls on the page, and back. Beyond the marks the tempo carries on. */
export function tickAt(beats: BeatMark[], tempo: number, time: number): number {
  return interpolate(beats, time, 'time', 'tick', (tempo * PPQ) / 60)
}
export function timeAt(beats: BeatMark[], tempo: number, tick: number): number {
  return interpolate(beats, tick, 'tick', 'time', 60 / (tempo * PPQ))
}

function interpolate(beats: BeatMark[], x: number, from: keyof BeatMark, to: keyof BeatMark, slope: number): number {
  if (!beats.length) return x * slope
  const first = beats[0]
  const last = beats[beats.length - 1]
  if (x <= first[from]) return first[to] + (x - first[from]) * slope
  if (x >= last[from]) return last[to] + (x - last[from]) * slope
  let i = 1
  while (beats[i][from] < x) i++
  const [a, b] = [beats[i - 1], beats[i]]
  return a[to] + ((x - a[from]) / (b[from] - a[from])) * (b[to] - a[to])
}
