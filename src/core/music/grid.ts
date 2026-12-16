/**
 * Moving the sounds of a recording in time, so that they land on a beat.
 *
 * A warp says when chosen moments of a recording are heard. Between two of them the speed is constant, and the pitch stays
 * as it was. The recording is not touched: this is a list of times to play it by.
 */

import { PPQ, type BeatMark } from '../model'

/** A moment of a recording, and when it is heard. Both in seconds, before any change of speed for the whole. */
export interface Pin {
  from: number
  to: number
}
/** In order. Before the first pin and after the last it goes at its own speed. Without any it plays as it was recorded. */
export type Warp = readonly Pin[]

/** Closer than this two moments are one, as a step between them would be a jump. */
const CLOSEST = 0.02
/** Nobody hears a sound moved by less than this, and a recording that is played straight sounds better than one that is not. */
const HEARD = 0.005

/** Pins that can be played: each later than the one before, both in the recording and as it is heard. None if none matters. */
export function warpBy(pins: Pin[]): Warp {
  const out: Pin[] = []
  for (const p of pins) {
    const last = out.at(-1)
    if (!last || (p.from - last.from >= CLOSEST && p.to - last.to >= CLOSEST)) out.push(p)
  }
  return out.some((p) => Math.abs(p.to - p.from) > HEARD) ? out : []
}

/** When a moment of the recording is heard, and which moment is heard at a given time. */
export const heardAt = (warp: Warp, moment: number): number => along(warp, moment, 'from', 'to')
export const momentAt = (warp: Warp, time: number): number => along(warp, time, 'to', 'from')

function along(warp: Warp, x: number, a: keyof Pin, b: keyof Pin): number {
  const i = warp.findIndex((p) => p[a] > x)
  const [last, next] = [warp.at(i < 0 ? -1 : i - 1), warp[i]]
  if (!warp.length) return x
  if (i === 0) return next[b] + x - next[a]
  if (i < 0) return last![b] + x - last![a]
  return last![b] + ((x - last![a]) / (next[a] - last![a])) * (next[b] - last![b])
}

/** The stretches of one speed that a warp comes to from `time` on: when each starts, which moment is heard then, how fast. */
export function speeds(warp: Warp, time: number): { at: number; moment: number; rate: number }[] {
  const knots = [{ from: momentAt(warp, time), to: time }, ...warp.filter((p) => p.to > time)]
  return knots.map(({ from, to }, i) => {
    const next = knots[i + 1]
    return { at: to, moment: from, rate: next ? (next.from - from) / (next.to - to) : 1 }
  })
}

/** The same warp for a recording whose first `moment` seconds have been cut off. */
export function cutWarp(warp: Warp, moment: number): Warp {
  const time = heardAt(warp, moment)
  return warp.map((p) => ({ from: p.from - moment, to: p.to - time }))
}

/**
 * A take pulled to a steady beat at its own tempo, so that it is as long as it was. `strength` is how much of the way each
 * sound goes: at 0 it stays where it was played, at 1 it is on its place in the bar. `beats` is where the marks end up.
 */
export function pull(beats: BeatMark[], tempo: number, strength = 0): { beats: BeatMark[]; warp: Warp } {
  if (!strength || beats.length < 2) return { beats, warp: [] }
  const tick = 60 / (tempo * PPQ)
  const [first] = beats
  const warp = warpBy(beats.map((b) => ({ from: b.time, to: b.time + strength * (first.time + (b.tick - first.tick) * tick - b.time) })))
  // Through the warp, so that a mark it had to leave out is still where its sound is heard.
  return { beats: beats.map((b) => ({ ...b, time: heardAt(warp, b.time) })), warp }
}
