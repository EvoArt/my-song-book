/**
 * The mix of a trial: each piece through its own tone, evening out, level and place between the speakers, and all of them
 * into one room. Nothing here changes a recording or a scrap. The settings are on the trial's pieces.
 */

import { evenOut, panOf, roomOf, TAIL, toneOf } from './dsp/effects'
import type { Piece } from './trial'

/** Some sound, starting `at` seconds into the mix, which may be before it begins, made `gain` times as loud. */
export interface Part {
  samples: Float32Array
  at: number
  gain: number
}

/** A piece as the mixer has it. */
export interface Track {
  /** Its own sound. */
  parts: Part[]
  /** Drums made up for it, which go where it goes but keep their own tone. */
  drums: Part[]
  mix: Pick<Piece, 'volume' | 'pan' | 'low' | 'mid' | 'high' | 'even' | 'room' | 'drumLevel'>
}

/** Two sides. When nothing is anywhere but the middle, they are one and the same array. */
export interface Stereo {
  left: Float32Array<ArrayBuffer>
  right: Float32Array<ArrayBuffer>
  /** What the whole was multiplied by because something in it would have been too loud, if it was. */
  turnedDown?: number
}

/** Those that are heard: not silent, and soloed if anything is. */
export function audible(pieces: readonly Piece[]): (p: Piece) => boolean {
  const solo = pieces.some((p) => p.solo)
  return (p) => p.volume > 0 && (!solo || p.solo)
}

/** How far the room is from silent before the tail is cut off. */
const QUIET = 1e-4
/** No sound may be louder than this, so that the whole is turned down if it would be. */
const MOST = 0.95

const span = (parts: Part[], sampleRate: number) => {
  let [from, to] = [Infinity, -Infinity]
  for (const { samples, at } of parts) {
    from = Math.min(from, Math.round(at * sampleRate))
    to = Math.max(to, Math.round(at * sampleRate) + samples.length)
  }
  return { from: Math.max(0, from), to: Math.max(0, to) }
}

/** Adds parts together into `out`, which begins at sample `from` of the mix. */
function addInto(out: Float32Array, from: number, parts: Part[], sampleRate: number, gain = 1): void {
  for (const p of parts) {
    const start = Math.round(p.at * sampleRate) - from
    const g = p.gain * gain
    if (!g) continue
    const end = Math.min(p.samples.length, out.length - start)
    for (let k = Math.max(0, -start); k < end; k++) out[start + k] += g * p.samples[k]
  }
}

/**
 * Mixes tracks down. One track at a time is worked out, so a phone needs room for the mix and one track, not all of them.
 * If anything goes to the room, the mix is longer by as long as that rings on.
 */
export function mixTracks(tracks: Track[], sampleRate: number): Stereo {
  const heard = tracks.filter((t) => t.mix.volume > 0)
  const length = Math.max(0, ...heard.map((t) => span([...t.parts, ...t.drums], sampleRate).to))
  const wet = heard.some((t) => t.mix.room > 0)
  const stereo = wet || heard.some((t) => t.mix.pan !== 0)
  const all = length + (wet ? Math.round(TAIL * sampleRate) : 0)
  const left = new Float32Array(all)
  const right = stereo ? new Float32Array(all) : left
  const send = wet ? new Float32Array(all) : null
  /** Where anything is sent into the room. */
  let [wetFrom, wetTo] = [all, 0]

  for (const { parts, drums, mix } of heard) {
    const [l, r] = panOf(mix.pan)
    // Its own sound and its drums, each as one sound, so that the tone and the evening out see all of it at once.
    const sounds = [{ parts, plain: false, gain: 1 }, { parts: drums, plain: true, gain: mix.drumLevel }]
    for (const { parts, plain, gain } of sounds) {
      if (!parts.length || !gain) continue
      const { from, to } = span(parts, sampleRate)
      const g = gain * mix.volume
      if (mix.room) [wetFrom, wetTo] = [Math.min(wetFrom, from), Math.max(wetTo, to)]
      if (plain || (!mix.low && !mix.mid && !mix.high && !mix.even)) {
        // Nothing needs all of it at once, so it goes straight in.
        addInto(left, 0, parts, sampleRate, g * l)
        if (stereo) addInto(right, 0, parts, sampleRate, g * r)
        if (send && mix.room) addInto(send, 0, parts, sampleRate, g * mix.room)
        continue
      }
      const x = new Float32Array(Math.max(0, to - from))
      addInto(x, from, parts, sampleRate, g)
      toneOf(x, sampleRate, mix)
      evenOut(x, sampleRate, mix.even)
      for (let k = 0; k < x.length; k++) {
        left[from + k] += l * x[k]
        if (stereo) right[from + k] += r * x[k]
        if (send && mix.room) send[from + k] += mix.room * x[k]
      }
    }
  }

  if (send) {
    // Only from where the first sound goes in to where the last has died away.
    const [a, b] = roomOf(send.subarray(wetFrom, Math.min(all, wetTo + Math.round(TAIL * sampleRate))), sampleRate)
    let last = length
    for (let k = 0; k < a.length; k++) {
      left[wetFrom + k] += a[k]
      right[wetFrom + k] += b[k]
      if (Math.abs(a[k]) > QUIET || Math.abs(b[k]) > QUIET) last = Math.max(last, wetFrom + k + 1)
    }
    return limited({ left: left.slice(0, last), right: right.slice(0, last) })
  }
  return limited({ left, right })
}

/** Turned down as a whole, both sides alike, if anything is too loud. */
function limited(s: Stereo): Stereo {
  let peak = 0
  for (const side of s.left === s.right ? [s.left] : [s.left, s.right]) for (let i = 0; i < side.length; i++) peak = Math.max(peak, Math.abs(side[i]))
  if (peak > MOST) {
    for (const side of s.left === s.right ? [s.left] : [s.left, s.right]) for (let i = 0; i < side.length; i++) side[i] *= MOST / peak
    s.turnedDown = MOST / peak
  }
  return s
}

/** How loud a mix is from moment to moment: the loudest sample of each side in each short stretch. */
export interface Meter {
  /** How long each stretch is, in seconds. */
  step: number
  left: Float32Array
  /** The same array as `left` when the mix is one sound for both sides. */
  right: Float32Array
  /** The loudest sample in all of it. */
  peak: number
}

/** About as quick as a meter's needle can be seen to move. */
const STEP = 0.025

export function meterOf({ left, right }: Stereo, sampleRate: number, step = STEP): Meter {
  const size = Math.max(1, Math.round(step * sampleRate))
  const peaks = (side: Float32Array) => {
    const out = new Float32Array(Math.ceil(side.length / size))
    for (let i = 0; i < side.length; i++) {
      const v = Math.abs(side[i])
      const b = (i / size) | 0
      if (v > out[b]) out[b] = v
    }
    return out
  }
  const l = peaks(left)
  const r = right === left ? l : peaks(right)
  let peak = 0
  for (const side of [l, r]) for (const v of side) peak = Math.max(peak, v)
  return { step: size / sampleRate, left: l, right: r, peak }
}

/** The loudest of each side `at` seconds in, and in the stretch before, so that a short hit is not missed between frames. */
export function levelAt({ step, left, right }: Meter, at: number): [number, number] {
  const b = Math.floor(at / step)
  const of = (side: Float32Array) => Math.max(side[b] ?? 0, side[b - 1] ?? 0)
  return [of(left), of(right)]
}

/** A level in decibels below full scale, never below `floor`. */
export const decibels = (level: number, floor = -60): number => (level > 0 ? Math.max(floor, 20 * Math.log10(level)) : floor)

/** One side for both, as loud as either would be for a sound in the middle. */
export function monoOf({ left, right }: Stereo): Float32Array<ArrayBuffer> {
  if (left === right) return left
  const out = new Float32Array(left.length)
  for (let i = 0; i < out.length; i++) out[i] = (left[i] + right[i]) / 2
  return out
}

/** Left, right, left, right…, as a sound file keeps them. */
export function interleave({ left, right }: Stereo): Float32Array<ArrayBuffer> {
  const out = new Float32Array(left.length * 2)
  for (let i = 0; i < left.length; i++) {
    out[2 * i] = left[i]
    out[2 * i + 1] = right[i]
  }
  return out
}
